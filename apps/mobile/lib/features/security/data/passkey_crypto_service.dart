import 'dart:convert';
import 'dart:math';
import 'dart:typed_data';

import 'package:crypto/crypto.dart' as std_crypto;
import 'package:cryptography/cryptography.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Standard 12-byte ASN.1 DER SubjectPublicKeyInfo header for Ed25519 (OID 1.3.101.112)
/// followed by 32-byte raw Ed25519 public key = 44 bytes total (WebAuthn COSE alg -8).
const List<int> _kEd25519SpkiPrefix = [
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
];

class LocalPasskeyRecord {
  const LocalPasskeyRecord({
    required this.credentialId,
    required this.privateKeySeed,
    required this.publicKeyBytes,
    required this.signCount,
  });

  final String credentialId;
  final List<int> privateKeySeed;
  final List<int> publicKeyBytes;
  final int signCount;

  Map<String, dynamic> toJson() => {
        'credentialId': credentialId,
        'seed': base64UrlEncode(privateKeySeed),
        'pub': base64UrlEncode(publicKeyBytes),
        'signCount': signCount,
      };

  factory LocalPasskeyRecord.fromJson(Map<String, dynamic> json) {
    return LocalPasskeyRecord(
      credentialId: json['credentialId'] as String,
      privateKeySeed:
          base64Url.decode(base64Url.normalize(json['seed'] as String)),
      publicKeyBytes:
          base64Url.decode(base64Url.normalize(json['pub'] as String)),
      signCount: (json['signCount'] as num?)?.toInt() ?? 0,
    );
  }
}

abstract class PasskeyKeyStore {
  Future<LocalPasskeyRecord?> loadActivePasskey();
  Future<void> saveActivePasskey(LocalPasskeyRecord record);
  Future<void> clear();
}

