import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import jwt from 'jsonwebtoken';
import { type ZodType, type ZodTypeDef } from 'zod';
import { resolveRequiredSecret } from '@neira/common';

export interface AdminJwtPayload {
  sub: string;
  jti: string;
  email: string;
  isSuperAdmin: boolean;
  iat?: number;
  exp?: number;
}

const ADMIN_JWT_TTL_SEC = 60 * 60 * 12; // 12 hours

function getAdminJwtSecret(): string {
  return resolveRequiredSecret(['ADMIN_JWT_SECRET'], {
    devFallback: 'dev_neira_admin_secret_replace_in_production_32chars',
    minLength: 32,
    label: 'ADMIN_JWT_SECRET',
  });
}

export async function hashAdminPassword(password: string): Promise<string> {
  return hash(password, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyAdminPassword(
  passwordHash: string,
  plainPassword: string,
): Promise<boolean> {
  try {
    return await verify(passwordHash, plainPassword);
  } catch {
    return false;
  }
}

export function signAdminToken(payload: {
  adminId: string;
  email: string;
  isSuperAdmin: boolean;
}): { token: string; jti: string; expiresInSec: number } {
  const jti = randomUUID();
  const token = jwt.sign(
    {
      sub: payload.adminId,
      jti,
      email: payload.email,
      isSuperAdmin: payload.isSuperAdmin,
    } satisfies AdminJwtPayload,
    getAdminJwtSecret(),
    { algorithm: 'HS256', expiresIn: ADMIN_JWT_TTL_SEC },
  );
  return { token, jti, expiresInSec: ADMIN_JWT_TTL_SEC };
}

export function verifyAdminToken(token: string): AdminJwtPayload {
  const decoded = jwt.verify(token, getAdminJwtSecret(), { algorithms: ['HS256'] });
  if (typeof decoded === 'string' || !decoded.sub) {
    throw new Error('MALFORMED_ADMIN_TOKEN');
  }
  return decoded as AdminJwtPayload;
}

export function parseWithSchema<TOutput>(
  schema: ZodType<TOutput, ZodTypeDef, unknown>,
  input: unknown,
): TOutput {
  const result = schema.safeParse(input);
  if (!result.success) {
    const messages = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`,
    );
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: messages.join('; '),
    });
  }
  return result.data;
}
