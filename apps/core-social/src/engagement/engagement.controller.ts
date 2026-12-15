import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  ApiResponse,
  BookmarkFolderDto,
  BookmarkToggleResponseDto,
  CommentDto,
  LikeToggleResponseDto,
  ShareTrackResponseDto,
  VideoFeedItemDto,
  WatchBatchResponseDto,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { EngagementService } from './engagement.service';

@Controller('internal')
export class EngagementController {
  constructor(private readonly engagementService: EngagementService) {}

  @Post('videos/:id/like')
  @HttpCode(200)
  async likeVideo(
    @Param('id') videoId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<LikeToggleResponseDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.likeVideo(userId, videoId);
    return this.ok(data, req);
  }

  @Delete('videos/:id/like')
  async unlikeVideo(
    @Param('id') videoId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<LikeToggleResponseDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.unlikeVideo(userId, videoId);
    return this.ok(data, req);
  }

  @Post('videos/:id/bookmark')
  @HttpCode(200)
  async bookmarkVideo(
    @Param('id') videoId: string,
    @Body() body: unknown,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<BookmarkToggleResponseDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.bookmarkVideo(userId, videoId, body);
    return this.ok(data, req);
  }

  @Delete('videos/:id/bookmark')
  async unbookmarkVideo(
    @Param('id') videoId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<BookmarkToggleResponseDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.unbookmarkVideo(userId, videoId);
    return this.ok(data, req);
  }

  @Get('bookmarks/folders')
  async listFolders(
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<BookmarkFolderDto[]>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.listBookmarkFolders(userId);
    return this.ok(data, req);
  }

  @Post('bookmarks/folders')
  async createFolder(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<BookmarkFolderDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.createBookmarkFolder(userId, body);
    return this.ok(data, req);
  }

  @Get('bookmarks')
  async listBookmarks(
    @Headers('x-user-id') userId: string | undefined,
    @Query('folderId') folderId: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<VideoFeedItemDto[]>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const parsedLimit = limit ? Number(limit) : 24;
    const data = await this.engagementService.listBookmarkedVideos(
      userId,
      folderId,
      Number.isFinite(parsedLimit) ? parsedLimit : 24,
    );
    return this.ok(data, req);
  }

  @Post('videos/:id/share')
  @HttpCode(200)
  async trackShare(
    @Param('id') videoId: string,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<ShareTrackResponseDto>> {
    const data = await this.engagementService.trackShare(videoId, viewerId);
    return this.ok(data, req);
  }

  @Get('videos/:id/comments')
  async listComments(
    @Param('id') videoId: string,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<CommentDto[]>> {
    const parsedLimit = limit ? Number(limit) : 25;
    const data = await this.engagementService.listTopComments(
      videoId,
      viewerId,
      Number.isFinite(parsedLimit) ? parsedLimit : 25,
    );
    return this.ok(data, req);
  }

  @Post('videos/:id/comments')
  async createComment(
    @Param('id') videoId: string,
    @Body() body: unknown,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<CommentDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.createComment(userId, videoId, body);
    return this.ok(data, req);
  }

  @Get('comments/:id/replies')
  async listReplies(
    @Param('id') commentId: string,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<CommentDto[]>> {
    const parsedLimit = limit ? Number(limit) : 25;
    const data = await this.engagementService.listCommentReplies(
      commentId,
      viewerId,
      Number.isFinite(parsedLimit) ? parsedLimit : 25,
    );
    return this.ok(data, req);
  }

  @Post('comments/:id/like')
  @HttpCode(200)
  async likeComment(
    @Param('id') commentId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ) {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.toggleCommentLike(userId, commentId, true);
    return this.ok(data, req);
  }

  @Delete('comments/:id/like')
  async unlikeComment(
    @Param('id') commentId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ) {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.toggleCommentLike(userId, commentId, false);
    return this.ok(data, req);
  }

  @Post('comments/:id/pin')
  @HttpCode(200)
  async pinComment(
    @Param('id') commentId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ) {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.pinComment(userId, commentId);
    return this.ok(data, req);
  }

  @Delete('comments/:id')
  async deleteComment(
    @Param('id') commentId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ) {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.deleteComment(userId, commentId);
    return this.ok(data, req);
  }

  @Post('telemetry/watch-batch')
  @HttpCode(202)
  async watchBatch(
    @Body() body: unknown,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<WatchBatchResponseDto>> {
    const data = await this.engagementService.ingestWatchBatch(userId, body);
    return this.ok(data, req);
  }

  @Post('reports')
  @HttpCode(202)
  async submitReport(
    @Body() body: unknown,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ reportId: string; status: 'SUBMITTED' }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.engagementService.submitReport(userId, body, req.correlationId);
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
