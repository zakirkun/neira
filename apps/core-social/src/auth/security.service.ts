import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { and, desc, eq, or } from 'drizzle-orm';
import { normalizePhoneToE164 } from '@neira/common';
import type {
  PasskeyLoginOptionsResponseDto,
  PasskeyRegisterOptionsResponseDto,
  PasskeySummaryDto,
  SecurityStatusDto,
  TotpEnableResponseDto,
  TotpSetupResponseDto,
  TwoFactorChallengeDto,
} from '@neira/contracts';
import { socialDb } from '../db/client';
import { userPasskeys, users, userTwoFactor } from '../db/schema';
import { RedisService } from '../common/redis.service';
import { verifyPassword } from './password.util';
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  findMatchingTotpStep,
  generateBackupCodes,
  generateTotpSecret,
  hashBackupCode,
  verifyTotpCode,
} from './totp.util';
import {
  assertValidEcPublicKeySpki,
  isValidSignCountProgression,
  parseAndVerifyClientData,
  parseAuthenticatorData,
  verifyPasskeyAssertionSignature,
  verifyRpIdHash,
} from './passkey.util';
import {
  parseWithSchema,
  passkeyLoginOptionsSchema,
  passkeyLoginVerifySchema,
  passkeyRegisterVerifySchema,
  totpDisableSchema,
  totpEnableSchema,
} from './auth.validation';

const WEBAUTHN_TTL_SEC = 300;
const TWO_FACTOR_LOGIN_TTL_SEC = 300;
const TWO_FACTOR_MAX_ATTEMPTS = 5;
const TOTP_REPLAY_WINDOW_SEC = 90;

