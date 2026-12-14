import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { UnauthorizedException } from '@nestjs/common';
import {
  extractBearerToken,
  JwtAuthGuard,
  type AuthenticatedRequest,
} from './jwt-auth.guard';
import type { GatewayRedisService } from '../common/redis.service';

function createMockContext(headers: Record<string, string | undefined>): {
  ctx: ExecutionContext;
  req: AuthenticatedRequest;
} {
  const req = { headers } as unknown as AuthenticatedRequest;
  const ctx = {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

test('extractBearerToken extracts token case-insensitively', () => {
  assert.equal(extractBearerToken('Bearer abc.def.ghi'), 'abc.def.ghi');
  assert.equal(extractBearerToken('bearer xyz'), 'xyz');
  assert.equal(extractBearerToken('Basic 123'), null);
});

test('JwtAuthGuard accepts valid token and rejects revoked jti', async () => {
  const secret = 'dev_neira_access_secret_replace_in_production_32chars';
  const token = jwt.sign({ sub: 'u-1', username: 'neira', jti: 'jti-1' }, secret, {
    expiresIn: 60,
  });

  const reflector = {
    getAllAndOverride: () => false,
  } as unknown as Reflector;

  const guardAllow = new JwtAuthGuard(reflector, {
    isJtiRevoked: async () => false,
  } as unknown as GatewayRedisService);

  const { ctx, req } = createMockContext({ authorization: `Bearer ${token}` });
  assert.equal(await guardAllow.canActivate(ctx), true);
  assert.equal(req.user?.sub, 'u-1');

  const guardRevoked = new JwtAuthGuard(reflector, {
    isJtiRevoked: async () => true,
  } as unknown as GatewayRedisService);

  await assert.rejects(() => guardRevoked.canActivate(ctx), UnauthorizedException);
});
