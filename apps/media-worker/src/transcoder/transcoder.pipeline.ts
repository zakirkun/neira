import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  MAX_UPLOAD_SIZE_BYTES,
  MINIO_BUCKETS,
  type MediaTranscodeCompletedPayload,
  type MediaTranscodeRequestedPayload,
} from '@neira/contracts';
import { createServiceLogger, resolveRequiredSecret } from '@neira/common';
import { assertFileMagicBytes, probeVideoFile } from './ffprobe.service';
import {
  buildAnimatedPreviewArgs,
  buildAudioWaveformPcmArgs,
  buildCmafHlsArgs,
  buildFaststartMp4Args,
  buildOriginalAudioArgs,
  buildPosterWebpArgs,
  buildThumbhashRgbaArgs,
  computeThumbhashDimensions,
  computeWaveformPeaks,
  resolveMediaContentType,
} from './ffmpeg-command.builder';
import { rgbaToThumbHashBase64 } from './thumbhash.util';

const execFileAsync = promisify(execFile);
const STRICT_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_RAW_OBJECT_KEY_PATTERN =
  /^raw\/[0-9a-f-]{8,64}\/[0-9a-f-]{8,64}\/source\.(mp4|mov|webm|mkv)$/i;

export function validateTranscodeJobPaths(
  videoId: string,
  rawObjectKey: string,
  scratchRoot: string,
): { jobDir: string; hlsDir: string; sourcePath: string } {
  if (!STRICT_UUID_PATTERN.test(videoId)) {
    throw new Error('INVALID_MEDIA: videoId must be a valid UUID');
  }
  if (!SAFE_RAW_OBJECT_KEY_PATTERN.test(rawObjectKey) || rawObjectKey.includes('..')) {
    throw new Error('INVALID_MEDIA: rawObjectKey has invalid format or path traversal');
  }

  const resolvedRoot = path.resolve(scratchRoot);
  const jobDir = path.resolve(resolvedRoot, `${videoId}_${randomUUID()}`);
  if (!jobDir.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error('INVALID_MEDIA: Scratch path escapes scratch root');
  }

  const extMatch = rawObjectKey.match(/\.(mp4|mov|webm|mkv)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'mp4';

  return {
    jobDir,
    hlsDir: path.join(jobDir, 'hls'),
    sourcePath: path.join(jobDir, `source.${ext}`),
  };
}

@Injectable()
export class TranscoderPipeline {
  private readonly logger = createServiceLogger('media-worker-service');
  private readonly s3: S3Client;
  private readonly publicMediaBaseUrl: string;
  private readonly scratchRoot: string;

  constructor() {
    const protocol = process.env.MINIO_USE_SSL === 'true' ? 'https' : 'http';
    const endpoint = `${protocol}://${process.env.MINIO_ENDPOINT ?? 'localhost'}:${process.env.MINIO_PORT ?? 9000}`;

    this.s3 = new S3Client({
      endpoint,
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: {
        accessKeyId: resolveRequiredSecret(['MINIO_ACCESS_KEY'], {
          devFallback: 'neira_minio_access',
          minLength: 8,
          label: 'MINIO_ACCESS_KEY',
        }),
        secretAccessKey: resolveRequiredSecret(['MINIO_SECRET_KEY'], {
          devFallback: 'neira_minio_secret_key',
          minLength: 8,
          label: 'MINIO_SECRET_KEY',
        }),
      },
    });
    this.publicMediaBaseUrl = (
      process.env.MINIO_PUBLIC_MEDIA_BASE_URL ?? 'http://localhost:8080/media'
    ).replace(/\/$/, '');
    this.scratchRoot = process.env.MEDIA_SCRATCH_DIR ?? path.join(os.tmpdir(), 'neira-media-scratch');
  }

  async execute(job: MediaTranscodeRequestedPayload): Promise<MediaTranscodeCompletedPayload> {
    const { jobDir, hlsDir, sourcePath } = validateTranscodeJobPaths(
      job.videoId,
      job.rawObjectKey,
      this.scratchRoot,
    );

    await fs.mkdir(hlsDir, { recursive: true });

    try {
      await this.downloadRawObject(job.rawObjectKey, sourcePath);
      await assertFileMagicBytes(sourcePath);
      const probed = await probeVideoFile(sourcePath);

      const { rungs, args: hlsArgs } = buildCmafHlsArgs({
        inputPath: sourcePath,
        outputDir: hlsDir,
        sourceHeight: probed.height,
        hasAudio: probed.hasAudio,
      });

      for (const rung of rungs) {
        await fs.mkdir(path.join(hlsDir, rung.name), { recursive: true });
      }

      await this.runFfmpeg(hlsArgs);

      const posterPath = path.join(jobDir, 'poster.webp');
      const thumbhashRawPath = path.join(jobDir, 'thumbhash.rgba');
      const previewPath = path.join(jobDir, 'preview.webp');
      const thDims = computeThumbhashDimensions(probed.width, probed.height);

      await this.runFfmpeg(
        buildPosterWebpArgs(sourcePath, posterPath, { durationMs: probed.durationMs }),
      );
      await this.runFfmpeg(
        buildThumbhashRgbaArgs(sourcePath, thumbhashRawPath, {
          width: thDims.width,
          height: thDims.height,
          durationMs: probed.durationMs,
        }),
      );
      await this.runFfmpeg(buildAnimatedPreviewArgs(sourcePath, previewPath));

      const rawRgba = await fs.readFile(thumbhashRawPath);
      const thumbhash = rgbaToThumbHashBase64(thDims.width, thDims.height, new Uint8Array(rawRgba));

      let mp4FallbackUrl: string | undefined;
      if (job.generateDownloadMp4) {
        const downloadPath = path.join(jobDir, 'download.mp4');
        await this.runFfmpeg(buildFaststartMp4Args(sourcePath, downloadPath));
        const downloadKey = `videos/${job.videoId}/download.mp4`;
        await this.uploadFile(downloadPath, downloadKey);
        mp4FallbackUrl = `${this.publicMediaBaseUrl}/${downloadKey}`;
      }

      let extractedAudio: MediaTranscodeCompletedPayload['extractedAudio'];
      if (job.extractOriginalSound && probed.hasAudio) {
        const audioPath = path.join(jobDir, 'audio.m4a');
        const pcmPath = path.join(jobDir, 'waveform.pcm');
        await this.runFfmpeg(buildOriginalAudioArgs(sourcePath, audioPath));
        await this.runFfmpeg(buildAudioWaveformPcmArgs(sourcePath, pcmPath));

        const pcmBytes = await fs.readFile(pcmPath);
        const waveformPeaks = computeWaveformPeaks(pcmBytes, 48);
        const audioKey = `sounds/${job.videoId}/audio.m4a`;
        await this.uploadFile(audioPath, audioKey);

        extractedAudio = {
          audioUrl: `${this.publicMediaBaseUrl}/${audioKey}`,
          durationMs: probed.durationMs,
          waveformPeaks,
        };
      }

      await this.uploadDirectory(hlsDir, `videos/${job.videoId}`);
      await this.uploadFile(posterPath, `videos/${job.videoId}/poster.webp`);
      await this.uploadFile(previewPath, `videos/${job.videoId}/preview.webp`);

      return {
        videoId: job.videoId,
        hlsMasterUrl: `${this.publicMediaBaseUrl}/videos/${job.videoId}/master.m3u8`,
        mp4FallbackUrl,
        posterUrl: `${this.publicMediaBaseUrl}/videos/${job.videoId}/poster.webp`,
        animatedPreviewUrl: `${this.publicMediaBaseUrl}/videos/${job.videoId}/preview.webp`,
        thumbhash,
        durationMs: probed.durationMs,
        width: probed.width,
        height: probed.height,
        profiles: rungs.map((r) => ({
          name: r.name,
          width: r.width,
          height: r.height,
          bitrateKbps: r.videoBitrateKbps,
          playlistKey: `videos/${job.videoId}/${r.name}/index.m3u8`,
        })),
        extractedAudio,
      };
    } finally {
      await fs.rm(jobDir, { recursive: true, force: true }).catch((err) => {
        this.logger.warn({ err, jobDir }, 'Failed to clean scratch directory');
      });
    }
  }

  async hasExistingOutput(videoId: string): Promise<boolean> {
    if (!STRICT_UUID_PATTERN.test(videoId)) return false;
    try {
      await this.s3.send(
        new HeadObjectCommand({
          Bucket: MINIO_BUCKETS.MEDIA,
          Key: `videos/${videoId}/master.m3u8`,
        }),
      );
      return true;
    } catch {
      return false;
    }
  }

  private async runFfmpeg(args: string[]): Promise<void> {
    await execFileAsync('ffmpeg', ['-nostdin', '-protocol_whitelist', 'file,pipe', ...args], {
      timeout: 120_000,
      maxBuffer: 10 * 1024 * 1024,
    });
  }

  private async downloadRawObject(objectKey: string, destinationPath: string): Promise<void> {
    const res = await this.s3.send(
      new GetObjectCommand({ Bucket: MINIO_BUCKETS.RAW, Key: objectKey }),
    );
    if (!res.Body) {
      throw new Error(`EMPTY_RAW_OBJECT: ${objectKey}`);
    }
    if (typeof res.ContentLength === 'number' && res.ContentLength > MAX_UPLOAD_SIZE_BYTES) {
      throw new Error(
        `INVALID_MEDIA: Raw object exceeds max upload limit (${res.ContentLength} > ${MAX_UPLOAD_SIZE_BYTES})`,
      );
    }

    let bytesRead = 0;
    const byteLimiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytesRead += chunk.length;
        if (bytesRead > MAX_UPLOAD_SIZE_BYTES) {
          callback(
            new Error(
              `INVALID_MEDIA: Streamed raw object exceeded max upload limit (${MAX_UPLOAD_SIZE_BYTES} bytes)`,
            ),
          );
          return;
        }
        callback(null, chunk);
      },
    });

    await pipeline(res.Body as Readable, byteLimiter, createWriteStream(destinationPath));
  }

  private async uploadFile(localPath: string, targetKey: string): Promise<void> {
    const stat = await fs.stat(localPath);
    const stream = createReadStream(localPath);
    await this.s3.send(
      new PutObjectCommand({
        Bucket: MINIO_BUCKETS.MEDIA,
        Key: targetKey,
        Body: stream,
        ContentLength: stat.size,
        ContentType: resolveMediaContentType(targetKey),
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  private async uploadDirectory(localDir: string, remotePrefix: string): Promise<void> {
    const files: Array<{ localPath: string; targetKey: string }> = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        const nextKey = `${prefix}/${entry.name}`;
        if (entry.isDirectory()) {
          await walk(fullPath, nextKey);
        } else {
          files.push({ localPath: fullPath, targetKey: nextKey });
        }
      }
    };
    await walk(localDir, remotePrefix);

    const concurrency = 8;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, files.length) }, async () => {
      while (cursor < files.length) {
        const current = files[cursor++];
        if (!current) break;
        await this.uploadFile(current.localPath, current.targetKey);
      }
    });
    await Promise.all(workers);
  }
}
