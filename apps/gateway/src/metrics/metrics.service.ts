import { Injectable } from '@nestjs/common';

const LATENCY_BUCKETS_MS = [25, 50, 100, 250, 500, 1000, 2500] as const;
const MAX_HTTP_METRIC_SERIES = 500;

const UUID_REGEX =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const NUMERIC_SEGMENT_REGEX = /\/\d+(?=\/|$)/g;

export function escapePrometheusLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n');
}

export function normalizeMetricsRoute(rawUrl: string): string {
  const pathOnly = (rawUrl.split('?')[0] ?? '/').replace(/[\r\n]/g, '');
  if (pathOnly.startsWith('/media/')) return '/media/*';
  if (pathOnly.startsWith('/assets/')) return '/assets/*';
  return pathOnly
    .replace(UUID_REGEX, ':id')
    .replace(NUMERIC_SEGMENT_REGEX, '/:num')
    .slice(0, 96);
}

@Injectable()
export class GatewayMetricsService {
  private readonly httpRequests = new Map<string, number>();
  private readonly latencyBuckets = new Map<number, number>(
    LATENCY_BUCKETS_MS.map((b) => [b, 0]),
  );
  private latencyCount = 0;
  private latencySumMs = 0;
  private readonly rateLimitBlocked = new Map<string, number>();
  private readonly mediaProxyRequests = new Map<string, number>();

  recordHttpRequest(method: string, rawUrl: string, statusCode: number, durationMs: number): void {
    const safeMethod = method.toUpperCase().replace(/[^A-Z]/g, '') || 'UNKNOWN';
    let route = normalizeMetricsRoute(rawUrl);
    const statusClass = `${Math.floor(statusCode / 100)}xx`;
    let key = `${safeMethod}|${route}|${statusClass}`;
    if (!this.httpRequests.has(key) && this.httpRequests.size >= MAX_HTTP_METRIC_SERIES) {
      route = '/overflow';
      key = `${safeMethod}|${route}|${statusClass}`;
    }
    this.httpRequests.set(key, (this.httpRequests.get(key) ?? 0) + 1);

    this.latencyCount += 1;
    this.latencySumMs += Math.max(durationMs, 0);
    for (const bound of LATENCY_BUCKETS_MS) {
      if (durationMs <= bound) {
        this.latencyBuckets.set(bound, (this.latencyBuckets.get(bound) ?? 0) + 1);
      }
    }
  }

  recordRateLimitBlocked(tier: string): void {
    const safeTier = tier.slice(0, 48);
    this.rateLimitBlocked.set(safeTier, (this.rateLimitBlocked.get(safeTier) ?? 0) + 1);
  }

  recordMediaProxy(tier: string, statusCode: number): void {
    const key = `${tier.slice(0, 48)}|${statusCode}`;
    this.mediaProxyRequests.set(key, (this.mediaProxyRequests.get(key) ?? 0) + 1);
  }

  renderPrometheusText(): string {
    const lines: string[] = [];

    lines.push('# HELP neira_http_requests_total Total HTTP requests handled by gateway-service');
    lines.push('# TYPE neira_http_requests_total counter');
    for (const [key, count] of this.httpRequests.entries()) {
      const [method, route, statusClass] = key.split('|');
      lines.push(
        `neira_http_requests_total{method="${escapePrometheusLabel(method)}",route="${escapePrometheusLabel(route)}",status_class="${escapePrometheusLabel(statusClass)}"} ${count}`,
      );
    }

    lines.push('# HELP neira_http_request_duration_ms HTTP request duration histogram in milliseconds');
    lines.push('# TYPE neira_http_request_duration_ms histogram');
    for (const bound of LATENCY_BUCKETS_MS) {
      lines.push(
        `neira_http_request_duration_ms_bucket{le="${bound}"} ${this.latencyBuckets.get(bound) ?? 0}`,
      );
    }
    lines.push(`neira_http_request_duration_ms_bucket{le="+Inf"} ${this.latencyCount}`);
    lines.push(`neira_http_request_duration_ms_sum ${this.latencySumMs.toFixed(2)}`);
    lines.push(`neira_http_request_duration_ms_count ${this.latencyCount}`);

    lines.push('# HELP neira_rate_limit_blocked_total Requests blocked by Redis rate limiting');
    lines.push('# TYPE neira_rate_limit_blocked_total counter');
    for (const [tier, count] of this.rateLimitBlocked.entries()) {
      lines.push(`neira_rate_limit_blocked_total{tier="${escapePrometheusLabel(tier)}"} ${count}`);
    }

    lines.push('# HELP neira_media_proxy_requests_total Media proxy requests by tier and status');
    lines.push('# TYPE neira_media_proxy_requests_total counter');
    for (const [key, count] of this.mediaProxyRequests.entries()) {
      const [tier, status] = key.split('|');
      lines.push(
        `neira_media_proxy_requests_total{tier="${escapePrometheusLabel(tier)}",status="${escapePrometheusLabel(status)}"} ${count}`,
      );
    }

    const mem = process.memoryUsage();
    lines.push('# HELP neira_process_resident_memory_bytes Gateway RSS memory usage in bytes');
    lines.push('# TYPE neira_process_resident_memory_bytes gauge');
    lines.push(`neira_process_resident_memory_bytes ${mem.rss}`);

    lines.push('# HELP neira_process_uptime_seconds Gateway process uptime in seconds');
    lines.push('# TYPE neira_process_uptime_seconds gauge');
    lines.push(`neira_process_uptime_seconds ${Math.floor(process.uptime())}`);

    return `${lines.join('\n')}\n`;
  }
}
