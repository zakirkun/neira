import type { AdminAccessContext, MenuNode, MenuSectionGroup, PermissionCode } from '../rbac/permissions.js';

export interface AdminLoginRequestDto {
  email: string;
  password: string;
}

export interface AdminLoginResponseDto {
  accessToken: string;
  expiresInSec: number;
  access: AdminAccessContext;
}

export interface AdminStaffSummaryDto {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  isActive: boolean;
  isSuperAdmin: boolean;
  roles: Array<{ id: string; code: string; name: string }>;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface CreateAdminStaffRequestDto {
  email: string;
  password: string;
  fullName: string;
  isSuperAdmin?: boolean;
  roleIds?: string[];
}

export interface PermissionDto {
  id: string;
  code: PermissionCode;
  module: string;
  resource: string;
  action: string;
  description: string | null;
}

export interface RoleDetailDto {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: PermissionCode[];
  assignedStaffCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRoleRequestDto {
  code: string;
  name: string;
  description?: string;
  permissionCodes?: PermissionCode[];
}

export interface UpdateRolePermissionsRequestDto {
  permissionCodes: PermissionCode[];
}

export interface FlatMenuItemDto extends Omit<MenuNode, 'children'> {
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMenuRequestDto {
  parentId?: string | null;
  code: string;
  label: string;
  routePath: string;
  iconKey: string;
  sectionGroup: MenuSectionGroup;
  sortOrder?: number;
  isVisible?: boolean;
  requiredPermissions?: PermissionCode[];
}

export interface UpdateMenuRequestDto {
  parentId?: string | null;
  label?: string;
  routePath?: string;
  iconKey?: string;
  sectionGroup?: MenuSectionGroup;
  sortOrder?: number;
  isVisible?: boolean;
  isActive?: boolean;
  requiredPermissions?: PermissionCode[];
}

export type ModerationTargetType = 'VIDEO' | 'COMMENT' | 'USER' | 'SOUND' | 'DM_MESSAGE';
export type ModerationPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type ModerationReportStatus = 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'DISMISSED';
export type ModerationActionType =
  | 'DISMISS'
  | 'SHADOW_RESTRICT'
  | 'REMOVE_VIDEO'
  | 'STRIKE_USER'
  | 'SUSPEND_USER'
  | 'BAN_USER'
  | 'MUTE_SOUND';

export interface ModerationReportDto {
  id: string;
  reporterUserId: string;
  targetType: ModerationTargetType;
  targetId: string;
  targetOwnerId: string | null;
  reasonCode: string;
  details: string | null;
  priority: ModerationPriority;
  status: ModerationReportStatus;
  assignedAdminId: string | null;
  playbackPreviewUrl?: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface CreateModerationReportRequestDto {
  reporterUserId: string;
  targetType: ModerationTargetType;
  targetId: string;
  targetOwnerId?: string;
  reasonCode: string;
  details?: string;
  priority?: ModerationPriority;
}

export interface ResolveModerationReportRequestDto {
  actionType: ModerationActionType;
  reason: string;
  severityPoints?: number;
  suspendDurationHours?: number;
}

export interface ModerationActionDto {
  id: string;
  reportId: string | null;
  adminUserId: string;
  targetType: ModerationTargetType;
  targetId: string;
  actionType: ModerationActionType;
  reason: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface UserStrikeDto {
  id: string;
  userId: string;
  moderationActionId: string;
  severityPoints: number;
  reason: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface TranscodeJobDto {
  id: string;
  videoId: string;
  rawObjectKey: string;
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  attemptCount: number;
  durationMs: number | null;
  outputProfiles: Record<string, unknown> | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface AuditLogDto {
  id: number;
  adminUserId: string | null;
  adminEmail: string | null;
  adminName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AdminDashboardOverviewDto {
  openReportsCount: number;
  urgentReportsCount: number;
  failedTranscodeJobsCount: number;
  queuedTranscodeJobsCount: number;
  activeStrikesCount: number;
  totalRolesCount: number;
  totalMenusCount: number;
  totalStaffCount: number;
  recentAuditLogs: AuditLogDto[];
}

export interface AdminSocialUserRowDto {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  status: string;
  isVerified: boolean;
  followersCount: number;
  likesReceivedCount: number;
  createdAt: string;
}

export interface AdminVideoRowDto {
  id: string;
  authorId: string;
  authorUsername: string;
  caption: string | null;
  status: string;
  visibility: string;
  hlsMasterUrl: string | null;
  posterUrl: string | null;
  viewsCount: number;
  likesCount: number;
  createdAt: string;
}

export interface AdminSoundRowDto {
  id: string;
  title: string;
  artistName: string | null;
  durationMs: number;
  usageCount: number;
  isMuted: boolean;
  isOriginal: boolean;
  createdAt: string;
}

export interface AdminPlaceRowDto {
  id: string;
  slug: string;
  name: string;
  region: string;
  countryCode: string;
  category: string;
  description: string | null;
  coverUrl: string | null;
  latitude: number;
  longitude: number;
  isVerified: boolean;
  isFeatured: boolean;
  videosCount: number;
  createdAt: string;
}

export interface AdminCollectionRowDto {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  description: string | null;
  coverUrl: string | null;
  placeId: string | null;
  isFeatured: boolean;
  sortOrder: number;
  itemsCount: number;
  createdAt: string;
}
