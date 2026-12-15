import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type {
  AdminCollectionRowDto,
  AdminPlaceRowDto,
  AdminSocialUserRowDto,
  AdminSoundRowDto,
  AdminVideoRowDto,
  ModerationCommentRemovedPayload,
  ModerationMessageRemovedPayload,
  ModerationSoundMutedPayload,
  ModerationUserSuspendedPayload,
  ModerationVideoRemovedPayload,
  ModerationVideoShadowRestrictedPayload,
} from '@neira/contracts';
import { socialDb } from '../db/client';
import {
  authSessions,
  collectionVideos,
  comments,
  curatedCollections,
  messages,
  places,
  sounds,
  users,
  videos,
} from '../db/schema';
import { parseWithSchema } from '../auth/auth.validation';
import { RedisService } from '../common/redis.service';
import { NotificationsService } from '../notifications/notifications.service';
import { isValidLatLng, slugifyPlaceName } from '../places/geo.util';

const updateUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'BANNED']),
});

const moderateVideoSchema = z.object({
  action: z.enum(['RESTORE', 'SHADOW_RESTRICT', 'REMOVE']),
});

const muteSoundSchema = z.object({
  muted: z.boolean(),
});

const createPlaceSchema = z.object({
  name: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(120).optional(),
  region: z.string().trim().min(2).max(160).default('Banda Neira, Maluku'),
  countryCode: z.string().trim().min(2).max(4).default('ID'),
  category: z
    .enum(['ISLAND', 'HERITAGE', 'CULINARY', 'NATURE', 'CITY', 'OTHER'])
    .default('HERITAGE'),
  description: z.string().trim().max(1500).optional(),
  coverUrl: z.string().trim().url().max(1000).optional(),
  latitude: z.coerce.number(),
  longitude: z.coerce.number(),
  isVerified: z.boolean().default(true),
  isFeatured: z.boolean().default(false),
});

const updatePlaceSchema = createPlaceSchema.partial();

const createCollectionSchema = z.object({
  title: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(120).optional(),
  subtitle: z.string().trim().max(500).optional(),
  coverUrl: z.string().trim().url().max(1000).optional(),
  regionTag: z.string().trim().max(80).default('Banda Neira'),
  placeId: z.string().uuid().nullable().optional(),
  isFeatured: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(10),
});

const updateCollectionSchema = createCollectionSchema.partial();

const addCollectionVideoSchema = z.object({
  videoId: z.string().uuid(),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
});

@Injectable()
export class AdminContentService {
  constructor(
    private readonly redis: RedisService,
    private readonly notifications: NotificationsService,
  ) {}

  // =========================================================================
  // RabbitMQ Moderation Event Handlers (admin-rbac -> core-social)
  // =========================================================================

  async applyVideoRemoved(payload: ModerationVideoRemovedPayload): Promise<void> {
    const [updated] = await socialDb
      .update(videos)
      .set({ status: 'REMOVED', deletedAt: new Date() })
      .where(eq(videos.id, payload.videoId))
      .returning({ authorId: videos.authorId });
    await this.redis.del(`video:meta:${payload.videoId}`).catch(() => undefined);
    await this.redis.set(`video:blocked:${payload.videoId}`, '1', 30 * 86400).catch(() => undefined);

    const recipientId = updated?.authorId ?? payload.authorId;
    if (recipientId) {
      await this.notifications
        .create({
          recipientId,
          type: 'SYSTEM',
          entityType: 'VIDEO',
          entityId: payload.videoId,
          previewText: `Your video was removed by moderation: ${payload.reason}`,
        })
        .catch(() => undefined);
    }
  }

  async applyVideoShadowRestricted(
    payload: ModerationVideoShadowRestrictedPayload,
  ): Promise<void> {
    const [updated] = await socialDb
      .update(videos)
      .set({ status: 'SHADOW_RESTRICTED' })
      .where(eq(videos.id, payload.videoId))
      .returning({ authorId: videos.authorId });
    await this.redis.del(`video:meta:${payload.videoId}`).catch(() => undefined);

    if (updated?.authorId) {
      await this.notifications
        .create({
          recipientId: updated.authorId,
          type: 'SYSTEM',
          entityType: 'VIDEO',
          entityId: payload.videoId,
          previewText: `Your video reach has been limited by moderation: ${payload.reason}`,
        })
        .catch(() => undefined);
    }
  }

