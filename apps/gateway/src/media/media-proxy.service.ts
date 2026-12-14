import type { Readable } from 'node:stream';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { Response } from 'express';
import { MAX_UPLOAD_SIZE_BYTES, MINIO_BUCKETS } from '@neira/contracts';
import { verifyMediaUploadTicket } from '@neira/common';
import { GatewayRedisService } from '../common/redis.service';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import {
  buildMediaCacheControl,
  classifyMediaRateLimitTier,
  inferMediaContentType,
  MEDIA_RATE_LIMIT_TIERS,
  sanitizeMediaObjectKey,
  validateSingleByteRange,
  type MediaRateLimitTier,
} from './media-proxy.util';

export interface MediaS3Like {
  send: (command: unknown) => Promise<unknown>;
}

export const MEDIA_S3_CLIENT = 'MEDIA_S3_CLIENT';

@Injectable()
export class MediaProxyService {
  private readonly s3: MediaS3Like;

  constructor(
    private readonly redis: GatewayRedisService,
    @Optional() @Inject(MEDIA_S3_CLIENT) customS3?: MediaS3Like,
  ) {
    if (customS3) {
      this.s3 = customS3;
      return;
    }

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
    }) as unknown as MediaS3Like;
  }

  async enforceRateLimit(
    req: AuthenticatedRequest,
    res: Response,
    tier: MediaRateLimitTier,
  ): Promise<void> {
    const actor = req.user?.sub ?? req.ip ?? 'anon';
    const key = `rl:media:${tier.name}:${actor}`;

    try {
      const { count, ttlSec } = await this.redis.incrementRateLimit(key, tier.windowSec);
      const remaining = Math.max(0, tier.limit - count);

      res.setHeader('X-RateLimit-Limit', String(tier.limit));
      res.setHeader('X-RateLimit-Remaining', String(remaining));
      res.setHeader('X-RateLimit-Policy', `${tier.limit};w=${tier.windowSec};tier=${tier.name}`);

      if (count > tier.limit) {
        res.setHeader('Retry-After', String(ttlSec));
        throw new HttpException(
          {
            code: 'MEDIA_RATE_LIMITED',
            message: `Media rate limit exceeded (${tier.name}); retry after ${ttlSec}s`,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    } catch (err) {
      if (err instanceof HttpException) throw err;
      // Fail-open on transient Redis error so playback does not hard-break
    }
  }

  async streamObject(params: {
    bucket: string;
    rawPath: string;
    req: AuthenticatedRequest;
    res: Response;
    headOnly?: boolean;
  }): Promise<void> {
    let key: string;
    try {
      key = sanitizeMediaObjectKey(params.bucket, params.rawPath);
    } catch (err) {
      throw new BadRequestException({
        code: 'INVALID_MEDIA_PATH',
        message: err instanceof Error ? err.message : 'Invalid media path',
      });
    }

    const tier = classifyMediaRateLimitTier(params.bucket, key);
    await this.enforceRateLimit(params.req, params.res, tier);

    let rangeHeader: string | undefined;
    try {
      rangeHeader = validateSingleByteRange(params.req.headers.range);
    } catch {
      throw new HttpException(
        { code: 'INVALID_RANGE', message: 'Invalid or unsupported HTTP Range header' },
        HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
      );
    }

    const ifNoneMatch = params.req.headers['if-none-match'];

    try {
      if (params.headOnly) {
        const head = (await this.s3.send(
          new HeadObjectCommand({ Bucket: params.bucket, Key: key }),
        )) as {
          ContentType?: string;
          ContentLength?: number;
          ETag?: string;
        };

        this.applyCommonHeaders(params.res, params.bucket, key, head);
        params.res.status(HttpStatus.OK).end();
        return;
      }

      const obj = (await this.s3.send(
        new GetObjectCommand({
          Bucket: params.bucket,
          Key: key,
          Range: rangeHeader,
          IfNoneMatch: typeof ifNoneMatch === 'string' ? ifNoneMatch : undefined,
        }),
      )) as {
        Body?: Readable;
        ContentType?: string;
        ContentLength?: number;
        ContentRange?: string;
        ETag?: string;
      };

      this.applyCommonHeaders(params.res, params.bucket, key, obj);
      if (obj.ContentRange) {
        params.res.setHeader('Content-Range', obj.ContentRange);
      }

      const statusCode = obj.ContentRange ? HttpStatus.PARTIAL_CONTENT : HttpStatus.OK;
      params.res.status(statusCode);

      if (!obj.Body) {
        params.res.end();
        return;
      }

      const stream = obj.Body;
      params.req.on('close', () => {
        if (typeof stream.destroy === 'function') {
          stream.destroy();
        }
      });

      await new Promise<void>((resolve, reject) => {
        stream.on('error', reject);
        params.res.on('finish', resolve);
        params.res.on('close', resolve);
        stream.pipe(params.res);
      });
    } catch (err) {
      this.handleS3Error(err, params.res);
    }
  }

  async streamRawUpload(params: {
    videoId: string;
    token: string | undefined;
    req: AuthenticatedRequest;
    res: Response;
  }): Promise<{ videoId: string; rawObjectKey: string; eTag: string | null; bytesUploaded: number }> {
    await this.enforceRateLimit(params.req, params.res, MEDIA_RATE_LIMIT_TIERS.media_upload);

    if (!params.token) {
      throw new UnauthorizedException({
        code: 'UPLOAD_TICKET_MISSING',
        message: 'Signed upload token is required',
      });
    }

    let ticket;
    try {
      ticket = verifyMediaUploadTicket(params.token);
    } catch (err) {
      throw new UnauthorizedException({
        code: 'UPLOAD_TICKET_INVALID',
        message: err instanceof Error ? err.message : 'Invalid upload token',
      });
    }

    if (ticket.videoId !== params.videoId) {
      throw new ForbiddenException({
        code: 'UPLOAD_TICKET_MISMATCH',
        message: 'Upload token does not match requested videoId',
      });
    }

    const contentLengthHeader = params.req.headers['content-length'];
    const contentLength = Number(contentLengthHeader);
    const maxAllowed = Math.min(ticket.maxBytes, MAX_UPLOAD_SIZE_BYTES);

    if (!Number.isFinite(contentLength) || contentLength <= 0) {
      throw new BadRequestException({
        code: 'CONTENT_LENGTH_REQUIRED',
        message: 'Valid Content-Length header is required for streamed uploads',
      });
    }
    if (contentLength > maxAllowed) {
      throw new PayloadTooLargeException({
        code: 'UPLOAD_TOO_LARGE',
        message: `Upload size ${contentLength} exceeds limit of ${maxAllowed} bytes`,
      });
    }

    const putResult = (await this.s3.send(
      new PutObjectCommand({
        Bucket: MINIO_BUCKETS.RAW,
        Key: ticket.rawObjectKey,
        Body: params.req as unknown as Readable,
        ContentLength: contentLength,
        ContentType: params.req.headers['content-type'] ?? ticket.contentType,
      }),
    )) as { ETag?: string };

    return {
      videoId: ticket.videoId,
      rawObjectKey: ticket.rawObjectKey,
      eTag: putResult.ETag ?? null,
      bytesUploaded: contentLength,
    };
  }

  private applyCommonHeaders(
    res: Response,
    bucket: string,
    key: string,
    meta: { ContentType?: string; ContentLength?: number; ETag?: string },
  ): void {
    res.setHeader('Content-Type', inferMediaContentType(key, meta.ContentType));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', buildMediaCacheControl(bucket));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Neira-Proxy', 'gateway-media');
    if (meta.ContentLength !== undefined) {
      res.setHeader('Content-Length', String(meta.ContentLength));
    }
    if (meta.ETag) {
      res.setHeader('ETag', meta.ETag);
    }
  }

  private handleS3Error(err: unknown, res: Response): void {
    const s3Err = err as { name?: string; $metadata?: { httpStatusCode?: number } };
    const status = s3Err?.$metadata?.httpStatusCode;

    if (status === 304 || s3Err?.name === 'NotModified') {
      res.status(HttpStatus.NOT_MODIFIED).end();
      return;
    }
    if (status === 404 || s3Err?.name === 'NoSuchKey' || s3Err?.name === 'NotFound') {
      throw new NotFoundException({ code: 'MEDIA_NOT_FOUND', message: 'Media object not found' });
    }
    if (status === 416 || s3Err?.name === 'InvalidRange') {
      throw new HttpException(
        { code: 'INVALID_RANGE', message: 'Requested byte range is not satisfiable' },
        HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
      );
    }
    throw err;
  }
}
