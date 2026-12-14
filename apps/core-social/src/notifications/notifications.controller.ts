import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { z } from 'zod';
import type { ApiResponse, NotificationDto } from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { parseWithSchema } from '../auth/auth.validation';
import { NotificationsService, type NotificationCategory } from './notifications.service';

const markReadSchema = z.object({
  notificationId: z.string().uuid().optional(),
  markAll: z.boolean().optional(),
});

@Controller('internal/notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  async list(
    @Headers('x-user-id') userId: string | undefined,
    @Query('category') category: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ items: NotificationDto[]; unreadCount: number }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const normalizedCat = (category?.toUpperCase() ?? 'ALL') as NotificationCategory;
    const parsedLimit = limit ? Number(limit) : 30;
    const data = await this.notificationsService.list(
      userId,
      normalizedCat,
      Number.isFinite(parsedLimit) ? parsedLimit : 30,
    );
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Post('mark-read')
  @HttpCode(200)
  async markRead(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ updated: boolean }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const dto = parseWithSchema(markReadSchema, body ?? {});
    const data = await this.notificationsService.markRead(userId, dto);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
