import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { WS_FANOUT_CHANNEL, type WsFanoutMessage } from '@neira/contracts';
import { createServiceLogger } from '@neira/common';

export { WS_FANOUT_CHANNEL, type WsFanoutMessage };

const ATOMIC_RATE_LIMIT_LUA = `
local current = redis.call('INCR', KEYS[1])
if current == 1 or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return {current, ttl}
`;

const ATOMIC_REPLACE_DEVICE_TOKEN_LUA = `
local oldRaw = redis.call('GET', KEYS[1])
if oldRaw then
  local oldJti = string.match(oldRaw, '"jti"%s*:%s*"([^"]+)"')
  local oldExp = tonumber(string.match(oldRaw, '"expiresAt"%s*:%s*(%d+)'))
  if oldJti then
    local nowSec = tonumber(ARGV[3])
    local maxTtl = tonumber(ARGV[4])
    local rem = maxTtl
    if oldExp then
      rem = math.max(60, math.min(maxTtl, oldExp - nowSec + 30))
    end
    redis.call('SET', ARGV[5] .. oldJti, '1', 'EX', rem)
  end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[2]))
return oldRaw
`;

const MAX_LOCAL_FALLBACK_KEYS = 10_000;
const BASE_SUB_RECONNECT_MS = 2_000;
const MAX_SUB_RECONNECT_MS = 30_000;

@Injectable()
export class GatewayRedisService implements OnModuleDestroy {
  private readonly logger = createServiceLogger('gateway-service');
  private readonly client: Redis;
  private subscriber?: Redis;
  private subReconnectTimer?: ReturnType<typeof setTimeout>;
  private subReconnectAttempt = 0;
  private isShuttingDown = false;
  private readonly localFallbackBuckets = new Map<string, { count: number; resetAtMs: number }>();

