import { Controller, Delete, Get, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalAuth } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller('sounds')
export class SoundsGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @OptionalAuth()
  @Get()
  list(
    @Query('q') q: string | undefined,
    @Query('saved') saved: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/sounds',
      method: 'GET',
      query: { q, saved, limit },
    });
  }

  @OptionalAuth()
  @Get(':id')
  getById(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/sounds/${encodeURIComponent(id)}`,
      method: 'GET',
    });
  }

  @OptionalAuth()
  @Get(':id/videos')
  getVideos(
    @Param('id') id: string,
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/sounds/${encodeURIComponent(id)}/videos`,
      method: 'GET',
      query: { limit, cursor },
    });
  }

  @Post(':id/save')
  save(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/sounds/${encodeURIComponent(id)}/save`,
      method: 'POST',
    });
  }

  @Delete(':id/save')
  unsave(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/sounds/${encodeURIComponent(id)}/save`,
      method: 'DELETE',
    });
  }
}
