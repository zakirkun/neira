import { createHash, createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import {
  INTERNAL_SERVICE_KEY_HEADER,
  createServiceLogger,
  maskPhoneNumber,
  normalizePhoneToE164,
  resolveInternalServiceKey,
  resolveRequiredSecret,
} from '@neira/common';
import type { RequestOtpResponseDto, VerifyOtpResponseDto } from '@neira/contracts';
import { socialDb } from '../db/client';
import { users } from '../db/schema';
import { RedisService } from '../common/redis.service';

export type OtpPurpose = 'REGISTER' | 'PHONE_VERIFY' | 'PASSWORD_RESET';

export interface OtpVerificationTokenPayload {
  jti: string;
  phone: string;
  purpose: OtpPurpose;
  verified: true;
  exp: number;
}

interface StoredOtpRecord {
  codeHash: string;
  attempts: number;
}

const OTP_TTL_SEC = 300; // 5 minutes
const OTP_COOLDOWN_SEC = 60; // 60 seconds between resends
const OTP_MAX_VERIFY_ATTEMPTS = 5;
const OTP_TOKEN_TTL_SEC = 900; // 15 minutes to complete registration wizard

function getOtpSigningSecret(): string {
  return resolveRequiredSecret(['OTP_SIGNING_SECRET'], {
    devFallback: 'dev_neira_otp_secret_replace_in_production_32chars',
    minLength: 32,
    label: 'OTP_SIGNING_SECRET',
  });
}

export function signPasswordResetToken(
  phone: string,
  expiresInSec = OTP_TTL_SEC,
  secret = getOtpSigningSecret(),
): string {
  const payload = {
    phone,
    purpose: 'PASSWORD_RESET_SESSION',
    exp: Math.floor(Date.now() / 1000) + expiresInSec,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyPasswordResetToken(
  token: string,
  secret = getOtpSigningSecret(),
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) {
    throw new Error('INVALID_RESET_TOKEN');
  }
  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('INVALID_RESET_TOKEN_SIGNATURE');
  }
  const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
    phone?: string;
    purpose?: string;
    exp?: number;
  };
  if (
    parsed.purpose !== 'PASSWORD_RESET_SESSION' ||
    !parsed.phone ||
    typeof parsed.exp !== 'number' ||
    parsed.exp <= nowSec
  ) {
    throw new Error('RESET_TOKEN_EXPIRED');
  }
  return parsed.phone;
}

export function hashOtpCode(phone: string, code: string): string {
  return createHash('sha256').update(`neira:otp:${phone}:${code}`).digest('hex');
}

export function signOtpVerificationToken(
  phone: string,
  purpose: OtpPurpose = 'REGISTER',
  expiresInSec = OTP_TOKEN_TTL_SEC,
  secret = getOtpSigningSecret(),
): string {
  const payload: OtpVerificationTokenPayload = {
    jti: `otp_${randomUUID().replace(/-/g, '')}`,
    phone,
    purpose,
    verified: true,
    exp: Math.floor(Date.now() / 1000) + expiresInSec,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyOtpVerificationToken(
  token: string,
  expectedPhone: string,
  secret = getOtpSigningSecret(),
  nowSec = Math.floor(Date.now() / 1000),
  expectedPurpose?: OtpPurpose,
): OtpVerificationTokenPayload {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) {
    throw new Error('INVALID_OTP_TOKEN');
  }
  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('INVALID_OTP_TOKEN_SIGNATURE');
  }

  const parsed = JSON.parse(
    Buffer.from(encoded, 'base64url').toString('utf8'),
  ) as OtpVerificationTokenPayload;

  if (!parsed.verified || typeof parsed.exp !== 'number' || parsed.exp <= nowSec || !parsed.jti) {
    throw new Error('OTP_TOKEN_EXPIRED');
  }
  if (parsed.phone !== expectedPhone) {
    throw new Error('OTP_PHONE_MISMATCH');
  }
  if (expectedPurpose && parsed.purpose !== expectedPurpose) {
    throw new Error('OTP_PURPOSE_MISMATCH');
  }
  return parsed;
}

