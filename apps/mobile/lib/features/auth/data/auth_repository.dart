import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/client_boot_token_store.dart';
import '../../../core/network/device_identity_service.dart';
import '../../../core/network/dio_client.dart';
import '../../../core/storage/token_storage.dart';
import '../../security/domain/security_models.dart';
import '../domain/auth_models.dart';
import 'google_sign_in_service.dart';

class LoginOutcome {
  const LoginOutcome({
    this.user,
    this.twoFactorChallenge,
  });

  final NeiraUser? user;
  final TwoFactorChallenge? twoFactorChallenge;

  bool get requiresTwoFactor => twoFactorChallenge != null;
}

class AuthRepository {
  AuthRepository({
    required this.dio,
    required this.tokenStorage,
    required this.googleIdTokenProvider,
    required this.bootTokenStore,
    required this.deviceIdentity,
  });

  final Dio dio;
  final TokenStorage tokenStorage;
  final GoogleIdTokenProvider googleIdTokenProvider;
  final ClientBootTokenStore bootTokenStore;
  final DeviceIdentityService deviceIdentity;

  /// Acquires a hardened per-device `ngw_v2` gateway token (1 device = 1 active unique token)
  /// authenticated by this device's persistent Ed25519 key pair during splash boot.
  Future<String> acquireClientBootToken({
    String? platform,
    String appVersion = '1.0.0',
  }) async {
    try {
      final identity = await deviceIdentity.getOrCreateIdentity(
        appVersion: appVersion,
      );
      final resolvedPlatform = platform ?? deviceIdentity.detectPlatform();
      final timestampSec = DateTime.now().millisecondsSinceEpoch ~/ 1000;
      final nonce = deviceIdentity.generateNonce();
      final proofSignature = await deviceIdentity.signBootAttestation(
        timestampSec: timestampSec,
        nonce: nonce,
      );

      final res = await dio.post<Map<String, dynamic>>(
        '/auth/client-token',
        data: {
          'deviceId': identity.deviceId,
          'devicePublicKey': identity.publicKeySpkiBase64,
          'deviceFingerprint': identity.fingerprint,
          'platform': resolvedPlatform,
          'appVersion': appVersion,
          'timestampSec': timestampSec,
          'nonce': nonce,
          'deviceProofSignature': proofSignature,
        },
      );
      final data = res.data?['data'] as Map<String, dynamic>;
      final token = data['clientToken'] as String;
      final tokenId = data['tokenId'] as String;
      final expiresInSec = (data['expiresInSec'] as num?)?.toInt() ?? 900;
      bootTokenStore.save(
        token: token,
        tokenId: tokenId,
        deviceId: identity.deviceId,
        expiresInSec: expiresInSec,
      );
      return token;
    } on DioException catch (e) {
      throw Exception(
        _extractErrorMessage(e, 'Unable to obtain anti-bot client attestation'),
      );
    }
  }

  Future<void> revokeClientBootToken() async {
    try {
      if (bootTokenStore.hasValidToken) {
        await dio.post<void>('/auth/client-token/revoke');
      }
    } catch (_) {
      // Always clear local token even when offline
    } finally {
      bootTokenStore.clear();
    }
  }

