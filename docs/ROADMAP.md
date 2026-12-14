# Neira — Product & Engineering Roadmap

This roadmap breaks down the delivery of **Neira** into incremental, shippable phases—starting with Docker & core streaming infrastructure, locking in smooth playback UX early, building out the rich creator/social/cultural/DM v1 feature set, and establishing a clear path to post-MVP scale.

---

## Phase Overview

```mermaid
flowchart TD
    P0["Phase 0: Infra & Monorepo (Weeks 1-2)"] --> P1["Phase 1: Auth, Media Pipeline & Smooth Feed MVP (Weeks 3-5)"]
    P1 --> P2["Phase 2: Rich Creator Studio, Sounds & Engagement (Weeks 6-8)"]
    P2 --> P3["Phase 3: Remixes, Banda Neira Places & Real-Time DM (Weeks 9-11)"]
    P3 --> P4["Phase 4: SvelteKit 5 Dynamic RBAC Dashboard & Moderation (Weeks 12-14)"]
    P4 --> P5["Phase 5: Performance Hardening, QA & Beta Launch (Weeks 15-16)"]
    P5 --> P6["Phase 6+: Live Streaming, Gifting & ML Ranker (Post-MVP)"]
```

---

## Phase 0 — Foundation, Monorepo & Docker Infrastructure (Weeks 1–2)
**Goal:** Zero-friction local environment where every developer can boot the entire stack with one command.

- **Deliverables:**
  - Initialize pnpm monorepo (`apps/gateway`, `apps/core-social`, `apps/media-worker`, `apps/admin-rbac`, `apps/admin-web`, `packages/contracts`) and Flutter workspace (`apps/mobile`).
  - Complete `docker-compose.yml` with PostgreSQL 16 + PostGIS, Redis 7, RabbitMQ (with exchange/DLQ definitions), MinIO + bucket auto-init (`neira-raw`, `neira-media`, `neira-assets`), and Nginx HLS edge proxy.
  - Database migration tooling (Prisma or Drizzle/TypeORM) separated for `neira_social` and `neira_admin`.
  - Shared logging (`pino`), correlation IDs, health check endpoints (`/health/live`, `/health/ready`), and CI lint/typecheck pipelines.
- **Exit Criteria:** `docker compose up` boots all infra + skeleton services cleanly; RabbitMQ round-trip test and MinIO presigned PUT test pass.

---

## Phase 1 — Core Auth, Media Pipeline & Zero-Jank Playback MVP (Weeks 3–5)
**Goal:** Prove the hardest technical pillar first—uploading a video, transcoding CMAF/HLS, and swiping a butter-smooth vertical feed on physical iOS & Android devices.

- **Backend Deliverables:**
  - `core-social-service`: Email/OAuth Auth, Argon2id, JWT + rotating refresh tokens, User Profiles, Follow/Unfollow, Presigned Upload Init/Complete.
  - `media-worker-service`: FFmpeg 4-rung ABR (`360p`/`480p`/`720p`/`1080p`) fMP4/CMAF 2s HLS pipeline, WebP poster + preview + **ThumbHash** generator, original audio extraction, RabbitMQ completion events.
  - `gateway-service`: Public REST routing, JWT guard, Redis rate limiting.
- **Flutter Deliverables:**
  - Riverpod v3 codegen + GoRouter (`StatefulShellRoute`) + Dio auth-refresh interceptor + Freezed models + Drift setup.
  - **`VideoPlayerPoolManager`** (strict 3-instance `media_kit` recycled pool) + **`LocalHlsCacheProxy`** (250MB disk LRU + proactive `N+1` prefetch) + ThumbHash first-frame crossfade.
  - Vertical `For You` & `Following` swipe feed with tap pause, double-tap like animation, long-press 2× speed, and interactive scrubber.
- **Exit Criteria:** Physical mid-range Android & iOS test achieves **p95 swipe TTFF < 300ms**, sustained **60fps**, and **0 OOM crashes** across 100 continuous swipes.

---

