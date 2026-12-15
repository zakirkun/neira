import { Body, Controller, Delete, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalAuth, RateLimit } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller()
export class EngagementGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @RateLimit({ limit: 120, windowSec: 60 })
  @Post('videos/:id/like')
  likeVideo(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/like`,
      method: 'POST',
    });
  }

  @Delete('videos/:id/like')
  unlikeVideo(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/like`,
      method: 'DELETE',
    });
  }

  @Post('videos/:id/bookmark')
  bookmarkVideo(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/bookmark`,
      method: 'POST',
      body,
    });
  }

  @Delete('videos/:id/bookmark')
  unbookmarkVideo(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/bookmark`,
      method: 'DELETE',
    });
  }

  @Get('bookmarks/folders')
  listFolders(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/bookmarks/folders',
      method: 'GET',
    });
  }

  @Post('bookmarks/folders')
  createFolder(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/bookmarks/folders',
      method: 'POST',
      body,
    });
  }

  @Get('bookmarks')
  listBookmarks(
    @Query('folderId') folderId: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/bookmarks',
      method: 'GET',
      query: { folderId, limit },
    });
  }

  @OptionalAuth()
  @Post('videos/:id/share')
  trackShare(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/share`,
      method: 'POST',
    });
  }

  @OptionalAuth()
  @Get('videos/:id/comments')
  listComments(
    @Param('id') id: string,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/comments`,
      method: 'GET',
      query: { limit },
    });
  }

  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('videos/:id/comments')
  createComment(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/comments`,
      method: 'POST',
      body,
    });
  }

  @OptionalAuth()
  @Get('comments/:id/replies')
  listReplies(
    @Param('id') id: string,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/comments/${encodeURIComponent(id)}/replies`,
      method: 'GET',
      query: { limit },
    });
  }

  @Post('comments/:id/like')
  likeComment(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/comments/${encodeURIComponent(id)}/like`,
      method: 'POST',
    });
  }

  @Delete('comments/:id/like')
  unlikeComment(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/comments/${encodeURIComponent(id)}/like`,
      method: 'DELETE',
    });
  }

  @Post('comments/:id/pin')
  pinComment(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/comments/${encodeURIComponent(id)}/pin`,
      method: 'POST',
    });
  }

  @Delete('comments/:id')
  deleteComment(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/comments/${encodeURIComponent(id)}`,
      method: 'DELETE',
    });
  }

  @OptionalAuth()
  @RateLimit({ limit: 60, windowSec: 60 })
  @Post('telemetry/watch-batch')
  watchBatch(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/telemetry/watch-batch',
      method: 'POST',
      body,
    });
  }

  @RateLimit({ limit: 15, windowSec: 60 })
  @Post('reports')
  submitReport(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/reports',
      method: 'POST',
      body,
    });
  }
}
