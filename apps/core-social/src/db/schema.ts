import {
  bigint,
  bigserial,
  boolean,
  customType,
  doublePrecision,
  index,
  inet,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

export interface GeoPointXY {
  x: number;
  y: number;
}

/**
 * PostGIS `geography(Point, 4326)` column type so `ST_DWithin(places.location, ...)`
 * uses `idx_places_location_gist` directly without a geometry->geography cast.
 */
const geographyPoint = customType<{ data: GeoPointXY; driverData: string }>({
  dataType() {
    return 'geography(Point, 4326)';
  },
  toDriver(value: GeoPointXY): string {
    return `SRID=4326;POINT(${value.x} ${value.y})`;
  },
  fromDriver(value: string): GeoPointXY {
    const match = /POINT\s*\(\s*([-0-9.]+)\s+([-0-9.]+)\s*\)/i.exec(value);
    if (match) {
      return { x: Number(match[1]), y: Number(match[2]) };
    }
    return { x: 0, y: 0 };
  },
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  username: varchar('username', { length: 50 }).notNull().unique(),
  email: varchar('email', { length: 255 }).unique(),
  phone: varchar('phone', { length: 32 }).unique(),
  phoneHash: varchar('phone_hash', { length: 64 }).unique(),
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  googleId: varchar('google_id', { length: 128 }).unique(),
  passwordHash: varchar('password_hash', { length: 255 }),
  displayName: varchar('display_name', { length: 100 }).notNull(),
  bio: text('bio'),
  avatarUrl: text('avatar_url'),
  avatarThumbhash: varchar('avatar_thumbhash', { length: 64 }),
  isVerified: boolean('is_verified').default(false).notNull(),
  isPrivate: boolean('is_private').default(false).notNull(),
  dmPrivacy: varchar('dm_privacy', { length: 16 }).default('MUTUALS').notNull(),
  status: varchar('status', { length: 16 }).default('ACTIVE').notNull(),
  followersCount: integer('followers_count').default(0).notNull(),
  followingCount: integer('following_count').default(0).notNull(),
  likesReceivedCount: bigint('likes_received_count', { mode: 'number' }).default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenFamilyId: uuid('token_family_id').defaultRandom().notNull(),
    refreshTokenHash: varchar('refresh_token_hash', { length: 255 }).notNull().unique(),
    deviceId: varchar('device_id', { length: 128 }),
    deviceName: varchar('device_name', { length: 128 }),
    platform: varchar('platform', { length: 16 }),
    fcmToken: varchar('fcm_token', { length: 512 }),
    ipAddress: inet('ip_address'),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedReason: varchar('revoked_reason', { length: 32 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_auth_sessions_user').on(table.userId),
    index('idx_auth_sessions_family').on(table.tokenFamilyId),
  ],
);

export const userTwoFactor = pgTable('user_two_factor', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  totpSecretEncrypted: text('totp_secret_encrypted').notNull(),
  isEnabled: boolean('is_enabled').default(false).notNull(),
  backupCodesHashes: jsonb('backup_codes_hashes').$type<string[]>().default([]).notNull(),
  enabledAt: timestamp('enabled_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const userPasskeys = pgTable(
  'user_passkeys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    credentialId: varchar('credential_id', { length: 512 }).notNull().unique(),
    publicKeySpkiBase64: text('public_key_spki_base64').notNull(),
    algorithm: integer('algorithm').default(-7).notNull(), // COSE ES256
    counter: bigint('counter', { mode: 'number' }).default(0).notNull(),
    deviceName: varchar('device_name', { length: 128 }).notNull(),
    transports: jsonb('transports').$type<string[]>().default([]).notNull(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_user_passkeys_user').on(table.userId)],
);

export const userInterests = pgTable(
  'user_interests',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tag: varchar('tag', { length: 64 }).notNull(),
    weight: real('weight').default(1.0).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.tag] })],
);

export const follows = pgTable(
  'follows',
  {
    followerId: uuid('follower_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    followingId: uuid('following_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 16 }).default('ACTIVE').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.followerId, table.followingId] }),
    index('idx_follows_following').on(table.followingId, table.status),
  ],
);

export const userBlocks = pgTable(
  'user_blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.blockerId, table.blockedId] }),
    index('idx_user_blocks_blocked').on(table.blockedId),
  ],
);

