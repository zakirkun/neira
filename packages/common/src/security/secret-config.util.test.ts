import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
  isValidInternalServiceKey,
  resolveRequiredSecret,
} from './secret-config.util';
import {
  signClientBootToken,
  verifyClientBootToken,
} from './client-boot-token.util';

test('resolveRequiredSecret fails fast in production when missing, short, or dev placeholder', () => {
  const prevEnv = process.env.NODE_ENV;
  const prevVar = process.env.TEST_AUDIT_SECRET;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.TEST_AUDIT_SECRET;
    assert.throws(
      () => resolveRequiredSecret(['TEST_AUDIT_SECRET'], { devFallback: 'dev_neira_fallback_32chars_1234567890' }),
      /FATAL_SECURITY_CONFIG/,
    );

    process.env.TEST_AUDIT_SECRET = 'dev_neira_placeholder_secret_32chars';
    assert.throws(
      () => resolveRequiredSecret(['TEST_AUDIT_SECRET']),
      /FATAL_SECURITY_CONFIG/,
    );

    process.env.TEST_AUDIT_SECRET = 'short-secret';
    assert.throws(
      () => resolveRequiredSecret(['TEST_AUDIT_SECRET']),
      /FATAL_SECURITY_CONFIG/,
    );

    process.env.TEST_AUDIT_SECRET = 'prod_real_strong_secret_key_9f8e7d6c5b4a3210';
    assert.equal(
      resolveRequiredSecret(['TEST_AUDIT_SECRET']),
      'prod_real_strong_secret_key_9f8e7d6c5b4a3210',
    );
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
    if (prevVar === undefined) delete process.env.TEST_AUDIT_SECRET;
    else process.env.TEST_AUDIT_SECRET = prevVar;
  }
});

test('isValidInternalServiceKey verifies matching key in constant time', () => {
  assert.equal(isValidInternalServiceKey('strong-key-123', 'strong-key-123'), true);
  assert.equal(isValidInternalServiceKey('strong-key-124', 'strong-key-123'), false);
  assert.equal(isValidInternalServiceKey(undefined, 'strong-key-123'), false);
});

test('verifyClientBootToken rejects omitted User-Agent when token was UA-bound', () => {
  const { publicKey } = generateKeyPairSync('ed25519');
  const spki = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64url');
  const signed = signClientBootToken({
    deviceId: 'neira_dev_ua_check_0001',
    devicePublicKey: spki,
    deviceFingerprint: 'android:test',
    platform: 'ANDROID',
    userAgent: 'NeiraMobile/1.0 (Android)',
  });

  assert.throws(
    () =>
      verifyClientBootToken(signed.token, {
        expectedDeviceId: 'neira_dev_ua_check_0001',
        // Omitting User-Agent must NOT bypass UA binding!
      }),
    /CLIENT_TOKEN_UA_MISMATCH/,
  );
});
