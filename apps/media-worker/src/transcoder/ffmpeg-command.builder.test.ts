import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCmafHlsArgs,
  buildFaststartMp4Args,
  buildPosterWebpArgs,
  computeWaveformPeaks,
  resolveMediaContentType,
  selectAbrRungs,
} from './ffmpeg-command.builder';

test('selectAbrRungs avoids upscaling and keeps 480p first for fast startup', () => {
  const rungs720 = selectAbrRungs(1280);
  assert.deepEqual(
    rungs720.map((r) => r.name),
    ['480p', '720p', '360p'],
  );
});

test('buildCmafHlsArgs emits fMP4 CMAF 2-second HLS flags', () => {
  const { args } = buildCmafHlsArgs({
    inputPath: '/tmp/in.mp4',
    outputDir: '/tmp/out',
    sourceHeight: 1920,
    threads: 2,
    preset: 'veryfast',
  });

  assert.ok(args.includes('fmp4'));
  assert.ok(args.includes('init.mp4'));
  assert.ok(args.includes('master.m3u8'));
  assert.ok(args.includes('independent_segments'));
});

test('computeWaveformPeaks normalizes PCM bars into [0..1]', () => {
  const buf = Buffer.alloc(16 * 2);
  buf.writeInt16LE(16384, 0);
  buf.writeInt16LE(-32768, 8);
  const peaks = computeWaveformPeaks(buf, 4);
  assert.equal(peaks.length, 4);
  assert.equal(Math.max(...peaks), 1);
  assert.ok(peaks.every((p) => p >= 0 && p <= 1));
});

test('artifact builders and MIME content types match HLS/CMAF specs', () => {
  assert.ok(buildFaststartMp4Args('/in.mp4', '/out.mp4').includes('+faststart'));
  assert.ok(buildPosterWebpArgs('/in.mp4', '/poster.webp').includes('scale=720:-2'));
  assert.equal(resolveMediaContentType('master.m3u8'), 'application/vnd.apple.mpegurl');
  assert.equal(resolveMediaContentType('seg_0001.m4s'), 'video/iso.segment');
  assert.equal(resolveMediaContentType('audio.m4a'), 'audio/mp4');
});