## Phase 2 — Rich On-Device Creator Studio, Sounds Library & Core Engagement (Weeks 6–8)
**Goal:** Complete the core create-and-engage social loop.

- **Backend Deliverables:**
  - Sounds Library CRUD, Sound Detail feed, Save Sound, waveform peak metadata.
  - Engagement engine: Video Likes (Redis write-behind counters), 2-level Nested Comments + Pinning + Creator-Liked badge, Bookmark Folders/Collections, Share deep links.
  - Unified Search (`Top`, `Videos`, `Users`, `Sounds`, `Hashtags`) using Postgres trigram/full-text indexes + Trending Hashtags cache.
  - Watch telemetry batch ingestion + v1 Hybrid For You scoring job.
  - Activity Notifications inbox + FCM/APNs push pipeline.
- **Flutter Deliverables:**
  - Rich Creator Studio: `camerawesome` multi-segment capture (speed/timer/flip), gallery import, `pro_video_editor` + `ffmpeg_kit_flutter_new` (trim, LUT filters, timed text/stickers, dual-track audio mixing with Sounds Library).
  - Offline Studio Drafts persisted in Drift + resilient background upload queue.
  - Comments bottom sheet, Sound Detail page with `"Use This Sound"`, Bookmark collections UI, Search & Profile screens.
- **Exit Criteria:** A creator can record/filter/mix a sound, save draft offline, publish, extract original sound, and another user can reuse that sound and comment/bookmark smoothly.

---

## Phase 3 — Social Remixes, Banda Neira Places Discovery & Real-Time DM (Weeks 9–11)
**Goal:** Deliver Neira's signature cultural identity, viral remix loops, and private social sharing.

- **Backend Deliverables:**
  - **Remix Lineage:** Duet, Stitch, and Video Comment Reply associations, permission checks (`allow_duet`, `allow_stitch`), and cascade-safe attribution metadata.
  - **Banda Neira Geo & Cultural Discovery:** PostGIS Places API (`nearby`, `featured`, `detail`, place-scoped video feed) + Curated Story Collections ("Neira Trails") API.
  - **Direct Messaging:** 1-on-1 conversations (`pair_key`), DM privacy enforcement (`EVERYONE`/`MUTUALS`/`NONE`), Message Requests, Socket.IO gateway with Redis Pub/Sub adapter, typing/read receipts, inline Video Share cards.
- **Flutter Deliverables:**
  - Duet split-screen / PiP synchronized recording + FFmpeg compositor; Stitch 1–5s trimmer + continuation recorder; Video Comment Reply sticker overlay.
  - **Explore / Neira Places** tab: Nearby & Featured Places, Place Detail pages, Curated Collection playlist mode, and Place picker during video publishing.
  - Real-time DM inbox & chat screen with Drift offline caching, optimistic send, and playable inline Neira Video cards.
- **Exit Criteria:** Two devices exchange shared Neira videos in real-time chat (< 200ms delivery), create a Duet/Stitch from a video, and browse geo-tagged Banda Neira places.

---

## Phase 4 — SvelteKit 5 Internal Dashboard, Dynamic RBAC & Moderation (Weeks 12–14)
**Goal:** Give Trust & Safety, Editorial Curation, and Ops full self-service control without developer intervention.

- **Backend Deliverables (`admin-rbac-service`):**
  - Admin Auth + Dynamic RBAC engine (`roles`, `permissions`, `role_permissions`, `menus`, `menu_permissions`) with Redis permission/menu tree caching and instant invalidation.
  - Moderation Queue API (prioritized reports, inline playback URLs, Dismiss / Shadow-Restrict / Remove / Strike / Ban / Mute Sound actions emitting RabbitMQ events to `core-social-service`).
  - Curated Collections & Verified Places management endpoints.
  - Transcode Job dashboard & manual RabbitMQ Retry trigger.
  - Immutable Audit Logs viewer & CSV export.
