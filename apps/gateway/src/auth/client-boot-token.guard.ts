import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  CLIENT_BOOT_TOKEN_HEADER,
  CLIENT_DEVICE_ID_HEADER,
  CLIENT_NONCE_HEADER,
  CLIENT_SIGNATURE_HEADER,
  CLIENT_TIMESTAMP_HEADER,
} from '@neira/common';
import { DeviceTokenService } from './device-token.service';
import type { AuthenticatedRequest } from './jwt-auth.guard';

const KNOWN_CRAWLER_UA_PATTERN =
  /(bot|crawler|spider|scrapy|headlesschrome|phantomjs|python-requests|curl\/|wget\/)/i;

export function isSuspiciousCrawlerUserAgent(userAgent?: string): boolean {
  if (!userAgent) return false;
  return KNOWN_CRAWLER_UA_PATTERN.test(userAgent);
}

function readSingleHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const raw = headers[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

/**
 * Enforces that sensitive public auth endpoints carry:
 * 1. A unique per-device `X-Neira-Client-Token` (`ngw_v2`, HKDF-signed, strictly 1 active per device in Redis)
 * 2. Matching `X-Neira-Device-Id`, fresh `X-Neira-Timestamp` (±60s), and single-use `X-Neira-Nonce`
 * 3. A valid Ed25519 Proof-of-Possession signature (`X-Neira-Device-Sig`) bound to method, path, nonce & token ID
 *
 * Blocks headless crawlers, stolen bearer token replays, and synthetic account abuse.
 */
@Injectable()
export class ClientBootTokenGuard implements CanActivate {
  constructor(private readonly deviceTokenService: DeviceTokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      process.env.DISABLE_CLIENT_BOOT_TOKEN === 'true' &&
      process.env.NODE_ENV !== 'production'
    ) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const headers = req.headers as Record<string, string | string[] | undefined>;
    const token = readSingleHeader(headers, CLIENT_BOOT_TOKEN_HEADER);
    const deviceId = readSingleHeader(headers, CLIENT_DEVICE_ID_HEADER);
    const timestampHeader = readSingleHeader(headers, CLIENT_TIMESTAMP_HEADER);
    const nonce = readSingleHeader(headers, CLIENT_NONCE_HEADER);
    const signature = readSingleHeader(headers, CLIENT_SIGNATURE_HEADER);
    const userAgent = readSingleHeader(headers, 'user-agent');

    if (!token) {
      throw new ForbiddenException({
        code: isSuspiciousCrawlerUserAgent(userAgent)
          ? 'CRAWLER_BLOCKED'
          : 'CLIENT_BOOT_TOKEN_REQUIRED',
        message: 'Valid client boot attestation token is required. Restart the app to refresh.',
      });
    }

    const reqPath = req.originalUrl || req.url || '/';
    const attestation = await this.deviceTokenService.verifyRequestAttestation({
      token,
      deviceId,
      timestampHeader,
      nonce,
      signature,
      method: req.method || 'POST',
      path: reqPath,
      userAgent,
    });

    req.deviceAttestation = attestation;
    return true;
  }
}
