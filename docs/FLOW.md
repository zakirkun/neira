# Neira — System & User Flows (FLOW)

This document maps all critical end-to-end user journeys and internal microservice flows across **Flutter Mobile**, **NestJS Microservices**, **MinIO**, **RabbitMQ**, **Redis**, **PostgreSQL**, and the **SvelteKit 5 Admin Dashboard**.

---

## 1. Authentication & Silent Token Refresh Flow

```mermaid
sequenceDiagram
    actor User
    participant App as Flutter App (Dio + SecureStorage)
    participant GW as API Gateway
    participant Social as Core Social & Auth Service
    participant Redis as Redis
    participant DB as PostgreSQL (neira_social)

    User->>App: Sign in (Email/Password or OAuth)
    App->>GW: POST /api/v1/auth/login
    GW->>Social: RPC auth.login(credentials, deviceInfo)
    Social->>DB: Verify Argon2id hash & create auth_session
    Social-->>GW: accessToken (15m, jti) + refreshToken (30d)
    GW-->>App: 200 OK (tokens + user profile)
    App->>App: Persist tokens in flutter_secure_storage

    Note over App,GW: Subsequent expired Access Token
    App->>GW: GET /api/v1/feed/fyp (Expired JWT)
    GW-->>App: 401 Unauthorized (TOKEN_EXPIRED)
    App->>App: Dio Interceptor queues concurrent requests
    App->>GW: POST /api/v1/auth/refresh (refreshToken)
    GW->>Social: RPC auth.refresh(refreshToken)
    Social->>DB: Validate hash & rotate refresh_token_hash
    Social->>Redis: Optional revoke old jti on logout/compromise
    Social-->>GW: New accessToken + rotated refreshToken
    GW-->>App: 200 OK
    App->>GW: Replay queued requests with new accessToken
```

---

## 2. Rich Video Creation, Direct Upload & FFmpeg HLS/CMAF Pipeline

Combines on-device rich editing (`camerawesome` + `pro_video_editor` + `ffmpeg_kit_flutter_new`) with asynchronous server-side Adaptive Bitrate (ABR) packaging.

```mermaid
sequenceDiagram
    actor Creator
    participant App as Flutter Studio (Drift + FFmpegKit)
    participant GW as API Gateway
    participant Social as Core Social Service
    participant MinIO as MinIO (neira-raw / neira-media)
    participant RMQ as RabbitMQ
    participant Worker as Media Transcoding Worker
    participant Admin as Admin RBAC Service

    Creator->>App: Record clips, apply filters/text/sound mix, select Place
    App->>App: Export local composite MP4 via ffmpeg_kit_flutter_new
    App->>App: Save draft state in Drift (SQLite) for crash resilience

    App->>GW: POST /api/v1/videos/upload-init (caption, soundId, placeId, remixMeta, fileSize)
    GW->>Social: Create Video (status=UPLOADING) & sign 10-min HMAC upload ticket
    Social-->>GW: videoId + uploadUrl (/api/v1/media/upload/{videoId}?token=...) + rawObjectKey
    GW-->>App: 201 Created

    App->>GW: Streaming HTTP PUT /api/v1/media/upload/{videoId}?token=... (Rate-limited 10/min)
    GW->>GW: Verify HMAC ticket, videoId match & Content-Length <= 300MB
    GW->>MinIO: Stream request body directly to private neira-raw bucket (zero RAM buffering)
    MinIO-->>GW: 200 OK (ETag)
    GW-->>App: 200 OK

    App->>GW: POST /api/v1/videos/{videoId}/upload-complete
    GW->>Social: Verify object exists in MinIO, set status=PROCESSING
    Social->>RMQ: Publish media.transcode.requested (videoId, rawKey, extractSound)
    RMQ->>Admin: Track TranscodeJob (status=QUEUED)
    GW-->>App: 202 Accepted (Creator sees "Processing" banner)

    RMQ->>Worker: Consume media.transcode.requested
    Worker->>RMQ: Publish media.transcode.started
    Worker->>MinIO: Download raw source to scratch volume
    Worker->>Worker: ffprobe metadata + duration/orientation check
    Worker->>Worker: FFmpeg transcode 4-rung ABR (1080p/720p/480p/360p) fMP4/CMAF 2s HLS
    Worker->>Worker: Generate WebP poster + animated preview + ThumbHash
    Worker->>Worker: Extract original AAC audio + waveform peaks (if original sound)
    Worker->>MinIO: Upload master.m3u8, playlists, .m4s segments, poster, audio to neira-media
    Worker->>RMQ: Publish media.transcode.completed (urls, thumbhash, soundMeta)

    RMQ->>Social: Update Video (status=PUBLISHED, urls, thumbhash), create Sound if original
    RMQ->>Admin: Update TranscodeJob (status=COMPLETED, durationMs)
    Social->>GW: Push Socket.IO event video.ready -> Creator
    GW-->>App: Toast "Your Neira video is live!" & clear Drift draft
```

