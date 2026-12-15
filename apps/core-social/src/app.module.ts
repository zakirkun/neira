import { Module, OnModuleInit } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HealthController } from './health/health.controller';
import { AccessControlService } from './common/access-control.service';
import { InternalServiceGuard } from './common/internal-service.guard';
import { RedisService } from './common/redis.service';
import { StorageService } from './common/storage.service';
import { RabbitMqService } from './common/rabbitmq.service';
import { AuthService } from './auth/auth.service';
import { OtpService } from './auth/otp.service';
import { CaptchaService } from './auth/captcha.service';
import { SecurityService } from './auth/security.service';
import { AuthController } from './auth/auth.controller';
import { UsersService } from './users/users.service';
import { ContactsService } from './users/contacts.service';
import { UsersController } from './users/users.controller';
import { VideosService } from './videos/videos.service';
import { VideosController } from './videos/videos.controller';
import { SoundsService } from './sounds/sounds.service';
import { SoundsController } from './sounds/sounds.controller';
import { CounterSyncService } from './engagement/counter-sync.service';
import { EngagementService } from './engagement/engagement.service';
import { EngagementController } from './engagement/engagement.controller';
import { SearchService } from './search/search.service';
import { SearchController } from './search/search.controller';
import { NotificationsService } from './notifications/notifications.service';
import { NotificationsController } from './notifications/notifications.controller';
import { PlacesService } from './places/places.service';
import { PlacesController } from './places/places.controller';
import { DmService } from './dm/dm.service';
import { DmController } from './dm/dm.controller';
import { AdminContentService } from './admin/admin-content.service';
import { AdminContentController } from './admin/admin-content.controller';

@Module({
  controllers: [
    HealthController,
    AuthController,
    UsersController,
    VideosController,
    SoundsController,
    EngagementController,
    SearchController,
    NotificationsController,
    PlacesController,
    DmController,
    AdminContentController,
  ],
  providers: [
    AccessControlService,
    RedisService,
    StorageService,
    RabbitMqService,
    AuthService,
    OtpService,
    CaptchaService,
    SecurityService,
    UsersService,
    ContactsService,
    VideosService,
    SoundsService,
    CounterSyncService,
    EngagementService,
    SearchService,
    NotificationsService,
    PlacesService,
    DmService,
    AdminContentService,
    {
      provide: APP_GUARD,
      useClass: InternalServiceGuard,
    },
  ],
})
export class AppModule implements OnModuleInit {
  constructor(
    private readonly rabbitmq: RabbitMqService,
    private readonly videosService: VideosService,
    private readonly notificationsService: NotificationsService,
    private readonly adminContentService: AdminContentService,
    private readonly engagementService: EngagementService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;

    this.rabbitmq.registerMediaEvents({
      onCompleted: (payload) => this.videosService.handleTranscodeCompleted(payload),
      onFailed: (payload) => this.videosService.handleTranscodeFailed(payload),
    });
    this.rabbitmq.registerEngagementEvents({
      onVideoLiked: (payload) =>
        this.notificationsService.create({
          recipientId: payload.authorId,
          actorId: payload.actorId,
          type: 'LIKE',
          entityType: 'VIDEO',
          entityId: payload.videoId,
        }),
      onRemixCreated: (payload) =>
        this.notificationsService.create({
          recipientId: payload.parentAuthorId,
          actorId: payload.actorId,
          type: payload.remixType,
          entityType: 'VIDEO',
          entityId: payload.videoId,
        }),
    });
    this.rabbitmq.registerModerationEvents({
      onVideoRemoved: (p) => this.adminContentService.applyVideoRemoved(p),
      onVideoShadowRestricted: (p) => this.adminContentService.applyVideoShadowRestricted(p),
      onUserSuspended: (p) => this.adminContentService.applyUserStatusChange(p),
      onSoundMuted: (p) => this.adminContentService.applySoundMuted(p),
      onCommentRemoved: (p) => this.adminContentService.applyCommentRemoved(p),
      onMessageRemoved: (p) => this.adminContentService.applyMessageRemoved(p),
    });
    this.rabbitmq.registerTelemetryEvents({
      onWatchRecorded: async (p) => {
        await this.engagementService.ingestWatchBatch(p.viewerId ?? undefined, {
          events: p.events.map((e) => ({
            videoId: e.videoId,
            watchDurationMs: e.watchDurationMs,
            completionRatio: e.completionRatio,
            didLoop: Boolean(e.replayed),
            didSkipFast: Boolean(e.skippedFast),
            sourceFeed: 'FOR_YOU',
          })),
        });
      },
    });
    this.rabbitmq.registerOfflineDmEvents({
      onOfflineDm: (p) => this.notificationsService.handleOfflineDmNotification(p),
    });

    await this.rabbitmq.startRegisteredSubscriptions();
  }
}
