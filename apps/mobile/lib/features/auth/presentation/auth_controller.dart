import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../../security/data/security_repository.dart';
import '../data/auth_repository.dart';
import '../domain/auth_models.dart';

class AuthController extends Notifier<AuthState> {
  StreamSubscription<void>? _expirySub;

  @override
  AuthState build() {
    _expirySub?.cancel();
    final bus = ref.watch(sessionExpiryBusProvider);
    _expirySub = bus.stream.listen((_) {
      if (state.isAuthenticated) {
        state = const AuthState(
          errorMessage: 'Your session expired. Please sign in again.',
        );
      }
    });
    ref.onDispose(() {
      _expirySub?.cancel();
      _expirySub = null;
    });
    return const AuthState();
  }

  void setRestoredUser(NeiraUser? user) {
    if (user == null) return;
    state = AuthState(user: user, isLoading: false);
  }

  void updateUser(NeiraUser user) {
    state = state.copyWith(user: user, clearError: true);
  }

  Future<OtpRequestResult?> requestWhatsAppOtp({
    required String phone,
    String purpose = 'REGISTER',
    String? captchaToken,
    String? captchaChallengeId,
    String? captchaAnswer,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final res = await ref.read(authRepositoryProvider).requestWhatsAppOtp(
            phone: phone,
            purpose: purpose,
            captchaToken: captchaToken,
            captchaChallengeId: captchaChallengeId,
            captchaAnswer: captchaAnswer,
          );
      state = state.copyWith(isLoading: false);
      return res;
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: _cleanError(e),
      );
      return null;
    }
  }

  Future<OtpVerifyResult?> verifyWhatsAppOtp({
    required String phone,
    required String code,
    String purpose = 'REGISTER',
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final res = await ref.read(authRepositoryProvider).verifyWhatsAppOtp(
            phone: phone,
            code: code,
            purpose: purpose,
          );
      state = state.copyWith(isLoading: false);
      return res;
    } catch (e) {
      state = state.copyWith(
        isLoading: false,
        errorMessage: _cleanError(e),
      );
      return null;
    }
  }

  Future<LoginOutcome?> login({
    required String identifier,
    required String password,
    String? captchaToken,
    String? captchaChallengeId,
    String? captchaAnswer,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final outcome = await ref.read(authRepositoryProvider).loginWithOutcome(
            identifier: identifier,
            password: password,
            captchaToken: captchaToken,
            captchaChallengeId: captchaChallengeId,
            captchaAnswer: captchaAnswer,
          );
      if (outcome.user != null) {
        state = AuthState(user: outcome.user, isLoading: false);
      } else {
        state = state.copyWith(isLoading: false);
      }
      return outcome;
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: _cleanError(e));
      return null;
    }
  }

  Future<bool> verifyTwoFactorLogin({
    required String twoFactorChallengeToken,
    required String code,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final user = await ref.read(authRepositoryProvider).verifyTwoFactorLogin(
            twoFactorChallengeToken: twoFactorChallengeToken,
            code: code,
          );
      state = AuthState(user: user, isLoading: false);
      return true;
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: _cleanError(e));
      return false;
    }
  }

  Future<bool> signInWithPasskey({String? identifier}) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final user = await ref
          .read(securityRepositoryProvider)
          .signInWithPasskey(identifier: identifier);
      state = AuthState(user: user, isLoading: false);
      return true;
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: _cleanError(e));
      return false;
    }
  }

  Future<bool> register({
    required String phone,
    required String otpVerificationToken,
    required String username,
    required String displayName,
    required String password,
    String? email,
    String? avatarUrl,
    String? dateOfBirth,
    String? googleSignupToken,
    String? captchaToken,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final user = await ref.read(authRepositoryProvider).register(
            phone: phone,
            otpVerificationToken: otpVerificationToken,
            username: username,
            displayName: displayName,
            password: password,
            email: email,
            avatarUrl: avatarUrl,
            dateOfBirth: dateOfBirth,
            googleSignupToken: googleSignupToken,
            captchaToken: captchaToken,
          );
      state = AuthState(user: user, isLoading: false);
      return true;
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: _cleanError(e));
      return false;
    }
  }

  Future<GoogleSignInOutcome?> signInWithGoogle() async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final outcome =
          await ref.read(authRepositoryProvider).signInWithGoogle();
      if (outcome.user != null) {
        state = AuthState(user: outcome.user, isLoading: false);
      } else {
        state = state.copyWith(isLoading: false);
      }
      return outcome;
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: _cleanError(e));
      return null;
    }
  }

  void clearError() {
    state = state.copyWith(clearError: true);
  }

  Future<void> logout() async {
    await ref.read(authRepositoryProvider).logout();
    state = const AuthState();
  }

  String _cleanError(Object err) {
    final msg = err.toString();
    if (msg.startsWith('Exception: ')) return msg.substring(11);
    if (msg.startsWith('Bad state: ')) return msg.substring(11);
    return msg;
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthState>(
  AuthController.new,
);
