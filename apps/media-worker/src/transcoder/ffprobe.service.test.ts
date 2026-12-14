import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFfprobeJson } from './ffprobe.service';

test('parseFfprobeJson swaps width/height when mobile rotation tag is 90 degrees', () => {
  const sample = JSON.stringify({
    format: { duration: '14.52' },
    streams: [
      {
        codec_type: 'video',
        codec_name: 'h264',
        width: 1920,
        height: 1080,
        tags: { rotate: '90' },
      },
      { codec_type: 'audio', codec_name: 'aac' },
    ],
  });

  const info = parseFfprobeJson(sample);
  assert.equal(info.width, 1080);
  assert.equal(info.height, 1920);
  assert.equal(info.durationMs, 14520);
  assert.equal(info.hasAudio, true);
});

test('parseFfprobeJson rejects videos longer than 180 seconds', () => {
  const tooLong = JSON.stringify({
    format: { duration: '240.0' },
    streams: [{ codec_type: 'video', codec_name: 'h264', width: 720, height: 1280 }],
  });

  assert.throws(() => parseFfprobeJson(tooLong), /DURATION_EXCEEDED/);
});
