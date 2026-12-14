import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import Redis from 'ioredis';
import { buildLivenessPayload, runReadinessChecks } from '@neira/common';
import { Public } from '../auth/auth.decorators';

@Public()
@Controller('health')
export class HealthController {
  private readonly redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
  private readonly coreSocialUrl = process.env.CORE_SOCIAL_URL ?? 'http://localhost:3001';
  private readonly adminRbacUrl = process.env.ADMIN_RBAC_URL ?? 'http://localhost:3002';

  @Get('live')
  getLive() {
    return buildLivenessPayload('gateway-service');
  }

  @Get('ready')
  async getReady(@Res() res: Response) {
    const result = await runReadinessChecks('gateway-service', {
      redis: async () => {
        const client = new Redis(this.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
        try {
          await client.connect();
          const pong = await client.ping();
          return { status: pong === 'PONG' ? 'up' : 'down' };
        } finally {
          client.disconnect();
        }
      },
      coreSocial: async () => {
        const response = await fetch(`${this.coreSocialUrl}/health/live`, {
          signal: AbortSignal.timeout(2000),
        });
        return { status: response.ok ? 'up' : 'down' };
      },
      adminRbac: async () => {
        const response = await fetch(`${this.adminRbacUrl}/health/live`, {
          signal: AbortSignal.timeout(2000),
        });
        return { status: response.ok ? 'up' : 'down' };
      },
    });

    res.status(result.statusCode).json(result.payload);
  }
}
