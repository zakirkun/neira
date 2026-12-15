import pino, { type Logger } from 'pino';
import type { ServiceName } from '@neira/contracts';

export function createServiceLogger(service: ServiceName): Logger {
  return pino({
    name: service,
    level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-neira-client-token"]',
        'req.headers["x-admin-token"]',
        'req.headers["x-admin-internal-key"]',
        'req.headers["x-internal-service-key"]',
        'password',
        '*.password',
        'newPassword',
        '*.newPassword',
        'refreshToken',
        '*.refreshToken',
        'accessToken',
        '*.accessToken',
        'idToken',
        '*.idToken',
        'otp',
        '*.otp',
        'totpSecret',
        '*.totpSecret',
        'backupCodes',
        '*.backupCodes',
        'phone',
        '*.phone',
      ],
      censor: '[REDACTED]',
    },
  });
}
