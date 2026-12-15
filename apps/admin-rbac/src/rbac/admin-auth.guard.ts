import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  hasPermission,
  type AdminAccessContext,
  type PermissionCode,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { verifyAdminToken, type AdminJwtPayload } from '../common/admin-security.util';
import { AdminAuthService } from './admin-auth.service';

export const ADMIN_PUBLIC_KEY = 'neira:adminPublic';
export const ADMIN_REQUIRED_PERMISSION_KEY = 'neira:adminRequiredPermission';
export const ADMIN_REQUIRED_ANY_PERMISSION_KEY = 'neira:adminRequiredAnyPermission';

export const PublicAdmin = () => SetMetadata(ADMIN_PUBLIC_KEY, true);
export const RequireAdminPermission = (permission: PermissionCode) =>
  SetMetadata(ADMIN_REQUIRED_PERMISSION_KEY, permission);
export const RequireAnyAdminPermission = (...permissions: PermissionCode[]) =>
  SetMetadata(ADMIN_REQUIRED_ANY_PERMISSION_KEY, permissions);

export interface AdminAuthenticatedRequest extends RequestWithCorrelation {
  adminAccess?: AdminAccessContext;
  adminJwt?: AdminJwtPayload;
}

export function extractAdminToken(headers: Record<string, string | string[] | undefined>): string | null {
  const custom = headers['x-admin-token'];
  const rawCustom = Array.isArray(custom) ? custom[0] : custom;
  if (rawCustom && rawCustom.trim().length > 0) return rawCustom.trim();

  const auth = headers.authorization;
  const rawAuth = Array.isArray(auth) ? auth[0] : auth;
  if (!rawAuth) return null;
  const match = /^Bearer\s+(.+)$/i.exec(rawAuth.trim());
  return match ? match[1].trim() : null;
}

@Injectable()
export class AdminRbacGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AdminAuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(ADMIN_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<AdminAuthenticatedRequest>();
    const token = extractAdminToken(req.headers);
    if (!token) {
      throw new UnauthorizedException({
        code: 'ADMIN_TOKEN_MISSING',
        message: 'Admin authentication token is required',
      });
    }

    let payload;
    try {
      payload = verifyAdminToken(token);
    } catch {
      throw new UnauthorizedException({
        code: 'ADMIN_TOKEN_INVALID',
        message: 'Admin session expired or invalid',
      });
    }

    if (payload.jti && typeof this.authService.isTokenRevoked === 'function') {
      const revoked = await this.authService.isTokenRevoked(payload.jti);
      if (revoked) {
        throw new UnauthorizedException({
          code: 'ADMIN_TOKEN_REVOKED',
          message: 'Admin session has been logged out or revoked',
        });
      }
    }

    const access = await this.authService.resolveAccessContext(payload.sub);
    req.adminAccess = access;
    req.adminJwt = payload;

    const requiredPermission = this.reflector.getAllAndOverride<PermissionCode | undefined>(
      ADMIN_REQUIRED_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredPermission) {
      const granted = new Set<string>(access.permissions);
      if (!hasPermission(granted, requiredPermission, access.admin.isSuperAdmin)) {
        throw new ForbiddenException({
          code: 'ADMIN_PERMISSION_DENIED',
          message: `Missing required permission "${requiredPermission}"`,
        });
      }
    }

    const requiredAny = this.reflector.getAllAndOverride<PermissionCode[] | undefined>(
      ADMIN_REQUIRED_ANY_PERMISSION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredAny && requiredAny.length > 0) {
      const granted = new Set<string>(access.permissions);
      const allowed = requiredAny.some((perm) =>
        hasPermission(granted, perm, access.admin.isSuperAdmin),
      );
      if (!allowed) {
        throw new ForbiddenException({
          code: 'ADMIN_PERMISSION_DENIED',
          message: `Missing one of required permissions: ${requiredAny.join(', ')}`,
        });
      }
    }

    return true;
  }
}
