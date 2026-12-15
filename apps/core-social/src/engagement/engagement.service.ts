import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ROUTING_KEYS,
  type BookmarkFolderDto,
  type BookmarkToggleResponseDto,
  type CommentDto,
  type LikeToggleResponseDto,
  type ShareTrackResponseDto,
  type VideoFeedItemDto,
  type WatchBatchResponseDto,
} from '@neira/contracts';
import { socialDb } from '../db/client';
import {
  bookmarkFolders,
  bookmarks,
  commentLikes,
  comments,
  hashtags,
  userInterests,
  users,
  videoHashtags,
  videoLikes,
  videos,
  watchEvents,
} from '../db/schema';
import { parseWithSchema } from '../auth/auth.validation';
import { AccessControlService } from '../common/access-control.service';
import { RedisService } from '../common/redis.service';
import { RabbitMqService } from '../common/rabbitmq.service';
import { NotificationsService } from '../notifications/notifications.service';
import { VideosService } from '../videos/videos.service';
import { CounterSyncService } from './counter-sync.service';
import { computeInterestAffinityDelta } from './hashtag-parser.util';

const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(1000),
  parentCommentId: z.string().uuid().optional(),
});

const createFolderSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

const bookmarkBodySchema = z.object({
  folderId: z.string().uuid().optional(),
});

const watchBatchSchema = z.object({
  events: z
    .array(
      z.object({
        videoId: z.string().uuid(),
        watchDurationMs: z.number().int().min(0).max(3_600_000),
        completionRatio: z.number().min(0).max(10),
        didLoop: z.boolean().default(false),
        didSkipFast: z.boolean().default(false),
        sourceFeed: z
          .enum(['FOR_YOU', 'FOLLOWING', 'PLACE', 'SOUND', 'PROFILE', 'DM'])
          .default('FOR_YOU'),
      }),
    )
    .min(1)
    .max(50),
});

const createReportSchema = z.object({
  targetType: z.enum(['VIDEO', 'COMMENT', 'USER', 'SOUND', 'DM_MESSAGE']),
  targetId: z.string().uuid(),
  reasonCode: z.string().trim().min(2).max(32),
  reasonDetails: z.string().trim().max(1000).optional(),
});

const FEED_SEEN_TTL_SEC = 7 * 24 * 60 * 60;

@Injectable()
export class EngagementService {
  constructor(
    private readonly counterSync: CounterSyncService,
    private readonly redis: RedisService,
    private readonly rabbitmq: RabbitMqService,
    private readonly notifications: NotificationsService,
    private readonly videosService: VideosService,
    private readonly accessControl: AccessControlService,
  ) {}

  // =========================================================================
  // Likes (Optimistic + Redis Write-Behind)
  // =========================================================================
  async likeVideo(userId: string, videoId: string): Promise<LikeToggleResponseDto> {
    const video = await this.accessControl.assertVideoAccessible(videoId, userId, {
      requirePublished: true,
    });

    const inserted = await socialDb
      .insert(videoLikes)
      .values({ userId, videoId })
      .onConflictDoNothing()
      .returning({ videoId: videoLikes.videoId });

    let nextCount = video.likesCount;
    if (inserted.length > 0) {
      nextCount += 1;
      await this.counterSync.incrementVideoCounter(videoId, 'likes', 1);
      await socialDb
        .update(users)
        .set({ likesReceivedCount: sql`${users.likesReceivedCount} + 1` })
        .where(eq(users.id, video.authorId));

      await this.rabbitmq
        .publish(ROUTING_KEYS.ENGAGEMENT_VIDEO_LIKED, {
          videoId,
          actorId: userId,
          authorId: video.authorId,
        })
        .catch(() =>
          this.notifications.create({
            recipientId: video.authorId,
            actorId: userId,
            type: 'LIKE',
            entityType: 'VIDEO',
            entityId: videoId,
            thumbnailUrl: video.posterUrl,
          }),
        );
    }

    return { videoId, liked: true, likesCount: nextCount };
  }

