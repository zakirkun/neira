import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import type { AdminAccessContext } from '@neira/contracts';

const ACCESS_CACHE_TTL_SEC = 300; // 5 minutes, invalidated instantly on RBAC mutations

@Injectable()
export class AdminRedisService implements OnModuleDestroy {
  private readonly client: Redis;

  constructor() {
    this.client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
    });
    this.client.on('error', () => undefined);
  }

  private async ensureConnected(): Promise<void> {
    if (this.client.status === 'wait') {
      await this.client.connect();
    }
  }

  private accessKey(adminId: string): string {
    return `rbac:admin:${adminId}:access`;
  }

  private revokedJtiKey(jti: string): string {
    return `rbac:admin:revoked:${jti}`;
  }

  async getCachedAccess(adminId: string): Promise<AdminAccessContext | null> {
    try {
      await this.ensureConnected();
      const raw = await this.client.get(this.accessKey(adminId));
      if (!raw) return null;
      return JSON.parse(raw) as AdminAccessContext;
    } catch {
      return null;
    }
  }

  async setCachedAccess(adminId: string, context: AdminAccessContext): Promise<void> {
    try {
      await this.ensureConnected();
      await this.client.set(
        this.accessKey(adminId),
        JSON.stringify(context),
        'EX',
        ACCESS_CACHE_TTL_SEC,
      );
    } catch {
      // Fail-open when Redis is unavailable
    }
  }

  async invalidateAdminAccess(adminId: string): Promise<void> {
    try {
      await this.ensureConnected();
      await this.client.del(this.accessKey(adminId));
    } catch {
      // Ignore transient Redis error
    }
  }

  async invalidateAllAdminAccess(): Promise<void> {
    try {
      await this.ensureConnected();
      let cursor = '0';
      do {
        const [nextCursor, keys] = await this.client.scan(
          cursor,
          'MATCH',
          'rbac:admin:*:access',
          'COUNT',
          100,
        );
        cursor = nextCursor;
        if (keys.length > 0) {
          await this.client.del(...keys);
        }
      } while (cursor !== '0');
    } catch {
      // Ignore transient Redis error
    }
  }

  async revokeAdminJti(jti: string, ttlSec: number): Promise<void> {
    try {
      await this.ensureConnected();
      await this.client.set(this.revokedJtiKey(jti), '1', 'EX', Math.max(60, Math.ceil(ttlSec)));
    } catch {
      // Ignore transient Redis error
    }
  }

  async isAdminJtiRevoked(jti: string): Promise<boolean> {
    try {
      await this.ensureConnected();
      const val = await this.client.get(this.revokedJtiKey(jti));
      return val === '1';
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client.status !== 'wait' && this.client.status !== 'end') {
      await this.client.quit().catch(() => this.client.disconnect());
    }
  }
}
