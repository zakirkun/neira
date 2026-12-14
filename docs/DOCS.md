# Neira — Engineering & Developer Documentation (DOCS)

This document serves as the technical reference and engineering handbook for **Neira**: monorepo structure, API/WebSocket/RabbitMQ contracts, Dynamic RBAC permission conventions, environment configuration, coding standards, and media playback benchmarking criteria.

---

## 1. Planned Repository & Monorepo Layout

```text
neira/
├── README.md
├── docs/
│   ├── PRD.md
│   ├── ERD.md
│   ├── FLOW.md
│   ├── ARCHITECTURE.md
│   ├── ROADMAP.md
│   └── DOCS.md
├── infra/
│   ├── docker/
│   │   ├── docker-compose.yml           # Local dev full stack
│   │   ├── docker-compose.prod.yml      # Production overrides
│   │   ├── nginx/
│   │   │   └── nginx.conf               # Reverse proxy + HLS disk cache
│   │   ├── postgres/
│   │   │   └── init-databases.sql       # Creates neira_social, neira_admin + PostGIS + pg_trgm
│   │   └── rabbitmq/
│   │       └── definitions.json         # Exchanges, queues, DLQs
├── packages/
│   └── contracts/                       # Shared TS types across NestJS & SvelteKit
│       ├── events/                      # RabbitMQ payload interfaces
│       ├── rbac/                        # Canonical permission code constants
│       └── dto/                         # Shared API response envelopes & enums
├── apps/
│   ├── gateway/                         # NestJS API Gateway + Socket.IO edge
│   ├── core-social/                     # NestJS Core Social, Auth, Feed, Places, DM
│   ├── media-worker/                    # NestJS RabbitMQ + FFmpeg CMAF/HLS worker
│   ├── admin-rbac/                      # NestJS Dynamic RBAC, Menus, Moderation, Audit
│   ├── admin-web/                       # SvelteKit 5 + Tailwind v4 + @lucide/svelte
│   └── mobile/                          # Flutter app (Riverpod v3, media_kit, FFmpegKit)
├── package.json                         # pnpm workspace root
└── pnpm-workspace.yaml
```

---

## 2. REST API Conventions (`/api/v1`)

### 2.1 Standard Response Envelope

**Success (Single Resource):**
```json
{
  "success": true,
  "data": { "id": "0194f1a2-..." },
  "meta": {
    "requestId": "req_8f92a1c",
    "timestamp": "2026-12-14T08:00:00.000Z"
  }
}
```

**Success (Cursor-Paginated Feed / List):**
```json
{
  "success": true,
  "data": [ /* VideoFeedItem[] */ ],
  "pagination": {
    "nextCursor": "eyJzY29yZSI6MC45NCwiaWQiOiIwMTk0Li4uIn0=",
    "hasMore": true,
    "limit": 10
  },
  "meta": { "requestId": "req_8f92a1d" }
}
```

**Error Envelope:**
```json
{
  "success": false,
  "error": {
    "code": "RBAC_FORBIDDEN",
    "message": "Missing required permission: moderation:report:resolve",
    "details": []
  },
  "meta": { "requestId": "req_8f92a1e" }
}
```

### 2.2 Core Endpoint Surface Summary

