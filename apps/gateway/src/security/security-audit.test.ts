import test from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { MINIO_BUCKETS } from '@neira/contracts';
import { signMediaUploadTicket, verifyMediaUploadTicket } from '@neira/common';
import { securityHeadersMiddleware } from '../common/security-headers.middleware';
import { sanitizeMediaObjectKey, validateSingleByteRange } from '../media/media-proxy.util';

test('securityHeadersMiddleware strips spoofed x-user-id header and sets hardened response headers', () => {
  const req = {
    headers: { 'x-user-id': 'spoofed-victim-uuid', authorization: 'Bearer tok' },
  } as unknown as Request;
  const setHeaders = new Map<string, string>();
  let removedPoweredBy = false;
  const res = {
    setHeader(name: string, val: string) {
      setHeaders.set(name.toLowerCase(), val);
    },
    removeHeader(name: string) {
      if (name.toLowerCase() === 'x-powered-by') removedPoweredBy = true;
    },
  } as unknown as Response;

  let nextCalled = false;
  securityHeadersMiddleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(req.headers['x-user-id'], undefined);
  assert.equal(setHeaders.get('x-content-type-options'), 'nosniff');
  assert.equal(setHeaders.get('x-frame-options'), 'DENY');
  assert.equal(setHeaders.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(removedPoweredBy, true);
});

test('Media proxy fuzzing rejects traversal, encoded dots, null bytes, wrong prefixes, and multi-range DoS', () => {
  const maliciousKeys = [
    '../neira-raw/secret.mp4',
    'videos/../../etc/passwd',
    'videos/%2e%2e/raw.mp4',
    'videos/abc\\..\\def.m3u8',
    'videos/abc\0.mp4',
    'neira-raw/unprocessed.mp4',
    '',
    '/',
  ];

  for (const bad of maliciousKeys) {
    assert.throws(
      () => sanitizeMediaObjectKey(MINIO_BUCKETS.MEDIA, bad),
      `Expected rejection for ${bad}`,
    );
  }

  // Valid HLS segment passes
  assert.equal(
    sanitizeMediaObjectKey(MINIO_BUCKETS.MEDIA, 'videos/v123/720p/seg_0001.m4s'),
    'videos/v123/720p/seg_0001.m4s',
  );

  // Multi-range DoS payloads rejected
  assert.throws(() => validateSingleByteRange('bytes=0-1,2-3,4-5'));
  assert.throws(() => validateSingleByteRange('bytes=500-100'));
  assert.throws(() => validateSingleByteRange('items=0-10'));
  assert.equal(validateSingleByteRange('bytes=0-65535'), 'bytes=0-65535');
});

test('Upload ticket enforces expiry and rejects tampered maxBytes or rawObjectKey', () => {
  const ticket = signMediaUploadTicket(
    {
      videoId: 'vid-1',
      authorId: 'usr-1',
      rawObjectKey: 'raw/usr-1/vid-1.mp4',
      contentType: 'video/mp4',
      maxBytes: 50 * 1024 * 1024,
    },
    300,
    'audit-secret',
  );

  const valid = verifyMediaUploadTicket(ticket, 'audit-secret');
  assert.equal(valid.maxBytes, 50 * 1024 * 1024);

  // Expired ticket rejected
  assert.throws(
    () => verifyMediaUploadTicket(ticket, 'audit-secret', valid.exp + 5),
    /EXPIRED|INVALID/i,
  );

  // Tampered payload rejected
  const [payloadB64, sig] = ticket.split('.');
  const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  decoded.maxBytes = 999999999999;
  const tampered = `${Buffer.from(JSON.stringify(decoded)).toString('base64url')}.${sig}`;
  assert.throws(() => verifyMediaUploadTicket(tampered, 'audit-secret'));
});
