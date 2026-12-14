import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import {
  buildBootAttestationMessage,
  buildRequestProofMessage,
} from '@neira/common';
import {
  DeviceTokenService,
  InMemoryDeviceTokenStore,
} from './device-token.service';

function makeDevice(deviceId: string) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeySpkiBase64 = (
    publicKey.export({ format: 'der', type: 'spki' }) as Buffer
  ).toString('base64url');

  return {
    deviceId,
    publicKeySpkiBase64,
    fingerprint: `android:pixel9:${deviceId}`,
    signBoot(timestampSec: number, nonce: string): string {
      const msg = buildBootAttestationMessage({ deviceId, timestampSec, nonce });
      return sign(null, msg, privateKey).toString('base64url');
    },
    signReq(method: string, path: string, timestampSec: number, nonce: string, tokenId: string): string {
      const msg = buildRequestProofMessage({ method, path, timestampSec, nonce, tokenId });
      return sign(null, msg, privateKey).toString('base64url');
    },
  };
}

function makeNonce(): string {
  return randomBytes(16).toString('base64url');
}

test('DeviceTokenService enforces strictly 1 device = 1 active unique token and revokes superseded tokens', async () => {
  const store = new InMemoryDeviceTokenStore();
  const service = new DeviceTokenService(store);
  const deviceA = makeDevice('neira_dev_alpha_100001');
  const ua = 'NeiraMobile/1.0 (Android)';
  const nowSec = Math.floor(Date.now() / 1000);

  // Mint Token #1 for Device A
  const nonce1 = makeNonce();
  const issued1 = await service.issueDeviceToken(
    {
      deviceId: deviceA.deviceId,
      devicePublicKey: deviceA.publicKeySpkiBase64,
      deviceFingerprint: deviceA.fingerprint,
      platform: 'ANDROID',
      appVersion: '1.0.0',
      timestampSec: nowSec,
      nonce: nonce1,
      deviceProofSignature: deviceA.signBoot(nowSec, nonce1),
    },
    { userAgent: ua, ipAddress: '10.0.0.1', nowSec },
  );

  // Token #1 works with valid PoP signature
  const reqNonce1 = makeNonce();
  const verified1 = await service.verifyRequestAttestation({
    token: issued1.clientToken,
    deviceId: deviceA.deviceId,
    timestampHeader: String(nowSec),
    nonce: reqNonce1,
    signature: deviceA.signReq('POST', '/api/v1/auth/login', nowSec, reqNonce1, issued1.tokenId),
    method: 'POST',
    path: '/api/v1/auth/login',
    userAgent: ua,
    nowSec,
  });
  assert.equal(verified1.tokenId, issued1.tokenId);
  assert.equal(verified1.deviceHash, issued1.deviceHash);

  // Replaying the exact same signed request (same nonce) is blocked
  await assert.rejects(
    () =>
      service.verifyRequestAttestation({
        token: issued1.clientToken,
        deviceId: deviceA.deviceId,
        timestampHeader: String(nowSec),
        nonce: reqNonce1,
        signature: deviceA.signReq('POST', '/api/v1/auth/login', nowSec, reqNonce1, issued1.tokenId),
        method: 'POST',
        path: '/api/v1/auth/login',
        userAgent: ua,
        nowSec,
      }),
    (err: unknown) =>
      err instanceof ForbiddenException &&
      (err.getResponse() as { code?: string }).code === 'REPLAY_ATTACK_DETECTED',
  );

  // Mint Token #2 for the SAME Device A — must generate unique token AND immediately revoke Token #1
  const nonce2 = makeNonce();
  const issued2 = await service.issueDeviceToken(
    {
      deviceId: deviceA.deviceId,
      devicePublicKey: deviceA.publicKeySpkiBase64,
      deviceFingerprint: deviceA.fingerprint,
      platform: 'ANDROID',
      appVersion: '1.0.0',
      timestampSec: nowSec,
      nonce: nonce2,
      deviceProofSignature: deviceA.signBoot(nowSec, nonce2),
    },
    { userAgent: ua, ipAddress: '10.0.0.1', nowSec },
  );

  assert.notEqual(issued1.tokenId, issued2.tokenId);
  assert.notEqual(issued1.clientToken, issued2.clientToken);

  // Token #1 is now superseded/revoked even with a fresh valid signature!
  const reqNonceOld = makeNonce();
  await assert.rejects(
    () =>
      service.verifyRequestAttestation({
        token: issued1.clientToken,
        deviceId: deviceA.deviceId,
        timestampHeader: String(nowSec),
        nonce: reqNonceOld,
        signature: deviceA.signReq('POST', '/api/v1/auth/login', nowSec, reqNonceOld, issued1.tokenId),
        method: 'POST',
        path: '/api/v1/auth/login',
        userAgent: ua,
        nowSec,
      }),
    (err: unknown) =>
      err instanceof ForbiddenException &&
      (err.getResponse() as { code?: string }).code === 'DEVICE_TOKEN_SUPERSEDED',
  );

  // Token #2 succeeds
  const reqNonce2 = makeNonce();
  const verified2 = await service.verifyRequestAttestation({
    token: issued2.clientToken,
    deviceId: deviceA.deviceId,
    timestampHeader: String(nowSec),
    nonce: reqNonce2,
    signature: deviceA.signReq('POST', '/api/v1/auth/register', nowSec, reqNonce2, issued2.tokenId),
    method: 'POST',
    path: '/api/v1/auth/register',
    userAgent: ua,
    nowSec,
  });
  assert.equal(verified2.tokenId, issued2.tokenId);

  // Explicit revocation invalidates Token #2 immediately
  const revokeRes = await service.revokeDeviceToken(deviceA.deviceId);
  assert.equal(revokeRes.revoked, true);
  assert.equal(revokeRes.tokenId, issued2.tokenId);

  const reqNonceAfterRevoke = makeNonce();
  await assert.rejects(
    () =>
      service.verifyRequestAttestation({
        token: issued2.clientToken,
        deviceId: deviceA.deviceId,
        timestampHeader: String(nowSec),
        nonce: reqNonceAfterRevoke,
        signature: deviceA.signReq(
          'POST',
          '/api/v1/auth/register',
          nowSec,
          reqNonceAfterRevoke,
          issued2.tokenId,
        ),
        method: 'POST',
        path: '/api/v1/auth/register',
        userAgent: ua,
        nowSec,
      }),
    ForbiddenException,
  );
});

