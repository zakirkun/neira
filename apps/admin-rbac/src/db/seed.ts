import { eq } from 'drizzle-orm';
import { resolveRequiredSecret } from '@neira/common';
import { DEFAULT_SEED_MENUS, PERMISSIONS, type PermissionCode } from '@neira/contracts';
import { adminDb, adminDbPool } from './client';
import {
  adminUserRoles,
  adminUsers,
  menuPermissions,
  menus,
  permissions,
  rolePermissions,
  roles,
} from './schema';
import { hashAdminPassword } from '../common/admin-security.util';

const SEED_ROLES: Array<{
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissionCodes: PermissionCode[];
}> = [
  {
    code: 'super_admin',
    name: 'Super Admin',
    description: 'Unrestricted platform & RBAC governance',
    isSystem: true,
    permissionCodes: Object.values(PERMISSIONS),
  },
  {
    code: 'trust_safety_lead',
    name: 'Trust & Safety Lead',
    description: 'Moderation leadership, account bans, and audit access',
    isSystem: true,
    permissionCodes: [
      PERMISSIONS.DASHBOARD_OVERVIEW_READ,
      PERMISSIONS.MODERATION_REPORT_READ,
      PERMISSIONS.MODERATION_REPORT_RESOLVE,
      PERMISSIONS.USERS_ACCOUNT_READ,
      PERMISSIONS.USERS_ACCOUNT_BAN,
      PERMISSIONS.VIDEOS_CONTENT_READ,
      PERMISSIONS.VIDEOS_CONTENT_SHADOW_RESTRICT,
      PERMISSIONS.VIDEOS_CONTENT_REMOVE,
      PERMISSIONS.SOUNDS_AUDIO_MUTE,
      PERMISSIONS.AUDIT_LOG_READ,
    ],
  },
  {
    code: 'moderator',
    name: 'Moderator',
    description: 'Frontline content report triage and shadow restrictions',
    isSystem: false,
    permissionCodes: [
      PERMISSIONS.DASHBOARD_OVERVIEW_READ,
      PERMISSIONS.MODERATION_REPORT_READ,
      PERMISSIONS.MODERATION_REPORT_RESOLVE,
      PERMISSIONS.VIDEOS_CONTENT_READ,
      PERMISSIONS.VIDEOS_CONTENT_SHADOW_RESTRICT,
    ],
  },
  {
    code: 'content_curator',
    name: 'Content Curator',
    description: 'Places and curated collections editor',
    isSystem: false,
    permissionCodes: [
      PERMISSIONS.DASHBOARD_OVERVIEW_READ,
      PERMISSIONS.CURATION_PLACE_READ,
      PERMISSIONS.CURATION_PLACE_WRITE,
      PERMISSIONS.CURATION_COLLECTION_READ,
      PERMISSIONS.CURATION_COLLECTION_WRITE,
      PERMISSIONS.VIDEOS_CONTENT_READ,
      PERMISSIONS.HASHTAGS_TAG_FEATURE,
    ],
  },
  {
    code: 'media_ops',
    name: 'Media Ops',
    description: 'FFmpeg transcoding pipeline monitor, WhatsApp OTP gateway, and job retries',
    isSystem: false,
    permissionCodes: [
      PERMISSIONS.DASHBOARD_OVERVIEW_READ,
      PERMISSIONS.OPS_TRANSCODE_READ,
      PERMISSIONS.OPS_TRANSCODE_RETRY,
      PERMISSIONS.OPS_HEALTH_READ,
      PERMISSIONS.WHATSAPP_SESSION_READ,
      PERMISSIONS.WHATSAPP_SESSION_MANAGE,
      PERMISSIONS.WHATSAPP_MESSAGE_SEND,
    ],
  },
];

