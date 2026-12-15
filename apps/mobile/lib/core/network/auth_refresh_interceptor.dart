import 'package:dio/dio.dart';

import '../storage/token_storage.dart';

typedef TokenRefreshFn = Future<({String accessToken, String refreshToken})?> Function(
  String refreshToken,
);

/// QueuedInterceptor guaranteeing single-flight silent refresh on HTTP 401.
/// Concurrent failing requests wait until the rotated access token is saved,
/// then replay automatically using the already-rotated token without invoking
/// `/auth/refresh` a second time (preventing refresh-token reuse revocation).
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
    } else {
      options.headers.remove('Authorization');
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

    // Deduplication check: if another queued 401 already rotated the access token,
    // immediately replay this request with the latest stored token instead of
    // calling /auth/refresh again with an already-rotated token.
    final failedAuthHeader =
        err.requestOptions.headers['Authorization']?.toString();
    final currentAccess = await tokenStorage.getAccessToken();
    if (currentAccess != null &&
        currentAccess.isNotEmpty &&
        failedAuthHeader != null &&
        failedAuthHeader != 'Bearer $currentAccess') {
      try {
        final retryOptions = err.requestOptions;
        retryOptions.extra[_retryExtraKey] = true;
        retryOptions.headers['Authorization'] = 'Bearer $currentAccess';
        final response = await dio.fetch<dynamic>(retryOptions);
        handler.resolve(response);
        return;
      } on DioException catch (retryErr) {
        handler.next(retryErr);
        return;
      } catch (_) {
        handler.next(err);
        return;
      }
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
    } on DioException catch (retryErr) {
      if (retryErr.response?.statusCode == 401) {
        await tokenStorage.clear();
        await onSessionExpired?.call();
      }
      handler.next(retryErr);
    } catch (_) {
      await tokenStorage.clear();
      await onSessionExpired?.call();
      handler.next(err);
    }
  }
}
