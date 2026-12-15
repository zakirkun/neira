import test from 'node:test';
import assert from 'node:assert/strict';
import { GatewayMetricsService, normalizeMetricsRoute } from './metrics.service';

test('normalizeMetricsRoute collapses UUIDs, numeric IDs, and media paths to prevent cardinality explosion', () => {
  assert.equal(
    normalizeMetricsRoute('/api/v1/videos/550e8400-e29b-41d4-a716-446655440000/like?foo=1'),
    '/api/v1/videos/:id/like',
  );
  assert.equal(normalizeMetricsRoute('/media/videos/abc/720p/seg_0001.m4s'), '/media/*');
  assert.equal(normalizeMetricsRoute('/assets/avatars/u1.webp'), '/assets/*');
  assert.equal(normalizeMetricsRoute('/api/v1/posts/42/comments'), '/api/v1/posts/:num/comments');
});

test('GatewayMetricsService renders valid Prometheus exposition text format', () => {
  const svc = new GatewayMetricsService();
  svc.recordHttpRequest('GET', '/api/v1/feed/fyp', 200, 42.5);
  svc.recordHttpRequest('POST', '/api/v1/videos/550e8400-e29b-41d4-a716-446655440000/like', 201, 18.2);
  svc.recordHttpRequest('GET', '/api/v1/feed/fyp', 500, 620.0);
  svc.recordRateLimitBlocked('media_download');
  svc.recordMediaProxy('media_hls', 206);

  const output = svc.renderPrometheusText();
  assert.ok(output.includes('neira_http_requests_total{method="GET",route="/api/v1/feed/fyp",status_class="2xx"} 1'));
  assert.ok(output.includes('neira_http_requests_total{method="GET",route="/api/v1/feed/fyp",status_class="5xx"} 1'));
  assert.ok(output.includes('neira_http_request_duration_ms_bucket{le="50"} 2'));
  assert.ok(output.includes('neira_http_request_duration_ms_bucket{le="+Inf"} 3'));
  assert.ok(output.includes('neira_rate_limit_blocked_total{tier="media_download"} 1'));
  assert.ok(output.includes('neira_media_proxy_requests_total{tier="media_hls",status="206"} 1'));
  assert.ok(output.includes('neira_process_resident_memory_bytes '));
});

test('GatewayMetricsService escapes label injection characters and caps cardinality', () => {
  const svc = new GatewayMetricsService();
  svc.recordHttpRequest('GET', '/api/v1/test"}\\ninjected', 404, 12);
  const rendered = svc.renderPrometheusText();
  assert.ok(!rendered.includes('route="/api/v1/test"}\ninjected"'));
  assert.ok(rendered.includes('route="/api/v1/test\\"}\\\\ninjected"'));

  for (let i = 0; i < 600; i += 1) {
    svc.recordHttpRequest('GET', `/api/v1/dynamic-${i}`, 404, 5);
  }
  const capped = svc.renderPrometheusText();
  assert.ok(capped.includes('route="/overflow"'));
});