| Domain | Method & Path | Notes |
| :--- | :--- | :--- |
| **Auth** | `POST /api/v1/auth/{register,login,oauth,refresh,logout}` | Rotating refresh tokens |
| **Feed** | `GET /api/v1/feed/{fyp,following,places}` | Cursor pagination; returns `hlsMasterUrl`, `posterUrl`, `thumbhash`, `sound`, `place`, `remix` |
| **Videos** | `POST /api/v1/videos/upload-init`<br>`PUT /api/v1/media/upload/:videoId?token=`<br>`POST /api/v1/videos/:id/upload-complete`<br>`GET/PATCH/DELETE /api/v1/videos/:id` | Rate-limited Gateway Streaming Upload Proxy (no direct MinIO access) |
| **Media Proxy** | `GET/HEAD /media/*path`<br>`GET/HEAD /assets/*path` | Rate-limited private MinIO streaming proxy (`240/m` HLS, `20/m` MP4 download, `300/m` assets) with Range/ETag |
| **Engagement** | `POST /api/v1/videos/:id/{like,bookmark,share}`<br>`GET/POST /api/v1/videos/:id/comments`<br>`POST /api/v1/telemetry/watch-batch` | Redis-accelerated counters & batched telemetry |
| **Sounds** | `GET /api/v1/sounds`, `GET /api/v1/sounds/:id/videos`, `POST /api/v1/sounds/:id/save` | Audio discovery & reuse |
| **Discovery** | `GET /api/v1/search?q=&type=`<br>`GET /api/v1/places/{nearby,featured,:slug}`<br>`GET /api/v1/collections` | Banda Neira places (PostGIS) & curated collections |
| **DM** | `GET /api/v1/dm/conversations`, `GET /api/v1/dm/conversations/:id/messages`, `PATCH /api/v1/dm/settings` | History REST + live events via Socket.IO |
| **Admin RBAC** | `GET /api/v1/admin/me/access`<br>`CRUD /api/v1/admin/rbac/{roles,permissions,menus,admins}` | Dynamic role/menu management |
| **Admin Ops** | `GET/POST /api/v1/admin/moderation/reports`<br>`CRUD /api/v1/admin/curation/{places,collections}`<br>`GET/POST /api/v1/admin/ops/transcode-jobs/:id/retry`<br>`GET /api/v1/admin/audit-logs` | Strictly guarded by permission codes |

---

## 3. WebSocket (Socket.IO) Event Catalog

Namespace: `/ws` (Authenticated via JWT in `auth.token` handshake).

| Direction | Event Name | Payload Summary |
| :--- | :--- | :--- |
| Client → Server | `dm:send` | `{ clientMsgId, conversationId, recipientId?, msgType, body?, sharedVideoId?, mediaUrl? }` |
| Server → Client | `dm:sent` | `{ clientMsgId, messageId, createdAt }` |
| Server → Client | `dm:message` | Full `MessageDTO` (including embedded video thumbnail/caption snapshot if `VIDEO_SHARE`) |
| Client ↔ Server | `dm:typing` | `{ conversationId, isTyping }` |
| Client ↔ Server | `dm:read` | `{ conversationId, lastReadMessageId }` |
| Server → Client | `video:status` | `{ videoId, status: "PROCESSING" \| "PUBLISHED" \| "FAILED", hlsMasterUrl? }` |
| Server → Client | `notification:new` | `{ id, type, actor, previewText, entityId, unreadCount }` |

---

## 4. RabbitMQ Event Contracts (`neira.events`)

All messages include headers: `x-correlation-id`, `x-event-version` (`"1.0"`), `x-occurred-at`, and `x-retry-count`.

| Routing Key | Producer | Key Payload Fields |
| :--- | :--- | :--- |
| `media.transcode.requested` | `core-social` | `{ videoId, authorId, rawObjectKey, extractOriginalSound, originalSoundTitle, generateDownloadMp4 }` |
| `media.transcode.started` | `media-worker` | `{ videoId, workerId, attempt }` |
| `media.transcode.completed` | `media-worker` | `{ videoId, hlsMasterUrl, mp4FallbackUrl, posterUrl, animatedPreviewUrl, thumbhash, durationMs, width, height, profiles[], extractedAudio?: { audioUrl, durationMs, waveformPeaks[] } }` |
| `media.transcode.failed` | `media-worker` | `{ videoId, errorCode, errorMessage, attempt, isFatal }` |
| `moderation.video.removed` | `admin-rbac` | `{ videoId, authorId, reason, moderationActionId, issuedStrike }` |
| `moderation.video.shadow_restricted` | `admin-rbac` | `{ videoId, reason }` |
| `moderation.user.suspended` | `admin-rbac` | `{ userId, status, expiresAt?, reason }` |
| `moderation.sound.muted` | `admin-rbac` | `{ soundId, reason }` |
| `engagement.video.liked` | `core-social` | `{ videoId, actorId, authorId }` |
| `remix.created` | `core-social` | `{ videoId, parentVideoId, replyCommentId?, remixType, actorId, parentAuthorId }` |

