import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPhoneForContactMatch,
  maskPhoneNumber,
  normalizePhoneToE164,
  phoneToWhatsAppJid,
} from './phone.util';

test('normalizePhoneToE164 converts Indonesian local 08xx and international numbers cleanly', () => {
  assert.equal(normalizePhoneToE164('0812-3456-7890'), '+6281234567890');
  assert.equal(normalizePhoneToE164('+62 812 3456 7890'), '+6281234567890');
  assert.equal(normalizePhoneToE164('6281234567890'), '+6281234567890');
  assert.equal(normalizePhoneToE164('+1 (415) 555-0199'), '+14155550199');
  assert.throws(() => normalizePhoneToE164('12345'), /INVALID_PHONE_NUMBER/);
});

test('phoneToWhatsAppJid and hashPhoneForContactMatch produce consistent outputs across formats', () => {
  assert.equal(phoneToWhatsAppJid('0812-3456-7890'), '6281234567890@s.whatsapp.net');
  assert.equal(
    hashPhoneForContactMatch('0812-3456-7890'),
    hashPhoneForContactMatch('+6281234567890'),
  );
  assert.equal(maskPhoneNumber('+6281234567890'), '+628****890');
});
