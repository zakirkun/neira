import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { MAX_VIDEO_DURATION_SEC } from '@neira/contracts';

const execFileAsync = promisify(execFile);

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
  };
  streams?: RawFfprobeStream[];
}

export function parseFfprobeJson(rawJson: string): ProbedVideoInfo {
  const parsed = JSON.parse(rawJson) as RawFfprobeOutput;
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
  const sideDataRotation = Number(videoStream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0);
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
    ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 },
  );
  return parseFfprobeJson(stdout);
}
