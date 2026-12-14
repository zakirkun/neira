import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller';
import { BaileysSessionManager } from './whatsapp/baileys-session.manager';
import { WhatsAppController } from './whatsapp/whatsapp.controller';

@Module({
  controllers: [HealthController, WhatsAppController],
  providers: [BaileysSessionManager],
})
export class AppModule {}
