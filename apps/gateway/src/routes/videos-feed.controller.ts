import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalAuth, RateLimit } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller()
export class VideosFeedGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('videos/upload-init')
  initUpload(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/videos/upload-init',
      method: 'POST',
      body,
    });
  }

  @Post('videos/:id/upload-complete')
  completeUpload(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/upload-complete`,
      method: 'POST',
    });
  }

  @OptionalAuth()
  @Get('videos/:id')
  getVideo(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}`,
      method: 'GET',
    });
  }

  @Patch('videos/:id')
  updateVideo(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}`,
      method: 'PATCH',
      body,
    });
  }

  @Delete('videos/:id')
  deleteVideo(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}`,
      method: 'DELETE',
    });
  }

  @OptionalAuth()
  @Get('videos/:id/remixes')
  getVideoRemixes(
    @Param('id') id: string,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/videos/${encodeURIComponent(id)}/remixes`,
      method: 'GET',
      query: { limit },
    });
  }

  @OptionalAuth()
  @Get('feed/fyp')
  getForYou(
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/feed/fyp',
      method: 'GET',
      query: { limit, cursor },
    });
  }

  @Get('feed/following')
  getFollowing(
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/feed/following',
      method: 'GET',
      query: { limit, cursor },
    });
  }
}
