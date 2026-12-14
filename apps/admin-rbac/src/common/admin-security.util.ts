import { BadRequestException } from '@nestjs/common';
import { hash, verify } from '@node-rs/argon2';
import jwt from 'jsonwebtoken';
import { type ZodType, type ZodTypeDef } from 'zod';

export interface AdminJwtPayload {
  sub: string;
  email: string;
  isSuperAdmin: boolean;
  iat?: number;
  exp?: number;
}

const ADMIN_JWT_TTL_SEC = 60 * 60 * 12; // 12 hours

function getAdminJwtSecret(): string {
  return (
    process.env.ADMIN_JWT_SECRET ??
    'dev_neira_admin_secret_replace_in_production_32chars'
  );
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
}): { token: string; expiresInSec: number } {
  const token = jwt.sign(
    {
      sub: payload.adminId,
      email: payload.email,
      isSuperAdmin: payload.isSuperAdmin,
    } satisfies AdminJwtPayload,
    getAdminJwtSecret(),
    { algorithm: 'HS256', expiresIn: ADMIN_JWT_TTL_SEC },
  );
  return { token, expiresInSec: ADMIN_JWT_TTL_SEC };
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
