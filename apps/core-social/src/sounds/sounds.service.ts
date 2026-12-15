import { Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, isNull, or } from 'drizzle-orm';
import type { PaginatedResponse, SoundDetailDto, VideoFeedItemDto } from '@neira/contracts';
import { socialDb } from '../db/client';
import { savedSounds, sounds, users, videos } from '../db/schema';
import { decodeFeedCursor, encodeFeedCursor } from '../videos/feed-ranker';
import { VideosService } from '../videos/videos.service';

@Injectable()
export class SoundsService {
  constructor(private readonly videosService: VideosService) {}

  async listSounds(params: {
    q?: string;
    savedOnly?: boolean;
    viewerId?: string;
    limit?: number;
  }): Promise<SoundDetailDto[]> {
    const limit = Math.min(Math.max(1, params.limit ?? 20), 50);
    const conditions = [eq(sounds.status, 'ACTIVE')];

    if (params.q && params.q.trim().length > 0) {
      const pattern = `%${params.q.trim()}%`;
      conditions.push(or(ilike(sounds.title, pattern), ilike(sounds.artistName, pattern))!);
    }

    if (params.savedOnly && params.viewerId) {
      const savedRows = await socialDb
        .select({ soundId: savedSounds.soundId })
        .from(savedSounds)
        .where(eq(savedSounds.userId, params.viewerId));
      if (savedRows.length === 0) return [];
      conditions.push(inArray(sounds.id, savedRows.map((s) => s.soundId)));
    }

    const rows = await socialDb
      .select({
        sound: sounds,
        creatorUsername: users.username,
      })
      .from(sounds)
      .leftJoin(users, eq(sounds.creatorId, users.id))
      .where(and(...conditions))
      .orderBy(desc(sounds.usageCount), desc(sounds.createdAt))
      .limit(limit);

    const savedSet = new Set<string>();
    if (params.viewerId && rows.length > 0) {
      const saved = await socialDb
        .select({ soundId: savedSounds.soundId })
        .from(savedSounds)
        .where(
          and(
            eq(savedSounds.userId, params.viewerId),
            inArray(savedSounds.soundId, rows.map((r) => r.sound.id)),
          ),
        );
      saved.forEach((s) => savedSet.add(s.soundId));
    }

    return rows.map((r) => ({
      id: r.sound.id,
      creatorId: r.sound.creatorId,
      creatorUsername: r.creatorUsername ?? null,
      sourceVideoId: r.sound.sourceVideoId,
      title: r.sound.title,
      artistName: r.sound.artistName,
      audioUrl: r.sound.status === 'ACTIVE' ? r.sound.audioUrl : null,
      coverUrl: r.sound.coverUrl,
      waveformPeaks: r.sound.waveformPeaks ?? [],
      durationMs: r.sound.durationMs,
      isOriginal: r.sound.isOriginal,
      status: r.sound.status as SoundDetailDto['status'],
      usageCount: r.sound.usageCount,
      isSaved: savedSet.has(r.sound.id),
      createdAt: r.sound.createdAt.toISOString(),
    }));
  }

  async getById(soundId: string, viewerId?: string): Promise<SoundDetailDto> {
    const [row] = await socialDb
      .select({ sound: sounds, creatorUsername: users.username })
      .from(sounds)
      .leftJoin(users, eq(sounds.creatorId, users.id))
      .where(eq(sounds.id, soundId))
      .limit(1);

    if (!row) {
      throw new NotFoundException({ code: 'SOUND_NOT_FOUND', message: 'Sound not found' });
    }

    let isSaved = false;
    if (viewerId) {
      const [saved] = await socialDb
        .select({ soundId: savedSounds.soundId })
        .from(savedSounds)
        .where(and(eq(savedSounds.userId, viewerId), eq(savedSounds.soundId, soundId)))
        .limit(1);
      isSaved = Boolean(saved);
    }

    return {
      id: row.sound.id,
      creatorId: row.sound.creatorId,
      creatorUsername: row.creatorUsername ?? null,
      sourceVideoId: row.sound.sourceVideoId,
      title: row.sound.title,
      artistName: row.sound.artistName,
      audioUrl: row.sound.status === 'ACTIVE' ? row.sound.audioUrl : null,
      coverUrl: row.sound.coverUrl,
      waveformPeaks: row.sound.waveformPeaks ?? [],
      durationMs: row.sound.durationMs,
      isOriginal: row.sound.isOriginal,
      status: row.sound.status as SoundDetailDto['status'],
      usageCount: row.sound.usageCount,
      isSaved,
      createdAt: row.sound.createdAt.toISOString(),
    };
  }

  async getVideosForSound(
    soundId: string,
    viewerId?: string,
    limitRaw = 12,
    cursorRaw?: string,
  ): Promise<Pick<PaginatedResponse<VideoFeedItemDto>, 'data' | 'pagination'>> {
    const limit = Math.min(Math.max(1, limitRaw), 30);
    const cursor = decodeFeedCursor(cursorRaw);

    const rows = await socialDb
      .select({ id: videos.id })
      .from(videos)
      .where(
        and(
          eq(videos.soundId, soundId),
          eq(videos.status, 'PUBLISHED'),
          eq(videos.visibility, 'PUBLIC'),
          isNull(videos.deletedAt),
        ),
      )
      .orderBy(desc(videos.publishedAt))
      .offset(cursor.offset)
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const hydrated = await this.videosService.hydrateVideos(
      slice.map((r) => r.id),
      viewerId,
    );

    return {
      data: hydrated,
      pagination: {
        nextCursor: hasMore
          ? encodeFeedCursor({ offset: cursor.offset + limit, seedTimestamp: cursor.seedTimestamp })
          : null,
        hasMore,
        limit,
      },
    };
  }

  async saveSound(userId: string, soundId: string): Promise<{ soundId: string; saved: true }> {
    const [exists] = await socialDb
      .select({ id: sounds.id })
      .from(sounds)
      .where(eq(sounds.id, soundId))
      .limit(1);
    if (!exists) {
      throw new NotFoundException({ code: 'SOUND_NOT_FOUND', message: 'Sound not found' });
    }

    await socialDb
      .insert(savedSounds)
      .values({ userId, soundId })
      .onConflictDoNothing();
    return { soundId, saved: true };
  }

  async unsaveSound(userId: string, soundId: string): Promise<{ soundId: string; saved: false }> {
    await socialDb
      .delete(savedSounds)
      .where(and(eq(savedSounds.userId, userId), eq(savedSounds.soundId, soundId)));
    return { soundId, saved: false };
  }
}
