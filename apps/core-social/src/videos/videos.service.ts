import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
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
  users,
  videoHashtags,
  videoLikes,
  videos,
} from '../db/schema';
import { extractHashtags } from '../engagement/hashtag-parser.util';
import { validateRemixRequest } from './remix.util';
import { parseWithSchema } from '../auth/auth.validation';
import { RedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';
import { RabbitMqService } from '../common/rabbitmq.service';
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
  contentType: z.string().default('video/mp4'),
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

const VIDEO_META_TTL_SEC = 600;

@Injectable()
export class VideosService {
  constructor(
    private readonly storage: StorageService,
    private readonly redis: RedisService,
    private readonly rabbitmq: RabbitMqService,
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
      await socialDb
        .update(comments)
        .set({ videoReplyId: created.id })
        .where(eq(comments.id, dto.replyCommentId));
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
    if (head.sizeBytes && head.sizeBytes > MAX_UPLOAD_SIZE_BYTES) {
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

    await socialDb
      .update(videos)
      .set({ status: 'PROCESSING' })
      .where(eq(videos.id, videoId));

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
      .select({ id: videos.id, authorId: videos.authorId, soundId: videos.soundId, status: videos.status })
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

      const [createdSound] = await socialDb
        .insert(sounds)
        .values({
          creatorId: existing.authorId,
          sourceVideoId: existing.id,
          title: `Original Sound - @${author?.username ?? 'neira'}`,
          artistName: author?.displayName ?? 'Neira Creator',
          audioUrl: payload.extractedAudio.audioUrl,
          coverUrl: author?.avatarUrl ?? payload.posterUrl,
          waveformPeaks: payload.extractedAudio.waveformPeaks,
          durationMs: payload.extractedAudio.durationMs,
          isOriginal: true,
          usageCount: 1,
        })
        .returning({ id: sounds.id });

      resolvedSoundId = createdSound.id;
    }

    const aspectRatio = payload.height > 0 ? Number((payload.width / payload.height).toFixed(4)) : 0.5625;

    await socialDb
      .update(videos)
      .set({
        status: existing.status === 'REMOVED' ? 'REMOVED' : 'PUBLISHED',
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

    await this.redis.del(`video:meta:${payload.videoId}`).catch(() => undefined);
  }

  async handleTranscodeFailed(payload: MediaTranscodeFailedPayload): Promise<void> {
    if (!payload.isFatal) return;
    await socialDb
      .update(videos)
      .set({ status: 'FAILED' })
      .where(eq(videos.id, payload.videoId));
    await this.redis.del(`video:meta:${payload.videoId}`).catch(() => undefined);
  }

  async getVideoById(videoId: string): Promise<VideoFeedItemDto> {
    const cached = await this.redis.get(`video:meta:${videoId}`).catch(() => null);
    if (cached) {
      return JSON.parse(cached) as VideoFeedItemDto;
    }

    const items = await this.hydrateVideos([videoId]);
    if (items.length === 0) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    await this.redis
      .set(`video:meta:${videoId}`, JSON.stringify(items[0]), VIDEO_META_TTL_SEC)
      .catch(() => undefined);

    return items[0];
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

    const candidateRows = await socialDb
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
      .limit(120);

    const scored = candidateRows
      .map((row) => ({
        row,
        score: scoreFeedCandidate({
          id: row.id,
          authorId: row.authorId,
          soundId: row.soundId,
          viewsCount: row.viewsCount,
          likesCount: row.likesCount,
          commentsCount: row.commentsCount,
          bookmarksCount: row.bookmarksCount,
          sharesCount: row.sharesCount,
          publishedAt: row.publishedAt ?? row.createdAt,
        }),
      }))
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.row);

    const diversified = applyAuthorDiversityGuard(scored);
    const pageRows = diversified.slice(cursor.offset, cursor.offset + limit);
    const hasMore = cursor.offset + limit < diversified.length;
    const nextCursor = hasMore
      ? encodeFeedCursor({ offset: cursor.offset + limit, seedTimestamp: cursor.seedTimestamp })
      : null;

    const hydrated = await this.hydrateVideos(
      pageRows.map((r) => r.id),
      viewerId,
    );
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

    const [rows, likedRows, bookmarkedRows] = await Promise.all([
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
    ]);

    const likedSet = new Set(likedRows.map((r) => r.videoId));
    const bookmarkedSet = new Set(bookmarkedRows.map((r) => r.videoId));

    const byId = new Map<string, VideoFeedItemDto>();
    for (const r of rows) {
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
        allowComments: r.video.allowComments,
        allowDuet: r.video.allowDuet,
        allowStitch: r.video.allowStitch,
        allowDownload: r.video.allowDownload,
        viewsCount: r.video.viewsCount,
        likesCount: r.video.likesCount,
        commentsCount: r.video.commentsCount,
        bookmarksCount: r.video.bookmarksCount,
        sharesCount: r.video.sharesCount,
        hasLiked: likedSet.has(r.video.id),
        hasBookmarked: bookmarkedSet.has(r.video.id),
        author: r.author,
        sound: r.sound?.id ? r.sound : null,
        place: r.place?.id ? r.place : null,
        publishedAt: r.video.publishedAt ? r.video.publishedAt.toISOString() : null,
        createdAt: r.video.createdAt.toISOString(),
      });
    }

    return videoIds.map((id) => byId.get(id)).filter((v): v is VideoFeedItemDto => Boolean(v));
  }
}
