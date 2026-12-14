import 'dart:math';

import 'package:flutter_riverpod/flutter_riverpod.dart';

const String kClientBootTokenHeader = 'X-Neira-Client-Token';
const String kNeiraUserAgent = 'NeiraMobile/1.0 (Flutter)';

class ClientBootTokenStore {
  ClientBootTokenStore({String? initialDeviceId})
      : deviceId = initialDeviceId ?? _generateDeviceId();

  final String deviceId;
  String? _token;
  DateTime? _expiresAt;

  String? get activeToken {
    if (_token == null) return null;
    if (_expiresAt != null && DateTime.now().isAfter(_expiresAt!)) {
      return null;
    }
    return _token;
  }

  bool get hasValidToken => activeToken != null;

  void save({required String token, required int expiresInSec}) {
    _token = token;
    // Renew 30 seconds prior to exact expiry
    final safeSeconds = expiresInSec > 45 ? expiresInSec - 30 : expiresInSec;
    _expiresAt = DateTime.now().add(Duration(seconds: safeSeconds));
  }

  void clear() {
    _token = null;
    _expiresAt = null;
  }

  static String _generateDeviceId() {
    final rand = Random.secure();
    final hex =
        List.generate(16, (_) => rand.nextInt(16).toRadixString(16)).join();
    return 'neira_dev_$hex';
  }
}

final clientBootTokenStoreProvider = Provider<ClientBootTokenStore>((ref) {
  return ClientBootTokenStore();
});
