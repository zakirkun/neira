import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  ApiResponse,
  DmConversationDto,
  DmMessageDto,
  DmPrivacy,
  SendDmMessageResponseDto,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { DmService } from './dm.service';

@Controller('internal/dm')
export class DmController {
  constructor(private readonly dmService: DmService) {}

  @Get('conversations')
  async listConversations(
    @Headers('x-user-id') userId: string | undefined,
    @Query('requests') requests: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<DmConversationDto[]>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const parsedLimit = limit ? Number(limit) : 30;
    const data = await this.dmService.listConversations(
      userId,
      requests === 'true',
      Number.isFinite(parsedLimit) ? parsedLimit : 30,
    );
    return this.ok(data, req);
  }

  @Post('conversations')
  async openConversation(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ conversationId: string; isRequest: boolean }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.dmService.openConversation(userId, body);
    return this.ok(data, req);
  }

  @Post('conversations/:id/accept')
  @HttpCode(200)
  async acceptRequest(
    @Param('id') conversationId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ) {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.dmService.acceptRequest(userId, conversationId);
    return this.ok(data, req);
  }

  @Get('conversations/:id/messages')
  async listMessages(
    @Param('id') conversationId: string,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<DmMessageDto[]>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const parsedLimit = limit ? Number(limit) : 40;
    const data = await this.dmService.listMessages(
      userId,
      conversationId,
      Number.isFinite(parsedLimit) ? parsedLimit : 40,
    );
    return this.ok(data, req);
  }

  @Post('messages')
  async sendMessage(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<SendDmMessageResponseDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.dmService.sendMessage(userId, body);
    return this.ok(data, req);
  }

  @Post('conversations/:id/read')
  @HttpCode(200)
  async markRead(
    @Param('id') conversationId: string,
    @Body() body: unknown,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ) {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.dmService.markRead(userId, conversationId, body);
    return this.ok(data, req);
  }

  @Post('messages/:id/react')
  @HttpCode(200)
  async toggleReaction(
    @Param('id') messageId: string,
    @Body() body: unknown,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ) {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.dmService.toggleReaction(userId, messageId, body);
    return this.ok(data, req);
  }

  @Patch('settings')
  async updateSettings(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ dmPrivacy: DmPrivacy }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.dmService.updateSettings(userId, body);
    return this.ok(data, req);
  }

  private ok<T>(data: T, req: RequestWithCorrelation): ApiResponse<T> {
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
