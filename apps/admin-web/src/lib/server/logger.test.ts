import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { closeAdminLogStreams, writeAdminLog } from './logger';

describe('admin-web centralized file logger', () => {
  it('writes redacted JSON lines to admin-web.log, combined.log, and error.log', async () => {
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'neira-admin-web-logs-'));
    try {
      writeAdminLog(
        'info',
        'Admin request completed',
        { path: '/admin/moderation', password: 'secret-value', status: 200 },
        { logDir: tempDir, logToFile: true },
      );
      writeAdminLog(
        'error',
        'Gateway call failed',
        { path: '/admin/users', status: 502 },
        { logDir: tempDir, logToFile: true },
      );

      await new Promise((resolve) => setTimeout(resolve, 60));
      closeAdminLogStreams();
      await new Promise((resolve) => setTimeout(resolve, 30));

      const serviceLog = await fs.readFile(path.join(tempDir, 'admin-web.log'), 'utf8');
      const combinedLog = await fs.readFile(path.join(tempDir, 'combined.log'), 'utf8');
      const errorLog = await fs.readFile(path.join(tempDir, 'error.log'), 'utf8');

      expect(serviceLog).toContain('Admin request completed');
      expect(serviceLog).toContain('[REDACTED]');
      expect(serviceLog).not.toContain('secret-value');
      expect(combinedLog).toContain('"service":"admin-web"');
      expect(errorLog).toContain('Gateway call failed');
      expect(errorLog).not.toContain('Admin request completed');
    } finally {
      closeAdminLogStreams();
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
