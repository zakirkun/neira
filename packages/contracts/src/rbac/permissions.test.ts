import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PERMISSIONS,
  filterMenuTreeByPermissions,
  hasPermission,
  type MenuNode,
} from './permissions';

const sampleMenus: MenuNode[] = [
  {
    id: '1',
    parentId: null,
    code: 'nav_moderation',
    label: 'Moderation',
    routePath: '/admin/moderation',
    iconKey: 'shield-alert',
    sectionGroup: 'TRUST_SAFETY',
    sortOrder: 20,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.MODERATION_REPORT_READ],
    children: [],
  },
  {
    id: '2',
    parentId: null,
    code: 'nav_rbac',
    label: 'RBAC',
    routePath: '/admin/rbac/roles',
    iconKey: 'key-round',
    sectionGroup: 'SYSTEM',
    sortOrder: 10,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.RBAC_ROLE_READ],
    children: [],
  },
];

test('filterMenuTreeByPermissions restricts menus to granted permissions', () => {
  const perms = new Set<string>([PERMISSIONS.MODERATION_REPORT_READ]);
  const filtered = filterMenuTreeByPermissions(sampleMenus, perms, false);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0]?.code, 'nav_moderation');
});

test('filterMenuTreeByPermissions returns all sorted visible menus for super admin', () => {
  const filtered = filterMenuTreeByPermissions(sampleMenus, new Set(), true);
  assert.equal(filtered.length, 2);
  assert.equal(filtered[0]?.code, 'nav_rbac');
  assert.equal(filtered[1]?.code, 'nav_moderation');
  assert.equal(hasPermission(new Set(), PERMISSIONS.RBAC_MENU_WRITE, true), true);
});
