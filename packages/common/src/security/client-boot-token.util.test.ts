import test from 'node:test';
import assert from 'node:assert/strict';
import {
  signClientBootToken,
  verifyClientBootToken,
} from './client-boot-token.util';

test('signClientBootToken and verifyClientBootToken validate signature, expiry, and User-Agent binding', () => {
  const { token, expiresInSec } = signClientBootToken(
    {
      deviceId: 'pixel-9-emulator',
      platform: 'ANDROID',
      appVersion: '1.0.0',
      userAgent: 'NeiraMobile/1.0 (Android)',
      expiresInSec: 300,
    },
    'test-boot-secret',
  );

  assert.equal(expiresInSec, 300);

  const payload = verifyClientBootToken(token, {
    expectedUserAgent: 'NeiraMobile/1.0 (Android)',
    secret: 'test-boot-secret',
  });
  assert.equal(payload.deviceId, 'pixel-9-emulator');
  assert.equal(payload.platform, 'ANDROID');

  // Crawler spoofing different UA should fail
  assert.throws(
    () =>
      verifyClientBootToken(token, {
        expectedUserAgent: 'python-requests/2.31',
        secret: 'test-boot-secret',
      }),
    /CLIENT_TOKEN_UA_MISMATCH/,
  );

  // Tampered signature should fail
  assert.throws(
    () => verifyClientBootToken(`${token}x`, { secret: 'test-boot-secret' }),
    /CLIENT_TOKEN_INVALID_SIGNATURE/,
  );

  // Expired token should fail
  assert.throws(
    () =>
      verifyClientBootToken(token, {
        secret: 'test-boot-secret',
        nowSec: payload.exp + 10,
      }),
    /CLIENT_TOKEN_EXPIRED/,
  );
});
