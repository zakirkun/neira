# Neira — Short-Form Video Social Platform

> Inspired by **Banda Neira** — warm, vibrant, and built for visual storytelling, sound-driven creativity, and cultural/place discovery across short-form vertical video.

**Neira** is a full-stack short-form video social platform engineered for **zero-jank vertical playback**, **rich on-device video creation**, **geo-cultural discovery**, **real-time messaging**, **private MinIO streaming behind a rate-limited Gateway proxy**, and a **dynamic RBAC internal operations dashboard**.

---

## Tech Stack Overview

| Layer | Technology Choices |
| :--- | :--- |
| **Backend (Microservices)** | NestJS (TypeScript), PostgreSQL 16 + PostGIS, Drizzle ORM, Redis 7, RabbitMQ 3.13, Private MinIO (S3-compatible), FFmpeg (CMAF/fMP4 HLS), Baileys WhatsApp API (`whatsapp-service`), Docker Compose, Nginx |
| **Mobile App (iOS & Android)** | Flutter, Riverpod v3, GoRouter, Dio (silent JWT refresh), Freezed, Drift (SQLite), `media_kit` (3-player recycled pool + loopback HLS LRU cache proxy), ThumbHash, `camerawesome`, `ffmpeg_kit_flutter_new`, `pro_video_editor`, `google_sign_in`, `flutter_contacts` |
| **Internal Admin Dashboard** | SvelteKit 5 (Runes), Tailwind CSS v4, `@lucide/svelte`, Dynamic DB-driven RBAC Roles, Permissions & Hierarchical Menus |

---

## Local Development Setup (All Services + Mobile Emulator)

### 1. Prerequisites
- **Node.js** `>= 22` & **pnpm** `>= 10`
- **Docker Desktop** (running)
- **Flutter SDK** (`Dart >= 3.12`) + **Android Studio Emulator** (or **iOS Simulator** on macOS)
- **FFmpeg & FFprobe** on `PATH` *(only needed if running `media-worker` directly on your host; Docker mode already bundles FFmpeg)*

### 2. One-Time Setup
```powershell
# 1. Create local environment file
Copy-Item .env.example .env

# 2. Install workspace packages & build shared libraries
pnpm install
pnpm --filter @neira/contracts --filter @neira/common build

# 3. Install Flutter mobile dependencies
Set-Location apps\mobile
flutter pub get
Set-Location ..\..
```

---

### 3. Running All Services + Mobile Emulator

Choose **Mode A** for fast hot-reload backend/web development, or **Mode B** to run all backend/web services in Docker with one command.

#### Mode A — Hot-Reload Local Services + Docker Infra (Recommended for Active Dev)

1. **Configure `.env` for Android Emulator host resolution** (so upload/HLS URLs resolve from the emulator to your host Gateway on port `3000`):
   ```dotenv
   PUBLIC_GATEWAY_BASE_URL=http://10.0.2.2:3000
   MINIO_PUBLIC_MEDIA_BASE_URL=http://10.0.2.2:3000/media
   ```
   *(If using **iOS Simulator**, use `http://localhost:3000` and `http://localhost:3000/media` instead.)*

2. **Start Docker infrastructure & initialize databases:**
   ```powershell
   pnpm infra:up
   pnpm db:migrate
   pnpm db:seed
   ```

3. **Start all NestJS microservices + SvelteKit Admin Web** (in separate terminals):
   ```powershell
   # Terminal 1 — Core Social & Auth (:3001)
   pnpm dev:core-social

   # Terminal 2 — Admin RBAC & Moderation (:3002)
   pnpm dev:admin-rbac

   # Terminal 3 — Baileys WhatsApp OTP & Messaging API (:3003)
   pnpm dev:whatsapp

   # Terminal 4 — Media Transcoding Worker (RabbitMQ + FFmpeg)
   pnpm dev:media-worker

   # Terminal 5 — API Gateway & Rate-Limited Media Proxy (:3000)
   pnpm dev:gateway

   # Terminal 6 — SvelteKit 5 Admin Dashboard (:4000, includes /admin/whatsapp)
   pnpm dev:admin-web
   ```

