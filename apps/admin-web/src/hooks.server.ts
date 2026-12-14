import { redirect, type Handle } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import {
  DEFAULT_SEED_MENUS,
  PERMISSIONS,
  filterMenuTreeByPermissions,
  type AdminAccessContext,
  type MenuNode,
} from '@neira/contracts';
import { ADMIN_SESSION_COOKIE, adminGatewayRequest } from '$lib/server/admin-api';

function buildDevPreviewAccess(): AdminAccessContext {
  const seedNodes: MenuNode[] = DEFAULT_SEED_MENUS.map((item, idx) => ({
    ...item,
    id: `seed-${idx + 1}`,
    parentId: null,
    children: [],
  }));
  const granted = Object.values(PERMISSIONS);
  return {
    admin: {
      id: '00000000-0000-0000-0000-000000000001',
      email: 'ops@neira.app',
      fullName: 'Neira Super Admin (Dev Preview)',
      avatarUrl: null,
      isSuperAdmin: true,
    },
    roles: ['super_admin'],
    permissions: granted,
    menuTree: filterMenuTreeByPermissions(seedNodes, new Set(granted), true),
  };
}

export const handle: Handle = async ({ event, resolve }) => {
  const token = event.cookies.get(ADMIN_SESSION_COOKIE) ?? null;
  event.locals.adminToken = token;
  event.locals.access = null;

  if (token) {
    try {
      event.locals.access = await adminGatewayRequest<AdminAccessContext>('/auth/me', {
        adminToken: token,
        timeoutMs: 4000,
      });
    } catch {
      event.cookies.delete(ADMIN_SESSION_COOKIE, { path: '/' });
      event.locals.adminToken = null;
      event.locals.access = null;
    }
  }

  // Optional local preview fallback when backend services are not started
  if (!event.locals.access && env.ADMIN_DEV_PREVIEW === 'true') {
    event.locals.access = buildDevPreviewAccess();
  }

  const pathname = event.url.pathname;
  if (pathname.startsWith('/admin') && !event.locals.access) {
    const next = encodeURIComponent(`${pathname}${event.url.search}`);
    redirect(303, `/login?next=${next}`);
  }

  return resolve(event);
};
