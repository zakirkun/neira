import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  CLIENT_BOOT_TOKEN_HEADER,
  verifyClientBootToken,
} from '@neira/common';
import type { AuthenticatedRequest } from './jwt-auth.guard';

const KNOWN_CRAWLER_UA_PATTERN =
  /(bot|crawler|spider|scrapy|headlesschrome|phantomjs|python-requests|curl\/|wget\/)/i;

export function isSuspiciousCrawlerUserAgent(userAgent?: string): boolean {
  if (!userAgent) return false;
  return KNOWN_CRAWLER_UA_PATTERN.test(userAgent);
}

/**
 * Enforces that sensitive public auth endpoints (Register, Login, OTP, Forgot Password, Captcha)
 * carry a valid short-lived `X-Neira-Client-Token` acquired during app splash boot.
 * Blocks headless crawlers & scripts attempting to abuse account creation directly.
 */
@Injectable()
export class ClientBootTokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    if (process.env.DISABLE_CLIENT_BOOT_TOKEN === 'true') {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const rawHeader = req.headers[CLIENT_BOOT_TOKEN_HEADER];
    const token = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const rawUa = req.headers['user-agent'];
    const userAgent = Array.isArray(rawUa) ? rawUa[0] : rawUa;

    if (!token) {
      throw new ForbiddenException({
        code: isSuspiciousCrawlerUserAgent(userAgent)
          ? 'CRAWLER_BLOCKED'
          : 'CLIENT_BOOT_TOKEN_REQUIRED',
        message: 'Valid client boot attestation token is required. Restart the app to refresh.',
      });
    }

    try {
      verifyClientBootToken(token, { expectedUserAgent: userAgent });
    } catch (err) {
      throw new ForbiddenException({
        code: 'CLIENT_BOOT_TOKEN_INVALID',
        message:
          err instanceof Error
            ? `Client attestation rejected (${err.message}). Please relaunch the app.`
            : 'Client attestation rejected',
      });
    }

    return true;
  }
}