4. **Launch Mobile Emulator & Run Flutter App:**
   ```powershell
   # List & boot your Android Emulator (skip if already open in Android Studio)
   flutter emulators
   flutter emulators --launch <emulator_id>

   # Run Flutter against your local Gateway (:3000) on Android Emulator
   Set-Location apps\mobile
   flutter run `
     --dart-define=NEIRA_API_BASE_URL=http://10.0.2.2:3000/api/v1 `
     --dart-define=NEIRA_WS_BASE_URL=http://10.0.2.2:3000/ws `
     --dart-define=NEIRA_MEDIA_BASE_URL=http://10.0.2.2:3000/media
   ```

   > **Tip (`adb reverse`):** If you prefer `localhost` URLs everywhere (identical for Android Emulator, Web, and iOS Simulator), run `adb reverse tcp:3000 tcp:3000` once per emulator boot and use `http://localhost:3000` in `.env` and `--dart-define`.

---

#### Mode B — Full Docker Stack (Single Command) + Mobile Emulator

Runs PostgreSQL, Redis, RabbitMQ, Private MinIO, Nginx (`:8080`), all 5 NestJS microservices (including FFmpeg in `media-worker` and Baileys in `whatsapp`), automatic `db-migrate` init containers, and SvelteKit Admin Web in Docker:

```powershell
# 1. Keep .env pointing to the Docker Nginx/Gateway entry (:8080)
#    PUBLIC_GATEWAY_BASE_URL=http://10.0.2.2:8080
#    MINIO_PUBLIC_MEDIA_BASE_URL=http://10.0.2.2:8080/media

# 2. Build & boot the entire backend + web stack (runs Drizzle migrations & seeds automatically)
pnpm stack:up

# 3. Run Flutter on Android Emulator (defaults already target http://10.0.2.2:8080)
Set-Location apps\mobile
flutter run
```

For **iOS Simulator** against Mode B:
```bash
cd apps/mobile
flutter run \
  --dart-define=NEIRA_API_BASE_URL=http://localhost:8080/api/v1 \
  --dart-define=NEIRA_WS_BASE_URL=http://localhost:8080/ws \
  --dart-define=NEIRA_MEDIA_BASE_URL=http://localhost:8080/media
```

Stop containers anytime with `pnpm infra:down` (Mode A) or `pnpm stack:down` (Mode B).

---

## Local Service Ports & Dashboards

| Service | Host URL | Notes |
| :--- | :--- | :--- |
| **Nginx Reverse Proxy** | `http://localhost:8080` | Routes `/api/*`, `/media/*`, `/assets/*`, `/socket.io/*` → Gateway (never direct MinIO) |
| **API Gateway & Media Proxy** | `http://localhost:3000` | Public REST (`/api/v1`), Socket.IO (`/ws`), Media Proxy (`/media/*`, `/assets/*`) |
| **Core Social & Auth** | `http://localhost:3001` | Internal service (`/health/live`, `/health/ready`) |
| **Admin RBAC & Moderation** | `http://localhost:3002` | Internal service (`/health/live`, `/health/ready`) |
| **WhatsApp Baileys API** | `http://localhost:3003` | Internal multi-session Baileys OTP & messaging service (managed via `/admin/whatsapp`) |
| **SvelteKit Admin Dashboard** | `http://localhost:4000/admin` | Internal Ops UI (Dynamic RBAC, Menus & `/admin/whatsapp` QR/Session Manager) |
| **RabbitMQ Management UI** | `http://localhost:15672` | Login: `neira` / `neira_dev_password` |
| **MinIO Console (Private)** | `http://localhost:9001` | Login: `neira_minio_access` / `neira_minio_secret_key` (all buckets private) |
| **PostgreSQL 16 + PostGIS** | `localhost:5432` | DBs: `neira_social`, `neira_admin` (`neira` / `neira_dev_password`) |
| **Redis 7** | `localhost:6379` | Rate limits, JWT revocation, feed & RBAC cache |

---

## Build, Lint & Unit Tests

```powershell
# TypeScript monorepo (build, lint/typecheck, unit tests)
pnpm build
pnpm lint
pnpm test

# Flutter mobile app (static analysis & unit/widget tests)
Set-Location apps\mobile
flutter analyze
flutter test

# Verify live Docker infrastructure connectivity (optional, requires pnpm infra:up)
pnpm verify:infra
```

