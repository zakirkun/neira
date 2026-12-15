import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalAuth } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller('users')
export class UsersGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @Get('me')
  getMe(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/users/me',
      method: 'GET',
    });
  }

  @Patch('me')
  updateMe(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/users/me',
      method: 'PATCH',
      body,
    });
  }

  @Get('me/blocks')
  listBlocked(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/users/me/blocks',
      method: 'GET',
    });
  }

  @Get('me/follow-requests')
  listFollowRequests(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/users/me/follow-requests',
      method: 'GET',
    });
  }

  @Post('me/follow-requests/:requesterId/approve')
  approveFollowRequest(
    @Param('requesterId') requesterId: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/me/follow-requests/${encodeURIComponent(requesterId)}/approve`,
      method: 'POST',
    });
  }

  @Post('me/follow-requests/:requesterId/reject')
  rejectFollowRequest(
    @Param('requesterId') requesterId: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/me/follow-requests/${encodeURIComponent(requesterId)}/reject`,
      method: 'POST',
    });
  }

  @Get('me/sessions')
  listSessions(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/users/me/sessions',
      method: 'GET',
    });
  }

  @Delete('me/sessions/:sessionId')
  revokeSession(
    @Param('sessionId') sessionId: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/me/sessions/${encodeURIComponent(sessionId)}`,
      method: 'DELETE',
    });
  }

  @OptionalAuth()
  @Get(':username/videos')
  getVideosByUsername(
    @Param('username') username: string,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(username)}/videos`,
      method: 'GET',
      query: { limit },
    });
  }

  @OptionalAuth()
  @Get(':username/likes')
  getLikedVideosByUsername(
    @Param('username') username: string,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(username)}/likes`,
      method: 'GET',
      query: { limit },
    });
  }

  @OptionalAuth()
  @Get(':username')
  getByUsername(
    @Param('username') username: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(username)}`,
      method: 'GET',
    });
  }

  @Post(':id/follow')
  follow(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(id)}/follow`,
      method: 'POST',
    });
  }

  @Delete(':id/follow')
  unfollow(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(id)}/follow`,
      method: 'DELETE',
    });
  }

  @Post(':id/block')
  blockUser(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(id)}/block`,
      method: 'POST',
    });
  }

  @Delete(':id/block')
  unblockUser(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(id)}/block`,
      method: 'DELETE',
    });
  }

  @Post(':id/mute')
  muteUser(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(id)}/mute`,
      method: 'POST',
    });
  }

  @Delete(':id/mute')
  unmuteUser(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/users/${encodeURIComponent(id)}/mute`,
      method: 'DELETE',
    });
  }
}
