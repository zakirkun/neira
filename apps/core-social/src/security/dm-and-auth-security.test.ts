import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { buildCanonicalPairKey, evaluateDmPrivacyPolicy } from '../dm/dm-policy.util';
import { CaptchaService } from '../auth/captcha.service';
import { assertValidEcPublicKeySpki } from '../auth/passkey.util';
import type { RedisService } from '../common/redis.service';

function makeMockRedis(): RedisService {
  const kv = new Map<string, string>();
  return {
    async get(k: string) {
      return kv.get(k) ?? null;
    },
    async set(k: string, v: string) {
      kv.set(k, v);
    },
    async del(k: string) {
      kv.delete(k);
    },
  } as unknown as RedisService;
}

test('DM privacy security prevents blocked users, NONE recipients, non-mutual bypasses, and self-DMs', () => {
  assert.throws(() => buildCanonicalPairKey('user-a', 'user-a'));

  // Blocked user cannot message even when recipient allows EVERYONE
  const blocked = evaluateDmPrivacyPolicy({
    recipientDmPrivacy: 'EVERYONE',
    isBlocked: true,
    isMutualFollow: true,
  });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.reasonCode, 'USER_BLOCKED');

  // Recipient set to NONE blocks even mutual followers
  const closed = evaluateDmPrivacyPolicy({
    recipientDmPrivacy: 'NONE',
    isBlocked: false,
    isMutualFollow: true,
  });
  assert.equal(closed.allowed, false);
  assert.equal(closed.reasonCode, 'DM_DISABLED');

  // Non-mutual follower under MUTUALS is forced to Message Request inbox
  const nonMutual = evaluateDmPrivacyPolicy({
    recipientDmPrivacy: 'MUTUALS',
    isBlocked: false,
    isMutualFollow: false,
  });
  assert.equal(nonMutual.allowed, true);
  assert.equal(nonMutual.isRequest, true);
});

test('Captcha prevents cross-purpose token reuse and Passkey rejects malformed public keys', async () => {
  const captcha = new CaptchaService(makeMockRedis());
  const loginChallenge = await captcha.createChallenge('LOGIN', () => 'X7P9Q');
  const verified = await captcha.verifyChallenge(loginChallenge.challengeId, 'X7P9Q', 'LOGIN');

  // Cannot reuse LOGIN captcha token on REGISTER or FORGOT_PASSWORD
  await assert.rejects(
    () => captcha.assertValid('REGISTER', { captchaToken: verified.captchaToken }),
    BadRequestException,
  );
  await assert.rejects(
    () => captcha.assertValid('FORGOT_PASSWORD', { captchaToken: verified.captchaToken }),
    BadRequestException,
  );

  // Malformed SPKI key rejected cleanly
  assert.throws(() => assertValidEcPublicKeySpki('not-a-valid-der-key'));
});
