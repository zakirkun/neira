import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import type { AuthenticatedRequest } from './jwt-auth.guard';

export const ADMIN_INTERNAL_KEY_HEADER = 'x-admin-internal-key';

// Runtime-generated ephemeral 256-bit key used only in non-production when env var is omitted.
// Zero hardcoded secrets exist in source code; production fails fast if unconfigured.
let ephemeralAdminInternalKey: string | null = null;

export function resolveAdminInternalKey(): string {
  const configured =
    process.env.ADMIN_INTERNAL_API_KEY?.trim() ||
    process.env.ADMIN_JWT_SECRET?.trim() ||
    '';

  if (configured.length >= 32) {
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL_SECURITY_CONFIG: ADMIN_INTERNAL_API_KEY or ADMIN_JWT_SECRET (min 32 chars) must be configured in production',
    );
  }

  if (!ephemeralAdminInternalKey) {
    ephemeralAdminInternalKey = crypto.randomBytes(32).toString('hex');
  }
  return ephemeralAdminInternalKey;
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