  async unlikeVideo(userId: string, videoId: string): Promise<LikeToggleResponseDto> {
    const [video] = await socialDb
      .select({ id: videos.id, authorId: videos.authorId, likesCount: videos.likesCount })
      .from(videos)
      .where(eq(videos.id, videoId))
      .limit(1);

    if (!video) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    const deleted = await socialDb
      .delete(videoLikes)
      .where(and(eq(videoLikes.userId, userId), eq(videoLikes.videoId, videoId)))
      .returning({ videoId: videoLikes.videoId });

    let nextCount = video.likesCount;
    if (deleted.length > 0) {
      nextCount = Math.max(0, nextCount - 1);
      await this.counterSync.incrementVideoCounter(videoId, 'likes', -1);
      await socialDb
        .update(users)
        .set({ likesReceivedCount: sql`GREATEST(${users.likesReceivedCount} - 1, 0)` })
        .where(eq(users.id, video.authorId));
    }

    return { videoId, liked: false, likesCount: nextCount };
  }

  // =========================================================================
  // Nested Comments (2-level threading, Pinning, Creator-Liked badge)
  // =========================================================================
  async listTopComments(
    videoId: string,
    viewerId?: string,
    limitRaw = 25,
  ): Promise<CommentDto[]> {
    await this.accessControl.assertVideoAccessible(videoId, viewerId, { requirePublished: true });
    const limit = Math.min(Math.max(1, limitRaw), 100);
    const [rows, blockedIds] = await Promise.all([
      socialDb
        .select({
          comment: comments,
          author: {
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
            avatarThumbhash: users.avatarThumbhash,
            isVerified: users.isVerified,
          },
        })
        .from(comments)
        .innerJoin(users, eq(comments.authorId, users.id))
        .where(
          and(
            eq(comments.videoId, videoId),
            isNull(comments.parentCommentId),
            eq(comments.status, 'ACTIVE'),
            isNull(comments.deletedAt),
          ),
        )
        .orderBy(desc(comments.isPinned), desc(comments.likesCount), desc(comments.createdAt))
        .limit(limit),
      this.accessControl.getBlockedUserIds(viewerId),
    ]);

    return this.attachCommentLikes(
      rows.filter((r) => !blockedIds.has(r.author.id)),
      viewerId,
    );
  }

  async listCommentReplies(
    parentCommentId: string,
    viewerId?: string,
    limitRaw = 25,
  ): Promise<CommentDto[]> {
    const [parent] = await socialDb
      .select({ videoId: comments.videoId })
      .from(comments)
      .where(and(eq(comments.id, parentCommentId), isNull(comments.deletedAt)))
      .limit(1);
    if (!parent) {
      throw new NotFoundException({ code: 'COMMENT_NOT_FOUND', message: 'Comment not found' });
    }
    await this.accessControl.assertVideoAccessible(parent.videoId, viewerId, {
      requirePublished: true,
    });

    const limit = Math.min(Math.max(1, limitRaw), 100);
    const [rows, blockedIds] = await Promise.all([
      socialDb
        .select({
          comment: comments,
          author: {
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
            avatarThumbhash: users.avatarThumbhash,
            isVerified: users.isVerified,
          },
        })
        .from(comments)
        .innerJoin(users, eq(comments.authorId, users.id))
        .where(
          and(
            eq(comments.parentCommentId, parentCommentId),
            eq(comments.status, 'ACTIVE'),
            isNull(comments.deletedAt),
          ),
        )
        .orderBy(asc(comments.createdAt))
        .limit(limit),
      this.accessControl.getBlockedUserIds(viewerId),
    ]);

    return this.attachCommentLikes(
      rows.filter((r) => !blockedIds.has(r.author.id)),
      viewerId,
    );
  }

