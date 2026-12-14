import { createHmac, timingSafeEqual } from 'node:crypto';

export interface MediaUploadTicketPayload {
  videoId: string;
  authorId: string;
  rawObjectKey: string;
  contentType: string;
  maxBytes: number;
  exp: number; // unix seconds
}

export function getMediaProxySigningSecret(): string {
  return (
    process.env.MEDIA_PROXY_SIGNING_SECRET ??
    process.env.JWT_ACCESS_SECRET ??
    'dev_neira_media_proxy_secret_replace_in_production_32chars'
  );
}

export function signMediaUploadTicket(
  payload: Omit<MediaUploadTicketPayload, 'exp'>,
  expiresInSec = 600,
  secret = getMediaProxySigningSecret(),
): string {
  const fullPayload: MediaUploadTicketPayload = {
    ...payload,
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

  if (!parsed.videoId || !parsed.authorId || !parsed.rawObjectKey || typeof parsed.exp !== 'number') {
    throw new Error('MALFORMED_TICKET_PAYLOAD');
  }
  if (parsed.exp <= nowSec) {
    throw new Error('TICKET_EXPIRED');
  }

  return parsed;
}
