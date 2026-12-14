import pino, { type Logger } from 'pino';
import type { ServiceName } from '@neira/contracts';

export function createServiceLogger(service: ServiceName): Logger {
  return pino({
    name: service,
    level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie', 'password', 'refreshToken'],
      censor: '[REDACTED]',
    },
  });
}
