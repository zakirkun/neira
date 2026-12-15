import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { buildLivenessPayload, runReadinessChecks } from '@neira/common';
import { socialDbPool } from '../db/client';
import { PublicInternal } from '../common/internal-service.guard';
import { RabbitMqService } from '../common/rabbitmq.service';
import { RedisService } from '../common/redis.service';
import { StorageService } from '../common/storage.service';

@PublicInternal()
@Controller('health')
export class HealthController {
  constructor(
    private readonly redis: RedisService,
    private readonly storage: StorageService,
    private readonly rabbitmq: RabbitMqService,
  ) {}

  @Get('live')
  getLive() {
    return buildLivenessPayload('core-social-service');
  }

  @Get('ready')
  async getReady(@Res() res: Response) {
    const result = await runReadinessChecks('core-social-service', {
      postgres: async () => {
        await socialDbPool.query('SELECT 1');
        return { status: 'up' };
      },
      redis: async () => {
        const pong = await this.redis.ping();
        return { status: pong === 'PONG' ? 'up' : 'down' };
      },
      minio: async () => {
        const ok = await this.storage.checkHealth();
        return { status: ok ? 'up' : 'down' };
      },
      rabbitmq: async () => {
        const ok = await this.rabbitmq.checkHealth();
        return { status: ok ? 'up' : 'down' };
      },
    });

    res.status(result.statusCode).json(result.payload);
  }
}
