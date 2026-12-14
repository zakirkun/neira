# Neira — Entity Relationship Diagram (ERD) & Data Architecture

This document defines the relational database schema (PostgreSQL 16 + PostGIS), logical database/schema isolation for our **Lean 4-Service Split**, Redis keyspace design, and MinIO object storage structure.

---

## 1. Database Isolation Strategy (Lean 4-Service Split)

All relational data runs on PostgreSQL (single cluster in local Docker, independently scalable instances in production) with strict **logical database / schema boundaries** so services never query each other's tables directly:

| Service | PostgreSQL Schema / DB | Owned Domains |
| :--- | :--- | :--- |
| `core-social-service` | `neira_social` | Users, Auth Sessions, Follows, Videos, Video Media Renditions, Sounds, Remixes, Comments, Likes, Bookmarks, Hashtags, Places, Curated Collections, Direct Messages, Notifications, Watch Telemetry |
| `admin-rbac-service` | `neira_admin` | Admin Users, Roles, Permissions, Role-Permissions, Dynamic Menus, Menu-Permissions, Moderation Reports, Moderation Actions, User Strikes, Transcode Job Tracking, Audit Logs |
| `media-worker-service` | *(Stateless)* | Consumes/produces RabbitMQ events; writes assets directly to MinIO |
| `gateway-service` | *(Stateless + Redis)* | Rate limits, JWT revocation cache, WebSocket presence & routing |

> **Cross-Service References:** Entities in `neira_admin` reference `core-social-service` IDs (`target_id`, `user_id`, `video_id`) as UUID foreign references without cross-database SQL foreign keys; consistency is maintained via RabbitMQ events and internal RPC/HTTP lookups.

---

## 2. ERD Diagrams (By Bounded Context)

### 2.1 Auth, Users & Social Graph (`neira_social`)

```mermaid
erDiagram
    USERS ||--o{ AUTH_SESSIONS : has
    USERS ||--o{ USER_INTERESTS : selects
    USERS ||--o{ FOLLOWS : follower
    USERS ||--o{ FOLLOWS : followee
    USERS ||--o{ USER_BLOCKS : blocks

    USERS {
        uuid id PK
        varchar username UK
        varchar email UK
        varchar phone UK
        varchar password_hash
        varchar display_name
        text bio
        text avatar_url
        varchar avatar_thumbhash
        boolean is_verified
        boolean is_private
        varchar dm_privacy "EVERYONE|MUTUALS|NONE"
        varchar status "ACTIVE|SUSPENDED|BANNED|DELETED"
        int followers_count
        int following_count
        bigint likes_received_count
        timestamptz created_at
        timestamptz updated_at
    }

    AUTH_SESSIONS {
        uuid id PK
        uuid user_id FK
        varchar refresh_token_hash UK
        varchar device_id
        varchar device_name
        varchar platform "IOS|ANDROID|WEB"
        varchar fcm_token
        inet ip_address
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }

    USER_INTERESTS {
        uuid user_id PK,FK
        varchar tag PK
        float weight
        timestamptz updated_at
    }

    FOLLOWS {
        uuid follower_id PK,FK
        uuid following_id PK,FK
        varchar status "ACTIVE|PENDING"
        timestamptz created_at
    }

    USER_BLOCKS {
        uuid blocker_id PK,FK
        uuid blocked_id PK,FK
        timestamptz created_at
    }
```

---

### 2.2 Videos, Media Renditions, Sounds, Remixes & Places (`neira_social`)

