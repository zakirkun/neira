import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { WS_FANOUT_CHANNEL } from '../ws/ws-auth.util';

export interface WsFanoutMessage {
  targetUserId: string;
  event: string;
  data: unknown;
}

@Injectable()
export class GatewayRedisService implements OnModuleDestroy {
  private readonly client: Redis;
  private subscriber?: Redis;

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

  async get(key: string): Promise<string | null> {
    await this.ensureConnected();
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSec: number): Promise<void> {
    await this.ensureConnected();
    await this.client.set(key, value, 'EX', Math.max(1, Math.floor(ttlSec)));
  }

  async setNx(key: string, value: string, ttlSec: number): Promise<boolean> {
    await this.ensureConnected();
    const res = await this.client.set(key, value, 'EX', Math.max(1, Math.floor(ttlSec)), 'NX');
    return res === 'OK';
  }

  async del(key: string): Promise<void> {
    await this.ensureConnected();
    await this.client.del(key);
  }

  async ttl(key: string): Promise<number> {
    await this.ensureConnected();
    return this.client.ttl(key);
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

  async markSocketOnline(userId: string, socketId: string): Promise<void> {
    await this.ensureConnected();
    const key = `ws:online:${userId}`;
    await this.client.sadd(key, socketId);
    await this.client.expire(key, 120);
  }

  async markSocketOffline(userId: string, socketId: string): Promise<void> {
    await this.ensureConnected();
    await this.client.srem(`ws:online:${userId}`, socketId);
  }

  async publishWsFanout(msg: WsFanoutMessage): Promise<void> {
    await this.ensureConnected();
    await this.client.publish(WS_FANOUT_CHANNEL, JSON.stringify(msg));
  }

  async subscribeWsFanout(onMessage: (msg: WsFanoutMessage) => void): Promise<void> {
    if (process.env.DISABLE_REDIS_PUBSUB === 'true' || process.env.NODE_ENV === 'test') return;
    this.subscriber = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
    await this.subscriber.connect();
    await this.subscriber.subscribe(WS_FANOUT_CHANNEL);
    this.subscriber.on('message', (channel, payload) => {
      if (channel !== WS_FANOUT_CHANNEL) return;
      try {
        onMessage(JSON.parse(payload) as WsFanoutMessage);
      } catch {
        // Ignore malformed fan-out payload
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (this.subscriber && this.subscriber.status !== 'end') {
      await this.subscriber.quit().catch(() => this.subscriber?.disconnect());
    }
    if (this.client.status !== 'wait' && this.client.status !== 'end') {
      await this.client.quit().catch(() => this.client.disconnect());
    }
  }
}
