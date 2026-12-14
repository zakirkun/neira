import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalAuth, RateLimit } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@OptionalAuth()
@Controller()
export class DiscoveryGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @RateLimit({ limit: 60, windowSec: 60 })
  @Get('search')
  search(
    @Query('q') q: string | undefined,
    @Query('type') type: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/search',
      method: 'GET',
      query: { q, type, limit },
    });
  }

  @Get('hashtags/trending')
  trending(@Query('limit') limit: string | undefined, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/hashtags/trending',
      method: 'GET',
      query: { limit },
    });
  }

  @Get('hashtags/:tag/videos')
  videosByTag(
    @Param('tag') tag: string,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/hashtags/${encodeURIComponent(tag)}/videos`,
      method: 'GET',
      query: { limit },
    });
  }
}