  async applyUserStatusChange(payload: ModerationUserSuspendedPayload): Promise<void> {
    await socialDb
      .update(users)
      .set({ status: payload.status, updatedAt: new Date() })
      .where(eq(users.id, payload.userId));

    if (payload.status === 'SUSPENDED' || payload.status === 'BANNED') {
      await socialDb
        .update(authSessions)
        .set({ revokedAt: new Date(), revokedReason: 'BANNED' })
        .where(and(eq(authSessions.userId, payload.userId), isNull(authSessions.revokedAt)));
      await this.redis.revokeUserTokensBefore(payload.userId).catch(() => undefined);
    }
  }

  async applySoundMuted(payload: ModerationSoundMutedPayload): Promise<void> {
    await socialDb
      .update(sounds)
      .set({ status: payload.muted ? 'MUTED' : 'ACTIVE' })
      .where(eq(sounds.id, payload.soundId));
  }

  async applyCommentRemoved(payload: ModerationCommentRemovedPayload): Promise<void> {
    const [removed] = await socialDb
      .update(comments)
      .set({ status: 'REMOVED', deletedAt: new Date() })
      .where(and(eq(comments.id, payload.commentId), isNull(comments.deletedAt)))
      .returning({
        id: comments.id,
        videoId: comments.videoId,
        authorId: comments.authorId,
        parentCommentId: comments.parentCommentId,
      });

    if (removed) {
      if (removed.parentCommentId) {
        await socialDb
          .update(comments)
          .set({ repliesCount: sql`GREATEST(${comments.repliesCount} - 1, 0)` })
          .where(eq(comments.id, removed.parentCommentId));
      }
      await socialDb
        .update(videos)
        .set({ commentsCount: sql`GREATEST(${videos.commentsCount} - 1, 0)` })
        .where(eq(videos.id, removed.videoId));
      await this.redis.del(`video:meta:${removed.videoId}`).catch(() => undefined);

      await this.notifications
        .create({
          recipientId: removed.authorId,
          type: 'SYSTEM',
          entityType: 'COMMENT',
          entityId: removed.id,
          previewText: `Your comment was removed by moderation: ${payload.reason}`,
        })
        .catch(() => undefined);
    }
  }

  async applyMessageRemoved(payload: ModerationMessageRemovedPayload): Promise<void> {
    const [removed] = await socialDb
      .update(messages)
      .set({ deletedAt: new Date(), body: null, mediaUrl: null })
      .where(and(eq(messages.id, payload.messageId), isNull(messages.deletedAt)))
      .returning({
        id: messages.id,
        conversationId: messages.conversationId,
        senderId: messages.senderId,
      });

    if (removed) {
      await this.notifications
        .create({
          recipientId: removed.senderId,
          type: 'SYSTEM',
          entityType: 'MESSAGE',
          entityId: removed.id,
          previewText: `A direct message was removed by moderation: ${payload.reason}`,
        })
        .catch(() => undefined);
    }
  }

  // =========================================================================
  // Social Users & Videos & Sounds Management
  // =========================================================================