  Future<CaptchaChallengeData> requestCaptchaChallenge({
    required String purpose,
  }) async {
    try {
      if (!bootTokenStore.hasValidToken) {
        try {
          await acquireClientBootToken();
        } catch (_) {
          // Proceed; server will respond with clear error if offline
        }
      }
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/captcha/challenge',
        data: {'purpose': purpose},
      );
      final data = res.data?['data'] as Map<String, dynamic>;
      return CaptchaChallengeData.fromJson(data);
    } on DioException catch (e) {
      throw Exception(
        _extractErrorMessage(e, 'Failed to load CAPTCHA challenge'),
      );
    }
  }

  Future<CaptchaVerifiedResult> verifyCaptcha({
    required String challengeId,
    required String answer,
  }) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/captcha/verify',
        data: {'challengeId': challengeId, 'answer': answer},
      );
      final data = res.data?['data'] as Map<String, dynamic>;
      return CaptchaVerifiedResult.fromJson(data);
    } on DioException catch (e) {
      throw Exception(
        _extractErrorMessage(e, 'Incorrect security code; please try again'),
      );
    }
  }

  Future<OtpRequestResult> requestWhatsAppOtp({
    required String phone,
    String purpose = 'REGISTER',
    String? captchaToken,
    String? captchaChallengeId,
    String? captchaAnswer,
  }) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/otp/request',
        data: {
          'phone': phone,
          'purpose': purpose,
          'captchaToken': ?captchaToken,
          'captchaChallengeId': ?captchaChallengeId,
          'captchaAnswer': ?captchaAnswer,
        },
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

  Future<LoginOutcome> loginWithOutcome({
    required String identifier,
    required String password,
    String? captchaToken,
    String? captchaChallengeId,
    String? captchaAnswer,
  }) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/login',
        data: {
          'identifier': identifier,
          'password': password,
          'captchaToken': ?captchaToken,
          'captchaChallengeId': ?captchaChallengeId,
          'captchaAnswer': ?captchaAnswer,
        },
      );
      final data = res.data?['data'] as Map<String, dynamic>;
      if (data['requiresTwoFactor'] == true) {
        return LoginOutcome(
          twoFactorChallenge: TwoFactorChallenge.fromJson(data),
        );
      }
      final user = await _persistAuthData(data);
      return LoginOutcome(user: user);
    } on DioException catch (e) {
      throw Exception(_extractErrorMessage(e, 'Sign in failed'));
    }
  }

  Future<NeiraUser> login({
    required String identifier,
    required String password,
    String? captchaToken,
  }) async {
    final outcome = await loginWithOutcome(
      identifier: identifier,
      password: password,
      captchaToken: captchaToken,
    );
    if (outcome.user == null) {
      throw Exception('Two-factor authentication required');
    }
    return outcome.user!;
  }

  Future<NeiraUser> verifyTwoFactorLogin({
    required String twoFactorChallengeToken,
    required String code,
  }) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/2fa/verify-login',
        data: {
          'twoFactorChallengeToken': twoFactorChallengeToken,
          'code': code,
        },
      );
      return _persistAuthData(res.data!['data'] as Map<String, dynamic>);
    } on DioException catch (e) {
      throw Exception(_extractErrorMessage(e, 'Invalid 2FA verification code'));
    }
  }

  Future<ForgotPasswordRequestResult> requestPasswordReset({
    required String identifier,
    String? captchaToken,
    String? captchaChallengeId,
    String? captchaAnswer,
  }) async {
    try {
      final res = await dio.post<Map<String, dynamic>>(
        '/auth/forgot-password/request',
        data: {
          'identifier': identifier,
          'captchaToken': ?captchaToken,
          'captchaChallengeId': ?captchaChallengeId,
          'captchaAnswer': ?captchaAnswer,
        },
      );
      final data = res.data?['data'] as Map<String, dynamic>;
      return ForgotPasswordRequestResult.fromJson(data);
    } on DioException catch (e) {
      throw Exception(
        _extractErrorMessage(e, 'Failed to start password reset'),
      );
    }
  }

  Future<void> resetPassword({
    required String phone,
    required String code,
    required String newPassword,
  }) async {
    try {
      await dio.post<Map<String, dynamic>>(
        '/auth/forgot-password/reset',
        data: {
          'phone': phone,
          'code': code,
          'newPassword': newPassword,
        },
      );
    } on DioException catch (e) {
      throw Exception(_extractErrorMessage(e, 'Failed to reset password'));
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
    String? captchaToken,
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
          'captchaToken': ?captchaToken,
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

  Future<NeiraUser> persistAuthPayload(Map<String, dynamic> data) =>
      _persistAuthData(data);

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
    bootTokenStore: ref.watch(clientBootTokenStoreProvider),
    deviceIdentity: ref.watch(deviceIdentityServiceProvider),
  );
});
