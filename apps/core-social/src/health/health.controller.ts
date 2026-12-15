import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import Redis from 'ioredis';
import { S3Client, HeadBucketCommand } from '@aws-sdk/client-s3';
import { buildLivenessPayload, runReadinessChecks } from '@neira/common';
import { MINIO_BUCKETS } from '@neira/contracts';
import { socialDbPool } from '../db/client';
import { PublicInternal } from '../common/internal-service.guard';

@PublicInternal()
@Controller('health')
export class HealthController {
  private readonly redisUrl = process.env.REDIS_URL ?? 'redis://localhost:6379';
  private readonly s3 = new S3Client({
    endpoint: `http://${process.env.MINIO_ENDPOINT ?? 'localhost'}:${process.env.MINIO_PORT ?? 9000}`,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.MINIO_ACCESS_KEY ?? 'neira_minio_access',
      secretAccessKey: process.env.MINIO_SECRET_KEY ?? 'neira_minio_secret_key',
    },
  });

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
        const client = new Redis(this.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
        try {
          await client.connect();
          const pong = await client.ping();
          return { status: pong === 'PONG' ? 'up' : 'down' };
        } finally {
          client.disconnect();
        }
      },
      minio: async () => {
        await this.s3.send(new HeadBucketCommand({ Bucket: MINIO_BUCKETS.MEDIA }));
        return { status: 'up' };
      },
    });

    res.status(result.statusCode).json(result.payload);
  }
}
