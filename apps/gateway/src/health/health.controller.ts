import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { buildLivenessPayload, runReadinessChecks } from '@neira/common';
import { Public } from '../auth/auth.decorators';
import { GatewayRedisService } from '../common/redis.service';
import { MediaProxyService } from '../media/media-proxy.service';

@Public()
@Controller('health')
export class HealthController {
  private readonly coreSocialUrl = (process.env.CORE_SOCIAL_URL ?? 'http://localhost:3001').replace(
    /\/$/,
    '',
  );
  private readonly adminRbacUrl = (process.env.ADMIN_RBAC_URL ?? 'http://localhost:3002').replace(
    /\/$/,
    '',
  );
  private readonly whatsappUrl = (
    process.env.WHATSAPP_SERVICE_URL ?? 'http://localhost:3003'
  ).replace(/\/$/, '');

  constructor(
    private readonly redis: GatewayRedisService,
    private readonly mediaProxy: MediaProxyService,
  ) {}

  @Get('live')
  getLive() {
    return buildLivenessPayload('gateway-service');
  }

  @Get('ready')
  async getReady(@Res() res: Response) {
    const result = await runReadinessChecks('gateway-service', {
      redis: async () => {
        const pong = await this.redis.ping();
        return { status: pong === 'PONG' ? 'up' : 'down' };
      },
      minio: async () => {
        const ok = await this.mediaProxy.checkStorageHealth();
        return { status: ok ? 'up' : 'down' };
      },
      coreSocial: async () => {
        const response = await fetch(`${this.coreSocialUrl}/health/ready`, {
          signal: AbortSignal.timeout(2500),
        });
        return { status: response.ok ? 'up' : 'down' };
      },
      adminRbac: async () => {
        const response = await fetch(`${this.adminRbacUrl}/health/ready`, {
          signal: AbortSignal.timeout(2500),
        });
        return { status: response.ok ? 'up' : 'down' };
      },
      whatsapp: async () => {
        const response = await fetch(`${this.whatsappUrl}/health/live`, {
          signal: AbortSignal.timeout(2500),
        });
        return { status: response.ok ? 'up' : 'down' };
      },
    });

    res.status(result.statusCode).json(result.payload);
  }
}
