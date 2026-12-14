import { fail } from '@sveltejs/kit';
import {
  PERMISSIONS,
  hasPermission,
  type AdminSocialUserRowDto,
  type UserStrikeDto,
} from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  requirePermission(locals, PERMISSIONS.USERS_ACCOUNT_READ);

  const q = url.searchParams.get('q') ?? '';
  const granted = new Set<string>(locals.access?.permissions ?? []);
  const canBan = hasPermission(
    granted,
    PERMISSIONS.USERS_ACCOUNT_BAN,
    locals.access?.admin.isSuperAdmin ?? false,
  );

  let users: AdminSocialUserRowDto[] = [];
  let strikes: UserStrikeDto[] = [];
  let serviceError: string | null = null;

  try {
    [users, strikes] = await Promise.all([
      adminGatewayRequest<AdminSocialUserRowDto[]>(
        `/content/users${q ? `?q=${encodeURIComponent(q)}` : ''}`,
        { adminToken: locals.adminToken, actorId: locals.access?.admin.id },
      ),
      adminGatewayRequest<UserStrikeDto[]>('/moderation/strikes', {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      }),
    ]);
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Unable to fetch users/strikes';
  }

  return { users, strikes, q, canBan, serviceError };
};

export const actions: Actions = {
  setStatus: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.USERS_ACCOUNT_BAN);
    const fd = await request.formData();
    const userId = String(fd.get('userId') ?? '').trim();
    const status = String(fd.get('status') ?? 'ACTIVE').trim();

    try {
      await adminGatewayRequest(`/content/users/${encodeURIComponent(userId)}/status`, {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: { status },
      });
      return { success: true, message: `Updated user status to ${status}.` };
    } catch (err) {
      return fail(502, {
        error: err instanceof AdminGatewayError ? err.message : 'Failed updating user status',
      });
    }
  },
};