  async createComment(
    userId: string,
    videoId: string,
    rawBody: unknown,
  ): Promise<CommentDto> {
    const dto = parseWithSchema(createCommentSchema, rawBody);

    const video = await this.accessControl.assertVideoAccessible(videoId, userId, {
      requirePublished: true,
    });
    if (!video.allowComments) {
      throw new ForbiddenException({
        code: 'COMMENTS_DISABLED',
        message: 'Comments are disabled for this video',
      });
    }

    let resolvedParentId: string | null = null;
    let parentAuthorId: string | null = null;

    if (dto.parentCommentId) {
      const [parent] = await socialDb
        .select({
          id: comments.id,
          videoId: comments.videoId,
          parentCommentId: comments.parentCommentId,
          authorId: comments.authorId,
        })
        .from(comments)
        .where(and(eq(comments.id, dto.parentCommentId), isNull(comments.deletedAt)))
        .limit(1);

      if (!parent || parent.videoId !== videoId) {
        throw new BadRequestException({
          code: 'INVALID_PARENT_COMMENT',
          message: 'Parent comment does not exist on this video',
        });
      }
      // Enforce 2-level max threading: replying to a child attaches to its top-level parent
      resolvedParentId = parent.parentCommentId ?? parent.id;
      parentAuthorId = parent.authorId;
    }

    const [created] = await socialDb.transaction(async (tx) => {
      const inserted = await tx
        .insert(comments)
        .values({
          videoId,
          authorId: userId,
          parentCommentId: resolvedParentId,
          body: dto.body,
        })
        .returning();

      if (resolvedParentId) {
        await tx
          .update(comments)
          .set({ repliesCount: sql`${comments.repliesCount} + 1` })
          .where(eq(comments.id, resolvedParentId));
      }

      return inserted;
    });

    await this.counterSync.incrementVideoCounter(videoId, 'comments', 1);

    // Notify video author (and parent commenter if replying to another user)
    await this.notifications.create({
      recipientId: video.authorId,
      actorId: userId,
      type: 'COMMENT',
      entityType: 'VIDEO',
      entityId: videoId,
      previewText: dto.body.slice(0, 120),
      thumbnailUrl: video.posterUrl,
    });

    if (parentAuthorId && parentAuthorId !== video.authorId) {
      await this.notifications.create({
        recipientId: parentAuthorId,
        actorId: userId,
        type: 'COMMENT',
        entityType: 'COMMENT',
        entityId: created.id,
        previewText: dto.body.slice(0, 120),
        thumbnailUrl: video.posterUrl,
      });
    }

    const [author] = await socialDb
      .select({
        id: users.id,
        username: users.username,
        displayName: users.displayName,
        avatarUrl: users.avatarUrl,
        avatarThumbhash: users.avatarThumbhash,
        isVerified: users.isVerified,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    return {
      id: created.id,
      videoId: created.videoId,
      parentCommentId: created.parentCommentId,
      videoReplyId: created.videoReplyId,
      body: created.body,
      isPinned: created.isPinned,
      likedByCreator: created.likedByCreator,
      likesCount: created.likesCount,
      repliesCount: created.repliesCount,
      hasLiked: false,
      author,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async toggleCommentLike(
    userId: string,
    commentId: string,
    like: boolean,
  ): Promise<{ commentId: string; liked: boolean; likedByCreator: boolean }> {
    const [comment] = await socialDb
      .select({
        id: comments.id,
        videoId: comments.videoId,
        authorId: comments.authorId,
        likedByCreator: comments.likedByCreator,
      })
      .from(comments)
      .where(and(eq(comments.id, commentId), isNull(comments.deletedAt)))
      .limit(1);

    if (!comment) {
      throw new NotFoundException({ code: 'COMMENT_NOT_FOUND', message: 'Comment not found' });
    }

    const video = await this.accessControl.assertVideoAccessible(comment.videoId, userId, {
      requirePublished: true,
    });
    if (await this.accessControl.isBlockedEitherWay(userId, comment.authorId)) {
      throw new NotFoundException({ code: 'COMMENT_NOT_FOUND', message: 'Comment not found' });
    }

    const isCreator = video.authorId === userId;
    let likedByCreator = comment.likedByCreator;

    if (like) {
      const inserted = await socialDb
        .insert(commentLikes)
        .values({ userId, commentId })
        .onConflictDoNothing()
        .returning({ commentId: commentLikes.commentId });

      if (inserted.length > 0) {
        likedByCreator = isCreator ? true : likedByCreator;
        await socialDb
          .update(comments)
          .set({
            likesCount: sql`${comments.likesCount} + 1`,
            ...(isCreator ? { likedByCreator: true } : {}),
          })
          .where(eq(comments.id, commentId));
      }
    } else {
      const deleted = await socialDb
        .delete(commentLikes)
        .where(and(eq(commentLikes.userId, userId), eq(commentLikes.commentId, commentId)))
        .returning({ commentId: commentLikes.commentId });

      if (deleted.length > 0) {
        likedByCreator = isCreator ? false : likedByCreator;
        await socialDb
          .update(comments)
          .set({
            likesCount: sql`GREATEST(${comments.likesCount} - 1, 0)`,
            ...(isCreator ? { likedByCreator: false } : {}),
          })
          .where(eq(comments.id, commentId));
      }
    }

    return { commentId, liked: like, likedByCreator };
  }

  async pinComment(userId: string, commentId: string): Promise<{ commentId: string; isPinned: true }> {
    const [comment] = await socialDb
      .select({ id: comments.id, videoId: comments.videoId, parentCommentId: comments.parentCommentId })
      .from(comments)
      .where(and(eq(comments.id, commentId), isNull(comments.deletedAt)))
      .limit(1);

    if (!comment) {
      throw new NotFoundException({ code: 'COMMENT_NOT_FOUND', message: 'Comment not found' });
    }
    if (comment.parentCommentId) {
      throw new BadRequestException({
        code: 'CANNOT_PIN_REPLY',
        message: 'Only top-level comments can be pinned',
      });
    }

    const [video] = await socialDb
      .select({ authorId: videos.authorId })
      .from(videos)
      .where(eq(videos.id, comment.videoId))
      .limit(1);

    if (!video || video.authorId !== userId) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Only the video creator can pin comments',
      });
    }

    await socialDb.transaction(async (tx) => {
      await tx
        .update(comments)
        .set({ isPinned: false })
        .where(and(eq(comments.videoId, comment.videoId), eq(comments.isPinned, true)));
      await tx.update(comments).set({ isPinned: true }).where(eq(comments.id, commentId));
    });

    return { commentId, isPinned: true };
  }

  async deleteComment(userId: string, commentId: string): Promise<{ deleted: true }> {
    const [comment] = await socialDb
      .select({
        id: comments.id,
        videoId: comments.videoId,
        authorId: comments.authorId,
        parentCommentId: comments.parentCommentId,
      })
      .from(comments)
      .where(and(eq(comments.id, commentId), isNull(comments.deletedAt)))
      .limit(1);

    if (!comment) {
      throw new NotFoundException({ code: 'COMMENT_NOT_FOUND', message: 'Comment not found' });
    }

    const [video] = await socialDb
      .select({ authorId: videos.authorId })
      .from(videos)
      .where(eq(videos.id, comment.videoId))
      .limit(1);

    if (comment.authorId !== userId && video?.authorId !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Not permitted to delete comment' });
    }

    const deleted = await socialDb
      .update(comments)
      .set({ status: 'DELETED', deletedAt: new Date() })
      .where(and(eq(comments.id, commentId), isNull(comments.deletedAt)))
      .returning({ id: comments.id });

    if (deleted.length > 0) {
      if (comment.parentCommentId) {
        await socialDb
          .update(comments)
          .set({ repliesCount: sql`GREATEST(${comments.repliesCount} - 1, 0)` })
          .where(eq(comments.id, comment.parentCommentId));
      }

      await this.counterSync.incrementVideoCounter(comment.videoId, 'comments', -1);
    }
    return { deleted: true };
  }

  // =========================================================================
  // Bookmarks & Custom Collections
  // =========================================================================
  async listBookmarkFolders(userId: string): Promise<BookmarkFolderDto[]> {
    const rows = await socialDb
      .select()
      .from(bookmarkFolders)
      .where(eq(bookmarkFolders.userId, userId))
      .orderBy(desc(bookmarkFolders.isDefault), asc(bookmarkFolders.createdAt));

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      isDefault: r.isDefault,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createBookmarkFolder(userId: string, rawBody: unknown): Promise<BookmarkFolderDto> {
    const dto = parseWithSchema(createFolderSchema, rawBody);
    const [created] = await socialDb
      .insert(bookmarkFolders)
      .values({ userId, name: dto.name, isDefault: false })
      .returning();

    return {
      id: created.id,
      name: created.name,
      isDefault: created.isDefault,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async bookmarkVideo(
    userId: string,
    videoId: string,
    rawBody: unknown,
  ): Promise<BookmarkToggleResponseDto> {
    const dto = parseWithSchema(bookmarkBodySchema, rawBody ?? {});

    const video = await this.accessControl.assertVideoAccessible(videoId, userId, {
      requirePublished: true,
    });

    if (dto.folderId) {
      const [folder] = await socialDb
        .select({ id: bookmarkFolders.id })
        .from(bookmarkFolders)
        .where(and(eq(bookmarkFolders.id, dto.folderId), eq(bookmarkFolders.userId, userId)))
        .limit(1);
      if (!folder) {
        throw new BadRequestException({ code: 'INVALID_FOLDER', message: 'Bookmark folder not found' });
      }
    }

    const inserted = await socialDb
      .insert(bookmarks)
      .values({
        userId,
        videoId,
        folderId: dto.folderId ?? null,
      })
      .onConflictDoNothing()
      .returning({ videoId: bookmarks.videoId });

    let nextCount = video.bookmarksCount;
    if (inserted.length > 0) {
      nextCount += 1;
      await this.counterSync.incrementVideoCounter(videoId, 'bookmarks', 1);
    } else if (dto.folderId !== undefined) {
      await socialDb
        .update(bookmarks)
        .set({ folderId: dto.folderId })
        .where(and(eq(bookmarks.userId, userId), eq(bookmarks.videoId, videoId)));
    }

    return {
      videoId,
      bookmarked: true,
      folderId: dto.folderId ?? null,
      bookmarksCount: nextCount,
    };
  }

  async unbookmarkVideo(userId: string, videoId: string): Promise<BookmarkToggleResponseDto> {
    const [video] = await socialDb
      .select({ id: videos.id, bookmarksCount: videos.bookmarksCount })
      .from(videos)
      .where(eq(videos.id, videoId))
      .limit(1);

    if (!video) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    const deleted = await socialDb
      .delete(bookmarks)
      .where(and(eq(bookmarks.userId, userId), eq(bookmarks.videoId, videoId)))
      .returning({ videoId: bookmarks.videoId });

    let nextCount = video.bookmarksCount;
    if (deleted.length > 0) {
      nextCount = Math.max(0, nextCount - 1);
      await this.counterSync.incrementVideoCounter(videoId, 'bookmarks', -1);
    }

    return { videoId, bookmarked: false, folderId: null, bookmarksCount: nextCount };
  }

  async listBookmarkedVideos(
    userId: string,
    folderId?: string,
    limitRaw = 24,
  ): Promise<VideoFeedItemDto[]> {
    const limit = Math.min(Math.max(1, limitRaw), 60);
    const conditions = [eq(bookmarks.userId, userId)];
    if (folderId) conditions.push(eq(bookmarks.folderId, folderId));

    const rows = await socialDb
      .select({ videoId: bookmarks.videoId })
      .from(bookmarks)
      .where(and(...conditions))
      .orderBy(desc(bookmarks.createdAt))
      .limit(limit);

    return this.videosService.hydrateVideos(
      rows.map((r) => r.videoId),
      userId,
    );
  }

  // =========================================================================
  // Shares & Watch Telemetry Batch Ingestion
  // =========================================================================
  async trackShare(videoId: string, viewerId?: string): Promise<ShareTrackResponseDto> {
    const video = await this.accessControl.assertVideoAccessible(videoId, viewerId, {
      requirePublished: true,
    });

    await this.counterSync.incrementVideoCounter(videoId, 'shares', 1);
    const webBase = (process.env.PUBLIC_WEB_BASE_URL ?? 'https://neira.app').replace(/\/$/, '');

    return {
      videoId,
      shareUrl: `${webBase}/v/${videoId}`,
      sharesCount: video.sharesCount + 1,
    };
  }

  async ingestWatchBatch(
    userId: string | undefined,
    rawBody: unknown,
  ): Promise<WatchBatchResponseDto> {
    const dto = parseWithSchema(watchBatchSchema, rawBody);

    // Filter to existing, published, non-blocked videos to prevent FK crashes and private-video probing
    const uniqueVideoIds = Array.from(new Set(dto.events.map((e) => e.videoId)));
    const [validRows, blockedIds] = await Promise.all([
      socialDb
        .select({ id: videos.id, authorId: videos.authorId, visibility: videos.visibility })
        .from(videos)
        .where(
          and(
            inArray(videos.id, uniqueVideoIds),
            eq(videos.status, 'PUBLISHED'),
            isNull(videos.deletedAt),
          ),
        ),
      this.accessControl.getBlockedUserIds(userId),
    ]);

    const allowedIds = new Set<string>();
    for (const row of validRows) {
      if (row.authorId === userId) {
        allowedIds.add(row.id);
      } else if (!blockedIds.has(row.authorId) && row.visibility !== 'PRIVATE') {
        allowedIds.add(row.id);
      }
    }

    const filteredEvents = dto.events.filter((evt) => allowedIds.has(evt.videoId));
    if (filteredEvents.length === 0) {
      return { ingested: 0 };
    }

    await socialDb.insert(watchEvents).values(
      filteredEvents.map((evt) => ({
        userId: userId ?? null,
        videoId: evt.videoId,
        watchDurationMs: evt.watchDurationMs,
        completionRatio: evt.completionRatio,
        didLoop: evt.didLoop,
        didSkipFast: evt.didSkipFast,
        sourceFeed: evt.sourceFeed,
      })),
    );

    const seenIds: string[] = [];
    for (const evt of filteredEvents) {
      seenIds.push(evt.videoId);
      await this.counterSync.incrementVideoCounter(evt.videoId, 'views', 1);
    }

    if (userId && seenIds.length > 0) {
      const seenKey = `feed:seen:${userId}`;
      await this.redis.sadd(seenKey, ...seenIds).catch(() => undefined);
      await this.redis.expire(seenKey, FEED_SEEN_TTL_SEC).catch(() => undefined);

      // Update user_interests weights for hashtags belonging to watched videos
      const tagRows = await socialDb
        .select({ videoId: videoHashtags.videoId, tag: hashtags.name })
        .from(videoHashtags)
        .innerJoin(hashtags, eq(videoHashtags.hashtagId, hashtags.id))
        .where(inArray(videoHashtags.videoId, seenIds));

      const tagDeltas = new Map<string, number>();
      const tagsByVideo = new Map<string, string[]>();
      for (const row of tagRows) {
        const list = tagsByVideo.get(row.videoId) ?? [];
        list.push(row.tag);
        tagsByVideo.set(row.videoId, list);
      }

      for (const evt of filteredEvents) {
        const delta = computeInterestAffinityDelta(evt);
        for (const tag of tagsByVideo.get(evt.videoId) ?? []) {
          tagDeltas.set(tag, (tagDeltas.get(tag) ?? 0) + delta);
        }
      }

      for (const [tag, delta] of tagDeltas.entries()) {
        await socialDb
          .insert(userInterests)
          .values({ userId, tag, weight: Math.max(0.1, 1.0 + delta) })
          .onConflictDoUpdate({
            target: [userInterests.userId, userInterests.tag],
            set: {
              weight: sql`GREATEST(0.1, LEAST(10.0, ${userInterests.weight} + ${delta}))`,
              updatedAt: new Date(),
            },
          });
      }
    }

    return { ingested: filteredEvents.length };
  }

  async submitReport(
    reporterId: string,
    rawBody: unknown,
    correlationId?: string,
  ): Promise<{ reportId: string; status: 'SUBMITTED' }> {
    const dto = parseWithSchema(createReportSchema, rawBody);
    const reportId = randomUUID();
    const highPriorityReasons = new Set(['CSAM', 'SELF_HARM', 'VIOLENCE', 'TERRORISM']);
    const normalizedReason = dto.reasonCode.toUpperCase();

    await this.rabbitmq
      .publish(
        ROUTING_KEYS.REPORT_CREATED,
        {
          reportId,
          reporterId,
          targetType: dto.targetType,
          targetId: dto.targetId,
          reasonCode: normalizedReason,
          reasonDetails: dto.reasonDetails,
          priority: highPriorityReasons.has(normalizedReason) ? 'URGENT' : 'NORMAL',
        },
        correlationId,
      )
      .catch(() => undefined);

    return { reportId, status: 'SUBMITTED' };
  }

  private async attachCommentLikes(
    rows: Array<{
      comment: typeof comments.$inferSelect;
      author: {
        id: string;
        username: string;
        displayName: string;
        avatarUrl: string | null;
        avatarThumbhash: string | null;
        isVerified: boolean;
      };
    }>,
    viewerId?: string,
  ): Promise<CommentDto[]> {
    const likedSet = new Set<string>();
    if (viewerId && rows.length > 0) {
      const liked = await socialDb
        .select({ commentId: commentLikes.commentId })
        .from(commentLikes)
        .where(
          and(
            eq(commentLikes.userId, viewerId),
            inArray(
              commentLikes.commentId,
              rows.map((r) => r.comment.id),
            ),
          ),
        );
      liked.forEach((l) => likedSet.add(l.commentId));
    }

    return rows.map((r) => ({
      id: r.comment.id,
      videoId: r.comment.videoId,
      parentCommentId: r.comment.parentCommentId,
      videoReplyId: r.comment.videoReplyId,
      body: r.comment.body,
      isPinned: r.comment.isPinned,
      likedByCreator: r.comment.likedByCreator,
      likesCount: r.comment.likesCount,
      repliesCount: r.comment.repliesCount,
      hasLiked: likedSet.has(r.comment.id),
      author: r.author,
      createdAt: r.comment.createdAt.toISOString(),
    }));
  }
}
