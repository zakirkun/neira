import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../../../core/storage/token_storage.dart';
import '../domain/auth_models.dart';

class AuthRepository {
  AuthRepository({required this.dio, required this.tokenStorage});

  final Dio dio;
  final TokenStorage tokenStorage;

  Future<NeiraUser> login({
    required String identifier,
    required String password,
  }) async {
    final res = await dio.post<Map<String, dynamic>>(
      '/auth/login',
      data: {'identifier': identifier, 'password': password},
    );
    return _persistAuthPayload(res.data!);
  }

  Future<NeiraUser> register({
    required String username,
    required String email,
    required String displayName,
    required String password,
  }) async {
    final res = await dio.post<Map<String, dynamic>>(
      '/auth/register',
      data: {
        'username': username,
        'email': email,
        'displayName': displayName,
        'password': password,
      },
    );
    return _persistAuthPayload(res.data!);
  }

  Future<NeiraUser?> restoreSession() async {
    final token = await tokenStorage.getAccessToken();
    if (token == null || token.isEmpty) return null;
    try {
      final res = await dio.get<Map<String, dynamic>>('/users/me');
      final data = res.data?['data'] as Map<String, dynamic>?;
      return data != null ? NeiraUser.fromJson(data) : null;
    } catch (_) {
      return null;
    }
  }

  Future<void> logout() async {
    final refreshToken = await tokenStorage.getRefreshToken();
    try {
      await dio.post<void>('/auth/logout', data: {'refreshToken': refreshToken});
    } catch (_) {
      // Clear local credentials even if network is offline
    } finally {
      await tokenStorage.clear();
    }
  }

  Future<NeiraUser> _persistAuthPayload(Map<String, dynamic> envelope) async {
    final data = envelope['data'] as Map<String, dynamic>;
    final tokens = data['tokens'] as Map<String, dynamic>;
    final userJson = data['user'] as Map<String, dynamic>;

    await tokenStorage.saveTokens(
      accessToken: tokens['accessToken'] as String,
      refreshToken: tokens['refreshToken'] as String,
    );
    return NeiraUser.fromJson(userJson);
  }
}

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(
    dio: ref.watch(dioProvider),
    tokenStorage: ref.watch(tokenStorageProvider),
  );
});
