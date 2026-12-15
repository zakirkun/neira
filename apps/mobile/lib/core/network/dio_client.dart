import 'dart:async';
import 'dart:math';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../config/env_config.dart';
import '../storage/token_storage.dart';
import 'auth_refresh_interceptor.dart';
import 'client_boot_token_store.dart';
import 'device_identity_service.dart';

/// Broadcast bus notifying [AuthController] & router whenever silent token refresh
/// fails and the user's session must be cleared.
class SessionExpiryBus {
  final StreamController<void> _controller = StreamController<void>.broadcast();

  Stream<void> get stream => _controller.stream;

  void notifyExpired() {
    if (!_controller.isClosed) {
      _controller.add(null);
    }
  }

  void dispose() {
    _controller.close();
  }
}

final sessionExpiryBusProvider = Provider<SessionExpiryBus>((ref) {
  final bus = SessionExpiryBus();
  ref.onDispose(bus.dispose);
  return bus;
});

/// Signs every outbound Gateway request with a fresh per-request Proof-of-Possession
/// signature (`X-Neira-*`), auto-renews expired device boot tokens in single-flight,
/// strips stale headers prior to retries, and recovers once from HTTP 403 boot-token errors.
class DeviceBootTokenInterceptor extends Interceptor {
  DeviceBootTokenInterceptor({
    required this.bootTokenStore,
    required this.deviceIdentity,
    required this.dio,
    required this.attestationDio,
    this.appVersion = '1.0.0',
  });

  final ClientBootTokenStore bootTokenStore;
  final DeviceIdentityService deviceIdentity;
  final Dio dio;
  final Dio attestationDio;
  final String appVersion;

  static const _bootRetryExtraKey = 'neira_boot_token_retried';

  Future<bool>? _inFlightRenewal;

  static void stripDeviceHeaders(Map<String, dynamic> headers) {
    headers.remove(kClientBootTokenHeader);
    headers.remove(kClientDeviceIdHeader);
    headers.remove(kClientTimestampHeader);
    headers.remove(kClientNonceHeader);
    headers.remove(kClientSignatureHeader);
  }

  static bool _isExemptPath(String path) {
    return path.contains('/auth/client-token') &&
        !path.contains('/auth/client-token/revoke') ||
        path.contains('/health/');
  }

  static bool _isBootTokenRejection(DioException err) {
    if (err.response?.statusCode != 403) return false;
    final data = err.response?.data;
    if (data is! Map<String, dynamic>) return false;
    final error = data['error'];
    final code = (error is Map<String, dynamic> ? error['code'] : data['code'])
        ?.toString()
        .toUpperCase();
    if (code == null || code.isEmpty) return false;
    return code.contains('CLIENT_TOKEN') ||
        code.contains('CLIENT_BOOT_TOKEN') ||
        code.contains('BOOT_TOKEN') ||
        code.contains('DEVICE_TOKEN') ||
        code.contains('DEVICE_SIG') ||
        code.contains('DEVICE_NONCE') ||
        code.contains('DEVICE_PROOF') ||
        code.contains('ANTI_BOT');
  }

  Future<bool> ensureValidBootToken({bool forceRefresh = false}) async {
    if (!forceRefresh && bootTokenStore.hasValidToken) {
      return true;
    }
    final active = _inFlightRenewal;
    if (active != null) {
      return active;
    }
    final future = _renewBootToken();
    _inFlightRenewal = future;
    try {
      return await future;
    } finally {
      if (identical(_inFlightRenewal, future)) {
        _inFlightRenewal = null;
      }
    }
  }

