# Neira — System & Technical Architecture

This document defines the end-to-end technical architecture of **Neira**, covering the **Lean 4-Service NestJS backend**, **FFmpeg CMAF/fMP4 smooth streaming pipeline**, **Flutter Riverpod + `media_kit` + rich creator mobile app**, **SvelteKit 5 Dynamic RBAC internal dashboard**, and **Docker infrastructure**.

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Layer"]
        Mobile["Flutter Mobile App - Riverpod v3, media_kit, camerawesome, FFmpegKit"]
        AdminWeb["SvelteKit 5 Admin Dashboard - Tailwind v4, Lucide, Dynamic RBAC"]
    end

    subgraph Edge["Edge & Reverse Proxy"]
        Nginx["Nginx Reverse Proxy - TLS, Range Forwarding, Zero Direct MinIO Passthrough"]
    end

    subgraph Services["NestJS Microservices (Lean 4-Service Split)"]
        GW["1. gateway-service - REST, Socket.IO, Streaming Media Proxy, Tiered Rate Limit"]
        Social["2. core-social-service - Auth, Social, Videos, Sounds, Places, Feed, DM, Notif"]
        Worker["3. media-worker-service - FFmpeg ABR HLS/CMAF, Audio Extract, ThumbHash"]
        AdminSvc["4. admin-rbac-service - Dynamic RBAC/Menus, Moderation, Curation, Audit"]
    end

    subgraph Infra["Data & Messaging Infrastructure (Docker - Private Network)"]
        PG[("PostgreSQL 16 + PostGIS - neira_social / neira_admin")]
        Redis[("Redis 7 - Feed Cache, Counters, RBAC Cache, Media Rate Limits, WS Pub/Sub")]
        RMQ[("RabbitMQ - Topic Exchanges, Queues, DLQs")]
        MinIO[("MinIO Private Object Storage - neira-raw, neira-media, neira-assets")]
    end

    Mobile -- "REST, WebSocket, Media Streams & Uploads" --> Nginx
    AdminWeb -- "SSR / Server Actions" --> Nginx

    Nginx -- "/api/*, /media/*, /assets/*, /socket.io/*" --> GW

    GW -- "Internal HTTP/RPC" --> Social
    GW -- "Internal HTTP/RPC" --> AdminSvc
    GW -- "Private S3 Streaming (Rate-Limited)" <--> MinIO
    GW <--> Redis

    Social <--> PG
    Social <--> Redis
    Social <--> RMQ
    Social -- "Presigned URLs" --> MinIO

    AdminSvc <--> PG
    AdminSvc <--> Redis
    AdminSvc <--> RMQ

    RMQ --> Worker
    Worker <--> MinIO
