# Neira Platform — Exhaustive Deep Code & Architecture Audit (`AUDIT.md`)

- **Audit Date:** 2026-12-15
- **Repository:** `neira` (Monorepo: NestJS Microservices + SvelteKit 5 Admin Web + Flutter Mobile + Docker/Nginx/Monitoring Infra)
- **Baseline Specs Compared:** `docs/PRD.md`, `docs/ERD.md`, `docs/FLOW.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/LAUNCH_READINESS.md`
- **Audit Scope:** Line-by-line static inspection of all source files across `packages/contracts`, `packages/common`, `apps/core-social`, `apps/gateway`, `apps/media-worker`, `apps/whatsapp-service`, `apps/admin-rbac`, `apps/admin-web`, `apps/mobile` (all 58 Dart files + Android/iOS native configs + assets), `infra/**`, `scripts/**`, `.github/**`, all 6 `Dockerfile`s, `.env.example`, `.gitignore`, and `README.md`.

### Legend

- **Classifications:**
  - `BUG` — Confirmed runtime defect, crash, logic error, or broken integration.
  - `SECURITY` — Vulnerability, hardcoded secret, auth/RBAC/privacy bypass, or injection risk.
  - `STUB` — Placeholder UI, hardcoded mock data, no-op button, or fake script pretending to implement a feature.
  - `GAP` — Partial implementation, schema/DTO drift, missing validation/pagination/config, or spec deviation.
  - `NOT IMPLEMENTED` — PRD/Architecture/Flow requirement completely absent from the codebase.
- **Severities:**
  - **P0 (Critical):** Production/security blocker, guaranteed runtime crash, data leak, privilege escalation, or core flow non-functional.
  - **P1 (High):** Major reliability defect, broken user journey, unauthenticated/unsafe behavior, or high-impact feature stub.
  - **P2 (Medium):** Partial CRUD, race conditions, index/performance gaps, monitoring/CI/DevOps defects.
  - **P3 (Low):** Polish, minor edge cases, doc inaccuracies, unused assets/dependencies.

---

## Executive Summary & Readiness Scorecard

### Module Health Overview

| Layer / App | P0 Critical | P1 High | P2 Medium | P3 Low | Reality Assessment |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`packages/contracts` & `packages/common`** | 1 | 1 | 3 | 1 | Hardcoded media ticket secret; `client-boot-token` UA bypass when UA omitted; DTO/ERD enum drift; `GlobalExceptionFilter` lacks `headersSent` check; insufficient Pino PII redaction. |
| **`apps/core-social`** | 10 | 13 | 5 | 2 | Guaranteed SQL crash in `SoundsService.listSounds`; `POST /2fa/setup` disables active 2FA; WebAuthn & Google OAuth bypasses; phone PII leaked publicly; `GET /videos/:id` & DM `acceptRequest` auth bugs; zero Drizzle migrations; zero Redis Pub/Sub or FCM/APNs push. |
| **`apps/gateway`** | 5 | 9 | 8 | 2 | Unauthenticated access & public caching of private videos/DM images; RBAC bypass on `/admin/content/*` & `/admin/whatsapp/*`; CORS wildcard+credentials; `req.on('close')` Node 16+ stream abort bug; hardcoded JWT secret; `dm:typing` spoofing; Redis fail-open. |
| **`apps/media-worker`** | 2 | 6 | 7 | 2 | Real FFmpeg CMAF/HLS pipeline exists, **but** broken retry logic dead-letters attempt 1 leaving videos stuck in `PROCESSING` forever; `videoId` path traversal + `fs.rm` & concurrent scratch collision; FFmpeg SSRF risk; full-file RAM buffering on upload. |
| **`apps/whatsapp-service`** | 2 | 4 | 4 | 2 | Completely unauthenticated on `0.0.0.0:3003`; volatile in-memory session map with zero auto-reconnect on restart; live socket leaks on repeated connect/QR refresh; infinite 5s reconnect loop & zero anti-ban rate limiting/queueing. |
| **`apps/admin-rbac`** | 5 | 5 | 5 | 2 | `AdminRedisService` RBAC cache 100% broken (`lazyConnect` + `enableOfflineQueue: false` without `connect()`); privilege escalation (`rbac:role:write` -> `isSuperAdmin`); frontline `moderator` can ban users/remove videos; hardcoded JWT/seed secrets; non-revocable 12h JWTs; duplicate report resolution. |
| **`apps/admin-web`** | 4 | 6 | 9 | 3 | Form actions (`/login`, all mutations) break behind Nginx `:8080` (`ORIGIN` / `$host` mismatch); `ADMIN_DEV_PREVIEW=true` unguarded in prod; plaintext credentials shown on `/login`; moderation `<video>` fails on `.m3u8` in Chrome/Firefox/Edge; incomplete CRUD/pagination; fake no-op test script. |
| **`apps/mobile` (Flutter)** | 13 | 11 | 3 | 1 | Auth/Onboarding/2FA/Passkey/Contacts wired (with bugs), **but** Home FYP never fetches real API on boot; recycled `media_kit` slots stay permanently invisible; Like/Bookmark/Share/Telemetry/Studio/Upload/Remix/Sounds/Search/Places/Inbox/Chat/Profile are mostly stubs or unwired; `DmSocketService.connect()` never called; Android release APK lacks `INTERNET` permission. |
| **`infra/`, Docker, Nginx, Monitoring, CI** | 4 | 6 | 6 | 2 | Nginx lacks `/health/live` proxy (breaks mobile splash!); RabbitMQ `definitions.json` hardcodes admin password; all NestJS services ignore `.env` in Mode A dev; all 6 Dockerfiles run as root with `--no-frozen-lockfile` and no DB migrations; PowerShell backup scripts corrupt binary dumps; 2 of 4 k6 load tests hit 404 endpoints. |
| **TOTAL** | **46** | **61** | **50** | **17** | **174 Tracked Audit Items** |

### Top 12 Immediate Launch Blockers ("Fix First")

1. **Nginx Missing `/health/live` Route (`INF-01` / `MOB-01`):** Mobile splash probes `GET :8080/health/live`, which falls through to SvelteKit (`404`), permanently reporting *"Unable to reach Neira Gateway"*.
2. **Guaranteed SQL Crash in `SoundsService.listSounds` (`CS-06`):** References `sounds.id` inside `.from(savedSounds)` -> PostgreSQL HTTP 500 on every authenticated `/sounds` or `/search` request.
3. **Broken Transcode Retry Deadlocks Videos in `PROCESSING` (`MW-01` / `CS-11`):** `media-worker` dead-letters attempt 1 with `isFatal: false` (no retry), and `core-social` ignores `!isFatal` -> videos stay stuck in `PROCESSING` forever.
4. **Admin-RBAC Redis Cache 100% Broken (`AR-01`):** `AdminRedisService` sets `lazyConnect: true, enableOfflineQueue: false` and never calls `connect()` -> every cache read/write/invalidation throws and silently fails.
5. **SvelteKit Admin Form Actions Break Behind Nginx `:8080` (`AW-04`):** Missing `ORIGIN`/`HOST_HEADER` + Nginx `$host` strips `:8080` -> `403 Cross-site POST form submissions are forbidden` on `/login` and all admin actions.
6. **Zero Backend Auth/RBAC & Audit Logs on `/admin/content/*` & `/admin/whatsapp/*` (`GW-02` / `WA-01` / `AW-01`):** `core-social` (`:3001`) and `whatsapp-service` (`:3003`) have zero auth guards and are published to `0.0.0.0` in Compose.
7. **Unauthenticated Access & Public Caching of Private Videos & DM Images (`GW-01` / `CS-07`):** `GET /videos/:id` and `/media/*` + `/assets/dm/*` leak `PRIVATE`, `FOLLOWERS`, `REMOVED`, and private DM attachments to unauthenticated users.
8. **Severe Auth/2FA/Passkey/OAuth Vulnerabilities (`CS-01`..`CS-05`):** Hardcoded secrets across 6+ modules without production fail-fast; `POST /2fa/setup` disables active 2FA without verification; WebAuthn ignores `rpIdHash`/`origin`/`UV` and permits `signCount=0` replay; Google OAuth accepts any `aud`, bypasses 2FA, and auto-links unverified emails; full phone numbers leaked on public profiles and `/forgot-password/request`.
9. **Missing Database Migrations (`CS-10` / `INF-03`):** `drizzle/` SQL migration folders do not exist in `core-social` or `admin-rbac`, and Dockerfiles do not include schema/seed tooling.
10. **Mobile Core Surfaces Stubbed / Unwired (`MOB-04`..`MOB-12`):** Home FYP starts with 2 mock cards and never fetches `/feed/fyp`; recycled `media_kit` slots stay permanently invisible (`opacity: 0.0`); `DmSocketService.connect()` is never called; Like/Bookmark/Share/Studio/Upload/Duet/Stitch/Sounds/Search/Place Detail/Inbox/Chat/Profile are stubbed or disconnected from backend APIs.
11. **Android Release APK Missing `INTERNET` Permission & iOS Missing Privacy Plists (`MOB-13` / `MOB-14`):** Release Android builds cannot make any network request; iOS will crash on Camera/Mic/Location/Photos access.
12. **Mode A Local Dev `.env` Ignored by All 5 NestJS Services (`INF-04`):** None of the 5 NestJS apps load `.env`, causing ephemeral `ADMIN_INTERNAL_API_KEY` mismatch (`401`) with `admin-web` and broken `localhost:8080` URLs on Android emulators.

---

## Section 1: Shared Packages (`packages/contracts` & `packages/common`)

### P0 — Critical

- [x] **PKG-01 `[SECURITY]` Hardcoded Media Upload Ticket Secret Without Production Fail-Fast**
  - **Location:** `packages/common/src/media/media-ticket.util.ts:12-18`
  - **Evidence:** `resolveSecret()` falls back to `'dev_neira_media_proxy_secret_replace_in_production_32chars'` (and cross-falls back to `JWT_ACCESS_SECRET`) with no `NODE_ENV === 'production'` check. Missing env var in production allows anyone to forge 300MB raw upload tickets.
  - **Fix:** Fail fast in production if `MEDIA_PROXY_SIGNING_SECRET` is missing or `< 32` chars; remove fallback to `JWT_ACCESS_SECRET`.

### P1 — High

- [x] **PKG-02 `[SECURITY]` Client Boot Token User-Agent Check Bypassed When `User-Agent` Header Is Omitted + Unsalted Contact Phone Hashes** *(UA/`exp` checks fixed in Sprint 1; server-side HMAC `CONTACT_HASH_PEPPER` added in Sprint 2)*
  - **Locations:** `packages/common/src/security/client-boot-token.util.ts:248, 261-266`, `packages/common/src/phone/phone.util.ts:47-50`
  - **Evidence:**
    1. `verifyClientBootToken` checks `if (parsed.uaHash && options?.expectedUserAgent)`. If a token was minted with a `uaHash`, omitting the `User-Agent` header skips verification completely. Also `parsed.exp` is not validated as `typeof parsed.exp === 'number'`.
    2. `hashPhoneForContactMatch` uses an unsalted public prefix `SHA-256('neira:phone:' + e164)`, making leaked hashes trivially reversible via rainbow tables across national phone ranges.
  - **Fix:** When `parsed.uaHash` is non-null, require `options?.expectedUserAgent` to be present and match using `timingSafeEqual`; validate `typeof parsed.exp === 'number'`. Pepper server-side phone hashes (or strictly rate-limit and protect contact matching).

### P2 — Medium

- [x] **PKG-03 `[BUG]` `GlobalExceptionFilter` Crashes Streaming Responses (`ERR_HTTP_HEADERS_SENT`) & Drops Error `details`** *(headersSent guard fixed in Sprint 1)*
  - **Location:** `packages/common/src/http/global-exception.filter.ts:17-62`
  - **Evidence:** Line `61` calls `res.status(status).json(body)` without checking `if (res.headersSent)`. Any exception thrown mid-stream (e.g., Media Proxy S3 stream error) causes an unhandled Express crash. Also `body.error` omits structured `details` even though `ApiErrorResponse` supports it.
  - **Fix:** Guard with `if (res.headersSent) { res.end(); return; }` and forward sanitized `record.details` when present.

- [x] **PKG-04 `[SECURITY]` Insufficient Pino Log Redaction & Unsanitized `x-request-id` Reflection**
  - **Locations:** `packages/common/src/logger/pino.ts:10-13`, `packages/common/src/http/correlation.middleware.ts:15-18`
  - **Evidence:** Pino redaction only masks top-level `password`, `refreshToken`, `req.headers.authorization`, `req.headers.cookie`, leaving nested fields (`*.password`, `*.accessToken`, `*.otp`, `*.totpSecret`, `*.backupCodes`, `*.phone`, `*.idToken`, `req.headers['x-neira-client-token']`, `req.headers['x-admin-token']`) exposed. `correlationIdMiddleware` accepts arbitrary unbounded/unsanitized `x-request-id` values and reflects them into headers and logs.
  - **Fix:** Add wildcard nested redaction paths in Pino; validate incoming `x-request-id` against `/^[A-Za-z0-9._:-]{1,64}$/` (falling back to `req_${randomUUID()}`).

- [ ] **PKG-05 `[GAP]` DTO & Enum Drift Between `packages/contracts`, Services, and `docs/ERD.md`**
  - **Locations:** `packages/contracts/src/dto/admin.ts:96-106, 259-271`, `packages/contracts/src/dto/places.ts:3`, `packages/contracts/src/dto/discovery.ts:30-38`, `packages/contracts/src/dto/video.ts:54-102`, `packages/contracts/src/events/rabbitmq.ts:14-116`
  - **Evidence:**
    1. `AdminCollectionRowDto` uses `description`/`isFeatured`/`itemsCount` while `curated_collections` & `CuratedCollectionDto` use `regionTag`/`isPublished`/`videosCount`.
    2. `ModerationTargetType` (`'DM_MESSAGE'` vs ERD `'MESSAGE'`), `ModerationPriority` (`'URGENT'` vs ERD `'CRITICAL'`), and `ModerationActionType` (missing `'RESTORE'`) disagree across contracts/ERD/services.
    3. `packages/contracts/src/events/rabbitmq.ts` lacks typed payload interfaces for `ENGAGEMENT_VIDEO_LIKED`, `REMIX_CREATED`, `ANALYTICS_WATCH_RECORDED`, `REPORT_CREATED`, and `DM_MESSAGE_OFFLINE`.
    4. `VideoFeedItemDto` omits `remixMetadata`, `replyCommentId`, and parent creator attribution summary (`PRD FR-REMIX-04`); `FeedSoundSummaryDto` omits `status`; `SearchTabType` / `UnifiedSearchResultDto` omit `places`.
  - **Fix:** Align all DTOs, enums, and RabbitMQ event payloads into one canonical source of truth in `@neira/contracts`.

### P3 — Low

- [x] **PKG-06 `[GAP]` `MediaUploadTicketPayload` Lacks Single-Use `jti` Claim**
  - **Location:** `packages/common/src/media/media-ticket.util.ts:3-10, 34-65`
  - **Evidence:** Upload tickets remain replayable for their entire 10-minute lifetime even after `upload-complete` has triggered transcoding.
  - **Fix:** Embed a unique `jti` in `MediaUploadTicketPayload` and mark it consumed in Redis upon upload completion.

---

## Section 2: `apps/core-social` (Auth, Security, DB, Social, Feed, DM, Places, Sounds)

### P0 — Critical

- [x] **CS-01 `[SECURITY]` Hardcoded Production Secrets & Cross-Domain `JWT_ACCESS_SECRET` Reuse Across 5 Auth Modules**
  - **Locations:**
    - `apps/core-social/src/auth/token.util.ts:21-26` (`JWT_ACCESS_SECRET`)
    - `apps/core-social/src/auth/google-auth.util.ts:14-19`
    - `apps/core-social/src/auth/otp.service.ts:36-42` (`OTP_SIGNING_SECRET`)
    - `apps/core-social/src/auth/captcha.service.ts:201-207` (`CAPTCHA_SIGNING_SECRET`)
    - `apps/core-social/src/auth/totp.util.ts:119-126` (`TOTP_ENCRYPTION_KEY`)
    - Also DB/RMQ/MinIO dev credentials without prod fail-fast: `src/db/client.ts:7-8`, `drizzle.config.ts:10-11`, `src/common/rabbitmq.service.ts:30`, `src/common/storage.service.ts:20-21`, `src/health/health.controller.ts:17-18`.
  - **Evidence:** Zero `NODE_ENV === 'production'` fail-fast guards. Worse, `totp.util.ts` falls back to `JWT_ACCESS_SECRET` for AES-256-GCM encryption of stored TOTP secrets — rotating `JWT_ACCESS_SECRET` permanently breaks decryption of all existing users' 2FA secrets. Access JWTs also use HS256 instead of RS256/EdDSA specified in `docs/ARCHITECTURE.md:240`.
  - **Fix:** Add eager startup secret validation failing fast in production if any secret is missing/`< 32` chars; remove all cross-domain fallbacks to `JWT_ACCESS_SECRET`; migrate access JWTs to asymmetric EdDSA/RS256 (or update architecture spec).

