import { Module, OnModuleInit } from '@nestjs/common';
import { createServiceLogger } from '@neira/common';
import { HealthController } from './health/health.controller';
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
  ],
})
export class AppModule implements OnModuleInit {
  private readonly logger = createServiceLogger('core-social-service');

  constructor(
    private readonly rabbitmq: RabbitMqService,
    private readonly videosService: VideosService,
    private readonly notificationsService: NotificationsService,
    private readonly adminContentService: AdminContentService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    try {
      await this.rabbitmq.subscribeMediaEvents({
        onCompleted: (payload) => this.videosService.handleTranscodeCompleted(payload),
        onFailed: (payload) => this.videosService.handleTranscodeFailed(payload),
      });
      await this.rabbitmq.subscribeEngagementEvents({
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
      await this.rabbitmq.subscribeModerationEvents({
        onVideoRemoved: (p) => this.adminContentService.applyVideoRemoved(p),
        onVideoShadowRestricted: (p) => this.adminContentService.applyVideoShadowRestricted(p),
        onUserSuspended: (p) => this.adminContentService.applyUserStatusChange(p),
        onSoundMuted: (p) => this.adminContentService.applySoundMuted(p),
      });
    } catch (err) {
      this.logger.warn({ err }, 'RabbitMQ event subscriptions deferred (broker unavailable)');
    }
  }
}