---

## 3. Zero-Jank Vertical Feed & Smooth Playback Flow (3-Player Pool + Local Proxy)

This flow eliminates cold-start black screens, decoder OOM crashes, and micro-stutters during rapid swiping.

```mermaid
flowchart TD
    A["User Opens Feed (For You / Following / Places)"] --> B["Fetch Feed Cursor Batch (10 items with hlsUrl, posterUrl, thumbhash)"]
    B --> C["Render PageView.builder with Instant ThumbHash + Cached Poster"]
    C --> D["Acquire Player Slot from 3-Instance media_kit Pool (Prev / Active / Next)"]
    D --> E["Active Video N: Open via Local HLS Cache Proxy (127.0.0.1:port/proxy)"]
    E --> F{"Proxy Cache Hit for manifest + init.mp4 + seg_0001.m4s?"}
    F -- "Yes (Preloaded)" --> G["Serve from Local Disk LRU Cache (< 5ms)"]
    F -- "No (Cold Start)" --> H["Stream via Gateway Media Proxy (Rate-Limited) from Private MinIO & Write-Through to LRU"]
    G --> I["Hardware Decoder Renders First Frame"]
    H --> I
    I --> J["First-Frame Callback Fires -> Crossfade Poster to Video Surface (120ms)"]
    J --> K["Proactive Background Prefetch: Fetch N+1 master.m3u8 + init.mp4 + first 2 segments (4s)"]
    K --> L["Prepare Recycled Next Player Slot for N+1 (Muted, Paused at 0ms)"]
    L --> M["User Swipes Up to N+1"]
    M --> N["Instant Mute & Pause N; Promote Pre-Warmed N+1 to Active & Unmute"]
    N --> O["Recycle N-1 Player Instance via player.open() for N+2"]
    O --> P{"Buffer Below 3 Items Remaining?"}
    P -- "Yes" --> Q["Prefetch Next Feed Cursor Page in Background"]
    P -- "No" --> K
```

### Playback Lifecycle Guardrails
- **App Backgrounded / Route Pushed (e.g., Profile or DM):** Active player immediately pauses and releases audio focus; resumes automatically on return.
- **Fast-Swipe Cancellation:** If a user flings rapidly through 5 items in `< 1s`, debounce `150ms` before starting active network fetches and abort stale in-flight prefetch requests via `CancelToken`.
- **Memory Pressure Callback:** Listening to `WidgetsBindingObserver.didHaveMemoryPressure` immediately releases the `N-1` slot buffer and trims proxy memory buffers without killing the currently visible video.

---

## 4. Social Remix Flows (Duet, Stitch & Video Comment Reply)

```mermaid
flowchart LR
    subgraph Trigger["Remix Initiation"]
        V["Public Video (allow_duet / allow_stitch)"]
        C["Comment Row (Reply with Video)"]
    end

    V -- "Tap Duet" --> D1["Download MP4 Fallback into Temp Cache"]
    D1 --> D2["Choose Layout: Side-by-Side / Top-Bottom / React PiP"]
    D2 --> D3["Synchronized Split Recording (camerawesome + media_kit playback)"]
    D3 --> D4["On-Device Composite via ffmpeg_kit_flutter_new"]
    D4 --> PUB["Upload with parent_video_id + remix_type=DUET + layout JSON"]

    V -- "Tap Stitch" --> S1["Download MP4 & Open 1s-5s Trim Scrubber"]
    S1 --> S2["Record Continuation Clip in Studio"]
    S2 --> S3["Concatenate Trimmed Clip + New Clip via ffmpeg_kit_flutter_new"]
    S3 --> PUB2["Upload with parent_video_id + remix_type=STITCH + trim range JSON"]

    C -- "Tap Video Reply" --> R1["Render Comment Bubble Sticker Asset"]
    R1 --> R2["Overlay Sticker on Studio Canvas (Timed Duration)"]
    R2 --> PUB3["Upload with reply_comment_id + remix_type=VIDEO_REPLY"]

    PUB --> NOTIF["Notify Original Creator / Commenter via RabbitMQ"]
    PUB2 --> NOTIF
    PUB3 --> NOTIF
```