```

---

## 2. Backend Microservices Design (Lean 4-Service Split)

All four NestJS applications live in a single **pnpm workspaces monorepo** sharing strictly typed DTOs, RabbitMQ event contracts, and RBAC permission enums via `packages/contracts`.

### 2.1 Service Boundaries & Responsibilities

| Service | Transport | Primary Responsibilities |
| :--- | :--- | :--- |
| **`gateway-service`** | Public HTTP (`/api/v1`, `/media/*`, `/assets/*`) + Socket.IO (`/ws`) | Edge routing, JWT signature & Redis revocation check, **streaming Media & Upload Proxy** (strictly no direct MinIO passthrough), tiered Redis rate limiting (`media_hls` 240/m, `media_download` 20/m, `asset_static` 300/m, `media_upload` 10/m), path traversal & multi-range DoS protection, request correlation IDs (`X-Request-Id`), and WebSocket gateway. |
| **`core-social-service`** | Internal HTTP / NestJS Microservice (RMQ) | User Auth (Argon2id, OAuth, rotating refresh tokens), Profiles & Follows, Video CRUD & Presigned Upload Orchestration, Sounds Library, Duet/Stitch/Video-Reply lineage, Engagements (Redis write-behind counters), Hybrid For You & Following Feeds, PostGIS Places & Curated Collections, Direct Messaging persistence, Push Notification dispatch. |
| **`media-worker-service`** | RabbitMQ Consumer only (no public port) | Consumes `media.transcode.queue` with `prefetch(1)` per worker replica; runs `ffprobe` + multi-rendition FFmpeg CMAF/fMP4 HLS packaging, poster/preview WebP + ThumbHash generation, original audio extraction + waveform peak sampling, and MinIO upload. Horizontally scalable independently of API pods. |
| **`admin-rbac-service`** | Internal HTTP / NestJS Microservice (RMQ) | Admin Auth, Dynamic RBAC (`roles`, `permissions`, `menus` hierarchical tree builder), Redis RBAC caching + invalidation, Moderation Queue & Strikes, Curated Collections/Places admin commands, Transcode Job tracker & manual retry publisher, Immutable Audit Log writer. |

### 2.2 Communication Protocol Policy
- **Synchronous Request/Response (Low-Latency Reads & User Commands):** `gateway-service` → `core-social-service` / `admin-rbac-service` over fast internal HTTP/JSON (or NestJS TCP/gRPC) with explicit timeouts (`3s` reads, `5s` writes) and circuit breakers.
- **Asynchronous Event-Driven & Heavy Jobs:** **RabbitMQ** topic exchange (`neira.events`) + dedicated durable work queues with Dead-Letter Exchanges (`neira.dlx`) and exponential retry headers.

### 2.3 RabbitMQ Topology

| Exchange | Queue | Routing Keys | Consumer(s) | Retry / DLQ |
| :--- | :--- | :--- | :--- | :--- |
| `neira.events` (topic) | `media.transcode.queue` | `media.transcode.requested`, `media.transcode.retry` | `media-worker-service` | 3 retries (10s, 30s, 120s) → `media.transcode.dlq` |
| `neira.events` (topic) | `social.media.events` | `media.transcode.completed`, `media.transcode.failed` | `core-social-service` | 5 retries → `social.dlq` |
| `neira.events` (topic) | `admin.ops.events` | `media.transcode.*`, `report.created` | `admin-rbac-service` | 5 retries → `admin.dlq` |
| `neira.events` (topic) | `social.moderation.events` | `moderation.video.*`, `moderation.user.*`, `moderation.sound.*` | `core-social-service` | 5 retries → `social.dlq` |
| `neira.events` (topic) | `social.engagement.events` | `engagement.*`, `remix.created`, `dm.message.offline` | `core-social-service` (Notification worker) | 3 retries → `notif.dlq` |
| `neira.events` (topic) | `social.telemetry.events` | `analytics.watch.recorded` | `core-social-service` (Batch writer) | Best-effort 2 retries |

---

## 3. Deep-Dive: Smooth Media Playback & Streaming Architecture

Delivering TikTok-caliber UX requires optimizing **both ends** of the video pipeline: how segments are encoded/served and how Flutter manages decoders and caches.

### 3.1 Backend FFmpeg Transcoding Spec (CMAF / fMP4 HLS)

Why **fMP4 (CMAF) with 2-second segments** instead of legacy MPEG-TS (`.ts`) or monolithic MP4?
1. **Faster Startup & Adaptive Switching:** 2-second GOP-aligned fMP4 segments let the player download only the first tiny `init.mp4` + `seg_0001.m4s` (~180–350 KB at `480p` initial rung) to start playback immediately, then step up to `720p`/`1080p` on segment 2 if bandwidth allows.
2. **Universal Hardware Decoding:** H.264 High Profile (`yuv420p`, `level 4.1`) + AAC-LC audio guarantees hardware decoding on 99%+ of Android and iOS chipsets without software CPU heat or battery drain.
3. **Byte-Range & CDN Friendly:** Immutable `.m4s` chunks cache cleanly at Nginx/CDN edge with `Cache-Control: public, max-age=31536000, immutable`.

#### ABR Encoding Ladder (9:16 Vertical Video)

| Rung | Resolution | Video Bitrate (Target / Max) | Audio Bitrate | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **360p** | `360x640` | `550 kbps` / `750 kbps` | `64 kbps` | Congested 3G / weak island signal fallback |
| **480p** | `480x854` | `1,000 kbps` / `1,300 kbps` | `96 kbps` | **Default cold-start rung** & Data Saver cap |
| **720p** | `720x1280` | `2,200 kbps` / `2,800 kbps` | `128 kbps` | Standard mobile 4G/5G sweet spot |
| **1080p** | `1080x1920` | `4,200 kbps` / `5,200 kbps` | `128 kbps` | Wi-Fi / high-DPI flagship crispness |

#### Key FFmpeg Packaging Parameters (`media-worker-service`)
- **Strict 2-second Keyframes (Aligned across all rungs):** `-g 60 -keyint_min 60 -sc_threshold 0 -r 30` (ensures seamless ABR switching with zero freeze frames).
- **HLS fMP4 / CMAF Flags:** `-f hls -hls_time 2 -hls_playlist_type vod -hls_segment_type fmp4 -hls_fmp4_init_filename init.mp4 -hls_flags independent_segments`
- **Master Playlist Ordering:** Place `480p` as the **first variant** in `master.m3u8` so players initialize fast on a balanced rung and ramp up to `720p`/`1080p` immediately after measuring bandwidth.
- **Instant First-Frame Assets:**
  - Extract frame at `0.1s` → resize to `720px` WebP (`poster.webp`) + generate **24-byte ThumbHash** stored directly in the Feed API JSON payload so Flutter paints a color-accurate frame **in 0ms** before any image or video network request completes.
  - Extract `3s` muted animated WebP (`preview.webp`) for profile grids and search results.
  - Generate fast-start MP4 (`-movflags +faststart`) for Duet/Stitch local editing and Save-to-Device downloads.

---

### 3.2 Flutter Playback Engine Architecture (`media_kit` + Local HLS Cache Proxy)

```mermaid
stateDiagram-v2
    [*] --> Idle: Pool initialized (3 Players)
    Idle --> Preloading: Assigned index N+1
    Preloading --> WarmReady: Manifest + init.mp4 + seg_0001 cached & player.open(play=false)
    WarmReady --> ActivePlaying: User swipes to N+1 (unmute + play)
    Idle --> ActivePlaying: Cold start index 0 (ThumbHash -> First Frame crossfade)
    ActivePlaying --> Paused: Tap / App Background / Route Push
    Paused --> ActivePlaying: Tap / App Foreground / Route Pop
    ActivePlaying --> StandbyPrev: User swipes away (instant mute + pause, index N-1)
    StandbyPrev --> ActivePlaying: User swipes back up (instant resume from cache)
    StandbyPrev --> Preloading: Index out of window (N-2) -> Recycle via player.open(N+2)
```

#### Core Engineering Components in `apps/mobile/lib/core/media/`
1. **`VideoPlayerPoolManager` (Riverpod `KeepAlive` Notifier):**
   - Owns **strictly 3 `media_kit.Player` + `VideoController` instances** (`slotA`, `slotB`, `slotC`) with hardware decoding enabled (`vo=gpu`, `hwdec=auto-safe`).
   - Maps feed indices dynamically to slots via modulo / LRU eviction (`N-1`, `N`, `N+1`).
   - Reuses players via `player.open(Media(proxyUrl), play: shouldPlay)`—zero native decoder teardown/allocation on swipe.
2. **`LocalHlsCacheProxy` (Dart `HttpServer` bound to `127.0.0.1`):**
   - Rewrites remote `https://media.neira.app/videos/{id}/master.m3u8` into `http://127.0.0.1:{port}/videos/{id}/master.m3u8`.
   - Intercepts `.m3u8`, `init.mp4`, and `.m4s` requests: serves hits directly from an **on-disk LRU cache (capped at 250MB)** and streams misses through while writing asynchronously to disk.
   - Exposes `prefetchNextVideo(masterUrl)` which downloads `master.m3u8`, selects the bandwidth-appropriate variant playlist, and caches `init.mp4` + `seg_0001.m4s` + `seg_0002.m4s` (first 4 seconds) with low priority so it never starves the active video.
   - Supports `CancelToken` cancellation whenever the user rapid-scrolls past an item.
3. **`FeedVideoTile` Widget (Zero-Black-Frame Stack):**
   - Layer 0: Decoded **ThumbHash** image (0ms paint).
   - Layer 1: `CachedNetworkImage(posterUrl)` (crisp first frame).
   - Layer 2: `media_kit_video`'s `Video(controller: slot.controller)` wrapped in `AnimatedOpacity` driven by `controller.rect` / first-frame readiness (`opacity: 0 -> 1` in `120ms`).
   - Layer 3: Gesture layer (tap pause, double-tap heart animation, long-press 2× speed, interactive scrubber) + Creator/Caption/Sound/Place overlay.

---

## 4. Flutter Mobile App Architecture

### 4.1 Tech Stack Matrix

| Concern | Package / Technology | Role |
| :--- | :--- | :--- |
| **State & DI** | `flutter_riverpod` v3 + `riverpod_annotation` + `riverpod_generator` | Compile-time safe reactive state, async caching (`AsyncValue`), and native dependency injection |
| **Navigation** | `go_router` | Declarative routing, `StatefulShellRoute` bottom tabs (preserving feed scroll state), universal deep links (`neira.app/@user`, `neira.app/v/{id}`) |
| **Networking** | `dio` + `retrofit` | Auth interceptor (mutex-locked silent JWT refresh), retry interceptor, presigned upload progress, `CancelToken` |
| **Models** | `freezed` + `json_serializable` | Immutable union states & DTO serialization |
| **Local Persistence** | `drift` (SQLite) + `flutter_secure_storage` | Studio drafts, offline DM messages, recent searches, feed metadata cache, encrypted JWT tokens |
| **Playback** | `media_kit` + `media_kit_video` + `media_kit_libs_video` + `thumbhash` + `cached_network_image` | Recycled 3-player pool, hardware-accelerated HLS/CMAF playback, instant first-frame painting |
| **Rich Creation** | `camerawesome` + `ffmpeg_kit_flutter_new` + `pro_video_editor` + `just_audio` | Multi-clip capture, LUT filters, timed text/stickers, multi-track sound mixing, Duet/Stitch compositing |
| **Real-Time** | `socket_io_client` + `firebase_messaging` | Real-time DM, typing/read receipts, live notification badges, push notifications |

### 4.2 Feature-First Folder Structure (`apps/mobile/lib/`)

```text
lib/
├── main.dart
├── app.dart
├── core/
│   ├── config/          # Env flavors (dev/staging/prod), feature flags
│   ├── database/        # Drift schema (drafts, cached_messages, recent_searches)
│   ├── media/           # VideoPlayerPoolManager, LocalHlsCacheProxy, ThumbHash helpers
│   ├── network/         # Dio client, AuthRefreshInterceptor, SocketService
│   ├── router/          # GoRouter routes, auth redirects, StatefulShellRoute
│   └── theme/           # Neira design tokens (Banda Neira oceanic & spice-warm dark/light theme)
└── features/
    ├── auth/            # data/, domain/, presentation/ (Riverpod controllers + UI)
    ├── feed/            # For You, Following, FeedVideoTile, Gesture overlays
    ├── creator_studio/  # Camera, ProVideoEditor, FFmpeg composer, Duet/Stitch, Drafts, Uploader
    ├── sounds/          # Sound library, Sound detail page, waveform preview
    ├── discovery/       # Unified Search, Hashtags, Banda Neira Places & Curated Collections
    ├── engagement/      # Comments sheet, Video Reply trigger, Likes, Bookmark collections
    ├── profile/         # User profile, Edit profile, Follow lists, Settings
    ├── dm/              # Conversations list, Real-time Chat room, In-chat Video Share card
    └── notifications/   # Activity inbox, Push handler
```

---

## 5. Internal Admin Dashboard Architecture (SvelteKit 5 + Dynamic RBAC)

### 5.1 Tech Stack
- **Framework:** SvelteKit 5 (using Runes: `$state`, `$derived`, `$props`, `$effect`).
- **Styling:** Tailwind CSS v4 (`@import "tailwindcss";` + `@theme` semantic tokens for light/dark ops theme).
- **Icons:** `@lucide/svelte` via a curated, tree-shakable `iconMap` registry mapping DB `icon_key` strings to Svelte components.
- **Validation & Forms:** SvelteKit Server Form Actions + Zod schemas + progressive enhancement (`use:enhance`).

### 5.2 Defense-in-Depth Dynamic RBAC Flow
1. **Session & Context (`src/hooks.server.ts`):** Reads signed `httpOnly; Secure; SameSite=Lax` admin session cookie, calls `admin-rbac-service` `/internal/admin/me/access` (backed by Redis cache), and attaches `event.locals.admin`, `event.locals.permissions` (`Set<string>`), and `event.locals.menuTree` (`MenuNode[]`).
2. **Route & Action Guard (`src/lib/server/rbac.ts`):** Helper `requirePermission(locals, 'moderation:report:resolve')` invoked in every `+page.server.ts` `load` and `actions` handler—returning HTTP `403` even if someone manually crafts a URL or POST request.
3. **Reactive Dynamic Sidebar (`src/lib/components/Sidebar.svelte`):** Consumes `data.menuTree` from root `+layout.server.ts`, computes active state via Svelte 5 `$derived` and `$app/state`'s `page`, and resolves icons safely through `getLucideIcon(node.iconKey)`.
4. **RBAC Management UI (`/admin/rbac`):**
   - **Roles Matrix:** Create/edit roles and toggle permissions grouped by module.
   - **Menu Tree Builder:** Drag-and-drop or sort-order hierarchical menu editor allowing Super Admins to bind a Lucide `icon_key`, route path, section group, visibility toggle, and required permission codes dynamically.

---

## 6. Docker & Infrastructure Topology

### 6.1 Local / Staging `docker-compose.yml` Services

| Container | Image / Build | Internal Ports | Purpose |
| :--- | :--- | :--- | :--- |
| `neira-nginx` | `nginx:1.27-alpine` | `80`, `443` | Reverse proxy for Gateway + SvelteKit + HLS disk-cached proxy in front of MinIO |
| `neira-postgres` | `postgis/postgis:16-3.4` | `5432` | Relational DB + PostGIS geospatial queries (`neira_social`, `neira_admin`) |
| `neira-redis` | `redis:7.4-alpine` | `6379` | Feed cache, write-behind counters, RBAC cache, rate limits, Socket.IO Pub/Sub |
| `neira-rabbitmq` | `rabbitmq:3.13-management-alpine` | `5672`, `15672` | Durable message broker + management dashboard |
| `neira-minio` | `minio/minio:latest` | `9000`, `9001` | S3-compatible storage + Console UI (init sidecar `minio/mc` creates buckets & CORS/policies) |
| `neira-gateway` | `./apps/gateway` | `3000` | Public API & Socket.IO edge |
| `neira-core-social` | `./apps/core-social` | `3001` | Core Social & Auth microservice |
| `neira-media-worker` | `./apps/media-worker` (Node + FFmpeg 7) | *(none)* | Horizontally scalable (`--scale neira-media-worker=3`) |
| `neira-admin-rbac` | `./apps/admin-rbac` | `3002` | Admin RBAC, Moderation & Audit microservice |
| `neira-admin-web` | `./apps/admin-web` | `4000` | SvelteKit 5 Internal Operations Dashboard |

### 6.2 Production Scaling Path
- Replace Nginx HLS edge cache with **Cloudflare / CloudFront CDN** pointing to MinIO (or S3/R2) origin with zero client URL contract changes.
- Scale `media-worker-service` pods automatically using **KEDA** based on RabbitMQ `media.transcode.queue` depth (GPU-enabled nodes with NVENC optional when volume grows).
- Separate `neira_social` and `neira_admin` into dedicated managed PostgreSQL clusters with read replicas for Feed/Search queries.

---

## 7. Security, Observability & Resilience

- **Authentication Security:** Argon2id password hashing, short-lived RS256/EdDSA JWTs (`15m`), rotated refresh tokens with reuse detection (revoking entire token family if stolen token is replayed).
- **Upload Safety:** Strict MIME + magic-byte validation inside `media-worker-service` (`ffprobe`), max duration (`180s`) and max file size (`300MB`) enforced at presigned URL policy and worker level, sandboxed FFmpeg execution with memory/CPU limits and timeout (`120s`).
- **Observability:** Structured JSON logs (`pino`) with `correlationId` propagated across Gateway → NestJS services → RabbitMQ headers; Prometheus metrics (`/metrics`) for HTTP latency, RabbitMQ queue lag, FFmpeg transcode duration, and Redis hit ratio; OpenTelemetry traces ready.
