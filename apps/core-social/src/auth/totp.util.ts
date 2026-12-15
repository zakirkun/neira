import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { resolveRequiredSecret } from '@neira/common';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(encoded: string): Buffer {
  const clean = encoded.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(randomBytes(byteLength));
}

/**
 * RFC 6238 / RFC 4226 TOTP code generator (HMAC-SHA1, 30s period, 6 digits).
 */
export function generateTotpCode(
  secretBase32: string,
  timestampMs = Date.now(),
  stepSec = 30,
  digits = 6,
): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const digest = createHmac('sha1', key).update(counterBuf).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);

  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, '0');
}

/**
 * Verifies a 6-digit TOTP code allowing ±windowSteps clock drift using constant-time comparison
 * and returns the matched 30-second time step counter (or null if invalid).
 */
export function findMatchingTotpStep(
  secretBase32: string,
  code: string,
  timestampMs = Date.now(),
  windowSteps = 1,
  stepSec = 30,
): number | null {
  const normalized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return null;

  const baseStep = Math.floor(timestampMs / 1000 / stepSec);
  const provided = Buffer.from(normalized, 'utf8');
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const candidateStep = baseStep + delta;
    const candidate = generateTotpCode(
      secretBase32,
      candidateStep * stepSec * 1000,
      stepSec,
    );
    const expected = Buffer.from(candidate, 'utf8');
    if (expected.length === provided.length && timingSafeEqual(expected, provided)) {
      return candidateStep;
    }
  }
  return null;
}

/**
 * Verifies a 6-digit TOTP code allowing ±windowSteps clock drift using constant-time comparison.
 */
export function verifyTotpCode(
  secretBase32: string,
  code: string,
  timestampMs = Date.now(),
  windowSteps = 1,
  stepSec = 30,
): boolean {
  return findMatchingTotpStep(secretBase32, code, timestampMs, windowSteps, stepSec) !== null;
}

export function buildOtpAuthUri(params: {
  secret: string;
  accountName: string;
  issuer?: string;
}): string {
  const issuer = params.issuer ?? 'Neira';
  const label = encodeURIComponent(`${issuer}:${params.accountName}`);
  const encIssuer = encodeURIComponent(issuer);
  return `otpauth://totp/${label}?secret=${params.secret}&issuer=${encIssuer}&algorithm=SHA1&digits=6&period=30`;
}

function getTotpEncryptionKey(overrideKey?: string): Buffer {
  const raw =
    overrideKey ??
    resolveRequiredSecret(['TOTP_ENCRYPTION_KEY'], {
      devFallback: 'dev_neira_totp_encryption_key_replace_in_production_32chars',
      minLength: 32,
      label: 'TOTP_ENCRYPTION_KEY',
    });
  return createHash('sha256').update(raw).digest();
}

export function encryptTotpSecret(plainSecret: string, keyOverride?: string): string {
  const key = getTotpEncryptionKey(keyOverride);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptTotpSecret(cipherPayload: string, keyOverride?: string): string {
  const parts = cipherPayload.split('.');
  if (parts.length !== 3) {
    throw new Error('INVALID_ENCRYPTED_TOTP_PAYLOAD');
  }
  const key = getTotpEncryptionKey(keyOverride);
  const iv = Buffer.from(parts[0], 'base64url');
  const tag = Buffer.from(parts[1], 'base64url');
  const encrypted = Buffer.from(parts[2], 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

const BACKUP_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateBackupCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const raw = randomBytes(8);
    let chars = '';
    for (let j = 0; j < 8; j++) {
      chars += BACKUP_ALPHABET[raw[j] % BACKUP_ALPHABET.length];
    }
    codes.push(`${chars.slice(0, 4)}-${chars.slice(4)}`);
  }
  return codes;
}

export function hashBackupCode(code: string): string {
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return createHash('sha256').update(`neira:backup:${normalized}`).digest('hex');
}
