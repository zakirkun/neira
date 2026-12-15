import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import {
  ForbiddenException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { PERMISSIONS, type AdminAccessContext, type PermissionCode } from '@neira/contracts';
import { signAdminToken } from '../common/admin-security.util';
import {
  ADMIN_PUBLIC_KEY,
  ADMIN_REQUIRED_PERMISSION_KEY,
  AdminRbacGuard,
  type AdminAuthenticatedRequest,
} from '../rbac/admin-auth.guard';
import type { AdminAuthService } from '../rbac/admin-auth.service';
import { escapeCsvCell } from '../rbac/rbac.util';

function makeCtx(token?: string): ExecutionContext {
  const req = {
    headers: token ? { 'x-admin-token': token } : {},
  } as unknown as AdminAuthenticatedRequest;
  return {
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

test('RBAC bypass fuzzing rejects alg:none tokens, wrong-secret JWTs, and unauthorized role escalation', async () => {
  const limitedAccess: AdminAccessContext = {
    admin: {
      id: 'curator-1',
      email: 'curator@neira.app',
      fullName: 'Curator',
      avatarUrl: null,
      isSuperAdmin: false,
    },
    roles: ['content_curator'],
    permissions: [PERMISSIONS.CURATION_PLACE_READ, PERMISSIONS.CURATION_PLACE_WRITE],
    menuTree: [],
  };

  const mockAuth = {
    resolveAccessContext: async () => limitedAccess,
  } as unknown as AdminAuthService;

  const makeGuard = (requiredPerm: PermissionCode) =>
    new AdminRbacGuard(
      {
        getAllAndOverride: (key: string) => {
          if (key === ADMIN_PUBLIC_KEY) return false;
          if (key === ADMIN_REQUIRED_PERMISSION_KEY) return requiredPerm;
          return undefined;
        },
      } as unknown as Reflector,
      mockAuth,
    );

  // 1. Forged JWT signed with attacker secret (claiming isSuperAdmin: true) -> 401
  const forgedJwt = jwt.sign(
    { sub: 'curator-1', email: 'curator@neira.app', isSuperAdmin: true },
    'attacker_wrong_secret',
    { algorithm: 'HS256' },
  );
  await assert.rejects(
    () => makeGuard(PERMISSIONS.RBAC_ROLE_WRITE).canActivate(makeCtx(forgedJwt)),
    UnauthorizedException,
  );

  // 2. Unsigned alg:none JWT -> 401
  const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const algNoneBody = Buffer.from(
    JSON.stringify({ sub: 'curator-1', isSuperAdmin: true, exp: 9999999999 }),
  ).toString('base64url');
  await assert.rejects(
    () => makeGuard(PERMISSIONS.RBAC_ROLE_WRITE).canActivate(makeCtx(`${algNoneHeader}.${algNoneBody}.`)),
    UnauthorizedException,
  );

  // 3. Valid curator token rejected with 403 across all privileged endpoints
  const { token } = signAdminToken({
    adminId: 'curator-1',
    email: 'curator@neira.app',
    isSuperAdmin: false,
  });

  const restrictedPermissions: PermissionCode[] = [
    PERMISSIONS.RBAC_ROLE_WRITE,
    PERMISSIONS.RBAC_MENU_WRITE,
    PERMISSIONS.USERS_ACCOUNT_BAN,
    PERMISSIONS.VIDEOS_CONTENT_REMOVE,
    PERMISSIONS.OPS_TRANSCODE_RETRY,
    PERMISSIONS.WHATSAPP_SESSION_MANAGE,
    PERMISSIONS.AUDIT_LOG_READ,
  ];

  for (const perm of restrictedPermissions) {
    await assert.rejects(() => makeGuard(perm).canActivate(makeCtx(token)), ForbiddenException);
  }

  // 4. Permitted curation endpoint succeeds
  assert.equal(await makeGuard(PERMISSIONS.CURATION_PLACE_WRITE).canActivate(makeCtx(token)), true);

  // 5. Revoked (logged-out) admin token JTI is rejected with 401
  const mockAuthRevoked = {
    resolveAccessContext: async () => limitedAccess,
    isTokenRevoked: async () => true,
  } as unknown as AdminAuthService;
  const guardWithRevocation = new AdminRbacGuard(
    {
      getAllAndOverride: (key: string) =>
        key === ADMIN_PUBLIC_KEY ? false : PERMISSIONS.CURATION_PLACE_READ,
    } as unknown as Reflector,
    mockAuthRevoked,
  );
  await assert.rejects(
    () => guardWithRevocation.canActivate(makeCtx(token)),
    UnauthorizedException,
  );
});

test('Audit CSV export neutralizes spreadsheet formula injection vectors', () => {
  for (const vector of ['=HYPERLINK("http://evil")', '+1+1', '-CMD()', '@SUM(A1:A9)']) {
    const escaped = escapeCsvCell(vector);
    assert.ok(
      escaped.startsWith("'") || escaped.startsWith(`"'`),
      `Formula vector ${vector} was not neutralized: ${escaped}`,
    );
  }
});
