import { Injectable, BadGatewayException } from '@nestjs/common';
import type { Response } from 'express';
import {
  CORRELATION_ID_HEADER,
  INTERNAL_SERVICE_KEY_HEADER,
  createServiceLogger,
  resolveInternalServiceKey,
} from '@neira/common';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';

export interface ForwardOptions {
  target: 'core-social' | 'admin-rbac' | 'whatsapp';
  path: string;
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | undefined>;
  timeoutMs?: number;
  /** Optional audit event recorded in `admin-rbac` upon successful 2xx response. */
  audit?: {
    action: string;
    targetType: string;
    targetId?: string;
  };
}

@Injectable()
export class DownstreamClientService {
  private readonly logger = createServiceLogger('gateway-service');
  private readonly baseUrls = {
    'core-social': (process.env.CORE_SOCIAL_URL ?? 'http://localhost:3001').replace(/\/$/, ''),
    'admin-rbac': (process.env.ADMIN_RBAC_URL ?? 'http://localhost:3002').replace(/\/$/, ''),
    whatsapp: (process.env.WHATSAPP_SERVICE_URL ?? 'http://localhost:3003').replace(/\/$/, ''),
  };

  async forward(
    req: AuthenticatedRequest,
    res: Response,
    options: ForwardOptions,
  ): Promise<void> {
    const url = new URL(`${this.baseUrls[options.target]}${options.path}`);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v !== undefined && v !== '') url.searchParams.set(k, v);
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      [CORRELATION_ID_HEADER]: req.correlationId ?? 'unknown',
      [INTERNAL_SERVICE_KEY_HEADER]: resolveInternalServiceKey(),
    };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (req.user?.sub) {
      headers['x-user-id'] = req.user.sub;
    }
    if (req.headers.authorization) {
      headers.authorization = req.headers.authorization;
    }
    if (typeof req.headers['x-admin-token'] === 'string') {
      headers['x-admin-token'] = req.headers['x-admin-token'];
    }
    // Only ever derive x-admin-actor-id from verified AdminGatewayRbacGuard context
    if (req.adminAccess?.admin.id) {
      headers['x-admin-actor-id'] = req.adminAccess.admin.id;
    }
    if (req.ip) {
      headers['x-forwarded-for'] = req.ip;
    }
    if (typeof req.headers['user-agent'] === 'string') {
      headers['user-agent'] = req.headers['user-agent'];
    }

    try {
      const upstream = await fetch(url, {
        method: options.method,
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(options.timeoutMs ?? (options.method === 'GET' ? 3000 : 5000)),
      });

      const text = await upstream.text();

      if (upstream.ok && options.audit && req.adminAccess?.admin.id) {
        void this.emitAdminAudit(req, options.audit, options.body);
      }

      res.status(upstream.status);
      const contentType = upstream.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      const contentDisposition = upstream.headers.get('content-disposition');
      if (contentDisposition) res.setHeader('Content-Disposition', contentDisposition);
      res.send(text);
    } catch (err) {
      this.logger.warn(
        { err, target: options.target, path: options.path, correlationId: req.correlationId },
        'Downstream upstream request failed',
      );
      throw new BadGatewayException({
        code: 'UPSTREAM_UNAVAILABLE',
        message: 'Upstream service temporarily unavailable',
      });
    }
  }

  private async emitAdminAudit(
    req: AuthenticatedRequest,
    audit: { action: string; targetType: string; targetId?: string },
    body?: unknown,
  ): Promise<void> {
    const token =
      typeof req.headers['x-admin-token'] === 'string' ? req.headers['x-admin-token'] : '';
    if (!token) return;
    try {
      await fetch(`${this.baseUrls['admin-rbac']}/internal/admin/audit-logs/record`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-token': token,
          [INTERNAL_SERVICE_KEY_HEADER]: resolveInternalServiceKey(),
          ...(req.ip ? { 'x-forwarded-for': req.ip } : {}),
          ...(typeof req.headers['user-agent'] === 'string'
            ? { 'user-agent': req.headers['user-agent'] }
            : {}),
        },
        body: JSON.stringify({
          action: audit.action,
          targetType: audit.targetType,
          targetId: audit.targetId,
          afterState:
            body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined,
        }),
        signal: AbortSignal.timeout(2000),
      });
    } catch {
      // Best-effort non-blocking audit relay
    }
  }
}
