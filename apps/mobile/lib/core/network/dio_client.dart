import 'dart:math';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../config/env_config.dart';
import '../storage/token_storage.dart';
import 'auth_refresh_interceptor.dart';
import 'client_boot_token_store.dart';
import 'device_identity_service.dart';

final dioProvider = Provider<Dio>((ref) {
  final tokenStorage = ref.watch(tokenStorageProvider);
  final bootTokenStore = ref.watch(clientBootTokenStoreProvider);
  final deviceIdentity = ref.watch(deviceIdentityServiceProvider);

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
  final refreshDio = Dio(baseOptions);

  dio.interceptors.addAll([
    InterceptorsWrapper(
      onRequest: (options, handler) async {
        options.headers['X-Request-Id'] = _generateCorrelationId();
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
        handler.next(options);
      },
    ),
    AuthRefreshInterceptor(
      tokenStorage: tokenStorage,
      dio: dio,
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