---

## 5. Engagement Write-Behind & For You Feed Scoring Loop

To keep like/view APIs blazing fast (`< 80ms`) without hammering PostgreSQL with row locks on viral videos, counters use **Redis write-behind batching**.

```mermaid
sequenceDiagram
    actor Viewer
    participant App as Flutter App
    participant GW as API Gateway
    participant Social as Core Social Service
    participant Redis as Redis
    participant RMQ as RabbitMQ
    participant DB as PostgreSQL

    Note over Viewer,App: Optimistic Like
    Viewer->>App: Double-tap Video
    App->>App: Instant Heart Animation + Local Counter +1
    App->>GW: POST /api/v1/videos/{id}/like
    GW->>Social: Toggle Like
    Social->>DB: INSERT INTO video_likes ON CONFLICT DO NOTHING
    Social->>Redis: HINCRBY video:cnt:{id} likes 1
    Social->>RMQ: Publish engagement.video.liked (Notify Author)
    Social-->>App: 200 OK

    Note over App,DB: Watch Telemetry Batch (sent every 5 swipes or on app pause)
    App->>GW: POST /api/v1/telemetry/watch-batch (events[])
    GW->>Social: Ingest Batch
    Social->>RMQ: Publish analytics.watch.recorded
    RMQ->>Social: Async Worker writes partitioned watch_events + updates user_interests weights
    Social->>Redis: HINCRBY video:cnt:{id} views 1 & SADD feed:seen:{userId} {id}

    Note over Social,DB: Background Flush Cron (Every 10s)
    Social->>Redis: Scan & pop dirty video:cnt:* deltas
    Social->>DB: Bulk UPDATE videos SET views_count = views_count + delta, likes_count = ...
```

### v1 Hybrid "For You" Ranking Formula
When `feed:fyp:{userId}` runs low, `core-social-service` fetches fresh + trending candidate videos (excluding `feed:seen:{userId}`, blocked users, and shadow-restricted content) and ranks them with a weighted heuristic score:
- **Engagement Velocity:** `(likes * 2 + comments * 4 + bookmarks * 5 + shares * 6) / max(views, 1)`
- **Completion & Loop Boost:** Average `completion_ratio` and `did_loop` rate from `watch_events`
- **Affinity Match:** Cosine/tag overlap between video hashtags/place/sound and `user_interests` weights
- **Time Decay:** Exponential recency decay so fresh Banda Neira & trending creators break through
- **Diversity Guard:** Never place 2 consecutive videos from the same author or exact same sound

---

## 6. Banda Neira Geo & Curated Cultural Discovery Flow

```mermaid
flowchart TD
    A["User Opens Explore / Places Tab"] --> B{"Location Permission Granted?"}
    B -- "Yes" --> C["Query GET /api/v1/places/nearby?lat=&lng=&radiusKm=50"]
    B -- "No" --> D["Query GET /api/v1/places/featured (Banda Neira & Featured Archipelago Spots)"]
    C --> E["PostGIS ST_DWithin Spatial Query + Video Count Ranking"]
    D --> F["Render Featured Curated Story Collections ('Neira Trails') + Place Cards"]
    E --> F
    F --> G["User Taps a Place (e.g., Benteng Belgica, Banda Neira)"]
    G --> H["Place Detail Page: Cultural Blurb, Map Pin, Video Grid"]
    H --> I["Tap Any Video -> Opens Full-Screen Vertical Feed Scoped to Place Playlist"]
    F --> J["User Taps a Curated Collection"]
    J --> K["Sequential Full-Screen Story Playlist Mode"]
```

