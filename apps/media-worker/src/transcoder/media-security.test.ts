import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import {
  parseFfprobeJson,
  validateContainerMagicBytes,
} from './ffprobe.service';
import { validateTranscodeJobPaths } from './transcoder.pipeline';
import { decideTranscodeFailureAction } from './transcode.consumer';

test('validateTranscodeJobPaths blocks path traversal and creates unique per-attempt scratch paths', () => {
  const root = path.join(os.tmpdir(), 'neira-scratch-test');
  const validId = '11111111-2222-3333-4444-555555555555';
  const validKey = `raw/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee/${validId}/source.mp4`;

  const p1 = validateTranscodeJobPaths(validId, validKey, root);
  const p2 = validateTranscodeJobPaths(validId, validKey, root);
  assert.notEqual(p1.jobDir, p2.jobDir);
  assert.ok(p1.jobDir.startsWith(path.resolve(root) + path.sep));

  assert.throws(
    () => validateTranscodeJobPaths('../../etc', validKey, root),
    /INVALID_MEDIA/,
  );
  assert.throws(
    () => validateTranscodeJobPaths(validId, 'raw/../../secret.mp4', root),
    /INVALID_MEDIA/,
  );
});

test('validateContainerMagicBytes & parseFfprobeJson block disguised HLS/M3U8 SSRF payloads', () => {
  // Valid MP4 ftyp header
  const mp4Header = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32,
  ]);
  assert.equal(validateContainerMagicBytes(mp4Header), 'mp4');

  // Valid WebM EBML header
  const webmHeader = Buffer.from([
    0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f,
  ]);
  assert.equal(validateContainerMagicBytes(webmHeader), 'webm');

  // Malicious M3U8 playlist disguised as source.mp4 rejected
  const m3u8Payload = Buffer.from('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:0\nhttp://169.254.169.254/latest\n');
  assert.throws(() => validateContainerMagicBytes(m3u8Payload), /INVALID_MEDIA/);

  // Disallowed ffprobe format_name rejected
  assert.throws(
    () =>
      parseFfprobeJson(
        JSON.stringify({
          format: { duration: '5.0', format_name: 'hls,applehttp' },
          streams: [{ codec_type: 'video', width: 720, height: 1280 }],
        }),
      ),
    /Disallowed container format/,
  );
});

test('decideTranscodeFailureAction schedules retries on transient attempts 1-2 and dead-letters attempt 3 or validation errors', () => {
  const attempt1 = decideTranscodeFailureAction(1, 'MinIO socket hang up');
  assert.equal(attempt1.action, 'RETRY');
  assert.equal(attempt1.isFatal, false);
  assert.equal(attempt1.retryDelayMs, 10_000);

  const attempt2 = decideTranscodeFailureAction(2, 'MinIO socket hang up');
  assert.equal(attempt2.action, 'RETRY');
  assert.equal(attempt2.isFatal, false);
  assert.equal(attempt2.retryDelayMs, 30_000);

  const attempt3 = decideTranscodeFailureAction(3, 'MinIO socket hang up');
  assert.equal(attempt3.action, 'DLQ_FATAL');
  assert.equal(attempt3.isFatal, true);

  const invalid = decideTranscodeFailureAction(1, 'INVALID_MEDIA: bad header');
  assert.equal(invalid.action, 'DLQ_FATAL');
  assert.equal(invalid.isFatal, true);
});
