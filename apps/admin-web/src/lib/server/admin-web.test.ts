import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '@neira/contracts';

const mockEnv = vi.hoisted<Record<string, string | undefined>>(() => ({}));

vi.mock('$env/dynamic/private', () => ({
  env: mockEnv,
}));

vi.mock('@sveltejs/kit', () => ({
  error: (status: number, message: string) => {
    const err = new Error(message) as Error & { status: number };
    err.status = status;
    throw err;
  },
  redirect: (status: number, location: string) => {
    const err = new Error(`REDIRECT:${location}`) as Error & { status: number; location: string };
    err.status = status;
    err.location = location;
    throw err;
  },
}));

import { requirePermission } from './rbac';
import { AdminGatewayError, adminGatewayRequest, fetchGatewayReadiness } from './admin-api';
import { WhatsAppAdminApiError, whatsappAdminApi } from './whatsapp-api';
import { GET as exportAuditLogsGet } from '../../routes/admin/audit-logs/export/+server';

describe('admin-web server logic', () => {
  const originalFetch = globalThis.fetch;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    for (const key of Object.keys(mockEnv)) {
      delete mockEnv[key];
    }
    mockEnv.INTERNAL_API_GATEWAY_URL = 'http://gateway.test:3000';
    mockEnv.ADMIN_INTERNAL_API_KEY = 'prod_valid_admin_internal_secret_at_least_32_chars';
    process.env.NODE_ENV = 'test';
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.NODE_ENV = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('requirePermission throws 401 when unauthenticated and 403 when missing permission', () => {
    expect(() =>
      requirePermission({ adminToken: null, access: null }, PERMISSIONS.DASHBOARD_OVERVIEW_READ),
    ).toThrow(/Admin authentication required/);

    const moderatorLocals: App.Locals = {
      adminToken: 'tok',
      access: {
        admin: {
          id: 'admin-1',
          email: 'mod@neira.app',
          fullName: 'Mod',
          avatarUrl: null,
          isSuperAdmin: false,
        },
        roles: ['moderator'],
        permissions: [PERMISSIONS.MODERATION_REPORT_READ],
        menuTree: [],
      },
    };

    expect(() =>
      requirePermission(moderatorLocals, PERMISSIONS.MODERATION_REPORT_READ),
    ).not.toThrow();

    expect(() => requirePermission(moderatorLocals, PERMISSIONS.RBAC_ROLE_WRITE)).toThrow(
      /Forbidden: missing permission/,
    );
  });

  it('requirePermission allows super admin regardless of explicit permission array', () => {
    const superLocals: App.Locals = {
      adminToken: 'tok',
      access: {
        admin: {
          id: 'super-1',
          email: 'ops@neira.app',
          fullName: 'Super',
          avatarUrl: null,
          isSuperAdmin: true,
        },
        roles: ['super_admin'],
        permissions: [],
        menuTree: [],
      },
    };

    expect(() => requirePermission(superLocals, PERMISSIONS.RBAC_ROLE_WRITE)).not.toThrow();
  });

  it('adminGatewayRequest fails fast in production when dev_neira_* secret is used', async () => {
    process.env.NODE_ENV = 'production';
    mockEnv.ADMIN_INTERNAL_API_KEY = 'dev_neira_admin_secret_replace_in_production_32chars';

    await expect(adminGatewayRequest('/overview')).rejects.toThrow(/FATAL_SECURITY_CONFIG/);
  });

  it('adminGatewayRequest parses envelope data and maps upstream errors to AdminGatewayError', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { ok: 1 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ) as typeof fetch;

    const okRes = await adminGatewayRequest<{ ok: number }>('/overview', {
      adminToken: 'jwt-1',
      actorId: 'actor-1',
    });
    expect(okRes).toEqual({ ok: 1 });

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'ROLE_IN_USE', message: 'Cannot delete system role' },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as typeof fetch;

    await expect(adminGatewayRequest('/rbac/roles/1', { method: 'DELETE' })).rejects.toMatchObject({
      name: 'Error',
      status: 403,
      code: 'ROLE_IN_USE',
      message: 'Cannot delete system role',
    } satisfies Partial<AdminGatewayError>);
  });

  it('fetchGatewayReadiness handles degraded and unreachable gateway states', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'degraded',
          checks: {
            redis: { status: 'up' },
            minio: { status: 'up' },
            coreSocial: { status: 'down' },
          },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as typeof fetch;

    const degraded = await fetchGatewayReadiness();
    expect(degraded.gatewayReachable).toBe(true);
    expect(degraded.overallStatus).toBe('degraded');
    expect(degraded.checks.coreSocial?.status).toBe('down');
    expect(degraded.checks.redis?.status).toBe('up');

    globalThis.fetch = vi.fn().mockRejectedValueOnce(new Error('ECONNREFUSED')) as typeof fetch;
    const down = await fetchGatewayReadiness();
    expect(down.gatewayReachable).toBe(false);
    expect(down.overallStatus).toBe('unreachable');
  });

  it('whatsappAdminApi surfaces upstream error code and status', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'WA_SESSION_NOT_FOUND', message: 'Session not found' },
        }),
        { status: 404, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as typeof fetch;

    await expect(whatsappAdminApi.listSessions({ adminToken: 'tok' })).rejects.toMatchObject({
      status: 404,
      code: 'WA_SESSION_NOT_FOUND',
    } satisfies Partial<WhatsAppAdminApiError>);
  });

  it('audit-logs CSV export returns JSON error (not text/csv) when upstream returns non-2xx', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired' } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    ) as typeof fetch;

    const locals: App.Locals = {
      adminToken: 'expired-tok',
      access: {
        admin: {
          id: 'super-1',
          email: 'ops@neira.app',
          fullName: 'Super',
          avatarUrl: null,
          isSuperAdmin: true,
        },
        roles: ['super_admin'],
        permissions: [PERMISSIONS.AUDIT_LOG_READ],
        menuTree: [],
      },
    };

    const res = await exportAuditLogsGet({
      locals,
      url: new URL('http://localhost:4000/admin/audit-logs/export?action=RBAC_'),
    } as Parameters<typeof exportAuditLogsGet>[0]);

    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('content-disposition')).toBeNull();
  });
});
