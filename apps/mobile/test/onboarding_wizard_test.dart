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
import 'package:neira_mobile/features/auth/presentation/onboarding_wizard_screen.dart';
import 'package:neira_mobile/features/contacts/data/contacts_repository.dart';
import 'package:neira_mobile/features/contacts/domain/matched_contact_user.dart';
import 'package:neira_mobile/features/security/domain/security_models.dart';

// Minimal valid 1x1 transparent PNG data URI for CAPTCHA preview in widget tests
const _kSamplePngDataUrl =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

class _FakeGoogleIdTokenProvider implements GoogleIdTokenProvider {
  @override
  Future<String?> requestIdToken() async => 'fake-google-id-token';
}

class _FakeAuthRepository extends AuthRepository {
  _FakeAuthRepository()
      : super(
          dio: Dio(),
          tokenStorage: InMemoryTokenStorage(),
          googleIdTokenProvider: _FakeGoogleIdTokenProvider(),
          bootTokenStore: ClientBootTokenStore(),
          deviceIdentity: DeviceIdentityService(
            storage: InMemoryDeviceIdentityStorage(),
          ),
        );

  String? lastRegisteredPhone;
  String? lastOtpToken;
  String? lastCaptchaTokenOnOtp;
  String? lastUsername;
  String? lastDisplayName;
  String? lastAvatarUrl;

  @override
  Future<CaptchaChallengeData> requestCaptchaChallenge({
    required String purpose,
  }) async {
    return CaptchaChallengeData(
      challengeId: '11111111-1111-1111-1111-111111111111',
      purpose: purpose,
      imageDataUrl: _kSamplePngDataUrl,
      prompt: 'Enter the 5 characters',
      expiresInSec: 180,
    );
  }

  @override
  Future<CaptchaVerifiedResult> verifyCaptcha({
    required String challengeId,
    required String answer,
  }) async {
    if (answer.trim().toUpperCase() != 'N7K4P') {
      throw Exception('Incorrect CAPTCHA');
    }
    return const CaptchaVerifiedResult(
      captchaToken: 'captcha-token-verified-1234567890',
      purpose: 'REGISTER',
      expiresInSec: 300,
    );
  }

  @override
  Future<OtpRequestResult> requestWhatsAppOtp({
    required String phone,
    String purpose = 'REGISTER',
    String? captchaToken,
    String? captchaChallengeId,
    String? captchaAnswer,
  }) async {
    lastCaptchaTokenOnOtp = captchaToken;
    return OtpRequestResult(
      phone: phone,
      expiresInSec: 300,
      resendCooldownSec: 60,
    );
  }

  @override
  Future<OtpVerifyResult> verifyWhatsAppOtp({
    required String phone,
    required String code,
    String purpose = 'REGISTER',
  }) async {
    if (code != '123456') {
      throw Exception('Invalid verification code');
    }
    return OtpVerifyResult(
      phone: phone,
      otpVerificationToken: 'verified-otp-token-xyz',
      expiresInSec: 900,
    );
  }

  @override
  Future<NeiraUser> register({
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
    lastRegisteredPhone = phone;
    lastOtpToken = otpVerificationToken;
    lastUsername = username;
    lastDisplayName = displayName;
    lastAvatarUrl = avatarUrl;

    return NeiraUser(
      id: 'user-new-1',
      username: username,
      displayName: displayName,
      phone: phone,
      avatarUrl: avatarUrl,
    );
  }
}

class _FakeDeviceContactsSource implements DeviceContactsSource {
  @override
  Future<void> openSettings() async {}

  @override
  Future<DeviceContactsAccessResult> readContacts() async {
    return const DeviceContactsAccessResult(granted: true);
  }
}

class _FakeContactsRepository extends ContactsRepository {
  _FakeContactsRepository()
      : super(
          dio: Dio(),
          deviceContactsSource: _FakeDeviceContactsSource(),
        );

  final List<String> followedUserIds = [];

  @override
  Future<ContactDiscoveryResult> discoverFromDeviceContacts({
    String defaultCountryCode = '62',
  }) async {
    return const ContactDiscoveryResult(
      scannedCount: 12,
      matches: [
        MatchedContactUser(
          id: 'friend-1',
          username: 'banda_explorer',
          displayName: 'Nadia Maluku',
          phoneHash: 'abc123',
          isVerified: true,
          isFollowing: false,
          contactName: 'Nadia (Work)',
        ),
      ],
    );
  }

