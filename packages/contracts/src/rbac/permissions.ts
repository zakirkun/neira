export const PERMISSIONS = {
  DASHBOARD_OVERVIEW_READ: 'dashboard:overview:read',
  MODERATION_REPORT_READ: 'moderation:report:read',
  MODERATION_REPORT_RESOLVE: 'moderation:report:resolve',
  USERS_ACCOUNT_READ: 'users:account:read',
  USERS_ACCOUNT_BAN: 'users:account:ban',
  VIDEOS_CONTENT_READ: 'videos:content:read',
  VIDEOS_CONTENT_SHADOW_RESTRICT: 'videos:content:shadow_restrict',
  VIDEOS_CONTENT_REMOVE: 'videos:content:remove',
  SOUNDS_AUDIO_MUTE: 'sounds:audio:mute',
  CURATION_PLACE_READ: 'curation:place:read',
  CURATION_PLACE_WRITE: 'curation:place:write',
  CURATION_COLLECTION_READ: 'curation:collection:read',
  CURATION_COLLECTION_WRITE: 'curation:collection:write',
  HASHTAGS_TAG_FEATURE: 'hashtags:tag:feature',
  OPS_TRANSCODE_READ: 'ops:transcode:read',
  OPS_TRANSCODE_RETRY: 'ops:transcode:retry',
  OPS_HEALTH_READ: 'ops:health:read',
  WHATSAPP_SESSION_READ: 'whatsapp:session:read',
  WHATSAPP_SESSION_MANAGE: 'whatsapp:session:manage',
  WHATSAPP_MESSAGE_SEND: 'whatsapp:message:send',
  RBAC_ROLE_READ: 'rbac:role:read',
  RBAC_ROLE_WRITE: 'rbac:role:write',
  RBAC_MENU_READ: 'rbac:menu:read',
  RBAC_MENU_WRITE: 'rbac:menu:write',
  AUDIT_LOG_READ: 'audit:log:read',
} as const;

export type PermissionCode = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export type MenuSectionGroup = 'OVERVIEW' | 'TRUST_SAFETY' | 'CONTENT' | 'SYSTEM';

export interface MenuNode {
  id: string;
  parentId: string | null;
  code: string;
  label: string;
  routePath: string;
  iconKey: string;
  sectionGroup: MenuSectionGroup;
  sortOrder: number;
  isVisible: boolean;
  requiredPermissions: PermissionCode[];
  children: MenuNode[];
}

export interface AdminAccessContext {
  admin: {
    id: string;
    email: string;
    fullName: string;
    avatarUrl: string | null;
    isSuperAdmin: boolean;
  };
  roles: string[];
  permissions: PermissionCode[];
  menuTree: MenuNode[];
}

export const DEFAULT_SEED_MENUS: Omit<MenuNode, 'id' | 'parentId' | 'children'>[] = [
  {
    code: 'nav_dashboard',
    label: 'Dashboard',
    routePath: '/admin',
    iconKey: 'layout-dashboard',
    sectionGroup: 'OVERVIEW',
    sortOrder: 10,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.DASHBOARD_OVERVIEW_READ],
  },
  {
    code: 'nav_moderation_queue',
    label: 'Moderation Queue',
    routePath: '/admin/moderation',
    iconKey: 'shield-alert',
    sectionGroup: 'TRUST_SAFETY',
    sortOrder: 20,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.MODERATION_REPORT_READ],
  },
  {
    code: 'nav_users_strikes',
    label: 'Users & Strikes',
    routePath: '/admin/users',
    iconKey: 'users',
    sectionGroup: 'TRUST_SAFETY',
    sortOrder: 30,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.USERS_ACCOUNT_READ],
  },
  {
    code: 'nav_videos_sounds',
    label: 'Videos & Sounds',
    routePath: '/admin/videos',
    iconKey: 'clapperboard',
    sectionGroup: 'CONTENT',
    sortOrder: 40,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.VIDEOS_CONTENT_READ],
  },
  {
    code: 'nav_banda_neira_places',
    label: 'Banda Neira Places',
    routePath: '/admin/places',
    iconKey: 'map-pin',
    sectionGroup: 'CONTENT',
    sortOrder: 50,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.CURATION_PLACE_READ],
  },
  {
    code: 'nav_story_collections',
    label: 'Story Collections',
    routePath: '/admin/collections',
    iconKey: 'compass',
    sectionGroup: 'CONTENT',
    sortOrder: 60,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.CURATION_COLLECTION_READ],
  },
  {
    code: 'nav_transcode_monitor',
    label: 'Transcode Monitor',
    routePath: '/admin/ops/transcoding',
    iconKey: 'cpu',
    sectionGroup: 'SYSTEM',
    sortOrder: 70,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.OPS_TRANSCODE_READ],
  },
  {
    code: 'nav_whatsapp_gateway',
    label: 'WhatsApp API',
    routePath: '/admin/whatsapp',
    iconKey: 'smartphone',
    sectionGroup: 'SYSTEM',
    sortOrder: 75,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.WHATSAPP_SESSION_READ],
  },
  {
    code: 'nav_rbac_roles',
    label: 'Roles & Permissions',
    routePath: '/admin/rbac/roles',
    iconKey: 'key-round',
    sectionGroup: 'SYSTEM',
    sortOrder: 80,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.RBAC_ROLE_READ],
  },
  {
    code: 'nav_rbac_menus',
    label: 'Dynamic Menus',
    routePath: '/admin/rbac/menus',
    iconKey: 'panel-left',
    sectionGroup: 'SYSTEM',
    sortOrder: 90,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.RBAC_MENU_READ],
  },
  {
    code: 'nav_audit_logs',
    label: 'Audit Logs',
    routePath: '/admin/audit-logs',
    iconKey: 'scroll-text',
    sectionGroup: 'SYSTEM',
    sortOrder: 100,
    isVisible: true,
    requiredPermissions: [PERMISSIONS.AUDIT_LOG_READ],
  },
];

export function hasPermission(
  granted: ReadonlySet<string>,
  required: string,
  isSuperAdmin = false,
): boolean {
  if (isSuperAdmin) return true;
  return granted.has(required);
}

export function filterMenuTreeByPermissions(
  nodes: readonly MenuNode[],
  grantedPermissions: ReadonlySet<string>,
  isSuperAdmin = false,
): MenuNode[] {
  const result: MenuNode[] = [];
  for (const node of nodes) {
    if (!node.isVisible) continue;
    const allowedSelf =
      isSuperAdmin ||
      node.requiredPermissions.length === 0 ||
      node.requiredPermissions.some((perm) => grantedPermissions.has(perm));

    if (!allowedSelf) continue;

    const filteredChildren = filterMenuTreeByPermissions(
      node.children ?? [],
      grantedPermissions,
      isSuperAdmin,
    );

    result.push({
      ...node,
      children: filteredChildren,
    });
  }
  return result.sort((a, b) => a.sortOrder - b.sortOrder);
}
