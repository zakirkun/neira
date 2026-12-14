import { Injectable, BadGatewayException } from '@nestjs/common';
import type { Response } from 'express';
import { CORRELATION_ID_HEADER } from '@neira/common';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';

export interface ForwardOptions {
  target: 'core-social' | 'admin-rbac' | 'whatsapp';
  path: string;
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | undefined>;
  timeoutMs?: number;
}

@Injectable()
export class DownstreamClientService {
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
    if (typeof req.headers['x-admin-actor-id'] === 'string') {
      headers['x-admin-actor-id'] = req.headers['x-admin-actor-id'];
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
      res.status(upstream.status);
      const contentType = upstream.headers.get('content-type');
      if (contentType) res.setHeader('Content-Type', contentType);
      res.send(text);
    } catch (err) {
      throw new BadGatewayException({
        code: 'UPSTREAM_UNAVAILABLE',
        message: `Failed communicating with ${options.target}: ${err instanceof Error ? err.message : 'timeout'}`,
      });
    }
  }
}
