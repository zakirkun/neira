import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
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
  ready(@Res() res: Response) {
    const sessions = this.manager.listSessions();
    const connectedCount = sessions.filter((s) => s.status === 'CONNECTED').length;
    const requireConnected = process.env.WA_REQUIRE_CONNECTED_FOR_READY === 'true';
    const isDegraded = connectedCount === 0;
    const statusCode = requireConnected && isDegraded ? 503 : 200;

    res.status(statusCode).json({
      ...buildLivenessPayload('whatsapp-service'),
      status: isDegraded ? 'degraded' : 'ok',
      connectedSessions: connectedCount,
      totalSessions: sessions.length,
      dependencies: {
        baileys: {
          status: isDegraded ? ('degraded' as const) : ('up' as const),
          message: `${connectedCount}/${sessions.length} session(s) connected`,
        },
      },
    });
  }
}
