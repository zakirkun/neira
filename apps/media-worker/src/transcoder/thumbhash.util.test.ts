import test from 'node:test';
import assert from 'node:assert/strict';
import { rgbaToThumbHash, rgbaToThumbHashBase64 } from './thumbhash.util';

test('rgbaToThumbHash encodes 9:16 portrait RGBA sample into compact base64 payload', () => {
  const width = 18;
  const height = 32;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba[i * 4] = 14; // oceanic teal R
    rgba[i * 4 + 1] = 165; // G
    rgba[i * 4 + 2] = 164; // B
    rgba[i * 4 + 3] = 255; // opaque A
  }

  const bytes = rgbaToThumbHash(width, height, rgba);
  assert.ok(bytes.length >= 16 && bytes.length <= 36);

  const b64 = rgbaToThumbHashBase64(width, height, rgba);
  assert.ok(b64.length > 10);
});
