import { Injectable } from '@nestjs/common';
import { and, desc, eq, ilike, isNull, or } from 'drizzle-orm';
import type {
  HashtagDto,
  PlaceCategory,
  PlaceDetailDto,
  SearchTabType,
  UnifiedSearchResultDto,
  VideoFeedItemDto,
} from '@neira/contracts';
import { socialDb } from '../db/client';
import { hashtags, places, users, videoHashtags, videos } from '../db/schema';
import { toUserProfileDto } from '../auth/auth.service';
import { RedisService } from '../common/redis.service';
import { AccessControlService } from '../common/access-control.service';
import { SoundsService } from '../sounds/sounds.service';
import { VideosService } from '../videos/videos.service';

const TRENDING_HASHTAGS_CACHE_KEY = 'search:trending:hashtags';
const TRENDING_TTL_SEC = 300;

@Injectable()
export class SearchService {
  constructor(
    private readonly videosService: VideosService,
    private readonly soundsService: SoundsService,
    private readonly redis: RedisService,
    private readonly accessControl: AccessControlService,
  ) {}

  async search(params: {
    query: string;
    type: SearchTabType;
    viewerId?: string;
    limit?: number;
  }): Promise<UnifiedSearchResultDto> {
    const q = params.query.trim();
    const limit = Math.min(Math.max(1, params.limit ?? 15), 40);

    if (!q) {
      return { query: '', videos: [], users: [], sounds: [], hashtags: [], places: [] };
    }

    const pattern = `%${q}%`;
    const include = (tab: Exclude<SearchTabType, 'top'>) =>
      params.type === 'top' || params.type === tab;
    const blockedIds = await this.accessControl.getBlockedUserIds(params.viewerId);

    const [foundVideos, foundUsers, foundSounds, foundHashtags, foundPlaces] = await Promise.all([
      include('videos')
        ? socialDb
            .select({ id: videos.id })
            .from(videos)
            .where(
              and(
                eq(videos.status, 'PUBLISHED'),
                eq(videos.visibility, 'PUBLIC'),
                isNull(videos.deletedAt),
                ilike(videos.caption, pattern),
              ),
            )
            .orderBy(desc(videos.likesCount), desc(videos.publishedAt))
            .limit(limit)
            .then((rows) =>
              this.videosService.hydrateVideos(
                rows.map((r) => r.id),
                params.viewerId,
              ),
            )
        : Promise.resolve([]),

      include('users')
        ? socialDb
            .select()
            .from(users)
            .where(
              and(
                eq(users.status, 'ACTIVE'),
                or(ilike(users.username, pattern), ilike(users.displayName, pattern)),
              ),
            )
            .orderBy(desc(users.followersCount))
            .limit(limit)
            .then((rows) =>
              rows.filter((u) => !blockedIds.has(u.id)).map((u) => toUserProfileDto(u)),
            )
        : Promise.resolve([]),

      include('sounds')
        ? this.soundsService.listSounds({ q, viewerId: params.viewerId, limit })
        : Promise.resolve([]),

      include('hashtags')
        ? socialDb
            .select()
            .from(hashtags)
            .where(ilike(hashtags.name, `%${q.replace(/^#/, '').toLowerCase()}%`))
            .orderBy(desc(hashtags.isFeatured), desc(hashtags.videosCount))
            .limit(limit)
            .then((rows) =>
              rows.map((h) => ({
                id: h.id,
                name: h.name,
                videosCount: h.videosCount,
                viewsCount: h.viewsCount,
                isFeatured: h.isFeatured,
              })),
            )
        : Promise.resolve([]),

      include('places')
        ? socialDb
            .select()
            .from(places)
            .where(or(ilike(places.name, pattern), ilike(places.region, pattern)))
            .orderBy(desc(places.isFeatured), desc(places.videosCount))
            .limit(limit)
            .then((rows): PlaceDetailDto[] =>
              rows.map((p) => ({
                id: p.id,
                slug: p.slug,
                name: p.name,
                region: p.region,
                countryCode: p.countryCode,
                category: p.category as PlaceCategory,
                description: p.description,
                coverUrl: p.coverUrl,
                coverThumbhash: p.coverThumbhash,
                latitude: p.latitude,
                longitude: p.longitude,
                isVerified: p.isVerified,
                isFeatured: p.isFeatured,
                videosCount: p.videosCount,
                createdAt: p.createdAt.toISOString(),
              })),
            )
        : Promise.resolve([]),
    ]);

    return {
      query: q,
      videos: foundVideos,
      users: foundUsers,
      sounds: foundSounds,
      hashtags: foundHashtags,
      places: foundPlaces,
    };
  }

  async getTrendingHashtags(limitRaw = 15): Promise<HashtagDto[]> {
    const cached = await this.redis.get(TRENDING_HASHTAGS_CACHE_KEY).catch(() => null);
    if (cached) {
      return (JSON.parse(cached) as HashtagDto[]).slice(0, limitRaw);
    }

    const limit = Math.min(Math.max(1, limitRaw), 50);
    const rows = await socialDb
      .select()
      .from(hashtags)
      .orderBy(desc(hashtags.isFeatured), desc(hashtags.videosCount), desc(hashtags.viewsCount))
      .limit(limit);

    const mapped: HashtagDto[] = rows.map((h) => ({
      id: h.id,
      name: h.name,
      videosCount: h.videosCount,
      viewsCount: h.viewsCount,
      isFeatured: h.isFeatured,
    }));

    await this.redis
      .set(TRENDING_HASHTAGS_CACHE_KEY, JSON.stringify(mapped), TRENDING_TTL_SEC)
      .catch(() => undefined);

    return mapped;
  }

  async getVideosByHashtag(
    rawTag: string,
    viewerId?: string,
    limitRaw = 20,
  ): Promise<VideoFeedItemDto[]> {
    const tag = rawTag.replace(/^#/, '').trim().toLowerCase();
    const limit = Math.min(Math.max(1, limitRaw), 50);

    const rows = await socialDb
      .select({ videoId: videos.id })
      .from(videoHashtags)
      .innerJoin(hashtags, eq(videoHashtags.hashtagId, hashtags.id))
      .innerJoin(videos, eq(videoHashtags.videoId, videos.id))
      .where(
        and(
          eq(hashtags.name, tag),
          eq(videos.status, 'PUBLISHED'),
          eq(videos.visibility, 'PUBLIC'),
          isNull(videos.deletedAt),
        ),
      )
      .orderBy(desc(videos.likesCount), desc(videos.publishedAt))
      .limit(limit);

    return this.videosService.hydrateVideos(
      rows.map((r) => r.videoId),
      viewerId,
    );
  }
}
