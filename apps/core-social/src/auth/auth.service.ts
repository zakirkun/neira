import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq, isNull, or, and } from 'drizzle-orm';
import type { AuthResponseDto, UserProfileDto } from '@neira/contracts';
import { socialDb } from '../db/client';
import { authSessions, users } from '../db/schema';
import { RedisService } from '../common/redis.service';
import {
  generateRefreshToken,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from './password.util';
import {
  getRefreshTtlSec,
  signAccessToken,
  verifyAccessToken,
} from './token.util';
import {
  loginSchema,
  logoutSchema,
  parseWithSchema,
  refreshSchema,
  registerSchema,
} from './auth.validation';

export function toUserProfileDto(
  row: typeof users.$inferSelect,
  isFollowing?: boolean,
): UserProfileDto {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    bio: row.bio,
    avatarUrl: row.avatarUrl,
    avatarThumbhash: row.avatarThumbhash,
    isVerified: row.isVerified,
    isPrivate: row.isPrivate,
    dmPrivacy: row.dmPrivacy as UserProfileDto['dmPrivacy'],
    followersCount: row.followersCount,
    followingCount: row.followingCount,
    likesReceivedCount: row.likesReceivedCount,
    ...(isFollowing !== undefined ? { isFollowing } : {}),
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class AuthService {
  constructor(private readonly redis: RedisService) {}

  async register(rawBody: unknown, ipAddress?: string): Promise<AuthResponseDto> {
    const dto = parseWithSchema(registerSchema, rawBody);
    const normalizedUsername = dto.username.toLowerCase();
    const normalizedEmail = dto.email.toLowerCase();

    const existing = await socialDb
      .select({ id: users.id, username: users.username, email: users.email })
      .from(users)
      .where(or(eq(users.username, normalizedUsername), eq(users.email, normalizedEmail)))
      .limit(1);

    if (existing.length > 0) {
      const conflictField = existing[0].username === normalizedUsername ? 'username' : 'email';
      throw new ConflictException({
        code: 'ACCOUNT_EXISTS',
        message: `An account with that ${conflictField} already exists`,
      });
    }

    const passwordHash = await hashPassword(dto.password);
    const [created] = await socialDb
      .insert(users)
      .values({
        username: normalizedUsername,
        email: normalizedEmail,
        passwordHash,
        displayName: dto.displayName,
      })
      .returning();

    return this.createSessionResponse(created, {
      deviceId: dto.deviceId,
      deviceName: dto.deviceName,
      platform: dto.platform,
      ipAddress,
    });
  }

  async login(rawBody: unknown, ipAddress?: string): Promise<AuthResponseDto> {
    const dto = parseWithSchema(loginSchema, rawBody);
    const identifier = dto.identifier.toLowerCase();

    const [user] = await socialDb
      .select()
      .from(users)
      .where(or(eq(users.email, identifier), eq(users.username, identifier)))
      .limit(1);

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email/username or password',
      });
    }

    const valid = await verifyPassword(user.passwordHash, dto.password);
    if (!valid) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email/username or password',
      });
    }

    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: `Account is currently ${user.status.toLowerCase()}`,
      });
    }

    return this.createSessionResponse(user, {
      deviceId: dto.deviceId,
      deviceName: dto.deviceName,
      platform: dto.platform,
      ipAddress,
    });
  }

  async refresh(rawBody: unknown): Promise<AuthResponseDto> {
    const dto = parseWithSchema(refreshSchema, rawBody);
    const tokenHash = hashOpaqueToken(dto.refreshToken);

    const [session] = await socialDb
      .select()
      .from(authSessions)
      .where(eq(authSessions.refreshTokenHash, tokenHash))
      .limit(1);

    if (!session) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token is invalid',
      });
    }

    // Reuse detection: if an already-revoked token is presented, revoke all active user sessions.
    if (session.revokedAt) {
      await socialDb
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(authSessions.userId, session.userId), isNull(authSessions.revokedAt)));
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSED',
        message: 'Refresh token reuse detected; all active sessions revoked',
      });
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_EXPIRED',
        message: 'Refresh token has expired',
      });
    }

    const [user] = await socialDb
      .select()
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    if (!user || user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: 'User account is not active',
      });
    }

    const nextRefreshToken = generateRefreshToken();
    const nextRefreshHash = hashOpaqueToken(nextRefreshToken);
    const nextExpiresAt = new Date(Date.now() + getRefreshTtlSec() * 1000);

    // Atomic rotation: revoke previous session row & insert fresh rotated row
    await socialDb.transaction(async (tx) => {
      await tx
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(eq(authSessions.id, session.id));

      await tx.insert(authSessions).values({
        userId: user.id,
        refreshTokenHash: nextRefreshHash,
        deviceId: session.deviceId,
        deviceName: session.deviceName,
        platform: session.platform,
        fcmToken: session.fcmToken,
        ipAddress: session.ipAddress,
        expiresAt: nextExpiresAt,
      });
    });

    const signed = signAccessToken({ userId: user.id, username: user.username });
    return {
      tokens: {
        accessToken: signed.token,
        refreshToken: nextRefreshToken,
        expiresInSec: signed.expiresInSec,
        tokenType: 'Bearer',
      },
      user: toUserProfileDto(user),
    };
  }

  async logout(rawBody: unknown, accessToken?: string): Promise<{ loggedOut: true }> {
    const dto = parseWithSchema(logoutSchema, rawBody ?? {});

    if (dto.refreshToken) {
      const tokenHash = hashOpaqueToken(dto.refreshToken);
      await socialDb
        .update(authSessions)
        .set({ revokedAt: new Date() })
        .where(eq(authSessions.refreshTokenHash, tokenHash));
    }

    if (accessToken) {
      try {
        const payload = verifyAccessToken(accessToken);
        const nowSec = Math.floor(Date.now() / 1000);
        const remaining = (payload.exp ?? nowSec + 60) - nowSec;
        if (remaining > 0) {
          await this.redis.revokeJti(payload.jti, remaining);
        }
      } catch {
        // Ignore invalid/expired access token during logout
      }
    }

    return { loggedOut: true };
  }

  private async createSessionResponse(
    user: typeof users.$inferSelect,
    meta: {
      deviceId?: string;
      deviceName?: string;
      platform?: 'IOS' | 'ANDROID' | 'WEB';
      ipAddress?: string;
    },
  ): Promise<AuthResponseDto> {
    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashOpaqueToken(refreshToken);
    const expiresAt = new Date(Date.now() + getRefreshTtlSec() * 1000);

    await socialDb.insert(authSessions).values({
      userId: user.id,
      refreshTokenHash,
      deviceId: meta.deviceId ?? null,
      deviceName: meta.deviceName ?? null,
      platform: meta.platform ?? null,
      ipAddress: meta.ipAddress ?? null,
      expiresAt,
    });

    const signed = signAccessToken({ userId: user.id, username: user.username });
    return {
      tokens: {
        accessToken: signed.token,
        refreshToken,
        expiresInSec: signed.expiresInSec,
        tokenType: 'Bearer',
      },
      user: toUserProfileDto(user),
    };
  }
}
