import { error } from '@sveltejs/kit';
import { hasPermission, type PermissionCode } from '@neira/contracts';

export function requirePermission(locals: App.Locals, permission: PermissionCode): void {
  if (!locals.access) {
    error(401, 'Admin authentication required');
  }
  const granted = new Set<string>(locals.access.permissions);
  if (!hasPermission(granted, permission, locals.access.admin.isSuperAdmin)) {
    error(403, `Forbidden: missing permission '${permission}'`);
  }
}
