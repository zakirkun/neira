# Neira Phase 5 — `k6` Load & Stress Testing Suite

Run these scripts against staging or a local Docker stack (`pnpm stack:up`) with [k6](https://k6.io) installed:

| Script | Scenario | Primary SLO Target |
| :--- | :--- | :--- |
| `feed-and-hls.js` | FYP feed pagination + Featured Places + Gateway HLS proxy | `p95 < 250ms`, error rate `< 1%` |
| `engagement-burst.js` | Viral video Like + Watch Telemetry write-behind bursts | `p95 < 300ms`, zero DB lock errors |
| `dm-websocket-storm.js` | Concurrent Socket.IO `/ws` DM connections | Connect `p95 < 300ms`, `> 99%` upgrade |
| `upload-transcode-storm.js` | Parallel upload ticket init + streaming Gateway upload proxy | Rate limit enforced (`10/min/user`), `p95 < 1.5s` |

## Example Commands

```powershell
# 1. Feed & Gateway HLS Proxy
k6 run -e NEIRA_BASE_URL=http://localhost:8080 infra/loadtest/k6/feed-and-hls.js

# 2. Like & Watch Telemetry Burst
k6 run -e NEIRA_BASE_URL=http://localhost:8080 -e NEIRA_ACCESS_TOKEN=<jwt> infra/loadtest/k6/engagement-burst.js

# 3. Socket.IO DM Concurrency Storm
k6 run -e NEIRA_WS_URL=ws://localhost:8080 -e NEIRA_ACCESS_TOKEN=<jwt> infra/loadtest/k6/dm-websocket-storm.js

# 4. Scaled Media Worker Upload Storm
docker compose -f infra/docker/docker-compose.yml --profile apps up -d --scale media-worker=3
k6 run -e NEIRA_BASE_URL=http://localhost:8080 -e NEIRA_ACCESS_TOKEN=<jwt> infra/loadtest/k6/upload-transcode-storm.js
```
