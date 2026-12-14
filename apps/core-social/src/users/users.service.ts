import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { UserProfileDto } from '@neira/contracts';
import { socialDb } from '../db/client';
import { follows, users } from '../db/schema';
import { toUserProfileDto } from '../auth/auth.service';
import { parseWithSchema, updateProfileSchema } from '../auth/auth.validation';

@Injectable()
export class UsersService {
  async getById(userId: string): Promise<UserProfileDto> {
    const [user] = await socialDb.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }
    return toUserProfileDto(user);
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

    let isFollowing: boolean | undefined;
    if (viewerId && viewerId !== user.id) {
      const [row] = await socialDb
        .select({ followerId: follows.followerId })
        .from(follows)
        .where(and(eq(follows.followerId, viewerId), eq(follows.followingId, user.id)))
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
    return toUserProfileDto(updated);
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
      .select({ id: users.id, isPrivate: users.isPrivate })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!target) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Target user not found' });
    }

    const followStatus = target.isPrivate ? 'PENDING' : 'ACTIVE';

    await socialDb.transaction(async (tx) => {
      const inserted = await tx
        .insert(follows)
        .values({ followerId, followingId: targetUserId, status: followStatus })
        .onConflictDoNothing()
        .returning({ followerId: follows.followerId });

      if (inserted.length > 0 && followStatus === 'ACTIVE') {
        await tx
          .update(users)
          .set({ followersCount: sql`${users.followersCount} + 1` })
          .where(eq(users.id, targetUserId));
        await tx
          .update(users)
          .set({ followingCount: sql`${users.followingCount} + 1` })
          .where(eq(users.id, followerId));
      }
    });

    return { following: true, status: followStatus };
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
}