## Observability, Backups & Load Testing

```powershell
# Start Prometheus (:9090) & Grafana (:3005) dashboards
docker compose -f infra/docker/docker-compose.yml --profile monitoring up -d

# Full backup (PostgreSQL dumps, Redis RDB, MinIO mirror, WhatsApp sessions + SHA-256)
.\infra\scripts\backup-all.ps1

# Non-destructive restore drill (verifies SHA-256 + restores into ephemeral test DBs)
.\infra\scripts\restore-drill.ps1 -BackupDir .\backups\neira_<timestamp>
```

---

## Documentation Suite

| Document | Purpose |
| :--- | :--- |
| [PRD.md](./docs/PRD.md) | **Product Requirements Document** — Vision, personas, v1 feature specs (Feed, Sounds, Remixes, Banda Neira Geo/Cultural Discovery, DM, Admin RBAC), UX targets, NFRs, and KPIs. |
| [ERD.md](./docs/ERD.md) | **Entity Relationship Diagram & Data Schema** — Full database diagrams across bounded contexts, table definitions, indexing strategy, Redis keyspaces, and private MinIO bucket layouts. |
| [FLOW.md](./docs/FLOW.md) | **System & User Flows** — Sequence and workflow diagrams for Auth, Gateway Upload Proxy & FFmpeg HLS Transcoding, 3-Player Pool Smooth Playback, Duets/Stitches, Feed Scoring, Real-Time DM, and Dynamic RBAC/Moderation. |
| [ARCHITECTURE.md](./docs/ARCHITECTURE.md) | **Technical Architecture** — Lean 4-service NestJS topology, Gateway Media Proxy & tiered rate limits, RabbitMQ event topology, FFmpeg CMAF/fMP4 ABR pipeline, Flutter `media_kit` playback engine, SvelteKit 5 RBAC architecture, and Docker infrastructure. |
| [ROADMAP.md](./docs/ROADMAP.md) | **Implementation Roadmap** — Phased milestones from Docker foundation to production launch and post-MVP expansion (Live Streaming, Gifting, ML Ranking), plus technical risk register. |
| [DOCS.md](./docs/DOCS.md) | **Developer & Engineering Docs** — Monorepo blueprint, REST/WebSocket API standards, RabbitMQ event catalog, RBAC permission matrix, environment variables, testing, and playback benchmark checklists. |

---

## Architectural Highlights

1. **Private MinIO + Rate-Limited Gateway Media Proxy:** All MinIO buckets (`neira-raw`, `neira-media`, `neira-assets`) are strictly private with zero direct passthrough. Every HLS stream (`/media/*`), static asset (`/assets/*`), and raw upload (`PUT /api/v1/media/upload/:videoId?token=...`) streams through `gateway-service` with path traversal sanitization, single-range validation, HMAC upload tickets, and tiered Redis rate limiting (`240/m` HLS, `20/m` full MP4 downloads, `300/m` assets, `10/m` uploads).
2. **Zero-Jank Vertical Playback UX:** FFmpeg transcodes into **2-second fMP4/CMAF HLS segments** across a 4-tier ABR ladder (`480p` cold-start → `720p`/`1080p`/`360p`) + **ThumbHash** first-frame placeholder. On Flutter, a strict **3-instance recycled `media_kit` pool** paired with a **250MB LRU loopback HLS caching proxy** preloads `N+1` proactively to achieve sub-300ms swipe-to-first-frame transitions.
3. **Lean 5-Service NestJS Microservices:** `gateway-service`, `core-social-service`, `media-worker-service`, `admin-rbac-service`, and `whatsapp-service` (Baileys OTP & messaging).
4. **Banda Neira Cultural & Place Discovery:** PostGIS geo-tagged Places/Islands discovery and curated Story Collections integrated natively alongside `For You` and `Following`.
5. **Dynamic RBAC Admin Panel:** Roles, granular `module:resource:action` permissions, and sidebar menu trees stored in PostgreSQL, rendered reactively in SvelteKit 5 via `$derived`, mapped safely to `@lucide/svelte`, and enforced server-side on every route and action.
