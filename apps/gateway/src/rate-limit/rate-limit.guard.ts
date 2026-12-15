import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { GatewayRedisService } from '../common/redis.service';
import { GatewayMetricsService } from '../metrics/metrics.service';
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
    @Optional() private readonly metrics?: GatewayMetricsService,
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
    const method = (req.method ?? 'GET').toUpperCase();
    const route = req.route?.path ?? req.path ?? 'global';
    const key = `rl:${method}:${route}:${actor}`;

    let count: number;
    let ttlSec: number;
    try {
      const result = await this.redis.incrementRateLimit(key, rule.windowSec);
      count = result.count;
      ttlSec = result.ttlSec;
    } catch {
      // Bounded in-memory fallback when Redis is unavailable so limits never fail completely open (`GW-08`)
      const fallback =
        typeof this.redis.incrementLocalFallbackRateLimit === 'function'
          ? this.redis.incrementLocalFallbackRateLimit(key, rule.windowSec)
          : { count: 1, ttlSec: rule.windowSec };
      count = fallback.count;
      ttlSec = fallback.ttlSec;
    }

    const remaining = Math.max(0, rule.limit - count);
    res.setHeader('X-RateLimit-Limit', String(rule.limit));
    res.setHeader('X-RateLimit-Remaining', String(remaining));

    if (count > rule.limit) {
      this.metrics?.recordRateLimitBlocked('api_global');
      res.setHeader('Retry-After', String(ttlSec));
      throw new HttpException(
        {
          code: 'RATE_LIMITED',
          message: `Too many requests; retry after ${ttlSec}s`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return true;
  }
}
