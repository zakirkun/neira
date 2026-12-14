import test from 'node:test';
import assert from 'node:assert/strict';
import { MINIO_BUCKETS } from '@neira/contracts';
import {
  buildMediaCacheControl,
  classifyMediaRateLimitTier,
  inferMediaContentType,
  sanitizeMediaObjectKey,
  validateSingleByteRange,
} from './media-proxy.util';

test('sanitizeMediaObjectKey permits valid HLS/asset paths and blocks traversal or wrong prefix', () => {
  assert.equal(
    sanitizeMediaObjectKey(MINIO_BUCKETS.MEDIA, '/videos/v123/480p/seg_0001.m4s'),
    'videos/v123/480p/seg_0001.m4s',
  );
  assert.equal(
    sanitizeMediaObjectKey(MINIO_BUCKETS.ASSETS, 'places/banda-neira/cover.webp'),
    'places/banda-neira/cover.webp',
  );

  assert.throws(() => sanitizeMediaObjectKey(MINIO_BUCKETS.MEDIA, 'videos/../raw/secret.mp4'));
  assert.throws(() => sanitizeMediaObjectKey(MINIO_BUCKETS.MEDIA, 'videos/%2e%2e/secret.mp4'));
  assert.throws(() => sanitizeMediaObjectKey(MINIO_BUCKETS.MEDIA, 'raw/u1/v1/source.mp4'));
  assert.throws(() => sanitizeMediaObjectKey(MINIO_BUCKETS.ASSETS, 'videos/v1/master.m3u8'));
});

test('classifyMediaRateLimitTier enforces stricter tier on full download.mp4 than HLS segments', () => {
  const hlsTier = classifyMediaRateLimitTier(MINIO_BUCKETS.MEDIA, 'videos/v1/480p/seg_0001.m4s');
  const dlTier = classifyMediaRateLimitTier(MINIO_BUCKETS.MEDIA, 'videos/v1/download.mp4');
  const assetTier = classifyMediaRateLimitTier(MINIO_BUCKETS.ASSETS, 'avatars/u1/pic.webp');

  assert.equal(hlsTier.name, 'media_hls');
  assert.equal(dlTier.name, 'media_download');
  assert.ok(dlTier.limit < hlsTier.limit);
  assert.equal(assetTier.name, 'asset_static');
});

test('validateSingleByteRange accepts valid RFC ranges and blocks multi-range DoS', () => {
  assert.equal(validateSingleByteRange(undefined), undefined);
  assert.equal(validateSingleByteRange('bytes=0-1023'), 'bytes=0-1023');
  assert.equal(validateSingleByteRange('bytes=512-'), 'bytes=512-');
  assert.equal(validateSingleByteRange('bytes=-256'), 'bytes=-256');

  assert.throws(() => validateSingleByteRange('bytes=0-1,2-3,4-5'));
  assert.throws(() => validateSingleByteRange('bytes=500-100'));
  assert.throws(() => validateSingleByteRange('items=0-10'));
});

test('content type and cache control headers match HLS/CMAF delivery specs', () => {
  assert.equal(inferMediaContentType('videos/v1/master.m3u8'), 'application/vnd.apple.mpegurl');
  assert.equal(inferMediaContentType('videos/v1/480p/seg_0001.m4s'), 'video/iso.segment');
  assert.equal(buildMediaCacheControl(MINIO_BUCKETS.MEDIA), 'public, max-age=31536000, immutable');
});
