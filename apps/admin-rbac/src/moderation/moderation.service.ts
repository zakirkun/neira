import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  PERMISSIONS,
  ROUTING_KEYS,
  hasPermission,
  type AdminAccessContext,
  type ModerationActionDto,
  type ModerationActionType,
  type ModerationPriority,
  type ModerationReportDto,
  type ModerationReportStatus,
  type ModerationTargetType,
  type PermissionCode,
  type ReportCreatedPayload,
  type UserStrikeDto,
} from '@neira/contracts';
import { adminDb } from '../db/client';
import { moderationActions, moderationReports, userStrikes } from '../db/schema';
import { AdminRabbitMqService } from '../common/admin-rabbitmq.service';
import { parseWithSchema } from '../common/admin-security.util';
import { AuditService } from '../audit/audit.service';
import { compareModerationPriority, evaluateStrikeEscalation } from './moderation.util';

const createReportSchema = z.object({
  reporterUserId: z.string().uuid(),
  targetType: z.enum(['VIDEO', 'COMMENT', 'USER', 'SOUND', 'DM_MESSAGE']),
  targetId: z.string().uuid(),
  targetOwnerId: z.string().uuid().optional(),
  reasonCode: z.string().trim().min(2).max(32),
  details: z.string().trim().max(1000).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
});

const resolveReportSchema = z.object({
  actionType: z.enum([
    'DISMISS',
    'SHADOW_RESTRICT',
    'REMOVE_VIDEO',
    'STRIKE_USER',
    'SUSPEND_USER',
    'BAN_USER',
    'MUTE_SOUND',
  ]),
  reason: z.string().trim().min(2).max(500),
  severityPoints: z.coerce.number().int().min(1).max(5).default(1),
  suspendDurationHours: z.coerce.number().int().min(1).max(8760).optional(),
});

const directModerationActionSchema = resolveReportSchema.extend({
  targetType: z.enum(['VIDEO', 'COMMENT', 'USER', 'SOUND', 'DM_MESSAGE']),
  targetId: z.string().uuid(),
  targetOwnerId: z.string().uuid().optional(),
});

@Injectable()
export class ModerationService {
  private readonly mediaBaseUrl = (
    process.env.MINIO_PUBLIC_MEDIA_BASE_URL ?? 'http://localhost:8080/media'
  ).replace(/\/$/, '');

  constructor(
    private readonly rabbitmq: AdminRabbitMqService,
    private readonly audit: AuditService,
  ) {}

  async listReports(filters?: {
    status?: string;
    priority?: string;
    limit?: number;
  }): Promise<ModerationReportDto[]> {
    const conditions = [];
    if (filters?.status && filters.status !== 'ALL') {
      conditions.push(eq(moderationReports.status, filters.status.toUpperCase()));
    }
    if (filters?.priority && filters.priority !== 'ALL') {
      conditions.push(eq(moderationReports.priority, filters.priority.toUpperCase()));
    }

    const rows = await adminDb
      .select()
      .from(moderationReports)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(
        sql`CASE ${moderationReports.priority} WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 WHEN 'LOW' THEN 3 ELSE 4 END ASC`,
        asc(moderationReports.createdAt),
      )
      .limit(Math.min(Math.max(filters?.limit ?? 100, 1), 300));

    rows.sort(compareModerationPriority);

    return rows.map((r) => ({
      id: r.id,
      reporterUserId: r.reporterUserId,
      targetType: r.targetType as ModerationTargetType,
      targetId: r.targetId,
      targetOwnerId: r.targetOwnerId,
      reasonCode: r.reasonCode,
      details: r.details,
      priority: r.priority as ModerationPriority,
      status: r.status as ModerationReportStatus,
      assignedAdminId: r.assignedAdminId,
      // Always stream previews through the rate-limited Gateway Media Proxy (never direct MinIO)
      playbackPreviewUrl:
        r.targetType === 'VIDEO' ? `${this.mediaBaseUrl}/videos/${r.targetId}/master.m3u8` : null,
      createdAt: r.createdAt.toISOString(),
      resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    }));
  }

