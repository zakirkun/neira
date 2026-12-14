import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.NEIRA_BASE_URL || 'http://localhost:8080';
const SAMPLE_HLS_PATH = __ENV.NEIRA_SAMPLE_HLS_PATH || '';

export const options = {
  stages: [
    { duration: '30s', target: 50 },
    { duration: '1m', target: 150 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{endpoint:feed_fyp}': ['p(95)<250'],
    'http_req_duration{endpoint:places_featured}': ['p(95)<250'],
  },
};

export default function () {
  const feedRes = http.get(`${BASE_URL}/api/v1/feed/fyp?limit=15`, {
    tags: { endpoint: 'feed_fyp' },
  });
  check(feedRes, {
    'feed status 200': (r) => r.status === 200,
    'feed envelope success': (r) => r.json('success') === true,
  });

  const placesRes = http.get(`${BASE_URL}/api/v1/places/featured`, {
    tags: { endpoint: 'places_featured' },
  });
  check(placesRes, {
    'places status 200': (r) => r.status === 200,
  });

  // Optionally stress Gateway HLS proxy + Nginx edge cache when sample manifest path is provided
  if (SAMPLE_HLS_PATH) {
    const hlsRes = http.get(`${BASE_URL}${SAMPLE_HLS_PATH}`, {
      tags: { endpoint: 'media_hls' },
    });
    check(hlsRes, {
      'hls proxy status 200/206': (r) => r.status === 200 || r.status === 206,
      'never direct minio': (r) => !String(r.headers['Server'] || '').toLowerCase().includes('minio'),
    });
  }

  sleep(0.5);
}
