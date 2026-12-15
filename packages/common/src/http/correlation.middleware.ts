import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

export const CORRELATION_ID_HEADER = 'x-request-id';

export interface RequestWithCorrelation extends Request {
  correlationId?: string;
}

const SAFE_CORRELATION_ID = /^[A-Za-z0-9._:-]{1,64}$/;

export function correlationIdMiddleware(
  req: RequestWithCorrelation,
  res: Response,
  next: NextFunction,
): void {
  const incoming = req.header(CORRELATION_ID_HEADER)?.trim();
  const correlationId =
    incoming && SAFE_CORRELATION_ID.test(incoming) ? incoming : `req_${randomUUID()}`;
  req.correlationId = correlationId;
  res.setHeader(CORRELATION_ID_HEADER, correlationId);
  next();
}
