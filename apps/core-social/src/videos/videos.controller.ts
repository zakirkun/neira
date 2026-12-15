import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  ApiResponse,
  PaginatedResponse,
  UploadCompleteResponseDto,
  UploadInitResponseDto,
  VideoFeedItemDto,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { VideosService } from './videos.service';

@Controller('internal')
export class VideosController {
  constructor(private readonly videosService: VideosService) {}

  @Post('videos/upload-init')
  async initUpload(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<UploadInitResponseDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.videosService.initUpload(userId, body);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Post('videos/:id/upload-complete')
  @HttpCode(202)
  async completeUpload(
    @Param('id') videoId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<UploadCompleteResponseDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.videosService.completeUpload(userId, videoId, req.correlationId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('videos/:id')
  async getVideo(
    @Param('id') videoId: string,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<VideoFeedItemDto>> {
    const data = await this.videosService.getVideoById(videoId, viewerId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Patch('videos/:id')
  async updateVideo(
    @Param('id') videoId: string,
    @Body() body: unknown,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<VideoFeedItemDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.videosService.updateVideo(userId, videoId, body);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Delete('videos/:id')
  async deleteVideo(
    @Param('id') videoId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ deleted: true; id: string }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.videosService.deleteVideo(userId, videoId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('videos/:id/remixes')
  async getVideoRemixes(
    @Param('id') videoId: string,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<VideoFeedItemDto[]>> {
    const parsedLimit = limit ? Number(limit) : 20;
    const data = await this.videosService.getVideoRemixes(
      videoId,
      viewerId,
      Number.isFinite(parsedLimit) ? parsedLimit : 20,
    );
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('feed/fyp')
  async getFypFeed(
    @Headers('x-user-id') viewerId: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<PaginatedResponse<VideoFeedItemDto>> {
    const parsedLimit = limit ? Number(limit) : 10;
    const result = await this.videosService.getForYouFeed(
      Number.isFinite(parsedLimit) ? parsedLimit : 10,
      cursor,
      viewerId,
    );
    return {
      success: true,
      data: result.data,
      pagination: result.pagination,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('feed/following')
  async getFollowingFeed(
    @Headers('x-user-id') userId: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<PaginatedResponse<VideoFeedItemDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const parsedLimit = limit ? Number(limit) : 10;
    const result = await this.videosService.getFollowingFeed(
      userId,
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
}
