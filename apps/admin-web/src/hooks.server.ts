import { redirect, type Handle, type HandleServerError } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import {
  DEFAULT_SEED_MENUS,
  PERMISSIONS,
  filterMenuTreeByPermissions,
  type AdminAccessContext,
  type MenuNode,
} from '@neira/contracts';
import { ADMIN_SESSION_COOKIE, AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import { adminLogger } from '$lib/server/logger';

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
    } catch (err) {
      // Only destroy session cookie on explicit auth rejection (401/403), not transient 503 blips
      if (err instanceof AdminGatewayError && (err.status === 401 || err.status === 403)) {
        event.cookies.delete(ADMIN_SESSION_COOKIE, { path: '/' });
        event.locals.adminToken = null;
      }
      event.locals.access = null;
    }
  }

  // Optional local preview fallback strictly blocked in production
  if (
    !event.locals.access &&
    process.env.NODE_ENV !== 'production' &&
    env.ADMIN_DEV_PREVIEW === 'true'
  ) {
    event.locals.access = buildDevPreviewAccess();
  }

  const pathname = event.url.pathname;
  if (pathname.startsWith('/admin') && !event.locals.access) {
    const next = encodeURIComponent(`${pathname}${event.url.search}`);
    redirect(303, `/login?next=${next}`);
  }

  const startMs = Date.now();
  const response = await resolve(event);
  const durationMs = Date.now() - startMs;

  if (!pathname.startsWith('/_app/') && !pathname.startsWith('/favicon')) {
    const meta = {
      method: event.request.method,
      path: pathname,
      statusCode: response.status,
      durationMs,
      adminId: event.locals.access?.admin.id,
    };
    if (response.status >= 500) {
      adminLogger.error('Admin web request failed', meta);
    } else if (response.status >= 400) {
      adminLogger.warn('Admin web request rejected', meta);
    } else {
      adminLogger.info('Admin web request completed', meta);
    }
  }

  return response;
};

export const handleError: HandleServerError = ({ error, event, status, message }) => {
  adminLogger.error('Unhandled admin-web server error', {
    method: event.request.method,
    path: event.url.pathname,
    statusCode: status,
    err: error,
  });
  return { message };
};
