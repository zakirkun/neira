import { randomBytes, timingSafeEqual } from 'node:crypto';

export const INTERNAL_SERVICE_KEY_HEADER = 'x-internal-service-key';

const FORBIDDEN_PROD_PREFIXES = ['dev_neira_', 'neira_dev_', 'neira_minio_'];
const ephemeralCache = new Map<string, string>();

export interface SecretConfigOptions {
  /** Non-production fallback used ONLY when NODE_ENV !== 'production'. Never active in production. */
  devFallback?: string;
  /** Minimum character length enforced in production (default: 32). */
  minLength?: number;
  /** Human-readable env var label for startup error messages. */
  label?: string;
}

/**
 * Resolves a required cryptographic secret or credential from environment variables.
 * - In `NODE_ENV === 'production'`: FAILS FAST if unset, shorter than `minLength`, or still using a dev placeholder.
 * - In non-production (`development`/`test`): returns configured env var, `devFallback`, or an ephemeral 256-bit runtime key.
 */
export function resolveRequiredSecret(
  envNames: string[],
  options: SecretConfigOptions = {},
): string {
  const minLength = options.minLength ?? 32;
  const label = options.label ?? envNames.join(' / ');

  for (const name of envNames) {
    const raw = process.env[name]?.trim();
    if (raw && raw.length > 0) {
      if (process.env.NODE_ENV === 'production') {
        const isDevPlaceholder = FORBIDDEN_PROD_PREFIXES.some((p) =>
          raw.toLowerCase().startsWith(p),
        );
        if (raw.length < minLength || isDevPlaceholder) {
          throw new Error(
            `FATAL_SECURITY_CONFIG: ${label} must be a non-default secret of at least ${minLength} chars in production`,
          );
        }
      }
      return raw;
    }
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      `FATAL_SECURITY_CONFIG: ${label} (min ${minLength} chars) must be configured in production`,
    );
  }

  if (options.devFallback) {
    return options.devFallback;
  }

  const cacheKey = envNames.join('|');
  let ephemeral = ephemeralCache.get(cacheKey);
  if (!ephemeral) {
    ephemeral = randomBytes(32).toString('hex');
    ephemeralCache.set(cacheKey, ephemeral);
  }
  return ephemeral;
}

export function resolveInternalServiceKey(): string {
  return resolveRequiredSecret(['INTERNAL_SERVICE_SECRET', 'ADMIN_INTERNAL_API_KEY'], {
    devFallback: 'dev_neira_internal_service_key_local_32chars_only',
    minLength: 32,
    label: 'INTERNAL_SERVICE_SECRET',
  });
}

export function isValidInternalServiceKey(
  provided: string | string[] | undefined,
  expected = resolveInternalServiceKey(),
): boolean {
  const raw = Array.isArray(provided) ? provided[0] : provided;
  if (!raw || !expected) return false;
  const a = Buffer.from(raw.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
