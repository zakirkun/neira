import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const CLIENT_BOOT_TOKEN_HEADER = 'x-neira-client-token';

export interface ClientBootTokenPayload {
  nonce: string;
  deviceId: string;
  platform: 'IOS' | 'ANDROID' | 'WEB';
  appVersion: string;
  uaHash: string | null;
  iat: number;
  exp: number;
}

const DEFAULT_BOOT_TOKEN_TTL_SEC = 900; // 15 minutes

function getClientBootSecret(): string {
  return (
    process.env.CLIENT_BOOT_TOKEN_SECRET ??
    process.env.JWT_ACCESS_SECRET ??
    'dev_neira_boot_token_secret_replace_in_production_32chars'
  );
}

export function hashUserAgent(userAgent?: string): string | null {
  const clean = userAgent?.trim();
  if (!clean) return null;
  return createHash('sha256').update(clean.toLowerCase()).digest('hex').slice(0, 16);
}

export function signClientBootToken(
  input: {
    deviceId: string;
    platform: 'IOS' | 'ANDROID' | 'WEB';
    appVersion?: string;
    userAgent?: string;
    expiresInSec?: number;
  },
  secret = getClientBootSecret(),
): { token: string; expiresInSec: number; issuedAt: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresInSec = input.expiresInSec ?? DEFAULT_BOOT_TOKEN_TTL_SEC;
  const payload: ClientBootTokenPayload = {
    nonce: randomBytes(12).toString('base64url'),
    deviceId: input.deviceId.trim().slice(0, 128),
    platform: input.platform,
    appVersion: (input.appVersion ?? '1.0.0').trim().slice(0, 32),
    uaHash: hashUserAgent(input.userAgent),
    iat: nowSec,
    exp: nowSec + expiresInSec,
  };

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresInSec,
    issuedAt: new Date(nowSec * 1000).toISOString(),
  };
}

export function verifyClientBootToken(
  token: string,
  options?: {
    expectedUserAgent?: string;
    secret?: string;
    nowSec?: number;
  },
): ClientBootTokenPayload {
  const secret = options?.secret ?? getClientBootSecret();
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) {
    throw new Error('CLIENT_TOKEN_MALFORMED');
  }

  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('CLIENT_TOKEN_INVALID_SIGNATURE');
  }

  const parsed = JSON.parse(
    Buffer.from(encoded, 'base64url').toString('utf8'),
  ) as ClientBootTokenPayload;

  if (!parsed.deviceId || !parsed.nonce || parsed.exp <= nowSec) {
    throw new Error('CLIENT_TOKEN_EXPIRED');
  }

  if (parsed.uaHash && options?.expectedUserAgent) {
    const actualUaHash = hashUserAgent(options.expectedUserAgent);
    if (actualUaHash && actualUaHash !== parsed.uaHash) {
      throw new Error('CLIENT_TOKEN_UA_MISMATCH');
    }
  }

  return parsed;
}
