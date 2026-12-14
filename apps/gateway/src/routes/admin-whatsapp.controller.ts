import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Public, RateLimit } from '../auth/auth.decorators';
import { AdminInternalGuard } from '../auth/admin-internal.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Public()
@UseGuards(AdminInternalGuard)
@Controller('admin/whatsapp')
export class AdminWhatsAppGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @Get('sessions')
  listSessions(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: '/internal/whatsapp/sessions',
      method: 'GET',
      timeoutMs: 6000,
    });
  }

  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('sessions')
  createSession(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: '/internal/whatsapp/sessions',
      method: 'POST',
      body,
      timeoutMs: 8000,
    });
  }

  @Get('sessions/:id')
  getSession(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}`,
      method: 'GET',
      timeoutMs: 6000,
    });
  }

  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('sessions/:id/connect')
  connect(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}/connect`,
      method: 'POST',
      timeoutMs: 15000,
    });
  }

  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('sessions/:id/disconnect')
  disconnect(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}/disconnect`,
      method: 'POST',
      timeoutMs: 10000,
    });
  }

  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('sessions/:id/logout')
  logout(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}/logout`,
      method: 'POST',
      timeoutMs: 12000,
    });
  }

  @RateLimit({ limit: 30, windowSec: 60 })
  @Delete('sessions/:id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}`,
      method: 'DELETE',
      timeoutMs: 10000,
    });
  }

  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('messages/send')
  sendMessage(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: '/internal/whatsapp/messages/send',
      method: 'POST',
      body,
      timeoutMs: 15000,
    });
  }

  @Get('logs')
  listLogs(
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: '/internal/whatsapp/logs',
      method: 'GET',
      query: { limit },
      timeoutMs: 6000,
    });
  }
}
