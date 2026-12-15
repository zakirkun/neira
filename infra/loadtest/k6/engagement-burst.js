import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.NEIRA_BASE_URL || 'http://localhost:8080';
const ACCESS_TOKEN = __ENV.NEIRA_ACCESS_TOKEN || '';
const VIDEO_ID = __ENV.NEIRA_TARGET_VIDEO_ID || '00000000-0000-0000-0000-000000000001';

export const options = {
  scenarios: {
    viral_like_and_telemetry_burst: {
      executor: 'ramping-arrival-rate',
      startRate: 20,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 200,
      stages: [
        { duration: '20s', target: 80 },
        { duration: '40s', target: 200 },
        { duration: '20s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<300'],
  },
};

export default function () {
  const headers = {
    'Content-Type': 'application/json',
    ...(ACCESS_TOKEN ? { Authorization: `Bearer ${ACCESS_TOKEN}` } : {}),
  };

  // Watch telemetry batch ingestion (Redis write-behind counters)
  const telemetryRes = http.post(
    `${BASE_URL}/api/v1/telemetry/watch-batch`,
    JSON.stringify({
      events: [
        {
          videoId: VIDEO_ID,
          watchDurationMs: 11200,
          completionRatio: 0.93,
          didLoop: true,
          didSkipFast: false,
          sourceFeed: 'FOR_YOU',
        },
      ],
    }),
    { headers, tags: { endpoint: 'telemetry_watch_batch' } },
  );
  check(telemetryRes, {
    'telemetry accepted (200/202/401)': (r) => [200, 201, 202, 401].includes(r.status),
  });

  if (ACCESS_TOKEN) {
    const likeRes = http.post(`${BASE_URL}/api/v1/videos/${VIDEO_ID}/like`, null, {
      headers,
      tags: { endpoint: 'video_like' },
    });
    check(likeRes, {
      'like status 200/201/429': (r) => [200, 201, 429].includes(r.status),
    });
  }

  sleep(0.2);
}