  async createReport(rawBody: unknown): Promise<ModerationReportDto> {
    const dto = parseWithSchema(createReportSchema, rawBody);
    const [created] = await adminDb
      .insert(moderationReports)
      .values({
        reporterUserId: dto.reporterUserId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        targetOwnerId: dto.targetOwnerId ?? null,
        reasonCode: dto.reasonCode.toUpperCase(),
        details: dto.details ?? null,
        priority: dto.priority,
        status: 'OPEN',
      })
      .returning();

    return {
      id: created.id,
      reporterUserId: created.reporterUserId,
      targetType: created.targetType as ModerationTargetType,
      targetId: created.targetId,
      targetOwnerId: created.targetOwnerId,
      reasonCode: created.reasonCode,
      details: created.details,
      priority: created.priority as ModerationPriority,
      status: created.status as ModerationReportStatus,
      assignedAdminId: created.assignedAdminId,
      playbackPreviewUrl:
        created.targetType === 'VIDEO'
          ? `${this.mediaBaseUrl}/videos/${created.targetId}/master.m3u8`
          : null,
      createdAt: created.createdAt.toISOString(),
      resolvedAt: null,
    };
  }

  async ingestReportCreatedEvent(payload: ReportCreatedPayload): Promise<void> {
    const mappedPriority: ModerationPriority =
      payload.priority === 'URGENT' || payload.priority === 'HIGH' || payload.priority === 'LOW'
        ? payload.priority
        : 'MEDIUM';

    await adminDb
      .insert(moderationReports)
      .values({
        ...(payload.reportId ? { id: payload.reportId } : {}),
        reporterUserId: payload.reporterId,
        targetType: payload.targetType,
        targetId: payload.targetId,
        reasonCode: payload.reasonCode.toUpperCase().slice(0, 32),
        details: payload.reasonDetails?.slice(0, 1000) ?? null,
        priority: mappedPriority,
        status: 'OPEN',
      })
      .onConflictDoNothing();
  }

