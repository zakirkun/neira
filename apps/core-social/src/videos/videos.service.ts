import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  MAX_UPLOAD_SIZE_BYTES,
  ROUTING_KEYS,
  type MediaTranscodeCompletedPayload,
  type MediaTranscodeFailedPayload,
  type PaginatedResponse,
  type UploadCompleteResponseDto,
  type UploadInitResponseDto,
  type VideoFeedItemDto,
} from '@neira/contracts';
import { socialDb } from '../db/client';
import {
  bookmarks,
  comments,
  follows,
  hashtags,
  places,
  sounds,
  userBlocks,
  userInterests,
  users,
  videoHashtags,
  videoLikes,
  videos,
} from '../db/schema';
import { extractHashtags } from '../engagement/hashtag-parser.util';
import { validateRemixRequest } from './remix.util';
import { parseWithSchema } from '../auth/auth.validation';
import { AccessControlService } from '../common/access-control.service';
import { RedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';
import { RabbitMqService } from '../common/rabbitmq.service';
import { CounterSyncService } from '../engagement/counter-sync.service';
import {
  applyAuthorDiversityGuard,
  decodeFeedCursor,
  encodeFeedCursor,
  scoreFeedCandidate,
} from './feed-ranker';

const uploadInitSchema = z.object({
  caption: z.string().max(2200).optional(),
  visibility: z.enum(['PUBLIC', 'FOLLOWERS', 'PRIVATE']).default('PUBLIC'),
  fileExtension: z.enum(['mp4', 'mov', 'webm']).default('mp4'),
  contentType: z.enum(['video/mp4', 'video/quicktime', 'video/webm']).default('video/mp4'),
  fileSizeBytes: z.number().int().positive().max(MAX_UPLOAD_SIZE_BYTES),
  soundId: z.string().uuid().optional(),
  placeId: z.string().uuid().optional(),
  parentVideoId: z.string().uuid().optional(),
  replyCommentId: z.string().uuid().optional(),
  remixType: z.enum(['NONE', 'DUET', 'STITCH', 'VIDEO_REPLY']).default('NONE'),
  remixMetadata: z.record(z.unknown()).optional(),
  allowComments: z.boolean().default(true),
  allowDuet: z.boolean().default(true),
  allowStitch: z.boolean().default(true),
  allowDownload: z.boolean().default(true),
  extractOriginalSound: z.boolean().default(true),
  originalSoundTitle: z.string().max(200).optional(),
});

const updateVideoSchema = z.object({
  caption: z.string().max(2200).nullable().optional(),
  visibility: z.enum(['PUBLIC', 'FOLLOWERS', 'PRIVATE']).optional(),
  allowComments: z.boolean().optional(),
  allowDuet: z.boolean().optional(),
  allowStitch: z.boolean().optional(),
  allowDownload: z.boolean().optional(),
});

const VIDEO_META_TTL_SEC = 600;

@Injectable()
export class VideosService {
  constructor(
    private readonly storage: StorageService,
    private readonly redis: RedisService,
    private readonly rabbitmq: RabbitMqService,
    private readonly accessControl: AccessControlService,
    private readonly counterSync: CounterSyncService,
  ) {}

  async initUpload(authorId: string, rawBody: unknown): Promise<UploadInitResponseDto> {
    const dto = parseWithSchema(uploadInitSchema, rawBody);

    if (dto.remixType !== 'NONE') {
      let parentVideo = null;
      if (dto.parentVideoId) {
        const [p] = await socialDb
          .select({
            id: videos.id,
            status: videos.status,
            visibility: videos.visibility,
            allowDuet: videos.allowDuet,
            allowStitch: videos.allowStitch,
            durationMs: videos.durationMs,
          })
          .from(videos)
          .where(and(eq(videos.id, dto.parentVideoId), isNull(videos.deletedAt)))
          .limit(1);
        parentVideo = p ?? null;
      }

      const check = validateRemixRequest({
        remixType: dto.remixType,
        parentVideo,
        replyCommentId: dto.replyCommentId,
        remixMetadata: dto.remixMetadata,
      });
      if (!check.valid) {
        throw new BadRequestException({ code: check.code, message: check.message });
      }
    }

    const [created] = await socialDb
      .insert(videos)
      .values({
        authorId,
        soundId: dto.soundId ?? null,
        placeId: dto.placeId ?? null,
        parentVideoId: dto.parentVideoId ?? null,
        replyCommentId: dto.replyCommentId ?? null,
        remixType: dto.remixType,
        remixMetadata: {
          ...(dto.remixMetadata ?? {}),
          extractOriginalSound: dto.extractOriginalSound && !dto.soundId,
          originalSoundTitle: dto.originalSoundTitle ?? null,
        },
        caption: dto.caption ?? null,
        visibility: dto.visibility,
        status: 'UPLOADING',
        rawObjectKey: 'pending',
        allowComments: dto.allowComments,
        allowDuet: dto.allowDuet,
        allowStitch: dto.allowStitch,
        allowDownload: dto.allowDownload,
      })
      .returning({ id: videos.id });

    const rawObjectKey = this.storage.buildRawObjectKey(authorId, created.id, dto.fileExtension);
    await socialDb
      .update(videos)
      .set({ rawObjectKey })
      .where(eq(videos.id, created.id));

    // Automatically parse and link #hashtags from caption
    const parsedTags = extractHashtags(dto.caption);
    for (const tagName of parsedTags) {
      const [tagRow] = await socialDb
        .insert(hashtags)
        .values({ name: tagName, videosCount: 1 })
        .onConflictDoUpdate({
          target: hashtags.name,
          set: { videosCount: sql`${hashtags.videosCount} + 1` },
        })
        .returning({ id: hashtags.id });

      await socialDb
        .insert(videoHashtags)
        .values({ videoId: created.id, hashtagId: tagRow.id })
        .onConflictDoNothing();
    }

    if (dto.remixType === 'VIDEO_REPLY' && dto.replyCommentId) {
      // Validate comment exists (do not attach comments.videoReplyId until transcode publishes!)
      const [targetComment] = await socialDb
        .select({ id: comments.id })
        .from(comments)
        .where(and(eq(comments.id, dto.replyCommentId), isNull(comments.deletedAt)))
        .limit(1);
      if (!targetComment) {
        throw new BadRequestException({
          code: 'INVALID_REPLY_COMMENT',
          message: 'Target comment for video reply does not exist',
        });
      }
    }

    const expiresInSec = 600;
    const uploadUrl = this.storage.createGatewayUploadUrl({
      videoId: created.id,
      authorId,
      rawObjectKey,
      contentType: dto.contentType,
      maxBytes: Math.min(dto.fileSizeBytes, MAX_UPLOAD_SIZE_BYTES),
      expiresInSec,
    });

    return {
      videoId: created.id,
      rawObjectKey,
      uploadUrl,
      expiresInSec,
      status: 'UPLOADING',
    };
  }

  async completeUpload(
    authorId: string,
    videoId: string,
    correlationId?: string,
  ): Promise<UploadCompleteResponseDto> {
    const [video] = await socialDb
      .select()
      .from(videos)
      .where(and(eq(videos.id, videoId), isNull(videos.deletedAt)))
      .limit(1);

    if (!video) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }
    if (video.authorId !== authorId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not owner of this video' });
    }
    if (video.status !== 'UPLOADING') {
      throw new BadRequestException({
        code: 'INVALID_VIDEO_STATE',
        message: `Cannot complete upload while status is ${video.status}`,
      });
    }

    const head = await this.storage.verifyRawObjectExists(video.rawObjectKey);
    if (!head.exists) {
      throw new BadRequestException({
        code: 'RAW_OBJECT_MISSING',
        message: 'Raw video object has not been uploaded to storage yet',
      });
    }
    if (!head.sizeBytes || head.sizeBytes <= 0) {
      throw new BadRequestException({
        code: 'EMPTY_UPLOAD_FILE',
        message: 'Uploaded raw video file cannot be empty',
      });
    }
    if (head.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
      throw new BadRequestException({
        code: 'FILE_TOO_LARGE',
        message: `Uploaded file exceeds maximum allowed size of ${MAX_UPLOAD_SIZE_BYTES} bytes`,
      });
    }

    const [author] = await socialDb
      .select({ username: users.username })
      .from(users)
      .where(eq(users.id, authorId))
      .limit(1);

    // Atomic UPLOADING -> PROCESSING transition prevents concurrent double-enqueue (`CS-25`)
    const transitioned = await socialDb
      .update(videos)
      .set({ status: 'PROCESSING' })
      .where(and(eq(videos.id, videoId), eq(videos.status, 'UPLOADING')))
      .returning({ id: videos.id });

    if (transitioned.length === 0) {
      throw new BadRequestException({
        code: 'INVALID_VIDEO_STATE',
        message: 'Upload has already been finalized or is no longer in UPLOADING state',
      });
    }

    const meta = (video.remixMetadata ?? {}) as Record<string, unknown>;
    const extractOriginalSound =
      !video.soundId &&
      video.visibility !== 'PRIVATE' &&
      meta.extractOriginalSound !== false;

    const soundTitle =
      typeof meta.originalSoundTitle === 'string' && meta.originalSoundTitle.length > 0
        ? meta.originalSoundTitle
        : `Original Sound - @${author?.username ?? 'neira'}`;

    await this.rabbitmq.publish(
      ROUTING_KEYS.MEDIA_TRANSCODE_REQUESTED,
      {
        videoId: video.id,
        authorId: video.authorId,
        rawObjectKey: video.rawObjectKey,
        extractOriginalSound,
        originalSoundTitle: soundTitle,
        generateDownloadMp4: video.allowDownload || video.allowDuet || video.allowStitch,
      },
      correlationId,
    );

    if (video.remixType !== 'NONE' && (video.parentVideoId || video.replyCommentId)) {
      let parentAuthorId: string | null = null;
      if (video.parentVideoId) {
        const [parent] = await socialDb
          .select({ authorId: videos.authorId })
          .from(videos)
          .where(eq(videos.id, video.parentVideoId))
          .limit(1);
        parentAuthorId = parent?.authorId ?? null;
      } else if (video.replyCommentId) {
        const [comment] = await socialDb
          .select({ authorId: comments.authorId })
          .from(comments)
          .where(eq(comments.id, video.replyCommentId))
          .limit(1);
        parentAuthorId = comment?.authorId ?? null;
      }

      if (parentAuthorId) {
        await this.rabbitmq
          .publish(
            ROUTING_KEYS.REMIX_CREATED,
            {
              videoId: video.id,
              parentVideoId: video.parentVideoId,
              replyCommentId: video.replyCommentId,
              remixType: video.remixType,
              actorId: authorId,
              parentAuthorId,
            },
            correlationId,
          )
          .catch(() => undefined);
      }
    }

    return {
      videoId: video.id,
      status: 'PROCESSING',
      queuedAt: new Date().toISOString(),
    };
  }

  async handleTranscodeCompleted(payload: MediaTranscodeCompletedPayload): Promise<void> {
    const [existing] = await socialDb
      .select({
        id: videos.id,
        authorId: videos.authorId,
        soundId: videos.soundId,
        placeId: videos.placeId,
        status: videos.status,
        visibility: videos.visibility,
        allowDownload: videos.allowDownload,
        remixType: videos.remixType,
        replyCommentId: videos.replyCommentId,
        remixMetadata: videos.remixMetadata,
      })
      .from(videos)
      .where(eq(videos.id, payload.videoId))
      .limit(1);

    if (!existing) return;

    let resolvedSoundId = existing.soundId;
    if (!resolvedSoundId && payload.extractedAudio) {
      const [author] = await socialDb
        .select({ username: users.username, displayName: users.displayName, avatarUrl: users.avatarUrl })
        .from(users)
        .where(eq(users.id, existing.authorId))
        .limit(1);

      const meta = (existing.remixMetadata ?? {}) as Record<string, unknown>;
      const soundTitle =
        typeof meta.originalSoundTitle === 'string' && meta.originalSoundTitle.trim().length > 0
          ? meta.originalSoundTitle.trim().slice(0, 200)
          : `Original Sound - @${author?.username ?? 'neira'}`;

      const insertedSounds = await socialDb
        .insert(sounds)
        .values({
          creatorId: existing.authorId,
          sourceVideoId: existing.id,
          title: soundTitle,
          artistName: author?.displayName ?? 'Neira Creator',
          audioUrl: payload.extractedAudio.audioUrl,
          coverUrl: author?.avatarUrl ?? payload.posterUrl,
          waveformPeaks: payload.extractedAudio.waveformPeaks,
          durationMs: payload.extractedAudio.durationMs,
          isOriginal: true,
          usageCount: 1,
        })
        .onConflictDoNothing({ target: sounds.sourceVideoId })
        .returning({ id: sounds.id });

      if (insertedSounds.length > 0) {
        resolvedSoundId = insertedSounds[0].id;
      } else {
        const [existingSound] = await socialDb
          .select({ id: sounds.id })
          .from(sounds)
          .where(eq(sounds.sourceVideoId, existing.id))
          .limit(1);
        resolvedSoundId = existingSound?.id ?? null;
      }
    }

    const aspectRatio = payload.height > 0 ? Number((payload.width / payload.height).toFixed(4)) : 0.5625;
    const nextStatus = existing.status === 'REMOVED' ? 'REMOVED' : 'PUBLISHED';

    await socialDb.transaction(async (tx) => {
      await tx
        .update(videos)
        .set({
          status: nextStatus,
          soundId: resolvedSoundId,
          hlsMasterUrl: payload.hlsMasterUrl,
          mp4FallbackUrl: payload.mp4FallbackUrl ?? null,
          posterUrl: payload.posterUrl,
          animatedPreviewUrl: payload.animatedPreviewUrl,
          thumbhash: payload.thumbhash,
          durationMs: payload.durationMs,
          width: payload.width,
          height: payload.height,
          aspectRatio,
          publishedAt: new Date(),
        })
        .where(eq(videos.id, payload.videoId));

      // Attach videoReplyId and increment denormalized place/sound counters strictly on first PUBLISHED transition (`CS-25`)
      if (nextStatus === 'PUBLISHED' && existing.status !== 'PUBLISHED') {
        if (existing.remixType === 'VIDEO_REPLY' && existing.replyCommentId) {
          await tx
            .update(comments)
            .set({ videoReplyId: existing.id })
            .where(and(eq(comments.id, existing.replyCommentId), isNull(comments.deletedAt)));
        }
        if (existing.placeId) {
          await tx
            .update(places)
            .set({ videosCount: sql`${places.videosCount} + 1` })
            .where(eq(places.id, existing.placeId));
        }
        if (existing.soundId) {
          await tx
            .update(sounds)
            .set({ usageCount: sql`${sounds.usageCount} + 1` })
            .where(eq(sounds.id, existing.soundId));
        }
      }
    });

    await this.redis.del(`video:meta:${payload.videoId}`).catch(() => undefined);

    // Sync Gateway Media Proxy enforcement flags for non-public / non-downloadable videos
    if (existing.visibility !== 'PUBLIC' || nextStatus === 'REMOVED') {
      await this.redis.set(`video:blocked:${payload.videoId}`, '1', 30 * 86400).catch(() => undefined);
    } else {
      await this.redis.del(`video:blocked:${payload.videoId}`).catch(() => undefined);
    }
    if (!existing.allowDownload) {
      await this.redis.set(`video:nodownload:${payload.videoId}`, '1', 30 * 86400).catch(() => undefined);
    } else {
      await this.redis.del(`video:nodownload:${payload.videoId}`).catch(() => undefined);
    }

    // Notify author in real time over Gateway Socket.IO fanout (`video.ready`)
    if (nextStatus === 'PUBLISHED') {
      await this.redis
        .publishWsFanout({
          targetUserId: existing.authorId,
          event: 'video.ready',
          data: {
            videoId: payload.videoId,
            status: 'PUBLISHED',
            hlsMasterUrl: payload.hlsMasterUrl,
            posterUrl: payload.posterUrl,
            durationMs: payload.durationMs,
          },
        })
        .catch(() => undefined);
    }
  }

  async handleTranscodeFailed(payload: MediaTranscodeFailedPayload): Promise<void> {
    if (!payload.isFatal) return;
    await socialDb
      .update(videos)
      .set({ status: 'FAILED' })
      .where(eq(videos.id, payload.videoId));
    await this.redis.del(`video:meta:${payload.videoId}`).catch(() => undefined);
  }

  async getVideoById(videoId: string, viewerId?: string): Promise<VideoFeedItemDto> {
    // Only read shared public cache for unauthenticated public video lookups
    if (!viewerId) {
      const cached = await this.redis.get(`video:meta:${videoId}`).catch(() => null);
      if (cached) {
        return JSON.parse(cached) as VideoFeedItemDto;
      }
    }

    const [videoRow] = await socialDb
      .select({
        id: videos.id,
        authorId: videos.authorId,
        status: videos.status,
        visibility: videos.visibility,
        deletedAt: videos.deletedAt,
      })
      .from(videos)
      .where(eq(videos.id, videoId))
      .limit(1);

    if (!videoRow || videoRow.deletedAt) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    const isAuthor = Boolean(viewerId && viewerId === videoRow.authorId);

    // Block non-published videos from non-authors (and removed videos from everyone)
    if (videoRow.status === 'REMOVED' || (!isAuthor && videoRow.status !== 'PUBLISHED')) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    if (!isAuthor) {
      if (videoRow.visibility === 'PRIVATE') {
        throw new ForbiddenException({
          code: 'VIDEO_PRIVATE',
          message: 'This video is private',
        });
      }

      if (viewerId) {
        const [blocked] = await socialDb
          .select({ blockerId: userBlocks.blockerId })
          .from(userBlocks)
          .where(
            or(
              and(eq(userBlocks.blockerId, viewerId), eq(userBlocks.blockedId, videoRow.authorId)),
              and(eq(userBlocks.blockerId, videoRow.authorId), eq(userBlocks.blockedId, viewerId)),
            ),
          )
          .limit(1);
        if (blocked) {
          throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
        }
      }

      if (videoRow.visibility === 'FOLLOWERS') {
        if (!viewerId) {
          throw new ForbiddenException({
            code: 'VIDEO_FOLLOWERS_ONLY',
            message: 'Sign in and follow this creator to view this video',
          });
        }
        const [follow] = await socialDb
          .select({ followerId: follows.followerId })
          .from(follows)
          .where(
            and(
              eq(follows.followerId, viewerId),
              eq(follows.followingId, videoRow.authorId),
              eq(follows.status, 'ACTIVE'),
            ),
          )
          .limit(1);
        if (!follow) {
          throw new ForbiddenException({
            code: 'VIDEO_FOLLOWERS_ONLY',
            message: 'Only approved followers can view this video',
          });
        }
      }
    }

    const items = await this.hydrateVideos([videoId], viewerId);
    if (items.length === 0) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    if (!viewerId && videoRow.status === 'PUBLISHED' && videoRow.visibility === 'PUBLIC') {
      await this.redis
        .set(`video:meta:${videoId}`, JSON.stringify(items[0]), VIDEO_META_TTL_SEC)
        .catch(() => undefined);
    }

    return items[0];
  }

  async updateVideo(
    authorId: string,
    videoId: string,
    rawBody: unknown,
  ): Promise<VideoFeedItemDto> {
    const dto = parseWithSchema(updateVideoSchema, rawBody ?? {});
    const [existing] = await socialDb
      .select({ id: videos.id, authorId: videos.authorId, deletedAt: videos.deletedAt })
      .from(videos)
      .where(eq(videos.id, videoId))
      .limit(1);

    if (!existing || existing.deletedAt) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }
    if (existing.authorId !== authorId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not owner of this video' });
    }

    const [updated] = await socialDb
      .update(videos)
      .set({
        ...(dto.caption !== undefined ? { caption: dto.caption } : {}),
        ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
        ...(dto.allowComments !== undefined ? { allowComments: dto.allowComments } : {}),
        ...(dto.allowDuet !== undefined ? { allowDuet: dto.allowDuet } : {}),
        ...(dto.allowStitch !== undefined ? { allowStitch: dto.allowStitch } : {}),
        ...(dto.allowDownload !== undefined ? { allowDownload: dto.allowDownload } : {}),
      })
      .where(eq(videos.id, videoId))
      .returning({ visibility: videos.visibility, allowDownload: videos.allowDownload });

    await this.redis.del(`video:meta:${videoId}`).catch(() => undefined);
    if (updated) {
      if (updated.visibility !== 'PUBLIC') {
        await this.redis.set(`video:blocked:${videoId}`, '1', 30 * 86400).catch(() => undefined);
      } else {
        await this.redis.del(`video:blocked:${videoId}`).catch(() => undefined);
      }
      if (!updated.allowDownload) {
        await this.redis.set(`video:nodownload:${videoId}`, '1', 30 * 86400).catch(() => undefined);
      } else {
        await this.redis.del(`video:nodownload:${videoId}`).catch(() => undefined);
      }
    }

    return this.getVideoById(videoId, authorId);
  }

  async deleteVideo(authorId: string, videoId: string): Promise<{ deleted: true; id: string }> {
    const [existing] = await socialDb
      .select({ id: videos.id, authorId: videos.authorId, deletedAt: videos.deletedAt })
      .from(videos)
      .where(eq(videos.id, videoId))
      .limit(1);

    if (!existing || existing.deletedAt) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }
    if (existing.authorId !== authorId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not owner of this video' });
    }

    await socialDb
      .update(videos)
      .set({ status: 'REMOVED', deletedAt: new Date() })
      .where(eq(videos.id, videoId));

    await Promise.all([
      this.redis.del(`video:meta:${videoId}`).catch(() => undefined),
      this.redis.set(`video:blocked:${videoId}`, '1', 30 * 86400).catch(() => undefined),
    ]);

    return { deleted: true, id: videoId };
  }

  async getVideoRemixes(
    parentVideoId: string,
    viewerId?: string,
    limitRaw = 20,
  ): Promise<VideoFeedItemDto[]> {
    const limit = Math.min(Math.max(1, limitRaw), 50);
    const rows = await socialDb
      .select({ id: videos.id })
      .from(videos)
      .where(
        and(
          eq(videos.parentVideoId, parentVideoId),
          eq(videos.status, 'PUBLISHED'),
          eq(videos.visibility, 'PUBLIC'),
          isNull(videos.deletedAt),
        ),
      )
      .orderBy(desc(videos.likesCount), desc(videos.publishedAt))
      .limit(limit);

    return this.hydrateVideos(
      rows.map((r) => r.id),
      viewerId,
    );
  }

  async getForYouFeed(
    limitRaw = 10,
    cursorRaw?: string,
    viewerId?: string,
  ): Promise<Pick<PaginatedResponse<VideoFeedItemDto>, 'data' | 'pagination'>> {
    const limit = Math.min(Math.max(1, limitRaw), 25);
    const cursor = decodeFeedCursor(cursorRaw);
    const snapshotKey = `feed:fyp:${viewerId ?? 'guest'}:${cursor.seedTimestamp}`;

    let rankedIds: string[] | null = null;
    if (cursor.offset > 0) {
      const cachedSnapshot = await this.redis.get(snapshotKey).catch(() => null);
      if (cachedSnapshot) {
        try {
          const parsed = JSON.parse(cachedSnapshot) as unknown;
          if (Array.isArray(parsed)) {
            rankedIds = parsed.filter((id): id is string => typeof id === 'string');
          }
        } catch {
          rankedIds = null;
        }
      }
    }

    if (!rankedIds) {
      const [candidateRows, blockedIds, seenIdsList, interestRows] = await Promise.all([
        socialDb
          .select()
          .from(videos)
          .where(
            and(
              eq(videos.status, 'PUBLISHED'),
              eq(videos.visibility, 'PUBLIC'),
              isNull(videos.deletedAt),
            ),
          )
          .orderBy(desc(videos.publishedAt))
          .limit(150),
        this.accessControl.getBlockedUserIds(viewerId),
        viewerId
          ? this.redis.smembers(`feed:seen:${viewerId}`).catch(() => [] as string[])
          : Promise.resolve([] as string[]),
        viewerId
          ? socialDb
              .select({ tag: userInterests.tag, weight: userInterests.weight })
              .from(userInterests)
              .where(eq(userInterests.userId, viewerId))
              .orderBy(desc(userInterests.weight))
              .limit(40)
          : Promise.resolve([] as Array<{ tag: string; weight: number }>),
      ]);

      const visibleCandidates = candidateRows.filter((row) => !blockedIds.has(row.authorId));
      const seenSet = new Set<string>(seenIdsList);

      // Map user interest weights onto candidate videos via video_hashtags (`CS-22`)
      const affinityByVideo = new Map<string, number>();
      if (interestRows.length > 0 && visibleCandidates.length > 0) {
        const interestMap = new Map<string, number>();
        for (const row of interestRows) {
          interestMap.set(row.tag.toLowerCase(), row.weight);
        }
        const tagLinks = await socialDb
          .select({ videoId: videoHashtags.videoId, tag: hashtags.name })
          .from(videoHashtags)
          .innerJoin(hashtags, eq(videoHashtags.hashtagId, hashtags.id))
          .where(
            inArray(
              videoHashtags.videoId,
              visibleCandidates.map((c) => c.id),
            ),
          );

        for (const link of tagLinks) {
          const weight = interestMap.get(link.tag.toLowerCase());
          if (weight) {
            const current = affinityByVideo.get(link.videoId) ?? 0;
            affinityByVideo.set(link.videoId, Math.min(3.0, current + weight * 0.2));
          }
        }
      }

      const rankGroup = (group: typeof visibleCandidates) =>
        applyAuthorDiversityGuard(
          group
            .map((row) => ({
              row,
              score: scoreFeedCandidate(
                {
                  id: row.id,
                  authorId: row.authorId,
                  soundId: row.soundId,
                  viewsCount: row.viewsCount,
                  likesCount: row.likesCount,
                  commentsCount: row.commentsCount,
                  bookmarksCount: row.bookmarksCount,
                  sharesCount: row.sharesCount,
                  publishedAt: row.publishedAt ?? row.createdAt,
                  affinityBoost: affinityByVideo.get(row.id) ?? 0,
                },
                cursor.seedTimestamp,
              ),
            }))
            .sort((a, b) => b.score - a.score)
            .map((entry) => entry.row),
        );

      const unseen = visibleCandidates.filter((row) => !seenSet.has(row.id));
      const seen = visibleCandidates.filter((row) => seenSet.has(row.id));
      // Prioritize unseen videos first, appending seen videos only after unseen pool is exhausted
      const ordered = [...rankGroup(unseen), ...rankGroup(seen)];
      rankedIds = ordered.map((r) => r.id);

      if (rankedIds.length > 0) {
        await this.redis.set(snapshotKey, JSON.stringify(rankedIds), 300).catch(() => undefined);
      }
    }

    const pageIds = rankedIds.slice(cursor.offset, cursor.offset + limit);
    const hasMore = cursor.offset + limit < rankedIds.length;
    const nextCursor = hasMore
      ? encodeFeedCursor({ offset: cursor.offset + limit, seedTimestamp: cursor.seedTimestamp })
      : null;

    const hydrated = await this.hydrateVideos(pageIds, viewerId);
    return {
      data: hydrated,
      pagination: { nextCursor, hasMore, limit },
    };
  }

  async getFollowingFeed(
    viewerId: string,
    limitRaw = 10,
    cursorRaw?: string,
  ): Promise<Pick<PaginatedResponse<VideoFeedItemDto>, 'data' | 'pagination'>> {
    const limit = Math.min(Math.max(1, limitRaw), 25);
    const cursor = decodeFeedCursor(cursorRaw);

    const followedRows = await socialDb
      .select({ followingId: follows.followingId })
      .from(follows)
      .where(and(eq(follows.followerId, viewerId), eq(follows.status, 'ACTIVE')));

    if (followedRows.length === 0) {
      return { data: [], pagination: { nextCursor: null, hasMore: false, limit } };
    }

    const followingIds = followedRows.map((r) => r.followingId);
    const rows = await socialDb
      .select({ id: videos.id })
      .from(videos)
      .where(
        and(
          inArray(videos.authorId, followingIds),
          eq(videos.status, 'PUBLISHED'),
          inArray(videos.visibility, ['PUBLIC', 'FOLLOWERS']),
          isNull(videos.deletedAt),
        ),
      )
      .orderBy(desc(videos.publishedAt))
      .offset(cursor.offset)
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const hydrated = await this.hydrateVideos(
      slice.map((r) => r.id),
      viewerId,
    );

    return {
      data: hydrated,
      pagination: {
        nextCursor: hasMore
          ? encodeFeedCursor({ offset: cursor.offset + limit, seedTimestamp: cursor.seedTimestamp })
          : null,
        hasMore,
        limit,
      },
    };
  }

  async hydrateVideos(videoIds: string[], viewerId?: string): Promise<VideoFeedItemDto[]> {
    if (videoIds.length === 0) return [];

    const [rows, likedRows, bookmarkedRows, blockedIds, pendingDeltas] = await Promise.all([
      socialDb
        .select({
          video: videos,
          author: {
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
            avatarThumbhash: users.avatarThumbhash,
            isVerified: users.isVerified,
          },
          sound: {
            id: sounds.id,
            title: sounds.title,
            artistName: sounds.artistName,
            audioUrl: sounds.audioUrl,
            coverUrl: sounds.coverUrl,
            durationMs: sounds.durationMs,
            status: sounds.status,
          },
          place: {
            id: places.id,
            slug: places.slug,
            name: places.name,
            region: places.region,
          },
        })
        .from(videos)
        .innerJoin(users, eq(videos.authorId, users.id))
        .leftJoin(sounds, eq(videos.soundId, sounds.id))
        .leftJoin(places, eq(videos.placeId, places.id))
        .where(inArray(videos.id, videoIds)),
      viewerId
        ? socialDb
            .select({ videoId: videoLikes.videoId })
            .from(videoLikes)
            .where(and(eq(videoLikes.userId, viewerId), inArray(videoLikes.videoId, videoIds)))
        : Promise.resolve([]),
      viewerId
        ? socialDb
            .select({ videoId: bookmarks.videoId })
            .from(bookmarks)
            .where(and(eq(bookmarks.userId, viewerId), inArray(bookmarks.videoId, videoIds)))
        : Promise.resolve([]),
      this.accessControl.getBlockedUserIds(viewerId),
      this.counterSync.getPendingDeltas(videoIds),
    ]);

    const followersOnlyAuthors = Array.from(
      new Set(
        rows
          .filter((r) => r.video.visibility === 'FOLLOWERS' && r.video.authorId !== viewerId)
          .map((r) => r.video.authorId),
      ),
    );
    const activeFollowingSet =
      viewerId && followersOnlyAuthors.length > 0
        ? await this.accessControl.getActiveFollowingSet(viewerId, followersOnlyAuthors)
        : new Set<string>();

    const likedSet = new Set(likedRows.map((r) => r.videoId));
    const bookmarkedSet = new Set(bookmarkedRows.map((r) => r.videoId));

    const byId = new Map<string, VideoFeedItemDto>();
    for (const r of rows) {
      const isAuthor = Boolean(viewerId && viewerId === r.video.authorId);
      if (r.video.deletedAt || r.video.status === 'REMOVED') continue;
      if (!isAuthor) {
        if (r.video.status !== 'PUBLISHED') continue;
        if (blockedIds.has(r.video.authorId)) continue;
        if (r.video.visibility === 'PRIVATE') continue;
        if (r.video.visibility === 'FOLLOWERS' && !activeFollowingSet.has(r.video.authorId)) {
          continue;
        }
      }

      const delta = pendingDeltas.get(r.video.id);
      byId.set(r.video.id, {
        id: r.video.id,
        caption: r.video.caption,
        status: r.video.status as VideoFeedItemDto['status'],
        visibility: r.video.visibility as VideoFeedItemDto['visibility'],
        hlsMasterUrl: r.video.hlsMasterUrl,
        mp4FallbackUrl: r.video.mp4FallbackUrl,
        posterUrl: r.video.posterUrl,
        animatedPreviewUrl: r.video.animatedPreviewUrl,
        thumbhash: r.video.thumbhash,
        durationMs: r.video.durationMs,
        width: r.video.width,
        height: r.video.height,
        aspectRatio: r.video.aspectRatio,
        remixType: r.video.remixType as VideoFeedItemDto['remixType'],
        parentVideoId: r.video.parentVideoId,
        replyCommentId: r.video.replyCommentId,
        remixMetadata: (r.video.remixMetadata as Record<string, unknown> | null) ?? null,
        allowComments: r.video.allowComments,
        allowDuet: r.video.allowDuet,
        allowStitch: r.video.allowStitch,
        allowDownload: r.video.allowDownload,
        viewsCount: Math.max(0, r.video.viewsCount + (delta?.views ?? 0)),
        likesCount: Math.max(0, r.video.likesCount + (delta?.likes ?? 0)),
        commentsCount: Math.max(0, r.video.commentsCount + (delta?.comments ?? 0)),
        bookmarksCount: Math.max(0, r.video.bookmarksCount + (delta?.bookmarks ?? 0)),
        sharesCount: Math.max(0, r.video.sharesCount + (delta?.shares ?? 0)),
        hasLiked: likedSet.has(r.video.id),
        hasBookmarked: bookmarkedSet.has(r.video.id),
        author: r.author,
        sound: r.sound?.id
          ? {
              id: r.sound.id,
              title: r.sound.title,
              artistName: r.sound.artistName,
              audioUrl: r.sound.status === 'ACTIVE' ? r.sound.audioUrl : null,
              coverUrl: r.sound.coverUrl,
              durationMs: r.sound.durationMs,
              status: r.sound.status as 'ACTIVE' | 'MUTED' | 'REMOVED',
            }
          : null,
        place: r.place?.id ? r.place : null,
        publishedAt: r.video.publishedAt ? r.video.publishedAt.toISOString() : null,
        createdAt: r.video.createdAt.toISOString(),
      });
    }

    return videoIds.map((id) => byId.get(id)).filter((v): v is VideoFeedItemDto => Boolean(v));
  }
}
