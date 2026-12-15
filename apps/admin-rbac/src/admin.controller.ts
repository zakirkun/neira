import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Headers,
  HttpCode,
  Ip,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  PERMISSIONS,
  type AdminAccessContext,
  type AdminDashboardOverviewDto,
  type AdminLoginResponseDto,
  type AdminStaffSummaryDto,
  type ApiResponse,
  type AuditLogDto,
  type FlatMenuItemDto,
  type ModerationActionDto,
  type ModerationReportDto,
  type PermissionDto,
  type RoleDetailDto,
  type TranscodeJobDto,
  type UserStrikeDto,
} from '@neira/contracts';
import { AdminAuthService } from './rbac/admin-auth.service';
import { RbacService } from './rbac/rbac.service';
import {
  PublicAdmin,
  RequireAdminPermission,
  RequireAnyAdminPermission,
  type AdminAuthenticatedRequest,
} from './rbac/admin-auth.guard';
import { ModerationService } from './moderation/moderation.service';
import { OpsService } from './ops/ops.service';
import { AuditService } from './audit/audit.service';

@Controller('internal/admin')
export class AdminRbacController {
  constructor(
    private readonly authService: AdminAuthService,
    private readonly rbacService: RbacService,
    private readonly moderationService: ModerationService,
    private readonly opsService: OpsService,
    private readonly auditService: AuditService,
  ) {}

  // --- Admin Authentication & Access Context ---

