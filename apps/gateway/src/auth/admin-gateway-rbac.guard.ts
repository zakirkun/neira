import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AdminAccessContext, ApiResponse, PermissionCode } from '@neira/contracts';
import {
  INTERNAL_SERVICE_KEY_HEADER,
  resolveInternalServiceKey,
} from '@neira/common';
import type { AuthenticatedRequest } from './jwt-auth.guard';

export const GATEWAY_ADMIN_PERMS_KEY = 'neira:gw_admin_perms';
export const GATEWAY_ADMIN_ANY_PERMS_KEY = 'neira:gw_admin_any_perms';

export const RequireGatewayAdminPermission = (...perms: PermissionCode[]) =>
  SetMetadata(GATEWAY_ADMIN_PERMS_KEY, perms);

export const RequireAnyGatewayAdminPermission = (...perms: PermissionCode[]) =>
  SetMetadata(GATEWAY_ADMIN_ANY_PERMS_KEY, perms);

/**
 * Verifies the caller's `x-admin-token` JWT against `admin-rbac-service` and enforces
 * backend RBAC permissions on gateway routes targeting `core-social` (`/admin/content/*`)
 * and `whatsapp-service` (`/admin/whatsapp/*`).
 */
@Injectable()
export class AdminGatewayRbacGuard implements CanActivate {
  private readonly adminRbacUrl = (
    process.env.ADMIN_RBAC_URL ?? 'http://localhost:3002'
  ).replace(/\/$/, '');

  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredAll =
      this.reflector.getAllAndOverride<PermissionCode[]>(GATEWAY_ADMIN_PERMS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    const requiredAny =
      this.reflector.getAllAndOverride<PermissionCode[]>(GATEWAY_ADMIN_ANY_PERMS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const rawToken = req.headers['x-admin-token'];
    const token = Array.isArray(rawToken) ? rawToken[0] : rawToken;

    if (!token || token.trim().length === 0) {
      throw new UnauthorizedException({
        code: 'ADMIN_TOKEN_MISSING',
        message: 'Valid admin session token (x-admin-token) is required',
      });
    }

    let access: AdminAccessContext;
    try {
      const res = await fetch(`${this.adminRbacUrl}/internal/admin/auth/me`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'x-admin-token': token.trim(),
          [INTERNAL_SERVICE_KEY_HEADER]: resolveInternalServiceKey(),
        },
        signal: AbortSignal.timeout(3000),
      });

      if (!res.ok) {
        throw new UnauthorizedException({
          code: 'ADMIN_TOKEN_INVALID',
          message: 'Admin session is invalid, expired, or revoked',
        });
      }

      const body = (await res.json()) as ApiResponse<AdminAccessContext>;
      if (!body.success || !body.data?.admin) {
        throw new UnauthorizedException({
          code: 'ADMIN_TOKEN_INVALID',
          message: 'Unable to resolve admin RBAC context',
        });
      }
      access = body.data;
    } catch (err) {
      if (err instanceof UnauthorizedException || err instanceof ForbiddenException) {
        throw err;
      }
      throw new UnauthorizedException({
        code: 'ADMIN_AUTH_UNAVAILABLE',
        message: 'Admin RBAC verification service is unavailable',
      });
    }

    req.adminAccess = access;

    if (access.admin.isSuperAdmin) {
      return true;
    }

    const granted = new Set<string>(access.permissions ?? []);

    if (requiredAll.length > 0 && !requiredAll.every((perm) => granted.has(perm))) {
      throw new ForbiddenException({
        code: 'ADMIN_PERMISSION_DENIED',
        message: `Missing required permission(s): ${requiredAll.join(', ')}`,
      });
    }

    if (requiredAny.length > 0 && !requiredAny.some((perm) => granted.has(perm))) {
      throw new ForbiddenException({
        code: 'ADMIN_PERMISSION_DENIED',
        message: `Missing one of required permissions: ${requiredAny.join(', ')}`,
      });
    }

    return true;
  }
}
