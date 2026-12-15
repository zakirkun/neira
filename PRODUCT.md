# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

- **Global Short-Form Video Viewers ("Explorers"):** Everyday mobile users on Android and iOS (including mid-range hardware and variable 3G/4G networks) watching, searching, saving, commenting on, and sharing vertical short-form videos with friends.
- **Short-Form Video Creators ("Storytellers"):** Mobile creators capturing multi-segment vertical clips, editing with filters/text/audio mixing, reusing sounds, creating Duets/Stitches/Video Replies, and publishing reliably even over unstable mobile connections.
- **Internal Operations Staff (Secondary Surface — `apps/admin-web`):** Trust & Safety moderators, content curators, media operations engineers, and super admins managing reports, strikes, curated collections, FFmpeg transcode jobs, WhatsApp OTP sessions, and dynamic RBAC roles/menus on desktop web.

## Product Purpose

Neira is a full-stack vertical short-form video social platform (Flutter adaptive mobile app for Android & iOS + SvelteKit internal operations dashboard backed by NestJS microservices) built to deliver instantaneous, zero-jank video playback, expressive on-device creation and remixing, real-time 1-on-1 direct messaging, hardened account/device security, and self-service operational governance.

Success means:
- Preloaded vertical swipes start playing smoothly without black frames, audio bleed, or decoder OOM crashes—even on mid-range Android devices and constrained mobile networks.
- Creators can capture, edit, draft offline, remix, and publish reliably with transparent processing status.
- Onboarding and account security feel fast yet resilient against abuse (WhatsApp OTP, Google Sign-In, contact matching, anti-bot CAPTCHA, per-device cryptographic gateway tokens, 2FA TOTP, and Passkeys).
- Operations teams configure roles, permissions, and sidebar menus dynamically from the database without waiting for developer deployments.

## Positioning

A global short-form vertical video platform engineered for **low-latency, resilient playback on everyday mobile hardware and variable networks** (recycled 3-player `media_kit` pool + loopback 250MB LRU CMAF/HLS cache proxy + ThumbHash instant first-frame painting), paired with **private media streaming behind a rate-limited, per-device attested API Gateway**, **WhatsApp-native OTP and contact-graph onboarding**, and **database-driven dynamic RBAC operations**. **Neira** (inspired by Banda Neira) serves purely as the brand name for a global audience rather than scoping content or users to a single region.

## Operating Context

- **Primary Mobile Surfaces (`apps/mobile`):**
  - Cold-start Splash boot sequence (network health probe, hardened per-device `ngw_v2` gateway token attestation, saved session restoration).
  - Onboarding wizard (Phone + anti-bot CAPTCHA + WhatsApp OTP → Name, `@username` & avatar → Password → Contact import & friend discovery → Feed) plus Login, Google Sign-In, Forgot Password, 2FA TOTP, and Passkeys.
  - Full-screen vertical feeds (`For You`, `Following`, `Places`), engagement (likes, 2-level nested comments, bookmark collections, sharing), Sounds library & audio reuse, unified search, Creator Studio (capture, FFmpeg editing, offline Drift drafts, Duet/Stitch/Video Reply), real-time 1-on-1 Direct Messaging with inline video sharing, Activity Inbox, and Profile/Security settings.
- **Internal Operations Surface (`apps/admin-web`, desktop web at `:4000`):**
  - Dynamic RBAC-filtered sidebar and route/action guards across Operations Overview, Moderation Queue, Users & Strikes, Videos & Sounds, Places & Curated Collections, Transcode Jobs Monitor, WhatsApp Baileys Session/QR Manager, Dynamic Roles/Menus Builder, and Audit Logs.
- **Real-World Environments:** Fluctuating 3G/4G/5G/Wi-Fi connections, mid-range Android and iOS devices, bilingual Indonesian (`id`) and English (`en`) users, and single-handed thumb-first vertical mobile consumption.

## Capabilities and Constraints

- **Playback & Media Constraints:**
  - Strict **3-player recycled `media_kit` pool** (`N-1`, `N`, `N+1`) and **250MB LRU loopback HLS cache proxy** with Data Saver cap (`480p`) and memory-pressure eviction.
  - All MinIO buckets (`neira-raw`, `neira-media`, `neira-assets`) are strictly private behind `gateway-service` media/upload proxies with tiered Redis rate limits—never direct MinIO passthrough.
  - FFmpeg CMAF/fMP4 2-second HLS ABR ladder (`360p`/`480p`/`720p`/`1080p`), WebP poster/preview, ThumbHash, and original sound extraction (max `180s`, `300MB` upload).
