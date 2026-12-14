import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateRefreshToken,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from './password.util';
import { parseDurationToSec, signAccessToken, verifyAccessToken } from './token.util';
import { loginSchema, registerSchema } from './auth.validation';

test('Argon2id hashes and verifies passwords correctly', async () => {
  const hashed = await hashPassword('BandaNeira#2026!');
  assert.ok(hashed.startsWith('$argon2id$'));
  assert.equal(await verifyPassword(hashed, 'BandaNeira#2026!'), true);
  assert.equal(await verifyPassword(hashed, 'WrongPassword123'), false);
});

test('Opaque refresh token generation and SHA-256 hashing are deterministic', () => {
  const tokenA = generateRefreshToken();
  const tokenB = generateRefreshToken();
  assert.notEqual(tokenA, tokenB);
  assert.ok(tokenA.length >= 40);
  assert.equal(hashOpaqueToken(tokenA), hashOpaqueToken(tokenA));
  assert.equal(hashOpaqueToken(tokenA).length, 64);
});

test('JWT access tokens embed sub, username, and unique jti', () => {
  const signed = signAccessToken({ userId: 'usr-123', username: 'banda_creator' });
  const payload = verifyAccessToken(signed.token);
  assert.equal(payload.sub, 'usr-123');
  assert.equal(payload.username, 'banda_creator');
  assert.equal(payload.jti, signed.jti);
  assert.equal(parseDurationToSec('15m', 60), 900);
  assert.equal(parseDurationToSec('30d', 60), 2592000);
});

test('Auth validation schemas reject malformed usernames and short passwords', () => {
  const bad = registerSchema.safeParse({
    username: 'bad user!',
    email: 'not-an-email',
    password: 'short',
    displayName: 'Test',
  });
  assert.equal(bad.success, false);

  const ok = loginSchema.safeParse({
    identifier: 'creator@neira.app',
    password: 'Password123!',
  });
  assert.equal(ok.success, true);
});
