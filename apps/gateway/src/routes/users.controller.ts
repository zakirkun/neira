import { Body, Controller, Delete, Get, Param, Patch, Post, Req, Res } from '@nestjs/common';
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
}
