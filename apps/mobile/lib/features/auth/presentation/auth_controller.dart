import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/auth_repository.dart';
import '../domain/auth_models.dart';

class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() => const AuthState();

  Future<OtpRequestResult?> requestWhatsAppOtp({required String phone}) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final res = await ref
          .read(authRepositoryProvider)
          .requestWhatsAppOtp(phone: phone);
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
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final res = await ref
          .read(authRepositoryProvider)
          .verifyWhatsAppOtp(phone: phone, code: code);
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

  Future<void> login({
    required String identifier,
    required String password,
  }) async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final user = await ref
          .read(authRepositoryProvider)
          .login(identifier: identifier, password: password);
      state = AuthState(user: user, isLoading: false);
    } catch (e) {
      state = state.copyWith(isLoading: false, errorMessage: _cleanError(e));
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
    String? googleSignupToken,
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
            googleSignupToken: googleSignupToken,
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
    return msg.startsWith('Exception: ') ? msg.substring(11) : msg;
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthState>(
  AuthController.new,
);
