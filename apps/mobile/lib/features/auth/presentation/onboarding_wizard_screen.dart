import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/assets/neira_assets.dart';
import '../../../core/theme/neira_theme.dart';
import '../../contacts/data/phone_hash_util.dart';
import '../../contacts/presentation/find_contacts_screen.dart';
import '../domain/auth_models.dart';
import 'auth_controller.dart';
import 'neira_captcha_widget.dart';

class _AvatarPreset {
  const _AvatarPreset({
    required this.label,
    required this.url,
    required this.icon,
    required this.color,
  });

  final String label;
  final String url;
  final IconData icon;
  final Color color;
}

const List<_AvatarPreset> _kNeiraAvatarPresets = [
  _AvatarPreset(
    label: 'Banda Sea',
    url: 'https://api.dicebear.com/9.x/shapes/png?seed=banda-sea',
    icon: Icons.waves_rounded,
    color: Color(0xFF0EA5A4),
  ),
  _AvatarPreset(
    label: 'Gunung Api',
    url: 'https://api.dicebear.com/9.x/shapes/png?seed=gunung-api',
    icon: Icons.terrain_rounded,
    color: Color(0xFFE07A5F),
  ),
  _AvatarPreset(
    label: 'Fort Belgica',
    url: 'https://api.dicebear.com/9.x/shapes/png?seed=fort-belgica',
    icon: Icons.fort_rounded,
    color: Color(0xFFD97706),
  ),
  _AvatarPreset(
    label: 'Nutmeg',
    url: 'https://api.dicebear.com/9.x/shapes/png?seed=spice-nutmeg',
    icon: Icons.eco_rounded,
    color: Color(0xFF10B981),
  ),
];

const List<String> _kCountryCodes = ['+62', '+60', '+65', '+1', '+44', '+61'];

/// 4-Step User Onboarding Wizard:
/// 1. Register (Required Phone Number + WhatsApp OTP verification)
/// 2. Name + Username + Avatar
/// 3. Set Password (creates verified account & persists JWT session)
/// 4. Ask Import Contacts to Find Users -> Open For You Feed (/feed)
class OnboardingWizardScreen extends ConsumerStatefulWidget {
  const OnboardingWizardScreen({
    super.key,
    this.initialGooglePrefill,
  });

  final GooglePrefillProfile? initialGooglePrefill;

  @override
  ConsumerState<OnboardingWizardScreen> createState() =>
      _OnboardingWizardScreenState();
}

