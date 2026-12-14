import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { Injectable } from '@nestjs/common';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  MINIO_BUCKETS,
  type MediaTranscodeCompletedPayload,
  type MediaTranscodeRequestedPayload,
} from '@neira/contracts';
import { createServiceLogger } from '@neira/common';
import { probeVideoFile } from './ffprobe.service';
import {
  buildAnimatedPreviewArgs,
  buildAudioWaveformPcmArgs,
  buildCmafHlsArgs,
  buildFaststartMp4Args,
  buildOriginalAudioArgs,
  buildPosterWebpArgs,
  buildThumbhashRgbaArgs,
  computeWaveformPeaks,
  resolveMediaContentType,
  THUMBHASH_FRAME_HEIGHT,
  THUMBHASH_FRAME_WIDTH,
} from './ffmpeg-command.builder';
import { rgbaToThumbHashBase64 } from './thumbhash.util';

const execFileAsync = promisify(execFile);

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
        accessKeyId: process.env.MINIO_ACCESS_KEY ?? 'neira_minio_access',
        secretAccessKey: process.env.MINIO_SECRET_KEY ?? 'neira_minio_secret_key',
      },
    });
    this.publicMediaBaseUrl = (
      process.env.MINIO_PUBLIC_MEDIA_BASE_URL ?? 'http://localhost:8080/media'
    ).replace(/\/$/, '');
    this.scratchRoot = process.env.MEDIA_SCRATCH_DIR ?? path.join(os.tmpdir(), 'neira-media-scratch');
  }

  async execute(job: MediaTranscodeRequestedPayload): Promise<MediaTranscodeCompletedPayload> {
    const jobDir = path.join(this.scratchRoot, job.videoId);
    const hlsDir = path.join(jobDir, 'hls');
    const sourcePath = path.join(jobDir, 'source.mp4');

    await fs.mkdir(hlsDir, { recursive: true });

    try {
      await this.downloadRawObject(job.rawObjectKey, sourcePath);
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

      await this.runFfmpeg(buildPosterWebpArgs(sourcePath, posterPath));
      await this.runFfmpeg(buildThumbhashRgbaArgs(sourcePath, thumbhashRawPath));
      await this.runFfmpeg(buildAnimatedPreviewArgs(sourcePath, previewPath));

      const rawRgba = await fs.readFile(thumbhashRawPath);
      const thumbhash = rgbaToThumbHashBase64(
        THUMBHASH_FRAME_WIDTH,
        THUMBHASH_FRAME_HEIGHT,
        new Uint8Array(rawRgba),
      );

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

  private async runFfmpeg(args: string[]): Promise<void> {
    await execFileAsync('ffmpeg', args, {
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
    await pipeline(res.Body as Readable, createWriteStream(destinationPath));
  }

  private async uploadFile(localPath: string, targetKey: string): Promise<void> {
    const body = await fs.readFile(localPath);
    await this.s3.send(
      new PutObjectCommand({
        Bucket: MINIO_BUCKETS.MEDIA,
        Key: targetKey,
        Body: body,
        ContentType: resolveMediaContentType(targetKey),
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  private async uploadDirectory(localDir: string, remotePrefix: string): Promise<void> {
    const entries = await fs.readdir(localDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(localDir, entry.name);
      const nextKey = `${remotePrefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await this.uploadDirectory(fullPath, nextKey);
      } else {
        await this.uploadFile(fullPath, nextKey);
      }
    }
  }
}
