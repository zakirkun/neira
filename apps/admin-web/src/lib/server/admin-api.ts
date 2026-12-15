import { env } from '$env/dynamic/private';
import type { ApiErrorResponse, ApiResponse } from '@neira/contracts';

export const ADMIN_SESSION_COOKIE = 'neira_admin_session';

function getGatewayBaseUrl(): string {
  return (env.INTERNAL_API_GATEWAY_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

function getAdminInternalKey(): string {
  const configured =
    env.ADMIN_INTERNAL_API_KEY?.trim() || env.ADMIN_JWT_SECRET?.trim() || '';

  if (configured.length >= 32) {
    if (
      process.env.NODE_ENV === 'production' &&
      configured.toLowerCase().startsWith('dev_neira_')
    ) {
      throw new Error(
        'FATAL_SECURITY_CONFIG: Replace dev_neira_* ADMIN_INTERNAL_API_KEY/ADMIN_JWT_SECRET in production',
      );
    }
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL_SECURITY_CONFIG: ADMIN_INTERNAL_API_KEY or ADMIN_JWT_SECRET (min 32 chars) must be configured in production',
    );
  }

  return 'dev_neira_admin_secret_replace_in_production_32chars';
}

export class AdminGatewayError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 502, code = 'ADMIN_API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface AdminRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  adminToken?: string | null;
  actorId?: string;
  timeoutMs?: number;
}

export async function adminGatewayRequest<T>(
  path: string,
  options: AdminRequestOptions = {},
): Promise<T> {
  const url = `${getGatewayBaseUrl()}/api/v1/admin${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'x-admin-internal-key': getAdminInternalKey(),
  };
  if (options.adminToken) {
    headers['x-admin-token'] = options.adminToken;
  }
  if (options.actorId) {
    headers['x-admin-actor-id'] = options.actorId;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(options.timeoutMs ?? (options.method === 'POST' ? 12000 : 7000)),
    });
  } catch (err) {
    throw new AdminGatewayError(
      err instanceof Error ? err.message : 'Unable to reach Neira API Gateway',
      503,
      'ADMIN_GATEWAY_UNREACHABLE',
    );
  }

  let parsed: ApiResponse<T> | ApiErrorResponse | null = null;
  try {
    parsed = (await res.json()) as ApiResponse<T> | ApiErrorResponse;
  } catch {
    throw new AdminGatewayError(
      `Invalid response from Admin API (HTTP ${res.status})`,
      res.status,
      'ADMIN_API_INVALID_RESPONSE',
    );
  }

  if (!parsed?.success) {
    const errObj = (parsed as ApiErrorResponse | null)?.error;
    throw new AdminGatewayError(
      errObj?.message ?? `Admin API error (HTTP ${res.status})`,
      res.status,
      errObj?.code ?? 'ADMIN_API_ERROR',
    );
  }

  if (!res.ok || parsed.data === undefined) {
    throw new AdminGatewayError(
      `Admin API failed (HTTP ${res.status})`,
      res.status,
      'ADMIN_API_ERROR',
    );
  }

  return parsed.data;
}

export async function adminGatewayRaw(
  path: string,
  options: { adminToken?: string | null; actorId?: string } = {},
): Promise<Response> {
  const url = `${getGatewayBaseUrl()}/api/v1/admin${path}`;
  const headers: Record<string, string> = {
    'x-admin-internal-key': getAdminInternalKey(),
  };
  if (options.adminToken) headers['x-admin-token'] = options.adminToken;
  if (options.actorId) headers['x-admin-actor-id'] = options.actorId;

  return fetch(url, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(12000),
  });
}

export interface GatewayReadinessSnapshot {
  gatewayReachable: boolean;
  overallStatus: 'ok' | 'degraded' | 'unreachable';
  checks: Record<string, { status: 'up' | 'down' }>;
}

export async function fetchGatewayReadiness(): Promise<GatewayReadinessSnapshot> {
  try {
    const res = await fetch(`${getGatewayBaseUrl()}/health/ready`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3500),
    });
    const payload = (await res.json().catch(() => null)) as {
      status?: string;
      checks?: Record<string, { status?: string }>;
    } | null;

    const checks: Record<string, { status: 'up' | 'down' }> = {};
    if (payload?.checks && typeof payload.checks === 'object') {
      for (const [key, val] of Object.entries(payload.checks)) {
        checks[key] = { status: val?.status === 'up' ? 'up' : 'down' };
      }
    }

    return {
      gatewayReachable: true,
      overallStatus: res.ok && payload?.status === 'ok' ? 'ok' : 'degraded',
      checks,
    };
  } catch {
    return {
      gatewayReachable: false,
      overallStatus: 'unreachable',
      checks: {},
    };
  }
}