function toPasskeySummary(row: typeof userPasskeys.$inferSelect): PasskeySummaryDto {
  return {
    id: row.id,
    credentialId: row.credentialId,
    deviceName: row.deviceName,
    transports: row.transports ?? [],
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class SecurityService {
  private readonly rpId = process.env.WEBAUTHN_RP_ID ?? 'neira.app';
  private readonly rpName = process.env.WEBAUTHN_RP_NAME ?? 'Neira';
  private readonly allowedOrigins = (process.env.WEBAUTHN_ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  constructor(private readonly redis: RedisService) {}

  async getStatus(userId: string): Promise<SecurityStatusDto> {
    const [twoFa] = await socialDb
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .limit(1);

    const passkeys = await socialDb
      .select()
      .from(userPasskeys)
      .where(eq(userPasskeys.userId, userId))
      .orderBy(desc(userPasskeys.createdAt));

    return {
      totpEnabled: Boolean(twoFa?.isEnabled),
      backupCodesRemaining: twoFa?.isEnabled ? (twoFa.backupCodesHashes?.length ?? 0) : 0,
      passkeys: passkeys.map(toPasskeySummary),
    };
  }

  async isTwoFactorEnabled(userId: string): Promise<boolean> {
    const [row] = await socialDb
      .select({ isEnabled: userTwoFactor.isEnabled })
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .limit(1);
    return Boolean(row?.isEnabled);
  }

  async setupTotp(userId: string): Promise<TotpSetupResponseDto> {
    const [user] = await socialDb
      .select({ id: users.id, username: users.username })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }

    const [existingTwoFa] = await socialDb
      .select({ isEnabled: userTwoFactor.isEnabled })
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .limit(1);

    if (existingTwoFa?.isEnabled) {
      throw new ConflictException({
        code: 'TOTP_ALREADY_ENABLED',
        message: 'Two-factor authentication is already enabled. Disable it first to reconfigure.',
      });
    }

    const secret = generateTotpSecret();
    const encrypted = encryptTotpSecret(secret);

    await socialDb
      .insert(userTwoFactor)
      .values({
        userId,
        totpSecretEncrypted: encrypted,
        isEnabled: false,
        backupCodesHashes: [],
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: userTwoFactor.userId,
        set: {
          totpSecretEncrypted: encrypted,
          isEnabled: false,
          backupCodesHashes: [],
          updatedAt: new Date(),
        },
      });

    return {
      secret,
      otpauthUri: buildOtpAuthUri({ secret, accountName: user.username, issuer: this.rpName }),
      issuer: this.rpName,
      accountName: user.username,
    };
  }

  async enableTotp(userId: string, rawBody: unknown): Promise<TotpEnableResponseDto> {
    const dto = parseWithSchema(totpEnableSchema, rawBody);

    const [row] = await socialDb
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .limit(1);

    if (!row) {
      throw new BadRequestException({
        code: 'TOTP_NOT_INITIALIZED',
        message: 'Start 2FA setup before enabling authenticator verification',
      });
    }

    const secret = decryptTotpSecret(row.totpSecretEncrypted);
    if (!verifyTotpCode(secret, dto.code)) {
      throw new BadRequestException({
        code: 'TOTP_CODE_INVALID',
        message: 'Invalid 6-digit authenticator code',
      });
    }

    const backupCodes = generateBackupCodes(8);
    const backupCodesHashes = backupCodes.map(hashBackupCode);

    await socialDb
      .update(userTwoFactor)
      .set({
        isEnabled: true,
        backupCodesHashes,
        enabledAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(userTwoFactor.userId, userId));

    return { enabled: true, backupCodes };
  }

  async disableTotp(userId: string, rawBody: unknown): Promise<{ disabled: true }> {
    const dto = parseWithSchema(totpDisableSchema, rawBody);

    const [user] = await socialDb
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user || !user.passwordHash) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Password verification required to disable 2FA',
      });
    }

    const validPassword = await verifyPassword(user.passwordHash, dto.password);
    if (!validPassword) {
      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Incorrect password',
      });
    }

    const validCode = await this.verifyUserTotpOrBackupCode(userId, dto.code);
    if (!validCode) {
      throw new BadRequestException({
        code: 'TOTP_CODE_INVALID',
        message: 'Invalid authenticator or backup recovery code',
      });
    }

    await socialDb
      .update(userTwoFactor)
      .set({
        isEnabled: false,
        backupCodesHashes: [],
        enabledAt: null,
        updatedAt: new Date(),
      })
      .where(eq(userTwoFactor.userId, userId));

    return { disabled: true };
  }

  async createTwoFactorChallenge(userId: string): Promise<TwoFactorChallengeDto> {
    const challengeToken = randomBytes(24).toString('base64url');
    await this.redis.set(`2fa:login:${challengeToken}`, userId, TWO_FACTOR_LOGIN_TTL_SEC);

    // Advertise strictly the methods accepted by POST /auth/2fa/verify-login
    const availableMethods: Array<'TOTP' | 'BACKUP_CODE' | 'PASSKEY'> = ['TOTP', 'BACKUP_CODE'];

    return {
      requiresTwoFactor: true,
      twoFactorChallengeToken: challengeToken,
      availableMethods,
      expiresInSec: TWO_FACTOR_LOGIN_TTL_SEC,
    };
  }

  async verifyTwoFactorChallenge(twoFactorChallengeToken: string, code: string): Promise<string> {
    const key = `2fa:login:${twoFactorChallengeToken}`;
    const attemptsKey = `2fa:login:attempts:${twoFactorChallengeToken}`;
    const userId = await this.redis.get(key);
    if (!userId) {
      throw new UnauthorizedException({
        code: 'TWO_FACTOR_CHALLENGE_EXPIRED',
        message: 'Two-factor login challenge expired; please sign in again',
      });
    }

    const valid = await this.verifyUserTotpOrBackupCode(userId, code);
    if (!valid) {
      const attempts =
        typeof this.redis.incrWithTtl === 'function'
          ? await this.redis.incrWithTtl(attemptsKey, TWO_FACTOR_LOGIN_TTL_SEC)
          : 1;
      if (attempts >= TWO_FACTOR_MAX_ATTEMPTS) {
        await Promise.all([this.redis.del(key), this.redis.del(attemptsKey)]);
        throw new UnauthorizedException({
          code: 'TWO_FACTOR_MAX_ATTEMPTS',
          message: 'Too many invalid two-factor attempts; please sign in again',
        });
      }
      throw new UnauthorizedException({
        code: 'TOTP_CODE_INVALID',
        message: `Invalid authenticator or backup recovery code (${TWO_FACTOR_MAX_ATTEMPTS - attempts} attempts remaining)`,
      });
    }

    await Promise.all([this.redis.del(key), this.redis.del(attemptsKey)]);
    return userId;
  }

  async verifyUserTotpOrBackupCode(userId: string, code: string): Promise<boolean> {
    const [row] = await socialDb
      .select()
      .from(userTwoFactor)
      .where(eq(userTwoFactor.userId, userId))
      .limit(1);

    if (!row || !row.isEnabled) return false;

    const secret = decryptTotpSecret(row.totpSecretEncrypted);
    const matchedStep = findMatchingTotpStep(secret, code);
    if (matchedStep !== null) {
      const replayKey = `2fa:totp:used:${userId}:${matchedStep}`;
      const claimed =
        typeof this.redis.setNx === 'function'
          ? await this.redis.setNx(replayKey, '1', TOTP_REPLAY_WINDOW_SEC)
          : true;
      if (!claimed) {
        return false;
      }
      return true;
    }

    // Fallback: single-use backup recovery code under row-level FOR UPDATE lock + constant-time match
    const candidateHashBuf = Buffer.from(hashBackupCode(code), 'utf8');
    return socialDb.transaction(async (tx) => {
      const [locked] = await tx
        .select()
        .from(userTwoFactor)
        .where(eq(userTwoFactor.userId, userId))
        .for('update')
        .limit(1);

      if (!locked || !locked.isEnabled) return false;

      const existingHashes = locked.backupCodesHashes ?? [];
      let matchedIndex = -1;
      for (let i = 0; i < existingHashes.length; i++) {
        const storedBuf = Buffer.from(existingHashes[i], 'utf8');
        if (
          storedBuf.length === candidateHashBuf.length &&
          timingSafeEqual(storedBuf, candidateHashBuf)
        ) {
          matchedIndex = i;
        }
      }

      if (matchedIndex < 0) return false;

      const remaining = [
        ...existingHashes.slice(0, matchedIndex),
        ...existingHashes.slice(matchedIndex + 1),
      ];
      await tx
        .update(userTwoFactor)
        .set({ backupCodesHashes: remaining, updatedAt: new Date() })
        .where(eq(userTwoFactor.userId, userId));
      return true;
    });
  }

  // =========================================================================
  // WebAuthn / FIDO2 Passkeys (ES256 / P-256)
  // =========================================================================

  async createPasskeyRegisterOptions(userId: string): Promise<PasskeyRegisterOptionsResponseDto> {
    const [user] = await socialDb
      .select({ id: users.id, username: users.username, displayName: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found' });
    }

    const existing = await socialDb
      .select({ credentialId: userPasskeys.credentialId })
      .from(userPasskeys)
      .where(eq(userPasskeys.userId, userId));

    const challenge = randomBytes(32).toString('base64url');
    await this.redis.set(`webauthn:reg:${userId}`, challenge, WEBAUTHN_TTL_SEC);

    return {
      challenge,
      rp: { id: this.rpId, name: this.rpName },
      user: {
        id: Buffer.from(user.id, 'utf8').toString('base64url'),
        name: user.username,
        displayName: user.displayName,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -8 },
      ],
      timeout: WEBAUTHN_TTL_SEC * 1000,
      excludeCredentials: existing.map((c) => ({ id: c.credentialId, type: 'public-key' })),
    };
  }

  async verifyPasskeyRegister(userId: string, rawBody: unknown): Promise<PasskeySummaryDto> {
    const dto = parseWithSchema(passkeyRegisterVerifySchema, rawBody);
    const key = `webauthn:reg:${userId}`;
    const expectedChallenge = await this.redis.getDel(key);
    if (!expectedChallenge) {
      throw new BadRequestException({
        code: 'PASSKEY_CHALLENGE_EXPIRED',
        message: 'Passkey registration challenge expired; please try again',
      });
    }

    let coseAlg = -7;
    try {
      parseAndVerifyClientData(dto.clientDataJsonBase64, 'webauthn.create', expectedChallenge, {
        expectedRpId: this.rpId,
        allowedOrigins: this.allowedOrigins,
      });
      coseAlg = assertValidEcPublicKeySpki(dto.publicKeySpkiBase64);
    } catch (err) {
      throw new BadRequestException({
        code: 'PASSKEY_INVALID_ATTESTATION',
        message: err instanceof Error ? err.message : 'Invalid passkey credential',
      });
    }

    const existing = await socialDb
      .select({ id: userPasskeys.id })
      .from(userPasskeys)
      .where(eq(userPasskeys.credentialId, dto.credentialId))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictException({
        code: 'PASSKEY_ALREADY_REGISTERED',
        message: 'This passkey credential is already registered',
      });
    }

    const [created] = await socialDb
      .insert(userPasskeys)
      .values({
        userId,
        credentialId: dto.credentialId,
        publicKeySpkiBase64: dto.publicKeySpkiBase64,
        algorithm: coseAlg,
        counter: 0,
        deviceName: dto.deviceName,
        transports: dto.transports ?? ['internal'],
      })
      .returning();

    return toPasskeySummary(created);
  }

  async createPasskeyLoginOptions(rawBody: unknown): Promise<PasskeyLoginOptionsResponseDto> {
    const dto = parseWithSchema(passkeyLoginOptionsSchema, rawBody ?? {});
    const challengeId = randomUUID();
    const challenge = randomBytes(32).toString('base64url');
    await this.redis.set(`webauthn:login:${challengeId}`, challenge, WEBAUTHN_TTL_SEC);

    let allowCredentials: Array<{ id: string; type: 'public-key' }> = [];
    if (dto.identifier) {
      const normalized = dto.identifier.toLowerCase();
      let maybePhone: string | null = null;
      try {
        maybePhone = normalizePhoneToE164(dto.identifier);
      } catch {
        maybePhone = null;
      }

      const [user] = await socialDb
        .select({ id: users.id })
        .from(users)
        .where(
          or(
            eq(users.username, normalized),
            eq(users.email, normalized),
            ...(maybePhone ? [eq(users.phone, maybePhone)] : []),
          ),
        )
        .limit(1);

      if (user) {
        const creds = await socialDb
          .select({ credentialId: userPasskeys.credentialId })
          .from(userPasskeys)
          .where(eq(userPasskeys.userId, user.id));
        allowCredentials = creds.map((c) => ({ id: c.credentialId, type: 'public-key' }));
      }
    }

    return {
      challengeId,
      challenge,
      rpId: this.rpId,
      timeout: WEBAUTHN_TTL_SEC * 1000,
      allowCredentials,
    };
  }

  async verifyPasskeyLogin(rawBody: unknown): Promise<typeof users.$inferSelect> {
    const dto = parseWithSchema(passkeyLoginVerifySchema, rawBody);
    const key = `webauthn:login:${dto.challengeId}`;
    const expectedChallenge = await this.redis.getDel(key);
    if (!expectedChallenge) {
      throw new UnauthorizedException({
        code: 'PASSKEY_CHALLENGE_EXPIRED',
        message: 'Passkey sign-in challenge expired; please try again',
      });
    }

    const [passkey] = await socialDb
      .select()
      .from(userPasskeys)
      .where(eq(userPasskeys.credentialId, dto.credentialId))
      .limit(1);

    if (!passkey) {
      throw new UnauthorizedException({
        code: 'PASSKEY_NOT_FOUND',
        message: 'Passkey is not recognized for any Neira account',
      });
    }

    let authData;
    try {
      parseAndVerifyClientData(dto.clientDataJsonBase64, 'webauthn.get', expectedChallenge, {
        expectedRpId: this.rpId,
        allowedOrigins: this.allowedOrigins,
      });
      authData = parseAuthenticatorData(dto.authenticatorDataBase64);
    } catch (err) {
      throw new UnauthorizedException({
        code: 'PASSKEY_VERIFICATION_FAILED',
        message: err instanceof Error ? err.message : 'Invalid passkey assertion',
      });
    }

    if (!verifyRpIdHash(authData.rpIdHash, this.rpId)) {
      throw new UnauthorizedException({
        code: 'PASSKEY_RP_ID_MISMATCH',
        message: 'Passkey relying party identifier mismatch',
      });
    }

    if (!authData.userPresent || !authData.userVerified) {
      throw new UnauthorizedException({
        code: 'PASSKEY_USER_NOT_VERIFIED',
        message: 'Passkey assertion requires user presence and verification',
      });
    }

    // WebAuthn Level 2 §7.2 anti-cloning signCount monotonicity check
    if (!isValidSignCountProgression(passkey.counter, authData.signCount)) {
      throw new UnauthorizedException({
        code: 'PASSKEY_COUNTER_REPLAY',
        message: 'Passkey counter anomaly detected; authentication blocked',
      });
    }

    const sigValid = verifyPasskeyAssertionSignature({
      publicKeySpkiBase64: passkey.publicKeySpkiBase64,
      authenticatorDataBase64: dto.authenticatorDataBase64,
      clientDataJsonBase64: dto.clientDataJsonBase64,
      signatureBase64: dto.signatureBase64,
    });

    if (!sigValid) {
      throw new UnauthorizedException({
        code: 'PASSKEY_SIGNATURE_INVALID',
        message: 'Passkey cryptographic signature verification failed',
      });
    }

    await socialDb
      .update(userPasskeys)
      .set({
        counter: authData.signCount > passkey.counter ? authData.signCount : passkey.counter,
        lastUsedAt: new Date(),
      })
      .where(eq(userPasskeys.id, passkey.id));

    const [user] = await socialDb
      .select()
      .from(users)
      .where(eq(users.id, passkey.userId))
      .limit(1);

    if (!user || user.status !== 'ACTIVE') {
      throw new UnauthorizedException({
        code: 'ACCOUNT_RESTRICTED',
        message: 'Account is unavailable or restricted',
      });
    }

    return user;
  }

  async deletePasskey(userId: string, passkeyId: string): Promise<{ deleted: true; id: string }> {
    const deleted = await socialDb
      .delete(userPasskeys)
      .where(and(eq(userPasskeys.id, passkeyId), eq(userPasskeys.userId, userId)))
      .returning({ id: userPasskeys.id });

    if (deleted.length === 0) {
      throw new NotFoundException({ code: 'PASSKEY_NOT_FOUND', message: 'Passkey not found' });
    }
    return { deleted: true, id: passkeyId };
  }
}
