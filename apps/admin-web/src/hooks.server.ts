import type { Handle } from '@sveltejs/kit';
import {
  DEFAULT_SEED_MENUS,
  PERMISSIONS,
  filterMenuTreeByPermissions,
  type MenuNode,
} from '@neira/contracts';

/**
 * Phase 0 Hook:
 * Populates event.locals.access using the canonical seed menu & permissions in dev mode.
 * In Phase 4, this resolves the httpOnly admin session cookie against admin-rbac-service (Redis cached).
 */
export const handle: Handle = async ({ event, resolve }) => {
  const seedNodes: MenuNode[] = DEFAULT_SEED_MENUS.map((item, idx) => ({
    ...item,
    id: `seed-${idx + 1}`,
    parentId: null,
    children: [],
  }));

  const granted = Object.values(PERMISSIONS);
  const menuTree = filterMenuTreeByPermissions(seedNodes, new Set(granted), true);

  event.locals.access = {
    admin: {
      id: '00000000-0000-0000-0000-000000000001',
      email: 'ops@neira.app',
      fullName: 'Neira Super Admin (Dev Preview)',
      avatarUrl: null,
      isSuperAdmin: true,
    },
    roles: ['super_admin'],
    permissions: granted,
    menuTree,
  };

  return resolve(event);
};
