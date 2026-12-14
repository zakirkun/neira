# Neira — Product Requirements Document (PRD)

- **Product Name:** Neira (inspired by *Banda Neira*)
- **Document Version:** 1.0 (Draft)
- **Status:** Baseline Architecture & Scope Alignment
- **Platforms:** Mobile (Flutter — iOS & Android), Internal Web Dashboard (SvelteKit 5), Backend Microservices (NestJS)

---

## 1. Product Vision & Identity

**Neira** is a modern short-form vertical video social platform that combines the addictive speed and creative depth of TikTok with the warmth, cultural storytelling, and place-based discovery inspired by **Banda Neira** (the historic spice archipelago of Maluku, Indonesia).

### Core Product Pillars
1. **Effortless, Instant Playback:** Swiping through videos must feel instantaneous—no black screens, no micro-stutters, no audio bleed, and adaptive quality across fluctuating mobile networks (3G/4G/5G/Wi-Fi).
2. **Expressive Creation & Remixing:** Creators can capture, filter, mix sounds, stitch, duet, and reply to comments with video directly inside the mobile app.
3. **Discover Culture & Places ("Neira Trails"):** Beyond algorithmic discovery, users can explore geo-tagged places, islands, neighborhoods, and curated thematic story collections.
4. **Community & Connection:** Rich social interactions (nested comments, bookmarks, audio reuse) paired with native 1-on-1 Direct Messaging for sharing clips with friends.
5. **Governable Operations:** A fast, secure internal operations dashboard with fully **Dynamic RBAC Roles and Menus** so moderation, curation, and engineering teams can scale safely without hardcoding admin permissions.

---

## 2. Target Personas

| Persona | Goals | Key Pain Points Neira Solves |
| :--- | :--- | :--- |
| **Everyday Viewer ("Explorer")** | Discover entertaining, inspiring, and local short videos effortlessly; save favorites and send funny clips to friends. | Buffering on mobile data, black flashes between swipes, losing track of cool places seen in videos. |
| **Creator ("Storyteller")** | Record/edit stylish vertical videos with filters, text overlays, and trending sounds; collaborate via Duets/Stitches; grow a following. | Clunky upload flows, degraded video compression, lack of sound attribution or location tagging. |
| **Trust & Safety Moderator** | Review flagged videos, comments, and accounts quickly; issue strikes, shadowbans, or takedowns with an audit trail. | Slow review tools, unclear evidence context, accidental over-permissioned admin accounts. |
| **Platform Operations / Super Admin** | Curate Banda Neira / regional Story Collections, configure staff roles/menus dynamically, monitor FFmpeg transcode health. | Waiting for developer deploys just to add a new staff role or toggle sidebar menu access. |

---

## 3. v1 (MVP) Functional Requirements

### 3.1 Authentication, Onboarding & User Profiles
- **FR-AUTH-01:** Register/Login via Email + Password, Phone OTP (pluggable provider), or OAuth (Google / Apple Sign-In).
- **FR-AUTH-02:** JWT access tokens (short-lived, 15m) + rotating refresh tokens (30d) stored securely in `flutter_secure_storage` with device session tracking and remote logout.
- **FR-AUTH-03:** Onboarding flow captures unique `@username`, display name, avatar, date of birth (age-gate compliance), and initial interest/topic tags to solve cold-start feed ranking.
- **FR-PROF-01:** Public/Private user profiles displaying avatar, bio, optional location badge, follower/following/total-likes counts, and tabs: **Videos**, **Liked** (visibility toggle), **Bookmarks/Collections** (private by default), and **Reposts**.
- **FR-PROF-02:** Follow / Unfollow, Block / Unblock, Mute user, and shareable deep-link profile URLs (`https://neira.app/@username`).

### 3.2 Full-Screen Vertical Feed & Smooth Media Playback UX
- **FR-FEED-01:** Three primary top-level discovery modes on the Home screen:
  - **For You:** Personalized vertical feed driven by watch-time, completion rate, loops, likes, comments, shares, freshness, and interest affinity.
  - **Following:** Chronological + engagement-blended vertical feed of followed creators.
  - **Neira Places (Local/Cultural):** Location-aware & curated regional/island feed (see Section 3.5).
