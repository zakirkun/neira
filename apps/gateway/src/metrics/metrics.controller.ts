import { timingSafeEqual } from 'node:crypto';
import { Controller, Get, Header, Headers, UnauthorizedException } from '@nestjs/common';
import { Public, SkipGlobalRateLimit } from '../auth/auth.decorators';
import { GatewayMetricsService } from './metrics.service';

@Public()
@SkipGlobalRateLimit()
@Controller('metrics')
export class MetricsController {
  constructor(private readonly metrics: GatewayMetricsService) {}

  @Get()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  getMetrics(@Headers('authorization') authHeader: string | undefined): string {
    const requiredToken = process.env.METRICS_SCRAPE_TOKEN?.trim();
    if (!requiredToken && process.env.NODE_ENV === 'production') {
      throw new UnauthorizedException({
        code: 'METRICS_UNAUTHORIZED',
        message: 'METRICS_SCRAPE_TOKEN must be configured in production',
      });
    }

    if (requiredToken) {
      const expected = Buffer.from(`Bearer ${requiredToken}`, 'utf8');
      const provided = Buffer.from(authHeader ?? '', 'utf8');
      if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        throw new UnauthorizedException({
          code: 'METRICS_UNAUTHORIZED',
          message: 'Valid scrape bearer token required',
        });
      }
    }
    return this.metrics.renderPrometheusText();
  }
}