class SecurePasskeyKeyStore implements PasskeyKeyStore {
  SecurePasskeyKeyStore([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage();

  static const _storageKey = 'neira_active_passkey_ed25519_v1';
  final FlutterSecureStorage _storage;

  @override
  Future<LocalPasskeyRecord?> loadActivePasskey() async {
    final raw = await _storage.read(key: _storageKey);
    if (raw == null || raw.isEmpty) return null;
    try {
      return LocalPasskeyRecord.fromJson(
        jsonDecode(raw) as Map<String, dynamic>,
      );
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> saveActivePasskey(LocalPasskeyRecord record) {
    return _storage.write(key: _storageKey, value: jsonEncode(record.toJson()));
  }

  @override
  Future<void> clear() => _storage.delete(key: _storageKey);
}

class InMemoryPasskeyKeyStore implements PasskeyKeyStore {
  LocalPasskeyRecord? _record;

  @override
  Future<LocalPasskeyRecord?> loadActivePasskey() async => _record;

  @override
  Future<void> saveActivePasskey(LocalPasskeyRecord record) async {
    _record = record;
  }

  @override
  Future<void> clear() async {
    _record = null;
  }
}

class PasskeyRegistrationPayload {
  const PasskeyRegistrationPayload({
    required this.credentialId,
    required this.publicKeySpkiBase64,
    required this.clientDataJsonBase64,
  });

  final String credentialId;
  final String publicKeySpkiBase64;
  final String clientDataJsonBase64;
}

class PasskeyAssertionPayload {
  const PasskeyAssertionPayload({
    required this.credentialId,
    required this.clientDataJsonBase64,
    required this.authenticatorDataBase64,
    required this.signatureBase64,
  });

  final String credentialId;
  final String clientDataJsonBase64;
  final String authenticatorDataBase64;
  final String signatureBase64;
}

/// Standards-based WebAuthn / FIDO2 Ed25519 (COSE alg -8) Passkey client.
/// Generates real Ed25519 key pairs, exports standard 44-byte X.509 SPKI DER public keys,
/// and signs WebAuthn assertions (`authenticatorData || SHA-256(clientDataJSON)`)
/// verified natively by `core-social`.
class PasskeyCryptoService {
  PasskeyCryptoService({required this.keyStore});

  final PasskeyKeyStore keyStore;
  final Ed25519 _ed25519 = Ed25519();

  Future<bool> hasLocalPasskey() async {
    return (await keyStore.loadActivePasskey()) != null;
  }

  Future<PasskeyRegistrationPayload> createCredential({
    required String challenge,
    required String rpId,
  }) async {
    final keyPair = await _ed25519.newKeyPair();
    final privateSeed = await keyPair.extractPrivateKeyBytes();
    final publicKey = await keyPair.extractPublicKey();

    final rand = Random.secure();
    final credIdBytes = List<int>.generate(24, (_) => rand.nextInt(256));
    final credentialId = _b64UrlNoPad(credIdBytes);

    final spkiBytes = _encodeEd25519SpkiDer(publicKey.bytes);
    final clientDataJson = jsonEncode({
      'type': 'webauthn.create',
      'challenge': challenge,
      'origin': 'https://$rpId',
    });

    await keyStore.saveActivePasskey(
      LocalPasskeyRecord(
        credentialId: credentialId,
        privateKeySeed: privateSeed,
        publicKeyBytes: publicKey.bytes,
        signCount: 0,
      ),
    );

    return PasskeyRegistrationPayload(
      credentialId: credentialId,
      publicKeySpkiBase64: _b64UrlNoPad(spkiBytes),
      clientDataJsonBase64: _b64UrlNoPad(utf8.encode(clientDataJson)),
    );
  }

  Future<PasskeyAssertionPayload> signAssertion({
    required String challenge,
    required String rpId,
  }) async {
    final stored = await keyStore.loadActivePasskey();
    if (stored == null) {
      throw StateError(
        'No Passkey is registered on this device yet. Enable a Passkey in Profile > Security first.',
      );
    }

    final nextSignCount = stored.signCount + 1;
    final rpIdHash = std_crypto.sha256.convert(utf8.encode(rpId)).bytes;
    final authData = BytesBuilder(copy: false)
      ..add(rpIdHash)
      ..addByte(0x05) // Flags: User Present (0x01) | User Verified (0x04)
      ..add(_uint32BigEndian(nextSignCount));
    final authDataBytes = authData.toBytes();

    final clientDataJson = jsonEncode({
      'type': 'webauthn.get',
      'challenge': challenge,
      'origin': 'https://$rpId',
    });
    final clientDataBytes = utf8.encode(clientDataJson);
    final clientDataHash = std_crypto.sha256.convert(clientDataBytes).bytes;

    final signedPayload = Uint8List(authDataBytes.length + clientDataHash.length)
      ..setAll(0, authDataBytes)
      ..setAll(authDataBytes.length, clientDataHash);

    final keyPair = SimpleKeyPairData(
      stored.privateKeySeed,
      publicKey: SimplePublicKey(
        stored.publicKeyBytes,
        type: KeyPairType.ed25519,
      ),
      type: KeyPairType.ed25519,
    );
    final sig = await _ed25519.sign(signedPayload, keyPair: keyPair);

    await keyStore.saveActivePasskey(
      LocalPasskeyRecord(
        credentialId: stored.credentialId,
        privateKeySeed: stored.privateKeySeed,
        publicKeyBytes: stored.publicKeyBytes,
        signCount: nextSignCount,
      ),
    );

    return PasskeyAssertionPayload(
      credentialId: stored.credentialId,
      clientDataJsonBase64: _b64UrlNoPad(clientDataBytes),
      authenticatorDataBase64: _b64UrlNoPad(authDataBytes),
      signatureBase64: _b64UrlNoPad(sig.bytes),
    );
  }

  Uint8List _encodeEd25519SpkiDer(List<int> rawPublicKey) {
    final out = Uint8List(_kEd25519SpkiPrefix.length + rawPublicKey.length);
    out.setAll(0, _kEd25519SpkiPrefix);
    out.setAll(_kEd25519SpkiPrefix.length, rawPublicKey);
    return out;
  }

  List<int> _uint32BigEndian(int value) {
    return [
      (value >> 24) & 0xff,
      (value >> 16) & 0xff,
      (value >> 8) & 0xff,
      value & 0xff,
    ];
  }

  String _b64UrlNoPad(List<int> bytes) {
    return base64UrlEncode(bytes).replaceAll('=', '');
  }
}

final passkeyKeyStoreProvider = Provider<PasskeyKeyStore>((ref) {
  return SecurePasskeyKeyStore();
});

final passkeyCryptoServiceProvider = Provider<PasskeyCryptoService>((ref) {
  return PasskeyCryptoService(keyStore: ref.watch(passkeyKeyStoreProvider));
});
