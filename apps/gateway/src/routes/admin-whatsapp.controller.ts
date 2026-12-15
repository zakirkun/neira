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
import { PERMISSIONS } from '@neira/contracts';
import { Public, RateLimit } from '../auth/auth.decorators';
import { AdminInternalGuard } from '../auth/admin-internal.guard';
import {
  AdminGatewayRbacGuard,
  RequireGatewayAdminPermission,
} from '../auth/admin-gateway-rbac.guard';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { DownstreamClientService } from '../proxy/downstream-client.service';

@Public()
@UseGuards(AdminInternalGuard, AdminGatewayRbacGuard)
@Controller('admin/whatsapp')
export class AdminWhatsAppGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_SESSION_READ)
  @Get('sessions')
  listSessions(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: '/internal/whatsapp/sessions',
      method: 'GET',
      timeoutMs: 6000,
    });
  }

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_SESSION_MANAGE)
  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('sessions')
  createSession(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: '/internal/whatsapp/sessions',
      method: 'POST',
      body,
      timeoutMs: 8000,
      audit: { action: 'WHATSAPP_SESSION_CREATED', targetType: 'WHATSAPP_SESSION' },
    });
  }

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_SESSION_READ)
  @Get('sessions/:id')
  getSession(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}`,
      method: 'GET',
      timeoutMs: 6000,
    });
  }

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_SESSION_MANAGE)
  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('sessions/:id/connect')
  connect(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}/connect`,
      method: 'POST',
      timeoutMs: 15000,
      audit: { action: 'WHATSAPP_SESSION_CONNECTED', targetType: 'WHATSAPP_SESSION', targetId: id },
    });
  }

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_SESSION_MANAGE)
  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('sessions/:id/disconnect')
  disconnect(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}/disconnect`,
      method: 'POST',
      timeoutMs: 10000,
      audit: { action: 'WHATSAPP_SESSION_DISCONNECTED', targetType: 'WHATSAPP_SESSION', targetId: id },
    });
  }

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_SESSION_MANAGE)
  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('sessions/:id/logout')
  logout(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}/logout`,
      method: 'POST',
      timeoutMs: 12000,
      audit: { action: 'WHATSAPP_SESSION_LOGGED_OUT', targetType: 'WHATSAPP_SESSION', targetId: id },
    });
  }

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_SESSION_MANAGE)
  @RateLimit({ limit: 30, windowSec: 60 })
  @Delete('sessions/:id')
  remove(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: `/internal/whatsapp/sessions/${encodeURIComponent(id)}`,
      method: 'DELETE',
      timeoutMs: 10000,
      audit: { action: 'WHATSAPP_SESSION_DELETED', targetType: 'WHATSAPP_SESSION', targetId: id },
    });
  }

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_MESSAGE_SEND)
  @RateLimit({ limit: 30, windowSec: 60 })
  @Post('messages/send')
  sendMessage(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'whatsapp',
      path: '/internal/whatsapp/messages/send',
      method: 'POST',
      body,
      timeoutMs: 15000,
      audit: { action: 'WHATSAPP_MESSAGE_SENT', targetType: 'WHATSAPP_MESSAGE' },
    });
  }

  @RequireGatewayAdminPermission(PERMISSIONS.WHATSAPP_SESSION_READ)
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