- **Web Deliverables (`apps/admin-web`):**
  - SvelteKit 5 + Tailwind CSS v4 + `@lucide/svelte` icon registry + `$derived` dynamic sidebar + `hooks.server.ts` / `+page.server.ts` strict permission guards.
  - Screens: Operations Overview, Moderation Queue (with embedded HLS video player), Users & Strikes, Videos & Sounds Manager, Banda Neira Places & Curated Collections Builder, **Dynamic Role/Permission Matrix & Menu Tree Builder**, Transcode Jobs Monitor, Audit Logs.
- **Exit Criteria:** A Super Admin creates a brand-new custom role + menu item in the UI, assigns it to a test staff user, and that user immediately sees only the granted menu items while unauthorized routes return HTTP `403`.

---

## Phase 5 — Performance Hardening, Security Audit & Launch Readiness (Weeks 15–16)
**Goal:** Stress-test playback, transcoding throughput, and security before public release.

- **Deliverables:**
  - Mobile profiling on low/mid/high-tier Android & iOS hardware (frame timing, thermal throttling, battery drain, network drop recovery from Wi-Fi → 3G → offline).
  - Load testing (`k6`) on Feed API, Like/View bursts, Socket.IO concurrent DM connections, and parallel FFmpeg upload storms (`--scale neira-media-worker`).
  - Security review: Presigned URL expiry/size enforcement, RBAC bypass fuzzing, DM privacy bypass tests, rate limit tuning, backup/restore drills for PostgreSQL & MinIO.
  - CDN setup in front of MinIO (`neira-media`) + production monitoring dashboards (Grafana/Prometheus) and alerting.
- **Exit Criteria:** All NFR targets from `PRD.md` verified in staging; zero P0/P1 security or crash issues.

---

## Phase 6+ — Post-MVP Expansion (Future Quarters)

| Phase | Initiative | Key Architectural Additions |
| :--- | :--- | :--- |
| **Phase 6** | **Live Streaming & Virtual Gifting** | RTMP/WebRTC ingest (LiveKit / SRS / MediaMTX), Low-Latency HLS fan-out, real-time live chat, ledger-backed Wallet & Gift transaction service. |
| **Phase 6** | **ML Recommendation Engine v2** | Event streaming (Kafka/Redpanda), visual/audio/text embeddings (`pgvector` or Qdrant), two-tower retrieval + lightweight ranking model. |
| **Phase 7** | **Creator Studio Pro & Monetization** | Creator analytics dashboard (retention curves, traffic sources), group DMs, creator tipping/subscriptions, regional cultural campaigns. |

---

## Technical Risk Register & Mitigations

| Risk | Severity | Mitigation |
| :--- | :--- | :--- |
| **Android hardware decoder exhaustion when swiping fast** | High | Strict 3-player `media_kit` pool cap, `150ms` fast-fling debounce, reuse via `player.open()`, and aggressive `didHaveMemoryPressure` eviction. |
| **Large APK/IPA size from `ffmpeg_kit_flutter_new` + `media_kit`** | Medium | Use ABI splits (`--split-per-abi` / Android App Bundle `.aab`), pick the minimal GPL/LGPL codec subset needed for H.264/AAC/filters, and avoid duplicating redundant codec libs. |
| **FFmpeg CPU spikes saturating backend host** | High | Isolate `media-worker-service` with Docker CPU/RAM quotas, `prefetch(1)` per worker, enforce upload duration/size limits, and scale worker replicas horizontally. |
| **Local HLS cache proxy consuming excessive device storage** | Medium | Hard 250MB LRU disk cap with periodic pruning on startup and user-accessible "Clear Cache" setting in Profile. |
| **RBAC desync between UI menus and backend APIs** | High | Single source of truth for permission codes in `packages/contracts`; SvelteKit UI only hides nav items while both `+page.server.ts` and `admin-rbac-service` enforce permission guards independently. |
| **Viral video counter lock contention in PostgreSQL** | Medium | Route all high-frequency `views` and `likes` increments through Redis `HINCRBY` and flush batched deltas to PostgreSQL every 10 seconds. |
