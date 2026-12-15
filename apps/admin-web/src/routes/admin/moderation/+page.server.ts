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
    const severityRaw = String(fd.get('severityPoints') ?? '1').trim();
    const severityPoints = Number(severityRaw);
    const suspendHoursRaw = String(fd.get('suspendDurationHours') ?? '').trim();
    const suspendDurationHours = suspendHoursRaw ? Number(suspendHoursRaw) : undefined;

    if (!Number.isFinite(severityPoints) || severityPoints < 1 || severityPoints > 5) {
      return fail(400, { error: 'Severity points must be between 1 and 5.' });
    }
    if (
      suspendDurationHours !== undefined &&
      (!Number.isFinite(suspendDurationHours) || suspendDurationHours < 1 || suspendDurationHours > 8760)
    ) {
      return fail(400, { error: 'Suspend duration must be between 1 and 8760 hours.' });
    }

    try {
      await adminGatewayRequest(`/moderation/reports/${encodeURIComponent(reportId)}/resolve`, {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: {
          actionType,
          reason,
          severityPoints: Math.trunc(severityPoints),
          ...(suspendDurationHours !== undefined
            ? { suspendDurationHours: Math.trunc(suspendDurationHours) }
            : {}),
        },
      });
      return { success: true, message: `Report resolved with action ${actionType}.` };
    } catch (err) {
      return fail(err instanceof AdminGatewayError ? err.status : 502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed resolving moderation report',
      });
    }
  },

  directAction: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.MODERATION_REPORT_RESOLVE);
    const fd = await request.formData();
    const targetType = String(fd.get('targetType') ?? 'VIDEO').trim();
    const targetId = String(fd.get('targetId') ?? '').trim();
    const targetOwnerId = String(fd.get('targetOwnerId') ?? '').trim();
    const actionType = String(fd.get('actionType') ?? 'SHADOW_RESTRICT').trim();
    const reason = String(fd.get('reason') ?? '').trim();
    const severityPoints = Number(fd.get('severityPoints') ?? 1);
    const suspendHoursRaw = String(fd.get('suspendDurationHours') ?? '').trim();
    const suspendDurationHours = suspendHoursRaw ? Number(suspendHoursRaw) : undefined;

    if (!targetId || !reason) {
      return fail(400, { error: 'Target UUID and moderation rationale are required.' });
    }

    try {
      await adminGatewayRequest('/moderation/actions', {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: {
          targetType,
          targetId,
          ...(targetOwnerId ? { targetOwnerId } : {}),
          actionType,
          reason,
          severityPoints: Number.isFinite(severityPoints) ? Math.min(Math.max(Math.trunc(severityPoints), 1), 5) : 1,
          ...(suspendDurationHours !== undefined && Number.isFinite(suspendDurationHours)
            ? { suspendDurationHours: Math.trunc(suspendDurationHours) }
            : {}),
        },
      });
      return { success: true, message: `Direct moderation action ${actionType} applied.` };
    } catch (err) {
      return fail(err instanceof AdminGatewayError ? err.status : 502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed applying direct action',
      });
    }
  },
};
