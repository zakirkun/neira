import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  filterMenuTreeByPermissions,
  PERMISSIONS,
  type AdminAccessContext,
  type AdminLoginResponseDto,
  type AdminStaffSummaryDto,
  type PermissionCode,
} from '@neira/contracts';
import { adminDb } from '../db/client';
import {
  adminUserRoles,
  adminUsers,
  menuPermissions,
  menus,
  permissions,
  rolePermissions,
  roles,
} from '../db/schema';
import { AdminRedisService } from '../common/admin-redis.service';
import {
  hashAdminPassword,
  parseWithSchema,
  signAdminToken,
  verifyAdminPassword,
  type AdminJwtPayload,
} from '../common/admin-security.util';
import { AuditService } from '../audit/audit.service';
import { buildHierarchicalMenuTree } from './rbac.util';

const adminLoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});

const createStaffSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(2).max(120),
  isSuperAdmin: z.boolean().default(false),
  roleIds: z.array(z.string().uuid()).default([]),
});

const assignStaffRolesSchema = z.object({
  roleIds: z.array(z.string().uuid()),
});

const updateStaffSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().min(8).max(128).optional(),
});

@Injectable()
export class AdminAuthService {
  constructor(
    private readonly redis: AdminRedisService,
    private readonly audit: AuditService,
  ) {}

  async login(
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<AdminLoginResponseDto> {
    const dto = parseWithSchema(adminLoginSchema, rawBody);
    const email = dto.email.toLowerCase();

    const [admin] = await adminDb
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.email, email))
      .limit(1);

    if (!admin) {
      throw new UnauthorizedException({
        code: 'ADMIN_INVALID_CREDENTIALS',
        message: 'Invalid admin email or password',
      });
    }

    if (!admin.isActive) {
      throw new ForbiddenException({
        code: 'ADMIN_ACCOUNT_DISABLED',
        message: 'This staff account has been deactivated',
      });
    }

    const ok = await verifyAdminPassword(admin.passwordHash, dto.password);
    if (!ok) {
      throw new UnauthorizedException({
        code: 'ADMIN_INVALID_CREDENTIALS',
        message: 'Invalid admin email or password',
      });
    }

