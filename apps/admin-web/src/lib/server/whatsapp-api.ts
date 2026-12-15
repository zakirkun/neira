import { env } from '$env/dynamic/private';
import type {
  ApiErrorResponse,
  ApiResponse,
  CreateWhatsAppSessionRequestDto,
  SendWhatsAppMessageRequestDto,
  WhatsAppMessageLogDto,
  WhatsAppSessionDto,
} from '@neira/contracts';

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

export class WhatsAppAdminApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 502, code = 'WHATSAPP_API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface WhatsAppRequestAuth {
  adminToken?: string | null;
  actorId?: string;
}

async function requestGateway<T>(
  path: string,
  init: {
    method?: 'GET' | 'POST' | 'DELETE';
    body?: unknown;
    adminToken?: string | null;
    actorId?: string;
  } = {},
): Promise<T> {
  const url = `${getGatewayBaseUrl()}/api/v1/admin/whatsapp${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'x-admin-internal-key': getAdminInternalKey(),
  };
  if (init.adminToken) {
    headers['x-admin-token'] = init.adminToken;
  }
  if (init.actorId) {
    headers['x-admin-actor-id'] = init.actorId;
  }
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(init.method === 'POST' ? 15000 : 6000),
    });
  } catch (err) {
    throw new WhatsAppAdminApiError(
      err instanceof Error ? err.message : 'Unable to reach Gateway / WhatsApp service',
      503,
      'WHATSAPP_UNREACHABLE',
    );
  }

  let parsed: ApiResponse<T> | ApiErrorResponse | null = null;
  try {
    parsed = (await res.json()) as ApiResponse<T> | ApiErrorResponse;
  } catch {
    throw new WhatsAppAdminApiError(
      `Invalid response from WhatsApp gateway (HTTP ${res.status})`,
      res.status,
      'WHATSAPP_INVALID_RESPONSE',
    );
  }

  if (!parsed?.success) {
    const errObj = (parsed as ApiErrorResponse | null)?.error;
    throw new WhatsAppAdminApiError(
      errObj?.message ?? `WhatsApp API failed (HTTP ${res.status})`,
      res.status,
      errObj?.code ?? 'WHATSAPP_API_ERROR',
    );
  }

  if (!res.ok || parsed.data === undefined) {
    throw new WhatsAppAdminApiError(
      `WhatsApp API failed (HTTP ${res.status})`,
      res.status,
      'WHATSAPP_API_ERROR',
    );
  }

  return parsed.data;
}

export const whatsappAdminApi = {
  listSessions(auth?: WhatsAppRequestAuth) {
    return requestGateway<WhatsAppSessionDto[]>('/sessions', { ...auth });
  },

  createSession(payload: CreateWhatsAppSessionRequestDto, auth?: WhatsAppRequestAuth) {
    return requestGateway<WhatsAppSessionDto>('/sessions', {
      method: 'POST',
      body: payload,
      ...auth,
    });
  },

  connectSession(sessionId: string, auth?: WhatsAppRequestAuth) {
    return requestGateway<WhatsAppSessionDto>(
      `/sessions/${encodeURIComponent(sessionId)}/connect`,
      { method: 'POST', ...auth },
    );
  },

  disconnectSession(sessionId: string, auth?: WhatsAppRequestAuth) {
    return requestGateway<WhatsAppSessionDto>(
      `/sessions/${encodeURIComponent(sessionId)}/disconnect`,
      { method: 'POST', ...auth },
    );
  },

  logoutSession(sessionId: string, auth?: WhatsAppRequestAuth) {
    return requestGateway<WhatsAppSessionDto>(
      `/sessions/${encodeURIComponent(sessionId)}/logout`,
      { method: 'POST', ...auth },
    );
  },

  deleteSession(sessionId: string, auth?: WhatsAppRequestAuth) {
    return requestGateway<{ deleted: true; id: string }>(
      `/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE', ...auth },
    );
  },

  sendMessage(payload: SendWhatsAppMessageRequestDto, auth?: WhatsAppRequestAuth) {
    return requestGateway<WhatsAppMessageLogDto>('/messages/send', {
      method: 'POST',
      body: payload,
      ...auth,
    });
  },

  listLogs(limit = 50, auth?: WhatsAppRequestAuth) {
    return requestGateway<WhatsAppMessageLogDto[]>(`/logs?limit=${limit}`, { ...auth });
  },
};
