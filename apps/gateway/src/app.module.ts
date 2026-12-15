import { Module } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { HealthController } from './health/health.controller';
import { GatewayMetricsService } from './metrics/metrics.service';
import { MetricsInterceptor } from './metrics/metrics.interceptor';
import { MetricsController } from './metrics/metrics.controller';
import { RealtimeGateway } from './ws/realtime.gateway';
import { GatewayRedisService } from './common/redis.service';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { AdminInternalGuard } from './auth/admin-internal.guard';
import { AdminGatewayRbacGuard } from './auth/admin-gateway-rbac.guard';
import { ClientBootTokenGuard } from './auth/client-boot-token.guard';
import { DeviceTokenService } from './auth/device-token.service';
import { RateLimitGuard } from './rate-limit/rate-limit.guard';
import { DownstreamClientService } from './proxy/downstream-client.service';
import { AuthGatewayController } from './routes/auth.controller';
import { UsersGatewayController } from './routes/users.controller';
import { ContactsGatewayController } from './routes/contacts.controller';
import { AdminWhatsAppGatewayController } from './routes/admin-whatsapp.controller';
import { AdminOpsGatewayController } from './routes/admin-ops.controller';
import { VideosFeedGatewayController } from './routes/videos-feed.controller';
import { SoundsGatewayController } from './routes/sounds.controller';
import { EngagementGatewayController } from './routes/engagement.controller';
import { DiscoveryGatewayController } from './routes/discovery.controller';
import { NotificationsGatewayController } from './routes/notifications.controller';
import { PlacesGatewayController } from './routes/places.controller';
import { DmGatewayController } from './routes/dm.controller';
import { MediaProxyService } from './media/media-proxy.service';
import {
  MediaProxyController,
  MediaUploadProxyController,
} from './media/media-proxy.controller';

@Module({
  controllers: [
    HealthController,
    MetricsController,
    AuthGatewayController,
    UsersGatewayController,
    ContactsGatewayController,
    AdminWhatsAppGatewayController,
    AdminOpsGatewayController,
    VideosFeedGatewayController,
    SoundsGatewayController,
    EngagementGatewayController,
    DiscoveryGatewayController,
    NotificationsGatewayController,
    PlacesGatewayController,
    DmGatewayController,
    MediaProxyController,
    MediaUploadProxyController,
  ],
  providers: [
    GatewayRedisService,
    GatewayMetricsService,
    DownstreamClientService,
    MediaProxyService,
    RealtimeGateway,
    AdminInternalGuard,
    AdminGatewayRbacGuard,
    DeviceTokenService,
    ClientBootTokenGuard,
    {
      provide: APP_INTERCEPTOR,
      useClass: MetricsInterceptor,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
  ],
})
export class AppModule {}
