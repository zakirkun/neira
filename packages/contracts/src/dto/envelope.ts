export type ServiceName =
  | 'gateway-service'
  | 'core-social-service'
  | 'media-worker-service'
  | 'admin-rbac-service'
  | 'whatsapp-service'
  | 'admin-web';

export interface ResponseMeta {
  requestId: string;
  timestamp: string;
}

export interface ApiResponse<T> {
  success: true;
  data: T;
  meta: ResponseMeta;
}

export interface CursorPagination {
  nextCursor: string | null;
  hasMore: boolean;
  limit: number;
}

export interface PaginatedResponse<T> {
  success: true;
  data: T[];
  pagination: CursorPagination;
  meta: ResponseMeta;
}

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
  meta: ResponseMeta;
}

export interface HealthDependencyStatus {
  status: 'up' | 'down';
  latencyMs?: number;
  message?: string;
}

export interface HealthCheckPayload {
  service: ServiceName;
  status: 'ok' | 'degraded' | 'error';
  uptimeSec: number;
  timestamp: string;
  dependencies?: Record<string, HealthDependencyStatus>;
}
