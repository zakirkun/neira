import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import type { RedisService } from '../common/redis.service';
import { CaptchaService, renderCaptchaPngDataUrl } from './captcha.service';

function createInMemoryRedis(): RedisService {
  const store = new Map<string, string>();
  return {
    async get(key: string) {
      return store.get(key) ?? null;
    },
    async set(key: string, value: string) {
      store.set(key, value);
    },
    async del(key: string) {
      store.delete(key);
    },
  } as unknown as RedisService;
}

test('renderCaptchaPngDataUrl outputs a valid PNG data URI', () => {
  const dataUrl = renderCaptchaPngDataUrl('N7K4P');
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));
  const raw = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
  // PNG magic header bytes: 89 50 4E 47 0D 0A 1A 0A
  assert.deepEqual(Array.from(raw.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);
});

test('CaptchaService generates challenge, rejects wrong code, issues single-use token, and blocks replay', async () => {
  const service = new CaptchaService(createInMemoryRedis());
  const challenge = await service.createChallenge('REGISTER', () => 'K9M4X');

  assert.equal(challenge.purpose, 'REGISTER');
  assert.ok(challenge.imageDataUrl.startsWith('data:image/png;base64,'));

  // Wrong answer fails
  await assert.rejects(
    () => service.verifyChallenge(challenge.challengeId, 'WRONG', 'REGISTER'),
    BadRequestException,
  );

  // Case-insensitive correct answer succeeds and issues captchaToken
  const verified = await service.verifyChallenge(challenge.challengeId, 'k9m4x', 'REGISTER');
  assert.equal(verified.verified, true);
  assert.ok(verified.captchaToken.length > 20);

  // Reusing challengeId fails
  await assert.rejects(
    () => service.verifyChallenge(challenge.challengeId, 'K9M4X', 'REGISTER'),
    BadRequestException,
  );

  // Wrong purpose fails
  await assert.rejects(
    () => service.assertValid('LOGIN', { captchaToken: verified.captchaToken }),
    BadRequestException,
  );

  // Correct purpose passes once
  await service.assertValid('REGISTER', { captchaToken: verified.captchaToken });

  // Replaying same captchaToken is blocked
  await assert.rejects(
    () => service.assertValid('REGISTER', { captchaToken: verified.captchaToken }),
    BadRequestException,
  );
});
