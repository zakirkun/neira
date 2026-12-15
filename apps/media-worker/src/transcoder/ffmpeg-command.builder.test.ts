import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAnimatedPreviewArgs,
  buildCmafHlsArgs,
  buildFaststartMp4Args,
  buildPosterWebpArgs,
  buildThumbhashRgbaArgs,
  computeSafeFrameSeekSec,
  computeThumbhashDimensions,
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

test('buildCmafHlsArgs emits fMP4 CMAF 2-second HLS flags, level 4.1, and POSIX slashes', () => {
  const { args } = buildCmafHlsArgs({
    inputPath: 'C:\\tmp\\in.mp4',
    outputDir: 'C:\\tmp\\out',
    sourceHeight: 1920,
    threads: 2,
    preset: 'veryfast',
  });

  assert.ok(args.includes('fmp4'));
  assert.ok(args.includes('init.mp4'));
  assert.ok(args.includes('master.m3u8'));
  assert.ok(args.includes('independent_segments'));
  assert.ok(args.includes('-level:v:0'));
  assert.ok(args.includes('4.1'));
  const playlistArg = args[args.length - 1];
  assert.ok(!playlistArg.includes('\\'));
  assert.ok(playlistArg.endsWith('/%v/index.m3u8'));
});

test('computeThumbhashDimensions preserves portrait, landscape, and square aspect ratios', () => {
  const portrait = computeThumbhashDimensions(1080, 1920);
  assert.equal(portrait.height, 64);
  assert.equal(portrait.width, 36);

  const landscape = computeThumbhashDimensions(1920, 1080);
  assert.equal(landscape.width, 64);
  assert.equal(landscape.height, 36);

  const square = computeThumbhashDimensions(1080, 1080);
  assert.deepEqual(square, { width: 64, height: 64 });
});

test('computeSafeFrameSeekSec clamps ultra-short clips safely', () => {
  assert.equal(computeSafeFrameSeekSec(50), '0.005');
  assert.equal(computeSafeFrameSeekSec(5000), '0.100');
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

test('artifact builders pass libwebp/threads and MIME content types match HLS/CMAF specs', () => {
  const faststart = buildFaststartMp4Args('/in.mp4', '/out.mp4');
  assert.ok(faststart.includes('+faststart'));
  assert.ok(faststart.includes('-threads'));

  const poster = buildPosterWebpArgs('/in.mp4', '/poster.webp', { durationMs: 500 });
  assert.ok(poster.includes('scale=720:-2'));
  assert.ok(poster.includes('libwebp'));
  assert.ok(poster.includes('-threads'));

  const preview = buildAnimatedPreviewArgs('/in.mp4', '/preview.webp');
  assert.ok(preview.includes('libwebp'));
  assert.ok(preview.includes('-threads'));

  const thArgs = buildThumbhashRgbaArgs('/in.mp4', '/th.rgba', { width: 64, height: 36 });
  assert.ok(thArgs.includes('scale=64:36:flags=area'));

  assert.equal(resolveMediaContentType('master.m3u8'), 'application/vnd.apple.mpegurl');
  assert.equal(resolveMediaContentType('seg_0001.m4s'), 'video/iso.segment');
  assert.equal(resolveMediaContentType('audio.m4a'), 'audio/mp4');
});
