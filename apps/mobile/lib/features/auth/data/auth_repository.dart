import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../../../core/storage/token_storage.dart';
import '../domain/auth_models.dart';
import 'google_sign_in_service.dart';

class AuthRepository {
  AuthRepository({
    required this.dio,
    required this.tokenStorage,
    required this.googleIdTokenProvider,
  });

  final Dio dio;
  final TokenStorage tokenStorage;
  final GoogleIdTokenProvider googleIdTokenProvider;

  Future<OtpRequestResult> requestWhatsAppOtp({
    required String phone,
    String purpose = 'REGISTER',
  }) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/otp/request',
        data: {'phone': phone, 'purpose': purpose},
      );
      final data = res.data?['data'] as Map<String, dynamic>;
      return OtpRequestResult.fromJson(data);
    } on DioException catch (e) {
      throw Exception(_extractErrorMessage(e, 'Failed to send WhatsApp OTP'));
    }
  }

  Future<OtpVerifyResult> verifyWhatsAppOtp({
    required String phone,
    required String code,
    String purpose = 'REGISTER',
  }) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/otp/verify',
        data: {'phone': phone, 'code': code, 'purpose': purpose},
      );
      final data = res.data?['data'] as Map<String, dynamic>;
      return OtpVerifyResult.fromJson(data);
    } on DioException catch (e) {
      throw Exception(_extractErrorMessage(e, 'Invalid or expired OTP code'));
    }
  }

  Future<NeiraUser> login({
    required String identifier,
    required String password,
  }) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/login',
        data: {'identifier': identifier, 'password': password},
      );
      return _persistAuthData(res.data!['data'] as Map<String, dynamic>);
    } on DioException catch (e) {
      throw Exception(_extractErrorMessage(e, 'Sign in failed'));
    }
  }

  Future<NeiraUser> register({
    required String phone,
    required String otpVerificationToken,
    required String username,
    required String displayName,
    required String password,
    String? email,
    String? avatarUrl,
    String? googleSignupToken,
  }) async {
    try {
      final trimmedEmail = email?.trim();
      final trimmedAvatar = avatarUrl?.trim();
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/register',
        data: {
          'phone': phone,
          'otpVerificationToken': otpVerificationToken,
          'username': username,
          'displayName': displayName,
          'password': password,
          if (trimmedEmail != null && trimmedEmail.isNotEmpty)
            'email': trimmedEmail,
          if (trimmedAvatar != null && trimmedAvatar.isNotEmpty)
            'avatarUrl': trimmedAvatar,
          'googleSignupToken': ?googleSignupToken,
        },
      );
      return _persistAuthData(res.data!['data'] as Map<String, dynamic>);
    } on DioException catch (e) {
      throw Exception(_extractErrorMessage(e, 'Registration failed'));
    }
  }

  Future<GoogleSignInOutcome> signInWithGoogle() async {
    final idToken = await googleIdTokenProvider.requestIdToken();
    if (idToken == null) {
      return const GoogleSignInOutcome(cancelled: true);
    }

    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/google',
        data: {'idToken': idToken},
      );
      final data = res.data?['data'] as Map<String, dynamic>;
      final isNewUser = data['isNewUser'] as bool? ?? false;

      if (!isNewUser && data['auth'] is Map<String, dynamic>) {
        final user = await _persistAuthData(
          data['auth'] as Map<String, dynamic>,
        );
        return GoogleSignInOutcome(user: user, requiresOnboarding: false);
      }

      final profile = data['googleProfile'] as Map<String, dynamic>?;
      if (profile == null) {
        throw Exception('Google account profile missing from server response');
      }

      return GoogleSignInOutcome(
        requiresOnboarding: true,
        prefill: GooglePrefillProfile(
          email: profile['email'] as String? ?? '',
          displayName: profile['displayName'] as String? ?? '',
          avatarUrl: profile['avatarUrl'] as String?,
          googleSignupToken: profile['googleSignupToken'] as String? ?? '',
        ),
      );
    } on DioException catch (e) {
      throw Exception(_extractErrorMessage(e, 'Google sign-in failed'));
    }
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

  Future<NeiraUser> _persistAuthData(Map<String, dynamic> data) async {
    final tokens = data['tokens'] as Map<String, dynamic>;
    final userJson = data['user'] as Map<String, dynamic>;

    await tokenStorage.saveTokens(
      accessToken: tokens['accessToken'] as String,
      refreshToken: tokens['refreshToken'] as String,
    );
    return NeiraUser.fromJson(userJson);
  }

  String _extractErrorMessage(DioException e, String fallback) {
    final body = e.response?.data;
    if (body is Map<String, dynamic>) {
      final err = body['error'];
      if (err is Map<String, dynamic> && err['message'] is String) {
        return err['message'] as String;
      }
      if (body['message'] is String) {
        return body['message'] as String;
      }
    }
    return e.message ?? fallback;
  }
}

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(
    dio: ref.watch(dioProvider),
    tokenStorage: ref.watch(tokenStorageProvider),
    googleIdTokenProvider: ref.watch(googleIdTokenProvider),
  );
});