async function seed() {
  console.log('Seeding Neira Dynamic RBAC permissions, roles, and menus...');

  const permissionIdByCode = new Map<string, string>();
  for (const code of Object.values(PERMISSIONS)) {
    const [moduleName, resource, action] = code.split(':');
    const [row] = await adminDb
      .insert(permissions)
      .values({
        code,
        module: moduleName,
        resource,
        action,
        description: `Allows ${action} on ${moduleName}/${resource}`,
      })
      .onConflictDoUpdate({
        target: permissions.code,
        set: { module: moduleName, resource, action },
      })
      .returning({ id: permissions.id, code: permissions.code });

    permissionIdByCode.set(row.code, row.id);
  }

  const roleIdByCode = new Map<string, string>();
  for (const roleSeed of SEED_ROLES) {
    const [roleRow] = await adminDb
      .insert(roles)
      .values({
        code: roleSeed.code,
        name: roleSeed.name,
        description: roleSeed.description,
        isSystem: roleSeed.isSystem,
      })
      .onConflictDoUpdate({
        target: roles.code,
        set: { name: roleSeed.name, description: roleSeed.description },
      })
      .returning({ id: roles.id });

    roleIdByCode.set(roleSeed.code, roleRow.id);

    for (const permCode of roleSeed.permissionCodes) {
      const permId = permissionIdByCode.get(permCode);
      if (!permId) continue;
      await adminDb
        .insert(rolePermissions)
        .values({ roleId: roleRow.id, permissionId: permId })
        .onConflictDoNothing();
    }
  }

  for (const menuSeed of DEFAULT_SEED_MENUS) {
    const [menuRow] = await adminDb
      .insert(menus)
      .values({
        code: menuSeed.code,
        label: menuSeed.label,
        routePath: menuSeed.routePath,
        iconKey: menuSeed.iconKey,
        sectionGroup: menuSeed.sectionGroup,
        sortOrder: menuSeed.sortOrder,
        isVisible: menuSeed.isVisible,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: menus.code,
        set: {
          label: menuSeed.label,
          routePath: menuSeed.routePath,
          iconKey: menuSeed.iconKey,
          sectionGroup: menuSeed.sectionGroup,
          sortOrder: menuSeed.sortOrder,
        },
      })
      .returning({ id: menus.id });

    for (const permCode of menuSeed.requiredPermissions) {
      const permId = permissionIdByCode.get(permCode);
      if (!permId) continue;
      await adminDb
        .insert(menuPermissions)
        .values({ menuId: menuRow.id, permissionId: permId })
        .onConflictDoNothing();
    }
  }

  // Seed default Super Admin & Moderator accounts idempotently
  const adminPassword = resolveRequiredSecret(['ADMIN_SEED_PASSWORD'], {
    devFallback: 'NeiraAdmin#2026!',
    minLength: 10,
    label: 'ADMIN_SEED_PASSWORD',
  });
  const modPassword = resolveRequiredSecret(['ADMIN_MOD_SEED_PASSWORD'], {
    devFallback: 'NeiraMod#2026!',
    minLength: 10,
    label: 'ADMIN_MOD_SEED_PASSWORD',
  });

  const seedStaff = [
    {
      email: (process.env.ADMIN_SEED_EMAIL?.trim() || 'ops@neira.app').toLowerCase(),
      password: adminPassword,
      fullName: 'Neira Super Admin',
      isSuperAdmin: true,
      roleCode: 'super_admin',
    },
    {
      email: (process.env.ADMIN_MOD_SEED_EMAIL?.trim() || 'mod@neira.app').toLowerCase(),
      password: modPassword,
      fullName: 'Trust Moderator',
      isSuperAdmin: false,
      roleCode: 'moderator',
    },
  ];

  for (const staff of seedStaff) {
    const passwordHash = await hashAdminPassword(staff.password);
    const existing = await adminDb
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(eq(adminUsers.email, staff.email))
      .limit(1);

    let staffId = existing[0]?.id;
    if (!staffId) {
      const [inserted] = await adminDb
        .insert(adminUsers)
        .values({
          email: staff.email,
          passwordHash,
          fullName: staff.fullName,
          isSuperAdmin: staff.isSuperAdmin,
          isActive: true,
        })
        .returning({ id: adminUsers.id });
      staffId = inserted.id;
      console.log(`  + Created admin account: ${staff.email} (${staff.roleCode})`);
    } else {
      await adminDb
        .update(adminUsers)
        .set({
          passwordHash,
          fullName: staff.fullName,
          isSuperAdmin: staff.isSuperAdmin,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(adminUsers.id, staffId));
      console.log(`  ~ Synced admin account:  ${staff.email} (${staff.roleCode})`);
    }

    const roleId = roleIdByCode.get(staff.roleCode);
    if (roleId && staffId) {
      await adminDb
        .insert(adminUserRoles)
        .values({ adminUserId: staffId, roleId })
        .onConflictDoNothing();
    }
  }

  console.log('Neira Dynamic RBAC seed completed.');
}

seed()
  .catch((err) => {
    console.error('RBAC seed failed', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await adminDbPool.end();
  });
