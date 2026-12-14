import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { PERMISSIONS, type AdminAccessContext } from '@neira/contracts';
import { signAdminToken } from '../common/admin-security.util';
import {
  ADMIN_PUBLIC_KEY,
  ADMIN_REQUIRED_PERMISSION_KEY,
  AdminRbacGuard,
  type AdminAuthenticatedRequest,
} from './admin-auth.guard';
import type { AdminAuthService } from './admin-auth.service';

function makeContext(headers: Record<string, string | undefined>): {
  ctx: ExecutionContext;
  req: AdminAuthenticatedRequest;
} {
  const req = { headers } as unknown as AdminAuthenticatedRequest;
  const ctx = {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

test('AdminRbacGuard enforces required permissions and rejects unauthorized staff with HTTP 403', async () => {
  const { token } = signAdminToken({
    adminId: 'staff-mod-1',
    email: 'mod@neira.app',
    isSuperAdmin: false,
  });

  const modAccess: AdminAccessContext = {
    admin: {
      id: 'staff-mod-1',
      email: 'mod@neira.app',
      fullName: 'Frontline Mod',
      avatarUrl: null,
      isSuperAdmin: false,
    },
    roles: ['moderator'],
    permissions: [PERMISSIONS.MODERATION_REPORT_READ],
    menuTree: [],
  };

  const mockAuthService = {
    resolveAccessContext: async () => modAccess,
  } as unknown as AdminAuthService;

  const makeReflector = (requiredPerm?: string) =>
    ({
      getAllAndOverride: (key: string) => {
        if (key === ADMIN_PUBLIC_KEY) return false;
        if (key === ADMIN_REQUIRED_PERMISSION_KEY) return requiredPerm;
        return undefined;
      },
    }) as unknown as Reflector;

  // Missing token -> 401
  const guardMod = new AdminRbacGuard(makeReflector(PERMISSIONS.MODERATION_REPORT_READ), mockAuthService);
  await assert.rejects(() => guardMod.canActivate(makeContext({}).ctx), UnauthorizedException);

  // Granted permission -> allowed & attaches adminAccess
  const { ctx, req } = makeContext({ 'x-admin-token': token });
  assert.equal(await guardMod.canActivate(ctx), true);
  assert.equal(req.adminAccess?.admin.email, 'mod@neira.app');

  // Unauthorized permission (RBAC_ROLE_WRITE) -> 403 Forbidden
  const guardRbacWrite = new AdminRbacGuard(
    makeReflector(PERMISSIONS.RBAC_ROLE_WRITE),
    mockAuthService,
  );
  await assert.rejects(
    () => guardRbacWrite.canActivate(makeContext({ 'x-admin-token': token }).ctx),
    ForbiddenException,
  );
});
