import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import type { UserProfileDto, VideoFeedItemDto } from '@neira/contracts';
import { socialDb } from '../db/client';
import { authSessions, follows, userBlocks, userMutes, users, videoLikes, videos } from '../db/schema';
import { toUserProfileDto } from '../auth/auth.service';
import { parseWithSchema, updateProfileSchema } from '../auth/auth.validation';
import { AccessControlService } from '../common/access-control.service';
import { NotificationsService } from '../notifications/notifications.service';
import { VideosService } from '../videos/videos.service';

export interface ActiveUserSessionDto {
  id: string;
  deviceId: string | null;
  deviceName: string | null;
  platform: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly accessControl: AccessControlService,
    private readonly notifications: NotificationsService,
    private readonly videosService: VideosService,
  ) {}

  async getById(userId: string): Promise<UserProfileDto> {
    const [user] = await socialDb.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    return toUserProfileDto(user, undefined, true);
  }

  async getByUsername(username: string, viewerId?: string): Promise<UserProfileDto> {
    const [user] = await socialDb
      .select()
      .from(users)
      .where(eq(users.username, username.toLowerCase()))
      .limit(1);

    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }

    if (viewerId && viewerId !== user.id) {
      if (await this.accessControl.isBlockedEitherWay(viewerId, user.id)) {
        throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
      }
    }

    let isFollowing: boolean | undefined;
    if (viewerId && viewerId !== user.id) {
      const [row] = await socialDb
        .select({ followerId: follows.followerId })
        .from(follows)
        .where(
          and(
            eq(follows.followerId, viewerId),
            eq(follows.followingId, user.id),
            eq(follows.status, 'ACTIVE'),
          ),
        )
        .limit(1);
      isFollowing = Boolean(row);
    }

    return toUserProfileDto(user, isFollowing);
  }

  async updateMe(userId: string, rawBody: unknown): Promise<UserProfileDto> {
    const dto = parseWithSchema(updateProfileSchema, rawBody);
    const [updated] = await socialDb
      .update(users)
      .set({
        ...(dto.displayName !== undefined ? { displayName: dto.displayName } : {}),
        ...(dto.bio !== undefined ? { bio: dto.bio } : {}),
        ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
        ...(dto.isPrivate !== undefined ? { isPrivate: dto.isPrivate } : {}),
        ...(dto.dmPrivacy !== undefined ? { dmPrivacy: dto.dmPrivacy } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    if (!updated) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    return toUserProfileDto(updated, undefined, true);
  }

  async follow(
    followerId: string,
    targetUserId: string,
  ): Promise<{ following: boolean; status: 'ACTIVE' | 'PENDING' }> {
    if (followerId === targetUserId) {
      throw new BadRequestException({
        code: 'CANNOT_FOLLOW_SELF',
        message: 'You cannot follow your own account',
      });
    }

    const [target] = await socialDb
      .select({ id: users.id, isPrivate: users.isPrivate, status: users.status })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!target || target.status !== 'ACTIVE') {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Target user not found' });
    }

    if (await this.accessControl.isBlockedEitherWay(followerId, targetUserId)) {
      throw new ForbiddenException({
        code: 'USER_BLOCKED',
        message: 'Cannot follow this user due to block settings',
      });
    }

    const followStatus = target.isPrivate ? 'PENDING' : 'ACTIVE';
    let didInsert = false;

    await socialDb.transaction(async (tx) => {
      const inserted = await tx
        .insert(follows)
        .values({ followerId, followingId: targetUserId, status: followStatus })
        .onConflictDoNothing()
        .returning({ followerId: follows.followerId });

      if (inserted.length > 0) {
        didInsert = true;
        if (followStatus === 'ACTIVE') {
          await tx
            .update(users)
            .set({ followersCount: sql`${users.followersCount} + 1` })
            .where(eq(users.id, targetUserId));
          await tx
            .update(users)
            .set({ followingCount: sql`${users.followingCount} + 1` })
            .where(eq(users.id, followerId));
        }
      }
    });

    if (didInsert) {
      await this.notifications
        .create({
          recipientId: targetUserId,
          actorId: followerId,
          type: 'FOLLOW',
          entityType: 'USER',
          entityId: followerId,
          previewText:
            followStatus === 'PENDING' ? 'requested to follow you' : 'started following you',
        })
        .catch(() => undefined);
    }

    return { following: followStatus === 'ACTIVE', status: followStatus };
  }

  async unfollow(followerId: string, targetUserId: string): Promise<{ following: false }> {
    await socialDb.transaction(async (tx) => {
      const deleted = await tx
        .delete(follows)
        .where(and(eq(follows.followerId, followerId), eq(follows.followingId, targetUserId)))
        .returning({ status: follows.status });

      if (deleted.length > 0 && deleted[0].status === 'ACTIVE') {
        await tx
          .update(users)
          .set({ followersCount: sql`GREATEST(${users.followersCount} - 1, 0)` })
          .where(eq(users.id, targetUserId));
        await tx
          .update(users)
          .set({ followingCount: sql`GREATEST(${users.followingCount} - 1, 0)` })
          .where(eq(users.id, followerId));
      }
    });

    return { following: false };
  }

  async blockUser(blockerId: string, targetUserId: string): Promise<{ blocked: true }> {
    if (blockerId === targetUserId) {
      throw new BadRequestException({
        code: 'CANNOT_BLOCK_SELF',
        message: 'You cannot block yourself',
      });
    }

    const [target] = await socialDb
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!target) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }

    await socialDb.transaction(async (tx) => {
      await tx
        .insert(userBlocks)
        .values({ blockerId, blockedId: targetUserId })
        .onConflictDoNothing();

      // Remove any existing follows in both directions and adjust counters
      const removedFollows = await tx
        .delete(follows)
        .where(
          or(
            and(eq(follows.followerId, blockerId), eq(follows.followingId, targetUserId)),
            and(eq(follows.followerId, targetUserId), eq(follows.followingId, blockerId)),
          ),
        )
        .returning({
          followerId: follows.followerId,
          followingId: follows.followingId,
          status: follows.status,
        });

      for (const rel of removedFollows) {
        if (rel.status === 'ACTIVE') {
          await tx
            .update(users)
            .set({ followersCount: sql`GREATEST(${users.followersCount} - 1, 0)` })
            .where(eq(users.id, rel.followingId));
          await tx
            .update(users)
            .set({ followingCount: sql`GREATEST(${users.followingCount} - 1, 0)` })
            .where(eq(users.id, rel.followerId));
        }
      }
    });

    return { blocked: true };
  }

  async unblockUser(blockerId: string, targetUserId: string): Promise<{ blocked: false }> {
    await socialDb
      .delete(userBlocks)
      .where(and(eq(userBlocks.blockerId, blockerId), eq(userBlocks.blockedId, targetUserId)));
    return { blocked: false };
  }

  async listBlockedUsers(blockerId: string): Promise<UserProfileDto[]> {
    const rows = await socialDb
      .select({ user: users })
      .from(userBlocks)
      .innerJoin(users, eq(userBlocks.blockedId, users.id))
      .where(eq(userBlocks.blockerId, blockerId))
      .orderBy(desc(userBlocks.createdAt))
      .limit(200);
    return rows.map((r) => toUserProfileDto(r.user, false));
  }

  async muteUser(muterId: string, targetUserId: string): Promise<{ muted: true }> {
    if (muterId === targetUserId) {
      throw new BadRequestException({ code: 'CANNOT_MUTE_SELF', message: 'Cannot mute yourself' });
    }
    await socialDb
      .insert(userMutes)
      .values({ muterId, mutedId: targetUserId })
      .onConflictDoNothing();
    return { muted: true };
  }

  async unmuteUser(muterId: string, targetUserId: string): Promise<{ muted: false }> {
    await socialDb
      .delete(userMutes)
      .where(and(eq(userMutes.muterId, muterId), eq(userMutes.mutedId, targetUserId)));
    return { muted: false };
  }

  async listFollowRequests(userId: string): Promise<Array<{ requester: UserProfileDto; requestedAt: string }>> {
    const rows = await socialDb
      .select({ user: users, createdAt: follows.createdAt })
      .from(follows)
      .innerJoin(users, eq(follows.followerId, users.id))
      .where(and(eq(follows.followingId, userId), eq(follows.status, 'PENDING')))
      .orderBy(desc(follows.createdAt))
      .limit(100);
    return rows.map((r) => ({
      requester: toUserProfileDto(r.user),
      requestedAt: r.createdAt.toISOString(),
    }));
  }

  async approveFollowRequest(
    userId: string,
    requesterId: string,
  ): Promise<{ approved: true; requesterId: string }> {
    const updated = await socialDb.transaction(async (tx) => {
      const rows = await tx
        .update(follows)
        .set({ status: 'ACTIVE' })
        .where(
          and(
            eq(follows.followerId, requesterId),
            eq(follows.followingId, userId),
            eq(follows.status, 'PENDING'),
          ),
        )
        .returning({ followerId: follows.followerId });

      if (rows.length === 0) return false;

      await tx
        .update(users)
        .set({ followersCount: sql`${users.followersCount} + 1` })
        .where(eq(users.id, userId));
      await tx
        .update(users)
        .set({ followingCount: sql`${users.followingCount} + 1` })
        .where(eq(users.id, requesterId));
      return true;
    });

    if (!updated) {
      throw new NotFoundException({
        code: 'FOLLOW_REQUEST_NOT_FOUND',
        message: 'Pending follow request not found',
      });
    }

    await this.notifications
      .create({
        recipientId: requesterId,
        actorId: userId,
        type: 'FOLLOW',
        entityType: 'USER',
        entityId: userId,
        previewText: 'approved your follow request',
      })
      .catch(() => undefined);

    return { approved: true, requesterId };
  }

  async rejectFollowRequest(
    userId: string,
    requesterId: string,
  ): Promise<{ rejected: true; requesterId: string }> {
    const deleted = await socialDb
      .delete(follows)
      .where(
        and(
          eq(follows.followerId, requesterId),
          eq(follows.followingId, userId),
          eq(follows.status, 'PENDING'),
        ),
      )
      .returning({ followerId: follows.followerId });

    if (deleted.length === 0) {
      throw new NotFoundException({
        code: 'FOLLOW_REQUEST_NOT_FOUND',
        message: 'Pending follow request not found',
      });
    }
    return { rejected: true, requesterId };
  }

  async getVideosByUsername(
    username: string,
    viewerId?: string,
    limitRaw = 24,
  ): Promise<VideoFeedItemDto[]> {
    const [target] = await socialDb
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, username.toLowerCase()))
      .limit(1);
    if (!target) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    if (viewerId && viewerId !== target.id) {
      if (await this.accessControl.isBlockedEitherWay(viewerId, target.id)) {
        throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
      }
    }

    const limit = Math.min(Math.max(1, limitRaw), 60);
    const isSelf = viewerId === target.id;
    const rows = await socialDb
      .select({ id: videos.id })
      .from(videos)
      .where(
        and(
          eq(videos.authorId, target.id),
          isNull(videos.deletedAt),
          ...(isSelf ? [] : [eq(videos.status, 'PUBLISHED')]),
        ),
      )
      .orderBy(desc(videos.createdAt))
      .limit(limit);

    return this.videosService.hydrateVideos(
      rows.map((r) => r.id),
      viewerId,
    );
  }

  async getLikedVideosByUsername(
    username: string,
    viewerId?: string,
    limitRaw = 24,
  ): Promise<VideoFeedItemDto[]> {
    const [target] = await socialDb
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, username.toLowerCase()))
      .limit(1);
    if (!target) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    if (viewerId && viewerId !== target.id) {
      if (await this.accessControl.isBlockedEitherWay(viewerId, target.id)) {
        throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
      }
    }

    const limit = Math.min(Math.max(1, limitRaw), 60);
    const rows = await socialDb
      .select({ videoId: videoLikes.videoId })
      .from(videoLikes)
      .where(eq(videoLikes.userId, target.id))
      .orderBy(desc(videoLikes.createdAt))
      .limit(limit);

    return this.videosService.hydrateVideos(
      rows.map((r) => r.videoId),
      viewerId,
    );
  }

  async listActiveSessions(userId: string): Promise<ActiveUserSessionDto[]> {
    const rows = await socialDb
      .select()
      .from(authSessions)
      .where(and(eq(authSessions.userId, userId), isNull(authSessions.revokedAt)))
      .orderBy(desc(authSessions.createdAt))
      .limit(30);

    return rows.map((s) => ({
      id: s.id,
      deviceId: s.deviceId,
      deviceName: s.deviceName,
      platform: s.platform,
      ipAddress: s.ipAddress,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
    }));
  }

  async revokeSession(userId: string, sessionId: string): Promise<{ revoked: true; id: string }> {
    const updated = await socialDb
      .update(authSessions)
      .set({ revokedAt: new Date(), revokedReason: 'LOGOUT' })
      .where(
        and(
          eq(authSessions.id, sessionId),
          eq(authSessions.userId, userId),
          isNull(authSessions.revokedAt),
        ),
      )
      .returning({ id: authSessions.id });

    if (updated.length === 0) {
      throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Active session not found' });
    }
    return { revoked: true, id: sessionId };
  }
}
