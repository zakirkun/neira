import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { resolveRequiredSecret } from '../security/secret-config.util';

export interface MediaUploadTicketPayload {
  jti: string;
  videoId: string;
  authorId: string;
  rawObjectKey: string;
  contentType: string;
  maxBytes: number;
  exp: number; // unix seconds
}

export function getMediaProxySigningSecret(): string {
  return resolveRequiredSecret(['MEDIA_PROXY_SIGNING_SECRET'], {
    devFallback: 'dev_neira_media_proxy_secret_replace_in_production_32chars',
    minLength: 32,
    label: 'MEDIA_PROXY_SIGNING_SECRET',
  });
}

export function signMediaUploadTicket(
  payload: Omit<MediaUploadTicketPayload, 'exp' | 'jti'> & { jti?: string },
  expiresInSec = 600,
  secret = getMediaProxySigningSecret(),
): string {
  const fullPayload: MediaUploadTicketPayload = {
    ...payload,
    jti: payload.jti ?? `mut_${randomUUID().replace(/-/g, '')}`,
    exp: Math.floor(Date.now() / 1000) + expiresInSec,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyMediaUploadTicket(
  token: string,
  secret = getMediaProxySigningSecret(),
  nowSec = Math.floor(Date.now() / 1000),
): MediaUploadTicketPayload {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) {
    throw new Error('INVALID_TICKET_FORMAT');
  }
  const encoded = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('INVALID_TICKET_SIGNATURE');
  }

  const parsed = JSON.parse(
    Buffer.from(encoded, 'base64url').toString('utf8'),
  ) as MediaUploadTicketPayload;

  if (
    !parsed.jti ||
    typeof parsed.jti !== 'string' ||
    !parsed.videoId ||
    !parsed.authorId ||
    !parsed.rawObjectKey ||
    typeof parsed.exp !== 'number'
  ) {
    throw new Error('MALFORMED_TICKET_PAYLOAD');
  }
  if (parsed.exp <= nowSec) {
    throw new Error('TICKET_EXPIRED');
  }

  return parsed;
}
