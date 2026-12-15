import type {
  AuditLogDto,
  MenuNode,
  MenuSectionGroup,
  PermissionCode,
} from '@neira/contracts';

export interface FlatMenuRowInput {
  id: string;
  parentId: string | null;
  code: string;
  label: string;
  routePath: string;
  iconKey: string;
  sectionGroup: string;
  sortOrder: number;
  isVisible: boolean;
  isActive: boolean;
}

/**
 * Converts flat database menu rows + menuId->permissionCodes map into a sorted hierarchical MenuNode tree.
 * Inactive menus are excluded from navigation trees; orphaned children promote safely to roots.
 */
export function buildHierarchicalMenuTree(
  rows: readonly FlatMenuRowInput[],
  permissionsByMenuId: ReadonlyMap<string, PermissionCode[]>,
): MenuNode[] {
  const activeRows = rows.filter((r) => r.isActive);
  const nodeById = new Map<string, MenuNode>();

  for (const row of activeRows) {
    nodeById.set(row.id, {
      id: row.id,
      parentId: row.parentId,
      code: row.code,
      label: row.label,
      routePath: row.routePath,
      iconKey: row.iconKey,
      sectionGroup: row.sectionGroup as MenuSectionGroup,
      sortOrder: row.sortOrder,
      isVisible: row.isVisible,
      requiredPermissions: permissionsByMenuId.get(row.id) ?? [],
      children: [],
    });
  }

  const isAncestorCycle = (nodeId: string, candidateParentId: string): boolean => {
    const seen = new Set<string>([nodeId]);
    let cursor: string | null = candidateParentId;
    while (cursor) {
      if (seen.has(cursor)) return true;
      seen.add(cursor);
      cursor = nodeById.get(cursor)?.parentId ?? null;
    }
    return false;
  };

  const roots: MenuNode[] = [];
  for (const node of nodeById.values()) {
    if (
      node.parentId &&
      node.parentId !== node.id &&
      nodeById.has(node.parentId) &&
      !isAncestorCycle(node.id, node.parentId)
    ) {
      nodeById.get(node.parentId)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const visited = new Set<string>();
  const sortRecursive = (nodes: MenuNode[]): MenuNode[] => {
    nodes.sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label));
    for (const n of nodes) {
      if (visited.has(n.id)) continue;
      visited.add(n.id);
      if (n.children.length > 0) sortRecursive(n.children);
    }
    return nodes;
  };

  return sortRecursive(roots);
}

/**
 * Escapes an arbitrary value per RFC 4180 CSV rules (also neutralizing spreadsheet formula injection).
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function formatAuditLogsCsv(logs: readonly AuditLogDto[]): string {
  const header = [
    'id',
    'createdAt',
    'adminEmail',
    'adminName',
    'action',
    'targetType',
    'targetId',
    'ipAddress',
    'beforeState',
    'afterState',
  ];

  const lines = [header.join(',')];
  for (const row of logs) {
    lines.push(
      [
        row.id,
        row.createdAt,
        row.adminEmail,
        row.adminName,
        row.action,
        row.targetType,
        row.targetId,
        row.ipAddress,
        row.beforeState,
        row.afterState,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}
