import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' as std_crypto;
import 'package:cryptography/cryptography.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/features/security/data/passkey_crypto_service.dart';

void main() {
  test('PasskeyCryptoService creates valid Ed25519 SPKI credential and signs verifiable WebAuthn assertions', () async {
    final store = InMemoryPasskeyKeyStore();
    final service = PasskeyCryptoService(keyStore: store);

    final reg = await service.createCredential(
      challenge: 'reg-challenge-abc',
      rpId: 'neira.app',
    );

    final spki = base64Url.decode(base64Url.normalize(reg.publicKeySpkiBase64));
    expect(spki.length, 44); // 12-byte Ed25519 SPKI prefix + 32-byte raw public key
    expect(spki.sublist(0, 12), [
      0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
    ]);

    final regClientData = jsonDecode(
      utf8.decode(base64Url.decode(base64Url.normalize(reg.clientDataJsonBase64))),
    ) as Map<String, dynamic>;
    expect(regClientData['type'], 'webauthn.create');
    expect(regClientData['challenge'], 'reg-challenge-abc');

    // Sign assertions & verify counter increments monotonically and Ed25519 signature verifies
    final assertion1 = await service.signAssertion(
      challenge: 'login-challenge-1',
      rpId: 'neira.app',
    );
    final assertion2 = await service.signAssertion(
      challenge: 'login-challenge-2',
      rpId: 'neira.app',
    );

    final authData1 =
        base64Url.decode(base64Url.normalize(assertion1.authenticatorDataBase64));
    final authData2 =
        base64Url.decode(base64Url.normalize(assertion2.authenticatorDataBase64));
    expect(authData1.length, 37);
    expect(authData1[32], 0x05); // UP | UV
    final count1 = ByteData.sublistView(authData1).getUint32(33);
    final count2 = ByteData.sublistView(authData2).getUint32(33);
    expect(count1, 1);
    expect(count2, 2);

    // Cryptographically verify assertion1 with extracted Ed25519 public key
    final clientDataBytes =
        base64Url.decode(base64Url.normalize(assertion1.clientDataJsonBase64));
    final clientDataHash = std_crypto.sha256.convert(clientDataBytes).bytes;
    final payload = Uint8List.fromList([...authData1, ...clientDataHash]);
    final sigBytes =
        base64Url.decode(base64Url.normalize(assertion1.signatureBase64));
    expect(sigBytes.length, 64);

    final pubKey = SimplePublicKey(
      spki.sublist(12),
      type: KeyPairType.ed25519,
    );
    final verified = await Ed25519().verify(
      payload,
      signature: Signature(sigBytes, publicKey: pubKey),
    );
    expect(verified, isTrue);
  });

  test('PasskeyCryptoService defers local key persistence until commitCredential and removes key on delete', () async {
    final store = InMemoryPasskeyKeyStore();
    final service = PasskeyCryptoService(keyStore: store);

    final pending = await service.prepareCredential(
      challenge: 'pending-challenge',
      rpId: 'neira.app',
    );
    // Not committed yet — local store must remain empty if server verify fails
    expect(await service.hasLocalPasskey(), isFalse);

    await service.commitCredential(pending.record);
    expect(await service.hasLocalPasskey(), isTrue);

    await service.deleteLocalCredential(pending.payload.credentialId);
    expect(await service.hasLocalPasskey(), isFalse);
  });
}
