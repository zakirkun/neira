import { Body, Controller, Get, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller('notifications')
export class NotificationsGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @Get()
  list(
    @Query('category') category: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/notifications',
      method: 'GET',
      query: { category, limit },
    });
  }

  @Post('mark-read')
  markRead(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/notifications/mark-read',
      method: 'POST',
      body,
    });
  }
}
