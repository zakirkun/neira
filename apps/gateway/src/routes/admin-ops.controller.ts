import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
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
@Controller('admin')
export class AdminOpsGatewayController {
  constructor(private readonly downstream: DownstreamClientService) {}

  // --- Admin Auth, Staff & Dynamic RBAC (admin-rbac-service) ---

  @RateLimit({ limit: 20, windowSec: 60 })
  @Post('auth/login')
  login(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/auth/login',
      method: 'POST',
      body,
    });
  }

  @Get('auth/me')
  me(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/auth/me',
      method: 'GET',
    });
  }

  @Get('overview')
  overview(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/overview',
      method: 'GET',
      timeoutMs: 6000,
    });
  }

  @Get('staff')
  listStaff(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/staff',
      method: 'GET',
    });
  }

  @Post('staff')
  createStaff(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/staff',
      method: 'POST',
      body,
    });
  }

  @Put('staff/:id/roles')
  assignStaffRoles(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: `/internal/admin/staff/${encodeURIComponent(id)}/roles`,
      method: 'PUT',
      body,
    });
  }

  @Get('rbac/permissions')
  listPermissions(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/rbac/permissions',
      method: 'GET',
    });
  }

  @Get('rbac/roles')
  listRoles(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/rbac/roles',
      method: 'GET',
    });
  }

  @Post('rbac/roles')
  createRole(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/rbac/roles',
      method: 'POST',
      body,
    });
  }

  @Put('rbac/roles/:id/permissions')
  updateRolePermissions(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: `/internal/admin/rbac/roles/${encodeURIComponent(id)}/permissions`,
      method: 'PUT',
      body,
    });
  }

  @Delete('rbac/roles/:id')
  deleteRole(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: `/internal/admin/rbac/roles/${encodeURIComponent(id)}`,
      method: 'DELETE',
    });
  }

  @Get('rbac/menus')
  listMenus(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/rbac/menus',
      method: 'GET',
    });
  }

  @Post('rbac/menus')
  createMenu(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/rbac/menus',
      method: 'POST',
      body,
    });
  }

  @Patch('rbac/menus/:id')
  updateMenu(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: `/internal/admin/rbac/menus/${encodeURIComponent(id)}`,
      method: 'PATCH',
      body,
    });
  }

  @Delete('rbac/menus/:id')
  deleteMenu(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: `/internal/admin/rbac/menus/${encodeURIComponent(id)}`,
      method: 'DELETE',
    });
  }

  // --- Moderation, Strikes, Transcode Ops & Audit Logs ---

  @Get('moderation/reports')
  listReports(
    @Query('status') status: string | undefined,
    @Query('priority') priority: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/moderation/reports',
      method: 'GET',
      query: { status, priority },
    });
  }

  @Post('moderation/reports')
  createReport(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/moderation/reports',
      method: 'POST',
      body,
    });
  }

  @Post('moderation/reports/:id/resolve')
  resolveReport(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: `/internal/admin/moderation/reports/${encodeURIComponent(id)}/resolve`,
      method: 'POST',
      body,
    });
  }

  @Post('moderation/actions')
  applyDirectAction(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/moderation/actions',
      method: 'POST',
      body,
    });
  }

  @Get('moderation/strikes')
  listStrikes(
    @Query('userId') userId: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/moderation/strikes',
      method: 'GET',
      query: { userId },
    });
  }

  @Get('ops/transcoding')
  listTranscodeJobs(
    @Query('status') status: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/ops/transcoding',
      method: 'GET',
      query: { status },
    });
  }

  @Post('ops/transcoding/:videoId/retry')
  retryTranscodeJob(
    @Param('videoId') videoId: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: `/internal/admin/ops/transcoding/${encodeURIComponent(videoId)}/retry`,
      method: 'POST',
    });
  }

  @Get('audit-logs')
  listAuditLogs(
    @Query('action') action: string | undefined,
    @Query('targetType') targetType: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/audit-logs',
      method: 'GET',
      query: { action, targetType, limit },
    });
  }

  @Get('audit-logs/export.csv')
  exportAuditLogsCsv(
    @Query('action') action: string | undefined,
    @Query('targetType') targetType: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'admin-rbac',
      path: '/internal/admin/audit-logs/export.csv',
      method: 'GET',
      query: { action, targetType },
      timeoutMs: 12000,
    });
  }

  // --- Content & Banda Neira Curation Management (core-social-service) ---

  @Get('content/users')
  listSocialUsers(
    @Query('q') q: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/admin/content/users',
      method: 'GET',
      query: { q },
    });
  }

  @Post('content/users/:id/status')
  setSocialUserStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/admin/content/users/${encodeURIComponent(id)}/status`,
      method: 'POST',
      body,
    });
  }

  @Get('content/videos')
  listSocialVideos(
    @Query('q') q: string | undefined,
    @Query('status') status: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/admin/content/videos',
      method: 'GET',
      query: { q, status },
    });
  }

  @Post('content/videos/:id/moderate')
  moderateSocialVideo(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/admin/content/videos/${encodeURIComponent(id)}/moderate`,
      method: 'POST',
      body,
    });
  }

  @Get('content/sounds')
  listSocialSounds(
    @Query('q') q: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/admin/content/sounds',
      method: 'GET',
      query: { q },
    });
  }

  @Post('content/sounds/:id/mute')
  muteSocialSound(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/admin/content/sounds/${encodeURIComponent(id)}/mute`,
      method: 'POST',
      body,
    });
  }

  @Get('content/places')
  listPlaces(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/admin/content/places',
      method: 'GET',
    });
  }

  @Post('content/places')
  createPlace(@Body() body: unknown, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/admin/content/places',
      method: 'POST',
      body,
    });
  }

  @Patch('content/places/:id')
  updatePlace(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/admin/content/places/${encodeURIComponent(id)}`,
      method: 'PATCH',
      body,
    });
  }

  @Delete('content/places/:id')
  deletePlace(@Param('id') id: string, @Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/admin/content/places/${encodeURIComponent(id)}`,
      method: 'DELETE',
    });
  }

  @Get('content/collections')
  listCollections(@Req() req: AuthenticatedRequest, @Res() res: Response) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/admin/content/collections',
      method: 'GET',
    });
  }

  @Post('content/collections')
  createCollection(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: '/internal/admin/content/collections',
      method: 'POST',
      body,
    });
  }

  @Patch('content/collections/:id')
  updateCollection(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/admin/content/collections/${encodeURIComponent(id)}`,
      method: 'PATCH',
      body,
    });
  }

  @Post('content/collections/:id/videos')
  addVideoToCollection(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/admin/content/collections/${encodeURIComponent(id)}/videos`,
      method: 'POST',
      body,
    });
  }

  @Delete('content/collections/:id')
  deleteCollection(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ) {
    return this.downstream.forward(req, res, {
      target: 'core-social',
      path: `/internal/admin/content/collections/${encodeURIComponent(id)}`,
      method: 'DELETE',
    });
  }
}
