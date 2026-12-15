import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  closeServiceLogStreams,
  createNestLoggerAdapter,
  createServiceLogger,
  getServiceLogPaths,
  resolveLogDir,
} from './pino';

test('resolveLogDir resolves repo root logs/ by default and honors LOG_DIR override', () => {
  const prev = process.env.LOG_DIR;
  try {
    delete process.env.LOG_DIR;
    const defaultDir = resolveLogDir();
    assert.equal(path.basename(defaultDir), 'logs');

    const customDir = path.join(os.tmpdir(), 'neira-custom-logs');
    assert.equal(resolveLogDir(customDir), customDir);
  } finally {
    if (prev === undefined) delete process.env.LOG_DIR;
    else process.env.LOG_DIR = prev;
  }
});

test('createServiceLogger writes redacted .log entries to service, combined, and error files', async () => {
  const tempLogDir = await fs.mkdtemp(path.join(os.tmpdir(), 'neira-logs-test-'));
  try {
    const logger = createServiceLogger('gateway-service', {
      logDir: tempLogDir,
      logToFile: true,
      level: 'debug',
      disableCache: true,
    });
    const nestLogger = createNestLoggerAdapter(logger);

    logger.info({ password: 'super-secret-password', port: 3000 }, 'Gateway listening');
    nestLogger.warn('Rate limit approaching', 'RateLimitGuard');
    logger.error({ errCode: 'E_UPSTREAM', refreshToken: 'tok-secret' }, 'Upstream failed');

    // Allow async WriteStreams to flush to disk
    await new Promise((resolve) => setTimeout(resolve, 60));
    closeServiceLogStreams();
    await new Promise((resolve) => setTimeout(resolve, 30));

    const { serviceLogPath, combinedLogPath, errorLogPath } = getServiceLogPaths(
      'gateway-service',
      tempLogDir,
    );

    const serviceLog = await fs.readFile(serviceLogPath, 'utf8');
    const combinedLog = await fs.readFile(combinedLogPath, 'utf8');
    const errorLog = await fs.readFile(errorLogPath, 'utf8');

    assert.match(serviceLog, /Gateway listening/);
    assert.match(serviceLog, /Rate limit approaching/);
    assert.match(serviceLog, /Upstream failed/);
    assert.match(serviceLog, /\[REDACTED\]/);
    assert.equal(serviceLog.includes('super-secret-password'), false);
    assert.equal(serviceLog.includes('tok-secret'), false);

    assert.match(combinedLog, /"service":"gateway-service"/);
    assert.match(combinedLog, /Gateway listening/);
    assert.match(combinedLog, /Upstream failed/);

    assert.match(errorLog, /Upstream failed/);
    assert.equal(errorLog.includes('Gateway listening'), false);
  } finally {
    closeServiceLogStreams();
    await fs.rm(tempLogDir, { recursive: true, force: true });
  }
});
