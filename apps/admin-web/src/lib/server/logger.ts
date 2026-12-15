import { createWriteStream, existsSync, mkdirSync, type WriteStream } from 'node:fs';
import path from 'node:path';

export type AdminLogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_NUMERIC: Record<AdminLogLevel, number> = {
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
};

const SENSITIVE_KEYS = new Set([
  'authorization',
  'cookie',
  'x-neira-client-token',
  'x-admin-token',
  'x-admin-internal-key',
  'x-internal-service-key',
  'password',
  'newpassword',
  'refreshtoken',
  'accesstoken',
  'idtoken',
  'otp',
  'totpsecret',
  'backupcodes',
  'phone',
]);

const openStreams = new Map<string, WriteStream>();
let exitHookRegistered = false;

function findMonorepoRoot(startDir = process.cwd(), maxDepth = 6): string | null {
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

export function resolveAdminLogDir(overrideDir?: string): string {
  const configured = (overrideDir ?? process.env.LOG_DIR ?? '').trim();
  if (configured) {
    if (path.isAbsolute(configured)) return configured;
    const root = findMonorepoRoot();
    return path.resolve(root ?? process.cwd(), configured);
  }
  const root = findMonorepoRoot();
  return root ? path.join(root, 'logs') : path.resolve(process.cwd(), 'logs');
}

function shouldWriteLogFiles(override?: boolean): boolean {
  if (override !== undefined) return override;
  const flag = (process.env.LOG_TO_FILE ?? '').trim().toLowerCase();
  if (flag === 'false' || flag === '0') return false;
  if (flag === 'true' || flag === '1') return true;
  return (
    process.env.NODE_ENV !== 'test' &&
    process.env.VITEST !== 'true' &&
    !process.execArgv.includes('--test')
  );
}

function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== 'object') return value;
  if (value instanceof Error) {
    return { type: value.name, message: value.message, stack: value.stack };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, depth + 1));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactObject(v, depth + 1);
    }
  }
  return out;
}

function getOrCreateStream(filePath: string): WriteStream {
  const existing = openStreams.get(filePath);
  if (existing && !existing.destroyed && !existing.writableEnded) {
    return existing;
  }
  mkdirSync(path.dirname(filePath), { recursive: true });
  const stream = createWriteStream(filePath, { flags: 'a', encoding: 'utf8' });
  stream.on('error', () => {
    // Do not crash SSR server on log disk errors
  });
  openStreams.set(filePath, stream);

  if (!exitHookRegistered) {
    exitHookRegistered = true;
    process.once('beforeExit', () => {
      closeAdminLogStreams();
    });
  }
  return stream;
}

export function closeAdminLogStreams(): void {
  for (const stream of openStreams.values()) {
    try {
      if (!stream.destroyed && !stream.writableEnded) {
        stream.end();
      }
    } catch {
      // Ignore shutdown stream close errors
    }
  }
  openStreams.clear();
}

export interface AdminLogOptions {
  logDir?: string;
  logToFile?: boolean;
}

export function writeAdminLog(
  level: AdminLogLevel,
  msg: string,
  fields: Record<string, unknown> = {},
  options: AdminLogOptions = {},
): void {
  const minLevel =
    (process.env.LOG_LEVEL as AdminLogLevel | undefined) ??
    (process.env.NODE_ENV === 'production' ? 'info' : 'debug');
  const minNum = LEVEL_NUMERIC[minLevel] ?? LEVEL_NUMERIC.info;
  const levelNum = LEVEL_NUMERIC[level];
  if (levelNum < minNum) return;

  const redacted = redactObject(fields) as Record<string, unknown>;
  const line =
    JSON.stringify({
      level: levelNum,
      time: new Date().toISOString(),
      service: 'admin-web',
      ...redacted,
      msg,
    }) + '\n';

  if (level === 'error') {
    process.stderr.write(line);
  } else {
    process.stdout.write(line);
  }

  if (!shouldWriteLogFiles(options.logToFile)) return;

  const logDir = resolveAdminLogDir(options.logDir);
  getOrCreateStream(path.join(logDir, 'admin-web.log')).write(line);
  getOrCreateStream(path.join(logDir, 'combined.log')).write(line);
  if (level === 'error') {
    getOrCreateStream(path.join(logDir, 'error.log')).write(line);
  }
}

export const adminLogger = {
  debug: (msg: string, fields?: Record<string, unknown>) => writeAdminLog('debug', msg, fields),
  info: (msg: string, fields?: Record<string, unknown>) => writeAdminLog('info', msg, fields),
  warn: (msg: string, fields?: Record<string, unknown>) => writeAdminLog('warn', msg, fields),
  error: (msg: string, fields?: Record<string, unknown>) => writeAdminLog('error', msg, fields),
};
