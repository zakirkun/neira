import {
  bigserial,
  boolean,
  index,
  inet,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export const adminUsers = pgTable('admin_users', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: varchar('email', { length: 255 }).notNull().unique(),
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  fullName: varchar('full_name', { length: 120 }).notNull(),
  avatarUrl: text('avatar_url'),
  isActive: boolean('is_active').default(true).notNull(),
  isSuperAdmin: boolean('is_super_admin').default(false).notNull(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const roles = pgTable('roles', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 64 }).notNull().unique(),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description'),
  isSystem: boolean('is_system').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const permissions = pgTable('permissions', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 100 }).notNull().unique(),
  module: varchar('module', { length: 48 }).notNull(),
  resource: varchar('resource', { length: 48 }).notNull(),
  action: varchar('action', { length: 32 }).notNull(),
  description: text('description'),
});

export const adminUserRoles = pgTable(
  'admin_user_roles',
  {
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'cascade' }),
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    assignedAt: timestamp('assigned_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.adminUserId, table.roleId] })],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    roleId: uuid('role_id')
      .notNull()
      .references(() => roles.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.roleId, table.permissionId] })],
);

export const menus = pgTable(
  'menus',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    parentId: uuid('parent_id').references((): AnyPgColumn => menus.id, { onDelete: 'set null' }),
    code: varchar('code', { length: 64 }).notNull().unique(),
    label: varchar('label', { length: 80 }).notNull(),
    routePath: varchar('route_path', { length: 200 }).notNull(),
    iconKey: varchar('icon_key', { length: 64 }).notNull(),
    sectionGroup: varchar('section_group', { length: 32 }).default('OVERVIEW').notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    isVisible: boolean('is_visible').default(true).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_menus_parent_order').on(table.parentId, table.sortOrder)],
);

export const menuPermissions = pgTable(
  'menu_permissions',
  {
    menuId: uuid('menu_id')
      .notNull()
      .references(() => menus.id, { onDelete: 'cascade' }),
    permissionId: uuid('permission_id')
      .notNull()
      .references(() => permissions.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.menuId, table.permissionId] })],
);

export const moderationReports = pgTable(
  'moderation_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reporterUserId: uuid('reporter_user_id').notNull(),
    targetType: varchar('target_type', { length: 24 }).notNull(),
    targetId: uuid('target_id').notNull(),
    targetOwnerId: uuid('target_owner_id'),
    reasonCode: varchar('reason_code', { length: 32 }).notNull(),
    details: text('details'),
    priority: varchar('priority', { length: 16 }).default('MEDIUM').notNull(),
    status: varchar('status', { length: 16 }).default('OPEN').notNull(),
    assignedAdminId: uuid('assigned_admin_id').references(() => adminUsers.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => [index('idx_mod_queue').on(table.status, table.priority, table.createdAt)],
);

export const moderationActions = pgTable(
  'moderation_actions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportId: uuid('report_id').references(() => moderationReports.id, { onDelete: 'set null' }),
    adminUserId: uuid('admin_user_id')
      .notNull()
      .references(() => adminUsers.id),
    targetType: varchar('target_type', { length: 24 }).notNull(),
    targetId: uuid('target_id').notNull(),
    actionType: varchar('action_type', { length: 32 }).notNull(),
    reason: text('reason').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_mod_actions_target').on(table.targetType, table.targetId)],
);

export const userStrikes = pgTable(
  'user_strikes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').notNull(),
    moderationActionId: uuid('moderation_action_id')
      .notNull()
      .references(() => moderationActions.id, { onDelete: 'cascade' }),
    severityPoints: integer('severity_points').default(1).notNull(),
    reason: text('reason').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_user_strikes_user_exp').on(table.userId, table.expiresAt)],
);

export const transcodeJobs = pgTable(
  'transcode_jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    videoId: uuid('video_id').notNull().unique(),
    rawObjectKey: varchar('raw_object_key', { length: 512 }).notNull(),
    status: varchar('status', { length: 24 }).default('QUEUED').notNull(),
    attemptCount: integer('attempt_count').default(0).notNull(),
    durationMs: integer('duration_ms'),
    outputProfiles: jsonb('output_profiles').$type<Record<string, unknown>>(),
    errorMessage: text('error_message'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_transcode_jobs_status_created').on(table.status, table.createdAt)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    adminUserId: uuid('admin_user_id').references(() => adminUsers.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 120 }).notNull(),
    targetType: varchar('target_type', { length: 48 }),
    targetId: varchar('target_id', { length: 128 }),
    beforeState: jsonb('before_state').$type<Record<string, unknown>>(),
    afterState: jsonb('after_state').$type<Record<string, unknown>>(),
    ipAddress: inet('ip_address'),
    userAgent: varchar('user_agent', { length: 512 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_logs_created').on(table.createdAt),
    index('idx_audit_logs_admin').on(table.adminUserId, table.createdAt),
  ],
);

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    routingKey: varchar('routing_key', { length: 120 }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    correlationId: varchar('correlation_id', { length: 128 }),
    status: varchar('status', { length: 16 }).default('PENDING').notNull(),
    attempts: integer('attempts').default(0).notNull(),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (table) => [index('idx_outbox_events_status_created').on(table.status, table.createdAt)],
);
