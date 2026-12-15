import test from 'node:test';
import assert from 'node:assert/strict';
import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import {
  ADMIN_INTERNAL_KEY_HEADER,
  AdminInternalGuard,
  isValidAdminInternalKey,
  resolveAdminInternalKey,
} from './admin-internal.guard';

function makeContext(headers: Record<string, string | undefined>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

test('isValidAdminInternalKey validates matching secrets in constant time', () => {
  assert.equal(isValidAdminInternalKey('secret-123', 'secret-123'), true);
  assert.equal(isValidAdminInternalKey('secret-124', 'secret-123'), false);
  assert.equal(isValidAdminInternalKey('short', 'secret-123'), false);
  assert.equal(isValidAdminInternalKey(undefined, 'secret-123'), false);
});

test('AdminInternalGuard allows requests with configured key and rejects missing/invalid keys', () => {
  const guard = new AdminInternalGuard();
  const validCtx = makeContext({
    [ADMIN_INTERNAL_KEY_HEADER]: resolveAdminInternalKey(),
  });
  assert.equal(guard.canActivate(validCtx), true);

  assert.throws(() => guard.canActivate(makeContext({})), UnauthorizedException);
  assert.throws(
    () => guard.canActivate(makeContext({ [ADMIN_INTERNAL_KEY_HEADER]: 'wrong-secret' })),
    UnauthorizedException,
  );
});

test('resolveAdminInternalKey falls through to ADMIN_JWT_SECRET when ADMIN_INTERNAL_API_KEY is empty', () => {
  const prevApiKey = process.env.ADMIN_INTERNAL_API_KEY;
  const prevJwtSecret = process.env.ADMIN_JWT_SECRET;
  try {
    process.env.ADMIN_INTERNAL_API_KEY = '';
    process.env.ADMIN_JWT_SECRET = 'dev_neira_admin_secret_replace_in_production_32chars';
    assert.equal(
      resolveAdminInternalKey(),
      'dev_neira_admin_secret_replace_in_production_32chars',
    );
  } finally {
    if (prevApiKey === undefined) delete process.env.ADMIN_INTERNAL_API_KEY;
    else process.env.ADMIN_INTERNAL_API_KEY = prevApiKey;
    if (prevJwtSecret === undefined) delete process.env.ADMIN_JWT_SECRET;
    else process.env.ADMIN_JWT_SECRET = prevJwtSecret;
  }
});

test('resolveAdminInternalKey fails fast in production without env secret and generates random dev key', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevApiKey = process.env.ADMIN_INTERNAL_API_KEY;
  const prevJwtSecret = process.env.ADMIN_JWT_SECRET;
  try {
    delete process.env.ADMIN_INTERNAL_API_KEY;
    delete process.env.ADMIN_JWT_SECRET;
    process.env.NODE_ENV = 'test';
    const devKey = resolveAdminInternalKey();
    assert.ok(devKey.length >= 32);
    assert.equal(devKey.includes('dev_neira_admin_secret'), false);

    process.env.NODE_ENV = 'production';
    assert.throws(() => resolveAdminInternalKey(), /FATAL_SECURITY_CONFIG/);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevApiKey === undefined) delete process.env.ADMIN_INTERNAL_API_KEY;
    else process.env.ADMIN_INTERNAL_API_KEY = prevApiKey;
    if (prevJwtSecret === undefined) delete process.env.ADMIN_JWT_SECRET;
    else process.env.ADMIN_JWT_SECRET = prevJwtSecret;
  }
});
