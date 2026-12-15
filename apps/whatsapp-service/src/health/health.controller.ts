import { Controller, Get } from '@nestjs/common';
import { buildLivenessPayload } from '@neira/common';
import { PublicInternal } from '../common/internal-service.guard';
import { BaileysSessionManager } from '../whatsapp/baileys-session.manager';

@PublicInternal()
@Controller('health')
export class HealthController {
  constructor(private readonly manager: BaileysSessionManager) {}

  @Get('live')
  live() {
    return buildLivenessPayload('whatsapp-service');
  }

  @Get('ready')
  ready() {
    const sessions = this.manager.listSessions();
    const connectedCount = sessions.filter((s) => s.status === 'CONNECTED').length;
    return {
      ...buildLivenessPayload('whatsapp-service'),
      dependencies: {
        baileys: {
          status: 'up' as const,
          message: `${connectedCount}/${sessions.length} session(s) connected`,
        },
      },
    };
  }
}