```mermaid
erDiagram
    USERS ||--o{ VIDEOS : creates
    SOUNDS ||--o{ VIDEOS : used_by
    USERS ||--o{ SOUNDS : original_creator
    PLACES ||--o{ VIDEOS : tagged_at
    VIDEOS ||--o{ VIDEOS : remix_parent
    VIDEOS ||--o{ VIDEO_HASHTAGS : tagged_with
    HASHTAGS ||--o{ VIDEO_HASHTAGS : contains
    CURATED_COLLECTIONS ||--o{ COLLECTION_VIDEOS : includes
    VIDEOS ||--o{ COLLECTION_VIDEOS : featured_in
    USERS ||--o{ SAVED_SOUNDS : saves
    SOUNDS ||--o{ SAVED_SOUNDS : saved_by

    VIDEOS {
        uuid id PK
        uuid author_id FK
        uuid sound_id FK
        uuid place_id FK
        uuid parent_video_id FK "Nullable for Duet/Stitch"
        uuid reply_comment_id FK "Nullable for Video Reply"
        varchar remix_type "NONE|DUET|STITCH|VIDEO_REPLY"
        jsonb remix_metadata "layout, stitch_start_ms, stitch_end_ms"
        text caption
        varchar visibility "PUBLIC|FOLLOWERS|PRIVATE"
        varchar status "UPLOADING|PROCESSING|PUBLISHED|SHADOW_RESTRICTED|REMOVED|FAILED"
        varchar raw_object_key
        text hls_master_url
        text mp4_fallback_url
        text poster_url
        text animated_preview_url
        varchar thumbhash
        int duration_ms
        int width
        int height
        float aspect_ratio
        boolean allow_comments
        boolean allow_duet
        boolean allow_stitch
        boolean allow_download
        bigint views_count
        bigint likes_count
        bigint comments_count
        bigint bookmarks_count
        bigint shares_count
        timestamptz published_at
        timestamptz created_at
        timestamptz deleted_at
    }

    SOUNDS {
        uuid id PK
        uuid creator_id FK
        uuid source_video_id FK
        varchar title
        varchar artist_name
        text audio_url
        text cover_url
        jsonb waveform_peaks
        int duration_ms
        boolean is_original
        varchar status "ACTIVE|MUTED|REMOVED"
        bigint usage_count
        timestamptz created_at
    }

    SAVED_SOUNDS {
        uuid user_id PK,FK
        uuid sound_id PK,FK
        timestamptz created_at
    }

    HASHTAGS {
        uuid id PK
        varchar name UK "Normalized lowercase"
        bigint videos_count
        bigint views_count
        boolean is_featured
        timestamptz created_at
    }

    VIDEO_HASHTAGS {
        uuid video_id PK,FK
        uuid hashtag_id PK,FK
    }

    PLACES {
        uuid id PK
        varchar slug UK
        varchar name
        varchar region "e.g. Banda Neira, Maluku"
        varchar country_code "e.g. ID"
        varchar category "ISLAND|HERITAGE|CULINARY|NATURE|CITY|OTHER"
        text description
        text cover_url
        varchar cover_thumbhash
        double latitude
        double longitude
        geography location "PostGIS Point 4326"
        boolean is_verified
        boolean is_featured
        bigint videos_count
        timestamptz created_at
    }

    CURATED_COLLECTIONS {
        uuid id PK
        varchar slug UK
        varchar title
        text subtitle
        text cover_url
        varchar region_tag
        uuid place_id FK "Optional anchor place"
        boolean is_published
        int sort_order
        uuid curated_by_admin_id
        timestamptz created_at
        timestamptz updated_at
    }

    COLLECTION_VIDEOS {
        uuid collection_id PK,FK
        uuid video_id PK,FK
        int sort_order
        timestamptz added_at
    }
```

---

### 2.3 Engagement, Bookmarks, Telemetry, DM & Notifications (`neira_social`)