@Injectable()
export class OtpService {
  private readonly logger = createServiceLogger('core-social-service');
  private readonly whatsappUrl = (
    process.env.WHATSAPP_SERVICE_URL ?? 'http://localhost:3003'
  ).replace(/\/$/, '');

  constructor(private readonly redis: RedisService) {}

  async requestOtp(
    rawPhone: string,
    purpose: OtpPurpose = 'REGISTER',
    deps?: {
      checkPhoneRegistered?: (phone: string) => Promise<boolean>;
      sendWhatsAppOtp?: (phone: string, text: string) => Promise<void>;
      codeGenerator?: () => string;
    },
  ): Promise<RequestOtpResponseDto> {
    let phone: string;
    try {
      phone = normalizePhoneToE164(rawPhone);
    } catch {
      throw new BadRequestException({
        code: 'INVALID_PHONE_NUMBER',
        message: 'Please enter a valid phone number (e.g. +6281234567890 or 081234567890)',
      });
    }

    if (purpose === 'REGISTER') {
      const exists = deps?.checkPhoneRegistered
        ? await deps.checkPhoneRegistered(phone)
        : (await socialDb.select({ id: users.id }).from(users).where(eq(users.phone, phone)).limit(1))
            .length > 0;

      if (exists) {
        throw new ConflictException({
          code: 'PHONE_ALREADY_REGISTERED',
          message: 'An account with this phone number already exists',
        });
      }
    }

    const cooldownKey = `otp:cooldown:${purpose}:${phone}`;
    const inCooldown = await this.redis.get(cooldownKey);
    if (inCooldown) {
      throw new HttpException(
        {
          code: 'OTP_COOLDOWN',
          message: `Please wait ${OTP_COOLDOWN_SEC} seconds before requesting another WhatsApp code`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = deps?.codeGenerator ? deps.codeGenerator() : String(randomInt(100000, 1000000));
    const otpKey = `otp:${purpose}:${phone}`;
    const record: StoredOtpRecord = {
      codeHash: hashOtpCode(phone, code),
      attempts: 0,
    };

    await this.redis.set(otpKey, JSON.stringify(record), OTP_TTL_SEC);
    await this.redis.set(cooldownKey, '1', OTP_COOLDOWN_SEC);

    const messageText =
      purpose === 'PASSWORD_RESET'
        ? `Your Neira password reset code is: *${code}*\n\nValid for 5 minutes. If you did not request a password reset, ignore this message.`
        : `Your Neira verification code is: *${code}*\n\nValid for 5 minutes. Never share this code with anyone.`;

    try {
      if (deps?.sendWhatsAppOtp) {
        await deps.sendWhatsAppOtp(phone, messageText);
      } else {
        await this.dispatchViaWhatsAppService(phone, messageText, code);
      }
    } catch (err) {
      // Roll back OTP & resend cooldown on delivery failure so users are not locked out for 60s
      await Promise.all([
        this.redis.del(otpKey).catch(() => undefined),
        this.redis.del(cooldownKey).catch(() => undefined),
      ]);
      throw err;
    }

    return {
      phone,
      expiresInSec: OTP_TTL_SEC,
      resendAfterSec: OTP_COOLDOWN_SEC,
      channel: 'WHATSAPP',
    };
  }

  async consumeOtpVerificationToken(
    token: string,
    expectedPhone: string,
    expectedPurpose: OtpPurpose,
  ): Promise<OtpVerificationTokenPayload> {
    const payload = verifyOtpVerificationToken(
      token,
      expectedPhone,
      undefined,
      undefined,
      expectedPurpose,
    );
    const usedKey = `otp:token:used:${payload.jti}`;
    const remaining = Math.max(payload.exp - Math.floor(Date.now() / 1000), 10);
    if (typeof this.redis.setNx === 'function') {
      const claimed = await this.redis.setNx(usedKey, '1', remaining);
      if (!claimed) {
        throw new Error('OTP_TOKEN_ALREADY_USED');
      }
    } else {
      const existing = await this.redis.get(usedKey);
      if (existing) {
        throw new Error('OTP_TOKEN_ALREADY_USED');
      }
      await this.redis.set(usedKey, '1', remaining);
    }
    return payload;
  }

  async verifyOtp(
    rawPhone: string,
    rawCode: string,
    purpose: OtpPurpose = 'REGISTER',
  ): Promise<VerifyOtpResponseDto> {
    let phone: string;
    try {
      phone = normalizePhoneToE164(rawPhone);
    } catch {
      throw new BadRequestException({
        code: 'INVALID_PHONE_NUMBER',
        message: 'Invalid phone number',
      });
    }

    const code = rawCode.trim();
    if (!/^\d{6}$/.test(code)) {
      throw new BadRequestException({
        code: 'INVALID_OTP_FORMAT',
        message: 'Verification code must be 6 digits',
      });
    }

    const otpKey = `otp:${purpose}:${phone}`;
    const rawRecord = await this.redis.get(otpKey);
    if (!rawRecord) {
      throw new BadRequestException({
        code: 'OTP_EXPIRED_OR_MISSING',
        message: 'Verification code expired or not found; please request a new code',
      });
    }

    const record = JSON.parse(rawRecord) as StoredOtpRecord;
    const expected = Buffer.from(record.codeHash, 'utf8');
    const provided = Buffer.from(hashOtpCode(phone, code), 'utf8');

    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= OTP_MAX_VERIFY_ATTEMPTS) {
        await this.redis.del(otpKey);
        throw new BadRequestException({
          code: 'OTP_MAX_ATTEMPTS',
          message: 'Too many invalid attempts; please request a new WhatsApp code',
        });
      }
      const remainingTtl =
        typeof this.redis.ttl === 'function' ? await this.redis.ttl(otpKey).catch(() => -1) : -1;
      await this.redis.set(
        otpKey,
        JSON.stringify({ codeHash: record.codeHash, attempts: nextAttempts }),
        remainingTtl > 0 ? remainingTtl : OTP_TTL_SEC,
      );
      throw new BadRequestException({
        code: 'OTP_INVALID',
        message: `Invalid verification code (${OTP_MAX_VERIFY_ATTEMPTS - nextAttempts} attempts remaining)`,
      });
    }

    await this.redis.del(otpKey);
    const otpVerificationToken = signOtpVerificationToken(phone, purpose, OTP_TOKEN_TTL_SEC);

    return {
      phone,
      verified: true,
      otpVerificationToken,
      expiresInSec: OTP_TOKEN_TTL_SEC,
    };
  }

  private async dispatchViaWhatsAppService(
    phone: string,
    text: string,
    devCode: string,
  ): Promise<void> {
    try {
      const res = await fetch(`${this.whatsappUrl}/internal/whatsapp/messages/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [INTERNAL_SERVICE_KEY_HEADER]: resolveInternalServiceKey(),
        },
        body: JSON.stringify({
          toPhone: phone,
          text,
          purpose: 'OTP',
        }),
        signal: AbortSignal.timeout(8000),
      });

      if (!res.ok) {
        const errBody = await res.text();
        throw new Error(`WhatsApp gateway returned HTTP ${res.status}: ${errBody}`);
      }
    } catch (err) {
      if (process.env.WA_ALLOW_DEV_LOG_FALLBACK === 'true' && process.env.NODE_ENV !== 'production') {
        this.logger.warn(
          { phone: maskPhoneNumber(phone), devOtpCode: devCode },
          'WhatsApp service disconnected; OTP logged in dev fallback mode',
        );
        return;
      }
      this.logger.error({ err, phone: maskPhoneNumber(phone) }, 'Failed to deliver WhatsApp OTP');
      throw new ServiceUnavailableException({
        code: 'WHATSAPP_OTP_UNAVAILABLE',
        message: 'Unable to send WhatsApp verification code right now; check WhatsApp Admin session status',
      });
    }
  }
}
