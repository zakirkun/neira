import type { NextFunction, Request, Response } from 'express';
import { INTERNAL_SERVICE_KEY_HEADER } from '@neira/common';

/**
 * Applies defense-in-depth HTTP security response headers on all API Gateway traffic
 * and strips untrusted caller-supplied internal identity headers.
 */
export function securityHeadersMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  // Never trust an external caller supplying internal microservice identity headers
  delete req.headers['x-user-id'];
  delete req.headers['x-admin-actor-id'];
  delete req.headers[INTERNAL_SERVICE_KEY_HEADER];

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.removeHeader('X-Powered-By');

  next();
}
