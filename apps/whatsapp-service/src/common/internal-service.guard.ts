import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  INTERNAL_SERVICE_KEY_HEADER,
  isValidInternalServiceKey,
} from '@neira/common';
import type { Request } from 'express';

export const IS_PUBLIC_INTERNAL_KEY = 'neira:wa_public_internal';
export const PublicInternal = () => SetMetadata(IS_PUBLIC_INTERNAL_KEY, true);

/**
 * Enforces service-to-service authentication (`x-internal-service-key`) across all
 * internal WhatsApp Baileys endpoints so unauthenticated containers/hosts cannot hijack
 * sessions, read OTP logs, or send messages directly on port 3003.
 */
@Injectable()
export class InternalServiceGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_INTERNAL_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const req = context.switchToHttp().getRequest<Request>();
    const provided = req.headers[INTERNAL_SERVICE_KEY_HEADER];
    if (!isValidInternalServiceKey(provided)) {
      throw new UnauthorizedException({
        code: 'INTERNAL_SERVICE_AUTH_FAILED',
        message: 'Valid internal service credentials are required',
      });
    }
    return true;
  }
}
