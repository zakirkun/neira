import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  ApiResponse,
  MatchedContactUserDto,
  UserProfileDto,
  VideoFeedItemDto,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { UsersService, type ActiveUserSessionDto } from './users.service';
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

  @Get('users/me/blocks')
  async listBlocked(
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<UserProfileDto[]>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.listBlockedUsers(userId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('users/me/follow-requests')
  async listFollowRequests(
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<Array<{ requester: UserProfileDto; requestedAt: string }>>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.listFollowRequests(userId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Post('users/me/follow-requests/:requesterId/approve')
  async approveFollowRequest(
    @Param('requesterId') requesterId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ approved: true; requesterId: string }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.approveFollowRequest(userId, requesterId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Post('users/me/follow-requests/:requesterId/reject')
  async rejectFollowRequest(
    @Param('requesterId') requesterId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ rejected: true; requesterId: string }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.rejectFollowRequest(userId, requesterId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('users/me/sessions')
  async listSessions(
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<ActiveUserSessionDto[]>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.listActiveSessions(userId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Delete('users/me/sessions/:sessionId')
  async revokeSession(
    @Param('sessionId') sessionId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ revoked: true; id: string }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.revokeSession(userId, sessionId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('users/:username/videos')
  async getVideosByUsername(
    @Param('username') username: string,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<VideoFeedItemDto[]>> {
    const parsedLimit = limit ? Number(limit) : 24;
    const data = await this.usersService.getVideosByUsername(
      username,
      viewerId,
      Number.isFinite(parsedLimit) ? parsedLimit : 24,
    );
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Get('users/:username/likes')
  async getLikedVideosByUsername(
    @Param('username') username: string,
    @Query('limit') limit: string | undefined,
    @Headers('x-user-id') viewerId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<VideoFeedItemDto[]>> {
    const parsedLimit = limit ? Number(limit) : 24;
    const data = await this.usersService.getLikedVideosByUsername(
      username,
      viewerId,
      Number.isFinite(parsedLimit) ? parsedLimit : 24,
    );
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

  @Post('users/:id/block')
  async blockUser(
    @Param('id') targetId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ blocked: true }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.blockUser(userId, targetId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Delete('users/:id/block')
  async unblockUser(
    @Param('id') targetId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ blocked: false }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.unblockUser(userId, targetId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Post('users/:id/mute')
  async muteUser(
    @Param('id') targetId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ muted: true }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.muteUser(userId, targetId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }

  @Delete('users/:id/mute')
  async unmuteUser(
    @Param('id') targetId: string,
    @Headers('x-user-id') userId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ muted: false }>> {
    if (!userId) throw new UnauthorizedException({ code: 'UNAUTHORIZED', message: 'Missing user context' });
    const data = await this.usersService.unmuteUser(userId, targetId);
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