- **FR-PLAY-01 (Zero-Jank Playback):**
  - Instant first-frame paint using **ThumbHash** + WebP poster before the video surface crossfades in.
  - Strictly recycled 3-player `media_kit` pool (`N-1`, `N`, `N+1`) with proactive preloading of the next video's HLS manifest + initial 2–4s CMAF chunks via local disk cache proxy.
  - Seamless looping on completion; instant audio mute and pause when swiped off-screen or app enters background.
- **FR-PLAY-02 (Viewer Interactions & Gestures):**
  - Single tap: Play/Pause with subtle icon indicator.
  - Double tap anywhere: Like with animated heart burst at tap coordinates.
  - Long press left/right edge: `2.0x` playback speed; Long press center: Quick Action sheet (Save, Not Interested, Report, Clear Display, Playback Speed).
  - Bottom mini progress scrubber that expands on drag with timestamp preview.
  - Automatic adaptive bitrate switching (`360p` → `1080p`) with manual "Data Saver" toggle (caps at `480p`).

### 3.3 Rich On-Device Video Studio & Upload Pipeline
- **FR-CREATE-01 (Capture):** Multi-segment camera recording (`camerawesome`) supporting front/back flip, flash, speed presets (`0.5x`, `1x`, `2x`), countdown timer (`3s`/`10s`), aspect ratio `9:16`, and durations of `15s`, `60s`, and `180s`. Gallery multi-clip import supported.
- **FR-CREATE-02 (On-Device Editing):** Powered by `pro_video_editor` + `ffmpeg_kit_flutter_new`:
  - Clip trimming, splitting, reordering, and cropping.
  - Visual color filters/LUT presets, animated text overlays (timed display), and stickers.
  - Multi-track audio mixing: original camera audio volume vs. selected Sound Library track volume + voiceover recording.
- **FR-CREATE-03 (Drafts):** Creators can save unfinished edits locally in **Drift (SQLite)** with source file references and resume later offline.
- **FR-CREATE-04 (Publish Settings):** Caption (max 2,200 chars), `#hashtags`, `@mentions`, cover frame picker, **Place / Location tag**, visibility (`PUBLIC`, `FOLLOWERS`, `PRIVATE`), and toggles for *Allow Comments*, *Allow Duet*, *Allow Stitch*, and *Allow Download*.
- **FR-CREATE-05 (Resilient Upload):** Direct presigned upload to MinIO with progress tracking, background retry, and real-time processing status (`UPLOADING` → `PROCESSING` → `PUBLISHED` / `FAILED`).

### 3.4 Audio & Sounds Library
- **FR-SOUND-01:** Automatic audio extraction on backend FFmpeg worker whenever an original video is published (unless marked private), creating a reusable `Sound` entity titled `"Original Sound - @username"` with duration and waveform peak array.
- **FR-SOUND-02:** Sound Discovery sheet inside the Creator Studio (Trending, Saved Sounds, Search by title/artist, Regional/Traditional categories).
- **FR-SOUND-03:** Spinning vinyl/disc indicator on every video in the feed; tapping opens the **Sound Detail Page** showing audio preview, Save Sound button, `"Use This Sound"` CTA, and a grid of all public videos using that sound.
- **FR-SOUND-04:** Rights/moderation flag to mute or take down copyrighted/violating sounds across associated videos.

### 3.5 Banda Neira Local & Cultural Discovery
- **FR-GEO-01 (Geo-Tagged Places):** Creators can tag a video with a verified or user-selected **Place** (island, landmark, city, culinary spot, cultural site) backed by coordinates (`lat`/`lng`) and hierarchical regions (e.g., *Banda Neira → Maluku → Indonesia*).
- **FR-GEO-02 (Nearby & Region Feed):** Dedicated **Explore / Places** view featuring an interactive place header, `"Near You"` radius feed (opt-in GPS), and regional spotlights.
- **FR-GEO-03 (Place Detail Page):** Displays cover imagery, short cultural/location blurb, distance/region tag, video count, and a scrollable grid/vertical feed of videos shot at that place.
- **FR-GEO-04 (Curated Story Collections / "Neira Trails"):** Editorial teams curate themed collections via the Admin Dashboard (e.g., *"Sunset over Gunung Api"*, *"Archipelago Street Food"*, *"Traditional Crafts"*) that appear as featured cards on Explore and can be watched back-to-back as a curated playlist.

