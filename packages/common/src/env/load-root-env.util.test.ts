import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadRootEnv, parseEnvContent } from './load-root-env.util';

test('parseEnvContent handles quotes, comments, and export syntax', () => {
  const parsed = parseEnvContent(`
    # comment
    FOO=bar
    export BAZ="hello\\nworld"
    SINGLE='keep # inside'
    INLINE=value # trailing comment
    EMPTY=
  `);

  assert.equal(parsed.FOO, 'bar');
  assert.equal(parsed.BAZ, 'hello\nworld');
  assert.equal(parsed.SINGLE, 'keep # inside');
  assert.equal(parsed.INLINE, 'value');
  assert.equal(parsed.EMPTY, '');
});

test('loadRootEnv walks up directories and preserves pre-set environment variables', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'neira-env-test-'));
  const nested = path.join(root, 'apps', 'gateway');
  mkdirSync(nested, { recursive: true });
  writeFileSync(
    path.join(root, '.env'),
    'NEIRA_TEST_LOADED=from_file\nNEIRA_TEST_PRESET=from_file\n',
    'utf8',
  );

  const prevLoaded = process.env.NEIRA_TEST_LOADED;
  const prevPreset = process.env.NEIRA_TEST_PRESET;
  delete process.env.NEIRA_TEST_LOADED;
  process.env.NEIRA_TEST_PRESET = 'already_set';

  try {
    const found = loadRootEnv({ startDir: nested });
    assert.equal(found, path.join(root, '.env'));
    assert.equal(process.env.NEIRA_TEST_LOADED, 'from_file');
    assert.equal(process.env.NEIRA_TEST_PRESET, 'already_set');
  } finally {
    if (prevLoaded === undefined) delete process.env.NEIRA_TEST_LOADED;
    else process.env.NEIRA_TEST_LOADED = prevLoaded;
    if (prevPreset === undefined) delete process.env.NEIRA_TEST_PRESET;
    else process.env.NEIRA_TEST_PRESET = prevPreset;
    rmSync(root, { recursive: true, force: true });
  }
});
