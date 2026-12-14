import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { RateLimit } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Controller('dm')
export class DmGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @Get('conversations')
  listConversations(
    @Query('requests') requests: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/dm/conversations',
      method: 'GET',
      query: { requests, limit },
    });
  }

  @Post('conversations')
  openConversation(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/dm/conversations',
      method: 'POST',
      body,
    });
  }

  @Post('conversations/:id/accept')
  acceptRequest(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/dm/conversations/${encodeURIComponent(id)}/accept`,
      method: 'POST',
    });
  }

  @Get('conversations/:id/messages')
  listMessages(
    @Param('id') id: string,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/dm/conversations/${encodeURIComponent(id)}/messages`,
      method: 'GET',
      query: { limit },
    });
  }

  @RateLimit({ limit: 60, windowSec: 60 })
  @Post('messages')
  sendMessage(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/dm/messages',
      method: 'POST',
      body,
    });
  }

  @Post('conversations/:id/read')
  markRead(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/dm/conversations/${encodeURIComponent(id)}/read`,
      method: 'POST',
      body,
    });
  }

  @Post('messages/:id/react')
  react(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/dm/messages/${encodeURIComponent(id)}/react`,
      method: 'POST',
      body,
    });
  }

  @Patch('settings')
  updateSettings(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/dm/settings',
      method: 'PATCH',
      body,
    });
  }
}
