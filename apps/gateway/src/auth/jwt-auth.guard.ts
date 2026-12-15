import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import type { AdminAccessContext, JwtAccessPayload } from '@neira/contracts';
import { resolveRequiredSecret, type RequestWithCorrelation } from '@neira/common';
import { GatewayRedisService } from '../common/redis.service';
import { IS_OPTIONAL_AUTH_KEY, IS_PUBLIC_KEY } from './auth.decorators';

export interface VerifiedDeviceAttestation {
  deviceId: string;
  deviceHash: string;
  tokenId: string;
  platform: 'IOS' | 'ANDROID' | 'WEB';
}

export interface AuthenticatedRequest extends RequestWithCorrelation {
  user?: JwtAccessPayload;
  deviceAttestation?: VerifiedDeviceAttestation;
  adminAccess?: AdminAccessContext;
}

export function extractBearerToken(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  const match = /^Bearer\s+(.+)$/i.exec(headerValue.trim());
  return match ? match[1].trim() : null;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: GatewayRedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const isOptional = this.reflector.getAllAndOverride<boolean>(IS_OPTIONAL_AUTH_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(req.headers.authorization);

    if (!token) {
      if (isOptional) return true;
      throw new UnauthorizedException({
        code: 'TOKEN_MISSING',
        message: 'Authorization Bearer token is required',
      });
    }

    const secret = resolveRequiredSecret(['JWT_ACCESS_SECRET'], {
      devFallback: 'dev_neira_access_secret_replace_in_production_32chars',
      minLength: 32,
      label: 'JWT_ACCESS_SECRET',
    });

    let decoded: JwtAccessPayload;
    try {
      const verified = jwt.verify(token, secret, { algorithms: ['HS256'] });
      if (typeof verified === 'string' || !verified.sub || !verified.jti) {
        throw new Error('Malformed token');
      }
      decoded = verified as JwtAccessPayload;
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) {
        throw new UnauthorizedException({
          code: 'TOKEN_EXPIRED',
          message: 'Access token has expired',
        });
      }
      throw new UnauthorizedException({
        code: 'TOKEN_INVALID',
        message: 'Access token is invalid',
      });
    }

    try {
      const revoked = await this.redis.isJtiRevoked(decoded.jti);
      if (revoked) {
        throw new UnauthorizedException({
          code: 'TOKEN_REVOKED',
          message: 'Access token has been revoked',
        });
      }

      if (typeof this.redis.getUserRevokedBefore === 'function') {
        const revokedBefore = await this.redis.getUserRevokedBefore(decoded.sub);
        if (
          revokedBefore !== null &&
          typeof decoded.iat === 'number' &&
          decoded.iat <= revokedBefore
        ) {
          throw new UnauthorizedException({
            code: 'TOKEN_REVOKED',
            message: 'Session was revoked; please sign in again',
          });
        }
      }
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      // Fail-closed on sensitive mutations when Redis revocation store is unavailable (`GW-08`)
      const method = (req.method ?? 'GET').toUpperCase();
      const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
      if (isMutation && process.env.NODE_ENV !== 'test') {
        throw new ServiceUnavailableException({
          code: 'AUTH_REVOCATION_STORE_UNAVAILABLE',
          message: 'Authentication service temporarily unavailable; please retry shortly',
        });
      }
    }

    req.user = decoded;
    return true;
  }
}
