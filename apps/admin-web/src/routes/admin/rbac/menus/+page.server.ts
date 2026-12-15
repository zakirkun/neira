import { fail } from '@sveltejs/kit';
import {
  PERMISSIONS,
  hasPermission,
  type FlatMenuItemDto,
  type PermissionDto,
} from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  requirePermission(locals, PERMISSIONS.RBAC_MENU_READ);

  const granted = new Set<string>(locals.access?.permissions ?? []);
  const canWrite = hasPermission(
    granted,
    PERMISSIONS.RBAC_MENU_WRITE,
    locals.access?.admin.isSuperAdmin ?? false,
  );

  let menus: FlatMenuItemDto[] = [];
  let permissions: PermissionDto[] = [];
  let serviceError: string | null = null;

  try {
    const [menusRes, permsRes] = await Promise.all([
      adminGatewayRequest<FlatMenuItemDto[]>('/rbac/menus', {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      }),
      canWrite
        ? adminGatewayRequest<PermissionDto[]>('/rbac/permissions', {
            adminToken: locals.adminToken,
            actorId: locals.access?.admin.id,
          }).catch(() => [] as PermissionDto[])
        : Promise.resolve([] as PermissionDto[]),
    ]);
    menus = menusRes;
    permissions = permsRes;
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Unable to reach RBAC Menu API';
  }

  return { menus, permissions, canWrite, serviceError };
};

function handleError(err: unknown, fallback: string) {
  if (err instanceof AdminGatewayError) {
    return fail(err.status >= 400 && err.status < 600 ? err.status : 502, { error: err.message });
  }
  return fail(500, { error: err instanceof Error ? err.message : fallback });
}

export const actions: Actions = {
  createMenu: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_MENU_WRITE);
    const fd = await request.formData();
    const code = String(fd.get('code') ?? '').trim();
    const label = String(fd.get('label') ?? '').trim();
    const routePath = String(fd.get('routePath') ?? '').trim();
    const iconKey = String(fd.get('iconKey') ?? 'layout-dashboard').trim();
    const sectionGroup = String(fd.get('sectionGroup') ?? 'SYSTEM').trim();
    const parentIdRaw = String(fd.get('parentId') ?? '').trim();
    const sortOrder = Number(fd.get('sortOrder') ?? 100);
    const isVisible = fd.get('isVisible') === 'on';
    const requiredPermissions = fd.getAll('requiredPermissions').map(String).filter(Boolean);

    try {
      const created = await adminGatewayRequest<FlatMenuItemDto>('/rbac/menus', {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: {
          parentId: parentIdRaw || null,
          code,
          label,
          routePath,
          iconKey,
          sectionGroup,
          sortOrder: Number.isFinite(sortOrder) ? sortOrder : 100,
          isVisible,
          requiredPermissions,
        },
      });
      return { success: true, message: `Dynamic menu "${created.label}" added to sidebar.` };
    } catch (err) {
      return handleError(err, 'Failed to create menu');
    }
  },

  updateMenu: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_MENU_WRITE);
    const fd = await request.formData();
    const menuId = String(fd.get('menuId') ?? '').trim();
    const label = String(fd.get('label') ?? '').trim();
    const routePath = String(fd.get('routePath') ?? '').trim();
    const iconKey = String(fd.get('iconKey') ?? '').trim();
    const sectionGroup = String(fd.get('sectionGroup') ?? '').trim();
    const parentIdRaw = fd.has('parentId') ? String(fd.get('parentId') ?? '').trim() : undefined;
    const sortOrderRaw = String(fd.get('sortOrder') ?? '').trim();
    const sortOrder = sortOrderRaw === '' ? NaN : Number(sortOrderRaw);
    const isVisible = fd.get('isVisible') === 'on';
    const hasPermissionsEdit = fd.get('editPermissions') === '1';
    const requiredPermissions = hasPermissionsEdit
      ? fd.getAll('requiredPermissions').map(String).filter(Boolean)
      : undefined;

    if (!Number.isFinite(sortOrder) || sortOrder < 0 || sortOrder > 9999) {
      return fail(400, { error: 'Sort order must be an integer between 0 and 9999.' });
    }

    try {
      const updated = await adminGatewayRequest<FlatMenuItemDto>(
        `/rbac/menus/${encodeURIComponent(menuId)}`,
        {
          method: 'PATCH',
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
          body: {
            ...(parentIdRaw !== undefined ? { parentId: parentIdRaw || null } : {}),
            label,
            routePath,
            iconKey,
            sectionGroup,
            sortOrder: Math.trunc(sortOrder),
            isVisible,
            ...(requiredPermissions !== undefined ? { requiredPermissions } : {}),
          },
        },
      );
      return { success: true, message: `Updated menu "${updated.label}" (sidebar refreshed).` };
    } catch (err) {
      return handleError(err, 'Failed to update menu');
    }
  },

  deleteMenu: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_MENU_WRITE);
    const fd = await request.formData();
    const menuId = String(fd.get('menuId') ?? '').trim();

    try {
      await adminGatewayRequest(`/rbac/menus/${encodeURIComponent(menuId)}`, {
        method: 'DELETE',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      });
      return { success: true, message: 'Menu item removed from navigation tree.' };
    } catch (err) {
      return handleError(err, 'Failed to delete menu');
    }
  },
};
