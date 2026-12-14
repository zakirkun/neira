import 'dart:math';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../config/env_config.dart';
import '../storage/token_storage.dart';
import 'auth_refresh_interceptor.dart';
import 'client_boot_token_store.dart';

final dioProvider = Provider<Dio>((ref) {
  final tokenStorage = ref.watch(tokenStorageProvider);
  final bootTokenStore = ref.watch(clientBootTokenStoreProvider);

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
      onRequest: (options, handler) {
        options.headers['X-Request-Id'] = _generateCorrelationId();
        final clientToken = bootTokenStore.activeToken;
        if (clientToken != null && clientToken.isNotEmpty) {
          options.headers[kClientBootTokenHeader] = clientToken;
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
