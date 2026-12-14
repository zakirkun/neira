import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCanonicalPairKey, evaluateDmPrivacyPolicy } from './dm-policy.util';

test('buildCanonicalPairKey is order-independent and rejects self-DM', () => {
  const k1 = buildCanonicalPairKey('user-b', 'user-a');
  const k2 = buildCanonicalPairKey('user-a', 'user-b');
  assert.equal(k1, 'user-a:user-b');
  assert.equal(k1, k2);
  assert.throws(() => buildCanonicalPairKey('user-a', 'user-a'), /INVALID_DM_PAIR/);
});

test('evaluateDmPrivacyPolicy enforces blocks, NONE, EVERYONE, and MUTUALS requests', () => {
  assert.deepEqual(
    evaluateDmPrivacyPolicy({ isBlocked: true, recipientDmPrivacy: 'EVERYONE', isMutualFollow: true }),
    { allowed: false, isRequest: false, reasonCode: 'USER_BLOCKED' },
  );

  assert.deepEqual(
    evaluateDmPrivacyPolicy({ isBlocked: false, recipientDmPrivacy: 'NONE', isMutualFollow: true }),
    { allowed: false, isRequest: false, reasonCode: 'DM_DISABLED' },
  );

  assert.deepEqual(
    evaluateDmPrivacyPolicy({ isBlocked: false, recipientDmPrivacy: 'MUTUALS', isMutualFollow: true }),
    { allowed: true, isRequest: false },
  );

  assert.deepEqual(
    evaluateDmPrivacyPolicy({ isBlocked: false, recipientDmPrivacy: 'MUTUALS', isMutualFollow: false }),
    { allowed: true, isRequest: true },
  );
});
