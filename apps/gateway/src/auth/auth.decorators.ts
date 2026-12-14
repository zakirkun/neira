import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'neira:isPublic';
export const IS_OPTIONAL_AUTH_KEY = 'neira:isOptionalAuth';
export const RATE_LIMIT_KEY = 'neira:rateLimit';
export const SKIP_RATE_LIMIT_KEY = 'neira:skipRateLimit';

export interface RateLimitRule {
  limit: number;
  windowSec: number;
}

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const OptionalAuth = () => SetMetadata(IS_OPTIONAL_AUTH_KEY, true);
export const RateLimit = (rule: RateLimitRule) => SetMetadata(RATE_LIMIT_KEY, rule);
export const SkipGlobalRateLimit = () => SetMetadata(SKIP_RATE_LIMIT_KEY, true);
