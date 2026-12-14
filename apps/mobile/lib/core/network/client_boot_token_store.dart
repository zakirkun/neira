import 'package:flutter_riverpod/flutter_riverpod.dart';

const String kClientBootTokenHeader = 'X-Neira-Client-Token';
const String kClientDeviceIdHeader = 'X-Neira-Device-Id';
const String kClientTimestampHeader = 'X-Neira-Timestamp';
const String kClientNonceHeader = 'X-Neira-Nonce';
const String kClientSignatureHeader = 'X-Neira-Device-Sig';
const String kNeiraUserAgent = 'NeiraMobile/1.0 (Flutter)';

class ClientBootTokenStore {
  ClientBootTokenStore();

  String? _token;
  String? _tokenId;
  String? _deviceId;
  DateTime? _expiresAt;

  bool get _isExpired =>
      _expiresAt != null && DateTime.now().isAfter(_expiresAt!);

  String? get activeToken => _isExpired ? null : _token;

  String? get activeTokenId => _isExpired ? null : _tokenId;

  String? get activeDeviceId => _isExpired ? null : _deviceId;

  bool get hasValidToken =>
      activeToken != null && activeTokenId != null && activeDeviceId != null;

  void save({
    required String token,
    required String tokenId,
    required String deviceId,
    required int expiresInSec,
  }) {
    _token = token;
    _tokenId = tokenId;
    _deviceId = deviceId;
    // Renew 30 seconds prior to exact expiry
    final safeSeconds = expiresInSec > 45 ? expiresInSec - 30 : expiresInSec;
    _expiresAt = DateTime.now().add(Duration(seconds: safeSeconds));
  }

  void clear() {
    _token = null;
    _tokenId = null;
    _deviceId = null;
    _expiresAt = null;
  }
}

final clientBootTokenStoreProvider = Provider<ClientBootTokenStore>((ref) {
  return ClientBootTokenStore();
});
