import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/env_config.dart';
import '../../../core/network/dio_client.dart';
import '../../auth/data/auth_repository.dart';
import '../../auth/domain/auth_models.dart';

class BootCheckResult {
  const BootCheckResult({
    required this.networkReachable,
    required this.clientTokenReady,
    required this.sessionChecked,
    this.restoredUser,
    this.networkError,
  });

  final bool networkReachable;
  final bool clientTokenReady;
  final bool sessionChecked;
  final NeiraUser? restoredUser;
  final String? networkError;

  bool get isFullyOnline => networkReachable && clientTokenReady;
}

class AppBootService {
  AppBootService({
    required this.dio,
    required this.authRepository,
  });

  final Dio dio;
  final AuthRepository authRepository;

  /// Runs the 3-stage boot sequence displayed on the Neira Splash Screen:
  /// 1. Network connectivity & Gateway health check (`/health/live`)
  /// 2. Anti-crawler client boot attestation token (`POST /auth/client-token`)
  /// 3. Saved session restoration (`GET /users/me` with silent refresh)
  Future<BootCheckResult> runBootSequence({
    void Function(String statusMessage)? onProgress,
  }) async {
    // 1. Network / Gateway Health Check
    onProgress?.call('Checking network connection...');
    final networkOk = await _checkNetworkHealth();
    if (!networkOk) {
      return const BootCheckResult(
        networkReachable: false,
        clientTokenReady: false,
        sessionChecked: false,
        networkError:
            'Unable to reach Neira Gateway. Check your internet connection or local server.',
      );
    }

    // 2. Anti-Crawler Client Boot Token
    onProgress?.call('Initializing anti-bot security token...');
    var clientTokenOk = false;
    try {
      await authRepository.acquireClientBootToken();
      clientTokenOk = true;
    } catch (_) {
      clientTokenOk = false;
    }

    // 3. Session Verification & Restore
    onProgress?.call('Restoring your session...');
    NeiraUser? restoredUser;
    try {
      restoredUser = await authRepository.restoreSession();
    } catch (_) {
      restoredUser = null;
    }

    return BootCheckResult(
      networkReachable: true,
      clientTokenReady: clientTokenOk,
      sessionChecked: true,
      restoredUser: restoredUser,
    );
  }

  Future<bool> _checkNetworkHealth() async {
    try {
      final apiUri = Uri.parse(EnvConfig.apiBaseUrl);
      final healthUri = apiUri.replace(path: '/health/live', query: null);
      final res = await dio.getUri<dynamic>(
        healthUri,
        options: Options(
          sendTimeout: const Duration(seconds: 3),
          receiveTimeout: const Duration(seconds: 3),
        ),
      );
      return (res.statusCode ?? 0) >= 200 && (res.statusCode ?? 0) < 400;
    } catch (_) {
      return false;
    }
  }
}

final appBootServiceProvider = Provider<AppBootService>((ref) {
  return AppBootService(
    dio: ref.watch(dioProvider),
    authRepository: ref.watch(authRepositoryProvider),
  );
});
