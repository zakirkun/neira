import { MINIO_BUCKETS } from '@neira/contracts';

export interface MediaRateLimitTier {
  name: 'media_hls' | 'media_download' | 'asset_static' | 'media_upload';
  limit: number;
  windowSec: number;
}

export const MEDIA_RATE_LIMIT_TIERS: Record<MediaRateLimitTier['name'], MediaRateLimitTier> = {
  media_hls: {
    name: 'media_hls',
    limit: Number(process.env.RATE_LIMIT_MEDIA_HLS_PER_MIN ?? 240),
    windowSec: 60,
  },
  media_download: {
    name: 'media_download',
    limit: Number(process.env.RATE_LIMIT_MEDIA_DOWNLOAD_PER_MIN ?? 20),
    windowSec: 60,
  },
  asset_static: {
    name: 'asset_static',
    limit: Number(process.env.RATE_LIMIT_ASSETS_PER_MIN ?? 300),
    windowSec: 60,
  },
  media_upload: {
    name: 'media_upload',
    limit: Number(process.env.RATE_LIMIT_UPLOAD_PER_MIN ?? 10),
    windowSec: 60,
  },
};

export const ALLOWED_BUCKET_PREFIXES: Record<string, readonly string[]> = {
  [MINIO_BUCKETS.MEDIA]: ['videos/', 'sounds/'],
  [MINIO_BUCKETS.ASSETS]: ['avatars/', 'places/', 'collections/', 'dm/'],
};

const SAFE_KEY_PATTERN = /^[a-zA-Z0-9/_\-.]+$/;
const SINGLE_BYTE_RANGE_PATTERN = /^bytes=(\d+)-(\d*)$|^bytes=-(\d+)$/;

/**
 * Validates and normalizes an incoming object path to block path traversal,
 * encoded dot-segments, null bytes, and unauthorized bucket prefixes.
 */
export function sanitizeMediaObjectKey(bucket: string, rawPath: string): string {
  if (!rawPath || rawPath.length > 512) {
    throw new Error('INVALID_OBJECT_KEY: Empty or oversized key');
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    throw new Error('INVALID_OBJECT_KEY: Malformed percent-encoding');
  }

  if (decoded.includes('\0') || decoded.includes('\\')) {
    throw new Error('INVALID_OBJECT_KEY: Forbidden character');
  }

  const normalized = decoded.replace(/^\/+/, '');
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    throw new Error('INVALID_OBJECT_KEY: Path traversal or empty segment rejected');
  }

  if (!SAFE_KEY_PATTERN.test(normalized)) {
    throw new Error('INVALID_OBJECT_KEY: Disallowed characters in object path');
  }

  const allowedPrefixes = ALLOWED_BUCKET_PREFIXES[bucket];
  if (!allowedPrefixes || !allowedPrefixes.some((prefix) => normalized.startsWith(prefix))) {
    throw new Error(`INVALID_OBJECT_KEY: Prefix not allowed for bucket ${bucket}`);
  }

  return normalized;
}

/**
 * Selects a rate-limit tier tailored to media playback smoothness vs anti-scraping protection.
 */
export function classifyMediaRateLimitTier(bucket: string, key: string): MediaRateLimitTier {
  if (bucket === MINIO_BUCKETS.ASSETS) {
    return MEDIA_RATE_LIMIT_TIERS.asset_static;
  }
  if (key.toLowerCase().endsWith('/download.mp4')) {
    return MEDIA_RATE_LIMIT_TIERS.media_download;
  }
  return MEDIA_RATE_LIMIT_TIERS.media_hls;
}

/**
 * Validates HTTP Range headers and rejects multi-range DoS payloads (`bytes=0-1,2-3,...`).
 */
export function validateSingleByteRange(rangeHeader: string | undefined): string | undefined {
  if (!rangeHeader) return undefined;
  const trimmed = rangeHeader.trim();
  const match = SINGLE_BYTE_RANGE_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error('INVALID_RANGE_HEADER');
  }

  if (match[1] !== undefined && match[2]) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) {
      throw new Error('INVALID_RANGE_HEADER');
    }
  }
  return trimmed;
}

export function inferMediaContentType(key: string, s3ContentType?: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (lower.endsWith('.m4s')) return 'video/iso.segment';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  return s3ContentType ?? 'application/octet-stream';
}

export function buildMediaCacheControl(bucket: string, key?: string): string {
  if (bucket === MINIO_BUCKETS.ASSETS && key?.startsWith('dm/')) {
    return 'private, no-store';
  }
  if (bucket === MINIO_BUCKETS.MEDIA) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=86400';
}