- [x] **CS-02 `[SECURITY]` Full Unmasked Phone Numbers Leaked on Public Profiles, User Search, and Unauthenticated Forgot-Password**
  - **Locations:** `apps/core-social/src/auth/auth.service.ts:51-72, 319-326`, `apps/core-social/src/users/users.service.ts:23-45`, `apps/core-social/src/search/search.service.ts:67-80`
  - **Evidence:**
    1. `toUserProfileDto` unconditionally emits `phone: row.phone`, exposing every user's raw E.164 phone number on `GET /users/:username` and `GET /search?type=users` to unauthenticated callers.
    2. `POST /auth/forgot-password/request` returns both `phoneMasked` AND full unmasked `phone: otpRes.phone`, enabling trivial username/email-to-phone harvesting.
  - **Fix:** Omit `phone` from public `UserProfileDto` (expose only for `/users/me` and authenticated self responses). Remove unmasked `phone` from `ForgotPasswordRequestResponseDto` (issue an opaque `resetSessionToken` + `phoneMasked` only).

- [x] **CS-03 `[SECURITY]` `POST /2fa/setup` Silently Disables Active 2FA Without Password or TOTP Check**
  - **Location:** `apps/core-social/src/auth/security.service.ts:98-136`
  - **Evidence:** `setupTotp(userId)` runs `ON CONFLICT (user_id) DO UPDATE SET totp_secret_encrypted = ..., is_enabled = false, backup_codes_hashes = []`, immediately turning off active 2FA and wiping backup codes while bypassing `disableTotp`'s password + code requirement.
  - **Fix:** Reject `setupTotp` with `409 Conflict` when `isEnabled === true`, or stage pending setup secrets in Redis (`2fa:setup:{userId}`) and only mutate `user_two_factor` inside `enableTotp`.

