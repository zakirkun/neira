import { Controller, Get, Head, Param, Put, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MINIO_BUCKETS, type ApiResponse } from '@neira/contracts';
import { OptionalAuth, Public, SkipGlobalRateLimit } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';
import { MediaProxyService } from './media-proxy.service';

function normalizeSplatParam(raw: string | string[] | undefined): string {
  if (Array.isArray(raw)) return raw.join('/');
  return raw ?? '';
}

/**
 * Serves all transcoded HLS/fMP4 video media (`/media/*`) and static assets (`/assets/*`)
 * strictly through `gateway-service` from private MinIO buckets with tiered Redis rate limits.
 * Direct MinIO passthrough is permanently disabled.
 */
@SkipGlobalRateLimit()
@OptionalAuth()
@Controller()
export class MediaProxyController {
  constructor(private readonly mediaProxy: MediaProxyService) {}

  @Get('media/*path')
  streamMedia(
    @Param('path') pathParam: string | string[],
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    return this.mediaProxy.streamObject({
      bucket: MINIO_BUCKETS.MEDIA,
      rawPath: normalizeSplatParam(pathParam),
      req,
      res,
      headOnly: false,
    });
  }

  @Head('media/*path')
  headMedia(
    @Param('path') pathParam: string | string[],
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    return this.mediaProxy.streamObject({
      bucket: MINIO_BUCKETS.MEDIA,
      rawPath: normalizeSplatParam(pathParam),
      req,
      res,
      headOnly: true,
    });
  }

  @Get('assets/*path')
  streamAsset(
    @Param('path') pathParam: string | string[],
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    return this.mediaProxy.streamObject({
      bucket: MINIO_BUCKETS.ASSETS,
      rawPath: normalizeSplatParam(pathParam),
      req,
      res,
      headOnly: false,
    });
  }

  @Head('assets/*path')
  headAsset(
    @Param('path') pathParam: string | string[],
    @Req() req: AuthenticatedRequest,
    @Res() res: Response,
  ): Promise<void> {
    return this.mediaProxy.streamObject({
      bucket: MINIO_BUCKETS.ASSETS,
      rawPath: normalizeSplatParam(pathParam),
      req,
      res,
      headOnly: true,
    });
  }
}

/**
 * Authenticated (via short-lived HMAC upload ticket) streaming raw-video upload proxy
 * at `PUT /api/v1/media/upload/:videoId?token=...` — prevents clients from ever touching MinIO directly.
 */
@SkipGlobalRateLimit()
@Public()
@Controller('media/upload')
export class MediaUploadProxyController {
  constructor(private readonly mediaProxy: MediaProxyService) {}

  @Put(':videoId')
  async uploadRawVideo(
    @Param('videoId') videoId: string,
    @Query('token') token: string | undefined,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<
    ApiResponse<{
      videoId: string;
      rawObjectKey: string;
      eTag: string | null;
      bytesUploaded: number;
    }>
  > {
    const data = await this.mediaProxy.streamRawUpload({
      videoId,
      token,
      req,
      res,
    });

    return {
      success: true,
      data,
      meta: {
        requestId: req.correlationId ?? 'unknown',
        timestamp: new Date().toISOString(),
      },
    };
  }
}
