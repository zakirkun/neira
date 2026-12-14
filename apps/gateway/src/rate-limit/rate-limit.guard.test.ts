import test from 'node:test';
import assert from 'node:assert/strict';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { HttpException, HttpStatus } from '@nestjs/common';
import { RateLimitGuard } from './rate-limit.guard';
import type { GatewayRedisService } from '../common/redis.service';

test('RateLimitGuard blocks requests exceeding configured window threshold', async () => {
  let counter = 0;
  const headers: Record<string, string> = {};

  const reflector = {
    getAllAndOverride: (key: string) =>
      key === 'neira:skipRateLimit' ? false : { limit: 2, windowSec: 60 },
  } as unknown as Reflector;

  const guard = new RateLimitGuard(reflector, {
    incrementRateLimit: async () => {
      counter += 1;
      return { count: counter, ttlSec: 45 };
    },
  } as unknown as GatewayRedisService);

  const ctx = {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({
      getRequest: () => ({ ip: '127.0.0.1', path: '/api/v1/auth/login' }),
      getResponse: () => ({
        setHeader: (k: string, v: string) => {
          headers[k] = v;
        },
      }),
    }),
  } as unknown as ExecutionContext;

  assert.equal(await guard.canActivate(ctx), true);
  assert.equal(await guard.canActivate(ctx), true);
  assert.equal(headers['X-RateLimit-Remaining'], '0');

  await assert.rejects(
    () => guard.canActivate(ctx),
    (err: unknown) =>
      err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS,
  );
  assert.equal(headers['Retry-After'], '45');
});
