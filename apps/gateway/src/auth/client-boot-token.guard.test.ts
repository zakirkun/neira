import test from 'node:test';
import assert from 'node:assert/strict';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { CLIENT_BOOT_TOKEN_HEADER, signClientBootToken } from '@neira/common';
import {
  ClientBootTokenGuard,
  isSuspiciousCrawlerUserAgent,
} from './client-boot-token.guard';

function makeContext(headers: Record<string, string | undefined>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

test('ClientBootTokenGuard allows valid splash boot token and blocks crawlers or missing/mismatched tokens', () => {
  const guard = new ClientBootTokenGuard();
  const ua = 'NeiraMobile/1.0 (Android)';
  const { token } = signClientBootToken({
    deviceId: 'device-123',
    platform: 'ANDROID',
    userAgent: ua,
  });

  // Valid app request passes
  assert.equal(
    guard.canActivate(
      makeContext({
        [CLIENT_BOOT_TOKEN_HEADER]: token,
        'user-agent': ua,
      }),
    ),
    true,
  );

  // Missing token from crawler is blocked
  assert.equal(isSuspiciousCrawlerUserAgent('python-requests/2.31.0'), true);
  assert.throws(
    () => guard.canActivate(makeContext({ 'user-agent': 'python-requests/2.31.0' })),
    ForbiddenException,
  );

  // Stolen token replayed with different UA is blocked
  assert.throws(
    () =>
      guard.canActivate(
        makeContext({
          [CLIENT_BOOT_TOKEN_HEADER]: token,
          'user-agent': 'curl/8.4.0',
        }),
      ),
    ForbiddenException,
  );
});