export const userMutes = pgTable(
  'user_mutes',
  {
    muterId: uuid('muter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mutedId: uuid('muted_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.muterId, table.mutedId] })],
);

export const places = pgTable(
  'places',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    slug: varchar('slug', { length: 120 }).notNull().unique(),
    name: varchar('name', { length: 160 }).notNull(),
    region: varchar('region', { length: 160 }).notNull(),
    countryCode: varchar('country_code', { length: 4 }).default('ID').notNull(),
    category: varchar('category', { length: 32 }).default('OTHER').notNull(),
    description: text('description'),
    coverUrl: text('cover_url'),
    coverThumbhash: varchar('cover_thumbhash', { length: 64 }),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    location: geographyPoint('location').notNull(),
    isVerified: boolean('is_verified').default(false).notNull(),
    isFeatured: boolean('is_featured').default(false).notNull(),
    videosCount: bigint('videos_count', { mode: 'number' }).default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_places_location_gist').using('gist', table.location)],
);

export const sounds = pgTable(
  'sounds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id),
    sourceVideoId: uuid('source_video_id'),
    title: varchar('title', { length: 200 }).notNull(),
    artistName: varchar('artist_name', { length: 120 }).notNull(),
    audioUrl: text('audio_url').notNull(),
    coverUrl: text('cover_url'),
    waveformPeaks: jsonb('waveform_peaks').$type<number[]>(),
    durationMs: integer('duration_ms').notNull(),
    isOriginal: boolean('is_original').default(true).notNull(),
    status: varchar('status', { length: 16 }).default('ACTIVE').notNull(),
    usageCount: bigint('usage_count', { mode: 'number' }).default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('uidx_sounds_source_video_id').on(table.sourceVideoId)],
);

export const videos = pgTable(
  'videos',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    soundId: uuid('sound_id').references(() => sounds.id),
    placeId: uuid('place_id').references(() => places.id),
    parentVideoId: uuid('parent_video_id').references((): AnyPgColumn => videos.id),
    replyCommentId: uuid('reply_comment_id'),
    remixType: varchar('remix_type', { length: 16 }).default('NONE').notNull(),
    remixMetadata: jsonb('remix_metadata').$type<Record<string, unknown>>(),
    caption: text('caption'),
    visibility: varchar('visibility', { length: 16 }).default('PUBLIC').notNull(),
    status: varchar('status', { length: 24 }).default('UPLOADING').notNull(),
    rawObjectKey: varchar('raw_object_key', { length: 512 }).notNull(),
    hlsMasterUrl: text('hls_master_url'),
    mp4FallbackUrl: text('mp4_fallback_url'),
    posterUrl: text('poster_url'),
    animatedPreviewUrl: text('animated_preview_url'),
    thumbhash: varchar('thumbhash', { length: 64 }),
    durationMs: integer('duration_ms'),
    width: integer('width'),
    height: integer('height'),
    aspectRatio: real('aspect_ratio'),
    allowComments: boolean('allow_comments').default(true).notNull(),
    allowDuet: boolean('allow_duet').default(true).notNull(),
    allowStitch: boolean('allow_stitch').default(true).notNull(),
    allowDownload: boolean('allow_download').default(true).notNull(),
    viewsCount: bigint('views_count', { mode: 'number' }).default(0).notNull(),
    likesCount: bigint('likes_count', { mode: 'number' }).default(0).notNull(),
    commentsCount: bigint('comments_count', { mode: 'number' }).default(0).notNull(),
    bookmarksCount: bigint('bookmarks_count', { mode: 'number' }).default(0).notNull(),
    sharesCount: bigint('shares_count', { mode: 'number' }).default(0).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_videos_feed_pub').on(table.status, table.visibility, table.publishedAt),
    index('idx_videos_author_pub').on(table.authorId, table.publishedAt),
    index('idx_videos_place_pub').on(table.placeId, table.publishedAt),
    index('idx_videos_sound_pub').on(table.soundId, table.publishedAt),
  ],
);

export const savedSounds = pgTable(
  'saved_sounds',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    soundId: uuid('sound_id')
      .notNull()
      .references(() => sounds.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.soundId] })],
);

