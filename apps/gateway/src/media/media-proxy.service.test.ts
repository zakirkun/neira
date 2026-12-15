import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable, Writable } from 'node:stream';
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { MINIO_BUCKETS } from '@neira/contracts';
import { signMediaUploadTicket } from '@neira/common';
import { MediaProxyService } from './media-proxy.service';
import type { GatewayRedisService } from '../common/redis.service';
import type { AuthenticatedRequest } from '../auth/jwt-auth.guard';

function createMockResponse() {
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];
  let statusCode = 200;

  const writable = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.from(chunk));
      callback();
    },
  });

  const res = Object.assign(writable, {
    setHeader(k: string, v: string) {
      headers[k] = v;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
  }) as unknown as Response;

  return {
    res,
    headers,
    getStatus: () => statusCode,
    getBody: () => Buffer.concat(chunks).toString('utf8'),
  };
}

test('MediaProxyService enforces Redis rate limits before hitting MinIO', async () => {
  let s3Calls = 0;
  const redis = {
    incrementRateLimit: async () => ({ count: 999, ttlSec: 42 }),
  } as unknown as GatewayRedisService;

  const service = new MediaProxyService(redis, {
    send: async () => {
      s3Calls += 1;
      return {};
    },
  });

  const req = Object.assign(new EventEmitter(), {
    ip: '10.0.0.5',
    headers: {},
  }) as unknown as AuthenticatedRequest;
  const mock = createMockResponse();

  await assert.rejects(
    () =>
      service.streamObject({
        bucket: MINIO_BUCKETS.MEDIA,
        rawPath: 'videos/v1/480p/seg_0001.m4s',
        req,
        res: mock.res,
      }),
    (err: unknown) =>
      err instanceof HttpException && err.getStatus() === HttpStatus.TOO_MANY_REQUESTS,
  );
  assert.equal(s3Calls, 0);
  assert.equal(mock.headers['Retry-After'], '42');
});

test('MediaProxyService streams 206 Partial Content from private MinIO with proxy headers', async () => {
  const redis = {
    incrementRateLimit: async () => ({ count: 1, ttlSec: 60 }),
  } as unknown as GatewayRedisService;

  const service = new MediaProxyService(redis, {
    send: async () => ({
      Body: Readable.from([Buffer.from('segment-bytes')]),
      ContentLength: 13,
      ContentRange: 'bytes 0-12/100',
      ETag: '"abc123"',
    }),
  });

  const req = Object.assign(new EventEmitter(), {
    ip: '10.0.0.5',
    headers: { range: 'bytes=0-12' },
  }) as unknown as AuthenticatedRequest;
  const mock = createMockResponse();

  await service.streamObject({
    bucket: MINIO_BUCKETS.MEDIA,
    rawPath: 'videos/v1/480p/seg_0001.m4s',
    req,
    res: mock.res,
  });

  assert.equal(mock.getStatus(), HttpStatus.PARTIAL_CONTENT);
  assert.equal(mock.getBody(), 'segment-bytes');
  assert.equal(mock.headers['X-Neira-Proxy'], 'gateway-media');
  assert.equal(mock.headers['Content-Type'], 'video/iso.segment');
  assert.equal(mock.headers['Content-Range'], 'bytes 0-12/100');
  assert.equal(mock.headers['X-RateLimit-Limit'], '240');
});

test('MediaProxyService streamRawUpload verifies signed ticket, rejects oversize, and streams valid upload', async () => {
  const redis = {
    incrementRateLimit: async () => ({ count: 1, ttlSec: 60 }),
  } as unknown as GatewayRedisService;

  let uploadedKey = '';
  const service = new MediaProxyService(redis, {
    send: async (cmd: unknown) => {
      const c = cmd as { input?: { Key?: string } };
      uploadedKey = c.input?.Key ?? '';
      return { ETag: '"etag-upload-1"' };
    },
  });

  const ticket = signMediaUploadTicket({
    videoId: 'vid-99',
    authorId: 'usr-1',
    rawObjectKey: 'raw/usr-1/vid-99/source.mp4',
    contentType: 'video/mp4',
    maxBytes: 1000,
  });

  const baseReq = (headers: Record<string, string>) =>
    Object.assign(Readable.from([Buffer.from('mp4data')]), {
      ip: '10.0.0.1',
      headers,
    }) as unknown as AuthenticatedRequest;

  // Missing token -> 401
  await assert.rejects(
    () =>
      service.streamRawUpload({
        videoId: 'vid-99',
        token: undefined,
        req: baseReq({ 'content-length': '7' }),
        res: createMockResponse().res,
      }),
    UnauthorizedException,
  );

  // Wrong videoId -> 403
  await assert.rejects(
    () =>
      service.streamRawUpload({
        videoId: 'vid-other',
        token: ticket,
        req: baseReq({ 'content-length': '7' }),
        res: createMockResponse().res,
      }),
    ForbiddenException,
  );

  // Exceeds maxBytes -> 413
  await assert.rejects(
    () =>
      service.streamRawUpload({
        videoId: 'vid-99',
        token: ticket,
        req: baseReq({ 'content-length': '5000' }),
        res: createMockResponse().res,
      }),
    PayloadTooLargeException,
  );

  // Valid upload -> streams straight to MinIO raw bucket
  const result = await service.streamRawUpload({
    videoId: 'vid-99',
    token: ticket,
    req: baseReq({ 'content-length': '7', 'content-type': 'video/mp4' }),
    res: createMockResponse().res,
  });
  assert.equal(uploadedKey, 'raw/usr-1/vid-99/source.mp4');
  assert.equal(result.eTag, '"etag-upload-1"');
  assert.equal(result.bytesUploaded, 7);
});

