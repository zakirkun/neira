import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_sign_in/google_sign_in.dart';

import '../../../core/config/env_config.dart';

abstract class GoogleIdTokenProvider {
  /// Launches Google Sign-In and returns a verified Google OIDC ID token,
  /// or `null` if the user cancelled the prompt.
  Future<String?> requestIdToken();
}

class NativeGoogleIdTokenProvider implements GoogleIdTokenProvider {
  bool _initialized = false;

  Future<void> _ensureInitialized() async {
    if (_initialized) return;
    final serverClientId = EnvConfig.googleServerClientId.trim();
    await GoogleSignIn.instance.initialize(
      serverClientId: serverClientId.isEmpty ? null : serverClientId,
    );
    _initialized = true;
  }

  @override
  Future<String?> requestIdToken() async {
    await _ensureInitialized();
    try {
      final account = await GoogleSignIn.instance.authenticate();
      final idToken = account.authentication.idToken;
      if (idToken == null || idToken.isEmpty) {
        throw StateError(
          'Google Sign-In did not return an ID token. Ensure NEIRA_GOOGLE_SERVER_CLIENT_ID is configured.',
        );
      }
      return idToken;
    } on GoogleSignInException catch (e) {
      if (e.code == GoogleSignInExceptionCode.canceled ||
          e.code == GoogleSignInExceptionCode.interrupted) {
        return null;
      }
      rethrow;
    }
  }
}

final googleIdTokenProvider = Provider<GoogleIdTokenProvider>((ref) {
  return NativeGoogleIdTokenProvider();
});
