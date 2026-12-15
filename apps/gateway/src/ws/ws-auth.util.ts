import jwt from 'jsonwebtoken';
import { resolveRequiredSecret } from '@neira/common';
import type { JwtAccessPayload } from '@neira/contracts';
export { WS_FANOUT_CHANNEL } from '../common/redis.service';

export function userRoomName(userId: string): string {
  return `user:${userId}`;
}

export function extractWsToken(handshake: {
  auth?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
}): string | null {
  const authToken = handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    return authToken.startsWith('Bearer ') ? authToken.slice(7).trim() : authToken.trim();
  }
  const headerAuth = handshake.headers?.authorization;
  if (typeof headerAuth === 'string') {
    const match = /^Bearer\s+(.+)$/i.exec(headerAuth.trim());
    return match ? match[1].trim() : null;
  }
  return null;
}

export function verifyWsAccessToken(
  token: string,
  secret = resolveRequiredSecret(['JWT_ACCESS_SECRET'], {
    devFallback: 'dev_neira_access_secret_replace_in_production_32chars',
    minLength: 32,
    label: 'JWT_ACCESS_SECRET',
  }),
): JwtAccessPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  if (typeof decoded === 'string' || !decoded.sub || !decoded.jti) {
    throw new Error('INVALID_WS_TOKEN');
  }
  return decoded as JwtAccessPayload;
}
