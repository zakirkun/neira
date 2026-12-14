import { PERMISSIONS, type AuditLogDto } from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  requirePermission(locals, PERMISSIONS.AUDIT_LOG_READ);

  const action = url.searchParams.get('action') ?? '';
  const targetType = url.searchParams.get('targetType') ?? '';

  const qs = new URLSearchParams();
  if (action) qs.set('action', action);
  if (targetType) qs.set('targetType', targetType);
  qs.set('limit', '150');

  let logs: AuditLogDto[] = [];
  let serviceError: string | null = null;

  try {
    logs = await adminGatewayRequest<AuditLogDto[]>(`/audit-logs?${qs.toString()}`, {
      adminToken: locals.adminToken,
      actorId: locals.access?.admin.id,
    });
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Audit Log API unreachable';
  }

  return { logs, action, targetType, serviceError };
};