```mermaid
erDiagram
    USERS ||--o{ VIDEO_LIKES : likes
    VIDEOS ||--o{ VIDEO_LIKES : liked_by
    USERS ||--o{ COMMENTS : writes
    VIDEOS ||--o{ COMMENTS : has
    COMMENTS ||--o{ COMMENTS : replies_to
    USERS ||--o{ COMMENT_LIKES : likes
    COMMENTS ||--o{ COMMENT_LIKES : liked_by
    USERS ||--o{ BOOKMARK_FOLDERS : owns
    BOOKMARK_FOLDERS ||--o{ BOOKMARKS : groups
    USERS ||--o{ BOOKMARKS : saves
    VIDEOS ||--o{ BOOKMARKS : bookmarked
    USERS ||--o{ WATCH_EVENTS : generates
    VIDEOS ||--o{ WATCH_EVENTS : watched
    USERS ||--o{ CONVERSATION_PARTICIPANTS : joins
    CONVERSATIONS ||--o{ CONVERSATION_PARTICIPANTS : has
    CONVERSATIONS ||--o{ MESSAGES : contains
    USERS ||--o{ MESSAGES : sends
    USERS ||--o{ NOTIFICATIONS : receives

    VIDEO_LIKES {
        uuid user_id PK,FK
        uuid video_id PK,FK
        timestamptz created_at
    }

    COMMENTS {
        uuid id PK
        uuid video_id FK
        uuid author_id FK
        uuid parent_comment_id FK "Nullable for top-level"
        uuid video_reply_id FK "Set if replied with video"
        text body
        boolean is_pinned
        boolean liked_by_creator
        int likes_count
        int replies_count
        varchar status "ACTIVE|HIDDEN|DELETED"
        timestamptz created_at
        timestamptz deleted_at
    }

    COMMENT_LIKES {
        uuid user_id PK,FK
        uuid comment_id PK,FK
        timestamptz created_at
    }

    BOOKMARK_FOLDERS {
        uuid id PK
        uuid user_id FK
        varchar name
        boolean is_default
        timestamptz created_at
    }

    BOOKMARKS {
        uuid user_id PK,FK
        uuid video_id PK,FK
        uuid folder_id FK
        timestamptz created_at
    }

    WATCH_EVENTS {
        bigint id PK
        uuid user_id FK
        uuid video_id FK
        int watch_duration_ms
        float completion_ratio
        boolean did_loop
        boolean did_skip_fast
        varchar source_feed "FOR_YOU|FOLLOWING|PLACE|SOUND|PROFILE|DM"
        timestamptz created_at
    }

    CONVERSATIONS {
        uuid id PK
        varchar pair_key UK "Sorted userA:userB for 1-on-1 uniqueness"
        boolean is_request
        uuid last_message_id FK
        timestamptz last_message_at
        timestamptz created_at
    }

    CONVERSATION_PARTICIPANTS {
        uuid conversation_id PK,FK
        uuid user_id PK,FK
        uuid last_read_message_id
        boolean is_muted
        boolean is_accepted
        timestamptz joined_at
    }

    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        uuid sender_id FK
        varchar msg_type "TEXT|VIDEO_SHARE|IMAGE|SYSTEM"
        text body
        uuid shared_video_id FK "Nullable"
        text media_url "Nullable image attachment"
        jsonb reactions "map user_id to emoji"
        timestamptz created_at
        timestamptz deleted_at
    }

    NOTIFICATIONS {
        uuid id PK
        uuid recipient_id FK
        uuid actor_id FK
        varchar type "LIKE|COMMENT|FOLLOW|MENTION|DUET|STITCH|VIDEO_REPLY|DM|SYSTEM"
        varchar entity_type "VIDEO|COMMENT|USER|SOUND|CONVERSATION"
        uuid entity_id
        text preview_text
        text thumbnail_url
        boolean is_read
        timestamptz created_at
    }
```

---

### 2.4 Internal Admin, Dynamic RBAC, Menus, Moderation & Audit (`neira_admin`)

