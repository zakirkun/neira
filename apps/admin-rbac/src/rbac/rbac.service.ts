import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  PERMISSIONS,
  type AdminAccessContext,
  type FlatMenuItemDto,
  type MenuSectionGroup,
  type PermissionCode,
  type PermissionDto,
  type RoleDetailDto,
} from '@neira/contracts';
import { adminDb } from '../db/client';
import {
  adminUserRoles,
  menuPermissions,
  menus,
  permissions,
  rolePermissions,
  roles,
} from '../db/schema';
import { AdminRedisService } from '../common/admin-redis.service';
import { parseWithSchema } from '../common/admin-security.util';
import { AuditService } from '../audit/audit.service';

const validPermissionValues = Object.values(PERMISSIONS) as [string, ...string[]];

const createRoleSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_]+$/, 'Role code must be lowercase letters, numbers, or underscores'),
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).optional(),
  permissionCodes: z.array(z.enum(validPermissionValues)).default([]),
});

const updateRolePermissionsSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  permissionCodes: z.array(z.enum(validPermissionValues)),
});

const SAFE_ROUTE_PATH_REGEX = /^\/(?!\/)/;

const createMenuSchema = z.object({
  parentId: z.string().uuid().nullable().optional(),
  code: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9_]+$/, 'Menu code must be lowercase letters, numbers, or underscores'),
  label: z.string().trim().min(2).max(80),
  routePath: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(SAFE_ROUTE_PATH_REGEX, 'routePath must be a single-slash internal path'),
  iconKey: z.string().trim().min(1).max(64),
  sectionGroup: z.enum(['OVERVIEW', 'TRUST_SAFETY', 'CONTENT', 'SYSTEM']).default('SYSTEM'),
  sortOrder: z.coerce.number().int().min(0).max(9999).default(100),
  isVisible: z.boolean().default(true),
  requiredPermissions: z.array(z.enum(validPermissionValues)).default([]),
});

const updateMenuSchema = z.object({
  parentId: z.string().uuid().nullable().optional(),
  label: z.string().trim().min(2).max(80).optional(),
  routePath: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(SAFE_ROUTE_PATH_REGEX, 'routePath must be a single-slash internal path')
    .optional(),
  iconKey: z.string().trim().min(1).max(64).optional(),
  sectionGroup: z.enum(['OVERVIEW', 'TRUST_SAFETY', 'CONTENT', 'SYSTEM']).optional(),
  sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
  isVisible: z.boolean().optional(),
  isActive: z.boolean().optional(),
  requiredPermissions: z.array(z.enum(validPermissionValues)).optional(),
});

@Injectable()
export class RbacService {
  constructor(
    private readonly redis: AdminRedisService,
    private readonly audit: AuditService,
  ) {}

  async listPermissions(): Promise<PermissionDto[]> {
    const rows = await adminDb
      .select()
      .from(permissions)
      .orderBy(asc(permissions.module), asc(permissions.code));

    return rows.map((p) => ({
      id: p.id,
      code: p.code as PermissionCode,
      module: p.module,
      resource: p.resource,
      action: p.action,
      description: p.description,
    }));
  }

