import {
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { ApiResponse, PaginatedResponse, SoundDetailDto, VideoFeedItemDto } from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { SoundsService } from './sounds.service';

@Controller('internal/sounds')
export class SoundsController {
  constructor(private readonly soundsService: SoundsService) {}

  @Get()
  async list(
    @Query('q') q: string | undefined,
    @Query('saved') saved: string | undefined,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<SoundDetailDto[]>> {
    const parsedLimit = limit ? Number(limit) : 20;
    const data = await this.soundsService.listSounds({
      q,
      savedOnly: saved === 'true',
      viewerId,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 20,
    });
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get(':id')
  async getById(
    @Param('id') soundId: string,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<SoundDetailDto>> {
    const data = await this.soundsService.getById(soundId, viewerId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get(':id/videos')
  async getVideos(
    @Param('id') soundId: string,
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<PaginatedResponse<VideoFeedItemDto>> {
    const parsedLimit = limit ? Number(limit) : 12;
    const result = await this.soundsService.getVideosForSound(
      soundId,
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

  @Post(':id/save')
  async save(
    @Param('id') soundId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ soundId: string; saved: true }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.soundsService.saveSound(userId, soundId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Delete(':id/save')
  async unsave(
    @Param('id') soundId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ soundId: string; saved: false }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.soundsService.unsaveSound(userId, soundId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
