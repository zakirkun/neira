import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type {
  AdminCollectionRowDto,
  AdminPlaceRowDto,
  AdminSocialUserRowDto,
  AdminSoundRowDto,
  AdminVideoRowDto,
  ApiResponse,
} from '@neira/contracts';
import type { RequestWithCorrelation } from '@neira/common';
import { AdminContentService } from './admin-content.service';

@Controller('internal/admin/content')
export class AdminContentController {
  constructor(private readonly service: AdminContentService) {}

  @Get('users')
  async listUsers(
    @Query('q') q: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AdminSocialUserRowDto[]>> {
    return this.ok(await this.service.listUsers(q), req);
  }

  @Post('users/:id/status')
  @HttpCode(200)
  async setUserStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ id: string; status: string }>> {
    return this.ok(await this.service.setUserStatus(id, body), req);
  }

  @Get('videos')
  async listVideos(
    @Query('q') q: string | undefined,
    @Query('status') status: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AdminVideoRowDto[]>> {
    return this.ok(await this.service.listVideos(q, status), req);
  }

  @Post('videos/:id/moderate')
  @HttpCode(200)
  async moderateVideo(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ id: string; status: string }>> {
    return this.ok(await this.service.moderateVideo(id, body), req);
  }

  @Get('sounds')
  async listSounds(
    @Query('q') q: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AdminSoundRowDto[]>> {
    return this.ok(await this.service.listSounds(q), req);
  }

  @Post('sounds/:id/mute')
  @HttpCode(200)
  async setSoundMuted(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ id: string; isMuted: boolean }>> {
    return this.ok(await this.service.setSoundMuted(id, body), req);
  }

  @Get('places')
  async listPlaces(@Req() req: RequestWithCorrelation): Promise<ApiResponse<AdminPlaceRowDto[]>> {
    return this.ok(await this.service.listPlaces(), req);
  }

  @Post('places')
  async createPlace(
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AdminPlaceRowDto>> {
    return this.ok(await this.service.createPlace(body), req);
  }

  @Patch('places/:id')
  async updatePlace(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AdminPlaceRowDto>> {
    return this.ok(await this.service.updatePlace(id, body), req);
  }

  @Delete('places/:id')
  async deletePlace(
    @Param('id') id: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ deleted: true; id: string }>> {
    return this.ok(await this.service.deletePlace(id), req);
  }

  @Get('collections')
  async listCollections(
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AdminCollectionRowDto[]>> {
    return this.ok(await this.service.listCollections(), req);
  }

  @Post('collections')
  async createCollection(
    @Body() body: unknown,
    @Headers('x-admin-actor-id') actorId: string | undefined,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AdminCollectionRowDto>> {
    return this.ok(await this.service.createCollection(body, actorId), req);
  }

  @Patch('collections/:id')
  async updateCollection(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<AdminCollectionRowDto>> {
    return this.ok(await this.service.updateCollection(id, body), req);
  }

  @Post('collections/:id/videos')
  @HttpCode(200)
  async addVideoToCollection(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ collectionId: string; videoId: string }>> {
    return this.ok(await this.service.addVideoToCollection(id, body), req);
  }

  @Delete('collections/:id')
  async deleteCollection(
    @Param('id') id: string,
    @Req() req: RequestWithCorrelation,
  ): Promise<ApiResponse<{ deleted: true; id: string }>> {
    return this.ok(await this.service.deleteCollection(id), req);
  }

  private ok<T>(data: T, req: RequestWithCorrelation): ApiResponse<T> {
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
