import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, count, desc, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import {
  ROUTING_KEYS,
  type AdminDashboardOverviewDto,
  type MediaTranscodeCompletedPayload,
  type MediaTranscodeFailedPayload,
  type MediaTranscodeRequestedPayload,
  type MediaTranscodeStartedPayload,
  type TranscodeJobDto,
} from '@neira/contracts';
import { adminDb } from '../db/client';
import {
  adminUsers,
  menus,
  moderationReports,
  roles,
  transcodeJobs,
  userStrikes,
} from '../db/schema';
import { AdminRabbitMqService } from '../common/admin-rabbitmq.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class OpsService {
  constructor(
    private readonly rabbitmq: AdminRabbitMqService,
    private readonly audit: AuditService,
  ) {}

  async getOverview(): Promise<AdminDashboardOverviewDto> {
    const [
      openReports,
      urgentReports,
      failedJobs,
      queuedJobs,
      strikesTotal,
      rolesTotal,
      menusTotal,
      staffTotal,
      recentAuditLogs,
    ] = await Promise.all([
      adminDb
        .select({ value: count() })
        .from(moderationReports)
        .where(inArray(moderationReports.status, ['OPEN', 'IN_REVIEW'])),
      adminDb
        .select({ value: count() })
        .from(moderationReports)
        .where(
          and(
            eq(moderationReports.priority, 'URGENT'),
            inArray(moderationReports.status, ['OPEN', 'IN_REVIEW']),
          ),
        ),
      adminDb
        .select({ value: count() })
        .from(transcodeJobs)
        .where(eq(transcodeJobs.status, 'FAILED')),
      adminDb
        .select({ value: count() })
        .from(transcodeJobs)
        .where(eq(transcodeJobs.status, 'QUEUED')),
      adminDb
        .select({ value: count() })
        .from(userStrikes)
        .where(or(isNull(userStrikes.expiresAt), gt(userStrikes.expiresAt, new Date()))),
      adminDb.select({ value: count() }).from(roles),
      adminDb.select({ value: count() }).from(menus),
      adminDb.select({ value: count() }).from(adminUsers),
      this.audit.list({ limit: 8 }),
    ]);

    return {
      openReportsCount: Number(openReports[0]?.value ?? 0),
      urgentReportsCount: Number(urgentReports[0]?.value ?? 0),
      failedTranscodeJobsCount: Number(failedJobs[0]?.value ?? 0),
      queuedTranscodeJobsCount: Number(queuedJobs[0]?.value ?? 0),
      activeStrikesCount: Number(strikesTotal[0]?.value ?? 0),
      totalRolesCount: Number(rolesTotal[0]?.value ?? 0),
      totalMenusCount: Number(menusTotal[0]?.value ?? 0),
      totalStaffCount: Number(staffTotal[0]?.value ?? 0),
      recentAuditLogs,
    };
  }

  async listTranscodeJobs(status?: string): Promise<TranscodeJobDto[]> {
    const rows = await adminDb
      .select()
      .from(transcodeJobs)
      .where(
        status && status !== 'ALL' ? eq(transcodeJobs.status, status.toUpperCase()) : undefined,
      )
      .orderBy(desc(transcodeJobs.createdAt))
      .limit(150);

    return rows.map((j) => ({
      id: j.id,
      videoId: j.videoId,
      rawObjectKey: j.rawObjectKey,
      status: j.status as TranscodeJobDto['status'],
      attemptCount: j.attemptCount,
      durationMs: j.durationMs,
      outputProfiles: j.outputProfiles ?? null,
      errorMessage: j.errorMessage,
      startedAt: j.startedAt ? j.startedAt.toISOString() : null,
      completedAt: j.completedAt ? j.completedAt.toISOString() : null,
      createdAt: j.createdAt.toISOString(),
    }));
  }

  async retryTranscodeJob(
    adminUserId: string,
    videoId: string,
    meta?: { ipAddress?: string; userAgent?: string; correlationId?: string },
  ): Promise<TranscodeJobDto> {
    const [job] = await adminDb
      .select()
      .from(transcodeJobs)
      .where(eq(transcodeJobs.videoId, videoId))
      .limit(1);

    if (!job) {
      throw new NotFoundException({
        code: 'TRANSCODE_JOB_NOT_FOUND',
        message: 'Transcode job not found for this video ID',
      });
    }

    if (job.status === 'COMPLETED' || job.status === 'PROCESSING') {
      throw new ConflictException({
        code: 'TRANSCODE_JOB_NOT_RETRYABLE',
        message: `Cannot retry transcode job while in ${job.status} state`,
      });
    }

    const [updated] = await adminDb
      .update(transcodeJobs)
      .set({
        status: 'QUEUED',
        attemptCount: job.attemptCount + 1,
        errorMessage: null,
        completedAt: null,
      })
      .where(eq(transcodeJobs.id, job.id))
      .returning();

    // Extract authorId from raw/{authorId}/{videoId}/source.* when present
    const keyParts = updated.rawObjectKey.split('/');
    const parsedAuthorId =
      keyParts.length >= 4 && keyParts[0] === 'raw' ? keyParts[1] : '';

    await this.rabbitmq.publishOrEnqueueOutbox(
      ROUTING_KEYS.MEDIA_TRANSCODE_RETRY,
      {
        videoId: updated.videoId,
        authorId: parsedAuthorId,
        rawObjectKey: updated.rawObjectKey,
        extractOriginalSound: true,
        generateDownloadMp4: true,
      },
      meta?.correlationId,
    );

    await this.audit.record({
      adminUserId,
      action: 'OPS_TRANSCODE_RETRIED',
      targetType: 'VIDEO',
      targetId: videoId,
      beforeState: { status: job.status, attemptCount: job.attemptCount },
      afterState: { status: updated.status, attemptCount: updated.attemptCount },
      ipAddress: meta?.ipAddress,
      userAgent: meta?.userAgent,
    });

    return {
      id: updated.id,
      videoId: updated.videoId,
      rawObjectKey: updated.rawObjectKey,
      status: updated.status as TranscodeJobDto['status'],
      attemptCount: updated.attemptCount,
      durationMs: updated.durationMs,
      outputProfiles: updated.outputProfiles ?? null,
      errorMessage: updated.errorMessage,
      startedAt: updated.startedAt ? updated.startedAt.toISOString() : null,
      completedAt: updated.completedAt ? updated.completedAt.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
    };
  }

  async recordTranscodeRequested(p: MediaTranscodeRequestedPayload): Promise<void> {
    await adminDb
      .insert(transcodeJobs)
      .values({
        videoId: p.videoId,
        rawObjectKey: p.rawObjectKey,
        status: 'QUEUED',
        attemptCount: 1,
      })
      .onConflictDoUpdate({
        target: transcodeJobs.videoId,
        set: { status: 'QUEUED', rawObjectKey: p.rawObjectKey, errorMessage: null },
      });
  }

  async recordTranscodeStarted(p: MediaTranscodeStartedPayload): Promise<void> {
    await adminDb
      .update(transcodeJobs)
      .set({ status: 'PROCESSING', attemptCount: p.attempt, startedAt: new Date() })
      .where(eq(transcodeJobs.videoId, p.videoId));
  }

  async recordTranscodeCompleted(p: MediaTranscodeCompletedPayload): Promise<void> {
    await adminDb
      .update(transcodeJobs)
      .set({
        status: 'COMPLETED',
        durationMs: p.durationMs,
        outputProfiles: { profiles: p.profiles },
        errorMessage: null,
        completedAt: new Date(),
      })
      .where(eq(transcodeJobs.videoId, p.videoId));
  }

  async recordTranscodeFailed(p: MediaTranscodeFailedPayload): Promise<void> {
    await adminDb
      .update(transcodeJobs)
      .set({
        status: 'FAILED',
        attemptCount: p.attempt,
        errorMessage: `${p.errorCode}: ${p.errorMessage}`,
        completedAt: new Date(),
      })
      .where(eq(transcodeJobs.videoId, p.videoId));
  }
}
