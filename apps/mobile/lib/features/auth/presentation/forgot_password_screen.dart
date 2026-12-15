import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../data/auth_repository.dart';
import 'neira_captcha_widget.dart';

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _identifierController = TextEditingController();
  final _otpController = TextEditingController();
  final _newPasswordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  final _captchaController = NeiraCaptchaController();

  bool _otpRequested = false;
  bool _loading = false;
  String? _resetToken;
  String? _maskedPhone;
  String? _error;

  @override
  void dispose() {
    _identifierController.dispose();
    _otpController.dispose();
    _newPasswordController.dispose();
    _confirmPasswordController.dispose();
    _captchaController.dispose();
    super.dispose();
  }

  Future<void> _requestReset() async {
    final identifier = _identifierController.text.trim();
    if (identifier.length < 3) {
      setState(() => _error = 'Enter your phone number, email, or @username.');
      return;
    }
    if (!_captchaController.hasInput) {
      setState(() => _error = 'Please solve the CAPTCHA security check first.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final res = await ref.read(authRepositoryProvider).requestPasswordReset(
            identifier: identifier,
            captchaToken: _captchaController.captchaToken,
            captchaChallengeId: _captchaController.captchaToken == null
                ? _captchaController.challengeId
                : null,
            captchaAnswer: _captchaController.captchaToken == null
                ? _captchaController.typedAnswer
                : null,
          );
      if (!mounted) return;
      setState(() {
        _loading = false;
        _otpRequested = true;
        _resetToken = res.resetToken;
        _maskedPhone = res.phoneMasked;
      });
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString();
      _captchaController.resetAndRefresh();
      setState(() {
        _loading = false;
        _error = msg.startsWith('Exception: ') ? msg.substring(11) : msg;
      });
    }
  }

  Future<void> _submitReset() async {
    final code = _otpController.text.trim();
    final pass = _newPasswordController.text;
    final confirm = _confirmPasswordController.text;

    if (code.length != 6) {
      setState(() => _error = 'Enter the 6-digit WhatsApp OTP code.');
      return;
    }
    if (pass.length < 8) {
      setState(() => _error = 'New password must be at least 8 characters.');
      return;
    }
    if (pass != confirm) {
      setState(() => _error = 'Passwords do not match.');
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      await ref.read(authRepositoryProvider).resetPassword(
            resetToken: _resetToken,
            phone: (_resetToken == null || _resetToken!.isEmpty)
                ? _identifierController.text.trim()
                : null,
            code: code,
            newPassword: pass,
          );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Password reset successfully. Sign in with your new password.'),
        ),
      );
      context.go('/login');
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString();
      setState(() {
        _loading = false;
        _error = msg.startsWith('Exception: ') ? msg.substring(11) : msg;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Reset Password')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Recover your Neira account',
                style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 8),
              Text(
                _otpRequested
                    ? 'Enter the 6-digit WhatsApp OTP sent to ${_maskedPhone ?? 'your WhatsApp number'} and choose a new password.'
                    : 'Complete the security check and we will send a 6-digit reset OTP to your verified WhatsApp number.',
                style: const TextStyle(color: NeiraTheme.mutedSlate, height: 1.4),
              ),
              const SizedBox(height: 20),
              if (_error != null) ...[
                Container(
                  padding: const EdgeInsets.all(12),
                  margin: const EdgeInsets.only(bottom: 14),
                  decoration: BoxDecoration(
                    color: Colors.redAccent.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: Colors.redAccent, fontSize: 13),
                  ),
                ),
              ],
              if (!_otpRequested) ...[
                TextField(
                  key: const Key('forgot_identifier_field'),
                  controller: _identifierController,
                  decoration: const InputDecoration(
                    labelText: 'Phone, Email, or @username',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 16),
                NeiraCaptchaWidget(
                  purpose: 'FORGOT_PASSWORD',
                  controller: _captchaController,
                ),
                const SizedBox(height: 20),
                FilledButton.icon(
                  key: const Key('forgot_send_otp_btn'),
                  onPressed: _loading ? null : _requestReset,
                  icon: const Icon(Icons.chat_rounded),
                  label: _loading
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Send WhatsApp Reset Code'),
                ),
              ] else ...[
                TextField(
                  key: const Key('forgot_otp_field'),
                  controller: _otpController,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  decoration: const InputDecoration(
                    labelText: '6-digit WhatsApp OTP',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  key: const Key('forgot_new_password_field'),
                  controller: _newPasswordController,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: 'New Password (8+ chars)',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  key: const Key('forgot_confirm_password_field'),
                  controller: _confirmPasswordController,
                  obscureText: true,
                  decoration: const InputDecoration(
                    labelText: 'Confirm New Password',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 20),
                FilledButton(
                  key: const Key('forgot_submit_reset_btn'),
                  onPressed: _loading ? null : _submitReset,
                  child: _loading
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Update Password'),
                ),
                const SizedBox(height: 10),
                TextButton(
                  key: const Key('forgot_change_account_btn'),
                  onPressed: _loading
                      ? null
                      : () {
                          _otpController.clear();
                          setState(() {
                            _otpRequested = false;
                            _resetToken = null;
                            _maskedPhone = null;
                            _error = null;
                          });
                          WidgetsBinding.instance.addPostFrameCallback((_) {
                            _captchaController.resetAndRefresh();
                          });
                        },
                  child: const Text('Change Account or Resend Code'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
