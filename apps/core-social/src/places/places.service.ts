import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import type {
  CuratedCollectionDto,
  PaginatedResponse,
  PlaceCategory,
  PlaceDetailDto,
  VideoFeedItemDto,
} from '@neira/contracts';
import { socialDb } from '../db/client';
import { collectionVideos, curatedCollections, places, videos } from '../db/schema';
import { decodeFeedCursor, encodeFeedCursor } from '../videos/feed-ranker';
import { VideosService } from '../videos/videos.service';
import { computeHaversineKm, isValidLatLng } from './geo.util';

@Injectable()
export class PlacesService {
  constructor(private readonly videosService: VideosService) {}

  async listFeaturedPlaces(limitRaw = 20): Promise<PlaceDetailDto[]> {
    const limit = Math.min(Math.max(1, limitRaw), 50);
    const rows = await socialDb
      .select()
      .from(places)
      .orderBy(desc(places.isFeatured), desc(places.isVerified), desc(places.videosCount))
      .limit(limit);

    return rows.map((r) => this.toPlaceDto(r));
  }

  /**
   * PostGIS spatial radius query (`ST_DWithin` on geography) returning places ordered by proximity.
   */
  async listNearbyPlaces(params: {
    lat: number;
    lng: number;
    radiusKm?: number;
    limit?: number;
  }): Promise<PlaceDetailDto[]> {
    if (!isValidLatLng(params.lat, params.lng)) {
      throw new BadRequestException({
        code: 'INVALID_COORDINATES',
        message: 'Valid latitude (-90..90) and longitude (-180..180) are required',
      });
    }

    const safeRadiusKm =
      typeof params.radiusKm === 'number' && Number.isFinite(params.radiusKm) ? params.radiusKm : 50;
    const safeLimit =
      typeof params.limit === 'number' && Number.isFinite(params.limit) ? params.limit : 20;
    const radiusMeters = Math.min(Math.max(1, safeRadiusKm), 500) * 1000;
    const limit = Math.min(Math.max(1, Math.floor(safeLimit)), 50);

    const rows = await socialDb
      .select()
      .from(places)
      .where(
        sql`ST_DWithin(
          ${places.location},
          ST_SetSRID(ST_MakePoint(${params.lng}, ${params.lat}), 4326)::geography,
          ${radiusMeters}
        )`,
      )
      .orderBy(
        sql`ST_Distance(
          ${places.location},
          ST_SetSRID(ST_MakePoint(${params.lng}, ${params.lat}), 4326)::geography
        ) ASC`,
      )
      .limit(limit);

    return rows.map((r) =>
      this.toPlaceDto(r, computeHaversineKm(params.lat, params.lng, r.latitude, r.longitude)),
    );
  }

  async getPlaceBySlug(slug: string): Promise<PlaceDetailDto> {
    const [row] = await socialDb
      .select()
      .from(places)
      .where(eq(places.slug, slug.toLowerCase()))
      .limit(1);

    if (!row) {
      throw new NotFoundException({ code: 'PLACE_NOT_FOUND', message: 'Place not found' });
    }
    return this.toPlaceDto(row);
  }

  async getVideosByPlaceSlug(
    slug: string,
    viewerId?: string,
    limitRaw = 12,
    cursorRaw?: string,
  ): Promise<Pick<PaginatedResponse<VideoFeedItemDto>, 'data' | 'pagination'>> {
    const place = await this.getPlaceBySlug(slug);
    const limit = Math.min(Math.max(1, limitRaw), 30);
    const cursor = decodeFeedCursor(cursorRaw);

    const rows = await socialDb
      .select({ id: videos.id })
      .from(videos)
      .where(
        and(
          eq(videos.placeId, place.id),
          eq(videos.status, 'PUBLISHED'),
          eq(videos.visibility, 'PUBLIC'),
          isNull(videos.deletedAt),
        ),
      )
      .orderBy(desc(videos.likesCount), desc(videos.publishedAt))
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

  async getPlacesFeed(
    viewerId?: string,
    limitRaw = 10,
    cursorRaw?: string,
  ): Promise<Pick<PaginatedResponse<VideoFeedItemDto>, 'data' | 'pagination'>> {
    const limit = Math.min(Math.max(1, limitRaw), 25);
    const cursor = decodeFeedCursor(cursorRaw);

    const rows = await socialDb
      .select({ id: videos.id })
      .from(videos)
      .where(
        and(
          isNotNull(videos.placeId),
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

  async listCuratedCollections(limitRaw = 20): Promise<CuratedCollectionDto[]> {
    const limit = Math.min(Math.max(1, limitRaw), 50);
    const rows = await socialDb
      .select({
        collection: curatedCollections,
        videosCount: sql<number>`(
          SELECT count(*)::int FROM collection_videos cv WHERE cv.collection_id = ${curatedCollections.id}
        )`,
      })
      .from(curatedCollections)
      .where(eq(curatedCollections.isPublished, true))
      .orderBy(asc(curatedCollections.sortOrder), desc(curatedCollections.createdAt))
      .limit(limit);

    return rows.map((r) => ({
      id: r.collection.id,
      slug: r.collection.slug,
      title: r.collection.title,
      subtitle: r.collection.subtitle,
      coverUrl: r.collection.coverUrl,
      regionTag: r.collection.regionTag,
      placeId: r.collection.placeId,
      isPublished: r.collection.isPublished,
      sortOrder: r.collection.sortOrder,
      videosCount: r.videosCount ?? 0,
      createdAt: r.collection.createdAt.toISOString(),
    }));
  }

  async getCollectionBySlug(slug: string, viewerId?: string): Promise<CuratedCollectionDto> {
    const [collection] = await socialDb
      .select()
      .from(curatedCollections)
      .where(
        and(
          eq(curatedCollections.slug, slug.toLowerCase()),
          eq(curatedCollections.isPublished, true),
        ),
      )
      .limit(1);

    if (!collection) {
      throw new NotFoundException({
        code: 'COLLECTION_NOT_FOUND',
        message: 'Curated story collection not found',
      });
    }

    const itemRows = await socialDb
      .select({ videoId: collectionVideos.videoId })
      .from(collectionVideos)
      .where(eq(collectionVideos.collectionId, collection.id))
      .orderBy(asc(collectionVideos.sortOrder), asc(collectionVideos.addedAt));

    const hydrated = await this.videosService.hydrateVideos(
      itemRows.map((r) => r.videoId),
      viewerId,
    );

    return {
      id: collection.id,
      slug: collection.slug,
      title: collection.title,
      subtitle: collection.subtitle,
      coverUrl: collection.coverUrl,
      regionTag: collection.regionTag,
      placeId: collection.placeId,
      isPublished: collection.isPublished,
      sortOrder: collection.sortOrder,
      videosCount: hydrated.length,
      videos: hydrated,
      createdAt: collection.createdAt.toISOString(),
    };
  }

  private toPlaceDto(row: typeof places.$inferSelect, distanceKm?: number): PlaceDetailDto {
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      region: row.region,
      countryCode: row.countryCode,
      category: row.category as PlaceCategory,
      description: row.description,
      coverUrl: row.coverUrl,
      coverThumbhash: row.coverThumbhash,
      latitude: row.latitude,
      longitude: row.longitude,
      ...(distanceKm !== undefined ? { distanceKm } : {}),
      isVerified: row.isVerified,
      isFeatured: row.isFeatured,
      videosCount: row.videosCount,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