---

## 5. Dynamic RBAC Permission Convention & Seed Matrix

### Naming Convention
Format: `<module>:<resource>:<action>` (all lowercase, snake_case segments).

### Default Seed Roles & Dynamic Menus

| Role Code | Scope Summary | Key Permissions |
| :--- | :--- | :--- |
| `super_admin` | Unrestricted system governance | `*` (bypass + full `rbac:*:*`, `audit:log:read`) |
| `trust_safety_lead` | Moderation leadership & bans | `moderation:*:*`, `users:account:read`, `users:account:ban`, `videos:content:remove`, `sounds:audio:mute`, `audit:log:read` |
| `moderator` | Frontline report triage | `moderation:report:read`, `moderation:report:resolve`, `videos:content:read`, `videos:content:shadow_restrict` |
| `content_curator` | Banda Neira Places & Trails | `curation:place:*`, `curation:collection:*`, `videos:content:read`, `hashtags:tag:feature` |
| `media_ops` | Transcode pipeline reliability | `ops:transcode:read`, `ops:transcode:retry`, `ops:health:read` |

### Default Seed Sidebar Menus (`menus` table)

| Group | Label | Route Path | Lucide `icon_key` | Required Permission |
| :--- | :--- | :--- | :--- | :--- |
| `OVERVIEW` | Dashboard | `/admin` | `layout-dashboard` | `dashboard:overview:read` |
| `TRUST_SAFETY` | Moderation Queue | `/admin/moderation` | `shield-alert` | `moderation:report:read` |
| `TRUST_SAFETY` | Users & Strikes | `/admin/users` | `users` | `users:account:read` |
| `CONTENT` | Videos & Sounds | `/admin/videos` | `clapperboard` | `videos:content:read` |
| `CONTENT` | Banda Neira Places | `/admin/places` | `map-pin` | `curation:place:read` |
| `CONTENT` | Story Collections | `/admin/collections` | `compass` | `curation:collection:read` |
| `SYSTEM` | Transcode Monitor | `/admin/ops/transcoding` | `cpu` | `ops:transcode:read` |
| `SYSTEM` | Roles & Permissions | `/admin/rbac/roles` | `key-round` | `rbac:role:read` |
| `SYSTEM` | Dynamic Menus | `/admin/rbac/menus` | `panel-left` | `rbac:menu:read` |
| `SYSTEM` | Audit Logs | `/admin/audit-logs` | `scroll-text` | `audit:log:read` |

---

## 6. Environment Variables Blueprint

```dotenv
# --- Shared Infrastructure ---
NODE_ENV=development
POSTGRES_HOST=neira-postgres
POSTGRES_PORT=5432
POSTGRES_USER=neira
POSTGRES_PASSWORD=change_me_local
SOCIAL_DATABASE_URL=postgresql://neira:change_me_local@neira-postgres:5432/neira_social
ADMIN_DATABASE_URL=postgresql://neira:change_me_local@neira-postgres:5432/neira_admin

REDIS_URL=redis://neira-redis:6379
RABBITMQ_URL=amqp://neira:change_me_local@neira-rabbitmq:5672

MINIO_ENDPOINT=neira-minio
MINIO_PORT=9000
MINIO_USE_SSL=false
MINIO_ACCESS_KEY=neira_minio_key
MINIO_SECRET_KEY=neira_minio_secret
MINIO_PUBLIC_MEDIA_BASE_URL=http://localhost/media
MINIO_BUCKET_RAW=neira-raw
MINIO_BUCKET_MEDIA=neira-media
MINIO_BUCKET_ASSETS=neira-assets

# --- Auth & Security ---
JWT_ACCESS_SECRET=replace_with_256bit_secret
JWT_ACCESS_EXPIRES_IN=15m
JWT_REFRESH_EXPIRES_IN=30d
ADMIN_JWT_SECRET=replace_with_separate_admin_secret

# --- Service Internal URLs ---
GATEWAY_PORT=3000
CORE_SOCIAL_URL=http://neira-core-social:3001
ADMIN_RBAC_URL=http://neira-admin-rbac:3002

# --- Media Worker Tuning ---
FFMPEG_THREADS=2
FFMPEG_PRESET=veryfast
MAX_VIDEO_DURATION_SEC=180
MAX_UPLOAD_SIZE_MB=300

# --- SvelteKit Admin Web ---
PUBLIC_APP_NAME=Neira Ops
INTERNAL_API_GATEWAY_URL=http://neira-gateway:3000
```

