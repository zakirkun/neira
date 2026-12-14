import jwt from 'jsonwebtoken';
import type { JwtAccessPayload } from '@neira/contracts';
import { extractBearerToken } from '../auth/jwt-auth.guard';

export const WS_FANOUT_CHANNEL = 'neira:ws:fanout';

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
    return extractBearerToken(headerAuth);
  }
  return null;
}

export function verifyWsAccessToken(
  token: string,
  secret = process.env.JWT_ACCESS_SECRET ??
    'dev_neira_access_secret_replace_in_production_32chars',
): JwtAccessPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  if (typeof decoded === 'string' || !decoded.sub || !decoded.jti) {
    throw new Error('INVALID_WS_TOKEN');
  }
  return decoded as JwtAccessPayload;
}