test('DeviceTokenService blocks deviceId hijacking, stolen token replay without private key, and isolates devices', async () => {
  const store = new InMemoryDeviceTokenStore();
  const service = new DeviceTokenService(store);
  const deviceA = makeDevice('neira_dev_victim_200001');
  const attackerSameId = makeDevice('neira_dev_victim_200001'); // different Ed25519 key pair!
  const deviceB = makeDevice('neira_dev_other_300002');
  const ua = 'NeiraMobile/1.0 (iOS)';
  const nowSec = Math.floor(Date.now() / 1000);

  // Legitimate Device A registers & pins its Ed25519 public key
  const nonceA = makeNonce();
  const tokenA = await service.issueDeviceToken(
    {
      deviceId: deviceA.deviceId,
      devicePublicKey: deviceA.publicKeySpkiBase64,
      deviceFingerprint: deviceA.fingerprint,
      platform: 'IOS',
      timestampSec: nowSec,
      nonce: nonceA,
      deviceProofSignature: deviceA.signBoot(nowSec, nonceA),
    },
    { userAgent: ua, ipAddress: '10.0.0.2', nowSec },
  );

  // Attacker attempts to mint a token for Device A's ID with attacker's own Ed25519 key
  const attackerNonce = makeNonce();
  await assert.rejects(
    () =>
      service.issueDeviceToken(
        {
          deviceId: attackerSameId.deviceId,
          devicePublicKey: attackerSameId.publicKeySpkiBase64,
          deviceFingerprint: 'attacker:fp',
          platform: 'IOS',
          timestampSec: nowSec,
          nonce: attackerNonce,
          deviceProofSignature: attackerSameId.signBoot(nowSec, attackerNonce),
        },
        { userAgent: ua, ipAddress: '10.0.0.99', nowSec },
      ),
    (err: unknown) =>
      err instanceof ForbiddenException &&
      (err.getResponse() as { code?: string }).code === 'DEVICE_KEY_MISMATCH',
  );

  // Attacker steals Device A's bearer token string & tries to sign request with attacker's key
  const stolenReqNonce = makeNonce();
  await assert.rejects(
    () =>
      service.verifyRequestAttestation({
        token: tokenA.clientToken,
        deviceId: deviceA.deviceId,
        timestampHeader: String(nowSec),
        nonce: stolenReqNonce,
        signature: attackerSameId.signReq(
          'POST',
          '/api/v1/auth/otp/request',
          nowSec,
          stolenReqNonce,
          tokenA.tokenId,
        ),
        method: 'POST',
        path: '/api/v1/auth/otp/request',
        userAgent: ua,
        nowSec,
      }),
    (err: unknown) =>
      err instanceof ForbiddenException &&
      (err.getResponse() as { code?: string }).code === 'DEVICE_POP_SIGNATURE_INVALID',
  );

  // Independent Device B mints its own unique token without affecting Device A
  const nonceB = makeNonce();
  const tokenB = await service.issueDeviceToken(
    {
      deviceId: deviceB.deviceId,
      devicePublicKey: deviceB.publicKeySpkiBase64,
      deviceFingerprint: deviceB.fingerprint,
      platform: 'IOS',
      timestampSec: nowSec,
      nonce: nonceB,
      deviceProofSignature: deviceB.signBoot(nowSec, nonceB),
    },
    { userAgent: ua, ipAddress: '10.0.0.3', nowSec },
  );

  assert.notEqual(tokenA.deviceHash, tokenB.deviceHash);
  assert.notEqual(tokenA.tokenId, tokenB.tokenId);

  // Both Device A and Device B continue working concurrently with their own isolated keys
  const nA = makeNonce();
  const nB = makeNonce();
  const resA = await service.verifyRequestAttestation({
    token: tokenA.clientToken,
    deviceId: deviceA.deviceId,
    timestampHeader: String(nowSec),
    nonce: nA,
    signature: deviceA.signReq('POST', '/api/v1/auth/login', nowSec, nA, tokenA.tokenId),
    method: 'POST',
    path: '/api/v1/auth/login',
    userAgent: ua,
    nowSec,
  });
  const resB = await service.verifyRequestAttestation({
    token: tokenB.clientToken,
    deviceId: deviceB.deviceId,
    timestampHeader: String(nowSec),
    nonce: nB,
    signature: deviceB.signReq('POST', '/api/v1/auth/login', nowSec, nB, tokenB.tokenId),
    method: 'POST',
    path: '/api/v1/auth/login',
    userAgent: ua,
    nowSec,
  });
  assert.equal(resA.tokenId, tokenA.tokenId);
  assert.equal(resB.tokenId, tokenB.tokenId);
});
