import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:neira_mobile/core/network/client_boot_token_store.dart';
import 'package:neira_mobile/core/network/device_identity_service.dart';
import 'package:neira_mobile/core/storage/token_storage.dart';
import 'package:neira_mobile/features/auth/data/auth_repository.dart';
import 'package:neira_mobile/features/auth/data/google_sign_in_service.dart';
import 'package:neira_mobile/features/auth/domain/auth_models.dart';
import 'package:neira_mobile/features/security/data/passkey_crypto_service.dart';
import 'package:neira_mobile/features/security/data/security_repository.dart';
import 'package:neira_mobile/features/security/domain/security_models.dart';
import 'package:neira_mobile/features/security/presentation/security_settings_screen.dart';
import 'package:neira_mobile/features/splash/data/app_boot_service.dart';
import 'package:neira_mobile/features/splash/presentation/splash_screen.dart';

class _StubGoogleProvider implements GoogleIdTokenProvider {
  @override
  Future<String?> requestIdToken() async => null;
}

class _FakeBootService extends AppBootService {
  _FakeBootService(this._result)
      : super(
          dio: Dio(),
          authRepository: AuthRepository(
            dio: Dio(),
            tokenStorage: InMemoryTokenStorage(),
            googleIdTokenProvider: _StubGoogleProvider(),
            bootTokenStore: ClientBootTokenStore(),
            deviceIdentity: DeviceIdentityService(
              storage: InMemoryDeviceIdentityStorage(),
            ),
          ),
        );

  final BootCheckResult _result;

  @override
  Future<BootCheckResult> runBootSequence({
    void Function(String statusMessage)? onProgress,
  }) async {
    onProgress?.call('Checking network...');
    return _result;
  }
}

class _FakeSecurityRepository extends SecurityRepository {
  _FakeSecurityRepository()
      : super(
          dio: Dio(),
          authRepository: AuthRepository(
            dio: Dio(),
            tokenStorage: InMemoryTokenStorage(),
            googleIdTokenProvider: _StubGoogleProvider(),
            bootTokenStore: ClientBootTokenStore(),
            deviceIdentity: DeviceIdentityService(
              storage: InMemoryDeviceIdentityStorage(),
            ),
          ),
          passkeyCrypto: PasskeyCryptoService(
            keyStore: InMemoryPasskeyKeyStore(),
          ),
        );

  bool _totpEnabled = false;
  final List<PasskeySummary> _passkeys = [];

  @override
  Future<SecurityStatus> getStatus() async {
    return SecurityStatus(
      totpEnabled: _totpEnabled,
      backupCodesRemaining: _totpEnabled ? 8 : 0,
      passkeys: List.unmodifiable(_passkeys),
    );
  }

  @override
  Future<TotpSetupData> setupTotp() async {
    return const TotpSetupData(
      secret: 'JBSWY3DPEHPK3PXP',
      otpauthUri: 'otpauth://totp/Neira:banda_user?secret=JBSWY3DPEHPK3PXP&issuer=Neira',
      issuer: 'Neira',
      accountName: 'banda_user',
    );
  }

  @override
  Future<List<String>> enableTotp({required String code}) async {
    _totpEnabled = true;
    return const ['AB12-CD34', 'EF56-GH78'];
  }

  @override
  Future<PasskeySummary> registerPasskey({
    String deviceName = 'Neira Mobile Passkey',
  }) async {
    final pk = PasskeySummary(
      id: 'pk-1',
      credentialId: 'cred-abc',
      deviceName: deviceName,
      createdAt: '2026-12-14T16:00:00Z',
    );
    _passkeys.add(pk);
    return pk;
  }
}

void main() {
  testWidgets('SplashScreen checks network, anti-bot token, and session then opens FYP',
      (tester) async {
    final bootService = _FakeBootService(
      const BootCheckResult(
        networkReachable: true,
        clientTokenReady: true,
        sessionChecked: true,
        restoredUser: NeiraUser(
          id: 'u-1',
          username: 'banda_stories',
          displayName: 'Banda Stories',
        ),
      ),
    );

    final router = GoRouter(
      initialLocation: '/splash',
      routes: [
        GoRoute(path: '/splash', builder: (_, _) => const SplashScreen()),
        GoRoute(
          path: '/feed',
          builder: (_, _) => const Scaffold(body: Text('SPLASH_TO_FYP_OK')),
        ),
      ],
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [appBootServiceProvider.overrideWithValue(bootService)],
        child: MaterialApp.router(routerConfig: router),
      ),
    );

    expect(find.text('NEIRA'), findsOneWidget);
    await tester.pumpAndSettle(const Duration(milliseconds: 500));
    expect(find.text('SPLASH_TO_FYP_OK'), findsOneWidget);
  });

  testWidgets('SplashScreen shows Retry and Continue controls when offline',
      (tester) async {
    final bootService = _FakeBootService(
      const BootCheckResult(
        networkReachable: false,
        clientTokenReady: false,
        sessionChecked: false,
        networkError: 'Gateway offline',
      ),
    );

    final router = GoRouter(
      initialLocation: '/splash',
      routes: [
        GoRoute(path: '/splash', builder: (_, _) => const SplashScreen()),
        GoRoute(
          path: '/feed',
          builder: (_, _) => const Scaffold(body: Text('OFFLINE_FYP_OK')),
        ),
      ],
    );

    await tester.pumpWidget(
      ProviderScope(
        overrides: [appBootServiceProvider.overrideWithValue(bootService)],
        child: MaterialApp.router(routerConfig: router),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('splash_retry_btn')), findsOneWidget);
    await tester.tap(find.byKey(const Key('splash_continue_offline_btn')));
    await tester.pumpAndSettle();
    expect(find.text('OFFLINE_FYP_OK'), findsOneWidget);
  });

  testWidgets('SecuritySettingsScreen activates 2FA TOTP with backup codes and registers a Passkey',
      (tester) async {
    final fakeSecurity = _FakeSecurityRepository();

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          securityRepositoryProvider.overrideWithValue(fakeSecurity),
        ],
        child: const MaterialApp(home: SecuritySettingsScreen()),
      ),
    );
    await tester.pumpAndSettle();

    // Enable 2FA TOTP
    await tester.tap(find.byKey(const Key('security_setup_2fa_btn')));
    await tester.pumpAndSettle();
    expect(find.textContaining('JBSWY3DPEHPK3PXP'), findsOneWidget);

    await tester.enterText(
      find.byKey(const Key('security_totp_code_field')),
      '123456',
    );
    await tester.ensureVisible(
      find.byKey(const Key('security_confirm_2fa_btn')),
    );
    await tester.tap(find.byKey(const Key('security_confirm_2fa_btn')));
    await tester.pumpAndSettle();

    expect(find.text('Save Your One-Time Backup Codes'), findsOneWidget);
    expect(find.text('AB12-CD34'), findsOneWidget);

    // Register Passkey on device
    await tester.ensureVisible(
      find.byKey(const Key('security_add_passkey_btn')),
    );
    await tester.tap(find.byKey(const Key('security_add_passkey_btn')));
    await tester.pumpAndSettle();

    expect(find.text('This Mobile Device'), findsWidgets);
  });
}
