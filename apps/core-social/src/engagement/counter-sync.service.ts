import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { createServiceLogger } from '@neira/common';
import { socialDb } from '../db/client';
import { videos } from '../db/schema';
import { RedisService } from '../common/redis.service';

export type VideoCounterField = 'views' | 'likes' | 'comments' | 'bookmarks' | 'shares';

export interface VideoCounterDeltas {
  views: number;
  likes: number;
  comments: number;
  bookmarks: number;
  shares: number;
}

const DIRTY_SET_KEY = 'video:cnt:dirty';
const FLUSH_INTERVAL_MS = 10_000;

export function parseCounterHash(raw: Record<string, string>): VideoCounterDeltas {
  return {
    views: Number(raw.views ?? 0) || 0,
    likes: Number(raw.likes ?? 0) || 0,
    comments: Number(raw.comments ?? 0) || 0,
    bookmarks: Number(raw.bookmarks ?? 0) || 0,
    shares: Number(raw.shares ?? 0) || 0,
  };
}

export function hasNonZeroDelta(d: VideoCounterDeltas): boolean {
  return (
    d.views !== 0 ||
    d.likes !== 0 ||
    d.comments !== 0 ||
    d.bookmarks !== 0 ||
    d.shares !== 0
  );
}

@Injectable()
export class CounterSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = createServiceLogger('core-social-service');
  private timer?: ReturnType<typeof setInterval>;

  constructor(private readonly redis: RedisService) {}

  onModuleInit(): void {
    if (process.env.DISABLE_BACKGROUND_TIMERS === 'true' || process.env.NODE_ENV === 'test') {
      return;
    }
    this.timer = setInterval(() => {
      void this.flushDirtyCounters().catch((err) => {
        this.logger.warn({ err }, 'Counter flush tick failed');
      });
    }, FLUSH_INTERVAL_MS);
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    if (process.env.DISABLE_BACKGROUND_TIMERS === 'true' || process.env.NODE_ENV === 'test') {
      return;
    }
    await this.flushDirtyCounters(500).catch((err) => {
      this.logger.warn({ err }, 'Final shutdown counter flush failed');
    });
  }

  async getPendingDeltas(videoIds: string[]): Promise<Map<string, VideoCounterDeltas>> {
    const out = new Map<string, VideoCounterDeltas>();
    if (videoIds.length === 0) return out;
    await Promise.all(
      videoIds.map(async (videoId) => {
        try {
          const raw = await this.redis.hgetall(`video:cnt:${videoId}`);
          const deltas = parseCounterHash(raw);
          if (hasNonZeroDelta(deltas)) {
            out.set(videoId, deltas);
          }
        } catch {
          // Ignore Redis read failures when hydrating view counts
        }
      }),
    );
    return out;
  }

  /**
   * Write-behind counter increment: updates Redis hash atomically and marks videoId dirty.
   * Falls back to direct Postgres increment if Redis is unavailable.
   */
  async incrementVideoCounter(
    videoId: string,
    field: VideoCounterField,
    delta: number,
  ): Promise<void> {
    if (delta === 0) return;
    try {
      await this.redis.hincrby(`video:cnt:${videoId}`, field, delta);
      await this.redis.sadd(DIRTY_SET_KEY, videoId);
    } catch {
      await this.applyDeltasToPostgres(videoId, {
        views: field === 'views' ? delta : 0,
        likes: field === 'likes' ? delta : 0,
        comments: field === 'comments' ? delta : 0,
        bookmarks: field === 'bookmarks' ? delta : 0,
        shares: field === 'shares' ? delta : 0,
      });
    }
  }

  async flushDirtyCounters(
    batchSize = 100,
    persistFn?: (videoId: string, deltas: VideoCounterDeltas) => Promise<void>,
  ): Promise<number> {
    const dirtyIds = await this.redis.spop(DIRTY_SET_KEY, batchSize);
    let flushed = 0;

    for (const videoId of dirtyIds) {
      const hashKey = `video:cnt:${videoId}`;
      const raw = await this.redis.hgetall(hashKey);
      const deltas = parseCounterHash(raw);
      if (!hasNonZeroDelta(deltas)) continue;

      // Subtract flushed values atomically so concurrent increments aren't lost,
      // and restore them back to Redis if Postgres persistence fails.
      await Promise.all(
        (['views', 'likes', 'comments', 'bookmarks', 'shares'] as const).map((field) =>
          deltas[field] !== 0 ? this.redis.hincrby(hashKey, field, -deltas[field]) : Promise.resolve(0),
        ),
      );

      try {
        if (persistFn) {
          await persistFn(videoId, deltas);
        } else {
          await this.applyDeltasToPostgres(videoId, deltas);
        }
        flushed += 1;
      } catch (err) {
        this.logger.error({ err, videoId, deltas }, 'Postgres counter flush failed; restoring Redis deltas');
        await Promise.all(
          (['views', 'likes', 'comments', 'bookmarks', 'shares'] as const).map((field) =>
            deltas[field] !== 0 ? this.redis.hincrby(hashKey, field, deltas[field]) : Promise.resolve(0),
          ),
        ).catch(() => undefined);
        await this.redis.sadd(DIRTY_SET_KEY, videoId).catch(() => undefined);
      }
    }

    return flushed;
  }

  private async applyDeltasToPostgres(videoId: string, deltas: VideoCounterDeltas): Promise<void> {
    await socialDb
      .update(videos)
      .set({
        ...(deltas.views !== 0
          ? { viewsCount: sql`GREATEST(${videos.viewsCount} + ${deltas.views}, 0)` }
          : {}),
        ...(deltas.likes !== 0
          ? { likesCount: sql`GREATEST(${videos.likesCount} + ${deltas.likes}, 0)` }
          : {}),
        ...(deltas.comments !== 0
          ? { commentsCount: sql`GREATEST(${videos.commentsCount} + ${deltas.comments}, 0)` }
          : {}),
        ...(deltas.bookmarks !== 0
          ? { bookmarksCount: sql`GREATEST(${videos.bookmarksCount} + ${deltas.bookmarks}, 0)` }
          : {}),
        ...(deltas.shares !== 0
          ? { sharesCount: sql`GREATEST(${videos.sharesCount} + ${deltas.shares}, 0)` }
          : {}),
      })
      .where(eq(videos.id, videoId));

    await this.redis.del(`video:meta:${videoId}`).catch(() => undefined);
  }
}
