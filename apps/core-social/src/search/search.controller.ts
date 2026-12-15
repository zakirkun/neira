import { Controller, Get, Headers, Param, Query, Req } from '@nestjs/common';
import type {
  ApiResponse,
  HashtagDto,
  SearchTabType,
  UnifiedSearchResultDto,
  VideoFeedItemDto,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { SearchService } from './search.service';

@Controller('internal')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get('search')
  async search(
    @Query('q') q: string | undefined,
    @Query('type') type: string | undefined,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<UnifiedSearchResultDto>> {
    const validTypes: SearchTabType[] = ['top', 'videos', 'users', 'sounds', 'hashtags', 'places'];
    const parsedType = validTypes.includes(type as SearchTabType)
      ? (type as SearchTabType)
      : 'top';
    const parsedLimit = limit ? Number(limit) : 15;

    const data = await this.searchService.search({
      query: q ?? '',
      type: parsedType,
      viewerId,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 15,
    });
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('hashtags/trending')
  async trending(
    @Query('limit') limit: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<HashtagDto[]>> {
    const parsedLimit = limit ? Number(limit) : 15;
    const data = await this.searchService.getTrendingHashtags(
      Number.isFinite(parsedLimit) ? parsedLimit : 15,
    );
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('hashtags/:tag/videos')
  async videosByTag(
    @Param('tag') tag: string,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<VideoFeedItemDto[]>> {
    const parsedLimit = limit ? Number(limit) : 20;
    const data = await this.searchService.getVideosByHashtag(
      tag,
      viewerId,
      Number.isFinite(parsedLimit) ? parsedLimit : 20,
    );
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