  async listUsers(query?: string): Promise<AdminSocialUserRowDto[]> {
    const q = query?.trim();
    const rows = await socialDb
      .select()
      .from(users)
      .where(
        q
          ? or(
              ilike(users.username, `%${q}%`),
              ilike(users.displayName, `%${q}%`),
              ilike(users.email, `%${q}%`),
              ilike(users.phone, `%${q}%`),
            )
          : undefined,
      )
      .orderBy(desc(users.createdAt))
      .limit(100);

    return rows.map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      email: u.email,
      phone: u.phone,
      status: u.status,
      isVerified: u.isVerified,
      followersCount: u.followersCount,
      likesReceivedCount: u.likesReceivedCount,
      createdAt: u.createdAt.toISOString(),
    }));
  }

  async setUserStatus(userId: string, rawBody: unknown): Promise<{ id: string; status: string }> {
    const dto = parseWithSchema(updateUserStatusSchema, rawBody);
    const [updated] = await socialDb
      .update(users)
      .set({ status: dto.status, updatedAt: new Date() })
      .where(eq(users.id, userId))
      .returning({ id: users.id, status: users.status });

    if (!updated) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }

    if (dto.status === 'SUSPENDED' || dto.status === 'BANNED') {
      await socialDb
        .update(authSessions)
        .set({ revokedAt: new Date(), revokedReason: 'BANNED' })
        .where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)));
      await this.redis.revokeUserTokensBefore(userId).catch(() => undefined);
    }
    return updated;
  }

  async listVideos(query?: string, status?: string): Promise<AdminVideoRowDto[]> {
    const conditions = [];
    if (query?.trim()) {
      conditions.push(ilike(videos.caption, `%${query.trim()}%`));
    }
    if (status && status !== 'ALL') {
      conditions.push(eq(videos.status, status.toUpperCase()));
    }

    const rows = await socialDb
      .select({
        id: videos.id,
        authorId: videos.authorId,
        authorUsername: users.username,
        caption: videos.caption,
        status: videos.status,
        visibility: videos.visibility,
        hlsMasterUrl: videos.hlsMasterUrl,
        posterUrl: videos.posterUrl,
        viewsCount: videos.viewsCount,
        likesCount: videos.likesCount,
        createdAt: videos.createdAt,
      })
      .from(videos)
      .innerJoin(users, eq(videos.authorId, users.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(videos.createdAt))
      .limit(100);

    return rows.map((v) => ({
      ...v,
      createdAt: v.createdAt.toISOString(),
    }));
  }

  async moderateVideo(videoId: string, rawBody: unknown): Promise<{ id: string; status: string }> {
    const dto = parseWithSchema(moderateVideoSchema, rawBody);
    const patch =
      dto.action === 'REMOVE'
        ? { status: 'REMOVED', deletedAt: new Date() }
        : dto.action === 'SHADOW_RESTRICT'
          ? { status: 'SHADOW_RESTRICTED' }
          : { status: 'PUBLISHED', deletedAt: null };

    const [updated] = await socialDb
      .update(videos)
      .set(patch)
      .where(eq(videos.id, videoId))
      .returning({
        id: videos.id,
        authorId: videos.authorId,
        status: videos.status,
        visibility: videos.visibility,
      });

    if (!updated) {
      throw new NotFoundException({ code: 'VIDEO_NOT_FOUND', message: 'Video not found' });
    }

    await this.redis.del(`video:meta:${videoId}`).catch(() => undefined);
    if (dto.action === 'REMOVE') {
      await this.redis.set(`video:blocked:${videoId}`, '1', 30 * 86400).catch(() => undefined);
    } else if (dto.action === 'RESTORE' && updated.visibility === 'PUBLIC') {
      await this.redis.del(`video:blocked:${videoId}`).catch(() => undefined);
    }

    await this.notifications
      .create({
        recipientId: updated.authorId,
        type: 'SYSTEM',
        entityType: 'VIDEO',
        entityId: updated.id,
        previewText:
          dto.action === 'REMOVE'
            ? 'Your video was removed by moderation.'
            : dto.action === 'SHADOW_RESTRICT'
              ? 'Your video reach has been limited by moderation.'
              : 'Your video has been restored by moderation.',
      })
      .catch(() => undefined);

    return { id: updated.id, status: updated.status };
  }

  async listSounds(query?: string): Promise<AdminSoundRowDto[]> {
    const q = query?.trim();
    const rows = await socialDb
      .select()
      .from(sounds)
      .where(
        q ? or(ilike(sounds.title, `%${q}%`), ilike(sounds.artistName, `%${q}%`)) : undefined,
      )
      .orderBy(desc(sounds.usageCount))
      .limit(100);

    return rows.map((s) => ({
      id: s.id,
      title: s.title,
      artistName: s.artistName,
      durationMs: s.durationMs,
      usageCount: s.usageCount,
      isMuted: s.status === 'MUTED',
      isOriginal: s.isOriginal,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  async setSoundMuted(soundId: string, rawBody: unknown): Promise<{ id: string; isMuted: boolean }> {
    const dto = parseWithSchema(muteSoundSchema, rawBody);
    const [updated] = await socialDb
      .update(sounds)
      .set({ status: dto.muted ? 'MUTED' : 'ACTIVE' })
      .where(eq(sounds.id, soundId))
      .returning({ id: sounds.id, status: sounds.status });

    if (!updated) {
      throw new NotFoundException({ code: 'SOUND_NOT_FOUND', message: 'Sound not found' });
    }
    return { id: updated.id, isMuted: updated.status === 'MUTED' };
  }

  // =========================================================================
  // Banda Neira Places & Curated Story Collections Builder
  // =========================================================================

  async listPlaces(): Promise<AdminPlaceRowDto[]> {
    const rows = await socialDb
      .select()
      .from(places)
      .orderBy(desc(places.isFeatured), asc(places.name))
      .limit(200);

    return rows.map((p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      region: p.region,
      countryCode: p.countryCode,
      category: p.category,
      description: p.description,
      coverUrl: p.coverUrl,
      latitude: p.latitude,
      longitude: p.longitude,
      isVerified: p.isVerified,
      isFeatured: p.isFeatured,
      videosCount: p.videosCount,
      createdAt: p.createdAt.toISOString(),
    }));
  }

  async createPlace(rawBody: unknown): Promise<AdminPlaceRowDto> {
    const dto = parseWithSchema(createPlaceSchema, rawBody);
    if (!isValidLatLng(dto.latitude, dto.longitude)) {
      throw new BadRequestException({
        code: 'INVALID_COORDINATES',
        message: 'Latitude must be [-90..90] and longitude must be [-180..180]',
      });
    }
    const slug = slugifyPlaceName(dto.slug ?? dto.name);
    const existing = await socialDb
      .select({ id: places.id })
      .from(places)
      .where(eq(places.slug, slug))
      .limit(1);
    if (existing.length > 0) {
      throw new ConflictException({
        code: 'PLACE_SLUG_EXISTS',
        message: `Place with slug "${slug}" already exists`,
      });
    }

    const [created] = await socialDb
      .insert(places)
      .values({
        slug,
        name: dto.name,
        region: dto.region,
        countryCode: dto.countryCode.toUpperCase(),
        category: dto.category.toUpperCase(),
        description: dto.description ?? null,
        coverUrl: dto.coverUrl ?? null,
        latitude: dto.latitude,
        longitude: dto.longitude,
        location: { x: dto.longitude, y: dto.latitude },
        isVerified: dto.isVerified,
        isFeatured: dto.isFeatured,
      })
      .returning();

    return {
      id: created.id,
      slug: created.slug,
      name: created.name,
      region: created.region,
      countryCode: created.countryCode,
      category: created.category,
      description: created.description,
      coverUrl: created.coverUrl,
      latitude: created.latitude,
      longitude: created.longitude,
      isVerified: created.isVerified,
      isFeatured: created.isFeatured,
      videosCount: created.videosCount,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async updatePlace(placeId: string, rawBody: unknown): Promise<AdminPlaceRowDto> {
    const dto = parseWithSchema(updatePlaceSchema, rawBody);
    const [existing] = await socialDb
      .select()
      .from(places)
      .where(eq(places.id, placeId))
      .limit(1);
    if (!existing) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Place not found' });
    }

    const lat = dto.latitude ?? existing.latitude;
    const lng = dto.longitude ?? existing.longitude;
    if (!isValidLatLng(lat, lng)) {
      throw new BadRequestException({ code: 'INVALID_COORDINATES', message: 'Invalid lat/lng' });
    }

    const [updated] = await socialDb
      .update(places)
      .set({
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.region !== undefined ? { region: dto.region } : {}),
        ...(dto.category !== undefined ? { category: dto.category.toUpperCase() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.coverUrl !== undefined ? { coverUrl: dto.coverUrl } : {}),
        latitude: lat,
        longitude: lng,
        location: { x: lng, y: lat },
        ...(dto.isVerified !== undefined ? { isVerified: dto.isVerified } : {}),
        ...(dto.isFeatured !== undefined ? { isFeatured: dto.isFeatured } : {}),
      })
      .where(eq(places.id, placeId))
      .returning();

    return {
      id: updated.id,
      slug: updated.slug,
      name: updated.name,
      region: updated.region,
      countryCode: updated.countryCode,
      category: updated.category,
      description: updated.description,
      coverUrl: updated.coverUrl,
      latitude: updated.latitude,
      longitude: updated.longitude,
      isVerified: updated.isVerified,
      isFeatured: updated.isFeatured,
      videosCount: updated.videosCount,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async deletePlace(placeId: string): Promise<{ deleted: true; id: string }> {
    const deleted = await socialDb
      .delete(places)
      .where(eq(places.id, placeId))
      .returning({ id: places.id });
    if (deleted.length === 0) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Place not found' });
    }
    return { deleted: true, id: placeId };
  }

  async listCollections(): Promise<AdminCollectionRowDto[]> {
    const [rows, counts] = await Promise.all([
      socialDb
        .select()
        .from(curatedCollections)
        .orderBy(asc(curatedCollections.sortOrder), desc(curatedCollections.createdAt))
        .limit(100),
      socialDb
        .select({ collectionId: collectionVideos.collectionId, total: count() })
        .from(collectionVideos)
        .groupBy(collectionVideos.collectionId),
    ]);

    const countMap = new Map<string, number>();
    for (const c of counts) {
      countMap.set(c.collectionId, Number(c.total));
    }

    return rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      title: c.title,
      subtitle: c.subtitle,
      description: c.regionTag,
      coverUrl: c.coverUrl,
      placeId: c.placeId,
      isFeatured: c.isPublished,
      sortOrder: c.sortOrder,
      itemsCount: countMap.get(c.id) ?? 0,
      createdAt: c.createdAt.toISOString(),
    }));
  }

  async createCollection(
    rawBody: unknown,
    curatedByAdminId?: string,
  ): Promise<AdminCollectionRowDto> {
    const dto = parseWithSchema(createCollectionSchema, rawBody);
    const slug = slugifyPlaceName(dto.slug ?? dto.title);

    const existing = await socialDb
      .select({ id: curatedCollections.id })
      .from(curatedCollections)
      .where(eq(curatedCollections.slug, slug))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictException({
        code: 'COLLECTION_SLUG_EXISTS',
        message: `Collection with slug "${slug}" already exists`,
      });
    }

    const [created] = await socialDb
      .insert(curatedCollections)
      .values({
        slug,
        title: dto.title,
        subtitle: dto.subtitle ?? null,
        coverUrl: dto.coverUrl ?? null,
        regionTag: dto.regionTag,
        placeId: dto.placeId ?? null,
        isPublished: dto.isFeatured,
        sortOrder: dto.sortOrder,
        curatedByAdminId: curatedByAdminId ?? null,
      })
      .returning();

    return {
      id: created.id,
      slug: created.slug,
      title: created.title,
      subtitle: created.subtitle,
      description: created.regionTag,
      coverUrl: created.coverUrl,
      placeId: created.placeId,
      isFeatured: created.isPublished,
      sortOrder: created.sortOrder,
      itemsCount: 0,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async updateCollection(collectionId: string, rawBody: unknown): Promise<AdminCollectionRowDto> {
    const dto = parseWithSchema(updateCollectionSchema, rawBody);
    const [updated] = await socialDb
      .update(curatedCollections)
      .set({
        ...(dto.title !== undefined ? { title: dto.title } : {}),
        ...(dto.subtitle !== undefined ? { subtitle: dto.subtitle } : {}),
        ...(dto.coverUrl !== undefined ? { coverUrl: dto.coverUrl } : {}),
        ...(dto.regionTag !== undefined ? { regionTag: dto.regionTag } : {}),
        ...(dto.placeId !== undefined ? { placeId: dto.placeId } : {}),
        ...(dto.isFeatured !== undefined ? { isPublished: dto.isFeatured } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        updatedAt: new Date(),
      })
      .where(eq(curatedCollections.id, collectionId))
      .returning();

    if (!updated) {
      throw new NotFoundException({
        code: 'COLLECTION_NOT_FOUND',
        message: 'Curated collection not found',
      });
    }

    const [itemCountRow] = await socialDb
      .select({ total: count() })
      .from(collectionVideos)
      .where(eq(collectionVideos.collectionId, collectionId));

    return {
      id: updated.id,
      slug: updated.slug,
      title: updated.title,
      subtitle: updated.subtitle,
      description: updated.regionTag,
      coverUrl: updated.coverUrl,
      placeId: updated.placeId,
      isFeatured: updated.isPublished,
      sortOrder: updated.sortOrder,
      itemsCount: Number(itemCountRow?.total ?? 0),
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async addVideoToCollection(
    collectionId: string,
    rawBody: unknown,
  ): Promise<{ collectionId: string; videoId: string }> {
    const dto = parseWithSchema(addCollectionVideoSchema, rawBody);
    await socialDb
      .insert(collectionVideos)
      .values({ collectionId, videoId: dto.videoId, sortOrder: dto.sortOrder })
      .onConflictDoUpdate({
        target: [collectionVideos.collectionId, collectionVideos.videoId],
        set: { sortOrder: dto.sortOrder },
      });
    return { collectionId, videoId: dto.videoId };
  }

  async deleteCollection(collectionId: string): Promise<{ deleted: true; id: string }> {
    const deleted = await socialDb
      .delete(curatedCollections)
      .where(eq(curatedCollections.id, collectionId))
      .returning({ id: curatedCollections.id });
    if (deleted.length === 0) {
      throw new NotFoundException({
        code: 'COLLECTION_NOT_FOUND',
        message: 'Curated collection not found',
      });
    }
    return { deleted: true, id: collectionId };
  }
}
