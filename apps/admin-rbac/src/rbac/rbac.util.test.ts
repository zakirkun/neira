import test from 'node:test';
import assert from 'node:assert/strict';
import { filterMenuTreeByPermissions, PERMISSIONS, type PermissionCode } from '@neira/contracts';
import {
  buildHierarchicalMenuTree,
  escapeCsvCell,
  formatAuditLogsCsv,
} from './rbac.util';

test('buildHierarchicalMenuTree constructs sorted nested trees and filters by RBAC permissions', () => {
  const rows = [
    {
      id: 'm-root-2',
      parentId: null,
      code: 'nav_rbac',
      label: 'RBAC',
      routePath: '/admin/rbac/roles',
      iconKey: 'key-round',
      sectionGroup: 'SYSTEM',
      sortOrder: 80,
      isVisible: true,
      isActive: true,
    },
    {
      id: 'm-root-1',
      parentId: null,
      code: 'nav_dashboard',
      label: 'Dashboard',
      routePath: '/admin',
      iconKey: 'layout-dashboard',
      sectionGroup: 'OVERVIEW',
      sortOrder: 10,
      isVisible: true,
      isActive: true,
    },
    {
      id: 'm-child-1',
      parentId: 'm-root-2',
      code: 'nav_menus',
      label: 'Dynamic Menus',
      routePath: '/admin/rbac/menus',
      iconKey: 'panel-left',
      sectionGroup: 'SYSTEM',
      sortOrder: 15,
      isVisible: true,
      isActive: true,
    },
    {
      id: 'm-inactive',
      parentId: null,
      code: 'nav_disabled',
      label: 'Disabled',
      routePath: '/admin/disabled',
      iconKey: 'cpu',
      sectionGroup: 'SYSTEM',
      sortOrder: 99,
      isVisible: true,
      isActive: false,
    },
  ];

  const permMap = new Map<string, PermissionCode[]>([
    ['m-root-1', [PERMISSIONS.DASHBOARD_OVERVIEW_READ]],
    ['m-root-2', [PERMISSIONS.RBAC_ROLE_READ]],
    ['m-child-1', [PERMISSIONS.RBAC_MENU_READ]],
  ]);

  const tree = buildHierarchicalMenuTree(rows, permMap);
  assert.equal(tree.length, 2);
  assert.equal(tree[0].code, 'nav_dashboard');
  assert.equal(tree[1].code, 'nav_rbac');
  assert.equal(tree[1].children.length, 1);
  assert.equal(tree[1].children[0].code, 'nav_menus');

  // Role with only DASHBOARD_OVERVIEW_READ sees strictly Dashboard
  const modFiltered = filterMenuTreeByPermissions(
    tree,
    new Set([PERMISSIONS.DASHBOARD_OVERVIEW_READ]),
    false,
  );
  assert.deepEqual(
    modFiltered.map((n) => n.code),
    ['nav_dashboard'],
  );

  // Role with RBAC_ROLE_READ (without RBAC_MENU_READ) sees parent RBAC but not child Dynamic Menus
  const partialRbac = filterMenuTreeByPermissions(
    tree,
    new Set([PERMISSIONS.RBAC_ROLE_READ]),
    false,
  );
  assert.equal(partialRbac.length, 1);
  assert.equal(partialRbac[0].children.length, 0);
});

test('formatAuditLogsCsv escapes quotes, commas, and spreadsheet formulas safely', () => {
  assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
  assert.equal(escapeCsvCell('hello, "world"'), '"hello, ""world"""');

  const csv = formatAuditLogsCsv([
    {
      id: 42,
      createdAt: '2026-12-14T16:00:00.000Z',
      adminEmail: 'ops@neira.app',
      adminName: 'Super Admin',
      action: 'RBAC_ROLE_UPDATED',
      targetType: 'ROLE',
      targetId: 'role-1',
      ipAddress: '127.0.0.1',
      beforeState: { name: 'Old' },
      afterState: { name: 'New, Role' },
      adminUserId: 'adm-1',
      userAgent: null,
    },
  ]);

  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('id,createdAt,adminEmail'));
  assert.ok(lines[1].includes('RBAC_ROLE_UPDATED'));
  assert.ok(lines[1].includes('""New, Role""'));
});

test('buildHierarchicalMenuTree breaks multi-hop parent cycles safely without stack overflow', () => {
  const cyclicRows = [
    {
      id: 'm-a',
      parentId: 'm-b',
      code: 'a',
      label: 'Menu A',
      routePath: '/admin/a',
      iconKey: 'cpu',
      sectionGroup: 'SYSTEM',
      sortOrder: 1,
      isVisible: true,
      isActive: true,
    },
    {
      id: 'm-b',
      parentId: 'm-a',
      code: 'b',
      label: 'Menu B',
      routePath: '/admin/b',
      iconKey: 'cpu',
      sectionGroup: 'SYSTEM',
      sortOrder: 2,
      isVisible: true,
      isActive: true,
    },
  ];

  const tree = buildHierarchicalMenuTree(cyclicRows, new Map());
  assert.equal(tree.length, 2);
  assert.deepEqual(
    tree.map((n) => n.code),
    ['a', 'b'],
  );
});
