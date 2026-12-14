import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type { ApiResponse, MatchedContactUserDto, UserProfileDto } from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { UsersService } from './users.service';
import { ContactsService } from './contacts.service';

@Controller('internal')
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly contactsService: ContactsService,
  ) {}

  @Post('contacts/match')
  async matchContacts(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<MatchedContactUserDto[]>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.contactsService.matchContacts(userId, body);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('users/me')
  async getMe(
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<UserProfileDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.getById(userId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Patch('users/me')
  async updateMe(
    @Headers('x-user-id') userId: string | undefined,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<UserProfileDto>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.updateMe(userId, body);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('users/:username')
  async getByUsername(
    @Param('username') username: string,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<UserProfileDto>> {
    const data = await this.usersService.getByUsername(username, viewerId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Post('users/:id/follow')
  async follow(
    @Param('id') targetId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ following: boolean; status: 'ACTIVE' | 'PENDING' }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.follow(userId, targetId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Delete('users/:id/follow')
  async unfollow(
    @Param('id') targetId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ following: false }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.unfollow(userId, targetId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