export const hashtags = pgTable('hashtags', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 100 }).notNull().unique(),
  videosCount: bigint('videos_count', { mode: 'number' }).default(0).notNull(),
  viewsCount: bigint('views_count', { mode: 'number' }).default(0).notNull(),
  isFeatured: boolean('is_featured').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const videoHashtags = pgTable(
  'video_hashtags',
  {
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    hashtagId: uuid('hashtag_id')
      .notNull()
      .references(() => hashtags.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.videoId, table.hashtagId] })],
);

export const curatedCollections = pgTable('curated_collections', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: varchar('slug', { length: 120 }).notNull().unique(),
  title: varchar('title', { length: 160 }).notNull(),
  subtitle: text('subtitle'),
  coverUrl: text('cover_url'),
  regionTag: varchar('region_tag', { length: 80 }),
  placeId: uuid('place_id').references(() => places.id),
  isPublished: boolean('is_published').default(false).notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  curatedByAdminId: uuid('curated_by_admin_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const collectionVideos = pgTable(
  'collection_videos',
  {
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => curatedCollections.id, { onDelete: 'cascade' }),
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    sortOrder: integer('sort_order').default(0).notNull(),
    addedAt: timestamp('added_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.collectionId, table.videoId] })],
);

export const videoLikes = pgTable(
  'video_likes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.videoId] })],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id),
    parentCommentId: uuid('parent_comment_id').references((): AnyPgColumn => comments.id),
    videoReplyId: uuid('video_reply_id').references(() => videos.id),
    body: text('body').notNull(),
    isPinned: boolean('is_pinned').default(false).notNull(),
    likedByCreator: boolean('liked_by_creator').default(false).notNull(),
    likesCount: integer('likes_count').default(0).notNull(),
    repliesCount: integer('replies_count').default(0).notNull(),
    status: varchar('status', { length: 16 }).default('ACTIVE').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_comments_video_top').on(table.videoId, table.isPinned, table.likesCount, table.createdAt),
    index('idx_comments_parent').on(table.parentCommentId, table.createdAt),
  ],
);

export const commentLikes = pgTable(
  'comment_likes',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    commentId: uuid('comment_id')
      .notNull()
      .references(() => comments.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.commentId] })],
);

export const bookmarkFolders = pgTable('bookmark_folders', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 80 }).notNull(),
  isDefault: boolean('is_default').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const bookmarks = pgTable(
  'bookmarks',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    videoId: uuid('video_id')
      .notNull()
      .references(() => videos.id, { onDelete: 'cascade' }),
    folderId: uuid('folder_id').references(() => bookmarkFolders.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.videoId] })],
);

export const watchEvents = pgTable('watch_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id').references(() => users.id),
  videoId: uuid('video_id')
    .notNull()
    .references(() => videos.id, { onDelete: 'cascade' }),
  watchDurationMs: integer('watch_duration_ms').notNull(),
  completionRatio: real('completion_ratio').notNull(),
  didLoop: boolean('did_loop').default(false).notNull(),
  didSkipFast: boolean('did_skip_fast').default(false).notNull(),
  sourceFeed: varchar('source_feed', { length: 24 }).default('FOR_YOU').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: uuid('id').defaultRandom().primaryKey(),
  pairKey: varchar('pair_key', { length: 128 }).notNull().unique(),
  isRequest: boolean('is_request').default(false).notNull(),
  lastMessageId: uuid('last_message_id'),
  lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const conversationParticipants = pgTable(
  'conversation_participants',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lastReadMessageId: uuid('last_read_message_id'),
    isMuted: boolean('is_muted').default(false).notNull(),
    isAccepted: boolean('is_accepted').default(true).notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.userId] })],
);

export const messages = pgTable(
  'messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => users.id),
    msgType: varchar('msg_type', { length: 20 }).default('TEXT').notNull(),
    body: text('body'),
    sharedVideoId: uuid('shared_video_id').references(() => videos.id, { onDelete: 'set null' }),
    mediaUrl: text('media_url'),
    reactions: jsonb('reactions').$type<Record<string, string>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('idx_messages_conv_created').on(table.conversationId, table.createdAt)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recipientId: uuid('recipient_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => users.id),
    type: varchar('type', { length: 24 }).notNull(),
    entityType: varchar('entity_type', { length: 24 }),
    entityId: uuid('entity_id'),
    previewText: text('preview_text'),
    thumbnailUrl: text('thumbnail_url'),
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_notif_recipient_unread').on(table.recipientId, table.isRead, table.createdAt),
  ],
);
