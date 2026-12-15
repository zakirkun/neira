import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export interface LoadRootEnvOptions {
  startDir?: string;
  maxDepth?: number;
  override?: boolean;
}

export function parseEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const line = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        value = value
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\r')
          .replace(/\\t/g, '\t')
          .replace(/\\"/g, '"')
          .replace(/\\\\/g, '\\');
      }
    } else {
      const hashIdx = value.indexOf(' #');
      if (hashIdx >= 0) {
        value = value.slice(0, hashIdx).trim();
      }
    }

    result[key] = value;
  }
  return result;
}

/**
 * Loads the nearest monorepo `.env` file without clobbering existing environment variables.
 * Skipped when `NEIRA_SKIP_DOTENV=true` or in production unless `.env` exists locally.
 */
export function loadRootEnv(options: LoadRootEnvOptions = {}): string | null {
  if (process.env.NEIRA_SKIP_DOTENV === 'true') {
    return null;
  }

  let current = path.resolve(options.startDir ?? process.cwd());
  const maxDepth = options.maxDepth ?? 4;

  for (let depth = 0; depth <= maxDepth; depth += 1) {
    const candidate = path.join(current, '.env');
    if (existsSync(candidate)) {
      const parsed = parseEnvContent(readFileSync(candidate, 'utf8'));
      for (const [key, value] of Object.entries(parsed)) {
        if (options.override || process.env[key] === undefined || process.env[key] === '') {
          process.env[key] = value;
        }
      }
      return candidate;
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return null;
}