  async listRoles(): Promise<RoleDetailDto[]> {
    const [roleRows, rpRows, staffLinks] = await Promise.all([
      adminDb.select().from(roles).orderBy(asc(roles.name)),
      adminDb
        .select({ roleId: rolePermissions.roleId, code: permissions.code })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id)),
      adminDb.select({ roleId: adminUserRoles.roleId }).from(adminUserRoles),
    ]);

    const permsByRole = new Map<string, PermissionCode[]>();
    for (const rp of rpRows) {
      const list = permsByRole.get(rp.roleId) ?? [];
      list.push(rp.code as PermissionCode);
      permsByRole.set(rp.roleId, list);
    }

    const staffCountByRole = new Map<string, number>();
    for (const s of staffLinks) {
      staffCountByRole.set(s.roleId, (staffCountByRole.get(s.roleId) ?? 0) + 1);
    }

    return roleRows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      permissions: (permsByRole.get(r.id) ?? []).sort(),
      assignedStaffCount: staffCountByRole.get(r.id) ?? 0,
      createdAt: r.createdAt.toISOString(),
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async createRole(
    actorId: string,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<RoleDetailDto> {
    const dto = parseWithSchema(createRoleSchema, rawBody);

    const existing = await adminDb
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.code, dto.code))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictException({
        code: 'ROLE_CODE_EXISTS',
        message: `Role with code "${dto.code}" already exists`,
      });
    }

    const [created] = await adminDb
      .insert(roles)
      .values({
        code: dto.code,
        name: dto.name,
        description: dto.description ?? null,
        isSystem: false,
      })
      .returning();

    if (dto.permissionCodes.length > 0) {
      const permRows = await adminDb
        .select({ id: permissions.id })
        .from(permissions)
        .where(inArray(permissions.code, dto.permissionCodes));

      if (permRows.length > 0) {
        await adminDb
          .insert(rolePermissions)
          .values(permRows.map((p) => ({ roleId: created.id, permissionId: p.id })))
          .onConflictDoNothing();
      }
    }

    await this.redis.invalidateAllAdminAccess();
    await this.audit.record({
      adminUserId: actorId,
      action: 'RBAC_ROLE_CREATED',
      targetType: 'ROLE',
      targetId: created.id,
      afterState: { code: dto.code, name: dto.name, permissions: dto.permissionCodes },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    const all = await this.listRoles();
    return all.find((r) => r.id === created.id)!;
  }

  async updateRolePermissions(
    actor: AdminAccessContext,
    roleId: string,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<RoleDetailDto> {
    const dto = parseWithSchema(updateRolePermissionsSchema, rawBody);

    const [role] = await adminDb.select().from(roles).where(eq(roles.id, roleId)).limit(1);
    if (!role) {
      throw new NotFoundException({ code: 'ROLE_NOT_FOUND', message: 'Role not found' });
    }

    if (role.isSystem && !actor.admin.isSuperAdmin) {
      throw new ForbiddenException({
        code: 'SYSTEM_ROLE_LOCKED',
        message: 'Only Super Admins can modify built-in system roles',
      });
    }
    if (role.code === 'super_admin') {
      throw new BadRequestException({
        code: 'SUPER_ADMIN_ROLE_IMMUTABLE',
        message: 'The built-in super_admin role cannot have its permission set altered',
      });
    }

    const beforePerms = await adminDb
      .select({ code: permissions.code })
      .from(rolePermissions)
      .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
      .where(eq(rolePermissions.roleId, roleId));

    const targetPerms =
      dto.permissionCodes.length > 0
        ? await adminDb
            .select({ id: permissions.id })
            .from(permissions)
            .where(inArray(permissions.code, dto.permissionCodes))
        : [];

    await adminDb.transaction(async (tx) => {
      if (dto.name !== undefined || dto.description !== undefined) {
        await tx
          .update(roles)
          .set({
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            updatedAt: new Date(),
          })
          .where(eq(roles.id, roleId));
      }

      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (targetPerms.length > 0) {
        await tx
          .insert(rolePermissions)
          .values(targetPerms.map((p) => ({ roleId, permissionId: p.id })))
          .onConflictDoNothing();
      }
    });

    await this.redis.invalidateAllAdminAccess();
    await this.audit.record({
      adminUserId: actor.admin.id,
      action: 'RBAC_ROLE_PERMISSIONS_UPDATED',
      targetType: 'ROLE',
      targetId: roleId,
      beforeState: { code: role.code, permissions: beforePerms.map((p) => p.code) },
      afterState: { code: role.code, permissions: dto.permissionCodes },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    const all = await this.listRoles();
    return all.find((r) => r.id === roleId)!;
  }

  async deleteRole(
    actorId: string,
    roleId: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<{ deleted: true; id: string }> {
    const [role] = await adminDb.select().from(roles).where(eq(roles.id, roleId)).limit(1);
    if (!role) {
      throw new NotFoundException({ code: 'ROLE_NOT_FOUND', message: 'Role not found' });
    }
    if (role.isSystem) {
      throw new BadRequestException({
        code: 'SYSTEM_ROLE_LOCKED',
        message: 'Built-in system roles cannot be deleted',
      });
    }

    await adminDb.delete(roles).where(eq(roles.id, roleId));
    await this.redis.invalidateAllAdminAccess();
    await this.audit.record({
      adminUserId: actorId,
      action: 'RBAC_ROLE_DELETED',
      targetType: 'ROLE',
      targetId: roleId,
      beforeState: { code: role.code, name: role.name },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return { deleted: true, id: roleId };
  }

  async listMenus(): Promise<FlatMenuItemDto[]> {
    const [menuRows, mpRows] = await Promise.all([
      adminDb.select().from(menus).orderBy(asc(menus.sortOrder), asc(menus.label)),
      adminDb
        .select({ menuId: menuPermissions.menuId, code: permissions.code })
        .from(menuPermissions)
        .innerJoin(permissions, eq(menuPermissions.permissionId, permissions.id)),
    ]);

    const permsByMenu = new Map<string, PermissionCode[]>();
    for (const mp of mpRows) {
      const list = permsByMenu.get(mp.menuId) ?? [];
      list.push(mp.code as PermissionCode);
      permsByMenu.set(mp.menuId, list);
    }

    return menuRows.map((m) => ({
      id: m.id,
      parentId: m.parentId,
      code: m.code,
      label: m.label,
      routePath: m.routePath,
      iconKey: m.iconKey,
      sectionGroup: m.sectionGroup as MenuSectionGroup,
      sortOrder: m.sortOrder,
      isVisible: m.isVisible,
      isActive: m.isActive,
      requiredPermissions: permsByMenu.get(m.id) ?? [],
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    }));
  }

  async createMenu(
    actorId: string,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<FlatMenuItemDto> {
    const dto = parseWithSchema(createMenuSchema, rawBody);

    const existing = await adminDb
      .select({ id: menus.id })
      .from(menus)
      .where(eq(menus.code, dto.code))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictException({
        code: 'MENU_CODE_EXISTS',
        message: `Menu with code "${dto.code}" already exists`,
      });
    }

    const [created] = await adminDb
      .insert(menus)
      .values({
        parentId: dto.parentId ?? null,
        code: dto.code,
        label: dto.label,
        routePath: dto.routePath,
        iconKey: dto.iconKey,
        sectionGroup: dto.sectionGroup,
        sortOrder: dto.sortOrder,
        isVisible: dto.isVisible,
        isActive: true,
      })
      .returning();

    if (dto.requiredPermissions.length > 0) {
      const permRows = await adminDb
        .select({ id: permissions.id })
        .from(permissions)
        .where(inArray(permissions.code, dto.requiredPermissions));

      if (permRows.length > 0) {
        await adminDb
          .insert(menuPermissions)
          .values(permRows.map((p) => ({ menuId: created.id, permissionId: p.id })))
          .onConflictDoNothing();
      }
    }

    await this.redis.invalidateAllAdminAccess();
    await this.audit.record({
      adminUserId: actorId,
      action: 'RBAC_MENU_CREATED',
      targetType: 'MENU',
      targetId: created.id,
      afterState: {
        code: dto.code,
        label: dto.label,
        routePath: dto.routePath,
        requiredPermissions: dto.requiredPermissions,
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    const all = await this.listMenus();
    return all.find((m) => m.id === created.id)!;
  }

  async updateMenu(
    actorId: string,
    menuId: string,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<FlatMenuItemDto> {
    const dto = parseWithSchema(updateMenuSchema, rawBody);

    const [existing] = await adminDb.select().from(menus).where(eq(menus.id, menuId)).limit(1);
    if (!existing) {
      throw new NotFoundException({ code: 'MENU_NOT_FOUND', message: 'Menu item not found' });
    }
    if (dto.parentId === menuId) {
      throw new BadRequestException({
        code: 'INVALID_MENU_PARENT',
        message: 'A menu cannot be its own parent',
      });
    }

    // Traverse ancestor chain to prevent multi-hop cycles (e.g., A -> B -> A)
    if (dto.parentId) {
      const allMenuParents = await adminDb
        .select({ id: menus.id, parentId: menus.parentId })
        .from(menus);
      const parentById = new Map(allMenuParents.map((m) => [m.id, m.parentId]));
      if (!parentById.has(dto.parentId)) {
        throw new BadRequestException({
          code: 'INVALID_MENU_PARENT',
          message: 'Selected parent menu does not exist',
        });
      }
      const seen = new Set<string>([menuId]);
      let cursor: string | null = dto.parentId;
      while (cursor) {
        if (seen.has(cursor)) {
          throw new BadRequestException({
            code: 'INVALID_MENU_PARENT',
            message: 'Circular menu hierarchy is not allowed',
          });
        }
        seen.add(cursor);
        cursor = parentById.get(cursor) ?? null;
      }
    }

    const permRows =
      dto.requiredPermissions && dto.requiredPermissions.length > 0
        ? await adminDb
            .select({ id: permissions.id })
            .from(permissions)
            .where(inArray(permissions.code, dto.requiredPermissions))
        : [];

    await adminDb.transaction(async (tx) => {
      await tx
        .update(menus)
        .set({
          ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
          ...(dto.label !== undefined ? { label: dto.label } : {}),
          ...(dto.routePath !== undefined ? { routePath: dto.routePath } : {}),
          ...(dto.iconKey !== undefined ? { iconKey: dto.iconKey } : {}),
          ...(dto.sectionGroup !== undefined ? { sectionGroup: dto.sectionGroup } : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isVisible !== undefined ? { isVisible: dto.isVisible } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          updatedAt: new Date(),
        })
        .where(eq(menus.id, menuId));

      if (dto.requiredPermissions !== undefined) {
        await tx.delete(menuPermissions).where(eq(menuPermissions.menuId, menuId));
        if (permRows.length > 0) {
          await tx
            .insert(menuPermissions)
            .values(permRows.map((p) => ({ menuId, permissionId: p.id })))
            .onConflictDoNothing();
        }
      }
    });

    await this.redis.invalidateAllAdminAccess();
    await this.audit.record({
      adminUserId: actorId,
      action: 'RBAC_MENU_UPDATED',
      targetType: 'MENU',
      targetId: menuId,
      beforeState: { label: existing.label, routePath: existing.routePath, sortOrder: existing.sortOrder },
      afterState: dto as unknown as Record<string, unknown>,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    const all = await this.listMenus();
    return all.find((m) => m.id === menuId)!;
  }

  async deleteMenu(
    actorId: string,
    menuId: string,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<{ deleted: true; id: string }> {
    const [existing] = await adminDb.select().from(menus).where(eq(menus.id, menuId)).limit(1);
    if (!existing) {
      throw new NotFoundException({ code: 'MENU_NOT_FOUND', message: 'Menu item not found' });
    }

    await adminDb.delete(menus).where(eq(menus.id, menuId));
    await this.redis.invalidateAllAdminAccess();
    await this.audit.record({
      adminUserId: actorId,
      action: 'RBAC_MENU_DELETED',
      targetType: 'MENU',
      targetId: menuId,
      beforeState: { code: existing.code, label: existing.label, routePath: existing.routePath },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return { deleted: true, id: menuId };
  }
}
