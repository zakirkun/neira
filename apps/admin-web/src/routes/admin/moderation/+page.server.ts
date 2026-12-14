import { fail } from '@sveltejs/kit';
import {
  PERMISSIONS,
  hasPermission,
  type ModerationReportDto,
} from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  requirePermission(locals, PERMISSIONS.MODERATION_REPORT_READ);

  const status = url.searchParams.get('status') ?? 'OPEN';
  const priority = url.searchParams.get('priority') ?? 'ALL';
  const granted = new Set<string>(locals.access?.permissions ?? []);
  const canResolve = hasPermission(
    granted,
    PERMISSIONS.MODERATION_REPORT_RESOLVE,
    locals.access?.admin.isSuperAdmin ?? false,
  );

  let reports: ModerationReportDto[] = [];
  let serviceError: string | null = null;

  try {
    reports = await adminGatewayRequest<ModerationReportDto[]>(
      `/moderation/reports?status=${encodeURIComponent(status)}&priority=${encodeURIComponent(priority)}`,
      {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      },
    );
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Moderation API unreachable';
  }

  return { reports, status, priority, canResolve, serviceError };
};

export const actions: Actions = {
  resolve: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.MODERATION_REPORT_RESOLVE);
    const fd = await request.formData();
    const reportId = String(fd.get('reportId') ?? '').trim();
    const actionType = String(fd.get('actionType') ?? 'DISMISS').trim();
    const reason = String(fd.get('reason') ?? 'Reviewed by Neira Trust & Safety').trim();
    const severityPoints = Number(fd.get('severityPoints') ?? 1);

    try {
      await adminGatewayRequest(`/moderation/reports/${encodeURIComponent(reportId)}/resolve`, {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: {
          actionType,
          reason,
          severityPoints: Number.isFinite(severityPoints) ? severityPoints : 1,
        },
      });
      return { success: true, message: `Report resolved with action ${actionType}.` };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed resolving moderation report',
      });
    }
  },
};
