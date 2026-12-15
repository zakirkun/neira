import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/assets/neira_assets.dart';
import '../../../core/theme/neira_theme.dart';
import '../../security/domain/security_models.dart';
import 'auth_controller.dart';
import 'neira_captcha_widget.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _identifierController = TextEditingController();
  final _passwordController = TextEditingController();
  final _captchaController = NeiraCaptchaController();
  String? _localError;

  @override
  void dispose() {
    _identifierController.dispose();
    _passwordController.dispose();
    _captchaController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    setState(() => _localError = null);
    if (!_captchaController.hasInput) {
      setState(() => _localError = 'Please complete the CAPTCHA security check.');
      return;
    }

    final outcome = await ref.read(authControllerProvider.notifier).login(
          identifier: _identifierController.text.trim(),
          password: _passwordController.text,
          captchaToken: _captchaController.captchaToken,
          captchaChallengeId: _captchaController.captchaToken == null
              ? _captchaController.challengeId
              : null,
          captchaAnswer: _captchaController.captchaToken == null
              ? _captchaController.typedAnswer
              : null,
        );
    if (!mounted) return;
    if (outcome == null) {
      _captchaController.resetAndRefresh();
      return;
    }
    if (outcome.requiresTwoFactor && outcome.twoFactorChallenge != null) {
      await _promptTwoFactorDialog(outcome.twoFactorChallenge!);
      return;
    }
    if (ref.read(authControllerProvider).isAuthenticated) {
      context.go('/feed');
    }
  }

  Future<void> _promptTwoFactorDialog(TwoFactorChallenge challenge) async {
    final codeController = TextEditingController();
    final submitted = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => AlertDialog(
        title: const Text('Two-Factor Verification'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'Enter the 6-digit code from your Authenticator App or one of your backup recovery codes.',
              style: TextStyle(fontSize: 13),
            ),
            const SizedBox(height: 14),
            TextField(
              key: const Key('login_2fa_code_field'),
              controller: codeController,
              decoration: const InputDecoration(
                labelText: '2FA / Backup Code',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('login_2fa_verify_btn'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Verify'),
          ),
        ],
      ),
    );

    final code = codeController.text.trim();
    codeController.dispose();
    if (submitted != true || !mounted || code.isEmpty) return;

    final ok = await ref
        .read(authControllerProvider.notifier)
        .verifyTwoFactorLogin(
          twoFactorChallengeToken: challenge.twoFactorChallengeToken,
          code: code,
        );
    if (!mounted) return;
    if (ok) context.go('/feed');
  }

  Future<void> _signInWithPasskey() async {
    setState(() => _localError = null);
    final rawIdentifier = _identifierController.text.trim();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Confirm Passkey Sign-In'),
        content: Text(
          rawIdentifier.length >= 3
              ? 'Approve signing in to Neira as "$rawIdentifier" using the Passkey stored on this device?'
              : 'Approve signing in to Neira using the Passkey stored on this device?',
          style: const TextStyle(fontSize: 13),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton.icon(
            onPressed: () => Navigator.of(ctx).pop(true),
            icon: const Icon(Icons.fingerprint_rounded, size: 18),
            label: const Text('Approve'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    final ok = await ref
        .read(authControllerProvider.notifier)
        .signInWithPasskey(
          identifier: rawIdentifier.length >= 3 ? rawIdentifier : null,
        );
    if (!mounted) return;
    if (ok) context.go('/feed');
  }

  Future<void> _signInWithGoogle() async {
    setState(() => _localError = null);
    final outcome =
        await ref.read(authControllerProvider.notifier).signInWithGoogle();
    if (!mounted || outcome == null || outcome.cancelled) return;
    if (outcome.requiresTwoFactor && outcome.twoFactorChallenge != null) {
      await _promptTwoFactorDialog(outcome.twoFactorChallenge!);
      return;
    }
    if (!outcome.requiresOnboarding && outcome.user != null) {
      context.go('/feed');
      return;
    }
    if (outcome.prefill != null) {
      context.go('/onboarding', extra: outcome.prefill);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final errorMsg = _localError ?? auth.errorMessage;

    return Scaffold(
      appBar: AppBar(title: const Text('Sign in to Neira')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Center(child: NeiraBrandLogo(size: 68, borderRadius: 20)),
              const SizedBox(height: 16),
              const Text(
                'Welcome back',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 24, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 6),
              const Text(
                'Stories from Banda Neira and beyond.',
                textAlign: TextAlign.center,
                style: TextStyle(color: NeiraTheme.mutedSlate),
              ),
              const SizedBox(height: 22),
              TextField(
                key: const Key('login_identifier_field'),
                controller: _identifierController,
                decoration: const InputDecoration(
                  labelText: 'Phone, Email, or @username',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 14),
              TextField(
                key: const Key('login_password_field'),
                controller: _passwordController,
                obscureText: true,
                decoration: const InputDecoration(
                  labelText: 'Password',
                  border: OutlineInputBorder(),
                ),
              ),
              Align(
                alignment: Alignment.centerRight,
                child: TextButton(
                  key: const Key('login_forgot_password_btn'),
                  onPressed: () => context.push('/forgot-password'),
                  child: const Text('Forgot password?'),
                ),
              ),
              NeiraCaptchaWidget(
                purpose: 'LOGIN',
                controller: _captchaController,
              ),
              if (errorMsg != null) ...[
                const SizedBox(height: 12),
                Text(
                  errorMsg,
                  style: const TextStyle(color: Colors.redAccent, fontSize: 13),
                ),
              ],
              const SizedBox(height: 18),
              FilledButton(
                key: const Key('login_submit_btn'),
                onPressed: auth.isLoading ? null : _submit,
                child: auth.isLoading
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Sign In'),
              ),
              const SizedBox(height: 14),
              OutlinedButton.icon(
                key: const Key('login_passkey_btn'),
                onPressed: auth.isLoading ? null : _signInWithPasskey,
                icon: const Icon(Icons.fingerprint_rounded),
                label: const Text('Sign in with Passkey'),
              ),
              const SizedBox(height: 10),
              OutlinedButton.icon(
                key: const Key('login_google_btn'),
                onPressed: auth.isLoading ? null : _signInWithGoogle,
                icon: const Icon(Icons.g_mobiledata_rounded, size: 24),
                label: const Text('Continue with Google'),
              ),
              const SizedBox(height: 14),
              TextButton(
                key: const Key('login_create_account_btn'),
                onPressed: () => context.go('/onboarding'),
                child: const Text('New to Neira? Register with WhatsApp OTP'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
