import path from 'node:path';
import { HLS_SEGMENT_DURATION_SEC, NEIRA_ABR_LADDER, type AbrRung } from '@neira/contracts';

export interface TranscodeBuildOptions {
  inputPath: string;
  outputDir: string;
  sourceHeight: number;
  hasAudio?: boolean;
  threads?: number;
  preset?: string;
}

export const THUMBHASH_FRAME_WIDTH = 32;
export const THUMBHASH_FRAME_HEIGHT = 56;

function resolveFfmpegThreads(threads?: number): string {
  const n = threads ?? Number(process.env.FFMPEG_THREADS ?? 2);
  return String(Number.isFinite(n) && n > 0 ? Math.trunc(n) : 2);
}

/**
 * Computes aspect-ratio-preserving ThumbHash sample dimensions (both <= 64, even integers) (`MW-09`).
 */
export function computeThumbhashDimensions(
  sourceWidth?: number,
  sourceHeight?: number,
): { width: number; height: number } {
  if (!sourceWidth || !sourceHeight || sourceWidth <= 0 || sourceHeight <= 0) {
    return { width: THUMBHASH_FRAME_WIDTH, height: THUMBHASH_FRAME_HEIGHT };
  }
  const maxDim = 64;
  if (sourceHeight >= sourceWidth) {
    const height = maxDim;
    const width = Math.max(8, Math.min(maxDim, Math.round((sourceWidth / sourceHeight) * maxDim / 2) * 2));
    return { width, height };
  }
  const width = maxDim;
  const height = Math.max(8, Math.min(maxDim, Math.round((sourceHeight / sourceWidth) * maxDim / 2) * 2));
  return { width, height };
}

/**
 * Computes a safe seek offset that never seeks past the end of ultra-short clips (`MW-10`).
 */
export function computeSafeFrameSeekSec(durationMs?: number): string {
  if (!durationMs || durationMs <= 0) return '0.1';
  const durationSec = durationMs / 1000;
  const clamped = Math.min(0.1, Math.max(0, durationSec * 0.1));
  return clamped.toFixed(3);
}

/**
 * Selects non-upscaling ABR rungs ordered with 480p first for fast mobile cold start.
 */
export function selectAbrRungs(sourceHeight: number): AbrRung[] {
  const eligible = NEIRA_ABR_LADDER.filter((rung) => rung.height <= Math.max(sourceHeight, 640));
  return eligible.length > 0 ? eligible : [NEIRA_ABR_LADDER[NEIRA_ABR_LADDER.length - 1]];
}

/**
 * Builds FFmpeg arguments for 2-second GOP-aligned CMAF / fMP4 HLS packaging.
 */
export function buildCmafHlsArgs(options: TranscodeBuildOptions): {
  rungs: AbrRung[];
  args: string[];
} {
  const rungs = selectAbrRungs(options.sourceHeight);
  const preset = options.preset ?? process.env.FFMPEG_PRESET ?? 'veryfast';
  const threads = String(options.threads ?? Number(process.env.FFMPEG_THREADS ?? 2));
  const gop = String(HLS_SEGMENT_DURATION_SEC * 30);
  const includeAudio = options.hasAudio !== false;

  const filterParts: string[] = [];
  const args: string[] = ['-y', '-i', options.inputPath, '-threads', threads];

  rungs.forEach((rung, idx) => {
    filterParts.push(
      `[0:v]scale=${rung.width}:${rung.height}:force_original_aspect_ratio=decrease:force_divisible_by=2[v${idx}]`,
    );
  });

  args.push('-filter_complex', filterParts.join(';'));

  const varStreamMap: string[] = [];

  rungs.forEach((rung, idx) => {
    args.push('-map', `[v${idx}]`);
    if (includeAudio) {
      args.push('-map', '0:a:0?');
    }
    args.push(
      `-c:v:${idx}`,
      'libx264',
      `-profile:v:${idx}`,
      'high',
      `-level:v:${idx}`,
      '4.1',
      `-pix_fmt:v:${idx}`,
      'yuv420p',
      `-preset:v:${idx}`,
      preset,
      `-r:v:${idx}`,
      '30',
      `-g:v:${idx}`,
      gop,
      `-keyint_min:v:${idx}`,
      gop,
      `-sc_threshold:v:${idx}`,
      '0',
      `-b:v:${idx}`,
      `${rung.videoBitrateKbps}k`,
      `-maxrate:v:${idx}`,
      `${rung.maxBitrateKbps}k`,
      `-bufsize:v:${idx}`,
      `${rung.maxBitrateKbps * 2}k`,
    );

    if (includeAudio) {
      args.push(`-c:a:${idx}`, 'aac', `-b:a:${idx}`, `${rung.audioBitrateKbps}k`, '-ac', '2');
      varStreamMap.push(`v:${idx},a:${idx},name:${rung.name}`);
    } else {
      varStreamMap.push(`v:${idx},name:${rung.name}`);
    }
  });

  // Normalize HLS paths with forward slashes for cross-platform FFmpeg consistency (`MW-12`)
  const posixOutDir = options.outputDir.replace(/\\/g, '/');

  args.push(
    '-f',
    'hls',
    '-hls_time',
    String(HLS_SEGMENT_DURATION_SEC),
    '-hls_playlist_type',
    'vod',
    '-hls_segment_type',
    'fmp4',
    '-hls_fmp4_init_filename',
    'init.mp4',
    '-hls_flags',
    'independent_segments',
    '-master_pl_name',
    'master.m3u8',
    '-var_stream_map',
    varStreamMap.join(' '),
    '-hls_segment_filename',
    path.posix.join(posixOutDir, '%v', 'seg_%04d.m4s'),
    path.posix.join(posixOutDir, '%v', 'index.m3u8'),
  );

  return { rungs, args };
}

