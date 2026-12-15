import { Controller, Get, Headers, Param, Query, Req } from '@nestjs/common';
import type {
  ApiResponse,
  CuratedCollectionDto,
  PaginatedResponse,
  PlaceDetailDto,
  VideoFeedItemDto,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { PlacesService } from './places.service';

@Controller('internal')
export class PlacesController {
  constructor(private readonly placesService: PlacesService) {}

  @Get('places/featured')
  async listFeatured(
    @Query('limit') limit: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<PlaceDetailDto[]>> {
    const parsedLimit = limit ? Number(limit) : 20;
    const data = await this.placesService.listFeaturedPlaces(
      Number.isFinite(parsedLimit) ? parsedLimit : 20,
    );
    return this.ok(data, req);
  }

  @Get('places/nearby')
  async listNearby(
    @Query('lat') lat: string | undefined,
    @Query('lng') lng: string | undefined,
    @Query('radiusKm') radiusKm: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<PlaceDetailDto[]>> {
    const parsedRadius = radiusKm !== undefined ? Number(radiusKm) : 50;
    const parsedLimit = limit !== undefined ? Number(limit) : 20;
    const data = await this.placesService.listNearbyPlaces({
      lat: Number(lat),
      lng: Number(lng),
      radiusKm: Number.isFinite(parsedRadius) ? parsedRadius : 50,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 20,
    });
    return this.ok(data, req);
  }

  @Get('places/:slug')
  async getBySlug(
    @Param('slug') slug: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<PlaceDetailDto>> {
    const data = await this.placesService.getPlaceBySlug(slug);
    return this.ok(data, req);
  }

  @Get('places/:slug/videos')
  async getPlaceVideos(
    @Param('slug') slug: string,
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<PaginatedResponse<VideoFeedItemDto>> {
    const parsedLimit = limit ? Number(limit) : 12;
    const result = await this.placesService.getVideosByPlaceSlug(
      slug,
      viewerId,
      Number.isFinite(parsedLimit) ? parsedLimit : 12,
      cursor,
    );
    return {
      success: true,
      data: result.data,
      pagination: result.pagination,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('feed/places')
  async getPlacesFeed(
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<PaginatedResponse<VideoFeedItemDto>> {
    const parsedLimit = limit ? Number(limit) : 10;
    const result = await this.placesService.getPlacesFeed(
      viewerId,
      Number.isFinite(parsedLimit) ? parsedLimit : 10,
      cursor,
    );
    return {
      success: true,
      data: result.data,
      pagination: result.pagination,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('collections')
  async listCollections(
    @Query('limit') limit: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<CuratedCollectionDto[]>> {
    const parsedLimit = limit ? Number(limit) : 20;
    const data = await this.placesService.listCuratedCollections(
      Number.isFinite(parsedLimit) ? parsedLimit : 20,
    );
    return this.ok(data, req);
  }

  @Get('collections/:slug')
  async getCollection(
    @Param('slug') slug: string,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<CuratedCollectionDto>> {
    const data = await this.placesService.getCollectionBySlug(slug, viewerId);
    return this.ok(data, req);
  }

  private ok<T>(data: T, req: RequestWithCorrelation): ApiResponse<T> {
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