test('MediaProxyService requires auth on private DM assets and blocks restricted videos or disabled downloads', async () => {
  const blockedKeys = new Set(['video:blocked:vid-private', 'video:nodownload:vid-nodl']);
  const redis = {
    incrementRateLimit: async () => ({ count: 1, ttlSec: 60 }),
    get: async (key: string) => (blockedKeys.has(key) ? '1' : null),
  } as unknown as GatewayRedisService;

  const service = new MediaProxyService(redis, {
    send: async () => ({
      Body: Readable.from([Buffer.from('ok')]),
      ContentLength: 2,
    }),
  });

  // Unauthenticated DM attachment rejected with 401 and Cache-Control: private, no-store
  const anonReq = Object.assign(new EventEmitter(), {
    ip: '10.0.0.5',
    headers: {},
  }) as unknown as AuthenticatedRequest;
  const dmRes = createMockResponse();
  await assert.rejects(
    () =>
      service.streamObject({
        bucket: MINIO_BUCKETS.ASSETS,
        rawPath: 'dm/conv-1/msg-1.webp',
        req: anonReq,
        res: dmRes.res,
      }),
    UnauthorizedException,
  );
  assert.equal(dmRes.headers['Cache-Control'], 'private, no-store');

  // Blocked / removed / private video rejected with 403
  await assert.rejects(
    () =>
      service.streamObject({
        bucket: MINIO_BUCKETS.MEDIA,
        rawPath: 'videos/vid-private/master.m3u8',
        req: anonReq,
        res: createMockResponse().res,
      }),
    ForbiddenException,
  );

  // Disabled download.mp4 rejected with 403
  await assert.rejects(
    () =>
      service.streamObject({
        bucket: MINIO_BUCKETS.MEDIA,
        rawPath: 'videos/vid-nodl/download.mp4',
        req: anonReq,
        res: createMockResponse().res,
      }),
    ForbiddenException,
  );
});

test('MediaProxyService enforces single-use upload ticket jti and rejects replay', async () => {
  const claimed = new Set<string>();
  const redis = {
    incrementRateLimit: async () => ({ count: 1, ttlSec: 60 }),
    setNx: async (k: string) => {
      if (claimed.has(k)) return false;
      claimed.add(k);
      return true;
    },
  } as unknown as GatewayRedisService;

  const service = new MediaProxyService(redis, {
    send: async () => ({ ETag: '"etag-once"' }),
  });

  const ticket = signMediaUploadTicket({
    videoId: 'vid-once',
    authorId: 'usr-1',
    rawObjectKey: 'raw/usr-1/vid-once/source.mp4',
    contentType: 'video/mp4',
    maxBytes: 1000,
  });

  const makeReq = () =>
    Object.assign(Readable.from([Buffer.from('mp4data')]), {
      ip: '10.0.0.1',
      headers: { 'content-length': '7', 'content-type': 'video/mp4' },
    }) as unknown as AuthenticatedRequest;

  const first = await service.streamRawUpload({
    videoId: 'vid-once',
    token: ticket,
    req: makeReq(),
    res: createMockResponse().res,
  });
  assert.equal(first.videoId, 'vid-once');

  // Replaying same ticket must fail with 401 UPLOAD_TICKET_REPLAYED
  await assert.rejects(
    () =>
      service.streamRawUpload({
        videoId: 'vid-once',
        token: ticket,
        req: makeReq(),
        res: createMockResponse().res,
      }),
    UnauthorizedException,
  );
});
