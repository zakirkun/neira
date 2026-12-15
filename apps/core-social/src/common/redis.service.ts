import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { WS_FANOUT_CHANNEL, type WsFanoutMessage } from '@neira/contracts';

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor() {
    this.client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
    });
    this.client.on('error', () => undefined);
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
      await this.client.set(key, value, 'EX', Math.max(1, Math.floor(ttlSec)));
    } else {
      await this.client.set(key, value);
    }
  }

  async del(key: string): Promise<void> {
    await this.ensureConnected();
    await this.client.del(key);
  }

  async ttl(key: string): Promise<number> {
    await this.ensureConnected();
    return this.client.ttl(key);
  }

  async incrWithTtl(key: string, ttlSec: number): Promise<number> {
    await this.ensureConnected();
    const script = `
      local c = redis.call('INCR', KEYS[1])
      if c == 1 or redis.call('TTL', KEYS[1]) < 0 then
        redis.call('EXPIRE', KEYS[1], ARGV[1])
      end
      return c
    `;
    const res = await this.client.eval(script, 1, key, String(Math.max(1, Math.floor(ttlSec))));
    return Number(res);
  }

  async getDel(key: string): Promise<string | null> {
    await this.ensureConnected();
    return this.client.getdel(key);
  }

  async setNx(key: string, value: string, ttlSec: number): Promise<boolean> {
    await this.ensureConnected();
    const res = await this.client.set(key, value, 'EX', Math.max(1, Math.floor(ttlSec)), 'NX');
    return res === 'OK';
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

  async smembers(key: string): Promise<string[]> {
    await this.ensureConnected();
    return this.client.smembers(key);
  }

  async scard(key: string): Promise<number> {
    await this.ensureConnected();
    return this.client.scard(key);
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

  /**
   * Revokes all access JWTs issued before `timestampSec` for `userId` (checked by Gateway).
   */
  async revokeUserTokensBefore(
    userId: string,
    timestampSec = Math.floor(Date.now() / 1000),
    ttlSec = 1800,
  ): Promise<void> {
    await this.set(`auth:user-revoked-before:${userId}`, String(timestampSec), ttlSec);
  }

  async isUserOnline(userId: string): Promise<boolean> {
    const count = await this.scard(`ws:online:${userId}`).catch(() => 0);
    return count > 0;
  }

  async publishWsFanout(msg: WsFanoutMessage): Promise<void> {
    if (process.env.DISABLE_REDIS_PUBSUB === 'true' || process.env.NODE_ENV === 'test') {
      return;
    }
    await this.ensureConnected();
    await this.client.publish(WS_FANOUT_CHANNEL, JSON.stringify(msg));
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