    await adminDb
      .update(adminUsers)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(adminUsers.id, admin.id));

    await this.redis.invalidateAdminAccess(admin.id);
    const access = await this.resolveAccessContext(admin.id);
    const signed = signAdminToken({
      adminId: admin.id,
      email: admin.email,
      isSuperAdmin: admin.isSuperAdmin,
    });

    await this.audit.record({
      adminUserId: admin.id,
      action: 'ADMIN_LOGIN',
      targetType: 'ADMIN_USER',
      targetId: admin.id,
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return {
      accessToken: signed.token,
      expiresInSec: signed.expiresInSec,
      access,
    };
  }

  /**
   * Resolves an admin's live roles, permissions, and hierarchical filtered menu tree
   * with Redis caching (5-minute TTL, instantly invalidated on role/menu/staff mutations).
   */
  async resolveAccessContext(adminId: string): Promise<AdminAccessContext> {
    const cached = await this.redis.getCachedAccess(adminId);
    if (cached) return cached;

    const [admin] = await adminDb
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.id, adminId))
      .limit(1);

    if (!admin || !admin.isActive) {
      throw new UnauthorizedException({
        code: 'ADMIN_SESSION_INVALID',
        message: 'Admin session is invalid or inactive',
      });
    }

    const assignedRoles = await adminDb
      .select({ id: roles.id, code: roles.code })
      .from(adminUserRoles)
      .innerJoin(roles, eq(adminUserRoles.roleId, roles.id))
      .where(eq(adminUserRoles.adminUserId, adminId));

    const roleIds = assignedRoles.map((r) => r.id);
    const roleCodes = assignedRoles.map((r) => r.code);

    const grantedSet = new Set<PermissionCode>();
    if (admin.isSuperAdmin) {
      for (const perm of Object.values(PERMISSIONS)) {
        grantedSet.add(perm);
      }
    } else if (roleIds.length > 0) {
      const permRows = await adminDb
        .select({ code: permissions.code })
        .from(rolePermissions)
        .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
        .where(inArray(rolePermissions.roleId, roleIds));

      for (const row of permRows) {
        grantedSet.add(row.code as PermissionCode);
      }
    }

    const [allMenus, allMenuPerms] = await Promise.all([
      adminDb.select().from(menus),
      adminDb
        .select({ menuId: menuPermissions.menuId, code: permissions.code })
        .from(menuPermissions)
        .innerJoin(permissions, eq(menuPermissions.permissionId, permissions.id)),
    ]);

    const permsByMenu = new Map<string, PermissionCode[]>();
    for (const mp of allMenuPerms) {
      const list = permsByMenu.get(mp.menuId) ?? [];
      list.push(mp.code as PermissionCode);
      permsByMenu.set(mp.menuId, list);
    }

    const fullTree = buildHierarchicalMenuTree(allMenus, permsByMenu);
    const menuTree = filterMenuTreeByPermissions(fullTree, grantedSet, admin.isSuperAdmin);

    const context: AdminAccessContext = {
      admin: {
        id: admin.id,
        email: admin.email,
        fullName: admin.fullName,
        avatarUrl: admin.avatarUrl,
        isSuperAdmin: admin.isSuperAdmin,
      },
      roles: roleCodes,
      permissions: Array.from(grantedSet),
      menuTree,
    };

    await this.redis.setCachedAccess(adminId, context);
    return context;
  }

  async listStaff(): Promise<AdminStaffSummaryDto[]> {
    const [staffRows, roleLinks] = await Promise.all([
      adminDb.select().from(adminUsers),
      adminDb
        .select({
          adminUserId: adminUserRoles.adminUserId,
          roleId: roles.id,
          roleCode: roles.code,
          roleName: roles.name,
        })
        .from(adminUserRoles)
        .innerJoin(roles, eq(adminUserRoles.roleId, roles.id)),
    ]);

    const rolesByStaff = new Map<string, Array<{ id: string; code: string; name: string }>>();
    for (const link of roleLinks) {
      const list = rolesByStaff.get(link.adminUserId) ?? [];
      list.push({ id: link.roleId, code: link.roleCode, name: link.roleName });
      rolesByStaff.set(link.adminUserId, list);
    }

    return staffRows.map((s) => ({
      id: s.id,
      email: s.email,
      fullName: s.fullName,
      avatarUrl: s.avatarUrl,
      isActive: s.isActive,
      isSuperAdmin: s.isSuperAdmin,
      roles: rolesByStaff.get(s.id) ?? [],
      lastLoginAt: s.lastLoginAt ? s.lastLoginAt.toISOString() : null,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  async isTokenRevoked(jti: string): Promise<boolean> {
    return this.redis.isAdminJtiRevoked(jti);
  }

  async logout(
    jwtPayload: AdminJwtPayload | undefined,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<{ loggedOut: true }> {
    if (jwtPayload?.jti) {
      const nowSec = Math.floor(Date.now() / 1000);
      const remaining = (jwtPayload.exp ?? nowSec + 3600) - nowSec;
      await this.redis.revokeAdminJti(jwtPayload.jti, Math.max(60, remaining));
    }
    if (jwtPayload?.sub) {
      await this.redis.invalidateAdminAccess(jwtPayload.sub);
      await this.audit.record({
        adminUserId: jwtPayload.sub,
        action: 'ADMIN_LOGOUT',
        targetType: 'ADMIN_USER',
        targetId: jwtPayload.sub,
        ipAddress: meta?.ipAddress,
        userAgent: meta?.userAgent,
      });
    }
    return { loggedOut: true };
  }

  async createStaff(
    actor: AdminAccessContext,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<AdminStaffSummaryDto> {
    const dto = parseWithSchema(createStaffSchema, rawBody);
    const email = dto.email.toLowerCase();

    // Prevent vertical privilege escalation by non-super-admins
    if (dto.isSuperAdmin && !actor.admin.isSuperAdmin) {
      throw new ForbiddenException({
        code: 'SUPER_ADMIN_REQUIRED',
        message: 'Only Super Admins can create Super Admin accounts',
      });
    }
    if (!actor.admin.isSuperAdmin && dto.roleIds.length > 0) {
      const requestedRoles = await adminDb
        .select({ id: roles.id, code: roles.code, isSystem: roles.isSystem })
        .from(roles)
        .where(inArray(roles.id, dto.roleIds));
      if (requestedRoles.some((r) => r.code === 'super_admin')) {
        throw new ForbiddenException({
          code: 'SUPER_ADMIN_REQUIRED',
          message: 'Only Super Admins can assign the super_admin role',
        });
      }
    }

    const existing = await adminDb
      .select({ id: adminUsers.id })
      .from(adminUsers)
      .where(eq(adminUsers.email, email))
      .limit(1);

    if (existing.length > 0) {
      throw new ConflictException({
        code: 'STAFF_EMAIL_EXISTS',
        message: `Admin account "${email}" already exists`,
      });
    }

    const passwordHash = await hashAdminPassword(dto.password);
    const [created] = await adminDb
      .insert(adminUsers)
      .values({
        email,
        passwordHash,
        fullName: dto.fullName,
        isSuperAdmin: dto.isSuperAdmin,
        isActive: true,
      })
      .returning();

    if (dto.roleIds.length > 0) {
      await adminDb
        .insert(adminUserRoles)
        .values(dto.roleIds.map((roleId) => ({ adminUserId: created.id, roleId })))
        .onConflictDoNothing();
    }

    await this.audit.record({
      adminUserId: actor.admin.id,
      action: 'ADMIN_STAFF_CREATED',
      targetType: 'ADMIN_USER',
      targetId: created.id,
      afterState: { email, fullName: dto.fullName, isSuperAdmin: dto.isSuperAdmin, roleIds: dto.roleIds },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    const staff = await this.listStaff();
    return staff.find((s) => s.id === created.id)!;
  }

  async assignStaffRoles(
    actor: AdminAccessContext,
    staffId: string,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<AdminStaffSummaryDto> {
    const dto = parseWithSchema(assignStaffRolesSchema, rawBody);

    const [target] = await adminDb
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.id, staffId))
      .limit(1);

    if (!target) {
      throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff account not found' });
    }

    if (!actor.admin.isSuperAdmin) {
      if (target.isSuperAdmin) {
        throw new ForbiddenException({
          code: 'SUPER_ADMIN_REQUIRED',
          message: 'Only Super Admins can modify Super Admin role assignments',
        });
      }
      if (dto.roleIds.length > 0) {
        const requestedRoles = await adminDb
          .select({ code: roles.code })
          .from(roles)
          .where(inArray(roles.id, dto.roleIds));
        if (requestedRoles.some((r) => r.code === 'super_admin')) {
          throw new ForbiddenException({
            code: 'SUPER_ADMIN_REQUIRED',
            message: 'Only Super Admins can assign the super_admin role',
          });
        }
      }
    }

    const prevRoles = await adminDb
      .select({ roleId: adminUserRoles.roleId })
      .from(adminUserRoles)
      .where(eq(adminUserRoles.adminUserId, staffId));

    await adminDb.transaction(async (tx) => {
      await tx.delete(adminUserRoles).where(eq(adminUserRoles.adminUserId, staffId));
      if (dto.roleIds.length > 0) {
        await tx
          .insert(adminUserRoles)
          .values(dto.roleIds.map((roleId) => ({ adminUserId: staffId, roleId })))
          .onConflictDoNothing();
      }
    });

    await this.redis.invalidateAdminAccess(staffId);
    await this.audit.record({
      adminUserId: actor.admin.id,
      action: 'ADMIN_STAFF_ROLES_UPDATED',
      targetType: 'ADMIN_USER',
      targetId: staffId,
      beforeState: { roleIds: prevRoles.map((r) => r.roleId) },
      afterState: { roleIds: dto.roleIds },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    const staff = await this.listStaff();
    return staff.find((s) => s.id === staffId)!;
  }

  async updateStaff(
    actor: AdminAccessContext,
    staffId: string,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string },
  ): Promise<AdminStaffSummaryDto> {
    const dto = parseWithSchema(updateStaffSchema, rawBody);

    const [target] = await adminDb
      .select()
      .from(adminUsers)
      .where(eq(adminUsers.id, staffId))
      .limit(1);

    if (!target) {
      throw new NotFoundException({ code: 'STAFF_NOT_FOUND', message: 'Staff account not found' });
    }

    if (target.isSuperAdmin && !actor.admin.isSuperAdmin) {
      throw new ForbiddenException({
        code: 'SUPER_ADMIN_REQUIRED',
        message: 'Only Super Admins can modify Super Admin accounts',
      });
    }

    if (dto.isActive === false && target.id === actor.admin.id) {
      throw new ForbiddenException({
        code: 'CANNOT_SELF_DEACTIVATE',
        message: 'You cannot deactivate your own admin account',
      });
    }

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (dto.fullName !== undefined) patch.fullName = dto.fullName;
    if (dto.isActive !== undefined) patch.isActive = dto.isActive;
    if (dto.newPassword !== undefined) {
      patch.passwordHash = await hashAdminPassword(dto.newPassword);
    }

    await adminDb.update(adminUsers).set(patch).where(eq(adminUsers.id, staffId));
    await this.redis.invalidateAdminAccess(staffId);

    await this.audit.record({
      adminUserId: actor.admin.id,
      action:
        dto.isActive === false
          ? 'ADMIN_STAFF_DEACTIVATED'
          : dto.newPassword
            ? 'ADMIN_STAFF_PASSWORD_RESET'
            : 'ADMIN_STAFF_UPDATED',
      targetType: 'ADMIN_USER',
      targetId: staffId,
      beforeState: { fullName: target.fullName, isActive: target.isActive },
      afterState: {
        fullName: dto.fullName ?? target.fullName,
        isActive: dto.isActive ?? target.isActive,
        passwordReset: Boolean(dto.newPassword),
      },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    const staff = await this.listStaff();
    return staff.find((s) => s.id === staffId)!;
  }
}
