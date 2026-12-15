import { Module, OnModuleInit } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HealthController } from './health/health.controller';
import { AdminRedisService } from './common/admin-redis.service';
import { AdminRabbitMqService } from './common/admin-rabbitmq.service';
import { AuditService } from './audit/audit.service';
import { AdminAuthService } from './rbac/admin-auth.service';
import { RbacService } from './rbac/rbac.service';
import { AdminRbacGuard } from './rbac/admin-auth.guard';
import { ModerationService } from './moderation/moderation.service';
import { OpsService } from './ops/ops.service';
import { AdminRbacController } from './admin.controller';

@Module({
  controllers: [HealthController, AdminRbacController],
  providers: [
    AdminRedisService,
    AdminRabbitMqService,
    AuditService,
    AdminAuthService,
    RbacService,
    ModerationService,
    OpsService,
    {
      provide: APP_GUARD,
      useClass: AdminRbacGuard,
    },
  ],
})
export class AppModule implements OnModuleInit {
  constructor(
    private readonly rabbitmq: AdminRabbitMqService,
    private readonly opsService: OpsService,
    private readonly moderationService: ModerationService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    this.rabbitmq.registerOpsEvents({
      onTranscodeRequested: (p) => this.opsService.recordTranscodeRequested(p),
      onTranscodeStarted: (p) => this.opsService.recordTranscodeStarted(p),
      onTranscodeCompleted: (p) => this.opsService.recordTranscodeCompleted(p),
      onTranscodeFailed: (p) => this.opsService.recordTranscodeFailed(p),
      onReportCreated: (p) => this.moderationService.ingestReportCreatedEvent(p),
    });
    await this.rabbitmq.startRegisteredSubscriptions();
  }
}