---

## 7. Coding Standards & Testing Strategy

### 7.1 Stack-Specific Conventions
- **NestJS:** Strict TypeScript (`strict: true`), DTO validation via `class-validator` or `zod`, explicit transaction boundaries for multi-table writes, idempotent RabbitMQ consumers (safe on redelivery using `videoId` / `eventId`).
- **Flutter:** Run `dart run build_runner build --delete-conflicting-outputs` for Riverpod v3 / Freezed / Drift; never hold `BuildContext` across async gaps; dispose/recycle media controllers strictly via `VideoPlayerPoolManager`; avoid rebuilding entire `FeedVideoTile` on progress ticks (isolate scrubber into its own `ConsumerWidget`).
- **SvelteKit 5:** Use runes (`$state`, `$derived`, `$props`) exclusively (no legacy `$:`); keep `@lucide/svelte` icon map explicit (never `import * as icons` so tree-shaking stays effective); always enforce RBAC on server (`+page.server.ts` & API), never solely in `.svelte` templates.

### 7.2 Testing Pyramid
1. **Unit Tests:** Feed scoring weights, RBAC tree filter & permission evaluator, `VideoPlayerPoolManager` slot recycling state transitions, `LocalHlsCacheProxy` LRU eviction.
2. **Integration Tests:** NestJS Supertest + Testcontainers (Postgres/Redis/RabbitMQ/MinIO) verifying presigned upload → FFmpeg worker transcode → `PUBLISHED` state, and RBAC `403` enforcement.
3. **Mobile Widget & Device Profiling:** Flutter integration tests on physical Android & iOS devices (never rely solely on emulators for video playback smoothness).

---

## 8. Media Playback UX Benchmark Checklist (Mandatory Before Release)

Every release candidate must pass this real-device checklist on a mid-range Android phone (e.g., 4GB–6GB RAM) and an iPhone over simulated **4G (10 Mbps, 80ms RTT)** and **Slow 3G (1.5 Mbps, 200ms RTT)**:

- [ ] **Zero Black Flash:** ThumbHash paints immediately (`0ms`), poster loads before video crossfade, zero visible black rectangle between swipes.
- [ ] **Swipe TTFF (`N+1` preloaded):** Median `< 150ms`, p95 `< 300ms`.
- [ ] **Fast-Scroll Stability:** Rapidly swiping through 50 consecutive videos causes `0` crashes, `0` overlapping audio streams, and active `media_kit` instances never exceed `3`.
- [ ] **Back-Swipe Instant Replay:** Swiping back to `N-1` starts instantly from local disk cache with `0` network bytes re-fetched.
- [ ] **Adaptive Bitrate Recovery:** Throttling network mid-video seamlessly drops from `1080p`/`720p` to `480p`/`360p` at the next 2-second boundary without freezing playback.
- [ ] **Lifecycle Safety:** Locking the phone, switching apps, or opening a Profile/DM immediately pauses video and releases audio focus.
- [ ] **Disk Cache Ceiling:** Local HLS cache strictly stays `<= 250MB` after prolonged browsing.
