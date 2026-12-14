import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import {
  buildBootAttestationMessage,
  buildRequestProofMessage,
  derivePerDeviceSigningKey,
  resolveGatewayTokenMasterKey,
  signClientBootToken,
  verifyClientBootToken,
  verifyEd25519DeviceSignature,
} from './client-boot-token.util';

function makeDeviceKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spkiB64 = (publicKey.export({ format: 'der', type: 'spki' }) as Buffer).toString('base64url');
  return { spkiB64, privateKey };
}

test('Per-device HKDF key derivation isolates devices and produces unique tokens per mint', () => {
  const master = resolveGatewayTokenMasterKey('a-very-strong-test-master-secret-key-32bytes');
  const keyA = derivePerDeviceSigningKey(master, 'dev-hash-a');
  const keyB = derivePerDeviceSigningKey(master, 'dev-hash-b');
  assert.notEqual(keyA.toString('hex'), keyB.toString('hex'));

  const dev = makeDeviceKeyPair();
  const first = signClientBootToken(
    {
      deviceId: 'neira_dev_1111222233334444',
      devicePublicKey: dev.spkiB64,
      deviceFingerprint: 'android:pixel9:1.0.0',
      platform: 'ANDROID',
      userAgent: 'NeiraMobile/1.0 (Flutter)',
    },
    'a-very-strong-test-master-secret-key-32bytes',
  );
  const second = signClientBootToken(
    {
      deviceId: 'neira_dev_1111222233334444',
      devicePublicKey: dev.spkiB64,
      deviceFingerprint: 'android:pixel9:1.0.0',
      platform: 'ANDROID',
      userAgent: 'NeiraMobile/1.0 (Flutter)',
    },
    'a-very-strong-test-master-secret-key-32bytes',
  );

  assert.notEqual(first.tokenId, second.tokenId);
  assert.notEqual(first.token, second.token);
  assert.ok(first.token.startsWith('ngw_v2.'));

  const verified = verifyClientBootToken(first.token, {
    expectedDeviceId: 'neira_dev_1111222233334444',
    expectedUserAgent: 'NeiraMobile/1.0 (Flutter)',
    masterSecretOverride: 'a-very-strong-test-master-secret-key-32bytes',
  });
  assert.equal(verified.jti, first.tokenId);

  // Wrong deviceId rejected
  assert.throws(
    () =>
      verifyClientBootToken(first.token, {
        expectedDeviceId: 'neira_dev_9999888877776666',
        masterSecretOverride: 'a-very-strong-test-master-secret-key-32bytes',
      }),
    /CLIENT_TOKEN_DEVICE_MISMATCH/,
  );

  // Wrong UA rejected
  assert.throws(
    () =>
      verifyClientBootToken(first.token, {
        expectedUserAgent: 'python-requests/2.31',
        masterSecretOverride: 'a-very-strong-test-master-secret-key-32bytes',
      }),
    /CLIENT_TOKEN_UA_MISMATCH/,
  );

  // Expired token rejected
  assert.throws(
    () =>
      verifyClientBootToken(first.token, {
        masterSecretOverride: 'a-very-strong-test-master-secret-key-32bytes',
        nowSec: verified.exp + 5,
      }),
    /CLIENT_TOKEN_EXPIRED/,
  );
});

test('Ed25519 boot attestation and per-request PoP signatures verify and reject tampering', () => {
  const dev = makeDeviceKeyPair();
  const bootMsg = buildBootAttestationMessage({
    deviceId: 'neira_dev_abcdef1234567890',
    timestampSec: 1797264000,
    nonce: 'nonce-abc-123456',
  });
  const bootSig = sign(null, bootMsg, dev.privateKey).toString('base64url');
  assert.equal(
    verifyEd25519DeviceSignature({
      publicKeySpkiBase64: dev.spkiB64,
      message: bootMsg,
      signatureBase64: bootSig,
    }),
    true,
  );

  const reqMsg = buildRequestProofMessage({
    method: 'POST',
    path: '/api/v1/auth/register?foo=1',
    timestampSec: 1797264010,
    nonce: 'req-nonce-999999',
    tokenId: 'jti-123',
  });
  const reqSig = sign(null, reqMsg, dev.privateKey).toString('base64url');
  assert.equal(
    verifyEd25519DeviceSignature({
      publicKeySpkiBase64: dev.spkiB64,
      message: reqMsg,
      signatureBase64: reqSig,
    }),
    true,
  );

  // Path tampering fails PoP signature verification
  const tamperedMsg = buildRequestProofMessage({
    method: 'POST',
    path: '/api/v1/auth/login',
    timestampSec: 1797264010,
    nonce: 'req-nonce-999999',
    tokenId: 'jti-123',
  });
  assert.equal(
    verifyEd25519DeviceSignature({
      publicKeySpkiBase64: dev.spkiB64,
      message: tamperedMsg,
      signatureBase64: reqSig,
    }),
    false,
  );
});