  @PublicAdmin()
  @Post('auth/login')
  @HttpCode(200)
  async login(
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<AdminLoginResponseDto>> {
    const data = await this.authService.login(body, { ipAddress: ip, userAgent });
    return this.ok(data, req);
  }

  @Get('auth/me')
  me(@Req() req: AdminAuthenticatedRequest): ApiResponse<AdminAccessContext> {
    return this.ok(req.adminAccess!, req);
  }

  @Post('auth/logout')
  @HttpCode(200)
  async logout(
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<{ loggedOut: true }>> {
    const data = await this.authService.logout(req.adminJwt, { ipAddress: ip, userAgent });
    return this.ok(data, req);
  }

  // --- Dashboard Overview ---

  @RequireAdminPermission(PERMISSIONS.DASHBOARD_OVERVIEW_READ)
  @Get('overview')
  async overview(
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<AdminDashboardOverviewDto>> {
    return this.ok(await this.opsService.getOverview(), req);
  }

  // --- Staff Management ---

  @RequireAdminPermission(PERMISSIONS.RBAC_ROLE_READ)
  @Get('staff')
  async listStaff(
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<AdminStaffSummaryDto[]>> {
    return this.ok(await this.authService.listStaff(), req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_ROLE_WRITE)
  @Post('staff')
  async createStaff(
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<AdminStaffSummaryDto>> {
    const data = await this.authService.createStaff(req.adminAccess!, body, {
      ipAddress: ip,
      userAgent,
    });
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_ROLE_WRITE)
  @Put('staff/:id/roles')
  async assignStaffRoles(
    @Param('id') id: string,
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<AdminStaffSummaryDto>> {
    const data = await this.authService.assignStaffRoles(req.adminAccess!, id, body, {
      ipAddress: ip,
      userAgent,
    });
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_ROLE_WRITE)
  @Patch('staff/:id')
  async updateStaff(
    @Param('id') id: string,
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<AdminStaffSummaryDto>> {
    const data = await this.authService.updateStaff(req.adminAccess!, id, body, {
      ipAddress: ip,
      userAgent,
    });
    return this.ok(data, req);
  }

  // --- Dynamic RBAC Roles, Permissions & Hierarchical Menus ---

  @RequireAnyAdminPermission(PERMISSIONS.RBAC_ROLE_READ, PERMISSIONS.RBAC_MENU_READ)
  @Get('rbac/permissions')
  async listPermissions(
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<PermissionDto[]>> {
    return this.ok(await this.rbacService.listPermissions(), req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_ROLE_READ)
  @Get('rbac/roles')
  async listRoles(
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<RoleDetailDto[]>> {
    return this.ok(await this.rbacService.listRoles(), req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_ROLE_WRITE)
  @Post('rbac/roles')
  async createRole(
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<RoleDetailDto>> {
    const data = await this.rbacService.createRole(req.adminAccess!.admin.id, body, {
      ipAddress: ip,
      userAgent,
    });
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_ROLE_WRITE)
  @Put('rbac/roles/:id/permissions')
  async updateRolePermissions(
    @Param('id') id: string,
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<RoleDetailDto>> {
    const data = await this.rbacService.updateRolePermissions(
      req.adminAccess!,
      id,
      body,
      { ipAddress: ip, userAgent },
    );
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_ROLE_WRITE)
  @Delete('rbac/roles/:id')
  async deleteRole(
    @Param('id') id: string,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<{ deleted: true; id: string }>> {
    const data = await this.rbacService.deleteRole(req.adminAccess!.admin.id, id, {
      ipAddress: ip,
      userAgent,
    });
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_MENU_READ)
  @Get('rbac/menus')
  async listMenus(
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<FlatMenuItemDto[]>> {
    return this.ok(await this.rbacService.listMenus(), req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_MENU_WRITE)
  @Post('rbac/menus')
  async createMenu(
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<FlatMenuItemDto>> {
    const data = await this.rbacService.createMenu(req.adminAccess!.admin.id, body, {
      ipAddress: ip,
      userAgent,
    });
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_MENU_WRITE)
  @Patch('rbac/menus/:id')
  async updateMenu(
    @Param('id') id: string,
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<FlatMenuItemDto>> {
    const data = await this.rbacService.updateMenu(req.adminAccess!.admin.id, id, body, {
      ipAddress: ip,
      userAgent,
    });
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.RBAC_MENU_WRITE)
  @Delete('rbac/menus/:id')
  async deleteMenu(
    @Param('id') id: string,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<{ deleted: true; id: string }>> {
    const data = await this.rbacService.deleteMenu(req.adminAccess!.admin.id, id, {
      ipAddress: ip,
      userAgent,
    });
    return this.ok(data, req);
  }

  // --- Moderation Queue & Strikes ---

  @RequireAdminPermission(PERMISSIONS.MODERATION_REPORT_READ)
  @Get('moderation/reports')
  async listReports(
    @Query('status') status: string | undefined,
    @Query('priority') priority: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<ModerationReportDto[]>> {
    const parsedLimit = limit ? Number(limit) : undefined;
    return this.ok(
      await this.moderationService.listReports({
        status,
        priority,
        limit: parsedLimit && Number.isFinite(parsedLimit) ? parsedLimit : undefined,
      }),
      req,
    );
  }

  @RequireAdminPermission(PERMISSIONS.MODERATION_REPORT_RESOLVE)
  @Post('moderation/reports')
  async createReport(
    @Body() body: unknown,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<ModerationReportDto>> {
    return this.ok(await this.moderationService.createReport(body), req);
  }

  @RequireAdminPermission(PERMISSIONS.MODERATION_REPORT_RESOLVE)
  @Post('moderation/reports/:id/resolve')
  @HttpCode(200)
  async resolveReport(
    @Param('id') id: string,
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<ModerationActionDto>> {
    const data = await this.moderationService.resolveReport(
      req.adminAccess!,
      id,
      body,
      { ipAddress: ip, userAgent, correlationId: req.correlationId },
    );
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.MODERATION_REPORT_RESOLVE)
  @Post('moderation/actions')
  async applyDirectAction(
    @Body() body: unknown,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<ModerationActionDto>> {
    const data = await this.moderationService.applyDirectAction(
      req.adminAccess!,
      body,
      { ipAddress: ip, userAgent, correlationId: req.correlationId },
    );
    return this.ok(data, req);
  }

  @RequireAdminPermission(PERMISSIONS.USERS_ACCOUNT_READ)
  @Get('moderation/strikes')
  async listStrikes(
    @Query('userId') userId: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<UserStrikeDto[]>> {
    return this.ok(await this.moderationService.listStrikes(userId), req);
  }

  // --- Transcode Ops Monitor & Manual Retry ---

  @RequireAdminPermission(PERMISSIONS.OPS_TRANSCODE_READ)
  @Get('ops/transcoding')
  async listTranscodeJobs(
    @Query('status') status: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<TranscodeJobDto[]>> {
    return this.ok(await this.opsService.listTranscodeJobs(status), req);
  }

  @RequireAdminPermission(PERMISSIONS.OPS_TRANSCODE_RETRY)
  @Post('ops/transcoding/:videoId/retry')
  @HttpCode(200)
  async retryTranscodeJob(
    @Param('videoId') videoId: string,
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<TranscodeJobDto>> {
    const data = await this.opsService.retryTranscodeJob(req.adminAccess!.admin.id, videoId, {
      ipAddress: ip,
      userAgent,
      correlationId: req.correlationId,
    });
    return this.ok(data, req);
  }

  // --- Immutable Audit Logs Viewer & CSV Export ---

  @RequireAdminPermission(PERMISSIONS.AUDIT_LOG_READ)
  @Get('audit-logs')
  async listAuditLogs(
    @Query('action') action: string | undefined,
    @Query('targetType') targetType: string | undefined,
    @Query('adminUserId') adminUserId: string | undefined,
    @Query('limit') limit: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<AuditLogDto[]>> {
    const parsedLimit = limit ? Number(limit) : 100;
    const data = await this.auditService.list({
      action,
      targetType,
      adminUserId,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 100,
    });
    return this.ok(data, req);
  }

  @Post('audit-logs/record')
  @HttpCode(200)
  async recordRelayedAudit(
    @Body()
    body: {
      action?: string;
      targetType?: string;
      targetId?: string;
      afterState?: Record<string, unknown>;
    },
    @Ip() ip: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AdminAuthenticatedRequest,
  ): Promise<ApiResponse<{ recorded: true }>> {
    if (body?.action) {
      await this.auditService.record({
        adminUserId: req.adminAccess!.admin.id,
        action: String(body.action).slice(0, 120),
        targetType: body.targetType ? String(body.targetType).slice(0, 48) : undefined,
        targetId: body.targetId ? String(body.targetId).slice(0, 128) : undefined,
        afterState: body.afterState,
        ipAddress: ip,
        userAgent,
      });
    }
    return this.ok({ recorded: true }, req);
  }

  @RequireAdminPermission(PERMISSIONS.AUDIT_LOG_READ)
  @Get('audit-logs/export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="neira-audit-logs.csv"')
  async exportAuditLogsCsv(
    @Query('action') action: string | undefined,
    @Query('targetType') targetType: string | undefined,
    @Query('adminUserId') adminUserId: string | undefined,
  ): Promise<string> {
    return this.auditService.exportCsv({ action, targetType, adminUserId });
  }

  private ok<T>(data: T, req: AdminAuthenticatedRequest): ApiResponse<T> {
    return {
      success: true,
      data,
      meta: { requestId: req.correlationId ?? 'unknown', timestamp: new Date().toISOString() },
    };
  }
}
