import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';
import { GatewayMetricsService } from './metrics.service';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: GatewayMetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const startNs = process.hrtime.bigint();
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    return next.handle().pipe(
      tap({
        next: () => {
          const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
          this.metrics.recordHttpRequest(req.method, req.originalUrl || req.url, res.statusCode, durationMs);
        },
        error: (err: { getStatus?: () => number }) => {
          const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
          const status = typeof err?.getStatus === 'function' ? err.getStatus() : 500;
          this.metrics.recordHttpRequest(req.method, req.originalUrl || req.url, status, durationMs);
        },
      }),
    );
  }
}
