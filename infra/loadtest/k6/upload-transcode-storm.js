import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.NEIRA_BASE_URL || 'http://localhost:8080';
const ACCESS_TOKEN = __ENV.NEIRA_ACCESS_TOKEN || '';

// Synthetic 64KB payload to benchmark Gateway streaming upload proxy & rate limits
const SYNTHETIC_MP4 = new Uint8Array(64 * 1024).fill(0x20);

export const options = {
  vus: 10,
  duration: '45s',
  thresholds: {
    http_req_duration: ['p(95)<1500'],
  },
};

export default function () {
  if (!ACCESS_TOKEN) {
    const health = http.get(`${BASE_URL}/health`);
    check(health, { 'nginx healthy': (r) => r.status === 200 });
    sleep(1);
    return;
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${ACCESS_TOKEN}`,
  };

  const initRes = http.post(
    `${BASE_URL}/api/v1/videos/upload-init`,
    JSON.stringify({
      caption: `k6 clip vu=${__VU} iter=${__ITER}`,
      fileExtension: 'mp4',
      contentType: 'video/mp4',
      fileSizeBytes: SYNTHETIC_MP4.byteLength,
    }),
    { headers, tags: { endpoint: 'upload_init' } },
  );

  check(initRes, {
    'upload init 200/201/429': (r) => [200, 201, 429].includes(r.status),
  });

  if (initRes.status === 200 || initRes.status === 201) {
    const uploadUrl = initRes.json('data.uploadUrl');
    if (uploadUrl) {
      const putRes = http.put(uploadUrl, SYNTHETIC_MP4.buffer, {
        headers: { 'Content-Type': 'video/mp4' },
        tags: { endpoint: 'upload_proxy_stream' },
      });
      check(putRes, {
        'upload proxy stream 200/201/429': (r) => [200, 201, 429].includes(r.status),
      });
    }
  }

  sleep(2);
}
