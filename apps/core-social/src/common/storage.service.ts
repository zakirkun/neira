import { Injectable } from '@nestjs/common';
import { HeadBucketCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { MINIO_BUCKETS } from '@neira/contracts';
import { resolveRequiredSecret, signMediaUploadTicket } from '@neira/common';

@Injectable()
export class StorageService {
  private readonly s3: S3Client;
  private readonly publicGatewayBaseUrl: string;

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
    this.publicGatewayBaseUrl = (
      process.env.PUBLIC_GATEWAY_BASE_URL ?? 'http://localhost:8080'
    ).replace(/\/$/, '');
  }

  async checkHealth(): Promise<boolean> {
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: MINIO_BUCKETS.MEDIA }));
      return true;
    } catch {
      return false;
    }
  }

  buildRawObjectKey(authorId: string, videoId: string, ext: string): string {
    const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
    return `raw/${authorId}/${videoId}/source.${cleanExt}`;
  }

  /**
   * Issues a short-lived HMAC-signed Gateway Upload Proxy URL so clients never
   * communicate directly with MinIO.
   */
  createGatewayUploadUrl(params: {
    videoId: string;
    authorId: string;
    rawObjectKey: string;
    contentType: string;
    maxBytes: number;
    expiresInSec?: number;
  }): string {
    const ticket = signMediaUploadTicket(
      {
        videoId: params.videoId,
        authorId: params.authorId,
        rawObjectKey: params.rawObjectKey,
        contentType: params.contentType,
        maxBytes: params.maxBytes,
      },
      params.expiresInSec ?? 600,
    );
    return `${this.publicGatewayBaseUrl}/api/v1/media/upload/${encodeURIComponent(params.videoId)}?token=${encodeURIComponent(ticket)}`;
  }

  async verifyRawObjectExists(objectKey: string): Promise<{ exists: boolean; sizeBytes?: number }> {
    try {
      const head = await this.s3.send(
        new HeadObjectCommand({
          Bucket: MINIO_BUCKETS.RAW,
          Key: objectKey,
        }),
      );
      return { exists: true, sizeBytes: head.ContentLength };
    } catch {
      return { exists: false };
    }
  }
}
