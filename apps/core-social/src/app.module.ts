import { Module, OnModuleInit } from '@nestjs/common';
import { createServiceLogger } from '@neira/common';
import { HealthController } from './health/health.controller';
import { RedisService } from './common/redis.service';
import { StorageService } from './common/storage.service';
import { RabbitMqService } from './common/rabbitmq.service';
import { AuthService } from './auth/auth.service';
import { AuthController } from './auth/auth.controller';
import { UsersService } from './users/users.service';
import { UsersController } from './users/users.controller';
import { VideosService } from './videos/videos.service';
import { VideosController } from './videos/videos.controller';

@Module({
  controllers: [HealthController, AuthController, UsersController, VideosController],
  providers: [
    RedisService,
    StorageService,
    RabbitMqService,
    AuthService,
    UsersService,
    VideosService,
  ],
})
export class AppModule implements OnModuleInit {
  private readonly logger = createServiceLogger('core-social-service');

  constructor(
    private readonly rabbitmq: RabbitMqService,
    private readonly videosService: VideosService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    try {
      await this.rabbitmq.subscribeMediaEvents({
        onCompleted: (payload) => this.videosService.handleTranscodeCompleted(payload),
        onFailed: (payload) => this.videosService.handleTranscodeFailed(payload),
      });
    } catch (err) {
      this.logger.warn({ err }, 'RabbitMQ media event subscription deferred (broker unavailable)');
    }
  }
}
