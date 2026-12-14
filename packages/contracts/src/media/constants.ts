export const MINIO_BUCKETS = {
  RAW: 'neira-raw',
  MEDIA: 'neira-media',
  ASSETS: 'neira-assets',
} as const;

export interface AbrRung {
  name: '360p' | '480p' | '720p' | '1080p';
  width: number;
  height: number;
  videoBitrateKbps: number;
  maxBitrateKbps: number;
  audioBitrateKbps: number;
}

export const NEIRA_ABR_LADDER: readonly AbrRung[] = [
  { name: '480p', width: 480, height: 854, videoBitrateKbps: 1000, maxBitrateKbps: 1300, audioBitrateKbps: 96 },
  { name: '720p', width: 720, height: 1280, videoBitrateKbps: 2200, maxBitrateKbps: 2800, audioBitrateKbps: 128 },
  { name: '1080p', width: 1080, height: 1920, videoBitrateKbps: 4200, maxBitrateKbps: 5200, audioBitrateKbps: 128 },
  { name: '360p', width: 360, height: 640, videoBitrateKbps: 550, maxBitrateKbps: 750, audioBitrateKbps: 64 },
] as const;

export const HLS_SEGMENT_DURATION_SEC = 2;
export const MAX_VIDEO_DURATION_SEC = 180;
export const MAX_UPLOAD_SIZE_BYTES = 300 * 1024 * 1024;
