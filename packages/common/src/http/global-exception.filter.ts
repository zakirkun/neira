import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import type { ApiErrorResponse } from '@neira/contracts';
import type { RequestWithCorrelation } from './correlation.middleware';
import type { Logger } from 'pino';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<RequestWithCorrelation>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'An unexpected error occurred';

    if (exception instanceof HttpException) {
      const response = exception.getResponse();
      if (typeof response === 'string') {
        message = response;
        code = HttpStatus[status] ?? 'HTTP_ERROR';
      } else if (typeof response === 'object' && response !== null) {
        const record = response as Record<string, unknown>;
        message =
          Array.isArray(record.message)
            ? record.message.join('; ')
            : typeof record.message === 'string'
              ? record.message
              : exception.message;
        code = typeof record.code === 'string' ? record.code : HttpStatus[status] ?? 'HTTP_ERROR';
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        { err: exception, correlationId: req.correlationId, path: req.url },
        'Unhandled exception',
      );
    }

    const body: ApiErrorResponse = {
      success: false,
      error: { code, message },
      meta: {
        requestId: req.correlationId ?? 'unknown',
        timestamp: new Date().toISOString(),
      },
    };

    if (res.headersSent) {
      res.end();
      return;
    }

    res.status(status).json(body);
  }
}