---

## 7. Real-Time Direct Messaging & In-Chat Video Sharing Flow

```mermaid
sequenceDiagram
    actor Alice
    participant AppA as Alice Flutter App (Socket.IO + Drift)
    participant GW as API Gateway (Socket.IO + Redis Adapter)
    participant Social as Core Social Service
    participant Redis as Redis Pub/Sub
    participant DB as PostgreSQL
    participant AppB as Bob Flutter App

    Alice->>AppA: Tap Share -> Send Video to Bob
    AppA->>AppA: Insert optimistic message (state=SENDING) in Drift
    AppA->>GW: WS emit dm:send (conversationId, msgType=VIDEO_SHARE, sharedVideoId, clientMsgId)
    GW->>Social: Validate DM Privacy (Mutuals / Block / Request check) & persist message
    Social->>DB: INSERT INTO messages + UPDATE conversations.last_message_at
    Social-->>GW: Persisted MessageDTO + sharedVideo snapshot
    GW-->>AppA: WS ack dm:sent (clientMsgId -> serverMsgId)
    GW->>Redis: Publish to room user:{bobId}
    Redis->>GW: Deliver to Bob's connected Gateway pod
    alt Bob is Online
        GW-->>AppB: WS event dm:message (MessageDTO)
        AppB->>AppB: Persist in Drift & show inline Video Card
        AppB->>GW: WS emit dm:read (conversationId, lastReadMessageId)
        GW-->>AppA: WS event dm:read_receipt
    else Bob is Offline
        Social->>Social: Enqueue Push Notification (FCM/APNs) via RabbitMQ
    end
```

---

## 8. Internal Admin Dashboard: Dynamic RBAC Menu Resolution & Moderation Takedown

```mermaid
sequenceDiagram
    actor Mod as Trust & Safety Moderator
    participant Web as SvelteKit 5 Dashboard (Server + UI)
    participant GW as API Gateway
    participant Admin as Admin RBAC & Moderation Service
    participant Redis as Redis
    participant RMQ as RabbitMQ
    participant Social as Core Social Service

    Note over Mod,Admin: 1. Login & Dynamic RBAC Menu Resolution
    Mod->>Web: Open /admin/moderation
    Web->>Web: hooks.server.ts reads httpOnly session cookie
    Web->>GW: GET /api/v1/admin/me/access (Bearer Admin JWT)
    GW->>Admin: Resolve roles, permissions, and menu tree
    Admin->>Redis: Check admin:perms:{id} & admin:menu:{id}
    alt Cache Miss
        Admin->>Admin: Query admin_user_roles -> role_permissions -> menus (filtered tree)
        Admin->>Redis: Cache permissions + filtered menu tree (30m TTL)
    end
    Admin-->>Web: { admin, roles, permissions[], menuTree[] }
    Web->>Web: +page.server.ts verifies 'moderation:report:read' (else 403)
    Web-->>Mod: Render Sidebar via Svelte 5 $derived + @lucide/svelte iconMap

    Note over Mod,Social: 2. Content Takedown & Audit Trail
    Mod->>Web: Review reported video (inline HLS player) -> Click "Remove & Issue Strike"
    Web->>GW: POST /api/v1/admin/moderation/reports/{id}/resolve
    GW->>Admin: Guard checks 'moderation:report:resolve'
    Admin->>Admin: Save moderation_action, user_strike, update report=RESOLVED
    Admin->>Admin: Append immutable AUDIT_LOGS row (before/after JSON + IP)
    Admin->>RMQ: Publish moderation.video.removed (videoId, reason, strikeCount)
    RMQ->>Social: Set video.status = REMOVED, purge Redis video:meta:{id}, notify author
    Admin-->>Web: 200 OK -> Queue advances to next report
```

### Dynamic RBAC Cache Invalidation Rule
Whenever a Super Admin edits any Role, Permission assignment, or Menu item in `/admin/rbac`:
1. `admin-rbac-service` commits the transaction and writes an `audit_logs` entry.
2. Affected `admin:perms:*` and `admin:menu:*` keys are immediately purged from Redis.
3. On the very next navigation or action in SvelteKit, `hooks.server.ts` receives the updated permission set and menu tree with zero redeploy or logout required.
