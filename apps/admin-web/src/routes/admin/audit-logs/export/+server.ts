import { PERMISSIONS } from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { adminGatewayRaw } from '$lib/server/admin-api';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url }) => {
  requirePermission(locals, PERMISSIONS.AUDIT_LOG_READ);

  const qs = new URLSearchParams();
  const action = url.searchParams.get('action');
  const targetType = url.searchParams.get('targetType');
  if (action) qs.set('action', action);
  if (targetType) qs.set('targetType', targetType);

  const suffix = qs.toString();
  let upstream: Response;
  try {
    upstream = await adminGatewayRaw(
      `/audit-logs/export.csv${suffix ? `?${suffix}` : ''}`,
      {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'AUDIT_EXPORT_UNAVAILABLE',
          message: err instanceof Error ? err.message : 'Unable to reach Admin API Gateway',
        },
      }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }

  const body = await upstream.text();
  if (!upstream.ok) {
    return new Response(body || `Audit log export failed (HTTP ${upstream.status})`, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('content-type') ?? 'application/json; charset=utf-8',
      },
    });
  }

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="neira-audit-logs.csv"',
      'Cache-Control': 'no-store',
    },
  });
};
