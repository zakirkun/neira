import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class GatewayRedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor() {
    this.client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
    });
  }

  private async ensureConnected(): Promise<void> {
    if (this.client.status === 'wait') {
      await this.client.connect();
    }
  }

  async isJtiRevoked(jti: string): Promise<boolean> {
    await this.ensureConnected();
    const val = await this.client.get(`auth:revoked:${jti}`);
    return val === '1';
  }

  async incrementRateLimit(
    key: string,
    windowSec: number,
  ): Promise<{ count: number; ttlSec: number }> {
    await this.ensureConnected();
    const count = await this.client.incr(key);
    if (count === 1) {
      await this.client.expire(key, windowSec);
    }
    const ttl = await this.client.ttl(key);
    return { count, ttlSec: ttl > 0 ? ttl : windowSec };
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status !== 'wait' && this.client.status !== 'end') {
      await this.client.quit().catch(() => this.client.disconnect());
    }
  }
}
