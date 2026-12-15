import { createWriteStream, existsSync, mkdirSync, type WriteStream } from 'node:fs';
import path from 'node:path';
import type { LoggerService } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import pino, { type DestinationStream, type Logger } from 'pino';
import type { ServiceName } from '@neira/contracts';
import type { RequestWithCorrelation } from '../http/correlation.middleware';

export interface ServiceLoggerOptions {
  logDir?: string;
  logToFile?: boolean;
  level?: string;
  disableCache?: boolean;
}

const REDACT_PATHS = [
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
];

const cachedLoggers = new Map<string, Logger>();
const openStreams = new Map<string, WriteStream>();
let exitHookRegistered = false;

export function findMonorepoRoot(startDir = process.cwd(), maxDepth = 6): string | null {
  let current = path.resolve(startDir);
  for (let depth = 0; depth <= maxDepth; depth += 1) {
    if (existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

/**
 * Resolves the single centralized `logs/` directory across monorepo apps and Docker containers.
 */
export function resolveLogDir(overrideDir?: string): string {
  const configured = (overrideDir ?? process.env.LOG_DIR ?? '').trim();
  if (configured) {
    if (path.isAbsolute(configured)) {
      return configured;
    }
    const root = findMonorepoRoot();
    return path.resolve(root ?? process.cwd(), configured);
  }

  const root = findMonorepoRoot();
  if (root) {
    return path.join(root, 'logs');
  }
  return path.resolve(process.cwd(), 'logs');
}

export function shouldEnableFileLogging(override?: boolean): boolean {
  if (override !== undefined) return override;
  const flag = (process.env.LOG_TO_FILE ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  const isTestRunner =
    process.env.NODE_ENV === 'test' ||
    process.env.NODE_TEST_CONTEXT !== undefined ||
    process.execArgv.includes('--test') ||
    process.env.VITEST === 'true';
  return !isTestRunner;
}

function getOrCreateLogStream(filePath: string): WriteStream {
  const existing = openStreams.get(filePath);
  if (existing && !existing.destroyed && !existing.writableEnded) {
    return existing;
  }
  mkdirSync(path.dirname(filePath), { recursive: true });
  const stream = createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });
  stream.on('error', () => {
    // Prevent disk/permission failures from crashing the service
  });
  openStreams.set(filePath, stream);

  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.once('beforeExit', () => {
      closeServiceLogStreams();
    });
  }
  return stream;
}

export function closeServiceLogStreams(): void {
  for (const stream of openStreams.values()) {
    try {
      if (!stream.destroyed && !stream.writableEnded) {
        stream.end();
      }
    } catch {
      // Ignore close errors during shutdown
    }
  }
  openStreams.clear();
  cachedLoggers.clear();
}

export function getServiceLogPaths(
  service: ServiceName,
  overrideDir?: string,
): {
  logDir: string;
  serviceLogPath: string;
  combinedLogPath: string;
  errorLogPath: string;
} {
  const logDir = resolveLogDir(overrideDir);
  return {
    logDir,
    serviceLogPath: path.join(logDir, `${service}.log`),
    combinedLogPath: path.join(logDir, 'combined.log'),
    errorLogPath: path.join(logDir, 'error.log'),
  };
}

export function createServiceLogger(
  service: ServiceName,
  options: ServiceLoggerOptions = {},
): Logger {
  const useCache =
    !options.disableCache &&
    options.logDir === undefined &&
    options.logToFile === undefined &&
    options.level === undefined;

  if (useCache) {
    const cached = cachedLoggers.get(service);
    if (cached) return cached;
  }

  const level =
    options.level ??
    process.env.LOG_LEVEL ??
    (process.env.NODE_ENV === 'production' ? 'info' : 'debug');

  const pinoOptions: pino.LoggerOptions = {
    name: service,
    level,
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
  };

  let logger: Logger;
  if (shouldEnableFileLogging(options.logToFile)) {
    const { serviceLogPath, combinedLogPath, errorLogPath } = getServiceLogPaths(
      service,
      options.logDir,
    );

    const streams: Array<{ level?: pino.Level; stream: DestinationStream }> = [
      { level: 'trace', stream: process.stdout },
      { level: 'trace', stream: getOrCreateLogStream(serviceLogPath) },
      { level: 'trace', stream: getOrCreateLogStream(combinedLogPath) },
      { level: 'error', stream: getOrCreateLogStream(errorLogPath) },
    ];
    logger = pino(pinoOptions, pino.multistream(streams));
  } else {
    logger = pino(pinoOptions);
  }

  if (useCache) {
    cachedLoggers.set(service, logger);
  }

  return logger;
}

/**
 * Adapts a centralized Pino service logger to NestJS's LoggerService interface so
 * framework bootstrap, route explorer, and exception logs also flow into `logs/*.log`.
 */
export function createNestLoggerAdapter(logger: Logger): LoggerService {
  const formatMsg = (message: unknown): string =>
    typeof message === 'string' ? message : JSON.stringify(message);

  const extractContext = (params: unknown[]): { context?: string; extra?: unknown[] } => {
    if (params.length === 0) return {};
    const last = params[params.length - 1];
    if (typeof last === 'string') {
      return {
        context: last,
        extra: params.length > 1 ? params.slice(0, -1) : undefined,
      };
    }
    return { extra: params };
  };

  return {
    log(message: unknown, ...optionalParams: unknown[]) {
      const { context, extra } = extractContext(optionalParams);
      logger.info({ nestContext: context, ...(extra?.length ? { extra } : {}) }, formatMsg(message));
    },
    error(message: unknown, ...optionalParams: unknown[]) {
      const { context, extra } = extractContext(optionalParams);
      const stack = typeof optionalParams[0] === 'string' && optionalParams.length >= 2
        ? optionalParams[0]
        : undefined;
      logger.error(
        {
          nestContext: context,
          ...(stack ? { stack } : {}),
          ...(extra?.length && !stack ? { extra } : {}),
        },
        formatMsg(message),
      );
    },
    warn(message: unknown, ...optionalParams: unknown[]) {
      const { context, extra } = extractContext(optionalParams);
      logger.warn({ nestContext: context, ...(extra?.length ? { extra } : {}) }, formatMsg(message));
    },
    debug(message: unknown, ...optionalParams: unknown[]) {
      const { context, extra } = extractContext(optionalParams);
      logger.debug({ nestContext: context, ...(extra?.length ? { extra } : {}) }, formatMsg(message));
    },
    verbose(message: unknown, ...optionalParams: unknown[]) {
      const { context, extra } = extractContext(optionalParams);
      logger.trace({ nestContext: context, ...(extra?.length ? { extra } : {}) }, formatMsg(message));
    },
    fatal(message: unknown, ...optionalParams: unknown[]) {
      const { context, extra } = extractContext(optionalParams);
      logger.fatal({ nestContext: context, ...(extra?.length ? { extra } : {}) }, formatMsg(message));
    },
  };
}

/**
 * Lightweight HTTP access logger middleware that records every completed request into
 * the service's centralized `.log` stream (redacted, structured, with correlation ID & latency).
 */
export function createHttpLoggingMiddleware(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startNs = process.hrtime.bigint();
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      const pathOnly = (req.originalUrl || req.url || '/').split('?')[0] ?? '/';
      // Avoid flooding logs with high-frequency Prometheus scrapes or liveness probes
      if (pathOnly === '/health/live' || pathOnly === '/metrics') {
        return;
      }
      const statusCode = res.statusCode;
      const requestId = (req as RequestWithCorrelation).correlationId;
      const entry = {
        requestId,
        method: req.method,
        path: pathOnly,
        statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
        ip: req.ip,
      };

      if (statusCode >= 500) {
        logger.error(entry, 'HTTP request failed');
      } else if (statusCode >= 400) {
        logger.warn(entry, 'HTTP request rejected');
      } else {
        logger.info(entry, 'HTTP request completed');
      }
    });
    next();
  };
}