- **Security & Identity Constraints:**
  - Zero hardcoded gateway signing secrets; strictly 1 active unique `ngw_v2` token per device with per-device HKDF key isolation, Ed25519 Proof-of-Possession headers, and single-use anti-replay nonces.
  - Self-hosted PNG CAPTCHA on Register, Login, and Forgot Password; WhatsApp OTP via Baileys (`whatsapp-service`); 2FA TOTP + backup codes and Passkeys.
  - Dynamic RBAC permissions (`module:resource:action`) enforced server-side on every admin route and form action.
- **Platform & Operational Constraints:**
  - Adaptive mobile experience in Flutter honoring both iOS and Android conventions; SvelteKit 5 internal dashboard for operations.
  - Bilingual Bahasa Indonesia and English support across mobile and admin interfaces.
  - Centralized runtime logging into root `logs/*.log`.
- **Current Implementation Gaps & Explicitly Open Decisions:**
  - Several mobile product screens beyond Auth, Onboarding, Security, and Contacts still rely on partial/mocked UI awaiting full wiring to existing backend APIs (tracked in `AUDIT.md`).
  - Formal i18n localization bundles (Flutter ARB / SvelteKit i18n) are not yet wired—currently English strings exist in code and must support bilingual `id`/`en` expansion.
  - Apple Sign-In, push notification delivery (FCM/APNs), and real device GPS location permissions are still open for implementation.
  - Live streaming, virtual gifting, creator monetization, group DMs, and ML two-tower recommendations are explicitly out of scope for v1 (post-MVP Phase 6+).

## Brand Commitments

- **Name:** **Neira** (internal ops dashboard: **Neira Ops**).
- **Scope of Name:** "Neira" (from Banda Neira) is strictly the **brand name** for a global short-form video platform; future product copy, onboarding, sample content, and discovery flows should address a global audience rather than framing the app as a single-region travel product.

## Evidence on Hand

- **Brand & Visual Assets:**
  - `apps/mobile/assets/images/neira_logo.jpg`
  - `apps/mobile/assets/images/illustration_splash_hero.jpg`
  - `apps/mobile/assets/images/illustration_contacts_friends.jpg`
  - `apps/mobile/assets/images/illustration_security_shield.jpg`
  - `apps/mobile/assets/icons/neira_mark.svg`, `ic_passkey.svg`, `ic_shield_2fa.svg`
- **Documentation & Technical Specifications:**
  - `docs/PRD.md`, `docs/ERD.md`, `docs/FLOW.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/DOCS.md`, `docs/LAUNCH_READINESS.md`, `AUDIT.md`, `README.md`
- **Implemented Codebases:**
  - Mobile app (`apps/mobile`), Internal Admin Dashboard (`apps/admin-web`), and 5 NestJS backend services (`apps/gateway`, `apps/core-social`, `apps/admin-rbac`, `apps/media-worker`, `apps/whatsapp-service`).
- **Absences Future Work Must Not Fabricate:**
  - No real user testimonials, creator follower counts, press quotes, customer logos, app store ratings, or production traffic benchmarks exist yet. Do not invent social proof or fake launch metrics.

## Product Principles

1. **Instant, Resilient Playback First:** Never sacrifice startup speed, frame smoothness, or low-end device/3G resilience for heavy decorative chrome or unbudgeted media loads.
2. **Respect Each Platform's Native Habits:** Adapt navigation, gestures, feedback, sheets, and controls to iOS and Android conventions on mobile while keeping desktop ops fast, dense, and keyboard-efficient.
3. **Security Without Friction:** Enforce strong anti-abuse, cryptographic device attestation, and 2FA/Passkey safeguards transparently in the background so legitimate users move quickly from splash to feed.
4. **Global Clarity in Two Languages:** Keep copy, labels, error messages, and layout geometry crisp and resilient across both Bahasa Indonesia and English without truncating or overflowing.
5. **Governable by Design:** Every operational permission, menu branch, moderation action, and media boundary must remain enforceable server-side and auditable without hardcoding policy into UI chrome.

## Accessibility & Inclusion

- **Standard:** **WCAG 2.1 AA** across both the Flutter mobile app and SvelteKit internal admin dashboard (color contrast, semantic labels/roles, screen-reader announcements, focus order, keyboard navigation on web).
- **Dynamic Scaling & Touch Ergonomics:** Support OS dynamic font scaling without clipped text or broken layouts; maintain minimum **44pt (iOS) / 48dp (Android)** interactive touch targets.
- **Language Inclusion:** Design layouts and microcopy to work cleanly in both **Bahasa Indonesia** and **English** (allowing for longer Indonesian phrasing).
- **Device & Network Inclusion:** Preserve smooth UX on mid-range Android hardware and variable 3G/4G connections via adaptive bitrate playback, ThumbHash placeholders, offline drafts/caching, and Data Saver (`480p`) mode.
