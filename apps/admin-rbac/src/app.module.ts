import { Module, OnModuleInit } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { createServiceLogger } from '@neira/common';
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
  private readonly logger = createServiceLogger('admin-rbac-service');

  constructor(
    private readonly rabbitmq: AdminRabbitMqService,
    private readonly opsService: OpsService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    try {
      await this.rabbitmq.subscribeOpsEvents({
        onTranscodeRequested: (p) => this.opsService.recordTranscodeRequested(p),
        onTranscodeStarted: (p) => this.opsService.recordTranscodeStarted(p),
        onTranscodeCompleted: (p) => this.opsService.recordTranscodeCompleted(p),
        onTranscodeFailed: (p) => this.opsService.recordTranscodeFailed(p),
      });
    } catch (err) {
      this.logger.warn({ err }, 'Admin RabbitMQ ops subscription deferred (broker unavailable)');
    }
  }
}
