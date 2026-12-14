import { BadRequestException } from '@nestjs/common';
import { z, type ZodTypeDef, type ZodType } from 'zod';

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(30)
    .regex(/^[a-zA-Z0-9._]+$/, 'Username may only contain letters, numbers, dots, and underscores'),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  displayName: z.string().trim().min(1).max(100),
  deviceId: z.string().max(128).optional(),
  deviceName: z.string().max(128).optional(),
  platform: z.enum(['IOS', 'ANDROID', 'WEB']).optional(),
});

export const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(255),
  password: z.string().min(1).max(128),
  deviceId: z.string().max(128).optional(),
  deviceName: z.string().max(128).optional(),
  platform: z.enum(['IOS', 'ANDROID', 'WEB']).optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(16).max(512),
});

export const logoutSchema = z.object({
  refreshToken: z.string().min(16).max(512).optional(),
});

export const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  bio: z.string().max(300).nullable().optional(),
  isPrivate: z.boolean().optional(),
  dmPrivacy: z.enum(['EVERYONE', 'MUTUALS', 'NONE']).optional(),
});

export function parseWithSchema<TOutput>(
  schema: ZodType<TOutput, ZodTypeDef, unknown>,
  input: unknown,
): TOutput {
  const result = schema.safeParse(input);
  if (!result.success) {
    const messages = result.error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`);
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: messages.join('; '),
    });
  }
  return result.data;
}
