import { redirect } from '@sveltejs/kit';
import { ADMIN_SESSION_COOKIE, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions } from './$types';

export const actions: Actions = {
  default: async ({ cookies, locals }) => {
    if (locals.adminToken) {
      try {
        await adminGatewayRequest('/auth/logout', {
          method: 'POST',
          adminToken: locals.adminToken,
        });
      } catch {
        // Always clear local cookie even if gateway/admin-rbac is unreachable
      }
    }
    cookies.delete(ADMIN_SESSION_COOKIE, { path: '/' });
    redirect(303, '/login');
  },
};
