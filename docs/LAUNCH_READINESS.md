# Neira Platform — Phase 5 Launch Readiness & Security Audit Report

## 1. Security Hardening Verification

| Control Area | Implementation | Automated Verification |
| :--- | :--- | :--- |
| **Zero Direct MinIO Passthrough** | All MinIO buckets (`neira-raw`, `neira-media`, `neira-assets`) are private (`mc anonymous set none`). Nginx `/media/*` & `/assets/*` cache strictly in front of `gateway-service` (`:3000`). | `apps/gateway/src/media/media-proxy.service.test.ts`, `apps/gateway/src/security/security-audit.test.ts` |
| **Path Traversal & Multi-Range DoS** | `sanitizeMediaObjectKey` blocks `../`, encoded `%2e%2e`, backslashes, null bytes, and disallowed bucket prefixes; `validateSingleByteRange` blocks multi-range byte DoS. | `apps/gateway/src/security/security-audit.test.ts` |
| **Upload Ticket Integrity & Size Bounds** | HMAC-SHA256 upload tickets enforce expiry and `maxSizeBytes` before streaming to `neira-raw`. | `packages/common/src/media/media-ticket.util.test.ts`, `apps/gateway/src/security/security-audit.test.ts` |
| **Header Spoofing & Security Headers** | Nginx strips `X-User-Id`, `X-Admin-Internal-Key`, and `X-Admin-Actor-Id` at the edge and blocks public access to `/api/v1/admin/*` and `/metrics`; Gateway `securityHeadersMiddleware` sets `nosniff`, `DENY`, `Referrer-Policy`, and `CORP`. | `apps/gateway/src/security/security-audit.test.ts` |
| **Anti-Crawler Boot Token & CAPTCHA** | Splash boot issues UA-bound `X-Neira-Client-Token`; `ClientBootTokenGuard` blocks crawlers; self-hosted PNG CAPTCHA enforces single-use replay protection & purpose scoping on Register, Login, and Forgot Password. | `packages/common/src/security/client-boot-token.util.test.ts`, `apps/gateway/src/auth/client-boot-token.guard.test.ts`, `apps/core-social/src/auth/captcha.service.test.ts` |
| **2FA (TOTP) & WebAuthn Passkeys** | RFC 6238 TOTP secrets encrypted with AES-256-GCM at rest + 8 hashed one-time backup codes; WebAuthn dual-algorithm (`ES256` & `Ed25519`) verification with monotonic `signCount` anti-cloning checks. | `apps/core-social/src/auth/totp.util.test.ts`, `apps/core-social/src/auth/passkey.util.test.ts`, `apps/mobile/test/passkey_crypto_service_test.dart` |
| **Dynamic RBAC & Audit Compliance** | Server-side `AdminRbacGuard` independently validates Admin JWT & Redis-cached permission set (rejecting `alg:none`, forged secrets, and privilege escalation with `401`/`403`); CSV export neutralizes spreadsheet formula injection. | `apps/admin-rbac/src/rbac/admin-auth.guard.test.ts`, `apps/admin-rbac/src/security/rbac-bypass.test.ts` |
| **DM Privacy Enforcement** | Blocks, `NONE` privacy, non-mutual `MUTUALS` message-request isolation, and self-DM rejection enforced server-side. | `apps/core-social/src/security/dm-and-auth-security.test.ts` |

---

## 2. Performance Hardening & Observability

- **Mobile Playback Engine (`apps/mobile`):**
  - Strict 3-player recycled `media_kit` pool + `150ms` fling debounce + 250MB LRU disk cache (`LocalHlsCacheProxy`).
  - `PlaybackPerformanceMonitor` tracks live p50/p95 swipe-to-first-frame (`TTFF <= 300ms` SLO), dynamically scales prefetch segments across `Wi-Fi -> 4G -> 3G -> Offline`, and hooks `didHaveMemoryPressure` to evict inactive player slots and Flutter's image cache.
  - User-accessible **Clear Video Cache** control exposed in Profile.
- **Nginx Edge Caching Proxy (`infra/docker/nginx/nginx.conf`):**
  - 2GB `proxy_cache` (`neira_media_cache`) with `proxy_cache_lock on` and `gzip` enabled for `.m3u8` manifests and JSON payloads while maintaining Gateway Media Proxy rate limits on cache misses.
- **Prometheus & Grafana Monitoring (`infra/monitoring/`):**
  - Gateway exports `/metrics` (request counters, latency histogram buckets, media proxy tier metrics, rate-limit block counters, RSS memory, uptime).
  - Pre-provisioned Grafana dashboard (`neira-ops-overview.json`) and Prometheus SLO alert rules (`alert-rules.yml`: `5xx > 1%`, `p95 > 500ms`, `RSS > 512MB`).
  - Boot monitoring stack with: `docker compose -f infra/docker/docker-compose.yml --profile monitoring up -d`.

---

## 3. Load Testing (`k6`) & Disaster Recovery Drills

- **Load Tests (`infra/loadtest/k6/`):**
  - `feed-and-hls.js`: FYP feed + Featured Places + HLS edge proxy (`p95 < 250ms`, errors `< 1%`).
  - `engagement-burst.js`: Like & Watch Telemetry write-behind bursts (`p95 < 300ms`).
  - `dm-websocket-storm.js`: Concurrent Socket.IO `/ws` DM connections (`p95 < 300ms`).
  - `upload-transcode-storm.js`: Parallel raw upload proxy stress against horizontally scaled `media-worker` replicas.
- **Backup & Restore Drills (`infra/scripts/`):**
  - Backup: `infra/scripts/backup-all.ps1` (Windows) / `infra/scripts/backup-all.sh` (Linux/macOS) — dumps `neira_social` & `neira_admin` (`pg_dump -Fc`), triggers Redis `BGSAVE`, records MinIO private bucket inventory, and writes `SHA256SUMS.txt`.
  - Non-destructive Restore Verification Drill: `infra/scripts/restore-drill.ps1` / `infra/scripts/restore-drill.sh` — verifies SHA-256 checksums and validates dump integrity via `pg_restore --list`.

---

## 4. Production Beta Launch Checklist

- [ ] Replace all `*_SECRET` and `TOTP_ENCRYPTION_KEY` values in `.env` with 256-bit cryptographically random secrets.
- [ ] Configure TLS termination (Let's Encrypt / Cloudflare / ALB) and uncomment HSTS header in `infra/docker/nginx/nginx.conf`.
- [ ] Set `METRICS_SCRAPE_TOKEN` and restrict port `9090`/`3005` to internal VPN / Ops subnet.
- [ ] Run `pnpm --filter @neira/core-social exec drizzle-kit push`, `pnpm --filter @neira/admin-rbac exec drizzle-kit push`, and `pnpm --filter @neira/admin-rbac db:seed` (rotate default admin seed passwords immediately!).
- [ ] Configure `GOOGLE_CLIENT_IDS` in `.env` and `--dart-define=NEIRA_GOOGLE_SERVER_CLIENT_ID=...` for release Flutter builds.
- [ ] Link dedicated WhatsApp OTP sender number via `/admin/whatsapp` QR pairing.
- [ ] Run `k6` suite against staging and verify zero SLO alerts in Grafana (`:3005`).
- [ ] Execute `backup-all` + `restore-drill` and store off-site encrypted snapshots.