```mermaid
erDiagram
    ADMIN_USERS ||--o{ ADMIN_USER_ROLES : assigned
    ROLES ||--o{ ADMIN_USER_ROLES : granted_to
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : included_in
    MENUS ||--o{ MENUS : parent_of
    MENUS ||--o{ MENU_PERMISSIONS : requires
    PERMISSIONS ||--o{ MENU_PERMISSIONS : gates
    ADMIN_USERS ||--o{ MODERATION_ACTIONS : executes
    MODERATION_REPORTS ||--o{ MODERATION_ACTIONS : resolved_by
    ADMIN_USERS ||--o{ AUDIT_LOGS : triggers

    ADMIN_USERS {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar full_name
        text avatar_url
        boolean is_active
        boolean is_super_admin
        timestamptz last_login_at
        timestamptz created_at
        timestamptz updated_at
    }

    ROLES {
        uuid id PK
        varchar code UK "e.g. trust_safety_lead"
        varchar name
        text description
        boolean is_system "Prevents accidental deletion"
        timestamptz created_at
        timestamptz updated_at
    }

    PERMISSIONS {
        uuid id PK
        varchar code UK "e.g. moderation:report:resolve"
        varchar module "moderation|users|videos|curation|rbac|ops"
        varchar resource
        varchar action "read|write|delete|approve|retry"
        text description
    }

    ADMIN_USER_ROLES {
        uuid admin_user_id PK,FK
        uuid role_id PK,FK
        timestamptz assigned_at
    }

    ROLE_PERMISSIONS {
        uuid role_id PK,FK
        uuid permission_id PK,FK
    }

    MENUS {
        uuid id PK
        uuid parent_id FK "Nullable root item"
        varchar code UK "e.g. nav_moderation_queue"
        varchar label
        varchar route_path "e.g. /admin/moderation"
        varchar icon_key "Lucide registry key e.g. shield-alert"
        varchar section_group "OVERVIEW|TRUST_SAFETY|CONTENT|SYSTEM"
        int sort_order
        boolean is_visible
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    MENU_PERMISSIONS {
        uuid menu_id PK,FK
        uuid permission_id PK,FK
    }

    MODERATION_REPORTS {
        uuid id PK
        uuid reporter_user_id
        varchar target_type "VIDEO|COMMENT|USER|SOUND|MESSAGE"
        uuid target_id
        uuid target_owner_id
        varchar reason_code "SPAM|HARASSMENT|NSFW|COPYRIGHT|HATE|MISINFO|OTHER"
        text details
        varchar priority "LOW|MEDIUM|HIGH|CRITICAL"
        varchar status "OPEN|IN_REVIEW|RESOLVED|DISMISSED"
        uuid assigned_admin_id FK
        timestamptz created_at
        timestamptz resolved_at
    }

    MODERATION_ACTIONS {
        uuid id PK
        uuid report_id FK "Nullable for proactive mod"
        uuid admin_user_id FK
        varchar target_type
        uuid target_id
        varchar action_type "DISMISS|SHADOW_RESTRICT|REMOVE|STRIKE|SUSPEND|BAN|MUTE_SOUND|RESTORE"
        text reason
        timestamptz expires_at "Nullable for temp suspension"
        timestamptz created_at
    }

    USER_STRIKES {
        uuid id PK
        uuid user_id
        uuid moderation_action_id FK
        int severity_points
        text reason
        timestamptz expires_at
        timestamptz created_at
    }

    TRANSCODE_JOBS {
        uuid id PK
        uuid video_id UK
        varchar raw_object_key
        varchar status "QUEUED|PROCESSING|COMPLETED|FAILED"
        int attempt_count
        int duration_ms
        jsonb output_profiles "1080p,720p,480p,360p metadata"
        text error_message
        timestamptz started_at
        timestamptz completed_at
        timestamptz created_at
    }

    AUDIT_LOGS {
        bigint id PK
        uuid admin_user_id FK
        varchar action "e.g. rbac.role.updated"
        varchar target_type
        varchar target_id
        jsonb before_state
        jsonb after_state
        inet ip_address
        varchar user_agent
        timestamptz created_at
    }
```

---

## 3. Critical Indexing & Performance Strategy

