import { fail } from '@sveltejs/kit';
import { PERMISSIONS, hasPermission, type TranscodeJobDto } from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  requirePermission(locals, PERMISSIONS.OPS_TRANSCODE_READ);

  const status = url.searchParams.get('status') ?? 'ALL';
  const granted = new Set<string>(locals.access?.permissions ?? []);
  const canRetry = hasPermission(
    granted,
    PERMISSIONS.OPS_TRANSCODE_RETRY,
    locals.access?.admin.isSuperAdmin ?? false,
  );

  let jobs: TranscodeJobDto[] = [];
  let serviceError: string | null = null;

  try {
    jobs = await adminGatewayRequest<TranscodeJobDto[]>(
      `/ops/transcoding?status=${encodeURIComponent(status)}`,
      { adminToken: locals.adminToken, actorId: locals.access?.admin.id },
    );
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Transcode Ops API unreachable';
  }

  return { jobs, status, canRetry, serviceError };
};

export const actions: Actions = {
  retry: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.OPS_TRANSCODE_RETRY);
    const fd = await request.formData();
    const videoId = String(fd.get('videoId') ?? '').trim();

    try {
      const updated = await adminGatewayRequest<TranscodeJobDto>(
        `/ops/transcoding/${encodeURIComponent(videoId)}/retry`,
        {
          method: 'POST',
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
        },
      );
      return {
        success: true,
        message: `Dispatched RabbitMQ retry #${updated.attemptCount} for video ${videoId.slice(0, 8)}.`,
      };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed retrying transcode job',
      });
    }
  },
};
