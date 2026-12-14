import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, HttpException } from '@nestjs/common';
import {
  OtpService,
  verifyOtpVerificationToken,
} from './otp.service';
import type { RedisService } from '../common/redis.service';

function createMemoryRedis(): RedisService {
  const store = new Map<string, string>();
  return {
    get: async (k: string) => store.get(k) ?? null,
    set: async (k: string, v: string) => {
      store.set(k, v);
    },
    del: async (k: string) => {
      store.delete(k);
    },
  } as unknown as RedisService;
}

test('OtpService requests WhatsApp OTP, enforces resend cooldown, and issues signed verification token', async () => {
  const redis = createMemoryRedis();
  const service = new OtpService(redis);
  const sent: Array<{ phone: string; text: string }> = [];

  const reqRes = await service.requestOtp('0812-3456-7890', 'REGISTER', {
    checkPhoneRegistered: async () => false,
    sendWhatsAppOtp: async (phone, text) => {
      sent.push({ phone, text });
    },
    codeGenerator: () => '482910',
  });

  assert.equal(reqRes.phone, '+6281234567890');
  assert.equal(reqRes.channel, 'WHATSAPP');
  assert.equal(sent.length, 1);
  assert.ok(sent[0].text.includes('482910'));

  // Immediate resend hits 60s cooldown (HTTP 429)
  await assert.rejects(
    () =>
      service.requestOtp('0812-3456-7890', 'REGISTER', {
        checkPhoneRegistered: async () => false,
        sendWhatsAppOtp: async () => undefined,
      }),
    (err: unknown) => err instanceof HttpException && err.getStatus() === 429,
  );

  // Wrong code rejected cleanly
  await assert.rejects(() => service.verifyOtp('0812-3456-7890', '000000'), BadRequestException);

  // Valid code returns signed token bound strictly to that E.164 phone
  const verified = await service.verifyOtp('+6281234567890', '482910');
  assert.equal(verified.verified, true);
  const decoded = verifyOtpVerificationToken(verified.otpVerificationToken, '+6281234567890');
  assert.equal(decoded.phone, '+6281234567890');

  // Reusing same OTP after verification fails
  await assert.rejects(() => service.verifyOtp('+6281234567890', '482910'), BadRequestException);

  // Mismatched phone rejected on token check
  assert.throws(
    () => verifyOtpVerificationToken(verified.otpVerificationToken, '+6289999999999'),
    /OTP_PHONE_MISMATCH/,
  );
});