| Table | Index Definition | Query Pattern Served |
| :--- | :--- | :--- |
| `videos` | `idx_videos_feed_pub (status, visibility, published_at DESC)` | Candidate retrieval for For You & Following feeds |
| `videos` | `idx_videos_author_pub (author_id, published_at DESC) WHERE deleted_at IS NULL` | Creator profile video grid (cursor pagination) |
| `videos` | `idx_videos_place_pub (place_id, published_at DESC) WHERE status = 'PUBLISHED'` | Banda Neira Place detail feed |
| `videos` | `idx_videos_sound_pub (sound_id, published_at DESC) WHERE status = 'PUBLISHED'` | Sound detail page video grid |
| `videos` | `idx_videos_caption_trgm USING GIN (caption gin_trgm_ops)` | Fast partial-match search across captions |
| `places` | `idx_places_location_gist USING GIST (location)` | PostGIS `ST_DWithin` for "Near You" & island radius queries |
| `comments` | `idx_comments_video_top (video_id, is_pinned DESC, likes_count DESC, created_at DESC) WHERE parent_comment_id IS NULL` | Top-level comment sheet sorting |
| `comments` | `idx_comments_parent (parent_comment_id, created_at ASC)` | Nested reply expansion |
| `messages` | `idx_messages_conv_created (conversation_id, created_at DESC)` | Cursor-paginated DM chat history |
| `notifications` | `idx_notif_recipient_unread (recipient_id, is_read, created_at DESC)` | Activity inbox & unread count |
| `watch_events` | Partitioned monthly by `created_at` (`RANGE`) | High-volume telemetry writes without table bloat |
| `moderation_reports` | `idx_mod_queue (status, priority DESC, created_at ASC)` | Moderator SLA-ordered triage queue |
| `menus` | `idx_menus_parent_order (parent_id, sort_order ASC) WHERE is_active = true` | Fast dynamic sidebar tree construction |

---

## 4. Redis Keyspace Design

| Key Pattern | Type | TTL | Purpose |
| :--- | :--- | :--- | :--- |
| `auth:revoked:{jti}` | String | Remaining JWT TTL | Instant access-token revocation on logout/ban |
| `rl:{route}:{ip_or_uid}` | String / Sliding Window | 60s | API Gateway rate limiting |
| `feed:fyp:{userId}` | List / ZSet | 15m | Pre-ranked For You candidate video IDs |
| `feed:seen:{userId}` | Set / Bloom | 7d | Deduplication so seen videos aren't immediately repeated |
| `video:meta:{videoId}` | Hash / JSON | 10m | Hot video playback metadata (`hls_master_url`, `thumbhash`, `poster_url`, author) |
| `video:cnt:{videoId}` | Hash (`views`, `likes`, `comments`, `shares`) | Persistent (flushed every 10s) | Write-behind atomic `HINCRBY` counters preventing Postgres row-lock contention |
| `admin:perms:{adminId}` | Set | 30m | Cached effective RBAC permission codes (invalidated on role/permission mutation) |
| `admin:menu:{adminId}` | JSON String | 30m | Pre-filtered hierarchical menu tree per admin |
| `ws:online:{userId}` | Set (socket IDs) | Heartbeat 60s | Online presence & multi-device Socket.IO routing |

---

## 5. MinIO Object Storage Layout

| Bucket | Access Policy | Path Convention | Cache-Control |
| :--- | :--- | :--- | :--- |
| `neira-raw` | **Private** (Gateway HMAC Upload Proxy only; 7d lifecycle expiry after transcode) | `raw/{authorId}/{videoId}/source.{ext}` | `no-store` |
| `neira-media` | **Private** (Streamed exclusively via `gateway-service` `/media/*` with Redis rate limiting; never direct MinIO passthrough) | `videos/{videoId}/master.m3u8`<br>`videos/{videoId}/{360p\|480p\|720p\|1080p}/index.m3u8`<br>`videos/{videoId}/{profile}/init.mp4`<br>`videos/{videoId}/{profile}/seg_0001.m4s`<br>`videos/{videoId}/poster.webp`<br>`videos/{videoId}/preview.webp`<br>`videos/{videoId}/download.mp4`<br>`sounds/{soundId}/audio.m4a` | `public, max-age=31536000, immutable` |
| `neira-assets` | **Private** (Streamed exclusively via `gateway-service` `/assets/*` with Redis rate limiting) | `avatars/{userId}/{hash}.webp`<br>`places/{placeId}/{hash}.webp`<br>`collections/{collectionId}/{hash}.webp`<br>`dm/{conversationId}/{messageId}.webp` | `public, max-age=86400` |
