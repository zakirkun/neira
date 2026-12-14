import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor() {
    this.client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
    });
  }

  private async ensureConnected(): Promise<void> {
    if (this.client.status === 'wait') {
      await this.client.connect();
    }
  }

  async get(key: string): Promise<string | null> {
    await this.ensureConnected();
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSec?: number): Promise<void> {
    await this.ensureConnected();
    if (ttlSec && ttlSec > 0) {
      await this.client.set(key, value, 'EX', ttlSec);
    } else {
      await this.client.set(key, value);
    }
  }

  async del(key: string): Promise<void> {
    await this.ensureConnected();
    await this.client.del(key);
  }

  async hincrby(key: string, field: string, increment: number): Promise<number> {
    await this.ensureConnected();
    return this.client.hincrby(key, field, increment);
  }

  async hgetall(key: string): Promise<Record<string, string>> {
    await this.ensureConnected();
    return this.client.hgetall(key);
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0;
    await this.ensureConnected();
    return this.client.sadd(key, ...members);
  }

  async spop(key: string, count: number): Promise<string[]> {
    await this.ensureConnected();
    const res = await this.client.spop(key, count);
    if (!res) return [];
    return Array.isArray(res) ? res : [res];
  }

  async expire(key: string, ttlSec: number): Promise<void> {
    await this.ensureConnected();
    await this.client.expire(key, ttlSec);
  }

  async revokeJti(jti: string, remainingTtlSec: number): Promise<void> {
    const ttl = Math.max(1, Math.ceil(remainingTtlSec));
    await this.set(`auth:revoked:${jti}`, '1', ttl);
  }

  async isJtiRevoked(jti: string): Promise<boolean> {
    const val = await this.get(`auth:revoked:${jti}`);
    return val === '1';
  }

  async ping(): Promise<string> {
    await this.ensureConnected();
    return this.client.ping();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status !== 'wait' && this.client.status !== 'end') {
      await this.client.quit().catch(() => this.client.disconnect());
    }
  }
}