export function buildPosterWebpArgs(
  inputPath: string,
  outputPath: string,
  options?: { durationMs?: number; threads?: number },
): string[] {
  return [
    '-y',
    '-threads',
    resolveFfmpegThreads(options?.threads),
    '-ss',
    computeSafeFrameSeekSec(options?.durationMs),
    '-i',
    inputPath,
    '-vframes',
    '1',
    '-vf',
    'scale=720:-2',
    '-c:v',
    'libwebp',
    '-q:v',
    '80',
    outputPath,
  ];
}

export function buildThumbhashRgbaArgs(
  inputPath: string,
  outputPath: string,
  options?: { width?: number; height?: number; durationMs?: number; threads?: number },
): string[] {
  const w = options?.width ?? THUMBHASH_FRAME_WIDTH;
  const h = options?.height ?? THUMBHASH_FRAME_HEIGHT;
  return [
    '-y',
    '-threads',
    resolveFfmpegThreads(options?.threads),
    '-ss',
    computeSafeFrameSeekSec(options?.durationMs),
    '-i',
    inputPath,
    '-vframes',
    '1',
    '-vf',
    `scale=${w}:${h}:flags=area`,
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    outputPath,
  ];
}

export function buildAnimatedPreviewArgs(
  inputPath: string,
  outputPath: string,
  options?: { threads?: number },
): string[] {
  return [
    '-y',
    '-threads',
    resolveFfmpegThreads(options?.threads),
    '-ss',
    '0',
    '-t',
    '3',
    '-i',
    inputPath,
    '-an',
    '-vf',
    'fps=10,scale=360:-2',
    '-c:v',
    'libwebp',
    '-loop',
    '0',
    '-q:v',
    '65',
    outputPath,
  ];
}

export function buildOriginalAudioArgs(
  inputPath: string,
  outputPath: string,
  options?: { threads?: number },
): string[] {
  return [
    '-y',
    '-threads',
    resolveFfmpegThreads(options?.threads),
    '-i',
    inputPath,
    '-vn',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ac',
    '2',
    outputPath,
  ];
}

export function buildAudioWaveformPcmArgs(
  inputPath: string,
  outputPath: string,
  options?: { threads?: number },
): string[] {
  return [
    '-y',
    '-threads',
    resolveFfmpegThreads(options?.threads),
    '-i',
    inputPath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '8000',
    '-f',
    's16le',
    outputPath,
  ];
}

export function buildFaststartMp4Args(
  inputPath: string,
  outputPath: string,
  options?: { threads?: number; preset?: string },
): string[] {
  const preset = options?.preset ?? process.env.FFMPEG_PRESET ?? 'veryfast';
  return [
    '-y',
    '-threads',
    resolveFfmpegThreads(options?.threads),
    '-i',
    inputPath,
    '-c:v',
    'libx264',
    '-profile:v',
    'high',
    '-level:v',
    '4.1',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    preset,
    '-crf',
    '23',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    outputPath,
  ];
}

/**
 * Downsamples raw signed 16-bit little-endian PCM samples into normalized [0..1] waveform peaks.
 */
export function computeWaveformPeaks(pcmBuffer: Buffer, barCount = 48): number[] {
  const sampleCount = Math.floor(pcmBuffer.length / 2);
  if (sampleCount === 0 || barCount <= 0) {
    return Array.from({ length: Math.max(0, barCount) }, () => 0);
  }

  const samplesPerBar = Math.max(1, Math.floor(sampleCount / barCount));
  const rawPeaks: number[] = [];

  for (let bar = 0; bar < barCount; bar++) {
    const start = bar * samplesPerBar;
    const end = Math.min(sampleCount, start + samplesPerBar);
    let peak = 0;
    for (let i = start; i < end; i++) {
      const sample = Math.abs(pcmBuffer.readInt16LE(i * 2)) / 32768;
      if (sample > peak) peak = sample;
    }
    rawPeaks.push(peak);
  }

  const maxPeak = Math.max(...rawPeaks, 0.0001);
  return rawPeaks.map((v) => Number((v / maxPeak).toFixed(3)));
}

export function resolveMediaContentType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (lower.endsWith('.m4s')) return 'video/iso.segment';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  return 'application/octet-stream';
}
