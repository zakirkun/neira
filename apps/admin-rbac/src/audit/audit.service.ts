import { Injectable } from '@nestjs/common';
import { and, desc, eq, ilike } from 'drizzle-orm';
import { createServiceLogger } from '@neira/common';
import type { AuditLogDto } from '@neira/contracts';
import { adminDb } from '../db/client';
import { adminUsers, auditLogs } from '../db/schema';
import { formatAuditLogsCsv } from '../rbac/rbac.util';

export interface RecordAuditInput {
  adminUserId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditService {
  private readonly logger = createServiceLogger('admin-rbac-service');

  async record(input: RecordAuditInput): Promise<void> {
    try {
      await adminDb.insert(auditLogs).values({
        adminUserId: input.adminUserId ?? null,
        action: input.action,
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        beforeState: input.beforeState ?? null,
        afterState: input.afterState ?? null,
        ipAddress: input.ipAddress ?? null,
        userAgent: input.userAgent?.slice(0, 500) ?? null,
      });
    } catch (err) {
      this.logger.error(
        {
          err,
          action: input.action,
          targetType: input.targetType,
          targetId: input.targetId,
          adminUserId: input.adminUserId,
        },
        'Failed to write immutable audit_logs entry',
      );
    }
  }

  async list(filters?: {
    action?: string;
    targetType?: string;
    adminUserId?: string;
    limit?: number;
  }): Promise<AuditLogDto[]> {
    const limit = Math.min(Math.max(filters?.limit ?? 100, 1), 500);
    const conditions = [];
    if (filters?.action?.trim()) {
      conditions.push(ilike(auditLogs.action, `%${filters.action.trim()}%`));
    }
    if (filters?.targetType?.trim()) {
      conditions.push(eq(auditLogs.targetType, filters.targetType.trim().toUpperCase()));
    }
    if (filters?.adminUserId?.trim()) {
      conditions.push(eq(auditLogs.adminUserId, filters.adminUserId.trim()));
    }

    const rows = await adminDb
      .select({
        id: auditLogs.id,
        adminUserId: auditLogs.adminUserId,
        adminEmail: adminUsers.email,
        adminName: adminUsers.fullName,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        beforeState: auditLogs.beforeState,
        afterState: auditLogs.afterState,
        ipAddress: auditLogs.ipAddress,
        userAgent: auditLogs.userAgent,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(adminUsers, eq(auditLogs.adminUserId, adminUsers.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit);

    return rows.map((r) => ({
      id: r.id,
      adminUserId: r.adminUserId,
      adminEmail: r.adminEmail ?? null,
      adminName: r.adminName ?? null,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      beforeState: r.beforeState ?? null,
      afterState: r.afterState ?? null,
      ipAddress: r.ipAddress ?? null,
      userAgent: r.userAgent ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async exportCsv(filters?: {
    action?: string;
    targetType?: string;
    adminUserId?: string;
    limit?: number;
  }): Promise<string> {
    const rows = await this.list({ ...filters, limit: filters?.limit ?? 500 });
    return formatAuditLogsCsv(rows);
  }
}