  constructor() {
    this.client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
    });
    this.client.on('error', () => undefined);
  }

  private async ensureConnected(): Promise<void> {
    if (this.client.status === 'wait') {
      await this.client.connect();
    }
  }

  async ping(): Promise<string> {
    await this.ensureConnected();
    return this.client.ping();
  }

  async isJtiRevoked(jti: string): Promise<boolean> {
    await this.ensureConnected();
    const val = await this.client.get(`auth:revoked:${jti}`);
    return val === '1';
  }

  async getUserRevokedBefore(userId: string): Promise<number | null> {
    await this.ensureConnected();
    const val = await this.client.get(`auth:user-revoked-before:${userId}`);
    if (!val) return null;
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : null;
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

  /**
   * Atomically replaces a device's active token and marks any superseded JTI revoked (`GW-22`).
   */
  async atomicReplaceDeviceToken(params: {
    activeKey: string;
    revokedKeyPrefix: string;
    newRecordJson: string;
    newTtlSec: number;
    nowSec: number;
    maxRevokeTtlSec: number;
  }): Promise<void> {
    await this.ensureConnected();
    await this.client.eval(
      ATOMIC_REPLACE_DEVICE_TOKEN_LUA,
      1,
      params.activeKey,
      params.newRecordJson,
      String(Math.max(1, Math.floor(params.newTtlSec))),
      String(Math.floor(params.nowSec)),
      String(Math.max(60, Math.floor(params.maxRevokeTtlSec))),
      params.revokedKeyPrefix,
    );
  }

  /**
   * Atomic fixed-window rate limiter via Redis Lua script (eliminates INCR+EXPIRE orphan race).
   */
  async incrementRateLimit(
    key: string,
    windowSec: number,
  ): Promise<{ count: number; ttlSec: number }> {
    await this.ensureConnected();
    const safeWindow = Math.max(1, Math.floor(windowSec));
    const res = (await this.client.eval(
      ATOMIC_RATE_LIMIT_LUA,
      1,
      key,
      String(safeWindow),
    )) as [number | string, number | string];
    const count = Number(res?.[0] ?? 1);
    const ttl = Number(res?.[1] ?? safeWindow);
    return { count, ttlSec: ttl > 0 ? ttl : safeWindow };
  }

  /**
   * Bounded in-memory fallback rate limiter used when Redis is temporarily unreachable (`GW-08`).
   */
  incrementLocalFallbackRateLimit(
    key: string,
    windowSec: number,
    nowMs = Date.now(),
  ): { count: number; ttlSec: number } {
    const safeWindow = Math.max(1, Math.floor(windowSec));
    const existing = this.localFallbackBuckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      if (this.localFallbackBuckets.size >= MAX_LOCAL_FALLBACK_KEYS) {
        for (const [k, v] of this.localFallbackBuckets.entries()) {
          if (v.resetAtMs <= nowMs || this.localFallbackBuckets.size >= MAX_LOCAL_FALLBACK_KEYS) {
            this.localFallbackBuckets.delete(k);
            if (this.localFallbackBuckets.size < MAX_LOCAL_FALLBACK_KEYS * 0.9) break;
          }
        }
      }
      this.localFallbackBuckets.set(key, { count: 1, resetAtMs: nowMs + safeWindow * 1000 });
      return { count: 1, ttlSec: safeWindow };
    }

    existing.count += 1;
    const ttlSec = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
    return { count: existing.count, ttlSec };
  }

  async markSocketOnline(userId: string, socketId: string): Promise<void> {
    await this.ensureConnected();
    const key = `ws:online:${userId}`;
    await this.client.sadd(key, socketId);
    await this.client.expire(key, 120);
  }

  async refreshSocketPresence(userId: string, socketId: string): Promise<void> {
    await this.markSocketOnline(userId, socketId);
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
    if (this.isShuttingDown) return;

    const attachSubscriber = async () => {
      if (this.isShuttingDown) return;
      if (this.subscriber && this.subscriber.status !== 'end') {
        this.subscriber.disconnect();
      }

      const sub = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
      });
      sub.on('error', (err) => {
        this.logger.debug({ err }, 'Gateway Redis pub/sub error');
      });
      sub.on('close', () => {
        if (this.subscriber === sub && !this.isShuttingDown) {
          scheduleSubRetry();
        }
      });
      this.subscriber = sub;

      await sub.connect();
      await sub.subscribe(WS_FANOUT_CHANNEL);
      this.subReconnectAttempt = 0;

      sub.on('message', (channel, payload) => {
        if (channel !== WS_FANOUT_CHANNEL) return;
        try {
          onMessage(JSON.parse(payload) as WsFanoutMessage);
        } catch {
          // Ignore malformed fan-out payload
        }
      });
    };

    const scheduleSubRetry = () => {
      if (this.isShuttingDown || this.subReconnectTimer) return;
      const delayMs = Math.min(
        BASE_SUB_RECONNECT_MS * 2 ** this.subReconnectAttempt,
        MAX_SUB_RECONNECT_MS,
      );
      this.subReconnectAttempt += 1;
      this.subReconnectTimer = setTimeout(() => {
        this.subReconnectTimer = undefined;
        void attachSubscriber().catch((err) => {
          this.logger.warn({ err, delayMs }, 'Redis WS pub/sub reconnect failed; retrying');
          scheduleSubRetry();
        });
      }, delayMs);
      this.subReconnectTimer.unref?.();
    };

    try {
      await attachSubscriber();
    } catch (err) {
      this.logger.warn({ err }, 'Initial Redis WS pub/sub connect failed; scheduling automatic retry');
      scheduleSubRetry();
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.subReconnectTimer) {
      clearTimeout(this.subReconnectTimer);
      this.subReconnectTimer = undefined;
    }
    if (this.subscriber && this.subscriber.status !== 'end') {
      await this.subscriber.quit().catch(() => this.subscriber?.disconnect());
    }
    if (this.client.status !== 'wait' && this.client.status !== 'end') {
      await this.client.quit().catch(() => this.client.disconnect());
    }
  }
}
