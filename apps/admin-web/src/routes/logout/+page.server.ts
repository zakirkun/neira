import { redirect } from '@sveltejs/kit';
import { ADMIN_SESSION_COOKIE } from '$lib/server/admin-api';
import type { Actions } from './$types';

export const actions: Actions = {
  default: async ({ cookies }) => {
    cookies.delete(ADMIN_SESSION_COOKIE, { path: '/' });
    redirect(303, '/login');
  },
};
