import 'package:dio/dio.dart';

import '../storage/token_storage.dart';

typedef TokenRefreshFn = Future<({String accessToken, String refreshToken})?> Function(
  String refreshToken,
);

/// QueuedInterceptor guaranteeing single-flight silent refresh on HTTP 401.
/// Concurrent failing requests wait until the rotated access token is saved,
/// then replay automatically without triggering token reuse detection.
class AuthRefreshInterceptor extends QueuedInterceptor {
  AuthRefreshInterceptor({
    required this.tokenStorage,
    required this.dio,
    required this.refreshTokens,
    this.onSessionExpired,
  });

  final TokenStorage tokenStorage;
  final Dio dio;
  final TokenRefreshFn refreshTokens;
  final Future<void> Function()? onSessionExpired;

  static const _retryExtraKey = 'neira_auth_retried';

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final accessToken = await tokenStorage.getAccessToken();
    if (accessToken != null && accessToken.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $accessToken';
    }
    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final statusCode = err.response?.statusCode;
    final alreadyRetried = err.requestOptions.extra[_retryExtraKey] == true;
    final isAuthRefreshCall = err.requestOptions.path.contains('/auth/refresh');

    if (statusCode != 401 || alreadyRetried || isAuthRefreshCall) {
      handler.next(err);
      return;
    }

    final storedRefresh = await tokenStorage.getRefreshToken();
    if (storedRefresh == null || storedRefresh.isEmpty) {
      await tokenStorage.clear();
      await onSessionExpired?.call();
      handler.next(err);
      return;
    }

    try {
      final rotated = await refreshTokens(storedRefresh);
      if (rotated == null) {
        await tokenStorage.clear();
        await onSessionExpired?.call();
        handler.next(err);
        return;
      }

      await tokenStorage.saveTokens(
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
      );

      final retryOptions = err.requestOptions;
      retryOptions.extra[_retryExtraKey] = true;
      retryOptions.headers['Authorization'] = 'Bearer ${rotated.accessToken}';

      final response = await dio.fetch<dynamic>(retryOptions);
      handler.resolve(response);
    } catch (_) {
      await tokenStorage.clear();
      await onSessionExpired?.call();
      handler.next(err);
    }
  }
}
