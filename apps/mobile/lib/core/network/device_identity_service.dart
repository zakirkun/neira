import 'dart:convert';
import 'dart:math';

import 'package:cryptography/cryptography.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Standard 12-byte ASN.1 DER SubjectPublicKeyInfo header for Ed25519 (OID 1.3.101.112)
/// followed by 32-byte raw Ed25519 public key = 44 bytes total.
/// Matches Node.js `crypto.createPublicKey({ format: 'der', type: 'spki' })` byte-for-byte.
const List<int> _kEd25519SpkiPrefix = [
  0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00,
];

class DeviceIdentity {
  const DeviceIdentity({
    required this.deviceId,
    required this.publicKeySpkiBase64,
    required this.privateKeySeed,
    required this.publicKeyBytes,
    required this.fingerprint,
  });

  final String deviceId;
  final String publicKeySpkiBase64;
  final List<int> privateKeySeed;
  final List<int> publicKeyBytes;
  final String fingerprint;

  Map<String, dynamic> toJson() => {
        'deviceId': deviceId,
        'publicKeySpkiBase64': publicKeySpkiBase64,
        'seed': base64UrlEncode(privateKeySeed),
        'pub': base64UrlEncode(publicKeyBytes),
        'fingerprint': fingerprint,
      };

  factory DeviceIdentity.fromJson(Map<String, dynamic> json) {
    return DeviceIdentity(
      deviceId: json['deviceId'] as String,
      publicKeySpkiBase64: json['publicKeySpkiBase64'] as String,
      privateKeySeed:
          base64Url.decode(base64Url.normalize(json['seed'] as String)),
      publicKeyBytes:
          base64Url.decode(base64Url.normalize(json['pub'] as String)),
      fingerprint: json['fingerprint'] as String,
    );
  }
}

abstract class DeviceIdentityStorage {
  Future<DeviceIdentity?> load();
  Future<void> save(DeviceIdentity identity);
  Future<void> clear();
}

class SecureDeviceIdentityStorage implements DeviceIdentityStorage {
  SecureDeviceIdentityStorage([FlutterSecureStorage? storage])
      : _storage = storage ?? const FlutterSecureStorage();

  static const _storageKey = 'neira_device_identity_ed25519_v2';
  final FlutterSecureStorage _storage;

  @override
  Future<DeviceIdentity?> load() async {
    final raw = await _storage.read(key: _storageKey);
    if (raw == null || raw.isEmpty) return null;
    try {
      return DeviceIdentity.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> save(DeviceIdentity identity) {
    return _storage.write(
      key: _storageKey,
      value: jsonEncode(identity.toJson()),
    );
  }

  @override
  Future<void> clear() => _storage.delete(key: _storageKey);
}

class InMemoryDeviceIdentityStorage implements DeviceIdentityStorage {
  DeviceIdentity? _identity;

  @override
  Future<DeviceIdentity?> load() async => _identity;

  @override
  Future<void> save(DeviceIdentity identity) async {
    _identity = identity;
  }

  @override
  Future<void> clear() async {
    _identity = null;
  }
}

/// Manages a single persistent cryptographic identity (1 Device = 1 Ed25519 key pair + deviceId)
/// persisted in secure storage so the Gateway can pin this device's public key and enforce
/// 1 active unique token per device with per-request Proof-of-Possession signatures.
class DeviceIdentityService {
  DeviceIdentityService({required this.storage});

  final DeviceIdentityStorage storage;
  final Ed25519 _ed25519 = Ed25519();
  DeviceIdentity? _cached;

  Future<DeviceIdentity> getOrCreateIdentity({
    String appVersion = '1.0.0',
  }) async {
    if (_cached != null) return _cached!;

    final existing = await storage.load();
    if (existing != null) {
      _cached = existing;
      return existing;
    }

    final keyPair = await _ed25519.newKeyPair();
    final privateSeed = await keyPair.extractPrivateKeyBytes();
    final publicKey = await keyPair.extractPublicKey();
    final spkiBytes = _encodeEd25519SpkiDer(publicKey.bytes);

    final rand = Random.secure();
    final deviceHex =
        List.generate(32, (_) => rand.nextInt(16).toRadixString(16)).join();
    final fpSalt =
        List.generate(12, (_) => rand.nextInt(16).toRadixString(16)).join();
    final platform = detectPlatform().toLowerCase();

    final created = DeviceIdentity(
      deviceId: 'neira_dev_$deviceHex',
      publicKeySpkiBase64: _b64UrlNoPad(spkiBytes),
      privateKeySeed: privateSeed,
      publicKeyBytes: publicKey.bytes,
      fingerprint: '$platform:neira-mobile:$appVersion:$fpSalt',
    );

    await storage.save(created);
    _cached = created;
    return created;
  }

  String detectPlatform() {
    if (kIsWeb) return 'WEB';
    if (defaultTargetPlatform == TargetPlatform.iOS) return 'IOS';
    return 'ANDROID';
  }

  String generateNonce() {
    final rand = Random.secure();
    final bytes = List<int>.generate(16, (_) => rand.nextInt(256));
    return _b64UrlNoPad(bytes);
  }

  /// Signs the boot attestation message (`neira:boot:<deviceId>:<timestampSec>:<nonce>`)
  /// sent to `POST /api/v1/auth/client-token`.
  Future<String> signBootAttestation({
    required int timestampSec,
    required String nonce,
  }) async {
    final identity = await getOrCreateIdentity();
    final message = utf8.encode(
      'neira:boot:${identity.deviceId}:$timestampSec:${nonce.trim()}',
    );
    return _signMessage(identity, message);
  }

  /// Signs a per-request Proof-of-Possession signature
  /// (`neira:req:<METHOD>:<PATH>:<timestampSec>:<nonce>:<tokenId>`).
  Future<String> signRequestProof({
    required String method,
    required String path,
    required int timestampSec,
    required String nonce,
    required String tokenId,
  }) async {
    final identity = await getOrCreateIdentity();
    final cleanPath = path.split('?').first.trim();
    final message = utf8.encode(
      'neira:req:${method.toUpperCase()}:$cleanPath:$timestampSec:${nonce.trim()}:$tokenId',
    );
    return _signMessage(identity, message);
  }

  Future<void> resetIdentity() async {
    _cached = null;
    await storage.clear();
  }

  Future<String> _signMessage(DeviceIdentity identity, List<int> message) async {
    final keyPair = SimpleKeyPairData(
      identity.privateKeySeed,
      publicKey: SimplePublicKey(
        identity.publicKeyBytes,
        type: KeyPairType.ed25519,
      ),
      type: KeyPairType.ed25519,
    );
    final sig = await _ed25519.sign(message, keyPair: keyPair);
    return _b64UrlNoPad(sig.bytes);
  }

  Uint8List _encodeEd25519SpkiDer(List<int> rawPublicKey) {
    final out = Uint8List(_kEd25519SpkiPrefix.length + rawPublicKey.length);
    out.setAll(0, _kEd25519SpkiPrefix);
    out.setAll(_kEd25519SpkiPrefix.length, rawPublicKey);
    return out;
  }

  String _b64UrlNoPad(List<int> bytes) {
    return base64UrlEncode(bytes).replaceAll('=', '');
  }
}

final deviceIdentityStorageProvider = Provider<DeviceIdentityStorage>((ref) {
  return SecureDeviceIdentityStorage();
});

final deviceIdentityServiceProvider = Provider<DeviceIdentityService>((ref) {
  return DeviceIdentityService(
    storage: ref.watch(deviceIdentityStorageProvider),
  );
});