  async resolveReport(
    actor: AdminAccessContext,
    reportId: string,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string; correlationId?: string },
  ): Promise<ModerationActionDto> {
    const dto = parseWithSchema(resolveReportSchema, rawBody);
    this.assertActionPermission(actor, dto.actionType);
    const adminUserId = actor.admin.id;

    const [report] = await adminDb
      .select()
      .from(moderationReports)
      .where(eq(moderationReports.id, reportId))
      .limit(1);

    if (!report) {
      throw new NotFoundException({
        code: 'REPORT_NOT_FOUND',
        message: 'Moderation report not found',
      });
    }

    if (report.status === 'RESOLVED' || report.status === 'DISMISSED') {
      throw new ConflictException({
        code: 'REPORT_ALREADY_RESOLVED',
        message: 'This moderation report has already been resolved',
      });
    }

    const expiresAt = dto.suspendDurationHours
      ? new Date(Date.now() + dto.suspendDurationHours * 3600 * 1000)
      : null;

    const [action] = await adminDb.transaction(async (tx) => {
      const updatedReports = await tx
        .update(moderationReports)
        .set({
          status: dto.actionType === 'DISMISS' ? 'DISMISSED' : 'RESOLVED',
          assignedAdminId: adminUserId,
          resolvedAt: new Date(),
        })
        .where(
          and(
            eq(moderationReports.id, reportId),
            inArray(moderationReports.status, ['OPEN', 'IN_REVIEW']),
          ),
        )
        .returning({ id: moderationReports.id });

      if (updatedReports.length === 0) {
        throw new ConflictException({
          code: 'REPORT_ALREADY_RESOLVED',
          message: 'This moderation report has already been resolved',
        });
      }

      const [insertedAction] = await tx
        .insert(moderationActions)
        .values({
          reportId,
          adminUserId,
          targetType: report.targetType,
          targetId: report.targetId,
          actionType: dto.actionType,
          reason: dto.reason,
          expiresAt,
        })
        .returning();

      return [insertedAction];
    });

    await this.dispatchSideEffects({
      action,
      targetType: report.targetType as ModerationTargetType,
      targetId: report.targetId,
      targetOwnerId: report.targetOwnerId,
      actionType: dto.actionType,
      reason: dto.reason,
      severityPoints: dto.severityPoints,
      expiresAt,
      correlationId: meta?.correlationId,
    });

    await this.audit.record({
      adminUserId,
      action: `MODERATION_${dto.actionType}`,
      targetType: report.targetType,
      targetId: report.targetId,
      beforeState: { reportId, status: report.status },
      afterState: { actionType: dto.actionType, reason: dto.reason },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return {
      id: action.id,
      reportId: action.reportId,
      adminUserId: action.adminUserId,
      targetType: action.targetType as ModerationTargetType,
      targetId: action.targetId,
      actionType: action.actionType as ModerationActionType,
      reason: action.reason,
      expiresAt: action.expiresAt ? action.expiresAt.toISOString() : null,
      createdAt: action.createdAt.toISOString(),
    };
  }

  async applyDirectAction(
    actor: AdminAccessContext,
    rawBody: unknown,
    meta?: { ipAddress?: string; userAgent?: string; correlationId?: string },
  ): Promise<ModerationActionDto> {
    const dto = parseWithSchema(directModerationActionSchema, rawBody);
    this.assertActionPermission(actor, dto.actionType);
    const adminUserId = actor.admin.id;
    const expiresAt = dto.suspendDurationHours
      ? new Date(Date.now() + dto.suspendDurationHours * 3600 * 1000)
      : null;

    const [action] = await adminDb
      .insert(moderationActions)
      .values({
        reportId: null,
        adminUserId,
        targetType: dto.targetType,
        targetId: dto.targetId,
        actionType: dto.actionType,
        reason: dto.reason,
        expiresAt,
      })
      .returning();

    await this.dispatchSideEffects({
      action,
      targetType: dto.targetType,
      targetId: dto.targetId,
      targetOwnerId: dto.targetOwnerId ?? (dto.targetType === 'USER' ? dto.targetId : null),
      actionType: dto.actionType,
      reason: dto.reason,
      severityPoints: dto.severityPoints,
      expiresAt,
      correlationId: meta?.correlationId,
    });

    await this.audit.record({
      adminUserId,
      action: `MODERATION_DIRECT_${dto.actionType}`,
      targetType: dto.targetType,
      targetId: dto.targetId,
      afterState: { actionType: dto.actionType, reason: dto.reason },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return {
      id: action.id,
      reportId: null,
      adminUserId: action.adminUserId,
      targetType: action.targetType as ModerationTargetType,
      targetId: action.targetId,
      actionType: action.actionType as ModerationActionType,
      reason: action.reason,
      expiresAt: action.expiresAt ? action.expiresAt.toISOString() : null,
      createdAt: action.createdAt.toISOString(),
    };
  }

  async listStrikes(userId?: string): Promise<UserStrikeDto[]> {
    const rows = await adminDb
      .select()
      .from(userStrikes)
      .where(userId ? eq(userStrikes.userId, userId) : undefined)
      .orderBy(desc(userStrikes.createdAt))
      .limit(200);

    return rows.map((s) => ({
      id: s.id,
      userId: s.userId,
      moderationActionId: s.moderationActionId,
      severityPoints: s.severityPoints,
      reason: s.reason,
      expiresAt: s.expiresAt ? s.expiresAt.toISOString() : null,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  private async dispatchSideEffects(params: {
    action: typeof moderationActions.$inferSelect;
    targetType: ModerationTargetType;
    targetId: string;
    targetOwnerId: string | null;
    actionType: ModerationActionType;
    reason: string;
    severityPoints: number;
    expiresAt: Date | null;
    correlationId?: string;
  }): Promise<void> {
    const ownerUserId =
      params.targetType === 'USER' ? params.targetId : params.targetOwnerId;

    // Issue strike if applicable and evaluate escalation thresholds
    let escalatedStatus: 'SUSPENDED' | 'BANNED' | null = null;
    if (
      ownerUserId &&
      (params.actionType === 'STRIKE_USER' ||
        params.actionType === 'REMOVE_VIDEO' ||
        params.actionType === 'SUSPEND_USER' ||
        params.actionType === 'BAN_USER')
    ) {
      await adminDb.insert(userStrikes).values({
        userId: ownerUserId,
        moderationActionId: params.action.id,
        severityPoints: params.severityPoints,
        reason: params.reason,
        expiresAt: new Date(Date.now() + 90 * 24 * 3600 * 1000),
      });

      const [sumRow] = await adminDb
        .select({ total: sql<number>`COALESCE(SUM(${userStrikes.severityPoints}), 0)` })
        .from(userStrikes)
        .where(
          and(
            eq(userStrikes.userId, ownerUserId),
            or(isNull(userStrikes.expiresAt), gt(userStrikes.expiresAt, new Date())),
          ),
        );

      const escalation = evaluateStrikeEscalation(Number(sumRow?.total ?? 0));
      if (escalation.recommendedStatus !== 'ACTIVE') {
        escalatedStatus = escalation.recommendedStatus;
      }
    }

    if (params.actionType === 'REMOVE_VIDEO' && params.targetType === 'VIDEO') {
      await this.rabbitmq.publishOrEnqueueOutbox(
        ROUTING_KEYS.MODERATION_VIDEO_REMOVED,
        {
          videoId: params.targetId,
          authorId: ownerUserId ?? '',
          reason: params.reason,
          moderationActionId: params.action.id,
          issuedStrike: Boolean(ownerUserId),
        },
        params.correlationId,
      );
    } else if (params.actionType === 'SHADOW_RESTRICT' && params.targetType === 'VIDEO') {
      await this.rabbitmq.publishOrEnqueueOutbox(
        ROUTING_KEYS.MODERATION_VIDEO_SHADOW_RESTRICTED,
        {
          videoId: params.targetId,
          reason: params.reason,
          moderationActionId: params.action.id,
        },
        params.correlationId,
      );
    } else if (params.actionType === 'MUTE_SOUND') {
      await this.rabbitmq.publishOrEnqueueOutbox(
        ROUTING_KEYS.MODERATION_SOUND_MUTED,
        {
          soundId: params.targetId,
          muted: true,
          reason: params.reason,
          moderationActionId: params.action.id,
        },
        params.correlationId,
      );
    }

    // Enforce side effects in core-social when resolving reported COMMENT or DM_MESSAGE (`AR-06`)
    if (params.targetType === 'COMMENT' && params.actionType !== 'DISMISS') {
      await this.rabbitmq.publishOrEnqueueOutbox(
        ROUTING_KEYS.MODERATION_COMMENT_REMOVED,
        {
          commentId: params.targetId,
          authorId: ownerUserId ?? undefined,
          reason: params.reason,
          moderationActionId: params.action.id,
        },
        params.correlationId,
      );
    } else if (params.targetType === 'DM_MESSAGE' && params.actionType !== 'DISMISS') {
      await this.rabbitmq.publishOrEnqueueOutbox(
        ROUTING_KEYS.MODERATION_MESSAGE_REMOVED,
        {
          messageId: params.targetId,
          senderId: ownerUserId ?? undefined,
          reason: params.reason,
          moderationActionId: params.action.id,
        },
        params.correlationId,
      );
    }

    if (
      ownerUserId &&
      (params.actionType === 'SUSPEND_USER' ||
        params.actionType === 'BAN_USER' ||
        escalatedStatus !== null)
    ) {
      const nextStatus =
        params.actionType === 'BAN_USER' || escalatedStatus === 'BANNED'
          ? 'BANNED'
          : 'SUSPENDED';
      await this.rabbitmq.publishOrEnqueueOutbox(
        ROUTING_KEYS.MODERATION_USER_SUSPENDED,
        {
          userId: ownerUserId,
          status: nextStatus,
          expiresAt: params.expiresAt?.toISOString(),
          reason: params.reason,
        },
        params.correlationId,
      );
    }
  }

  private assertActionPermission(
    actor: AdminAccessContext,
    actionType: ModerationActionType,
  ): void {
    const requiredMap: Partial<Record<ModerationActionType, PermissionCode>> = {
      REMOVE_VIDEO: PERMISSIONS.VIDEOS_CONTENT_REMOVE,
      SHADOW_RESTRICT: PERMISSIONS.VIDEOS_CONTENT_SHADOW_RESTRICT,
      SUSPEND_USER: PERMISSIONS.USERS_ACCOUNT_BAN,
      BAN_USER: PERMISSIONS.USERS_ACCOUNT_BAN,
      MUTE_SOUND: PERMISSIONS.SOUNDS_AUDIO_MUTE,
    };
    const required = requiredMap[actionType];
    if (!required) return;

    const granted = new Set<string>(actor.permissions ?? []);
    if (!hasPermission(granted, required, actor.admin.isSuperAdmin)) {
      throw new ForbiddenException({
        code: 'ADMIN_PERMISSION_DENIED',
        message: `Action "${actionType}" requires permission "${required}"`,
      });
    }
  }
}