- [x] **CS-04 `[SECURITY]` Critical WebAuthn / Passkey Verification Bypasses (`rpIdHash`, `origin`, `UV`, Attestation, `signCount=0`, Curve)**
  - **Locations:** `apps/core-social/src/auth/passkey.util.ts:24-74`, `apps/core-social/src/auth/security.service.ts:336-387, 435-522`
  - **Evidence:**
    1. `verifyPasskeyLogin` never verifies `authData.rpIdHash === SHA-256(rpId)` (accepts assertions from unrelated sites).
    2. `parseAndVerifyClientData` ignores `origin` and `crossOrigin` (vulnerable to phishing).
    3. Ignores `authData.userVerified` (`UV`), accepting non-biometric/non-PIN assertions.
    4. Line `479` checks `passkey.counter > 0 && authData.signCount > 0 && authData.signCount <= passkey.counter` — sending `signCount = 0` skips anti-cloning replay protection!
    5. `verifyPasskeyRegister` never receives or validates `attestationObject`/`authenticatorData` tying `clientDataJSON` to `credentialId`/`publicKey`.
    6. `assertValidEcPublicKeySpki` accepts any EC curve (doesn't check `prime256v1`/P-256) and doesn't bind stored `passkey.algorithm`.
    7. Challenge consumption uses non-atomic `redis.get` + `redis.del` instead of `GETDEL`.
  - **Fix:** Adopt `@simplewebauthn/server` or enforce full WebAuthn Level 2 validation (`rpIdHash`, `origin` allowlist, `UV`, `signCount > stored` whenever either `> 0`, P-256 curve check, attestation binding, and atomic `GETDEL`).

- [x] **CS-05 `[SECURITY]` Google OAuth Audience Bypass, 2FA Bypass, and Pre-Registration Account Takeover**
  - **Locations:** `apps/core-social/src/auth/google-auth.util.ts:21-78` (line `64`), `apps/core-social/src/auth/auth.service.ts:115-131, 363-417`
  - **Evidence:**
    1. When `GOOGLE_CLIENT_IDS` is empty (default), `aud` verification is skipped entirely — ID tokens from any third-party app are accepted; `iss` is never verified; uses `tokeninfo` HTTP call instead of local JWKS verification.
    2. `loginWithGoogle` never checks `securityService.isTwoFactorEnabled(existing.id)`, bypassing 2FA completely.
    3. `register()` saves unverified `email`, and `loginWithGoogle()` auto-links `googleId` by matching `users.email`. An attacker can pre-register with a victim's Gmail + attacker password, hijacking the account when the victim later signs in with Google.
  - **Fix:** Fail closed when `GOOGLE_CLIENT_IDS` is unset; verify `iss` & signature via Google JWKS; enforce 2FA challenge in `loginWithGoogle`; never auto-link `googleId` against unverified emails.

- [x] **CS-06 `[BUG]` Guaranteed Runtime SQL Crash in `SoundsService.listSounds` (Breaks Sounds & Unified Search)**
  - **Location:** `apps/core-social/src/sounds/sounds.service.ts:49-57` (line `55`)
  - **Evidence:** Inside `.from(savedSounds)` (no join on `sounds`), line `55` writes `inArray(sounds.id, rows.map((r) => r.sound.id))` -> PostgreSQL throws `ERROR: missing FROM-clause entry for table "sounds"` (HTTP 500) on every authenticated `/sounds` or `/search?type=top|sounds` call when any sound matches.
  - **Fix:** Replace `inArray(sounds.id, ...)` with `inArray(savedSounds.soundId, ...)`.

- [x] **CS-07 `[SECURITY]` `GET /internal/videos/:id` (and `hydrateVideos`) Leaks `PRIVATE`, `FOLLOWERS`, `REMOVED`, and Soft-Deleted Videos**
  - **Locations:** `apps/core-social/src/videos/videos.controller.ts:58-69`, `apps/core-social/src/videos/videos.service.ts:366-382, 518-608`, `apps/core-social/src/engagement/engagement.service.ts:643`, `apps/core-social/src/places/places.service.ts:226`
  - **Evidence:** `VideosController.getVideo` doesn't accept `x-user-id`. `getVideoById` returns globally cached `video:meta:{id}` or calls `hydrateVideos([videoId])` with **zero checks** on `deletedAt`, `status`, `visibility`, or `userBlocks`. Any unauthenticated caller knowing a UUID can retrieve `PRIVATE`/`REMOVED`/`UPLOADING` videos and playback URLs; `listBookmarkedVideos` and `getCollectionBySlug` similarly leak later-privated/removed videos.
  - **Fix:** Pass `viewerId` to `getVideoById`; enforce `deletedAt IS NULL`, `status === 'PUBLISHED'` (unless author), `visibility` (`PUBLIC` / `FOLLOWERS` + active follow / `PRIVATE` author-only), and bidirectional `userBlocks`; never cache non-public videos in shared `video:meta:{id}`.

- [x] **CS-08 `[SECURITY]` `DmService.acceptRequest` Has Zero Authorization Check & Lets Anyone Mutate Any Conversation**
  - **Location:** `apps/core-social/src/dm/dm.service.ts:152-174`
  - **Evidence:** Never calls `assertParticipant` or verifies `isAccepted === false`. Even if the participant update matches 0 rows, lines `167-170` unconditionally execute `UPDATE conversations SET is_request = false WHERE id = conversationId`. Any user (or the sender!) can force-accept any conversation UUID.
  - **Fix:** Execute `UPDATE conversation_participants SET is_accepted = true WHERE conversation_id = $1 AND user_id = $2 AND is_accepted = false RETURNING user_id`; throw `403/404` if 0 rows match before updating `conversations`.

- [x] **CS-09 `[SECURITY]` Zero Internal Service Authentication Across All `core-social` Controllers (Including `/internal/admin/*`)**
  - **Locations:** `apps/core-social/src/admin/admin-content.controller.ts:25-164`, `apps/core-social/src/{auth,users,videos,engagement,dm,notifications,places,sounds,search}/*.controller.ts`
  - **Evidence:** Every controller trusts raw `x-user-id` headers, and `AdminContentController` performs zero authentication/header checks at all (ignoring `x-admin-token`). Combined with port `3001` exposed on `0.0.0.0`, any direct request grants unrestricted user impersonation and unauthenticated admin ban/takedown powers.
  - **Fix:** Register a global NestJS Guard requiring a timing-safe internal service secret (or mTLS) across `/internal/*` and validate `x-admin-token` + RBAC permissions on `/internal/admin/*`.

- [x] **CS-10 `[NOT IMPLEMENTED]` Missing Drizzle SQL Migrations (`drizzle/` Absent) & No Seed Script**
  - **Locations:** `apps/core-social/drizzle.config.ts:5`, `apps/core-social/package.json:12-13`
  - **Evidence:** `apps/core-social/drizzle/` does not exist (zero versioned SQL migrations, no `db:migrate` script, no seed script for Banda Neira verified places/collections).
  - **Fix:** Generate and commit Drizzle SQL migrations, add a `db:migrate` runner, and add an idempotent Banda Neira places/collections seed script.

### P1 — High

- [x] **CS-11 `[BUG]` Non-Fatal Transcode Failure Events Ignored, Leaving Videos Permanently Stuck in `PROCESSING`** *(resolved via real delayed retries in `MW-01`)*
  - **Location:** `apps/core-social/src/videos/videos.service.ts:357-364` (coupled with `apps/media-worker/src/transcoder/transcode.consumer.ts:96, 114`)
  - **Evidence:** `handleTranscodeFailed` returns immediately when `!payload.isFatal`, while `media-worker` dead-letters attempt 1 without retrying. Videos never recover from `PROCESSING`.
  - **Fix:** Coordinate with real exponential retry in `media-worker` (`MW-01`) and add a stuck-processing recovery sweep/timeout.

- [x] **CS-12 `[NOT IMPLEMENTED]` Zero Redis Pub/Sub Publishing & Zero Push Notification (FCM/APNs) Dispatch from `core-social`**
  - **Locations:** `apps/core-social/src/common/redis.service.ts:1-88`, `src/videos/videos.service.ts:298-364`, `src/notifications/notifications.service.ts:19-42`, `src/dm/dm.service.ts:194-350`
  - **Evidence:** `core-social`'s `RedisService` has no `publish()` method. Consequently: (1) `video.ready` Socket.IO event (`docs/FLOW.md:89`) is never emitted; (2) live notification pushes and FCM/APNs dispatch (`PRD FR-NOTIF-01`) do not exist; (3) REST DM messages, read receipts, and reactions never reach online Socket.IO peers; (4) `ROUTING_KEYS.DM_MESSAGE_OFFLINE` (`docs/FLOW.md:251`) is never published or consumed.
  - **Fix:** Add `publishWsFanout()` to `core-social` `RedisService` using shared `WS_FANOUT_CHANNEL`, emit `video.ready`/`notification:new`/`dm:*` events, and implement FCM/APNs push dispatch worker.

- [x] **CS-13 `[BUG]` RabbitMQ Consumers Permanently Dead on Boot Blip, No Reconnect, No Retries, & Unasserted `social.dlq`**
  - **Locations:** `apps/core-social/src/app.module.ts:78-112`, `apps/core-social/src/common/rabbitmq.service.ts:28-215`, `packages/common/src/rabbitmq/rabbitmq.util.ts:16-65`
  - **Evidence:** `onModuleInit` swallows RabbitMQ startup errors without retrying; no `connection`/`channel` `error`/`close` handlers exist (risking unhandled error crash or dead handle); all consumers immediately `nack(msg, false, false)` on error 1 (0 retries vs 3–5 per `ARCHITECTURE.md`); `social.dlq` is never asserted/bound in code; `social.telemetry.events` (`analytics.watch.recorded`) and `dm.message.offline` are never subscribed.
  - **Fix:** Add backoff reconnect + re-subscribe loop, register `error`/`close` listeners, assert/bind `social.dlq`, and implement bounded retry headers.

- [x] **CS-14 `[SECURITY]` Unlimited 2FA Login Brute-Force, TOTP Replay Window, Non-Atomic Backup Codes, & Unimplemented `PASSKEY` 2FA Method**
  - **Locations:** `apps/core-social/src/auth/security.service.ts:223-294`, `apps/core-social/src/auth/totp.util.ts:83-106`, `apps/core-social/src/auth/auth.service.ts:251-272`
  - **Evidence:** No max-attempts counter on `2fa:login:{token}` (unlimited 6-digit guesses for 300s); same TOTP code can be replayed across its 90s (`±1` step) window; backup code removal does unlocked JSONB read-modify-write + non-constant-time `indexOf`; `createTwoFactorChallenge` advertises `'PASSKEY'` in `availableMethods`, yet `verifyTwoFactorLogin` only accepts TOTP/backup codes.
  - **Fix:** Enforce max 5 attempts on `2fa:login:{token}`; store used TOTP steps in Redis (`90s` TTL); lock row `FOR UPDATE` on backup code consumption; either implement Passkey 2FA verification or remove `'PASSKEY'` from `availableMethods`.

- [x] **CS-15 `[SECURITY]` OTP & CAPTCHA Flaws (Unprotected Purposes, Unguarded Test Flag, Replayable OTP Token, Delivery-Failure Lockout)**
  - **Locations:** `apps/core-social/src/auth/auth.controller.ts:82-84`, `src/auth/auth.service.ts:106-113, 329-361`, `src/auth/otp.service.ts:65-96, 159-171, 217-235`, `src/auth/captcha.service.ts:321-339, 365, 381-391`
  - **Evidence:**
    1. CAPTCHA on `/otp/request` only checked when `purpose === 'REGISTER'`, leaving `PHONE_VERIFY` and `PASSWORD_RESET` open to WhatsApp OTP bombing.
    2. `DISABLE_CAPTCHA_FOR_TESTS === 'true'` (`captcha.service.ts:365`) has no `NODE_ENV !== 'production'` guard.
    3. `verifyOtpVerificationToken` never checks `parsed.purpose` and has no single-use `jti` (replayable for 15m).
    4. `otp.service.ts:159-171` writes `otpKey` + 60s `cooldownKey` BEFORE calling WhatsApp — failed delivery locks the user out for 60s and leaves an undelivered OTP valid in Redis.
    5. Failed OTP/CAPTCHA attempts reset TTL back to full expiry and use non-atomic `get`+`set`; `captcha:used:{jti}` uses non-atomic `get`+`set` instead of `SET NX EX`.
    6. `resetPassword` ignores CAPTCHA fields, ignores `user.status`, and does not revoke live access JWTs.
  - **Fix:** Enforce CAPTCHA on all OTP request purposes; gate test bypass with `NODE_ENV !== 'production'`; check purpose + single-use `jti` (`SET NX`); roll back Redis OTP/cooldown keys on WhatsApp dispatch error; use atomic Redis ops preserving TTL; enforce CAPTCHA & active user check on `resetPassword`.

- [x] **CS-16 `[SECURITY]` Refresh Token Rotation Race Condition, Over-Aggressive Reuse Wipe on Logout, & Unrevoked Access JWTs**
  - **Location:** `apps/core-social/src/auth/auth.service.ts:419-526`
  - **Evidence:** `refresh()` reads `authSessions` outside the transaction and updates without `FOR UPDATE` or `WHERE revoked_at IS NULL` (concurrent requests fork 2 sessions). `logout()` sets `revokedAt` identically to rotation, so a retried logged-out refresh token triggers `REFRESH_TOKEN_REUSED` and logs out all of the user's other devices. Neither reuse detection nor account ban revokes currently live 15m access JWTs.
  - **Fix:** Lock session row `FOR UPDATE` inside transaction; track `token_family_id` + `revoked_reason`; maintain `auth:user-revoked-before:{userId}` in Redis checked by Gateway.

- [x] **CS-17 `[BUG]` Counter Write-Behind Permanently Loses Deltas on DB Failure & Skips Shutdown Flush**
  - **Location:** `apps/core-social/src/engagement/counter-sync.service.ts:60-65, 91-120`
  - **Evidence:** `flushDirtyCounters` subtracts pending deltas from Redis BEFORE writing to Postgres — any Postgres failure permanently drops those views/likes/comments/bookmarks/shares. `onModuleDestroy` clears the interval without flushing remaining dirty keys. `videos.service.ts:592-596` never merges unflushed Redis deltas into read responses.
  - **Fix:** Re-increment Redis counters and re-add to dirty set on Postgres failure (or persist before decrementing); flush on `onModuleDestroy`.

- [x] **CS-18 `[BUG]` PostGIS `places.location` Schema Mismatch Bypasses GIST Spatial Index + `NaN` SQL Crash on `nearby`**
  - **Locations:** `apps/core-social/src/db/schema.ts:147, 153`, `apps/core-social/src/places/places.service.ts:34-71`, `apps/core-social/src/places/places.controller.ts:28-43`
  - **Evidence:** `places.location` is `geometry` instead of `geography` (`docs/ERD.md:192`), and `places.service.ts:54-64` wraps it in `COALESCE(location::geography, ...)`, defeating `idx_places_location_gist` (full sequential scan). Passing `?radiusKm=abc` or `?limit=abc` yields `NaN` -> SQL HTTP 500.
  - **Fix:** Store non-null PostGIS `geography(Point, 4326)` with GIST index, query `ST_DWithin(places.location, ...)` directly, and guard numeric query params with `Number.isFinite`.

- [x] **CS-19 `[SECURITY]` Systematic Missing Block (`userBlocks`), Privacy, and Follow-Request Enforcement**
  - **Locations:** `apps/core-social/src/users/users.service.ts:23-112`, `src/engagement/engagement.service.ts`, `src/videos/videos.service.ts`, `src/sounds/sounds.service.ts`, `src/search/search.service.ts`, `src/places/places.service.ts`
  - **Evidence:**
    1. `user_blocks` table exists (`schema.ts:119`), yet **zero endpoints** exist to block, unblock, or list blocked users; `user_mutes` (`PRD FR-PROF-02`) doesn't exist.
    2. Engagement endpoints (`likeVideo`, `bookmarkVideo`, `createComment`, `listTopComments`, `toggleCommentLike`, `trackShare`, `ingestWatchBatch`) never check `video.status === 'PUBLISHED'`, `visibility`, or `userBlocks`.
    3. Feeds/search/places/sounds/profiles never exclude blocked users.
    4. Private-account `PENDING` follow requests have zero endpoints to list/approve/reject, and `getByUsername`/`matchContacts` omit `status = 'ACTIVE'`, falsely reporting pending requests as `isFollowing: true`.
    5. `initUpload` (`videos.service.ts:156-161`) overwrites `comments.videoReplyId` for any arbitrary comment UUID before upload even completes.
  - **Fix:** Implement Block/Unblock/Mute and Follow-Request APIs; build a centralized `AccessControlHelper` applied to all social/video/engagement queries; attach `videoReplyId` only on validated published video completion.

- [x] **CS-20 `[SECURITY]` DM Integrity & Privacy Flaws (`SYSTEM` Spoofing, Private Video Leak via `VIDEO_SHARE`, `dmPrivacy: NONE` Bypass, Arbitrary External `mediaUrl`)**
  - **Location:** `apps/core-social/src/dm/dm.service.ts:34-46, 194-282, 407-435, 496-534`
  - **Evidence:** Clients can send `msgType: 'SYSTEM'`; `VIDEO_SHARE` doesn't validate `sharedVideoId` exists or is public (leaks `PRIVATE`/`REMOVED` video metadata or throws FK 500); `IMAGE` doesn't require `mediaUrl` and accepts arbitrary external URLs; sending to an existing conversation skips re-checking `recipient.status === 'ACTIVE'` and `dmPrivacy === 'NONE'`; `getOrCreateConversation` has a `pairKey` race (`500`).
  - **Fix:** Restrict client `msgType` to `TEXT | VIDEO_SHARE | IMAGE`; validate `sharedVideoId` visibility and trusted `/assets/dm/` image URLs; re-check recipient status/`dmPrivacy`; handle `pairKey` conflict cleanly.

- [x] **CS-21 `[SECURITY]` Moderation Enforcement Fails to Purge Redis Cache, Fails to Mute Audio Playback, & `RESTORE` Exposes Private Videos** *(fully resolved across Sprints 1 & 2)*
  - **Locations:** `apps/core-social/src/admin/admin-content.service.ts:85-120, 158-177, 214-233, 258-270`, `src/videos/videos.service.ts:533-540, 600`, `src/sounds/sounds.service.ts:80-119`
  - **Evidence:** `applyVideoRemoved`/`applyVideoShadowRestricted`/`moderateVideo` never delete `video:meta:{id}` from Redis (`docs/FLOW.md:290`) and never send a `SYSTEM` notification to the author. `applyVideoShadowRestricted` mutates `visibility = 'PRIVATE'` and `RESTORE` forces `visibility = 'PUBLIC'` (exposing previously private/followers videos!). Muted sounds still return playable `audioUrl` in `hydrateVideos` and `SoundsService.getById`.
  - **Fix:** Purge `video:meta:{id}` & notify author on moderation events; never overwrite user `visibility` during shadow-restrict/restore; null out `audioUrl` when `sound.status !== 'ACTIVE'`.

- [ ] **CS-22 `[GAP]` For-You Feed Ignores `feed:seen`, `user_interests`, `watch_events`, Redis Cache, & Breaks Cursor Pagination**
  - **Locations:** `apps/core-social/src/videos/videos.service.ts:410-464`, `apps/core-social/src/videos/feed-ranker.ts:1-80`
  - **Evidence:** `getForYouFeed` never reads `feed:seen:{userId}` or `user_interests` weights, hard-caps at the 120 most recent videos, never uses `feed:fyp:{userId}` Redis cache (`docs/ERD.md:520`), uses unstable `offset` over live re-scored results (ignoring `seedTimestamp`), and `applyAuthorDiversityGuard` ignores `soundId` (`docs/FLOW.md:201`).
  - **Fix:** Snapshot ranked candidates into `feed:fyp:{userId}` excluding `feed:seen` and blocked users; wire `user_interests` + `watch_events` into `scoreFeedCandidate`; diversify consecutive authors AND sounds.

- [ ] **CS-23 `[NOT IMPLEMENTED]` Missing Core v1 Backend Endpoints Required by `docs/PRD.md`** *(partially resolved in Sprint 3: added `/users/:username/{videos,likes}`, `/users/me/sessions` GET/DELETE, `PATCH/DELETE /videos/:id`, `POST /reports`, and `places` tab in Unified Search; remaining endpoints e.g. `/auth/apple`, followers/following lists, asset upload tickets, reposts deferred to Sprint 4)*
  - **Locations:** `apps/core-social/src/{users,videos,engagement,dm,admin,auth,search}/`
  - **Evidence:** Missing endpoints across domains:
    - **Users/Profile:** `GET /users/:username/videos`, `GET /users/:username/likes`, `GET /users/:username/followers`, `GET /users/:username/following`, `POST/DELETE /users/:id/block`, Mute user, Reposts, Follow Request list/approve/reject, `GET/DELETE /users/me/sessions` (remote logout + FCM token), Onboarding DOB & Interests (`FR-AUTH-02/03`, `FR-PROF-01/02`).
    - **Videos & Assets:** `PATCH/DELETE /videos/:id`, `GET /videos/me/uploads`, upload ticket flow for `neira-assets` (avatars, place/collection covers, DM images).
    - **Auth:** Apple Sign-In (`FR-AUTH-01`).
    - **Engagement & Discovery:** Public `POST /reports` endpoint, unpin comment, rename/delete bookmark folder, `@mention` parsing & `FOLLOW` notification creation, cursor pagination on comments/replies/bookmarks/notifications/DM messages/search/hashtags, `places` tab in Unified Search (`FR-SEARCH-01`).
    - **DM & Admin:** DM `unreadCount`, mute conversation, delete message, decline request, `DELETE /admin/content/collections/:id/videos/:videoId`, featured hashtags toggle (`HASHTAGS_TAG_FEATURE`).
  - **Fix:** Implement missing MVP endpoints prioritized by mobile & admin dependencies.

### P2 — Medium

- [ ] **CS-24 `[GAP]` Database Schema Missing Indexes, Foreign Keys, `onDelete` Rules, & `watch_events` Partitioning**
  - **Location:** `apps/core-social/src/db/schema.ts:45-447`
  - **Evidence:** Missing `idx_videos_caption_trgm` GIN trigram index; missing partial `WHERE` & `DESC` modifiers on `videos`/`comments`/`messages`/`notifications` indexes (`docs/ERD.md:496-510`); missing FK indexes on `auth_sessions(user_id)`, `follows(following_id)`, `user_blocks(blocked_id)`, `conversation_participants(user_id)`, `watch_events(video_id, created_at)`, `bookmark_folders(user_id)`; missing FKs on `sounds.sourceVideoId`, `videos.replyCommentId`, `conversations.lastMessageId`; missing `onDelete` actions (so `deletePlace` crashes with FK `23503` if referenced); no monthly `RANGE` partitioning on `watch_events`.
  - **Fix:** Add missing indexes, FK constraints, explicit `onDelete` policies, and `watch_events` partitioning in Drizzle migrations.

- [ ] **CS-25 `[BUG]` Counter Drift, Race Conditions & Missing Transactions Across Videos, Engagement, & DM**
  - **Locations:** `apps/core-social/src/videos/videos.service.ts:107-161, 199-253, 298-355`, `src/engagement/engagement.service.ts:108-111, 390-423, 495-507, 572-593, 679-736`, `src/dm/dm.service.ts:320-350`
  - **Evidence:** `initUpload` increments `hashtags.videosCount` before upload/transcode (even for `PRIVATE`/abandoned uploads); `handleTranscodeCompleted` never increments `places.videosCount` or reused `sounds.usageCount`, ignores `originalSoundTitle`, and lacks a transaction/unique `source_video_id`; `completeUpload` lacks atomic `WHERE status = 'UPLOADING'` guard and updates DB before RabbitMQ publish; `deleteComment` lacks `WHERE deleted_at IS NULL` (double decrement race); `bookmarkVideo` lacks `onConflictDoNothing` (`23505` crash); `toggleReaction` has JSONB read-modify-write race; `ingestWatchBatch` runs synchronously (not via RMQ), crashes with FK `23503` on unknown `videoId`, allows 50 duplicate `videoId`s per call, and never updates `hashtags.viewsCount`.
  - **Fix:** Wrap multi-step writes in DB transactions with atomic conditional updates/upserts; adjust public counts only on `PUBLISHED` transition; move watch telemetry inserts to RabbitMQ batch consumer.

- [ ] **CS-26 `[SECURITY]` Login Timing Side-Channel & Passkey / Password-Reset User Enumeration**
  - **Locations:** `apps/core-social/src/auth/auth.service.ts:216-229, 312-317`, `apps/core-social/src/auth/security.service.ts:395-424`
  - **Evidence:** Missing user returns in ~1ms vs ~100ms Argon2id verify; `requestPasswordReset` leaks `RESET_ACCOUNT_UNAVAILABLE`; `createPasskeyLoginOptions` reveals whether an identifier has registered passkeys.
  - **Fix:** Verify against a dummy Argon2id hash when user is absent; return uniform responses on password reset.

- [x] **CS-27 `[BUG]` Upload Validation Allows Arbitrary `contentType` & 0-Byte Files**
  - **Location:** `apps/core-social/src/videos/videos.service.ts:49, 206-218`
  - **Evidence:** `uploadInitSchema` accepts any `contentType` string; `completeUpload` (`line 213`) checks `if (head.sizeBytes && head.sizeBytes > MAX_UPLOAD_SIZE_BYTES)`, letting `0`-byte files pass (`0` is falsy) and not checking against declared `fileSizeBytes`.
  - **Fix:** Allowlist video MIME types (`video/mp4`, `video/quicktime`, `video/webm`) and reject `!head.sizeBytes || head.sizeBytes <= 0`.

- [ ] **CS-28 `[BUG]` `AdminContentService` Schema Mismatches & 100-Row Crash in `updateCollection`**
  - **Location:** `apps/core-social/src/admin/admin-content.service.ts:50, 329, 444-530`
  - **Evidence:** `createPlaceSchema` defaults `category` to `'LANDMARK'` (invalid vs `PlaceCategory` enum); `listCollections` conflates `regionTag` into `description` and `isPublished` into `isFeatured`; `updateCollection` (`528-529`) calls `listCollections()` (capped at 100 rows!) and `.find(...)!` (returns `undefined` crash if >100 collections).
  - **Fix:** Align Zod schemas to `PlaceCategory` / `CuratedCollectionDto` and query only the updated collection row in `updateCollection`.

### P3 — Low

- [ ] **CS-29 `[GAP]` `HealthController.ready()` Does Not Probe RabbitMQ or MinIO**
  - **Location:** `apps/core-social/src/health/health.controller.ts:15-42`
  - **Evidence:** Checks Postgres and Redis (opening/closing a new Redis client per request), omitting RabbitMQ and MinIO readiness checks.
  - **Fix:** Reuse injected `RedisService` and include RabbitMQ/MinIO health checks.

- [ ] **CS-30 `[GAP]` Missing `date_of_birth` Column & `reposts` Table from `docs/PRD.md`**
  - **Location:** `apps/core-social/src/db/schema.ts:45-87`
  - **Evidence:** `PRD FR-AUTH-03` (age-gate DOB) and `PRD FR-PROF-01` (Reposts tab) have no backing columns/tables in `neira_social`.
  - **Fix:** Add `date_of_birth` column to `users` and `video_reposts` table when implementing onboarding age-gate and reposts.

---

## Section 3: `apps/gateway` (Routing, Media Proxy, Rate Limits, WebSockets, Metrics)

> **Route Parity Verification:** All 79 proxied REST endpoints in `apps/gateway/src/routes/*.ts` match an internal method+path on `core-social`, `admin-rbac`, or `whatsapp-service` (zero gateway-to-downstream 404 mismatches). However, critical authorization, caching, header-stripping, query-forwarding, and streaming bugs exist below.

### P0 — Critical

- [x] **GW-01 `[SECURITY]` Unauthenticated Access & Public Caching of Private Videos, Disabled Downloads, & Private DM Images**
  - **Locations:** `apps/gateway/src/media/media-proxy.controller.ts:18-83`, `src/media/media-proxy.service.ts:100-191`, `src/media/media-proxy.util.ts:124-129`, `infra/docker/nginx/nginx.conf:65-105`
  - **Evidence:** `MediaProxyController` uses `@OptionalAuth()` and streams any object under `videos/*`, `sounds/*`, or `avatars|places|collections|dm/*` with zero entitlement/status checks. Any unauthenticated caller knowing a UUID can download `PRIVATE`/`FOLLOWERS`/`REMOVED` videos, fetch `download.mp4` when `allow_download = false`, and view private DM images at `/assets/dm/*` — all cached with `Cache-Control: public` in Nginx!
  - **Fix:** Require signed short-lived playback/asset tokens (or Redis entitlement check) for private videos, `download.mp4`, and `/assets/dm/*`; emit `Cache-Control: private, no-store` and bypass Nginx `proxy_cache` for private assets; block/delete removed video keys.

- [x] **GW-02 `[SECURITY]` RBAC & Audit Bypass on `/api/v1/admin/content/*` & `/api/v1/admin/whatsapp/*` + Unstripped `x-admin-actor-id`**
  - **Locations:** `apps/gateway/src/routes/admin-ops.controller.ts:21-24, 319-515`, `src/routes/admin-whatsapp.controller.ts:19-24, 25-126`, `src/common/security-headers.middleware.ts:12-14`, `src/proxy/downstream-client.service.ts:48-53`, `src/auth/admin-internal.guard.ts:16-25`
  - **Evidence:** These 24 admin endpoints only enforce `AdminInternalGuard` (`x-admin-internal-key`, which also falls back to `ADMIN_JWT_SECRET`) and proxy directly to unguarded `core-social` / `whatsapp-service` with zero Admin JWT or RBAC permission check. `securityHeadersMiddleware` strips `x-user-id` but leaves `x-admin-actor-id` unstripped (which `DownstreamClientService` forwards).
  - **Fix:** Enforce Admin JWT + per-route `PermissionCode` verification via `admin-rbac` before forwarding; strip `x-admin-actor-id`, `x-admin-internal-key`, and `x-user-id` on ingress; decouple `ADMIN_INTERNAL_API_KEY` from `ADMIN_JWT_SECRET`.

- [x] **GW-03 `[SECURITY]` Permissive CORS Reflection (`origin: true, credentials: true`) & WebSocket Wildcard (`origin: '*'`)**
  - **Locations:** `apps/gateway/src/main.ts:18`, `apps/gateway/src/ws/realtime.gateway.ts:22-25`
  - **Evidence:** Reflects any attacker `Origin` alongside `Access-Control-Allow-Credentials: true` on HTTP, and allows `*` on Socket.IO.
  - **Fix:** Enforce an explicit `ALLOWED_ORIGINS` allowlist from env configuration (fail-closed in production).

- [x] **GW-04 `[SECURITY]` Hardcoded Production JWT & MinIO Fallback Secrets in Gateway**
  - **Locations:** `apps/gateway/src/auth/jwt-auth.guard.ts:62-64`, `apps/gateway/src/ws/ws-auth.util.ts:28-29`, `apps/gateway/src/media/media-proxy.service.ts:62-63`
  - **Evidence:** Silently falls back to `'dev_neira_access_secret_replace_in_production_32chars'` and `'neira_minio_access'`/`'neira_minio_secret_key'` when env vars are omitted in production (forging user JWTs on both REST and WebSockets). Also signs/verifies HS256 instead of RS256/EdDSA (`ARCHITECTURE.md:240`).
  - **Fix:** Fail fast at bootstrap in `NODE_ENV === 'production'` if `JWT_ACCESS_SECRET` or MinIO credentials are missing/default.

- [x] **GW-05 `[SECURITY]` Unauthenticated `dm:typing` Spoofing & Flooding to Any User**
  - **Location:** `apps/gateway/src/ws/realtime.gateway.ts:147-160`
  - **Evidence:** `handleDmTyping` relays `dm:typing` to any client-supplied `recipientId` without verifying conversation membership, block status, or rate limits.
  - **Fix:** Validate conversation participation before emitting `dm:typing` and add per-socket Redis rate limits on all WS events.

### P1 — High

- [x] **GW-06 `[BUG]` `req.on('close')` Prematurely Aborts Media Streams on Node.js 16–22 + Post-Header Error Crash**
  - **Location:** `apps/gateway/src/media/media-proxy.service.ts:175-190`
  - **Evidence:** `params.req.on('close', () => stream.destroy())` fires as soon as a bodyless `GET` request ends on Node 16+, aborting legitimate HLS segment responses mid-stream. Mid-stream S3 errors invoke `handleS3Error` after headers are sent -> `ERR_HTTP_HEADERS_SENT`.
  - **Fix:** Hook `params.res.on('close', () => { if (!params.res.writableEnded) stream.destroy(); })` and guard `catch` with `if (params.res.headersSent) { params.res.destroy(); return; }`.

- [x] **GW-07 `[BUG]` WebSocket Presence TTL Expires After 120s, Pub/Sub Never Recovers on Boot Failure, & Missing Redis `error` Listeners**
  - **Locations:** `apps/gateway/src/common/redis.service.ts:75-80, 92-108`, `apps/gateway/src/ws/realtime.gateway.ts:37-45, 82-85`
  - **Evidence:** `handlePing` never refreshes `ws:online:{userId}` 120s TTL (connected users vanish as offline after 2m); `onModuleInit` swallows pub/sub setup failure without retry; neither `client` nor `subscriber` attaches `.on('error')` handlers.
  - **Fix:** Refresh online TTL on heartbeat, attach `'error'` handlers on all ioredis instances, and add retry/reconnect for `subscribeWsFanout`.

- [x] **GW-08 `[SECURITY]` Fail-Open on Redis Outage Disables JWT Revocation & All Rate Limits**
  - **Locations:** `apps/gateway/src/auth/jwt-auth.guard.ts:86-97`, `src/ws/realtime.gateway.ts:57`, `src/rate-limit/rate-limit.guard.ts:65-68`, `src/media/media-proxy.service.ts:94-97`
  - **Evidence:** Any Redis connectivity blip causes `isJtiRevoked` to return `false` and bypasses all API and media rate limits entirely.
  - **Fix:** Add bounded in-memory fallback rate limiter and fail-closed (or short circuit-breaker with alerts) on revocation checks for sensitive mutations.

- [x] **GW-09 `[SECURITY]` Missing `trust proxy` Collapses Rate Limits Behind Nginx + Spoofable `X-Forwarded-For` on Device Mint**
  - **Locations:** `apps/gateway/src/main.ts:13-25`, `src/rate-limit/rate-limit.guard.ts:44`, `src/media/media-proxy.service.ts:73`, `src/routes/auth.controller.ts:38-42`, `src/proxy/downstream-client.service.ts:35-56`
  - **Evidence:** Without `app.set('trust proxy', 1)`, `req.ip` is always the Nginx container IP (collapsing all guests into one rate-limit bucket). Conversely, `issueClientToken` reads leftmost `x-forwarded-for`, letting attackers spoof IPs to bypass `15/min` mint throttling. `DownstreamClientService` never forwards client IP to `core-social`/`admin-rbac` (breaking `auth_sessions.ip_address` & `audit_logs.ip_address`).
  - **Fix:** Enable `app.set('trust proxy', 1)`, use `req.ip` uniformly in `issueClientToken`, and forward verified client IP in `DownstreamClientService`.

- [x] **GW-10 `[SECURITY]` Raw Upload Proxy Allows Ticket Replay, Spoofable `Content-Type` / JSON Body-Parser Hang, & Unaborted Uploads**
  - **Locations:** `apps/gateway/src/media/media-proxy.controller.ts:89-125`, `apps/gateway/src/media/media-proxy.service.ts:193-258`
  - **Evidence:** Tickets have no single-use `jti` consumption; line `248` trusts client `content-type` header (sending `application/json` causes Express body parser to consume `req` before S3 streaming, hanging indefinitely); no `AbortController` attached to `req.on('aborted')`.
  - **Fix:** Enforce `ticket.contentType` allowlist, consume `jti` in Redis, disable JSON parser on `/api/v1/media/upload/*`, and wire `AbortController`.

- [x] **GW-11 `[SECURITY]` Unbounded Prometheus Cardinality DoS, Label Injection, & Unauthenticated `/metrics` Default**
  - **Locations:** `apps/gateway/src/metrics/metrics.controller.ts:13-20`, `apps/gateway/src/metrics/metrics.service.ts:9-17, 30-64`
  - **Evidence:** Arbitrary non-UUID path segments (`/users/<rand>`, 404 paths) grow metric maps unboundedly; `route` is interpolated unescaped into Prometheus text (exposition injection); `/metrics` is `@Public()` whenever `METRICS_SCRAPE_TOKEN` is unset (default) and uses non-timing-safe `!==`.
  - **Fix:** Key by Express matched route pattern (`req.route?.path ?? '/unmatched'`), escape label values, cap map size, and require timing-safe `METRICS_SCRAPE_TOKEN` in production.

- [x] **GW-12 `[BUG]` Non-Atomic Rate Limit `INCR`+`EXPIRE` & Method-Blind Keys**
  - **Locations:** `apps/gateway/src/common/redis.service.ts:62-73`, `apps/gateway/src/rate-limit/rate-limit.guard.ts:45-46`
  - **Evidence:** Separate `INCR` and `EXPIRE` can strand keys permanently without TTL; `rl:${route}:${actor}` omits HTTP method (`GET` and `DELETE` share one bucket).
  - **Fix:** Use atomic Lua script (`INCR` + `PEXPIRE` if `TTL < 0`) and include `req.method` in rate-limit keys.

- [x] **GW-13 `[BUG]` Dropped Query Params (`limit`, `adminUserId`) & Stripped `Content-Disposition` Header on Admin Proxy**
  - **Locations:** `apps/gateway/src/routes/admin-ops.controller.ts:190-203, 285-315`, `apps/gateway/src/proxy/downstream-client.service.ts:67-70`
  - **Evidence:** Gateway drops `limit` on `GET /admin/moderation/reports`, drops `adminUserId` on `GET /admin/audit-logs` & `/export.csv`, and `DownstreamClientService` only forwards `Content-Type` (stripping `Content-Disposition` from CSV export).
  - **Fix:** Forward `limit` and `adminUserId` query parameters and copy `Content-Disposition` header when present.

- [x] **GW-14 `[GAP]` `/health/ready` Omits MinIO & `whatsapp-service` Checks and Probes Downstream `/health/live`**
  - **Location:** `apps/gateway/src/health/health.controller.ts:19-47`
  - **Evidence:** Opens a fresh TCP Redis connection per probe, probes downstream `/health/live` (ignoring Postgres/RabbitMQ failures), and never checks MinIO or `whatsapp-service`.
  - **Fix:** Reuse `GatewayRedisService`, probe MinIO & downstream `/health/ready`, and accurately report degraded readiness.

### P2 — Medium & P3 — Low

- [x] **GW-15 `[BUG]` Dead Metrics (`recordRateLimitBlocked` & `recordMediaProxy`) Never Called Outside Tests** (`apps/gateway/src/metrics/metrics.service.ts:45-52`, `rate-limit.guard.ts`, `media-proxy.service.ts`) — leaves Grafana Panel 3 permanently empty.
- [x] **GW-16 `[BUG]` Default 100KB Express JSON Limit Conflicts With Nginx `2m` Limit** (`apps/gateway/src/main.ts:13`) — breaks large `/contacts/match` payloads with HTTP 413.
- [x] **GW-17 `[BUG]` `handleDmSend` Crashes on Null Payload & `handleConnection` Collapses `TOKEN_EXPIRED` into `TOKEN_INVALID`** (`apps/gateway/src/ws/realtime.gateway.ts:68-71, 88-145`).
- [ ] **GW-18 `[GAP]` No HLS `.m3u8` Manifest Rewriting in Media Proxy** (`apps/gateway/src/media/media-proxy.service.ts:147-188`) — blocks token-authenticated private HLS streaming.
- [x] **GW-19 `[BUG]` `304 Not Modified` Responses Omit `ETag` & `Cache-Control`** (`apps/gateway/src/media/media-proxy.service.ts:283-286`).
- [ ] **GW-20 `[SECURITY]` `DownstreamClientService` Leaks Raw Internal Error Messages (`host:port`) in `502` Responses** (`apps/gateway/src/proxy/downstream-client.service.ts:71-76`).
- [ ] **GW-21 `[GAP]` `POST /api/v1/auth/refresh` Omits `ClientBootTokenGuard`** (`apps/gateway/src/routes/auth.controller.ts:218-228`).
- [ ] **GW-22 `[BUG]` Non-Atomic Active Token Replacement Race in `DeviceTokenService.issueDeviceToken`** (`apps/gateway/src/auth/device-token.service.ts:318-364`) — concurrent mints for the same device can leave one superseded JTI unmarked in `gw:token:revoked:*`. Use a Redis Lua script for atomic read-revoke-set.
- [ ] **GW-23 `[GAP]` (P3) Uses Custom Redis Pub/Sub Fanout Instead of `@socket.io/redis-adapter`** (`apps/gateway/src/ws/realtime.gateway.ts`, `docs/FLOW.md:230`).
- [ ] **GW-24 `[GAP]` (P3) Missing Public Mobile Routes (`POST /reports`, `/users/:id/videos`, `/users/:id/block`, `/assets` upload proxy)** (`apps/gateway/src/routes/*.ts`).

---

## Section 4: `apps/media-worker` (FFmpeg CMAF/HLS Transcoder)

> **Audit Note:** The FFmpeg CMAF/fMP4 HLS pipeline, WebP poster/preview, pure-TS ThumbHash encoder, AAC audio extraction, and 48-bar waveform peak generator are **genuinely implemented** (not stubbed), but have critical reliability and security flaws below.

### P0 — Critical

- [x] **MW-01 `[BUG]` Broken Retry Logic Dead-Letters Attempt 1 Immediately & Leaves Videos Stuck in `PROCESSING` Forever**
  - **Locations:** `apps/media-worker/src/transcoder/transcode.consumer.ts:59, 92-115`, `apps/core-social/src/videos/videos.service.ts:357-364`, `apps/admin-rbac/src/ops/ops.service.ts:206-216`
  - **Evidence:** On transient failure at attempt 1, `isFatal = false` is published, then `channel.nack(msg, false, false)` immediately dead-letters the message to `media.transcode.dlq` with **zero retry republish** (`ARCHITECTURE.md:80` requires 3 retries: 10s, 30s, 120s). `core-social` ignores `!isFatal`, leaving the video stuck in `PROCESSING` forever while `admin-rbac` marks `transcode_jobs` as `FAILED`.
  - **Fix:** Implement exponential delayed retry queues (10s/30s/120s) incrementing `x-retry-count` and `ack`ing original messages once re-enqueued; only dead-letter with `isFatal: true` after attempt 3.

- [x] **MW-02 `[SECURITY]` Unvalidated `job.videoId` Path Traversal Leads to Arbitrary `fs.rm` Deletion + Concurrent Scratch Dir Collision**
  - **Location:** `apps/media-worker/src/transcoder/transcoder.pipeline.ts:61-66, 151-155`
  - **Evidence:** `path.join(this.scratchRoot, job.videoId)` does not validate UUID format — crafted payload (`"../../data"`) escapes `scratchRoot` and is recursively deleted in `finally { fs.rm(jobDir, { recursive: true, force: true }) }`. Concurrent retries on the same `videoId` collide on the same directory.
  - **Fix:** Validate `videoId` as strict UUID and `rawObjectKey` against `^raw/[0-9a-f-]+/[0-9a-f-]+/source\.(mp4|mov|webm)$`; assert `path.resolve(jobDir)` is inside `scratchRoot`; append a unique `_${randomUUID()}` per job attempt.

### P1 — High

- [x] **MW-03 `[SECURITY]` FFmpeg SSRF / Local File Read Risk — Missing Magic-Byte Validation & Protocol Whitelist**
  - **Locations:** `apps/media-worker/src/transcoder/ffprobe.service.ts:67-74`, `src/transcoder/transcoder.pipeline.ts:69-70, 158-163`
  - **Evidence:** Violates `docs/ARCHITECTURE.md:241`. Crafted HLS/playlist files disguised as `source.mp4` can trigger FFmpeg SSRF against internal services (`http://whatsapp:3003`, `http://core-social:3001`, cloud metadata) or local file reads.
  - **Fix:** Check magic bytes (MP4/MOV `ftyp` or WebM `1A 45 DF A3`) before running `ffprobe`/`ffmpeg`, validate `format.format_name`, and pass `['-protocol_whitelist', 'file,pipe', '-nostdin']`.

- [x] **MW-04 `[BUG]` Full-File RAM Buffering on MinIO Upload & Unbounded Download Size**
  - **Location:** `apps/media-worker/src/transcoder/transcoder.pipeline.ts:165-186`
  - **Evidence:** `uploadFile` reads up to 300MB `download.mp4` into RAM via `fs.readFile`; `downloadRawObject` does not enforce `MAX_UPLOAD_SIZE_BYTES` on `ContentLength` or stream byte count.
  - **Fix:** Stream uploads with `fs.createReadStream` + `ContentLength` (or `@aws-sdk/lib-storage`), and enforce a 300MB streaming byte limit on download.

- [x] **MW-05 `[BUG]` Consumer Never Asserts `media.transcode.dlq` or Binds Queue to `neira.events`**
  - **Location:** `apps/media-worker/src/transcoder/transcode.consumer.ts:33-45`
  - **Evidence:** Silently receives zero jobs on any RabbitMQ broker that didn't preload `definitions.json`.
  - **Fix:** Explicitly assert `MEDIA_TRANSCODE_DLQ`, bind to `NEIRA_DLX_EXCHANGE`, and bind `MEDIA_TRANSCODE` to `NEIRA_EVENTS_EXCHANGE` for `MEDIA_TRANSCODE_REQUESTED` & `MEDIA_TRANSCODE_RETRY`.

- [x] **MW-06 `[BUG]` No RabbitMQ Error/Reconnect Handling & Ungraceful Shutdown Aborts In-Flight FFmpeg Jobs**
  - **Location:** `apps/media-worker/src/transcoder/transcode.consumer.ts:28-55`
  - **Evidence:** No `error`/`close` listeners on connection/channel; `onModuleDestroy` closes the channel immediately without draining active FFmpeg jobs.
  - **Fix:** Add reconnect/exit handling on broker error and drain in-flight jobs on `SIGTERM`.

- [x] **MW-07 `[SECURITY]` Hardcoded MinIO & RabbitMQ Dev Credentials Without Production Fail-Fast**
  - **Locations:** `apps/media-worker/src/transcoder/transcoder.pipeline.ts:51-52`, `src/transcoder/transcode.consumer.ts:30`
  - **Fix:** Require `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY`, and `RABBITMQ_URL` at startup when `NODE_ENV === 'production'`.

- [x] **MW-08 `[BUG]` Zero Duplicate-Job Idempotency (Redeliveries Waste CPU & Race Duplicate `sounds` Rows)**
  - **Locations:** `apps/media-worker/src/transcoder/transcode.consumer.ts:57-91`, `apps/core-social/src/videos/videos.service.ts:298-333`
  - **Fix:** Add per-`videoId` lock/existence check (unless forced retry) and a unique constraint on `sounds.source_video_id`.

### P2 — Medium & P3 — Low

- [ ] **MW-09 `[BUG]` `buildThumbhashRgbaArgs` Hardcodes 9:16 `scale=32:56`, Distorting Square/Landscape Videos** (`apps/media-worker/src/transcoder/ffmpeg-command.builder.ts:130-147`).
- [ ] **MW-10 `[BUG]` Hardcoded `-ss 0.1` Crashes `rgbaToThumbHash` on Ultra-Short Clips `< 0.1s`** (`apps/media-worker/src/transcoder/ffmpeg-command.builder.ts:113-147`).
- [ ] **MW-11 `[BUG]` Secondary FFmpeg Commands Omit `-threads` (`FFMPEG_THREADS`) & Animated Preview Omits `-c:v libwebp`** (`apps/media-worker/src/transcoder/ffmpeg-command.builder.ts:149-198`).
- [ ] **MW-12 `[BUG]` Omits `-level:v 4.1` (`ARCHITECTURE.md:97`) & Uses `path.join` Backslashes in HLS Paths on Windows Dev** (`apps/media-worker/src/transcoder/ffmpeg-command.builder.ts:55-78, 106-107`).
- [ ] **MW-13 `[BUG]` Extracted Audio Stored at `sounds/{videoId}/audio.m4a` (ERD Specifies `sounds/{soundId}/audio.m4a`) & Ignores `job.originalSoundTitle`** (`apps/media-worker/src/transcoder/transcoder.pipeline.ts:118-125`).
- [ ] **MW-14 `[NOT IMPLEMENTED]` No Prometheus Transcode Duration Metrics or Health Endpoint** (`apps/media-worker/src/main.ts`, `docs/ARCHITECTURE.md:242`).
- [x] **MW-15 `[BUG]` `uploadDirectory` Uploads Up to ~370 HLS Segments Strictly Sequentially (Hurts `< 25s` SLA)** (`apps/media-worker/src/transcoder/transcoder.pipeline.ts:188-199`). Use bounded concurrency (e.g., 8 parallel uploads).
- [ ] **MW-16 `[BUG]` (P3) Hardcodes Scratch Filename `source.mp4` Regardless of `.mov`/`.webm` Extension** (`apps/media-worker/src/transcoder/transcoder.pipeline.ts:64`).
- [ ] **MW-17 `[GAP]` (P3) Fixed 120s Per-Step Timeout Instead of Overall Job Timeout (6 Steps Can Take 12m)** (`apps/media-worker/src/transcoder/transcoder.pipeline.ts:159-162`).

---

## Section 5: `apps/whatsapp-service` (Baileys OTP & Admin Session API)

### P0 — Critical

- [x] **WA-01 `[SECURITY]` Completely Unauthenticated HTTP API Bound to `0.0.0.0:3003` & Published on Host**
  - **Locations:** `apps/whatsapp-service/src/whatsapp/whatsapp.controller.ts:20-105`, `src/main.ts:18-19`, `infra/docker/docker-compose.yml:277-278`
  - **Evidence:** Zero guards or API keys. Any host or container reaching port `3003` can dump QR codes, unlink sessions, read OTP message logs, or spam WhatsApp messages.
  - **Fix:** Add timing-safe internal service auth guard, unpublish port `3003` from `0.0.0.0`, and enforce admin RBAC + audit logging via Gateway/`admin-rbac`.

- [x] **WA-02 `[BUG]` Volatile In-Memory Session Registry & Zero Auto-Reconnect on Startup**
  - **Location:** `apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:144-171`
  - **Evidence:** Custom sessions and message logs vanish on restart (leaving orphaned credential folders in `WA_SESSIONS_DIR`). `BaileysSessionManager` does not implement `OnModuleInit` to restore/auto-reconnect existing `creds.json` sessions — OTP delivery fails with `503 WA_SESSION_DISCONNECTED` after every restart until manually reconnected.
  - **Fix:** Persist session metadata & logs; implement `OnModuleInit` to load and auto-connect previously paired sessions.

### P1 — High

- [x] **WA-03 `[BUG]` Live Socket & Event Listener Leak on Repeated `connectSession()` / "Refresh QR"**
  - **Location:** `apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:220-252`
  - **Evidence:** Overwrites `state.socket` without closing the previous socket or detaching listeners, causing `440 Connection Replaced` wars and memory leaks.
  - **Fix:** Guard with a per-session connect lock and call `state.socket.end()` + remove listeners before spawning a new socket.

- [x] **WA-04 `[BUG]` Infinite 5-Second Reconnect Loop Without Backoff, Max Retries, or Ban/Conflict Handling**
  - **Location:** `apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:446-470`
  - **Evidence:** Only stops on `DisconnectReason.loggedOut`; loops forever every 5s on `440 connectionReplaced`, `403/405 forbidden`, `411 multideviceMismatch`, `500 badSession`, and `408 timedOut` (unscanned QR), risking permanent WhatsApp number bans. Also fails to clear prior `reconnectTimer`.
  - **Fix:** Handle all terminal `DisconnectReason` codes cleanly, cap QR refresh cycles, clear previous timers, and apply exponential backoff with jitter + max retry cap.

- [x] **WA-05 `[NOT IMPLEMENTED]` Zero Outbound Queue, Rate Limiting, `onWhatsApp` Existence Check, or Anti-Ban Protections**
  - **Location:** `apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:322-418`
  - **Evidence:** Concurrent direct `sendMessage` calls with no per-session serialization, rate limit, `onWhatsApp(jid)` verification, or failure circuit breaker.
  - **Fix:** Add serialized per-session outbound queue, global & per-recipient rate limits, cached `onWhatsApp` validation, and circuit breaker.

- [x] **WA-06 `[BUG]` Unhandled Promise Rejections in Baileys `creds.update` and `connection.update` Callbacks**
  - **Location:** `apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:243-249`
  - **Evidence:** `void saveCreds()` and `async (update) => await this.handleConnectionUpdate(...)` lack `.catch(...)` — disk or QR errors crash Node.js 22 with unhandled rejection.
  - **Fix:** Wrap both callbacks with explicit `.catch(...)` structured error logging.

### P2 — Medium & P3 — Low

- [ ] **WA-07 `[STUB]` `/health/ready` Hardcodes `status: 'ok'` (HTTP 200) Even With 0 Connected Sessions** (`apps/whatsapp-service/src/health/health.controller.ts:14-27`).
- [ ] **WA-08 `[NOT IMPLEMENTED]` Pairing-Code Auth (`requestPairingCode`) & QR Expiry Timestamp Tracking Missing** (`apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts`).
- [x] **WA-09 `[BUG]` Phone Extraction From JID Breaks on WhatsApp `@lid` JIDs** (`apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:441-442`).
- [x] **WA-10 `[BUG]` `onModuleDestroy` Ends Sockets Without Awaiting In-Flight `saveCreds`/`sendMessage`** (`apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:473-479`).
- [ ] **WA-11 `[BUG]` (P3) Stale 2024 Fallback WhatsApp Web Version `[2, 3000, 1015901307]`** (`apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:123-125`).
- [ ] **WA-12 `[SECURITY]` (P3) `WA_DEFAULT_SESSION_ID` Env Var Not Regex-Validated Before `path.join` + Vulnerable Baileys Version (`GHSA-qvv5-jq5g-4cgg`)** (`apps/whatsapp-service/src/whatsapp/baileys-session.manager.ts:157, 239`, `pnpm-lock.yaml:1736`).

---

## Section 6: `apps/admin-rbac` (Dynamic RBAC, Moderation, Ops, Audit)

### P0 — Critical

- [x] **AR-01 `[BUG]` `AdminRedisService` RBAC Cache Is 100% Broken at Runtime (`lazyConnect: true` + `enableOfflineQueue: false` Never Connects)**
  - **Location:** `apps/admin-rbac/src/common/admin-redis.service.ts:11-74`
  - **Evidence:** Constructor enables `lazyConnect: true` and `enableOfflineQueue: false`, yet **no method ever calls `this.client.connect()`**. Every `.get()`, `.set()`, `.del()`, and `.scan()` rejects immediately and is silently swallowed by `try/catch`. RBAC caching and invalidation never run; every single admin request hits PostgreSQL with 4+ queries.
  - **Fix:** Add `ensureConnected()` calling `await this.client.connect()` when `status === 'wait'`, attach `.on('error')`, and align keys with `docs/ERD.md:524-525`.

- [x] **AR-02 `[SECURITY]` Vertical Privilege Escalation: `rbac:role:write` Can Mint `isSuperAdmin: true`, Assign `super_admin`, & Mutate System Roles**
  - **Locations:** `apps/admin-rbac/src/admin.controller.ts:94-123, 158-174`, `src/rbac/admin-auth.service.ts:43-53, 242-343`, `src/rbac/rbac.service.ts:196-258`
  - **Evidence:** `createStaff` only checks `RBAC_ROLE_WRITE` and trusts `isSuperAdmin: true` in request body; `assignStaffRoles` allows non-super-admins to assign `super_admin`; `updateRolePermissions` never guards `role.isSystem` (allowing tampering with built-in roles).
  - **Fix:** Require `actor.isSuperAdmin === true` to create super admins, assign system roles, or edit `isSystem` roles; prevent granting permissions the actor does not hold.

- [x] **AR-03 `[SECURITY]` Granular Permission Bypass Inside Moderation Endpoints (Frontline `moderator` Can Ban Users & Remove Videos)**
  - **Locations:** `apps/admin-rbac/src/admin.controller.ts:266-299`, `src/moderation/moderation.service.ts:140-282`, `src/db/seed.ts:48-59`
  - **Evidence:** `resolveReport` and `applyDirectAction` only enforce `MODERATION_REPORT_RESOLVE`, allowing a `moderator` (who intentionally lacks `USERS_ACCOUNT_BAN`, `VIDEOS_CONTENT_REMOVE`, `SOUNDS_AUDIO_MUTE`) to execute `BAN_USER`, `REMOVE_VIDEO`, and `MUTE_SOUND`.
  - **Fix:** Check action-specific permissions against `req.adminAccess` inside `ModerationService`.

- [x] **AR-04 `[SECURITY]` Hardcoded Admin JWT Secret, DB/RMQ Passwords, Seed Passwords & Non-Revocable 12-Hour Admin JWTs** *(production fail-fast + `jti` revocation + `/auth/logout` fixed in Sprint 1)*
  - **Locations:** `apps/admin-rbac/src/common/admin-security.util.ts:14-21, 42-65`, `src/db/client.ts:8`, `drizzle.config.ts:10`, `src/common/admin-rabbitmq.service.ts:28`, `src/db/seed.ts:183, 190`, `src/rbac/admin-auth.service.ts:62-124`
  - **Evidence:** No production fail-fast on `ADMIN_JWT_SECRET` (falls back to `'dev_neira_admin_secret_replace_in_production_32chars'`), seed hardcodes `'NeiraAdmin#2026!'`/`'NeiraMod#2026!'`, JWTs have 12h TTL with no `jti`, no refresh rotation, no `/auth/logout` revocation, and no staff deactivate/delete/password-change endpoints.
  - **Fix:** Fail fast in production on missing/default secrets; add `jti` + Redis revocation + `/auth/logout` + short-lived refresh rotation + staff deactivation/password-reset APIs.

- [x] **AR-05 `[BUG]` Duplicate Report Resolution + Expired Strikes Included in Escalation + Silent RabbitMQ Event Loss** *(fully resolved across Sprints 1 & 2 with `outbox_events`)*
  - **Locations:** `apps/admin-rbac/src/moderation/moderation.service.ts:147-201, 326-400`, `apps/admin-rbac/src/common/admin-rabbitmq.service.ts:34-48`
  - **Evidence:**
    1. `resolveReport` never checks if `report.status` is already `RESOLVED`/`DISMISSED` — duplicate submissions create duplicate strikes, duplicate actions, and auto-escalate innocent users to `BANNED`.
    2. Strike escalation (`lines 334-338`) sums ALL historical strikes without filtering `WHERE expires_at IS NULL OR expires_at > NOW()`.
    3. `AdminRabbitMqService.publish` swallows broker failures and returns `false`, which `ModerationService` and `OpsService.retryTranscodeJob` ignore — marking reports `RESOLVED` while `core-social` never receives takedown/ban events!
  - **Fix:** Guard `resolveReport` with atomic `WHERE status IN ('OPEN', 'IN_REVIEW')` inside the transaction; filter active unexpired strikes in escalation SQL; use transactional outbox (or fail/retry) if RabbitMQ publish returns `false`.

### P1 — High

- [x] **AR-06 `[NOT IMPLEMENTED]` Resolving `COMMENT` and `DM_MESSAGE` Moderation Reports Performs Zero Side Effects in `core-social`**
  - **Location:** `apps/admin-rbac/src/moderation/moderation.service.ts:345-400`
  - **Evidence:** `dispatchSideEffects` only emits RabbitMQ events for `REMOVE_VIDEO`, `SHADOW_RESTRICT`, `MUTE_SOUND`, `SUSPEND_USER`, and `BAN_USER`. Reported comments or DM messages are never hidden/deleted in `core-social`.
  - **Fix:** Emit `moderation.comment.removed` / `moderation.message.removed` events and consume them in `core-social`.

- [x] **AR-07 `[BUG]` `AdminRabbitMqService` Never Subscribes to `report.created`, Never Retries Boot Connection, & Lacks `admin.dlq` Assertion**
  - **Locations:** `apps/admin-rbac/src/common/admin-rabbitmq.service.ts:50-100`, `apps/admin-rbac/src/app.module.ts:39-51`
  - **Evidence:** Only binds `'media.transcode.#'` (never `'report.created'` per `ARCHITECTURE.md:82`); swallows boot connection error without retrying; lacks reconnect/error handlers and `admin.dlq` assertion.
  - **Fix:** Bind `report.created`, assert/bind `admin.dlq`, and add reconnect/retry loop.

- [ ] **AR-08 `[BUG]` `GET /rbac/permissions` Requires `RBAC_ROLE_READ`, Breaking `/admin/rbac/menus` for Menu-Only Admins**
  - **Location:** `apps/admin-rbac/src/admin.controller.ts:127-128`
  - **Evidence:** Admins granted `RBAC_MENU_READ` without `RBAC_ROLE_READ` hit `403` when loading `/admin/rbac/menus`.
  - **Fix:** Allow `RBAC_ROLE_READ` OR `RBAC_MENU_READ` on `GET /internal/admin/rbac/permissions`.

- [ ] **AR-09 `[BUG]` Multi-Hop Menu Parent Cycle Causes Infinite Recursion / Stack Overflow + Protocol-Relative `routePath`**
  - **Locations:** `apps/admin-rbac/src/rbac/rbac.service.ts:59, 70, 405-410`, `apps/admin-rbac/src/rbac/rbac.util.ts:48-65`
  - **Evidence:** `updateMenu` only rejects direct self-parent (`parentId === menuId`), allowing `A -> B -> A` cycles that overflow the call stack in `buildHierarchicalMenuTree`. `routePath` validation `.startsWith('/')` permits `//evil.com`.
  - **Fix:** Traverse ancestor chain in `updateMenu` to reject cycles, track visited IDs in `buildHierarchicalMenuTree`, and validate `routePath` against `/^\/(?!\/)/`.

- [x] **AR-10 `[NOT IMPLEMENTED]` Missing Drizzle SQL Migrations (`apps/admin-rbac/drizzle/` Does Not Exist)**
  - **Locations:** `apps/admin-rbac/drizzle.config.ts:5`, `apps/admin-rbac/package.json`
  - **Evidence:** Zero committed SQL migrations and no `db:migrate` runner (identical gap to `core-social`).
  - **Fix:** Generate and commit Drizzle SQL migrations in `apps/admin-rbac/drizzle/` and wire `db:migrate`.

### P2 — Medium & P3 — Low

- [ ] **AR-11 `[BUG]` Dashboard KPI Miscounts (`urgentReportsCount` Counts Resolved Reports; `activeStrikesCount` Counts Expired Strikes)** (`apps/admin-rbac/src/ops/ops.service.ts:47-59`).
- [ ] **AR-12 `[BUG]` `retryTranscodeJob` Allows Retrying `COMPLETED`/`PROCESSING` Jobs & Publishes Empty `authorId: ''`** (`apps/admin-rbac/src/ops/ops.service.ts:122-143`).
- [ ] **AR-13 `[BUG]` `AuditService.record` Silently Swallows All DB Insert Errors (`catch {}`)** (`apps/admin-rbac/src/audit/audit.service.ts:33-35`).
- [ ] **AR-14 `[NOT IMPLEMENTED]` Seeded Permissions `hashtags:tag:feature` & `ops:health:read` Have Zero Endpoints or UI** (`packages/contracts/src/rbac/permissions.ts:15, 18`, `apps/admin-rbac/src/db/seed.ts:72, 84`).
- [x] **AR-15 `[GAP]` Missing DB Indexes on `audit_logs(created_at DESC)`, `audit_logs(admin_user_id)`, `user_strikes(user_id, expires_at)`, `moderation_actions(target_id)`, `transcode_jobs(status, created_at)`** (`apps/admin-rbac/src/db/schema.ts:129-180`).
- [ ] **AR-16 `[GAP]` (P3) Missing Staff Deactivation/Edit/Delete & Password Rotation Endpoints** (`apps/admin-rbac/src/admin.controller.ts`).
- [ ] **AR-17 `[BUG]` (P3) `ModerationService.listReports` Fetches Latest `limit` by `createdAt DESC` Before In-Memory Priority Sort — Older `URGENT` Reports Can Be Truncated Out** (`apps/admin-rbac/src/moderation/moderation.service.ts:76-83`). Sort by priority in SQL `ORDER BY CASE ...`.

---

## Section 7: `apps/admin-web` (SvelteKit 5 Internal Dashboard)

### P0 — Critical

- [x] **AW-01 `[SECURITY]` `whatsapp-api.ts` Never Sends `x-admin-token` + Content/WhatsApp Actions Rely Strictly on Frontend RBAC**
  - **Locations:** `apps/admin-web/src/lib/server/whatsapp-api.ts:39-45`, `apps/admin-web/src/routes/admin/{users,videos,places,collections,whatsapp}/+page.server.ts`
  - **Evidence:** Only SvelteKit `+page.server.ts` enforces permissions before calling Gateway `/admin/content/*` & `/admin/whatsapp/*`; backend performs zero RBAC verification and records zero audit logs.
  - **Fix:** Forward `x-admin-token` in `whatsapp-api.ts` and enforce backend RBAC + audit logs per `GW-02`.

- [x] **AW-02 `[SECURITY]` `ADMIN_DEV_PREVIEW=true` Grants Unauthenticated Super-Admin Access Without `NODE_ENV` Guard**
  - **Locations:** `apps/admin-web/src/hooks.server.ts:12-32, 52-55`, `apps/admin-web/src/routes/login/+page.server.ts:11-13`
  - **Evidence:** No `NODE_ENV !== 'production'` guard; if enabled accidentally, any unauthenticated visitor gets `isSuperAdmin: true` (and Logout loops back to `/admin`).
  - **Fix:** Gate strictly on `process.env.NODE_ENV === 'development'` or remove bypass from runtime.

- [x] **AW-03 `[SECURITY]` Hardcoded Admin Internal Key Fallback & Empty-String Nullish Bug (`??`) + Dev Mismatch With Gateway**
  - **Locations:** `apps/admin-web/src/lib/server/admin-api.ts:10-16`, `apps/admin-web/src/lib/server/whatsapp-api.ts:15-21`
  - **Evidence:** Falls back to `'dev_neira_admin_secret_replace_in_production_32chars'` with no production fail-fast; `env.ADMIN_INTERNAL_API_KEY ?? ...` breaks when `""` is set; mismatches Gateway's ephemeral dev key in Mode A local dev (`401`).
  - **Fix:** Fail fast in production if missing/`< 32` chars; trim before fallback (`||`); configure shared dev `.env` loading (`INF-04`).

- [x] **AW-04 `[BUG]` SvelteKit Form Actions (`/login` & All Admin Mutations) Return `403 Cross-Site POST Forbidden` Behind Nginx `:8080`**
  - **Locations:** `infra/docker/docker-compose.yml:282-301`, `infra/docker/nginx/nginx.conf:163-172`, `apps/admin-web/svelte.config.js:5-10`, `apps/admin-web/src/routes/login/+page.server.ts:36-42`
  - **Evidence:** `adapter-node` runs with `NODE_ENV=production` without `ORIGIN` / `PROTOCOL_HEADER` / `HOST_HEADER`, while Nginx forwards `$host` (stripping `:8080`), mismatching browser `Origin: http://localhost:8080`. Also `secure: process.env.NODE_ENV === 'production'` drops the session cookie on non-localhost HTTP staging IPs.
  - **Fix:** Set `ORIGIN` or `PROTOCOL_HEADER=x-forwarded-proto` + `HOST_HEADER=x-forwarded-host` (with Nginx `Host $http_host; X-Forwarded-Host $http_host;`); derive cookie `secure` from HTTPS protocol / `ADMIN_COOKIE_SECURE`.

### P1 — High

- [x] **AW-05 `[SECURITY]` Plaintext Default Super Admin & Moderator Passwords Rendered Unconditionally on `/login`**
  - **Location:** `apps/admin-web/src/routes/login/+page.svelte:40, 67-71`
  - **Evidence:** Pre-fills `ops@neira.app` and displays `NeiraAdmin#2026!` / `NeiraMod#2026!` in production builds.
  - **Fix:** Remove default email value and gate dev hint strictly behind server-injected `isDev` (`NODE_ENV === 'development'`).

- [x] **AW-06 `[SECURITY]` Logout Only Deletes Browser Cookie (Does Not Revoke Admin JWT Server-Side)**
  - **Location:** `apps/admin-web/src/routes/logout/+page.server.ts:5-10`
  - **Fix:** Call `POST /api/v1/admin/auth/logout` (from `AR-04`) before deleting cookie.

- [x] **AW-07 `[SECURITY]` `videos/+page.server.ts` Allows `moderator` (Shadow-Restrict Only) to Restore Permanently Removed Videos**
  - **Location:** `apps/admin-web/src/routes/admin/videos/+page.server.ts:50-59`
  - **Evidence:** Only `action === 'REMOVE'` checks `VIDEOS_CONTENT_REMOVE`; `action === 'RESTORE'` falls into `else` checking `VIDEOS_CONTENT_SHADOW_RESTRICT`.
  - **Fix:** Require `VIDEOS_CONTENT_REMOVE` for restoring removed videos (both in `admin-web` and backend).

- [ ] **AW-08 `[BUG]` Moderation Queue `<video src="...master.m3u8">` Cannot Play in Chrome, Firefox, or Edge**
  - **Locations:** `apps/admin-web/src/routes/admin/moderation/+page.svelte:128-138`, `apps/admin-web/package.json`, `infra/docker/docker-compose.yml:178-184`
  - **Evidence:** Passes raw `.m3u8` to HTML5 `<video>` without `hls.js`; `admin-rbac` compose env omits `MINIO_PUBLIC_MEDIA_BASE_URL`; Nginx `/media/` emits no CORS headers for cross-origin `:4000` -> `:8080` playback.
  - **Fix:** Integrate `hls.js` (with Safari native HLS fallback), pass `MINIO_PUBLIC_MEDIA_BASE_URL` to `admin-rbac`, and configure appropriate CORS headers.

- [ ] **AW-09 `[BUG]` `/admin/rbac/menus` Fails `Promise.all` With 403 for Admins Without `RBAC_ROLE_READ`**
  - **Location:** `apps/admin-web/src/routes/admin/rbac/menus/+page.server.ts:13, 27-36`
  - **Fix:** Fix backend permission (`AR-08`) and gracefully fetch permissions only when `canWrite`.

- [ ] **AW-10 `[BUG]` WhatsApp Session ID Pattern Allows Uppercase Rejected by Backend**
  - **Location:** `apps/admin-web/src/routes/admin/whatsapp/+page.svelte:328`
  - **Evidence:** `pattern="[a-zA-Z0-9_-]+"` vs backend `regex(/^[a-z0-9-_]+$/)`.
  - **Fix:** Change input pattern to `[a-z0-9_-]+` and normalize lowercase on submit.

### P2 — Medium & P3 — Low

- [x] **AW-11 `[BUG]` Transient `/auth/me` Timeout or 503 Silently Destroys Admin Session Cookie** (`apps/admin-web/src/hooks.server.ts:40-49`). Only delete cookie on `401`/`403`.
- [x] **AW-12 `[BUG]` `admin-api.ts` & `whatsapp-api.ts` Throw `TypeError` on Non-Envelope Error Responses (`parsed.error.message`)** (`apps/admin-web/src/lib/server/admin-api.ts:83-89`, `whatsapp-api.ts:77-83`).
- [ ] **AW-13 `[BUG]` Audit CSV Export Has No `try/catch` & Downloads Upstream JSON Errors as `.csv` Files** (`apps/admin-web/src/routes/admin/audit-logs/export/+server.ts:16-31`).
- [ ] **AW-14 `[STUB]` Dashboard `/admin` Overview Displays Hardcoded Static Service Status Array (Zero Live Health Checks)** (`apps/admin-web/src/routes/admin/+page.server.ts:23-29`).
- [ ] **AW-15 `[BUG]` Dynamic Sidebar Drops Depth >= 3 Menus & Fails Active Highlight on Query-String Routes** (`apps/admin-web/src/lib/components/Sidebar.svelte:62, 73-89`).
- [ ] **AW-16 `[BUG]` Transcode Monitor Shows Enabled "Retry" Button on `COMPLETED` & `PROCESSING` Jobs** (`apps/admin-web/src/routes/admin/ops/transcoding/+page.svelte:94-105`).
- [ ] **AW-17 `[GAP]` Incomplete Admin CRUD, Missing Confirmation Dialogs, Missing Pagination, & Missing Empty States**:
  - `moderation/+page.svelte`: missing `IN_REVIEW` tab, `priority` filter, `severityPoints` & `suspendDurationHours` inputs, direct action UI.
  - `rbac/menus/+page.svelte`: cannot edit `label`, `routePath`, `iconKey`, `sectionGroup`, `parentId`, or `requiredPermissions` inline.
  - `rbac/roles/+page.svelte`: cannot edit role name/description, cannot deactivate/delete/reset staff accounts, single initial role only.
  - `places/+page.svelte` & `collections/+page.svelte`: cannot edit existing places/collections, no `coverUrl`, cannot view/remove collection videos, raw UUID entry only.
  - `videos/+page.svelte` & `users/+page.svelte`: no video player preview, no `?status=` filter, no manual strike form.
  - Zero delete/ban/logout confirmation dialogs; zero pagination across all 7 tables (silently truncated at 100–200 rows); missing empty states on 6 pages.
- [ ] **AW-18 `[STUB]` Zero Automated Tests (`package.json` Runs Fake `console.log('admin-web tests ok')`)** (`apps/admin-web/package.json:12`). Replace with Vitest unit tests for RBAC guards, API clients, and hooks.
- [ ] **AW-19 `[BUG]` `collections/+page.server.ts` Couples `/content/places` Into `Promise.all` Under `CURATION_COLLECTION_READ`** (`apps/admin-web/src/routes/admin/collections/+page.server.ts:26-35`).
- [ ] **AW-20 `[BUG]` (P3) Unvalidated `Number()` Form Conversions (`""` -> `0`, non-numeric -> `NaN`)** (`places/+page.server.ts:46-47`, `collections/+page.server.ts:59`).
- [ ] **AW-21 `[GAP]` (P3) Stale Dev Copy (`"Phase 4 — Live Dynamic RBAC..."`), Non-Idiomatic `$effect` Timer Cleanup in WhatsApp Page, & Truncated Audit JSON Diffs** (`admin/+page.svelte:10`, `whatsapp/+page.svelte:34-50`, `audit-logs/+page.svelte:100-111`).
- [x] **AW-22 `[GAP]` (P3) `vite.config.ts` Missing `envDir: '../..'` So Mode A `pnpm dev:admin-web` Ignores Root `.env`** (`apps/admin-web/vite.config.ts:5-7`).

---

## Section 8: `apps/mobile` (Flutter iOS & Android App)

### Mobile Feature Completeness Matrix

| Feature Area | Backend Status | Mobile Status | Key Blocking Issues |
| :--- | :---: | :---: | :--- |
| **Splash / Boot / Networking** | Ready (Nginx gap) | **Broken behind Nginx** | `/health/live` 404 on Nginx; 15m boot token never auto-renews; concurrent 401 refresh bug. |
| **Auth / Onboarding / CAPTCHA / OTP** | Ready (no Apple) | **Mostly Wired** | OTP resend reuses single-use CAPTCHA; missing DOB/interests/Apple Sign-In; `logout()` sends `null`. |
| **2FA (TOTP) & Passkeys** | Ready (bugs in CS) | **Wired (Soft Passkey)** | Passkey uses software key w/ zero biometric check yet sets `UV=true`; overwrites local key before verify. |
| **Contact Import (Find Friends)** | Ready | **Wired** | Matches backend byte-for-byte; hardcoded `+62`, 500-contact cap, cards don't open profiles. |
| **Vertical Feed & 3-Player Pool** | Ready | **Broken / Mock Startup** | Starts with 2 mock cards & never fetches `/feed/fyp`; recycled slots stay invisible; audio leaks on tab switch. |
| **Engagement (Like/Save/Comment/Share)** | Ready | **Stubbed / Local-Only** | Like/Bookmark/Comment-Like never call API; Share is `() {}`; Watch Telemetry dead code; fake demo comments retained. |
| **Creator Studio, FFmpeg & Upload** | Ready | **100% UI Stub** | Static text preview; Publish is a SnackBar; `camerawesome`/`pro_video_editor`/`FfmpegStudioComposer`/`VideoUploadService` unused. |
| **Duet / Stitch / Video Reply** | Ready | **Not Implemented** | `FfmpegRemixComposer` has 0 callers; Video Reply drops `replyCommentId`/`remixType`. |
| **Sounds Library & Detail** | Ready (SQL bug) | **100% Stub** | Wrong `videoId` passed as `soundId`; fake play toggle; static waveform; zero API calls. |
| **Search, Places & Neira Trails** | Ready (no Places search) | **Mostly Stub** | Search & Place Detail never call API (6 fake `#1..#6` boxes); Nearby hardcodes Banda GPS; Trails untappable. |
| **Direct Messaging & Notifications** | Ready (no FCM) | **100% Stub** | `DmSocketService.connect()` NEVER called; Inbox & Chat Room 100% hardcoded mock data; Drift DM cache unused. |
| **User Profile & Settings** | Partial | **Stub** | 4 utility buttons only; no avatar/bio/counts/tabs/edit/other-user profiles/block/report/sessions. |
| **Native Android/iOS & Branding** | N/A | **Broken Release** | Android release APK missing `INTERNET` permission; iOS missing all `NS*UsageDescription` plists; default Flutter icons. |

### P0 — Critical

- [x] **MOB-01 `[BUG]` Splash `/health/live` Fails Behind Nginx (`404`) -> App Permanently Reports "Gateway Offline"**
  - **Locations:** `apps/mobile/lib/features/splash/data/app_boot_service.dart:83-98`, `infra/docker/nginx/nginx.conf:57-60, 163-172`
  - **Fix:** Proxy `/health/live` to Gateway in `nginx.conf` (see `INF-01`).

- [x] **MOB-02 `[BUG]` Hardened Boot Token (`ngw_v2`) Expires After 15 Minutes With Zero Auto-Renewal, 403 Recovery, or Replay Cleanup**
  - **Locations:** `apps/mobile/lib/core/network/dio_client.dart:32-63`, `client_boot_token_store.dart:18-42`, `auth_refresh_interceptor.dart:79`
  - **Evidence:** After 14.5m (or after tapping "Continue" offline on splash), `activeToken` becomes `null` -> auth calls omit `X-Neira-*` headers -> `403 CLIENT_BOOT_TOKEN_REQUIRED`. On 401 retry after expiry, stale `X-Neira-Nonce` remains on `retryOptions.headers` -> `403 REPLAY_ATTACK_DETECTED`. No interceptor retries on `DEVICE_TOKEN_SUPERSEDED`.
  - **Fix:** Add single-flight boot-token refresh in `dio_client.dart`, always strip stale `X-Neira-*` headers before signing, and auto-re-attest once on 403 `CLIENT_BOOT_TOKEN_*`/`DEVICE_TOKEN_*`.

- [x] **MOB-03 `[BUG]` Switching Bottom Nav Tabs or Pushing Routes Never Pauses Feed Video Audio**
  - **Locations:** `apps/mobile/lib/core/router/app_router.dart:83-181`, `apps/mobile/lib/features/feed/presentation/feed_screen.dart:18-45`
  - **Evidence:** `StatefulShellRoute.indexedStack` keeps `FeedScreen` alive across all 5 tabs and pushed screens without pausing `VideoPlayerPoolManager`.
  - **Fix:** Track active feed route visibility and call `videoPlayerPoolProvider.pauseAll()` whenever `/feed` is obscured.

- [x] **MOB-04 `[BUG]` Home "For You" Feed Never Fetches Backend API on Startup (Launches Into 2 Non-Playable Mock Cards)**
  - **Locations:** `apps/mobile/lib/features/feed/presentation/feed_controller.dart:78-110`, `apps/mobile/lib/features/feed/presentation/feed_screen.dart:21-33`
  - **Evidence:** `build()` seeds `kNeiraFallbackShowcaseItems` (`hlsMasterUrl: null`), `initState` never calls `refresh()`, and tapping "For You" short-circuits because `items.isNotEmpty`.
  - **Fix:** Start empty, fetch `GET /api/v1/feed/fyp` on init, bind slot 0 to player pool when loaded, and show proper loading/empty/retry states.

- [x] **MOB-05 `[BUG]` Recycled `media_kit` Player Slots Remain Permanently Invisible (`opacity: 0.0`)**
  - **Locations:** `apps/mobile/lib/core/media/video_player_pool_manager.dart:161-173, 231-237`, `apps/mobile/lib/features/feed/presentation/widgets/feed_video_tile.dart:157-172`
  - **Evidence:** Recycling sets `firstFrameRendered.value = false`, which only flips back to `true` when `controller.rect` changes. When consecutive vertical videos share identical dimensions (`1080x1920`), `ValueNotifier<Rect?>` never notifies -> video surface stays invisible (`opacity: 0.0`) while audio plays!
  - **Fix:** Trigger `firstFrameRendered.value = true` on `controller.waitUntilFirstFrameRendered` per `open()` or first non-zero `player.stream.position` tick.

- [x] **MOB-06 `[BUG]` Feed Passes `video.id` Instead of `sound.id` to Sound Detail & Drops 11 Backend DTO Fields**
  - **Locations:** `apps/mobile/lib/features/feed/presentation/feed_screen.dart:95-100`, `apps/mobile/lib/features/feed/domain/video_feed_item.dart:73-99`
  - **Evidence:** Navigates to `/sounds/${item.id}` (video UUID!) and `VideoFeedItem.fromJson` ignores `sound.id`, `author.id`, `place.id/slug`, `mp4FallbackUrl`, `remixType`, `parentVideoId`, `allowComments`, `allowDuet`, `allowStitch`, `allowDownload`.
  - **Fix:** Parse all backend fields into `VideoFeedItem` and route using `item.soundId`.

- [x] **MOB-07 `[STUB]` Feed Like, Bookmark, & Share Never Call Backend APIs (`EngagementRepository` Unwired)**
  - **Locations:** `apps/mobile/lib/features/feed/presentation/feed_controller.dart:133-152`, `feed_video_tile.dart:302`, `engagement_repository.dart:160-177`
  - **Evidence:** Likes/Bookmarks mutate local state only (`toggleLike`/`toggleBookmark` have 0 callers); Share button is `onTap: () {}`.
  - **Fix:** Wire `EngagementRepository` with rollback on error and implement the Share Sheet (`POST /videos/:id/share`, DM share, copy deep link, OS share, download).

- [x] **MOB-08 `[STUB]` Creator Studio, FFmpeg Export, Video Upload, Duet/Stitch, & Video Reply Are Stubbed / Orphaned**
  - **Locations:** `apps/mobile/lib/features/creator_studio/presentation/creator_studio_screen.dart:36-82, 111-116, 253-264`, `ffmpeg_studio_composer.dart`, `ffmpeg_remix_composer.dart`, `video_upload_service.dart`, `comments_bottom_sheet.dart:207-214`
  - **Evidence:** Preview is static text (`'camerawesome + pro_video_editor + ffmpeg_kit'`); Publish only shows a SnackBar; Sound button hardcodes `'sound-banda-demo'`; Drafts button saves instead of opening drafts; `camerawesome`, `pro_video_editor`, `FfmpegStudioComposer`, `FfmpegRemixComposer`, and `VideoUploadService` have 0 callers; `VideoUploadService.uploadVideoFile` omits `soundId`/`placeId`/`remix*`/`allow*` fields.
  - **Fix:** Wire real camera/gallery capture, Sound Picker, Drafts Drawer, Place/Privacy settings, FFmpeg export/remix composers, and `VideoUploadService` progress pipeline.

- [x] **MOB-09 `[STUB]` `SoundDetailScreen`, `SearchScreen`, and `PlaceDetailScreen` Are 100% Mocked Stubs**
  - **Locations:** `apps/mobile/lib/features/sounds/presentation/sound_detail_screen.dart:1-124`, `features/discovery/presentation/search_screen.dart:1-130`, `features/discovery/presentation/place_detail_screen.dart:17-119`
  - **Evidence:** Zero API calls across all 3 screens: fake play button & static waveform on Sound Detail; Search only saves recent text to Drift and renders zero results (hardcoded trending chips, missing Places tab); Place Detail renders 6 untappable `#1..#6` boxes and `"Film Here"` ignores `placeId`.
  - **Fix:** Implement `SoundsRepository`, `DiscoveryRepository`, real audio preview, tabbed search results, and real place video grids opening scoped vertical playlists.

- [x] **MOB-10 `[BUG]` `DmSocketService.connect()` Never Called + `InboxScreen` & `ChatRoomScreen` Are 100% Hardcoded Mock Data** *(resolved in Sprint 3 for realtime WS + HTTP fallback + Drift cache + notifications; native `firebase_messaging` FCM/APNs push SDK remains pending Firebase project setup)*
  - **Locations:** `apps/mobile/lib/features/dm/data/dm_socket_service.dart:24-100`, `presentation/inbox_screen.dart:20-37, 125-174`, `presentation/chat_room_screen.dart:30-55, 78-129`
  - **Evidence:** `_socket` is permanently `null`, so sending a DM silently drops the event and leaves bubbles stuck at `sending` forever. Inbox & Chat Room render hardcoded mock conversations/notifications/messages, never call `/dm/*` or `/notifications/*`, never read/write Drift `CachedDmMessages`, and lack Start Chat, Accept Request, DM Privacy, Reactions, Images, and Push Notifications (`firebase_messaging` not installed).
  - **Fix:** Auto-connect `DmSocketService` on auth (reconnecting on JWT rotation), implement `DmRepository` & `NotificationsRepository`, wire Drift caching, and integrate FCM/APNs.

- [x] **MOB-11 `[STUB]` `ProfileScreen` Is a 4-Button Stub Missing Core Profile, Tabs, Edit, Social Graph, & Settings**
  - **Location:** `apps/mobile/lib/features/profile/presentation/profile_screen.dart:1-123`
  - **Evidence:** Doesn't render `avatarUrl`, bio, verified badge, follower/following/likes counts, Videos/Liked/Bookmarks/Reposts tabs, other users' profiles, Edit Profile, Follow/Block/Report, Data Saver toggle, or active device sessions. Also `cachedMediaBytes` (`line 93`) doesn't refresh after clearing cache, and Security/Contacts buttons are exposed to unauthenticated guests.
  - **Fix:** Implement full `ProfileRepository`, `ProfileScreen(username?)`, `EditProfileScreen`, and Settings/Sessions screens.

- [x] **MOB-12 `[BUG]` Android Release APK Lacks `INTERNET` Permission**
  - **Locations:** `apps/mobile/android/app/src/main/AndroidManifest.xml:1-46`, `android/app/src/debug/AndroidManifest.xml:6`
  - **Evidence:** `INTERNET` is declared only in `debug/` and `profile/` manifests — release APK/AAB builds fail every network request!
  - **Fix:** Add `<uses-permission android:name="android.permission.INTERNET"/>` to `main/AndroidManifest.xml`.

- [x] **MOB-13 `[GAP]` Missing Required Android Permissions, Release Loopback Cleartext Config, & iOS `NS*UsageDescription` Keys (iOS Crash)**
  - **Locations:** `apps/mobile/android/app/src/main/AndroidManifest.xml:1-46`, `apps/mobile/ios/Runner/Info.plist:1-72`
  - **Evidence:** Android lacks `CAMERA`, `RECORD_AUDIO`, `ACCESS_FINE_LOCATION`, `READ_MEDIA_VIDEO/IMAGES`, `POST_NOTIFICATIONS`, release `network_security_config.xml` (for `127.0.0.1` `LocalHlsCacheProxy`), and App Links intent filters. iOS `Info.plist` lacks `NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSLocationWhenInUseUsageDescription`, `GIDClientID`, and `CFBundleURLTypes` (iOS immediately crashes on permission access).
  - **Fix:** Add all Android permissions, loopback-only `network_security_config.xml`, App Links, and all iOS usage descriptions + Google/Apple OAuth plist keys.

### P1 — High

- [x] **MOB-14 `[BUG]` `AuthRefreshInterceptor` Runs N Sequential Refreshes on Concurrent 401s & Never Triggers Session-Expired Logout**
  - **Locations:** `apps/mobile/lib/core/network/auth_refresh_interceptor.dart:40-86`, `apps/mobile/lib/core/network/dio_client.dart:29, 64-78`
  - **Fix:** Skip refresh if `tokenStorage.getAccessToken()` already differs from the failed request's Bearer token; wire `onSessionExpired` to clear `authControllerProvider` and redirect to `/login`.

- [x] **MOB-15 `[BUG]` Emulator `10.0.2.2` vs Backend `localhost:8080` Origin Mismatch Breaks Returned Media & Upload URLs**
  - **Locations:** `apps/mobile/lib/core/config/env_config.dart:5-18`, `apps/core-social/src/common/storage.service.ts:24-26`, `apps/media-worker/src/transcoder/transcoder.pipeline.ts:55-57`
  - **Fix:** Return relative media/upload paths or rewrite dev `localhost` origin to match `EnvConfig.apiBaseUrl` host.

- [x] **MOB-16 `[GAP]` GoRouter Lacks Auth Redirect Guards & Deep Link Routes (`/@:username`, `/v/:id`, `/collections/:slug`, `/hashtags/:tag`)**
  - **Location:** `apps/mobile/lib/core/router/app_router.dart:25-132`
  - **Fix:** Add reactive `redirect` guard for protected routes and register deep link routes.

- [x] **MOB-17 `[STUB]` Drift SQLite Database (`CachedDmMessages`, `StudioDrafts` Read/Delete, `clearRecentSearches`) Unwired**
  - **Location:** `apps/mobile/lib/core/database/app_database.dart:39-53, 88-94, 115-128`
  - **Fix:** Wire Drift reads/writes into Chat Room, Creator Studio Drafts Drawer, and Search Screen.

- [x] **MOB-18 `[BUG]` Onboarding "Resend WhatsApp OTP" Fails With `CAPTCHA_REPLAYED`**
  - **Location:** `apps/mobile/lib/features/auth/presentation/onboarding_wizard_screen.dart:184-227`
  - **Evidence:** `_captchaController.resetAndRefresh()` is only called on error (`line 219`), not after successful OTP send, so resending re-submits the consumed single-use CAPTCHA token.
  - **Fix:** Refresh CAPTCHA after successful `_sendOtp()` or before resend.

- [ ] **MOB-19 `[SECURITY]` Passkey Asserts `User Verified` (`0x05`) Without Any Biometric/PIN Prompt & Overwrites Local Key Before Server Verify** *(partially resolved in Sprint 3: deferred post-verify key persistence via `prepareCredential`/`commitCredential`, multi-credential store + delete cleanup, explicit sign-in approval dialog, and accurate UI copy done; native `local_auth`/OS Credential Manager biometric prompt pending dependency installation)*
  - **Locations:** `apps/mobile/lib/features/security/data/passkey_crypto_service.dart:130-231`, `security_repository.dart:68-109`, `security_settings_screen.dart:494-496`
  - **Evidence:** Signs directly in software without `local_auth` / OS Credential Manager yet sets `UV=true`; overwrites the single local passkey slot before `/register/verify` succeeds; `deletePasskey` never removes local key; UI copy inaccurately claims *"hardware-backed ECDSA P-256"*.
  - **Fix:** Integrate OS Credential Manager / `local_auth` biometric gate, persist local key only after server verification (keyed by `credentialId`), clean up on delete, and fix copy.

- [ ] **MOB-20 `[GAP]` Missing Apple Sign-In (`PRD FR-AUTH-01`) & Incomplete Google Sign-In Native/2FA Wiring** *(partially resolved in Sprint 3: Google 2FA challenge flow wired across `AuthRepository`/`LoginScreen`/`OnboardingWizardScreen`; native `sign_in_with_apple` SDK + `/auth/apple` backend deferred)*
  - **Locations:** `apps/mobile/lib/features/auth/data/google_sign_in_service.dart:12-44`, `apps/mobile/ios/Runner/Info.plist`
  - **Fix:** Add `sign_in_with_apple` + backend `/auth/apple`, configure iOS Google URL scheme, and support 2FA challenge after Google sign-in.

- [x] **MOB-21 `[BUG]` `FeedTab.places` Calls `/feed/fyp` Instead of `/feed/places` + Tab Switch Leaks Stale Playback**
  - **Locations:** `apps/mobile/lib/features/feed/data/feed_repository.dart:19`, `feed_screen.dart:121-141`
  - **Fix:** Route `FeedTab.places` to `/feed/places`, jump `PageController` to 0 on tab switch, and reconcile the player pool.

- [x] **MOB-22 `[BUG]` Race Condition in `VideoPlayerPoolManager.ensureInitialized()` + Unwired `WatchTelemetryBuffer`**
  - **Locations:** `apps/mobile/lib/core/media/video_player_pool_manager.dart:138-178`, `features/engagement/data/engagement_repository.dart:100-153, 213-218`
  - **Evidence:** `_initialized = true` set before async init completes; `watchTelemetryBufferProvider` has 0 callers (no views or affinity signals ever sent).
  - **Fix:** Deduplicate init with `Future<void>? _initFuture`; record watch telemetry on swipe & flush on pause/dispose.

- [x] **MOB-23 `[SECURITY]` `LocalHlsCacheProxy` Loopback SSRF, Full-File RAM Buffering, Range Bugs, & Unwired Adaptive Network Policy**
  - **Location:** `apps/mobile/lib/core/media/local_hls_cache_proxy.dart:48-100, 182-189, 273-368`
  - **Evidence:** `?url=` allows arbitrary hosts (SSRF); buffers full files in RAM without concurrent request coalescing or lock around `LruDiskCache`; empty response crashes Range `clamp(0, -1)` and suffix ranges (`bytes=-500`) fail; `PlaybackPerformanceMonitor.setNetworkTier` & Data Saver `maxTargetHeightPx` are never wired to OS connectivity or HLS playlists.
  - **Fix:** Restrict `?url=` to allowed media origin(s), stream to temp files with atomic rename + in-flight deduplication, fix Range parsing, and wire connectivity/Data Saver policy.

- [x] **MOB-24 `[STUB]` Missing `FeedVideoTile` Controls, `PlacesScreen` Hardcoded GPS/Untappable Trails, `CommentsBottomSheet` Mock Data, & `FfmpegStudioComposer` Bugs** *(resolved in Sprint 3: interactive seek scrubber, tappable author/place/remix badges, Quick Action/Share sheet, playback error/retry overlay, live Comments with likes/replies/pin/delete/report & empty-name guard, `FfmpegStudioComposer` `drawtext` + silent-clip handling, tappable Curated Collections & configurable Nearby coordinates; native `geolocator` OS GPS package optional follow-up)*
  - **Locations:** `feed_video_tile.dart:263-465`, `places_screen.dart:31-33, 125-175`, `comments_bottom_sheet.dart:32-98, 149-150, 239-256`, `ffmpeg_studio_composer.dart:12-87`
  - **Evidence:**
    - `FeedVideoTile`: read-only progress bar (cannot seek), author avatar/place pill untappable, no Quick Action sheet (Report/Not Interested/Speed/Data Saver), no error/retry overlay, no remix attribution badge.
    - `PlacesScreen`: hardcodes Banda Neira GPS (`-4.5246, 129.8960`), `geolocator` missing, Curated Collections have no `onTap` or playlist screen.
    - `CommentsBottomSheet`: keeps 2 fake demo comments when real video has 0 comments, comment like is local-only, no replies/pin/delete/pagination, `c.authorDisplayName[0]` throws `RangeError` if empty.
    - `FfmpegStudioComposer`: ignores `project.overlayText` and crashes on videos without an audio stream.
  - **Fix:** Wire interactive scrubber/sheets, real GPS + collection playlist viewer, full comment APIs (removing demo stubs), and safe audio/text FFmpeg filter generation.

### P2 — Medium & P3 — Low

- [ ] **MOB-25 `[GAP]` Onboarding Missing Age-Gate DOB, Interest Tags, & Custom Avatar Upload (Ignores Google Avatar Photo)** *(partially resolved in Sprint 3: Google avatar photo preview & chip wired and `dateOfBirth` supported in `AuthRepository.register`; DOB picker UI & interest-tag picker deferred)* (`apps/mobile/lib/features/auth/presentation/onboarding_wizard_screen.dart:30-55, 621-722`).
- [x] **MOB-26 `[BUG]` `restoreSession()` Skips Refresh-Only Sessions; `logout()` Sends `{'refreshToken': null}` (400); Auth Calls Omit `deviceId`/`platform`; Passkey Short `identifier` 400** (`apps/mobile/lib/features/auth/data/auth_repository.dart:184-390`, `security_repository.dart:111-120`).
- [ ] **MOB-27 `[GAP]` Default Boilerplate App Branding (`neira_mobile`), White Native Splash Flash, Debug Release Signing (`build.gradle.kts`), & Unused SVGs/Packages** (`android/app/build.gradle.kts:18-33`, `launch_background.xml`, `LaunchScreen.storyboard`, `pubspec.yaml:30-63, 91-94`, `assets/icons/*.svg`).
- [ ] **MOB-28 `[GAP]` (P3) `ForgotPasswordScreen` Missing Resend OTP / Change Identifier; `ContactsRepository` Hardcodes `+62` & Caps at 500 Without Batching** (`forgot_password_screen.dart:195-240`, `contacts_repository.dart:92-144`).

---

## Section 9: Infrastructure, Nginx, Dockerfiles, Monitoring, Backups, Load Tests, CI & Docs

### P0 — Critical

- [x] **INF-01 `[BUG]` Nginx Does Not Route `/health/live` -> Breaks Mobile Splash Boot in Docker Mode B**
  - **Locations:** `infra/docker/nginx/nginx.conf:57-60, 163-172`, `apps/mobile/lib/features/splash/data/app_boot_service.dart:86`
  - **Fix:** Add `location = /health/live { set $gateway_upstream http://gateway:3000; proxy_pass $gateway_upstream; ... }` in `nginx.conf`.

- [x] **INF-02 `[SECURITY]` RabbitMQ `definitions.json` Hardcodes Plaintext Admin Password & `loopback_users.guest = false`**
  - **Locations:** `infra/docker/rabbitmq/definitions.json:3-8`, `infra/docker/rabbitmq/rabbitmq.conf:1-2`
  - **Evidence:** Changing `RABBITMQ_PASSWORD` in `.env` does not override `"password": "neira_dev_password"` in `definitions.json`; `loopback_users.guest = false` allows remote `guest` login.
  - **Fix:** Remove `users` block from `definitions.json` and remove `loopback_users.guest = false`.

- [x] **INF-03 `[SECURITY]` `docker-compose.yml` Exposes All Internal Services & Datastores to `0.0.0.0`, Unauthenticated Redis w/ No `--maxmemory`, & Empty DBs on Boot**
  - **Locations:** `infra/docker/docker-compose.yml:15-16, 32-34, 52-54, 76-78, 130-196, 233-234, 277-278`, `apps/{core-social,admin-rbac}/Dockerfile`
  - **Evidence:** Internal ports (`3001`, `3002`, `3003`, `5432`, `6379`, `5672`, `9000`) bind to `0.0.0.0`; Redis has `--maxmemory-policy allkeys-lru` without `--maxmemory` or `--requirepass`; `core-social` & `admin-rbac` Dockerfiles exclude schema/migrations/seed so `pnpm stack:up` boots against empty databases.
  - **Fix:** Bind dev ports strictly to `127.0.0.1` (override file for dev, internal-only in prod); configure Redis `--maxmemory` + `--requirepass`; include Drizzle migrations + seed in images with an init `db-migrate` service.

- [x] **INF-04 `[BUG]` Mode A Local Dev: None of the 5 NestJS Services, Drizzle Configs, or `verify-infra.mjs` Load `.env`**
  - **Locations:** `apps/{gateway,core-social,admin-rbac,whatsapp-service,media-worker}/package.json:7`, `apps/{core-social,admin-rbac}/drizzle.config.ts`, `scripts/verify-infra.mjs`
  - **Evidence:** Running `pnpm dev:*` ignores root `.env`, causing ephemeral `ADMIN_INTERNAL_API_KEY` mismatch (`401`) between `admin-web` and `gateway`, and ignoring emulator `10.0.2.2` URLs.
  - **Fix:** Pass `--env-file=../../.env` (Node 22 native) or import `dotenv/config` across all dev/drizzle/seed/infra scripts.

### P1 — High

- [ ] **INF-05 `[SECURITY]` Case-Sensitive Nginx `location /api/v1/admin/` Block Bypassable via `/api/v1/ADMIN/...` + No Edge Rate Limiting / TLS / CSP**
  - **Location:** `infra/docker/nginx/nginx.conf:43-55, 125-146`
  - **Evidence:** NestJS/Express routes are case-insensitive; `/api/v1/ADMIN/...` bypasses the `403` edge block. Both `403` blocks also lack `default_type application/json;`. Edge lacks `limit_req_zone`/`limit_conn_zone`, TLS block, active HSTS, and CSP.
  - **Fix:** Use `location ~* ^/api/v1/admin(/|$)` and `location ~* ^/metrics(/|$)` with `default_type application/json;`; add Nginx edge rate limits, TLS template, HSTS, and CSP.

- [ ] **INF-06 `[SECURITY]` All 6 Dockerfiles Run as `root`, Ignore `pnpm-lock.yaml` (`--no-frozen-lockfile`), Lack `HEALTHCHECK`, & Ship Dev Dependencies**
  - **Locations:** `apps/{gateway,core-social,admin-rbac,whatsapp-service,media-worker,admin-web}/Dockerfile`, `package.json`
  - **Evidence:** None copy `pnpm-lock.yaml`, root `package.json` lacks `"packageManager"`, all run as `root`, none define `HEALTHCHECK` (compose uses `condition: service_started`), and all 5 NestJS images ship full dev `node_modules`.
  - **Fix:** Pin `"packageManager": "pnpm@10.x.x"`, copy `pnpm-lock.yaml` + `--frozen-lockfile`, prune with `pnpm deploy --prod`, switch to `USER node`, and add `HEALTHCHECK` + `condition: service_healthy`.

- [ ] **INF-07 `[BUG]` `NODE_ENV=production` Fails Lazily on `gateway` Due to Blank `GATEWAY_TOKEN_SECRET` + Inconsistent Compose `NODE_ENV`**
  - **Location:** `infra/docker/docker-compose.yml:138, 179, 205, 222, 245, 271, 290`
  - **Fix:** Eagerly validate required production secrets in `bootstrap()` across all services and align compose `NODE_ENV` defaults.

- [ ] **INF-08 `[BUG]` PowerShell Backup & Restore Scripts Corrupt PostgreSQL Binary Dumps (`Set-Content -Encoding Byte`) + Backups Are Stubs for MinIO/Redis/WhatsApp**
  - **Locations:** `infra/scripts/backup-all.ps1:17, 21-27`, `restore-drill.ps1:33`, `backup-all.sh:17-21`, `restore-drill.sh:9-12`
  - **Evidence:** Piping `pg_dump -Fc` through PowerShell text pipeline corrupts binary `.dump` files (and `-Encoding Byte` throws on PS7+); MinIO "backup" only saves `ls -laR` text inventory (0 bytes of media backed up!); Redis `BGSAVE` isn't waited on or copied; `neira_wa_sessions` isn't backed up; `restore-drill` never tests an actual restore into a temp DB.
  - **Fix:** Dump inside container and `docker cp` out; mirror MinIO with `mc mirror`; copy Redis snapshot after `LASTSAVE` advances; archive `neira_wa_sessions`; restore into an ephemeral test DB in restore drills.

- [ ] **INF-09 `[BUG]` 2 of 4 `k6` Load Tests Hit Non-Existent `404` Endpoints & Wrong Payload Fields**
  - **Locations:** `infra/loadtest/k6/engagement-burst.js:37-47` (`/telemetry/watch` vs `/telemetry/watch-batch`; missing `completionRatio`), `infra/loadtest/k6/upload-transcode-storm.js:32-37` (`/videos/upload/init` vs `/videos/upload-init`; `sizeBytes` vs `fileSizeBytes`)
  - **Fix:** Align both k6 scripts with actual Gateway endpoints and contract DTOs.

- [ ] **INF-10 `[BUG]` `pnpm` Version Mismatch Across CI (`v9`), `README.md` (`>= 10`), and `pnpm-workspace.yaml` (v10 `onlyBuiltDependencies`)**
  - **Locations:** `.github/workflows/ci.yml:16-18`, `README.md:22`, `pnpm-workspace.yaml:10-11`, `package.json`
  - **Fix:** Pin `"packageManager"` in root `package.json` and align `ci.yml` to pnpm v10.

### P2 — Medium & P3 — Low

- [x] **INF-11 `[BUG]` Nginx `add_header` Inside `/media/` & `/assets/` Drops Inherited `server` Security Headers + Incomplete Header Stripping** (`infra/docker/nginx/nginx.conf:51-54, 75-158`). Re-declare headers and strip `X-Admin-Token` & `X-Admin-Actor-Id` across all external locations.
- [ ] **INF-12 `[BUG]` Unpinned `pgsty/minio:latest` / `mc:latest`, Duplicate ILM Rules on Re-Run, & No `media-worker` Tmpfs / Resource Caps** (`infra/docker/docker-compose.yml:69, 90, 104, 238-261`).
- [ ] **INF-13 `[GAP]` Prometheus Only Scrapes Gateway, Lacks `METRICS_SCRAPE_TOKEN` Auth, Lacks Alertmanager, & Suppresses Low-Traffic 5xx Alerts** (`infra/monitoring/prometheus.yml`, `alert-rules.yml:9`).
- [ ] **INF-14 `[GAP]` CI Workflow Omits Docker Builds, `--profile monitoring` Validation, ESLint, `pnpm audit`, & Least-Privilege `permissions:`** (`.github/workflows/ci.yml:1-65`).
- [ ] **INF-15 `[SECURITY]` `.gitignore` Excludes Neither `backups/` Nor Local `data/wa-sessions/` Live WhatsApp Keys** (`.gitignore:1-43`).
- [ ] **INF-16 `[GAP]` `.env.example` Missing 11 Active Variables (`ADMIN_INTERNAL_API_KEY`, `ORIGIN`, `METRICS_SCRAPE_TOKEN`, `WA_SESSIONS_DIR`, `ADMIN_SEED_*`, `PROMETHEUS_PORT`, `GRAFANA_*`, `ADMIN_DEV_PREVIEW`)** (`.env.example:1-86`).
- [ ] **INF-17 `[GAP]` (P3) `scripts/verify-infra.mjs` Does Not Verify Anonymous MinIO 403 Enforcement or Nginx `/health`** (`scripts/verify-infra.mjs:94-133`).
- [ ] **INF-18 `[BUG]` (P3) `README.md` & `docker-compose.yml` Stale Service Count ("4-Service" vs Actual 5 NestJS Services) & Missing Monitoring/Backup Docs** (`README.md:22, 83, 106, 144`, `docker-compose.yml:127`).

---

## Section 10: Prioritized Remediation Roadmap

### Sprint 1 — Emergency Runtime Crashes & Critical Security Blockers (P0) *(COMPLETED)*
- [x] Fix Nginx `/health/live` proxy (`INF-01` / `MOB-01`) and SvelteKit `ORIGIN` + `$http_host` forwarding (`AW-04`).
- [x] Fix `SoundsService.listSounds` SQL crash (`CS-06`), `AdminRedisService` missing `connect()` (`AR-01`), and `Gateway` `req.on('close')` media stream abort (`GW-06`).
- [x] Fix `media-worker` retry loop so failed attempt 1 retries instead of deadlocking videos in `PROCESSING` (`MW-01`, `CS-11`), plus `videoId` UUID path traversal + FFmpeg `-protocol_whitelist` (`MW-02`, `MW-03`).
- [x] Lock down all internal services (`core-social`, `whatsapp-service`) with internal auth + RBAC enforcement + audit logging (`GW-02`, `CS-09`, `WA-01`, `AW-01`), unbind internal ports from `0.0.0.0` (`INF-03`), and remove RabbitMQ hardcoded password from `definitions.json` (`INF-02`).
- [x] Eliminate all hardcoded production secrets with startup fail-fast (`PKG-01`, `CS-01`, `GW-04`, `AR-04`, `AW-03`, `MW-07`).
- [x] Patch critical auth/privacy flaws: `POST /2fa/setup` overwrite (`CS-03`), WebAuthn `rpIdHash`/`origin`/`UV`/`signCount` (`CS-04`), Google `aud`/2FA/unverified-email takeover (`CS-05`), public phone leaks (`CS-02`), `GET /videos/:id` & private media/DM asset auth (`CS-07`, `GW-01`), DM `acceptRequest` auth (`CS-08`), `admin-rbac` privilege escalation (`AR-02`, `AR-03`, `AW-07`), and `ADMIN_DEV_PREVIEW` prod guard (`AW-02`).
- [x] Add Android `INTERNET` permission + iOS `NS*UsageDescription` keys (`MOB-12`, `MOB-13`).

### Sprint 2 — Backend Reliability, Migrations & Real-Time Event Wiring (P1) *(COMPLETED)*
- [x] Generate committed Drizzle SQL migrations + seed scripts for `core-social` & `admin-rbac` and wire Docker `db-migrate` init container (`CS-10`, `AR-10`, `INF-03`).
- [x] Load root `.env` across all 5 NestJS services, Drizzle configs, `admin-web`, and `verify-infra.mjs` (`INF-04`, `AW-22`).
- [x] Wire `core-social` Redis Pub/Sub publishing (`video.ready`, `notification:new`, REST DM fanout) + RabbitMQ reconnect/retry + DLQ assertions (`CS-12`, `CS-13`, `AR-07`, `GW-07`, `MW-05`, `MW-06`).
- [x] Fix `whatsapp-service` session persistence, `OnModuleInit` auto-reconnect, socket leaks, reconnect backoff, unhandled rejections, and outbound anti-ban queue (`WA-02`..`WA-06`).
- [x] Fix OTP/CAPTCHA replay & purpose bugs (`CS-15`), 2FA brute-force/TOTP replay (`CS-14`), refresh rotation race (`CS-16`), counter write-behind data loss (`CS-17`), PostGIS `geography` index (`CS-18`), Block/Privacy enforcement (`CS-19`, `CS-20`), Moderation cache/restore/duplicate-resolve bugs (`CS-21`, `AR-05`, `AR-06`), and Gateway CORS/trust-proxy/upload-ticket/metrics hardening (`GW-03`, `GW-05`, `GW-08`..`GW-14`).

### Sprint 3 — Flutter Mobile Core Product Wiring (Replacing All Stubs) (P1) *(CORE COMPLETED)*
- [x] Fix mobile boot token auto-renewal & 403 recovery (`MOB-02`), concurrent 401 refresh (`MOB-14`), tab/route audio pause (`MOB-03`), startup `/feed/fyp` fetch (`MOB-04`), recycled `media_kit` slot visibility (`MOB-05`), `soundId` & full `VideoFeedItem` DTO parsing (`MOB-06`), `/feed/places` routing (`MOB-21`), and `LocalHlsCacheProxy` SSRF/RAM/Range fixes (`MOB-23`).
- [x] Wire real backend APIs across Engagement (Likes, Bookmarks, Share Sheet, Watch Telemetry, real Comments) (`MOB-07`, `MOB-22`, `MOB-24`).
- [x] Wire Creator Studio (`camerawesome`, local clip import, Sound Picker, Place Picker, Drafts Drawer, FFmpeg export, `VideoUploadService`, Duet/Stitch/Video-Reply) (`MOB-08`).
- [x] Replace stubs in `SoundDetailScreen`, `SearchScreen`, `PlaceDetailScreen`, `PlacesScreen` (configurable nearby + Neira Trails playlists), `InboxScreen`, `ChatRoomScreen` (auto-connect `DmSocketService` + Drift), and `ProfileScreen` (full profile + edit + other-user profiles + sessions) (`MOB-09`..`MOB-11`, `MOB-16`, `MOB-17`, `CS-23` mobile slice).
- [ ] Fix Onboarding CAPTCHA resend (`MOB-18` — done), add biometric/OS Passkey verification (`MOB-19` — post-verify persistence/cleanup/approval done; native `local_auth` pending), add Apple Sign-In (`MOB-20` — Google 2FA done; Apple SDK pending), and add DOB/interests (`MOB-25` — Google avatar photo done; DOB/interests UI pending).

### Sprint 4 — Admin Web Completeness, DevOps Hardening & Launch QA (P1–P2)
- [ ] Add `hls.js` moderation preview player (`AW-08`), remove plaintext `/login` creds (`AW-05`), add admin JWT revocation/logout (`AW-06`, `AR-04`), fix RBAC menus/cycles/KPIs (`AR-08`, `AR-09`, `AR-11`, `AR-12`, `AW-09`..`AW-16`), complete admin CRUD/confirmations/pagination (`AW-17`), and replace stubbed `admin-web` test script with Vitest (`AW-18`).
- [ ] Harden Dockerfiles (`--frozen-lockfile`, `USER node`, `pnpm deploy --prod`, `HEALTHCHECK`) (`INF-06`), Nginx case-insensitive blocks & edge rate limits (`INF-05`, `INF-11`), `.gitignore` (`INF-15`), `.env.example` (`INF-16`), PowerShell/shell real backup & restore scripts (`INF-08`), k6 load tests (`INF-09`), Prometheus/Grafana dead metrics & alerts (`GW-15`, `INF-13`), and CI workflow (`INF-10`, `INF-14`).
- [ ] Polish mobile native branding (Neira icons, dark splash, release signing, `minSdk = 24`) (`MOB-27`), DB indexes/partitioning (`CS-24`, `AR-15`), and For-You Redis ranking (`CS-22`).
