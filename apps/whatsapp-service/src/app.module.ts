import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { HealthController } from './health/health.controller';
import { InternalServiceGuard } from './common/internal-service.guard';
import { BaileysSessionManager } from './whatsapp/baileys-session.manager';
import { WhatsAppController } from './whatsapp/whatsapp.controller';

@Module({
  controllers: [HealthController, WhatsAppController],
  providers: [
    BaileysSessionManager,
    {
      provide: APP_GUARD,
      useClass: InternalServiceGuard,
    },
  ],
})
export class AppModule {}
