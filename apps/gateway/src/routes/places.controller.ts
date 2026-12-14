import { Controller, Get, Param, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { OptionalAuth } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@OptionalAuth()
@Controller()
export class PlacesGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @Get('places/featured')
  listFeatured(
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/places/featured',
      method: 'GET',
      query: { limit },
    });
  }

  @Get('places/nearby')
  listNearby(
    @Query('lat') lat: string | undefined,
    @Query('lng') lng: string | undefined,
    @Query('radiusKm') radiusKm: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/places/nearby',
      method: 'GET',
      query: { lat, lng, radiusKm, limit },
    });
  }

  @Get('places/:slug')
  getPlace(@Param('slug') slug: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/places/${encodeURIComponent(slug)}`,
      method: 'GET',
    });
  }

  @Get('places/:slug/videos')
  getPlaceVideos(
    @Param('slug') slug: string,
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/places/${encodeURIComponent(slug)}/videos`,
      method: 'GET',
      query: { limit, cursor },
    });
  }

  @Get('feed/places')
  getPlacesFeed(
    @Query('limit') limit: string | undefined,
    @Query('cursor') cursor: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/feed/places',
      method: 'GET',
      query: { limit, cursor },
    });
  }

  @Get('collections')
  listCollections(
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/collections',
      method: 'GET',
      query: { limit },
    });
  }

  @Get('collections/:slug')
  getCollection(
    @Param('slug') slug: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/collections/${encodeURIComponent(slug)}`,
      method: 'GET',
    });
  }
}