### 3.6 Social Remix Tools (Duets, Stitches & Video Replies)
- **FR-REMIX-01 (Duet):** Record alongside an existing public video (if creator enabled `allow_duet`). Supported layouts in v1: **Side-by-Side (50/50)**, **Top-Bottom**, and **Picture-in-Picture (React)**. Synchronized playback during recording and composited cleanly via `ffmpeg_kit_flutter_new` (or server-verified metadata).
- **FR-REMIX-02 (Stitch):** Select a `1s–5s` clip segment from an existing video (`allow_stitch = true`), then record/append the creator's continuation seamlessly.
- **FR-REMIX-03 (Video Comment Reply):** Tap `"Reply with Video"` on any comment; renders the comment sticker overlay onto the camera/editor canvas and links the newly published video directly to that parent comment thread.
- **FR-REMIX-04 (Attribution & Cascading Privacy):** Every remix displays a clickable attribution badge (`Duet with @creator` / `Stitched with @creator` / `Replying to @user`). If the parent video is deleted or made private, attribution links degrade gracefully without breaking playback.

### 3.7 Engagement, Search & Notifications
- **FR-ENG-01:** Like/Unlike videos (optimistic UI + Redis write-behind counter sync).
- **FR-ENG-02:** Nested Comments (2-level threading: top-level comment + replies), comment likes, creator "Pinned Comment" & "Liked by Creator" badge, and video-reply indicator.
- **FR-ENG-03:** Bookmarks organized into custom user Collections (e.g., *"Travel Ideas"*, *"Recipes"*).
- **FR-ENG-04:** Share sheet: Send to Neira DM friend, Copy deep link, System OS share, Save to device (optional Neira watermark).
- **FR-SEARCH-01:** Unified search with tabs: **Top**, **Videos**, **Users**, **Sounds**, **Hashtags**, and **Places**, plus trending search chips and recent search history.
- **FR-NOTIF-01:** Real-time push (FCM/APNs) and in-app Activity Inbox categorized by Likes, Comments, New Followers, Mentions/Remixes, and System/Moderation notices.

### 3.8 Direct Messaging (1-on-1 Real-Time Chat)
- **FR-DM-01:** Real-time 1-on-1 conversations powered by WebSockets (Socket.IO via `gateway-service` + Redis Pub/Sub).
- **FR-DM-02:** Supported message types in v1: Text, Emoji/Reactions, **Shared Neira Video Card** (inline playable preview tapping into full-screen feed), and Image attachments.
- **FR-DM-03:** Message delivery states (`sending`, `sent`, `delivered`, `read`), typing indicators, unread badges, and local offline caching in Drift.
- **FR-DM-04:** DM Privacy Settings: allow messages from *Everyone*, *Mutual Followers (Friends)* (default), or *No One*, plus Message Request inbox for non-mutuals and one-tap Report/Block.

### 3.9 Internal Web Dashboard (SvelteKit 5 + Dynamic RBAC & Menus)
- **FR-ADMIN-01 (Dynamic RBAC Engine):**
  - Manage **Roles** (e.g., `super_admin`, `trust_safety_lead`, `moderator`, `content_curator`, `media_ops`, `analyst`).
  - Manage granular **Permissions** (`module:resource:action`, e.g. `moderation:report:resolve`, `rbac:menu:write`, `curation:collection:publish`).
  - Assign multiple roles per admin user; compute effective permission set server-side and cache in Redis with instant invalidation on role edits.
- **FR-ADMIN-02 (Dynamic Hierarchical Menus):**
  - CRUD UI to define sidebar navigation groups, parent/child menu items, route paths, sort order, visibility flags, **Lucide icon keys** (mapped to `@lucide/svelte`), and required permission codes.
  - Admin sidebar renders exclusively the branches authorized for the signed-in user; server hooks (`hooks.server.ts`) and `+page.server.ts` enforce identical authorization on direct URL navigation and form actions.