class _OnboardingWizardScreenState
    extends ConsumerState<OnboardingWizardScreen> {
  int _step = 0;

  // Step 1: Phone + WhatsApp OTP + Anti-Bot CAPTCHA
  String _countryCode = '+62';
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();
  final _captchaController = NeiraCaptchaController();
  bool _otpSent = false;
  int _resendCountdown = 0;
  Timer? _resendTimer;
  String? _verifiedPhoneE164;
  String? _otpVerificationToken;

  // Step 2: Name + Username + Avatar
  final _displayNameController = TextEditingController();
  final _usernameController = TextEditingController();
  final _emailController = TextEditingController();
  String _selectedAvatarUrl = _kNeiraAvatarPresets.first.url;
  String? _googleSignupToken;

  // Step 3: Set Password
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  bool _obscurePassword = true;

  String? _localValidationError;

  @override
  void initState() {
    super.initState();
    final prefill = widget.initialGooglePrefill;
    if (prefill != null) {
      _applyGooglePrefill(prefill);
    }
  }

  @override
  void dispose() {
    _resendTimer?.cancel();
    _phoneController.dispose();
    _otpController.dispose();
    _captchaController.dispose();
    _displayNameController.dispose();
    _usernameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  void _applyGooglePrefill(GooglePrefillProfile prefill) {
    _googleSignupToken = prefill.googleSignupToken;
    if (prefill.displayName.isNotEmpty) {
      _displayNameController.text = prefill.displayName;
    }
    if (prefill.email.isNotEmpty) {
      _emailController.text = prefill.email;
      if (_usernameController.text.isEmpty) {
        final suggested = prefill.email
            .split('@')
            .first
            .toLowerCase()
            .replaceAll(RegExp(r'[^a-z0-9_.]'), '');
        if (suggested.length >= 3) {
          _usernameController.text = suggested;
        }
      }
    }
    if (prefill.avatarUrl != null && prefill.avatarUrl!.isNotEmpty) {
      _selectedAvatarUrl = prefill.avatarUrl!;
    }
  }

  String _resolveCandidatePhone() {
    final raw = _phoneController.text.trim();
    if (raw.startsWith('+')) {
      return normalizePhoneToE164(raw);
    }
    final digits = raw.replaceAll(RegExp(r'\D'), '');
    if (digits.startsWith('0')) {
      return normalizePhoneToE164(
        digits,
        defaultCountryCode: _countryCode.replaceAll('+', ''),
      );
    }
    return normalizePhoneToE164('$_countryCode$digits');
  }

  void _startResendTimer(int seconds) {
    _resendTimer?.cancel();
    setState(() => _resendCountdown = seconds);
    _resendTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_resendCountdown <= 1) {
        timer.cancel();
        setState(() => _resendCountdown = 0);
      } else {
        setState(() => _resendCountdown -= 1);
      }
    });
  }

  Future<void> _sendOtp() async {
    setState(() => _localValidationError = null);
    if (!_captchaController.hasInput) {
      setState(() {
        _localValidationError =
            'Please solve the security CAPTCHA before requesting WhatsApp OTP.';
      });
      return;
    }
    final String e164;
    try {
      e164 = _resolveCandidatePhone();
    } on FormatException {
      setState(() {
        _localValidationError =
            'Enter a valid mobile phone number (e.g. 081234567890).';
      });
      return;
    }

    final result = await ref
        .read(authControllerProvider.notifier)
        .requestWhatsAppOtp(
          phone: e164,
          captchaToken: _captchaController.captchaToken,
          captchaChallengeId: _captchaController.captchaToken == null
              ? _captchaController.challengeId
              : null,
          captchaAnswer: _captchaController.captchaToken == null
              ? _captchaController.typedAnswer
              : null,
        );

    if (!mounted) return;
    if (result == null) {
      _captchaController.resetAndRefresh();
      return;
    }
    setState(() {
      _otpSent = true;
      _verifiedPhoneE164 = result.phone;
    });
    // Immediately rotate the single-use CAPTCHA so subsequent "Resend OTP" taps
    // never replay an already-consumed challenge/token.
    _captchaController.resetAndRefresh();
    _startResendTimer(result.resendCooldownSec);
  }

  Future<void> _verifyOtpAndContinue() async {
    setState(() => _localValidationError = null);
    final code = _otpController.text.trim();
    if (code.length != 6) {
      setState(() {
        _localValidationError =
            'Enter the 6-digit verification code sent to your WhatsApp.';
      });
      return;
    }

    final String e164;
    try {
      e164 = _verifiedPhoneE164 ?? _resolveCandidatePhone();
    } on FormatException {
      setState(() => _localValidationError = 'Enter a valid phone number.');
      return;
    }

    final verified = await ref
        .read(authControllerProvider.notifier)
        .verifyWhatsAppOtp(phone: e164, code: code);

    if (!mounted || verified == null) return;
    setState(() {
      _verifiedPhoneE164 = verified.phone;
      _otpVerificationToken = verified.otpVerificationToken;
      _step = 1;
    });
  }

  Future<void> _continueWithGoogle() async {
    setState(() => _localValidationError = null);
    final outcome =
        await ref.read(authControllerProvider.notifier).signInWithGoogle();
    if (!mounted || outcome == null || outcome.cancelled) return;

    if (outcome.requiresTwoFactor && outcome.twoFactorChallenge != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Two-factor verification required — please sign in via the Login screen.',
          ),
        ),
      );
      context.go('/login');
      return;
    }

    if (!outcome.requiresOnboarding && outcome.user != null) {
      context.go('/feed');
      return;
    }
    if (outcome.prefill != null) {
      setState(() => _applyGooglePrefill(outcome.prefill!));
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Google profile linked! Verify your WhatsApp number to complete signup.',
          ),
        ),
      );
    }
  }

  void _validateProfileStep() {
    setState(() => _localValidationError = null);
    final name = _displayNameController.text.trim();
    final username = _usernameController.text.trim().toLowerCase();

    if (name.length < 2) {
      setState(() {
        _localValidationError = 'Display name must be at least 2 characters.';
      });
      return;
    }
    if (!RegExp(r'^[a-z0-9_.]{3,30}$').hasMatch(username)) {
      setState(() {
        _localValidationError =
            'Username must be 3–30 lowercase letters, numbers, dots, or underscores.';
      });
      return;
    }
    _usernameController.text = username;
    setState(() => _step = 2);
  }

  Future<void> _completeRegistration() async {
    setState(() => _localValidationError = null);
    final password = _passwordController.text;
    final confirm = _confirmPasswordController.text;

    if (password.length < 8) {
      setState(() {
        _localValidationError = 'Password must be at least 8 characters.';
      });
      return;
    }
    if (password != confirm) {
      setState(() {
        _localValidationError = 'Passwords do not match.';
      });
      return;
    }

    final phone = _verifiedPhoneE164;
    final otpToken = _otpVerificationToken;
    if (phone == null || otpToken == null) {
      setState(() {
        _step = 0;
        _localValidationError = 'Please verify your WhatsApp phone number first.';
      });
      return;
    }

    final ok = await ref.read(authControllerProvider.notifier).register(
          phone: phone,
          otpVerificationToken: otpToken,
          displayName: _displayNameController.text.trim(),
          username: _usernameController.text.trim().toLowerCase(),
          password: password,
          email: _emailController.text.trim().isEmpty
              ? null
              : _emailController.text.trim(),
          avatarUrl: _selectedAvatarUrl,
          googleSignupToken: _googleSignupToken,
        );

    if (!mounted || !ok) return;
    setState(() => _step = 3);
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final stepTitles = const [
      'Register Phone',
      'Profile & Avatar',
      'Set Password',
      'Find Friends',
    ];
    final errorBanner = _localValidationError ?? auth.errorMessage;

    return Scaffold(
      appBar: AppBar(
        title: Text('Join Neira · ${stepTitles[_step]}'),
        leading: _step > 0 && _step < 3
            ? IconButton(
                icon: const Icon(Icons.arrow_back_rounded),
                onPressed: () {
                  ref.read(authControllerProvider.notifier).clearError();
                  setState(() {
                    _localValidationError = null;
                    _step -= 1;
                  });
                },
              )
            : IconButton(
                icon: const Icon(Icons.close_rounded),
                onPressed: () => context.go('/feed'),
              ),
      ),
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 4, 20, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  LinearProgressIndicator(
                    value: (_step + 1) / 4,
                    minHeight: 6,
                    borderRadius: BorderRadius.circular(99),
                    backgroundColor: NeiraTheme.surfaceElevated,
                    color: NeiraTheme.oceanTeal,
                  ),
                  const SizedBox(height: 8),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        'Step ${_step + 1} of 4',
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: NeiraTheme.oceanTeal,
                        ),
                      ),
                      Text(
                        stepTitles[_step],
                        style: const TextStyle(
                          fontSize: 12,
                          color: NeiraTheme.mutedSlate,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(24, 8, 24, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (errorBanner != null) ...[
                      Container(
                        padding: const EdgeInsets.all(12),
                        margin: const EdgeInsets.only(bottom: 16),
                        decoration: BoxDecoration(
                          color: Colors.redAccent.withValues(alpha: 0.14),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(
                            color: Colors.redAccent.withValues(alpha: 0.4),
                          ),
                        ),
                        child: Text(
                          errorBanner,
                          style: const TextStyle(
                            color: Colors.redAccent,
                            fontSize: 13,
                          ),
                        ),
                      ),
                    ],
                    if (_step == 0) _buildStep1PhoneOtp(auth.isLoading),
                    if (_step == 1) _buildStep2Profile(),
                    if (_step == 2) _buildStep3Password(auth.isLoading),
                    if (_step == 3) _buildStep4ContactsAndFyp(),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildStep1PhoneOtp(bool isLoading) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Verify your WhatsApp number',
          style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 8),
        const Text(
          'A phone number is required to register on Neira. We will send a 6-digit OTP directly to your WhatsApp.',
          style: TextStyle(color: NeiraTheme.mutedSlate, height: 1.4),
        ),
        if (_googleSignupToken != null) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: NeiraTheme.oceanTeal.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(10),
            ),
            child: Row(
              children: [
                const Icon(
                  Icons.check_circle_rounded,
                  size: 16,
                  color: NeiraTheme.oceanTeal,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Google linked (${_emailController.text}) — verify WhatsApp to finish.',
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 20),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: 112,
              child: DropdownButtonFormField<String>(
                initialValue: _countryCode,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Code',
                  border: OutlineInputBorder(),
                  contentPadding: EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 16,
                  ),
                ),
                items: _kCountryCodes
                    .map(
                      (c) => DropdownMenuItem(value: c, child: Text(c)),
                    )
                    .toList(),
                onChanged: (value) {
                  if (value != null) setState(() => _countryCode = value);
                },
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: TextField(
                key: const Key('onboarding_phone_field'),
                controller: _phoneController,
                keyboardType: TextInputType.phone,
                decoration: const InputDecoration(
                  labelText: 'Phone Number *',
                  hintText: '81234567890',
                  border: OutlineInputBorder(),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        NeiraCaptchaWidget(
          purpose: 'REGISTER',
          controller: _captchaController,
        ),
        const SizedBox(height: 14),
        FilledButton.icon(
          key: const Key('onboarding_send_otp_btn'),
          onPressed: (isLoading || _resendCountdown > 0) ? null : _sendOtp,
          icon: const Icon(Icons.chat_rounded),
          label: Text(
            _resendCountdown > 0
                ? 'Resend WhatsApp OTP (${_resendCountdown}s)'
                : (_otpSent ? 'Resend WhatsApp OTP' : 'Send WhatsApp OTP'),
          ),
        ),
        if (_otpSent) ...[
          const SizedBox(height: 22),
          Text(
            'Enter the 6-digit WhatsApp code sent to ${_verifiedPhoneE164 ?? _phoneController.text}',
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: NeiraTheme.oceanTeal,
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            key: const Key('onboarding_otp_field'),
            controller: _otpController,
            keyboardType: TextInputType.number,
            maxLength: 6,
            inputFormatters: [FilteringTextInputFormatter.digitsOnly],
            decoration: const InputDecoration(
              labelText: '6-digit WhatsApp OTP',
              hintText: '123456',
              border: OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: 8),
          FilledButton(
            key: const Key('onboarding_verify_otp_btn'),
            onPressed: isLoading ? null : _verifyOtpAndContinue,
            child: isLoading
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Text('Verify & Continue'),
          ),
        ],
        const SizedBox(height: 24),
        const Row(
          children: [
            Expanded(child: Divider(color: Colors.white12)),
            Padding(
              padding: EdgeInsets.symmetric(horizontal: 12),
              child: Text(
                'OR',
                style: TextStyle(fontSize: 12, color: NeiraTheme.mutedSlate),
              ),
            ),
            Expanded(child: Divider(color: Colors.white12)),
          ],
        ),
        const SizedBox(height: 16),
        OutlinedButton.icon(
          key: const Key('onboarding_google_btn'),
          onPressed: isLoading ? null : _continueWithGoogle,
          icon: const Icon(Icons.g_mobiledata_rounded, size: 24),
          label: const Text('Continue with Google'),
        ),
        const SizedBox(height: 12),
        TextButton(
          onPressed: () => context.go('/login'),
          child: const Text('Already have an account? Sign In'),
        ),
      ],
    );
  }

  Widget _buildStep2Profile() {
    final matchingPreset = _kNeiraAvatarPresets.where(
      (p) => p.url == _selectedAvatarUrl,
    );
    final isPresetAvatar = matchingPreset.isNotEmpty;
    final activePreset =
        isPresetAvatar ? matchingPreset.first : _kNeiraAvatarPresets.first;
    final googleAvatarUrl = widget.initialGooglePrefill?.avatarUrl;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Create your profile',
          style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 8),
        const Text(
          'Pick an avatar, display name, and unique @username for Banda Neira stories.',
          style: TextStyle(color: NeiraTheme.mutedSlate),
        ),
        const SizedBox(height: 20),
        Center(
          child: Column(
            children: [
              CircleAvatar(
                radius: 42,
                backgroundColor: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
                backgroundImage: !isPresetAvatar && _selectedAvatarUrl.isNotEmpty
                    ? NetworkImage(_selectedAvatarUrl)
                    : null,
                child: isPresetAvatar
                    ? Icon(
                        activePreset.icon,
                        size: 38,
                        color: activePreset.color,
                      )
                    : null,
              ),
              const SizedBox(height: 8),
              Text(
                isPresetAvatar ? 'Choose Avatar Style' : 'Google Account Photo',
                style: const TextStyle(fontSize: 12, color: NeiraTheme.mutedSlate),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Wrap(
          alignment: WrapAlignment.center,
          spacing: 10,
          runSpacing: 8,
          children: [
            if (googleAvatarUrl != null && googleAvatarUrl.isNotEmpty)
              ChoiceChip(
                avatar: const Icon(
                  Icons.account_circle_rounded,
                  size: 16,
                  color: NeiraTheme.oceanTeal,
                ),
                label: const Text('Google Photo'),
                selected: _selectedAvatarUrl == googleAvatarUrl,
                onSelected: (_) =>
                    setState(() => _selectedAvatarUrl = googleAvatarUrl),
              ),
            ..._kNeiraAvatarPresets.map((preset) {
              final selected = _selectedAvatarUrl == preset.url;
              return ChoiceChip(
                avatar: Icon(preset.icon, size: 16, color: preset.color),
                label: Text(preset.label),
                selected: selected,
                onSelected: (_) =>
                    setState(() => _selectedAvatarUrl = preset.url),
              );
            }),
          ],
        ),
        const SizedBox(height: 20),
        TextField(
          key: const Key('onboarding_display_name_field'),
          controller: _displayNameController,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(
            labelText: 'Full Name *',
            hintText: 'Alya Pratama',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          key: const Key('onboarding_username_field'),
          controller: _usernameController,
          decoration: const InputDecoration(
            labelText: 'Username *',
            prefixText: '@',
            hintText: 'alya_banda',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          key: const Key('onboarding_email_field'),
          controller: _emailController,
          keyboardType: TextInputType.emailAddress,
          decoration: const InputDecoration(
            labelText: 'Email (Optional)',
            hintText: 'alya@example.com',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 24),
        FilledButton(
          key: const Key('onboarding_profile_next_btn'),
          onPressed: _validateProfileStep,
          child: const Text('Continue to Password'),
        ),
      ],
    );
  }

  Widget _buildStep3Password(bool isLoading) {
    final hasMinLength = _passwordController.text.length >= 8;
    final matches = _passwordController.text.isNotEmpty &&
        _passwordController.text == _confirmPasswordController.text;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Set your password',
          style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 8),
        Text(
          'Secure @${_usernameController.text.trim()} (${_verifiedPhoneE164 ?? ''}) so you can sign in on any device.',
          style: const TextStyle(color: NeiraTheme.mutedSlate),
        ),
        const SizedBox(height: 20),
        TextField(
          key: const Key('onboarding_password_field'),
          controller: _passwordController,
          obscureText: _obscurePassword,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            labelText: 'Password *',
            border: const OutlineInputBorder(),
            suffixIcon: IconButton(
              icon: Icon(
                _obscurePassword
                    ? Icons.visibility_outlined
                    : Icons.visibility_off_outlined,
              ),
              onPressed: () =>
                  setState(() => _obscurePassword = !_obscurePassword),
            ),
          ),
        ),
        const SizedBox(height: 14),
        TextField(
          key: const Key('onboarding_confirm_password_field'),
          controller: _confirmPasswordController,
          obscureText: _obscurePassword,
          onChanged: (_) => setState(() {}),
          decoration: const InputDecoration(
            labelText: 'Confirm Password *',
            border: OutlineInputBorder(),
          ),
        ),
        const SizedBox(height: 14),
        _PasswordRuleRow(
          met: hasMinLength,
          label: 'At least 8 characters',
        ),
        const SizedBox(height: 6),
        _PasswordRuleRow(
          met: matches,
          label: 'Passwords match',
        ),
        const SizedBox(height: 24),
        FilledButton(
          key: const Key('onboarding_create_account_btn'),
          onPressed: isLoading ? null : _completeRegistration,
          child: isLoading
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Create Account'),
        ),
      ],
    );
  }

  Widget _buildStep4ContactsAndFyp() {
    final user = ref.watch(authControllerProvider).user;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Welcome to Neira, @${user?.username ?? _usernameController.text}!',
          style: const TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 8),
        const Text(
          'Import your phone contacts to quickly discover and follow friends before opening your For You feed.',
          style: TextStyle(color: NeiraTheme.mutedSlate, height: 1.4),
        ),
        const SizedBox(height: 16),
        const NeiraIllustrationBanner(
          assetPath: NeiraAssets.contactsFriends,
          height: 132,
        ),
        const SizedBox(height: 16),
        const ContactDiscoveryPanel(),
        const SizedBox(height: 24),
        FilledButton.icon(
          key: const Key('onboarding_open_fyp_btn'),
          onPressed: () => context.go('/feed'),
          icon: const Icon(Icons.play_circle_filled_rounded),
          label: const Text('Open For You Feed'),
        ),
        const SizedBox(height: 8),
        TextButton(
          onPressed: () => context.go('/feed'),
          child: const Text('Skip for now'),
        ),
      ],
    );
  }
}

class _PasswordRuleRow extends StatelessWidget {
  const _PasswordRuleRow({required this.met, required this.label});

  final bool met;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Icon(
          met ? Icons.check_circle_rounded : Icons.radio_button_unchecked,
          size: 16,
          color: met ? NeiraTheme.oceanTeal : NeiraTheme.mutedSlate,
        ),
        const SizedBox(width: 8),
        Text(
          label,
          style: TextStyle(
            fontSize: 12,
            color: met ? NeiraTheme.warmSand : NeiraTheme.mutedSlate,
          ),
        ),
      ],
    );
  }
}
