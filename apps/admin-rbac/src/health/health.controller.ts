import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import Redis from 'ioredis';
import { buildLivenessPayload, runReadinessChecks } from '@neira/common';
import { adminDbPool } from '../db/client';
import { PublicAdmin } from '../rbac/admin-auth.guard';

@PublicAdmin()
@Controller('health')
export class HealthController {
  private readonly redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';

  @Get('live')
  getLive() {
    return buildLivenessPayload('admin-rbac-service');
  }

  @Get('ready')
  async getReady(@Res() res: Response) {
    const result = await runReadinessChecks('admin-rbac-service', {
      postgres: async () => {
        await adminDbPool.query('SELECT 1');
        return { status: 'up' };
      },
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
    });

    res.status(result.statusCode).json(result.payload);
  }
}