  Future<bool> _renewBootToken() async {
    try {
      final identity = await deviceIdentity.getOrCreateIdentity(
        appVersion: appVersion,
      );
      final timestampSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
      final nonce = deviceIdentity.generateNonce();
      final proofSignature = await deviceIdentity.signBootAttestation(
        timestampSec: timestampSec,
        nonce: nonce,
      );

      final res = await attestationDio.post<Map<String, dynamic>>(
        '/auth/client-token',
        data: {
          'deviceId': identity.deviceId,
          'devicePublicKey': identity.publicKeySpkiBase64,
          'deviceFingerprint': identity.fingerprint,
          'platform': deviceIdentity.detectPlatform(),
          'appVersion': appVersion,
          'timestampSec': timestampSec,
          'nonce': nonce,
          'deviceProofSignature': proofSignature,
        },
      );
      final data = res.data?['data'] as Map<String, dynamic>?;
      final token = data?['clientToken'] as String?;
      final tokenId = data?['tokenId'] as String?;
      final expiresInSec = (data?['expiresInSec'] as num?)?.toInt() ?? 900;
      if (token == null || token.isEmpty || tokenId == null || tokenId.isEmpty) {
        return false;
      }
      bootTokenStore.save(
        token: token,
        tokenId: tokenId,
        deviceId: identity.deviceId,
        expiresInSec: expiresInSec,
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    options.headers['X-Request-Id'] = _generateCorrelationId();
    // Always clear stale PoP headers before signing (critical for 401/403 retries).
    stripDeviceHeaders(options.headers);

    if (!_isExemptPath(options.uri.path)) {
      if (!bootTokenStore.hasValidToken) {
        await ensureValidBootToken();
      }

      final clientToken = bootTokenStore.activeToken;
      final tokenId = bootTokenStore.activeTokenId;
      final deviceId = bootTokenStore.activeDeviceId;

      if (clientToken != null &&
          clientToken.isNotEmpty &&
          tokenId != null &&
          tokenId.isNotEmpty &&
          deviceId != null &&
          deviceId.isNotEmpty) {
        final timestampSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
        final nonce = deviceIdentity.generateNonce();
        final signature = await deviceIdentity.signRequestProof(
          method: options.method,
          path: options.uri.path,
          timestampSec: timestampSec,
          nonce: nonce,
          tokenId: tokenId,
        );

        options.headers[kClientBootTokenHeader] = clientToken;
        options.headers[kClientDeviceIdHeader] = deviceId;
        options.headers[kClientTimestampHeader] = '$timestampSec';
        options.headers[kClientNonceHeader] = nonce;
        options.headers[kClientSignatureHeader] = signature;
      }
    }

    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final alreadyRetried = err.requestOptions.extra[_bootRetryExtraKey] == true;
    if (alreadyRetried ||
        _isExemptPath(err.requestOptions.uri.path) ||
        !_isBootTokenRejection(err)) {
      handler.next(err);
      return;
    }

    bootTokenStore.clear();
    final renewed = await ensureValidBootToken(forceRefresh: true);
    if (!renewed) {
      handler.next(err);
      return;
    }

    try {
      final retryOptions = err.requestOptions;
      retryOptions.extra[_bootRetryExtraKey] = true;
      stripDeviceHeaders(retryOptions.headers);
      final response = await dio.fetch<dynamic>(retryOptions);
      handler.resolve(response);
    } on DioException catch (retryErr) {
      handler.next(retryErr);
    } catch (_) {
      handler.next(err);
    }
  }
}

final dioProvider = Provider<Dio>((ref) {
  final tokenStorage = ref.watch(tokenStorageProvider);
  final bootTokenStore = ref.watch(clientBootTokenStoreProvider);
  final deviceIdentity = ref.watch(deviceIdentityServiceProvider);
  final sessionExpiryBus = ref.watch(sessionExpiryBusProvider);

  final baseOptions = BaseOptions(
    baseUrl: EnvConfig.apiBaseUrl,
    connectTimeout: const Duration(seconds: 8),
    receiveTimeout: const Duration(seconds: 15),
    headers: const {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': kNeiraUserAgent,
    },
  );

  final dio = Dio(baseOptions);
  final attestationDio = Dio(baseOptions);
  final refreshDio = Dio(baseOptions);

  refreshDio.interceptors.add(
    DeviceBootTokenInterceptor(
      bootTokenStore: bootTokenStore,
      deviceIdentity: deviceIdentity,
      dio: refreshDio,
      attestationDio: attestationDio,
    ),
  );

  dio.interceptors.addAll([
    DeviceBootTokenInterceptor(
      bootTokenStore: bootTokenStore,
      deviceIdentity: deviceIdentity,
      dio: dio,
      attestationDio: attestationDio,
    ),
    AuthRefreshInterceptor(
      tokenStorage: tokenStorage,
      dio: dio,
      onSessionExpired: () async {
        sessionExpiryBus.notifyExpired();
      },
      refreshTokens: (refreshToken) async {
        final res = await refreshDio.post<Map<String, dynamic>>(
          '/auth/refresh',
          data: {'refreshToken': refreshToken},
        );
        final tokens = res.data?['data']?['tokens'] as Map<String, dynamic>?;
        final nextAccess = tokens?['accessToken'] as String?;
        final nextRefresh = tokens?['refreshToken'] as String?;
        if (nextAccess == null || nextRefresh == null) return null;
        return (accessToken: nextAccess, refreshToken: nextRefresh);
      },
    ),
  ]);

  return dio;
});

String _generateCorrelationId() {
  final rand = Random.secure();
  final hex = List.generate(12, (_) => rand.nextInt(16).toRadixString(16)).join();
  return 'mob_$hex';
}
