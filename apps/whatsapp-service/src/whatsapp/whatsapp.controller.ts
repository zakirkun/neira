import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type {
  ApiResponse,
  WhatsAppMessageLogDto,
  WhatsAppSessionDto,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { BaileysSessionManager } from './baileys-session.manager';

@Controller('internal/whatsapp')
export class WhatsAppController {
  constructor(private readonly manager: BaileysSessionManager) {}

  @Get('sessions')
  listSessions(@Req() req: RequestWithCorrelation): ApiResponse<WhatsAppSessionDto[]> {
    return this.ok(this.manager.listSessions(), req);
  }

  @Post('sessions')
  createSession(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): ApiResponse<WhatsAppSessionDto> {
    return this.ok(this.manager.createSession(body), req);
  }

  @Get('sessions/:id')
  getSession(
    @Param('id') id: string,
    @Req() req: RequestWithCorrelation,
  ): ApiResponse<WhatsAppSessionDto> {
    return this.ok(this.manager.getSession(id), req);
  }

  @Post('sessions/:id/connect')
  @HttpCode(200)
  async connect(
    @Param('id') id: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<WhatsAppSessionDto>> {
    return this.ok(await this.manager.connectSession(id), req);
  }

  @Post('sessions/:id/disconnect')
  @HttpCode(200)
  async disconnect(
    @Param('id') id: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<WhatsAppSessionDto>> {
    return this.ok(await this.manager.disconnectSession(id), req);
  }

  @Post('sessions/:id/logout')
  @HttpCode(200)
  async logout(
    @Param('id') id: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<WhatsAppSessionDto>> {
    return this.ok(await this.manager.logoutSession(id), req);
  }

  @Delete('sessions/:id')
  async remove(
    @Param('id') id: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ deleted: true; id: string }>> {
    return this.ok(await this.manager.deleteSession(id), req);
  }

  @Post('messages/send')
  @HttpCode(200)
  async sendMessage(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<WhatsAppMessageLogDto>> {
    return this.ok(await this.manager.sendTextMessage(body), req);
  }

  @Get('logs')
  listLogs(
    @Query('limit') limit: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): ApiResponse<WhatsAppMessageLogDto[]> {
    const parsedLimit = limit ? Number(limit) : 50;
    return this.ok(this.manager.listLogs(Number.isFinite(parsedLimit) ? parsedLimit : 50), req);
  }

  private ok<T>(data: T, req: RequestWithCorrelation): ApiResponse<T> {
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
