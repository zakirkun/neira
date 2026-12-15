#!/usr/bin/env node
/**
 * NestJS dev runner (replaces `tsx watch`).
 *
 * Why: tsx/esbuild does NOT emit `emitDecoratorMetadata` (`design:paramtypes`),
 * so NestJS cannot resolve constructor dependencies by class type at runtime.
 * This runner compiles with real `tsc --watch` (preserving full decorator metadata)
 * and cleanly (re)starts `node dist/main.js` after every zero-error compile pass,
 * loading the monorepo root `.env` file when present.
 *
 * Usage (from an app directory): node ../../scripts/dev-nest.mjs [entry=dist/main.js]
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = process.cwd();
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = process.argv[2] ?? 'dist/main.js';
const envFile = path.join(repoRoot, '.env');

const require = createRequire(path.join(appDir, 'package.json'));
const tscBin = require.resolve('typescript/bin/tsc');

const children = new Set();
let app = null;
let restartQueued = false;

function track(child) {
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}

function spawnApp() {
  const nodeArgs = ['--enable-source-maps'];
  if (existsSync(envFile)) nodeArgs.push(`--env-file-if-exists=${envFile}`);
  nodeArgs.push(entry);
  console.log(`[dev-nest] starting: node ${nodeArgs.join(' ')}`);
  const child = track(
    spawn(process.execPath, nodeArgs, {
      cwd: appDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        LOG_DIR: process.env.LOG_DIR || path.join(repoRoot, 'logs'),
        LOG_TO_FILE: process.env.LOG_TO_FILE || 'true',
      },
    }),
  );
  app = child;
  child.on('exit', (code) => {
    if (app === child) app = null;
    if (restartQueued) {
      restartQueued = false;
      spawnApp();
      return;
    }
    if (code !== null && code !== 0) {
      console.error(
        `[dev-nest] app exited with code ${code}; waiting for next successful compile...`,
      );
    }
  });
}

function restartApp() {
  if (!app) {
    spawnApp();
    return;
  }
  restartQueued = true;
  console.log('[dev-nest] restarting app after clean compile...');
  try {
    app.kill('SIGTERM');
  } catch {
    app = null;
    restartQueued = false;
    spawnApp();
  }
}

const tsc = track(
  spawn(process.execPath, [tscBin, '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'], {
    cwd: appDir,
    stdio: ['ignore', 'pipe', 'inherit'],
  }),
);

let stdoutBuf = '';
tsc.stdout.setEncoding('utf8');
tsc.stdout.on('data', (chunk) => {
  process.stdout.write(chunk);
  stdoutBuf += chunk;
  const lines = stdoutBuf.split(/\r?\n/);
  stdoutBuf = lines.pop() ?? '';
  for (const line of lines) {
    if (/Watching for file changes/i.test(line)) {
      if (/Found 0 errors/i.test(line)) {
        restartApp();
      } else {
        console.error(
          '[dev-nest] compile errors — fix them and the app will (re)start automatically.',
        );
      }
    }
  }
});

tsc.on('exit', (code) => {
  console.error(`[dev-nest] tsc exited (${code}); shutting down.`);
  shutdown(code ?? 1);
});

function shutdown(code = 0) {
  restartQueued = false;
  for (const child of children) {
    try {
      child.kill('SIGTERM');
    } catch {
      /* ignore */
    }
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
