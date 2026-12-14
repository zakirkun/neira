import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { eq, isNull, or, and } from 'drizzle-orm';
import { hashPhoneForContactMatch, maskPhoneNumber, normalizePhoneToE164 } from '@neira/common';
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
import { OtpService, verifyOtpVerificationToken } from './otp.service';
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
): UserProfileDto {
  return {
    id: row.id,
    username: row.username,
    displayName: row.displayName,
    phone: row.phone,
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
      verifyOtpVerificationToken(dto.otpVerificationToken, normalizedPhone);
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

    const phoneHash = hashPhoneForContactMatch(normalizedPhone);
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
      phone: otpRes.phone,
      phoneMasked: maskPhoneNumber(otpRes.phone),
      expiresInSec: otpRes.expiresInSec,
      resendAfterSec: otpRes.resendAfterSec,
      channel: 'WHATSAPP',
    };
  }

  async resetPassword(rawBody: unknown): Promise<{ reset: true }> {
    const dto = parseWithSchema(forgotPasswordResetSchema, rawBody);
    const verified = await this.otpService.verifyOtp(dto.phone, dto.code, 'PASSWORD_RESET');

    const [user] = await socialDb
      .select({ id: users.id })
      .from(users)
      .where(eq(users.phone, verified.phone))
      .limit(1);

    if (!user) {
      throw new BadRequestException({
        code: 'USER_NOT_FOUND',
        message: 'Account not found for this phone number',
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
        .set({ revokedAt: new Date() })
        .where(and(eq(authSessions.userId, user.id), isNull(authSessions.revokedAt)));
    });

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

    const [existing] = await socialDb
      .select()
      .from(users)
      .where(or(eq(users.googleId, identity.googleId), eq(users.email, identity.email)))
      .limit(1);

    if (existing) {
      if (existing.status !== 'ACTIVE') {
        throw new ForbiddenException({
          code: 'ACCOUNT_RESTRICTED',
          message: `Account is currently ${existing.status.toLowerCase()}`,
        });
      }

      // Link googleId if user previously registered with the same verified email
      if (!existing.googleId) {
        await socialDb
          .update(users)
          .set({ googleId: identity.googleId, updatedAt: new Date() })
          .where(eq(users.id, existing.id));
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
