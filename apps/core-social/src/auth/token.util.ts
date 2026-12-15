import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { resolveRequiredSecret } from '@neira/common';
import type { JwtAccessPayload } from '@neira/contracts';

const DEFAULT_ACCESS_TTL_SEC = 15 * 60; // 15m
const DEFAULT_REFRESH_TTL_SEC = 30 * 24 * 60 * 60; // 30d

export function parseDurationToSec(raw: string | undefined, fallbackSec: number): number {
  if (!raw) return fallbackSec;
  const trimmed = raw.trim();
  const match = /^(\d+)([smhd])?$/i.exec(trimmed);
  if (!match) return fallbackSec;
  const value = Number(match[1]);
  const unit = (match[2] ?? 's').toLowerCase();
  if (unit === 'm') return value * 60;
  if (unit === 'h') return value * 3600;
  if (unit === 'd') return value * 86400;
  return value;
}

export function getAccessTokenSecret(): string {
  return resolveRequiredSecret(['JWT_ACCESS_SECRET'], {
    devFallback: 'dev_neira_access_secret_replace_in_production_32chars',
    minLength: 32,
    label: 'JWT_ACCESS_SECRET',
  });
}

export function getAccessTtlSec(): number {
  return parseDurationToSec(process.env.JWT_ACCESS_EXPIRES_IN, DEFAULT_ACCESS_TTL_SEC);
}

export function getRefreshTtlSec(): number {
  return parseDurationToSec(process.env.JWT_REFRESH_EXPIRES_IN, DEFAULT_REFRESH_TTL_SEC);
}

export function signAccessToken(input: { userId: string; username: string }): {
  token: string;
  jti: string;
  expiresInSec: number;
} {
  const jti = randomUUID();
  const expiresInSec = getAccessTtlSec();
  const payload: JwtAccessPayload = {
    sub: input.userId,
    username: input.username,
    jti,
  };
  const token = jwt.sign(payload, getAccessTokenSecret(), {
    algorithm: 'HS256',
    expiresIn: expiresInSec,
  });
  return { token, jti, expiresInSec };
}

export function verifyAccessToken(token: string): JwtAccessPayload {
  const decoded = jwt.verify(token, getAccessTokenSecret(), {
    algorithms: ['HS256'],
  });
  if (typeof decoded === 'string' || !decoded.sub || !decoded.jti) {
    throw new Error('Invalid access token payload');
  }
  return decoded as JwtAccessPayload;
}
