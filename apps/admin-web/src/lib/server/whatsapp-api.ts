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
  return (
    env.ADMIN_INTERNAL_API_KEY ??
    env.ADMIN_JWT_SECRET ??
    'dev_neira_admin_secret_replace_in_production_32chars'
  );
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

async function requestGateway<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; actorId?: string } = {},
): Promise<T> {
  const url = `${getGatewayBaseUrl()}/api/v1/admin/whatsapp${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'x-admin-internal-key': getAdminInternalKey(),
  };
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

  if (!parsed.success) {
    throw new WhatsAppAdminApiError(
      parsed.error.message ?? `WhatsApp API failed (HTTP ${res.status})`,
      res.status,
      parsed.error.code ?? 'WHATSAPP_API_ERROR',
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
  listSessions(actorId?: string) {
    return requestGateway<WhatsAppSessionDto[]>('/sessions', { actorId });
  },

  createSession(payload: CreateWhatsAppSessionRequestDto, actorId?: string) {
    return requestGateway<WhatsAppSessionDto>('/sessions', {
      method: 'POST',
      body: payload,
      actorId,
    });
  },

  connectSession(sessionId: string, actorId?: string) {
    return requestGateway<WhatsAppSessionDto>(
      `/sessions/${encodeURIComponent(sessionId)}/connect`,
      { method: 'POST', actorId },
    );
  },

  disconnectSession(sessionId: string, actorId?: string) {
    return requestGateway<WhatsAppSessionDto>(
      `/sessions/${encodeURIComponent(sessionId)}/disconnect`,
      { method: 'POST', actorId },
    );
  },

  logoutSession(sessionId: string, actorId?: string) {
    return requestGateway<WhatsAppSessionDto>(
      `/sessions/${encodeURIComponent(sessionId)}/logout`,
      { method: 'POST', actorId },
    );
  },

  deleteSession(sessionId: string, actorId?: string) {
    return requestGateway<{ deleted: true; id: string }>(
      `/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'DELETE', actorId },
    );
  },

  sendMessage(payload: SendWhatsAppMessageRequestDto, actorId?: string) {
    return requestGateway<WhatsAppMessageLogDto>('/messages/send', {
      method: 'POST',
      body: payload,
      actorId,
    });
  },

  listLogs(limit = 50, actorId?: string) {
    return requestGateway<WhatsAppMessageLogDto[]>(`/logs?limit=${limit}`, { actorId });
  },
};
