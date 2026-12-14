import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOtpAuthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateBackupCodes,
  generateTotpCode,
  generateTotpSecret,
  hashBackupCode,
  verifyTotpCode,
} from './totp.util';

test('RFC 6238 TOTP matches standard test vector and verifies within ±1 time step', () => {
  // RFC 6238 SHA-1 secret "12345678901234567890" in Base32 = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  // Timestamp 59s -> 8-digit vector 94287082 -> 6-digit = 287082
  assert.equal(generateTotpCode(rfcSecret, 59_000), '287082');

  const secret = generateTotpSecret();
  const now = 1_735_000_000_000;
  const currentCode = generateTotpCode(secret, now);
  const prevStepCode = generateTotpCode(secret, now - 30_000);
  const staleCode = generateTotpCode(secret, now - 120_000);

  assert.equal(verifyTotpCode(secret, currentCode, now), true);
  assert.equal(verifyTotpCode(secret, prevStepCode, now), true);
  assert.equal(verifyTotpCode(secret, staleCode, now), false);
  assert.equal(verifyTotpCode(secret, '000000', now), currentCode === '000000');

  const uri = buildOtpAuthUri({ secret, accountName: 'banda_stories' });
  assert.ok(uri.startsWith('otpauth://totp/Neira%3Abanda_stories?secret='));
});

test('encryptTotpSecret / decryptTotpSecret round-trip via AES-256-GCM and backup codes hash consistently', () => {
  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret, 'unit-test-key');
  assert.notEqual(encrypted, secret);
  assert.equal(decryptTotpSecret(encrypted, 'unit-test-key'), secret);
  assert.throws(() => decryptTotpSecret(encrypted, 'wrong-key'));

  const codes = generateBackupCodes(8);
  assert.equal(codes.length, 8);
  assert.match(codes[0], /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(hashBackupCode(codes[0]), hashBackupCode(codes[0].toLowerCase().replace('-', '')));
});
