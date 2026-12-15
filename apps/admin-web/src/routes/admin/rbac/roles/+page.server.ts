import { fail } from '@sveltejs/kit';
import {
  PERMISSIONS,
  hasPermission,
  type AdminStaffSummaryDto,
  type PermissionDto,
  type RoleDetailDto,
} from '@neira/contracts';
import { requirePermission } from '$lib/server/rbac';
import { AdminGatewayError, adminGatewayRequest } from '$lib/server/admin-api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  requirePermission(locals, PERMISSIONS.RBAC_ROLE_READ);

  const granted = new Set<string>(locals.access?.permissions ?? []);
  const canWrite = hasPermission(
    granted,
    PERMISSIONS.RBAC_ROLE_WRITE,
    locals.access?.admin.isSuperAdmin ?? false,
  );

  let roles: RoleDetailDto[] = [];
  let permissions: PermissionDto[] = [];
  let staff: AdminStaffSummaryDto[] = [];
  let serviceError: string | null = null;

  try {
    [roles, permissions, staff] = await Promise.all([
      adminGatewayRequest<RoleDetailDto[]>('/rbac/roles', {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      }),
      adminGatewayRequest<PermissionDto[]>('/rbac/permissions', {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      }),
      adminGatewayRequest<AdminStaffSummaryDto[]>('/staff', {
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      }),
    ]);
  } catch (err) {
    serviceError = err instanceof AdminGatewayError ? err.message : 'Unable to reach RBAC API';
  }

  return { roles, permissions, staff, canWrite, serviceError };
};

function handleError(err: unknown, fallback: string) {
  if (err instanceof AdminGatewayError) {
    return fail(err.status >= 400 && err.status < 600 ? err.status : 502, { error: err.message });
  }
  return fail(500, { error: err instanceof Error ? err.message : fallback });
}

export const actions: Actions = {
  createRole: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_ROLE_WRITE);
    const fd = await request.formData();
    const code = String(fd.get('code') ?? '').trim();
    const name = String(fd.get('name') ?? '').trim();
    const description = String(fd.get('description') ?? '').trim();
    const permissionCodes = fd.getAll('permissionCodes').map(String);

    try {
      const created = await adminGatewayRequest<RoleDetailDto>('/rbac/roles', {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: { code, name, description: description || undefined, permissionCodes },
      });
      return { success: true, message: `Custom role "${created.name}" (${created.code}) created.` };
    } catch (err) {
      return handleError(err, 'Failed to create role');
    }
  },

  updatePermissions: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_ROLE_WRITE);
    const fd = await request.formData();
    const roleId = String(fd.get('roleId') ?? '').trim();
    const name = String(fd.get('name') ?? '').trim();
    const descriptionRaw = fd.has('description') ? String(fd.get('description') ?? '').trim() : undefined;
    const permissionCodes = fd.getAll('permissionCodes').map(String);

    try {
      const updated = await adminGatewayRequest<RoleDetailDto>(
        `/rbac/roles/${encodeURIComponent(roleId)}/permissions`,
        {
          method: 'PUT',
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
          body: {
            ...(name ? { name } : {}),
            ...(descriptionRaw !== undefined ? { description: descriptionRaw || null } : {}),
            permissionCodes,
          },
        },
      );
      return {
        success: true,
        message: `Updated ${updated.permissions.length} permissions on role "${updated.name}" (Redis cache invalidated).`,
      };
    } catch (err) {
      return handleError(err, 'Failed to update role permissions');
    }
  },

  deleteRole: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_ROLE_WRITE);
    const fd = await request.formData();
    const roleId = String(fd.get('roleId') ?? '').trim();

    try {
      await adminGatewayRequest(`/rbac/roles/${encodeURIComponent(roleId)}`, {
        method: 'DELETE',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
      });
      return { success: true, message: 'Role deleted and RBAC cache refreshed.' };
    } catch (err) {
      return handleError(err, 'Failed to delete role');
    }
  },

  createStaff: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_ROLE_WRITE);
    const fd = await request.formData();
    const email = String(fd.get('email') ?? '').trim();
    const fullName = String(fd.get('fullName') ?? '').trim();
    const password = String(fd.get('password') ?? '');
    const roleIds = fd.getAll('roleIds').map(String).filter(Boolean);

    try {
      const created = await adminGatewayRequest<AdminStaffSummaryDto>('/staff', {
        method: 'POST',
        adminToken: locals.adminToken,
        actorId: locals.access?.admin.id,
        body: { email, fullName, password, roleIds },
      });
      return { success: true, message: `Staff account "${created.email}" created.` };
    } catch (err) {
      return handleError(err, 'Failed to create staff account');
    }
  },

  assignStaffRoles: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_ROLE_WRITE);
    const fd = await request.formData();
    const staffId = String(fd.get('staffId') ?? '').trim();
    const roleIds = fd.getAll('roleIds').map(String).filter(Boolean);

    try {
      const updated = await adminGatewayRequest<AdminStaffSummaryDto>(
        `/staff/${encodeURIComponent(staffId)}/roles`,
        {
          method: 'PUT',
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
          body: { roleIds },
        },
      );
      return {
        success: true,
        message: `Assigned roles [${updated.roles.map((r) => r.code).join(', ')}] to ${updated.email}.`,
      };
    } catch (err) {
      return handleError(err, 'Failed to assign staff roles');
    }
  },

  updateStaff: async ({ request, locals }) => {
    requirePermission(locals, PERMISSIONS.RBAC_ROLE_WRITE);
    const fd = await request.formData();
    const staffId = String(fd.get('staffId') ?? '').trim();
    const isActiveRaw = fd.get('isActive');
    const newPassword = String(fd.get('newPassword') ?? '').trim();
    const fullName = String(fd.get('fullName') ?? '').trim();

    const body: Record<string, unknown> = {};
    if (isActiveRaw !== null) body.isActive = isActiveRaw === 'true';
    if (newPassword) body.newPassword = newPassword;
    if (fullName) body.fullName = fullName;

    if (Object.keys(body).length === 0) {
      return fail(400, { error: 'No staff update fields provided.' });
    }

    try {
      const updated = await adminGatewayRequest<AdminStaffSummaryDto>(
        `/staff/${encodeURIComponent(staffId)}`,
        {
          method: 'PATCH',
          adminToken: locals.adminToken,
          actorId: locals.access?.admin.id,
          body,
        },
      );
      return {
        success: true,
        message: newPassword
          ? `Password reset for staff account ${updated.email}.`
          : `Staff account ${updated.email} is now ${updated.isActive ? 'active' : 'deactivated'}.`,
      };
    } catch (err) {
      return handleError(err, 'Failed to update staff account');
    }
  },
};
