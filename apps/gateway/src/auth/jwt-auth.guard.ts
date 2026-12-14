import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import type { JwtAccessPayload } from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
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

    const secret =
      process.env.JWT_ACCESS_SECRET ??
      'dev_neira_access_secret_replace_in_production_32chars';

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
    } catch (err) {
      if (err instanceof UnauthorizedException) throw err;
      // Fail-open on transient Redis check error while keeping JWT signature verified
    }

    req.user = decoded;
    return true;
  }
}
