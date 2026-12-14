import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { GatewayRedisService } from '../common/redis.service';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import {
  RATE_LIMIT_KEY,
  SKIP_RATE_LIMIT_KEY,
  type RateLimitRule,
} from '../auth/auth.decorators';

const DEFAULT_RULE: RateLimitRule = { limit: 120, windowSec: 60 };

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: GatewayRedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_RATE_LIMIT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return true;

    const rule =
      this.reflector.getAllAndOverride<RateLimitRule>(RATE_LIMIT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? DEFAULT_RULE;

    const http = context.switchToHttp();
    const req = http.getRequest<AuthenticatedRequest>();
    const res = http.getResponse<Response>();

    const actor = req.user?.sub ?? req.ip ?? 'anon';
    const route = req.route?.path ?? req.path ?? 'global';
    const key = `rl:${route}:${actor}`;

    try {
      const { count, ttlSec } = await this.redis.incrementRateLimit(key, rule.windowSec);
      const remaining = Math.max(0, rule.limit - count);

      res.setHeader('X-RateLimit-Limit', String(rule.limit));
      res.setHeader('X-RateLimit-Remaining', String(remaining));

      if (count > rule.limit) {
        res.setHeader('Retry-After', String(ttlSec));
        throw new HttpException(
          {
            code: 'RATE_LIMITED',
            message: `Too many requests; retry after ${ttlSec}s`,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (err) {
      if (err instanceof HttpException) throw err;
      // Fail open when Redis is temporarily unreachable
    }

    return true;
  }
}
