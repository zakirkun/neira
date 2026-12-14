import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import type { AuthenticatedRequest } from './jwt-auth.guard';

export const ADMIN_INTERNAL_KEY_HEADER = 'x-admin-internal-key';

export function resolveAdminInternalKey(): string {
  return (
    process.env.ADMIN_INTERNAL_API_KEY ??
    process.env.ADMIN_JWT_SECRET ??
    'dev_neira_admin_secret_replace_in_production_32chars'
  );
}

export function isValidAdminInternalKey(
  provided: string | string[] | undefined,
  expected = resolveAdminInternalKey(),
): boolean {
  const raw = Array.isArray(provided) ? provided[0] : provided;
  if (!raw || !expected) return false;
  const a = Buffer.from(raw, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

@Injectable()
export class AdminInternalGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const provided = req.headers[ADMIN_INTERNAL_KEY_HEADER];
    if (!isValidAdminInternalKey(provided)) {
      throw new UnauthorizedException({
        code: 'ADMIN_INTERNAL_AUTH_FAILED',
        message: 'Valid internal admin credentials are required',
      });
    }
    return true;
  }
}