  @override
  Future<bool> setFollowing({
    required String userId,
    required bool follow,
  }) async {
    if (follow) followedUserIds.add(userId);
    return follow;
  }
}

void main() {
  testWidgets(
    'Onboarding Wizard completes Captcha + WhatsApp OTP -> Name/Username/Avatar -> Password -> Import Contacts -> FYP',
    (tester) async {
      final fakeAuth = _FakeAuthRepository();
      final fakeContacts = _FakeContactsRepository();

      final router = GoRouter(
        initialLocation: '/onboarding',
        routes: [
          GoRoute(
            path: '/onboarding',
            builder: (_, _) => const OnboardingWizardScreen(),
          ),
          GoRoute(
            path: '/feed',
            builder: (_, _) => const Scaffold(
              body: Center(child: Text('FYP_FEED_OPENED')),
            ),
          ),
        ],
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(fakeAuth),
            contactsRepositoryProvider.overrideWithValue(fakeContacts),
          ],
          child: MaterialApp.router(routerConfig: router),
        ),
      );
      await tester.pumpAndSettle();

      // Step 1: Phone + Anti-Bot CAPTCHA + WhatsApp OTP
      expect(find.text('Step 1 of 4'), findsOneWidget);
      await tester.enterText(
        find.byKey(const Key('onboarding_phone_field')),
        '081234567890',
      );
      await tester.enterText(
        find.byKey(const Key('captcha_input_REGISTER')),
        'N7K4P',
      );
      await tester.tap(find.byKey(const Key('captcha_verify_btn_REGISTER')));
      await tester.pumpAndSettle();
      expect(find.text('Human verification passed'), findsOneWidget);

      await tester.ensureVisible(
        find.byKey(const Key('onboarding_send_otp_btn')),
      );
      await tester.tap(find.byKey(const Key('onboarding_send_otp_btn')));
      await tester.pumpAndSettle();
      expect(fakeAuth.lastCaptchaTokenOnOtp, 'captcha-token-verified-1234567890');

      expect(find.byKey(const Key('onboarding_otp_field')), findsOneWidget);
      await tester.enterText(
        find.byKey(const Key('onboarding_otp_field')),
        '123456',
      );
      await tester.ensureVisible(
        find.byKey(const Key('onboarding_verify_otp_btn')),
      );
      await tester.tap(find.byKey(const Key('onboarding_verify_otp_btn')));
      await tester.pumpAndSettle();

      // Step 2: Name + Username + Avatar
      expect(find.text('Step 2 of 4'), findsOneWidget);
      await tester.tap(find.text('Gunung Api'));
      await tester.enterText(
        find.byKey(const Key('onboarding_display_name_field')),
        'Alya Pratama',
      );
      await tester.enterText(
        find.byKey(const Key('onboarding_username_field')),
        'alya_banda',
      );
      await tester.ensureVisible(
        find.byKey(const Key('onboarding_profile_next_btn')),
      );
      await tester.tap(find.byKey(const Key('onboarding_profile_next_btn')));
      await tester.pumpAndSettle();

      // Step 3: Set Password
      expect(find.text('Step 3 of 4'), findsOneWidget);
      await tester.enterText(
        find.byKey(const Key('onboarding_password_field')),
        'NeiraPass2026!',
      );
      await tester.enterText(
        find.byKey(const Key('onboarding_confirm_password_field')),
        'NeiraPass2026!',
      );
      await tester.tap(find.byKey(const Key('onboarding_create_account_btn')));
      await tester.pumpAndSettle();

      expect(fakeAuth.lastRegisteredPhone, '+6281234567890');
      expect(fakeAuth.lastOtpToken, 'verified-otp-token-xyz');
      expect(fakeAuth.lastUsername, 'alya_banda');
      expect(fakeAuth.lastDisplayName, 'Alya Pratama');
      expect(fakeAuth.lastAvatarUrl, contains('gunung-api'));

      // Step 4: Ask Import Contacts to Find Users -> Follow -> Open FYP
      expect(find.text('Step 4 of 4'), findsOneWidget);
      expect(find.text('Welcome to Neira, @alya_banda!'), findsOneWidget);

      await tester.ensureVisible(
        find.text('Import Contacts & Find Friends'),
      );
      await tester.tap(find.text('Import Contacts & Find Friends'));
      await tester.pumpAndSettle();

      expect(find.text('Nadia Maluku'), findsOneWidget);
      expect(find.textContaining('@banda_explorer'), findsOneWidget);

      await tester.ensureVisible(find.text('Follow'));
      await tester.tap(find.text('Follow'));
      await tester.pumpAndSettle();
      expect(find.text('Following'), findsOneWidget);
      expect(fakeContacts.followedUserIds, ['friend-1']);

      await tester.ensureVisible(
        find.byKey(const Key('onboarding_open_fyp_btn')),
      );
      await tester.tap(find.byKey(const Key('onboarding_open_fyp_btn')));
      await tester.pumpAndSettle();

      expect(find.text('FYP_FEED_OPENED'), findsOneWidget);
    },
  );
}