- **FR-ADMIN-03 (Content Moderation & Trust/Safety):**
  - Prioritized Moderation Queue for reported videos, comments, sounds, and user profiles with inline HLS video player, reporter context, and creator strike history.
  - Actions: *Dismiss*, *Hide from For You (Shadow-restrict)*, *Remove Content (with reason)*, *Issue Strike*, *Suspend/Ban User*, *Mute Sound*.
- **FR-ADMIN-04 (Banda Neira Places & Curated Collections CMS):**
  - Manage verified Places (geo coordinates, cover image, cultural description, featured flag) and build/reorder **Curated Story Collections** by adding published videos.
- **FR-ADMIN-05 (Media Pipeline & Operations Monitor):**
  - Live view of FFmpeg transcode jobs (`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`), failure error inspection, and one-click **Retry Job** dispatch to RabbitMQ.
- **FR-ADMIN-06 (Immutable Audit Logs):**
  - Every state-changing admin action logs actor, role, IP, target entity, before/after diff JSON, and timestamp; searchable & exportable (CSV).

---

## 4. Non-Functional Requirements (NFRs)

| Category | Requirement & Target |
| :--- | :--- |
| **Playback Latency (TTFF)** | Preloaded swipe (`N+1`) Time-to-First-Frame **< 150ms** (p95 < 300ms); Cold-start video TTFF **< 600ms** on 4G. |
| **Scroll Smoothness** | Sustained **60fps** (120fps on ProMotion displays) during rapid vertical swiping; zero UI-thread blocking during controller recycling. |
| **Mobile Memory Ceiling** | Video player pool + cache overhead strictly bounded (**<= 3 active `media_kit` instances**, disk cache LRU capped at **250MB** configurable). |
| **API Latency** | Feed fetch API **p95 < 120ms**; Engagement write (like/bookmark) **p95 < 80ms** via Redis acceleration. |
| **Transcoding SLA** | 30-second 1080p upload transcoded to 4-rung CMAF/HLS + audio + ThumbHash in **< 25s** per worker; horizontally scalable via RabbitMQ competing consumers. |
| **Availability & Resilience** | Graceful degradation when Media Worker is busy (uploads stay queued in RabbitMQ); DLQ with exponential retry; no single point of failure in stateless NestJS services. |
| **Security & Privacy** | Password hashing via Argon2id; TLS in transit; MinIO private `raw` bucket with short-lived presigned PUT URLs (10 min expiry); RBAC enforced server-side on every admin endpoint; rate-limiting per IP & user in Redis. |
| **Data Integrity** | Soft-deletes for user-generated content and moderation compliance; immutable audit trail for admin actions. |

---

## 5. Success Metrics & KPIs

- **Media UX Health:** Median swipe TTFF, Rebuffer Ratio (`< 0.5%`), Video Startup Failure Rate (`< 0.2%`), Player OOM Crash Rate (`< 0.05%`).
- **Engagement:** Average session length, video completion rate (`>= 65%` on 15s clips), Likes/Comments/Shares per 100 views, Sound reuse rate, Duet/Stitch creation ratio.
- **Discovery:** % of sessions engaging with **Neira Places / Curated Collections**.
- **Operations:** Median time-to-review for high-severity moderation reports, FFmpeg job success rate (`>= 99.5%`).

---

## 6. Out of Scope for v1 (Scheduled in Roadmap Post-MVP)

- Live Streaming (RTMP/WebRTC ingest + LL-HLS fan-out) & Virtual Gifting / Wallet economy → **Phase 6**.
- Two-tower Deep Learning Recommendation Engine (Kafka + Vector DB / Feature Store) → **Phase 6** (v1 uses Redis/Postgres hybrid heuristic + real-time affinity scoring).
- In-app Creator Monetization, Shop/E-commerce, and Ad Manager → **Phase 7**.
- Group Chats (3+ participants) and Voice/Video Calls in DM → **Phase 6**.
