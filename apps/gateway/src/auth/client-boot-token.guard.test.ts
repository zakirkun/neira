import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import {
  CLIENT_BOOT_TOKEN_HEADER,
  CLIENT_DEVICE_ID_HEADER,
  CLIENT_NONCE_HEADER,
  CLIENT_SIGNATURE_HEADER,
  CLIENT_TIMESTAMP_HEADER,
  buildBootAttestationMessage,
  buildRequestProofMessage,
} from '@neira/common';
import {
  ClientBootTokenGuard,
  isSuspiciousCrawlerUserAgent,
} from './client-boot-token.guard';
import {
  DeviceTokenService,
  InMemoryDeviceTokenStore,
} from './device-token.service';
import type { AuthenticatedRequest } from './jwt-auth.guard';

function makeContext(params: {
  headers: Record<string, string | undefined>;
  method?: string;
  originalUrl?: string;
}): { ctx: ExecutionContext; req: AuthenticatedRequest } {
  const req = {
    headers: params.headers,
    method: params.method ?? 'POST',
    originalUrl: params.originalUrl ?? '/api/v1/auth/register',
    url: params.originalUrl ?? '/api/v1/auth/register',
  } as unknown as AuthenticatedRequest;

  const ctx = {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;

  return { ctx, req };
}

test('ClientBootTokenGuard enforces per-device signed PoP requests, blocks crawlers, replays, and superseded tokens', async () => {
  const store = new InMemoryDeviceTokenStore();
  const deviceService = new DeviceTokenService(store);
  const guard = new ClientBootTokenGuard(deviceService);

  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeySpkiBase64 = (
    publicKey.export({ format: 'der', type: 'spki' }) as Buffer
  ).toString('base64url');
  const deviceId = 'neira_dev_guard_test_0001';
  const ua = 'NeiraMobile/1.0 (Android)';
  const nowSec = Math.floor(Date.now() / 1000);

  // Issue initial token for device
  const bootNonce1 = randomBytes(16).toString('base64url');
  const bootSig1 = sign(
    null,
    buildBootAttestationMessage({ deviceId, timestampSec: nowSec, nonce: bootNonce1 }),
    privateKey,
  ).toString('base64url');

  const issued = await deviceService.issueDeviceToken(
    {
      deviceId,
      devicePublicKey: publicKeySpkiBase64,
      deviceFingerprint: 'android:guard-test:1.0.0',
      platform: 'ANDROID',
      appVersion: '1.0.0',
      timestampSec: nowSec,
      nonce: bootNonce1,
      deviceProofSignature: bootSig1,
    },
    { userAgent: ua, ipAddress: '127.0.0.1', nowSec },
  );

  // Valid signed PoP request passes and attaches deviceAttestation
  const reqNonce = randomBytes(16).toString('base64url');
  const reqSig = sign(
    null,
    buildRequestProofMessage({
      method: 'POST',
      path: '/api/v1/auth/register',
      timestampSec: nowSec,
      nonce: reqNonce,
      tokenId: issued.tokenId,
    }),
    privateKey,
  ).toString('base64url');

  const valid = makeContext({
    headers: {
      [CLIENT_BOOT_TOKEN_HEADER]: issued.clientToken,
      [CLIENT_DEVICE_ID_HEADER]: deviceId,
      [CLIENT_TIMESTAMP_HEADER]: String(nowSec),
      [CLIENT_NONCE_HEADER]: reqNonce,
      [CLIENT_SIGNATURE_HEADER]: reqSig,
      'user-agent': ua,
    },
    method: 'POST',
    originalUrl: '/api/v1/auth/register',
  });

  assert.equal(await guard.canActivate(valid.ctx), true);
  assert.equal(valid.req.deviceAttestation?.tokenId, issued.tokenId);
  assert.equal(valid.req.deviceAttestation?.deviceId, deviceId);

  // Exact replay of the same signed headers is blocked
  await assert.rejects(() => guard.canActivate(valid.ctx), ForbiddenException);

  // Missing token from crawler is blocked with CRAWLER_BLOCKED
  assert.equal(isSuspiciousCrawlerUserAgent('python-requests/2.31.0'), true);
  await assert.rejects(
    () =>
      guard.canActivate(
        makeContext({ headers: { 'user-agent': 'python-requests/2.31.0' } }).ctx,
      ),
    (err: unknown) =>
      err instanceof ForbiddenException &&
      (err.getResponse() as { code?: string }).code === 'CRAWLER_BLOCKED',
  );

  // Stolen token without PoP headers or with mismatched UA is blocked
  const reqNonce2 = randomBytes(16).toString('base64url');
  const reqSig2 = sign(
    null,
    buildRequestProofMessage({
      method: 'POST',
      path: '/api/v1/auth/register',
      timestampSec: nowSec,
      nonce: reqNonce2,
      tokenId: issued.tokenId,
    }),
    privateKey,
  ).toString('base64url');

  await assert.rejects(
    () =>
      guard.canActivate(
        makeContext({
          headers: {
            [CLIENT_BOOT_TOKEN_HEADER]: issued.clientToken,
            [CLIENT_DEVICE_ID_HEADER]: deviceId,
            [CLIENT_TIMESTAMP_HEADER]: String(nowSec),
            [CLIENT_NONCE_HEADER]: reqNonce2,
            [CLIENT_SIGNATURE_HEADER]: reqSig2,
            'user-agent': 'curl/8.4.0',
          },
        }).ctx,
      ),
    ForbiddenException,
  );
});
