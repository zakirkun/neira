import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CounterSyncService,
  hasNonZeroDelta,
  parseCounterHash,
  type VideoCounterDeltas,
} from './counter-sync.service';
import type { RedisService } from '../common/redis.service';

test('parseCounterHash and hasNonZeroDelta parse Redis hash maps safely', () => {
  const parsed = parseCounterHash({ views: '12', likes: '-1', comments: '3' });
  assert.deepEqual(parsed, { views: 12, likes: -1, comments: 3, bookmarks: 0, shares: 0 });
  assert.equal(hasNonZeroDelta(parsed), true);
  assert.equal(hasNonZeroDelta(parseCounterHash({})), false);
});

test('CounterSyncService accumulates Redis write-behind deltas and flushes atomically', async () => {
  const hashes = new Map<string, Record<string, number>>();
  const dirty = new Set<string>();

  const mockRedis = {
    hincrby: async (key: string, field: string, inc: number) => {
      const h = hashes.get(key) ?? {};
      h[field] = (h[field] ?? 0) + inc;
      hashes.set(key, h);
      return h[field];
    },
    hgetall: async (key: string) => {
      const h = hashes.get(key) ?? {};
      return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, String(v)]));
    },
    sadd: async (_key: string, ...members: string[]) => {
      members.forEach((m) => dirty.add(m));
      return members.length;
    },
    spop: async (_key: string, count: number) => {
      const out = Array.from(dirty).slice(0, count);
      out.forEach((m) => dirty.delete(m));
      return out;
    },
  } as unknown as RedisService;

  const service = new CounterSyncService(mockRedis);
  await service.incrementVideoCounter('vid-1', 'views', 5);
  await service.incrementVideoCounter('vid-1', 'likes', 2);
  await service.incrementVideoCounter('vid-1', 'likes', -1);

  const persisted: Array<{ videoId: string; deltas: VideoCounterDeltas }> = [];
  const flushedCount = await service.flushDirtyCounters(50, async (videoId, deltas) => {
    persisted.push({ videoId, deltas });
  });

  assert.equal(flushedCount, 1);
  assert.deepEqual(persisted[0], {
    videoId: 'vid-1',
    deltas: { views: 5, likes: 1, comments: 0, bookmarks: 0, shares: 0 },
  });
  // Verify hash counters returned to 0 after subtraction
  assert.deepEqual(hashes.get('video:cnt:vid-1'), { views: 0, likes: 0 });
});

test('CounterSyncService restores Redis deltas and dirty flag when Postgres persistence fails', async () => {
  const hashes = new Map<string, Record<string, number>>();
  const dirty = new Set<string>();

  const mockRedis = {
    hincrby: async (key: string, field: string, inc: number) => {
      const h = hashes.get(key) ?? {};
      h[field] = (h[field] ?? 0) + inc;
      hashes.set(key, h);
      return h[field];
    },
    hgetall: async (key: string) => {
      const h = hashes.get(key) ?? {};
      return Object.fromEntries(Object.entries(h).map(([k, v]) => [k, String(v)]));
    },
    sadd: async (_key: string, ...members: string[]) => {
      members.forEach((m) => dirty.add(m));
      return members.length;
    },
    spop: async (_key: string, count: number) => {
      const out = Array.from(dirty).slice(0, count);
      out.forEach((m) => dirty.delete(m));
      return out;
    },
  } as unknown as RedisService;

  const service = new CounterSyncService(mockRedis);
  await service.incrementVideoCounter('vid-fail', 'views', 10);
  await service.incrementVideoCounter('vid-fail', 'shares', 3);

  const flushed = await service.flushDirtyCounters(50, async () => {
    throw new Error('POSTGRES_DOWN');
  });

  assert.equal(flushed, 0);
  assert.deepEqual(hashes.get('video:cnt:vid-fail'), { views: 10, shares: 3 });
  assert.equal(dirty.has('vid-fail'), true);
});
