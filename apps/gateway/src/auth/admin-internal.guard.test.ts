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
