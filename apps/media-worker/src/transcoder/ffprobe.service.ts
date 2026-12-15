import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { MAX_VIDEO_DURATION_SEC } from '@neira/contracts';

const execFileAsync = promisify(execFile);

const DISALLOWED_FORMAT_TOKENS = new Set([
  'hls',
  'applehttp',
  'concat',
  'rtp',
  'rtsp',
  'sdp',
  'http',
  'https',
  'crypto',
]);

export interface ProbedVideoInfo {
  durationMs: number;
  width: number;
  height: number;
  hasAudio: boolean;
  videoCodec: string;
}

interface RawFfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  tags?: Record<string, string>;
  side_data_list?: Array<{ rotation?: number }>;
}

interface RawFfprobeOutput {
  format?: {
    duration?: string;
    format_name?: string;
  };
  streams?: RawFfprobeStream[];
}

/**
 * Validates raw container magic bytes before invoking ffprobe/ffmpeg to block
 * disguised playlists (e.g., M3U8/HLS/concat SSRF files masquerading as .mp4).
 */
export function validateContainerMagicBytes(header: Buffer): 'mp4' | 'webm' {
  if (header.length < 12) {
    throw new Error('INVALID_MEDIA: File too small to contain valid video header');
  }

  // ISO BMFF (MP4 / MOV / M4V / 3GP): bytes 4..7 == "ftyp"
  if (
    header[4] === 0x66 &&
    header[5] === 0x74 &&
    header[6] === 0x79 &&
    header[7] === 0x70
  ) {
    return 'mp4';
  }

  // EBML (WebM / Matroska): bytes 0..3 == 1A 45 DF A3
  if (
    header[0] === 0x1a &&
    header[1] === 0x45 &&
    header[2] === 0xdf &&
    header[3] === 0xa3
  ) {
    return 'webm';
  }

  throw new Error('INVALID_MEDIA: Unsupported container magic bytes (expected MP4/MOV/WebM)');
}

export async function assertFileMagicBytes(filePath: string): Promise<'mp4' | 'webm'> {
  const handle = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const { bytesRead } = await handle.read(buf, 0, 16, 0);
    return validateContainerMagicBytes(buf.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

export function parseFfprobeJson(rawJson: string): ProbedVideoInfo {
  const parsed = JSON.parse(rawJson) as RawFfprobeOutput;

  if (parsed.format?.format_name) {
    const tokens = parsed.format.format_name
      .toLowerCase()
      .split(',')
      .map((s) => s.trim());
    if (tokens.some((t) => DISALLOWED_FORMAT_TOKENS.has(t))) {
      throw new Error(`INVALID_MEDIA: Disallowed container format (${parsed.format.format_name})`);
    }
  }

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error('INVALID_MEDIA: No valid video stream found');
  }

  const durationSec = Number(parsed.format?.duration ?? 0);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error('INVALID_MEDIA: Video duration could not be determined');
  }
  if (durationSec > MAX_VIDEO_DURATION_SEC) {
    throw new Error(
      `DURATION_EXCEEDED: Video duration ${durationSec.toFixed(1)}s exceeds limit of ${MAX_VIDEO_DURATION_SEC}s`,
    );
  }

  const tagRotation = Number(videoStream.tags?.rotate ?? 0);
  const sideDataRotation = Number(
    videoStream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0,
  );
  const rotation = Math.abs(tagRotation || sideDataRotation) % 360;
  const isRotated = rotation === 90 || rotation === 270;

  const width = isRotated ? videoStream.height : videoStream.width;
  const height = isRotated ? videoStream.width : videoStream.height;
  const hasAudio = streams.some((s) => s.codec_type === 'audio');

  return {
    durationMs: Math.round(durationSec * 1000),
    width,
    height,
    hasAudio,
    videoCodec: videoStream.codec_name ?? 'unknown',
  };
}

export async function probeVideoFile(filePath: string): Promise<ProbedVideoInfo> {
  const { stdout } = await execFileAsync(
    'ffprobe',
    [
      '-protocol_whitelist',
      'file,pipe',
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
  );
  return parseFfprobeJson(stdout);
}
