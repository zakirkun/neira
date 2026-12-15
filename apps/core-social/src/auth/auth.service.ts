import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq, isNull, or, and } from 'drizzle-orm';
import {
  hashPhoneForServerStorage,
  maskPhoneNumber,
  normalizePhoneToE164,
} from '@neira/common';
import type {
  AuthResponseDto,
  ForgotPasswordRequestResponseDto,
  GoogleAuthResponseDto,
  TwoFactorChallengeDto,
  UserProfileDto,
} from '@neira/contracts';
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
  forgotPasswordRequestSchema,
  forgotPasswordResetSchema,
  googleLoginSchema,
  loginSchema,
  logoutSchema,
  parseWithSchema,
  refreshSchema,
  registerSchema,
  twoFactorVerifyLoginSchema,
} from './auth.validation';
import {
  OtpService,
  signPasswordResetToken,
  verifyPasswordResetToken,
} from './otp.service';
import { CaptchaService } from './captcha.service';
import { SecurityService } from './security.service';
import {
  signGoogleSignupToken,
  verifyGoogleIdToken,
  verifyGoogleSignupToken,
} from './google-auth.util';

export function toUserProfileDto(
  row: typeof users.$inferSelect,
  isFollowing?: boolean,
  includePrivateFields = false,
): UserProfileDto {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    ...(includePrivateFields ? { phone: row.phone } : {}),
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

// Precomputed Argon2id dummy hash used to equalize login response timing when account is absent (`CS-26`)
const DUMMY_ARGON2_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$bmVpcmFEdW1teVNhbHQwMQ$3w5r2mH7c9kL8pQ1vX4zB6nM0jF2tY8sA5dG7hK9wR0';

@Injectable()
export class AuthService {
  constructor(
    private readonly redis: RedisService,
    private readonly otpService: OtpService,
    private readonly captchaService: CaptchaService,
    private readonly securityService: SecurityService,
  ) {}

  async register(rawBody: unknown, ipAddress?: string): Promise<AuthResponseDto> {
    const dto = parseWithSchema(registerSchema, rawBody);
    // Registration Step 1 (/auth/otp/request) already enforces CAPTCHA + WhatsApp OTP;
    // validate additional CAPTCHA here if provided or explicitly mandated via env.
    if (
      dto.captchaToken ||
      dto.captchaChallengeId ||
      process.env.ENFORCE_DOUBLE_CAPTCHA_ON_REGISTER === 'true'
    ) {
      await this.captchaService.assertValid('REGISTER', dto);
    }
    const normalizedUsername = dto.username.toLowerCase();

    let normalizedPhone: string;
    try {
      normalizedPhone = normalizePhoneToE164(dto.phone);
    } catch {
      throw new BadRequestException({
        code: 'INVALID_PHONE_NUMBER',
        message: 'A valid phone number is required to register',
      });
    }

    try {
      await this.otpService.consumeOtpVerificationToken(
        dto.otpVerificationToken,
        normalizedPhone,
        'REGISTER',
      );
    } catch (err) {
      throw new UnauthorizedException({
        code: 'PHONE_OTP_NOT_VERIFIED',
        message: err instanceof Error ? err.message : 'WhatsApp OTP verification required',
      });
    }

    let googleId: string | null = null;
    let normalizedEmail: string | null = dto.email ? dto.email.toLowerCase() : null;
    let resolvedAvatarUrl: string | null = dto.avatarUrl ?? null;

    if (dto.googleSignupToken) {
      try {
        const gPayload = verifyGoogleSignupToken(dto.googleSignupToken);
        googleId = gPayload.googleId;
        normalizedEmail = normalizedEmail ?? gPayload.email;
        resolvedAvatarUrl = resolvedAvatarUrl ?? gPayload.avatarUrl;
      } catch {
        throw new UnauthorizedException({
          code: 'GOOGLE_SIGNUP_TOKEN_INVALID',
          message: 'Google signup session expired; please continue with Google again',
        });
      }
    }

    const phoneHash = hashPhoneForServerStorage(normalizedPhone);
    const conflictConditions = [
      eq(users.username, normalizedUsername),
      eq(users.phone, normalizedPhone),
      ...(normalizedEmail ? [eq(users.email, normalizedEmail)] : []),
      ...(googleId ? [eq(users.googleId, googleId)] : []),
    ];

    const existing = await socialDb
      .select({
        id: users.id,
        username: users.username,
        email: users.email,
        phone: users.phone,
      })
      .from(users)
      .where(or(...conflictConditions))
      .limit(1);

    if (existing.length > 0) {
      const conflictField =
        existing[0].username === normalizedUsername
          ? 'username'
          : existing[0].phone === normalizedPhone
            ? 'phone number'
            : 'email';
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
        phone: normalizedPhone,
        phoneHash,
        phoneVerifiedAt: new Date(),
        googleId,
        passwordHash,
        displayName: dto.displayName,
        avatarUrl: resolvedAvatarUrl,
      })
      .returning();

    return this.createSessionResponse(created, {
      deviceId: dto.deviceId,
      deviceName: dto.deviceName,
      platform: dto.platform,
      ipAddress,
    });
  }

  async login(
    rawBody: unknown,
    ipAddress?: string,
  ): Promise<AuthResponseDto | TwoFactorChallengeDto> {
    const dto = parseWithSchema(loginSchema, rawBody);
    await this.captchaService.assertValid('LOGIN', dto);
    const identifier = dto.identifier.toLowerCase();

    let maybePhone: string | null = null;
    try {
      maybePhone = normalizePhoneToE164(dto.identifier);
    } catch {
      maybePhone = null;
    }

    const lookupConditions = [
      eq(users.email, identifier),
      eq(users.username, identifier),
      ...(maybePhone ? [eq(users.phone, maybePhone)] : []),
    ];

    const [user] = await socialDb
      .select()
      .from(users)
      .where(or(...lookupConditions))
      .limit(1);

    if (!user || !user.passwordHash) {
      await verifyPassword(DUMMY_ARGON2_HASH, dto.password).catch(() => false);
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid identifier or password',
      });
    }

    const valid = await verifyPassword(user.passwordHash, dto.password);
    if (!valid) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid identifier or password',
      });
    }

    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: `Account is currently ${user.status.toLowerCase()}`,
      });
    }

    // Enforce 2FA challenge if user enabled TOTP Authenticator
    if (await this.securityService.isTwoFactorEnabled(user.id)) {
      return this.securityService.createTwoFactorChallenge(user.id);
    }

    return this.createSessionResponse(user, {
      deviceId: dto.deviceId,
      deviceName: dto.deviceName,
      platform: dto.platform,
      ipAddress,
    });
  }

  async verifyTwoFactorLogin(rawBody: unknown, ipAddress?: string): Promise<AuthResponseDto> {
    const dto = parseWithSchema(twoFactorVerifyLoginSchema, rawBody);
    const userId = await this.securityService.verifyTwoFactorChallenge(
      dto.twoFactorChallengeToken,
      dto.code,
    );

    const [user] = await socialDb.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || user.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: 'Account is not active',
      });
    }

    return this.createSessionResponse(user, {
      deviceId: dto.deviceId,
      deviceName: dto.deviceName,
      platform: dto.platform,
      ipAddress,
    });
  }

  async verifyPasskeyLogin(rawBody: unknown, ipAddress?: string): Promise<AuthResponseDto> {
    const body = (rawBody ?? {}) as Record<string, unknown>;
    const user = await this.securityService.verifyPasskeyLogin(rawBody);
    return this.createSessionResponse(user, {
      deviceId: typeof body.deviceId === 'string' ? body.deviceId : undefined,
      deviceName: typeof body.deviceName === 'string' ? body.deviceName : undefined,
      platform:
        body.platform === 'IOS' || body.platform === 'ANDROID' || body.platform === 'WEB'
          ? body.platform
          : undefined,
      ipAddress,
    });
  }

  async requestPasswordReset(rawBody: unknown): Promise<ForgotPasswordRequestResponseDto> {
    const dto = parseWithSchema(forgotPasswordRequestSchema, rawBody);
    await this.captchaService.assertValid('FORGOT_PASSWORD', dto);

    const identifier = dto.identifier.toLowerCase();
    let maybePhone: string | null = null;
    try {
      maybePhone = normalizePhoneToE164(dto.identifier);
    } catch {
      maybePhone = null;
    }

    const [user] = await socialDb
      .select({ id: users.id, phone: users.phone, status: users.status })
      .from(users)
      .where(
        or(
          eq(users.email, identifier),
          eq(users.username, identifier),
          ...(maybePhone ? [eq(users.phone, maybePhone)] : []),
        ),
      )
      .limit(1);

    if (!user || !user.phone || user.status !== 'ACTIVE') {
      throw new BadRequestException({
        code: 'RESET_ACCOUNT_UNAVAILABLE',
        message: 'No active account with a verified WhatsApp phone number matched that identifier',
      });
    }

    const otpRes = await this.otpService.requestOtp(user.phone, 'PASSWORD_RESET');
    return {
      resetToken: signPasswordResetToken(otpRes.phone, otpRes.expiresInSec),
      phoneMasked: maskPhoneNumber(otpRes.phone),
      expiresInSec: otpRes.expiresInSec,
      resendAfterSec: otpRes.resendAfterSec,
      channel: 'WHATSAPP',
    };
  }

  async resetPassword(rawBody: unknown): Promise<{ reset: true }> {
    const dto = parseWithSchema(forgotPasswordResetSchema, rawBody);
    // Require CAPTCHA if caller submits raw phone without signed resetToken OR provides CAPTCHA fields
    if (!dto.resetToken || dto.captchaToken || dto.captchaChallengeId) {
      await this.captchaService.assertValid('FORGOT_PASSWORD', dto);
    }

    let targetPhone: string;
    if (dto.resetToken) {
      try {
        targetPhone = verifyPasswordResetToken(dto.resetToken);
      } catch {
        throw new BadRequestException({
          code: 'RESET_TOKEN_INVALID',
          message: 'Password reset session expired; please request a new reset code',
        });
      }
    } else if (dto.phone) {
      targetPhone = dto.phone;
    } else {
      throw new BadRequestException({
        code: 'RESET_IDENTIFIER_REQUIRED',
        message: 'A valid password reset session or phone number is required',
      });
    }

    const verified = await this.otpService.verifyOtp(targetPhone, dto.code, 'PASSWORD_RESET');

    const [user] = await socialDb
      .select({ id: users.id, status: users.status })
      .from(users)
      .where(eq(users.phone, verified.phone))
      .limit(1);

    if (!user || user.status !== 'ACTIVE') {
      throw new BadRequestException({
        code: 'USER_NOT_FOUND',
        message: 'Active account not found for this phone number',
      });
    }

    const nextHash = await hashPassword(dto.newPassword);
    await socialDb.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash: nextHash, updatedAt: new Date() })
        .where(eq(users.id, user.id));

      // Revoke all existing sessions after a password reset
      await tx
        .update(authSessions)
        .set({ revokedAt: new Date(), revokedReason: 'PASSWORD_RESET' })
        .where(and(eq(authSessions.userId, user.id), isNull(authSessions.revokedAt)));
    });

    await this.redis.revokeUserTokensBefore(user.id).catch(() => undefined);

    return { reset: true };
  }

  async loginWithGoogle(rawBody: unknown, ipAddress?: string): Promise<GoogleAuthResponseDto> {
    const dto = parseWithSchema(googleLoginSchema, rawBody);

    let identity;
    try {
      identity = await verifyGoogleIdToken(dto.idToken);
    } catch (err) {
      throw new UnauthorizedException({
        code: 'GOOGLE_AUTH_FAILED',
        message: err instanceof Error ? err.message : 'Unable to verify Google ID token',
      });
    }

    // Match strictly by verified googleId (never auto-link by unverified email to block pre-reg takeover)
    const [existing] = await socialDb
      .select()
      .from(users)
      .where(eq(users.googleId, identity.googleId))
      .limit(1);

    if (existing) {
      if (existing.status !== 'ACTIVE') {
        throw new ForbiddenException({
          code: 'ACCOUNT_RESTRICTED',
          message: `Account is currently ${existing.status.toLowerCase()}`,
        });
      }

      if (await this.securityService.isTwoFactorEnabled(existing.id)) {
        const twoFactorChallenge = await this.securityService.createTwoFactorChallenge(existing.id);
        return { isNewUser: false, twoFactorChallenge };
      }

      const auth = await this.createSessionResponse(existing, {
        deviceId: dto.deviceId,
        deviceName: dto.deviceName,
        platform: dto.platform,
        ipAddress,
      });
      return { isNewUser: false, auth };
    }

    // New user: return prefilled Google profile & signed token to complete Onboarding Wizard
    return {
      isNewUser: true,
      googleProfile: {
        email: identity.email,
        displayName: identity.displayName,
        avatarUrl: identity.avatarUrl,
        googleSignupToken: signGoogleSignupToken(identity),
      },
    };
  }

  async refresh(rawBody: unknown): Promise<AuthResponseDto> {
    const dto = parseWithSchema(refreshSchema, rawBody);
    const tokenHash = hashOpaqueToken(dto.refreshToken);

    const nextRefreshToken = generateRefreshToken();
    const nextRefreshHash = hashOpaqueToken(nextRefreshToken);
    const nextExpiresAt = new Date(Date.now() + getRefreshTtlSec() * 1000);

    const outcome = await socialDb.transaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(authSessions)
        .where(eq(authSessions.refreshTokenHash, tokenHash))
        .for('update')
        .limit(1);

      if (!session) {
        return { kind: 'INVALID' as const };
      }

      if (session.revokedAt) {
        if (
          session.revokedReason === 'LOGOUT' ||
          session.revokedReason === 'PASSWORD_RESET' ||
          session.revokedReason === 'BANNED'
        ) {
          return { kind: 'REVOKED' as const };
        }

        // Rotation replay detected: revoke the entire token family (and all active sessions)
        await tx
          .update(authSessions)
          .set({ revokedAt: new Date(), revokedReason: 'SECURITY_REUSE' })
          .where(and(eq(authSessions.userId, session.userId), isNull(authSessions.revokedAt)));
        return { kind: 'REUSED' as const, userId: session.userId };
      }

      if (session.expiresAt.getTime() <= Date.now()) {
        return { kind: 'EXPIRED' as const };
      }

      const [user] = await tx
        .select()
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);

      if (!user || user.status !== 'ACTIVE') {
        return { kind: 'RESTRICTED' as const };
      }

      const rotated = await tx
        .update(authSessions)
        .set({ revokedAt: new Date(), revokedReason: 'ROTATED' })
        .where(and(eq(authSessions.id, session.id), isNull(authSessions.revokedAt)))
        .returning({ id: authSessions.id });

      if (rotated.length === 0) {
        return { kind: 'REUSED' as const, userId: session.userId };
      }

      await tx.insert(authSessions).values({
        userId: user.id,
        tokenFamilyId: session.tokenFamilyId,
        refreshTokenHash: nextRefreshHash,
        deviceId: session.deviceId,
        deviceName: session.deviceName,
        platform: session.platform,
        fcmToken: session.fcmToken,
        ipAddress: session.ipAddress,
        expiresAt: nextExpiresAt,
      });

      return { kind: 'OK' as const, user };
    });

    if (outcome.kind === 'INVALID') {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token is invalid',
      });
    }
    if (outcome.kind === 'REVOKED') {
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REVOKED',
        message: 'Session was already signed out; please log in again',
      });
    }
    if (outcome.kind === 'REUSED') {
      await this.redis.revokeUserTokensBefore(outcome.userId).catch(() => undefined);
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_REUSED',
        message: 'Refresh token reuse detected; all active sessions revoked',
      });
    }
    if (outcome.kind === 'EXPIRED') {
      throw new UnauthorizedException({
        code: 'REFRESH_TOKEN_EXPIRED',
        message: 'Refresh token has expired',
      });
    }
    if (outcome.kind === 'RESTRICTED') {
      throw new ForbiddenException({
        code: 'ACCOUNT_RESTRICTED',
        message: 'User account is not active',
      });
    }

    const signed = signAccessToken({ userId: outcome.user.id, username: outcome.user.username });
    return {
      tokens: {
        accessToken: signed.token,
        refreshToken: nextRefreshToken,
        expiresInSec: signed.expiresInSec,
        tokenType: 'Bearer',
      },
      user: toUserProfileDto(outcome.user, undefined, true),
    };
  }

  async logout(rawBody: unknown, accessToken?: string): Promise<{ loggedOut: true }> {
    const dto = parseWithSchema(logoutSchema, rawBody ?? {});

    if (dto.refreshToken) {
      const tokenHash = hashOpaqueToken(dto.refreshToken);
      await socialDb
        .update(authSessions)
        .set({ revokedAt: new Date(), revokedReason: 'LOGOUT' })
        .where(and(eq(authSessions.refreshTokenHash, tokenHash), isNull(authSessions.revokedAt)));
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
      tokenFamilyId: randomUUID(),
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
      user: toUserProfileDto(user, undefined, true),
    };
  }
}
