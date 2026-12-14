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
  const upstream = await adminGatewayRaw(
    `/audit-logs/export.csv${suffix ? `?${suffix}` : ''}`,
    {
      adminToken: locals.adminToken,
      actorId: locals.access?.admin.id,
    },
  );

  const csvBody = await upstream.text();
  return new Response(csvBody, {
    status: upstream.status,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="neira-audit-logs.csv"',
    },
  });
};
