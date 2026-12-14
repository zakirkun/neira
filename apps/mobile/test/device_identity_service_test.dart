import 'dart:convert';

import 'package:cryptography/cryptography.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/core/network/client_boot_token_store.dart';
import 'package:neira_mobile/core/network/device_identity_service.dart';

void main() {
  test(
    'DeviceIdentityService persists a unique 1-per-device Ed25519 identity and signs verifiable boot & request proofs',
    () async {
      final storageA = InMemoryDeviceIdentityStorage();
      final serviceA1 = DeviceIdentityService(storage: storageA);
      final idA1 = await serviceA1.getOrCreateIdentity();

      // Reloading from the same storage returns the exact same device identity (1 device = 1 identity)
      final serviceA2 = DeviceIdentityService(storage: storageA);
      final idA2 = await serviceA2.getOrCreateIdentity();
      expect(idA2.deviceId, idA1.deviceId);
      expect(idA2.publicKeySpkiBase64, idA1.publicKeySpkiBase64);
      expect(idA1.deviceId.startsWith('neira_dev_'), isTrue);

      // A second device generates a completely distinct deviceId and Ed25519 key pair
      final serviceB = DeviceIdentityService(
        storage: InMemoryDeviceIdentityStorage(),
      );
      final idB = await serviceB.getOrCreateIdentity();
      expect(idB.deviceId, isNot(idA1.deviceId));
      expect(idB.publicKeySpkiBase64, isNot(idA1.publicKeySpkiBase64));

      // SPKI DER public key must be 44 bytes with standard Ed25519 ASN.1 prefix
      final spkiBytes = base64Url.decode(
        base64Url.normalize(idA1.publicKeySpkiBase64),
      );
      expect(spkiBytes.length, 44);
      expect(
        spkiBytes.sublist(0, 12),
        [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00],
      );

      final ed25519 = Ed25519();
      final pubKey = SimplePublicKey(
        spkiBytes.sublist(12),
        type: KeyPairType.ed25519,
      );

      // Verify boot attestation signature matches backend format
      const ts = 1797264000;
      final bootNonce = serviceA1.generateNonce();
      expect(bootNonce.length, greaterThanOrEqualTo(16));
      final bootSigB64 = await serviceA1.signBootAttestation(
        timestampSec: ts,
        nonce: bootNonce,
      );
      final bootSigBytes = base64Url.decode(base64Url.normalize(bootSigB64));
      expect(bootSigBytes.length, 64);

      final bootValid = await ed25519.verify(
        utf8.encode('neira:boot:${idA1.deviceId}:$ts:$bootNonce'),
        signature: Signature(bootSigBytes, publicKey: pubKey),
      );
      expect(bootValid, isTrue);

      // Verify per-request PoP signature strips query string and binds method, path, ts, nonce, tokenId
      final reqNonce = serviceA1.generateNonce();
      expect(reqNonce, isNot(bootNonce));
      const tokenId = 'tok_unique_jti_12345';
      final reqSigB64 = await serviceA1.signRequestProof(
        method: 'post',
        path: '/api/v1/auth/login?source=splash',
        timestampSec: ts,
        nonce: reqNonce,
        tokenId: tokenId,
      );
      final reqSigBytes = base64Url.decode(base64Url.normalize(reqSigB64));
      final reqValid = await ed25519.verify(
        utf8.encode(
          'neira:req:POST:/api/v1/auth/login:$ts:$reqNonce:$tokenId',
        ),
        signature: Signature(reqSigBytes, publicKey: pubKey),
      );
      expect(reqValid, isTrue);
    },
  );

  test('ClientBootTokenStore tracks active unique token, tokenId, and deviceId with safe expiry', () {
    final store = ClientBootTokenStore();
    expect(store.hasValidToken, isFalse);

    store.save(
      token: 'ngw_v2.payload.sig',
      tokenId: 'jti-abc-123',
      deviceId: 'neira_dev_1234567890',
      expiresInSec: 900,
    );
    expect(store.hasValidToken, isTrue);
    expect(store.activeToken, 'ngw_v2.payload.sig');
    expect(store.activeTokenId, 'jti-abc-123');
    expect(store.activeDeviceId, 'neira_dev_1234567890');

    store.clear();
    expect(store.hasValidToken, isFalse);
    expect(store.activeToken, isNull);
  });
}
