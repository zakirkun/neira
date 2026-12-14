import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/neira_theme.dart';
import '../../security/domain/security_models.dart';
import '../data/auth_repository.dart';

class NeiraCaptchaController extends ChangeNotifier {
  String? _captchaToken;
  String? _challengeId;
  String _typedAnswer = '';
  VoidCallback? _refreshCallback;

  String? get captchaToken => _captchaToken;
  String? get challengeId => _challengeId;
  String get typedAnswer => _typedAnswer;
  bool get isVerified => _captchaToken != null && _captchaToken!.isNotEmpty;
  bool get hasInput => isVerified || (_challengeId != null && _typedAnswer.trim().isNotEmpty);

  void _bindRefresh(VoidCallback callback) {
    _refreshCallback = callback;
  }

  void _setChallenge(String? id) {
    _challengeId = id;
    _captchaToken = null;
    _typedAnswer = '';
    notifyListeners();
  }

  void _setTypedAnswer(String value) {
    _typedAnswer = value;
    notifyListeners();
  }

  void _setVerifiedToken(String token) {
    _captchaToken = token;
    notifyListeners();
  }

  void resetAndRefresh() {
    _captchaToken = null;
    _typedAnswer = '';
    _refreshCallback?.call();
    notifyListeners();
  }
}

/// Self-hosted anti-bot PNG CAPTCHA widget used on Register, Login, and Forgot Password.
class NeiraCaptchaWidget extends ConsumerStatefulWidget {
  const NeiraCaptchaWidget({
    super.key,
    required this.purpose,
    required this.controller,
  });

  final String purpose; // 'REGISTER' | 'LOGIN' | 'FORGOT_PASSWORD'
  final NeiraCaptchaController controller;

  @override
  ConsumerState<NeiraCaptchaWidget> createState() => _NeiraCaptchaWidgetState();
}

class _NeiraCaptchaWidgetState extends ConsumerState<NeiraCaptchaWidget> {
  final _answerController = TextEditingController();
  CaptchaChallengeData? _challenge;
  Uint8List? _imageBytes;
  bool _loading = true;
  bool _verifying = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    widget.controller._bindRefresh(_loadChallenge);
    _loadChallenge();
  }

  @override
  void dispose() {
    _answerController.dispose();
    super.dispose();
  }

  Future<void> _loadChallenge() async {
    if (!mounted) return;
    setState(() {
      _loading = true;
      _error = null;
      _answerController.clear();
    });
    widget.controller._setChallenge(null);

    try {
      final challenge = await ref
          .read(authRepositoryProvider)
          .requestCaptchaChallenge(purpose: widget.purpose);
      if (!mounted) return;

      Uint8List? decoded;
      final commaIdx = challenge.imageDataUrl.indexOf(',');
      if (commaIdx >= 0) {
        decoded = base64Decode(challenge.imageDataUrl.substring(commaIdx + 1));
      }

      widget.controller._setChallenge(challenge.challengeId);
      setState(() {
        _challenge = challenge;
        _imageBytes = decoded;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString();
      setState(() {
        _loading = false;
        _error = msg.startsWith('Exception: ') ? msg.substring(11) : msg;
      });
    }
  }

  Future<void> _verifyNow() async {
    final challenge = _challenge;
    final answer = _answerController.text.trim();
    if (challenge == null || answer.isEmpty) {
      setState(() => _error = 'Enter the characters shown above.');
      return;
    }

    setState(() {
      _verifying = true;
      _error = null;
    });

    try {
      final res = await ref.read(authRepositoryProvider).verifyCaptcha(
            challengeId: challenge.challengeId,
            answer: answer,
          );
      if (!mounted) return;
      widget.controller._setVerifiedToken(res.captchaToken);
      setState(() => _verifying = false);
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString();
      setState(() {
        _verifying = false;
        _error = msg.startsWith('Exception: ') ? msg.substring(11) : msg;
      });
      await _loadChallenge();
    }
  }

  @override
  Widget build(BuildContext context) {
    final verified = widget.controller.isVerified;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: NeiraTheme.surfaceElevated,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: verified
              ? NeiraTheme.oceanTeal.withValues(alpha: 0.65)
              : Colors.white12,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                verified ? Icons.verified_user_rounded : Icons.security_rounded,
                size: 16,
                color: verified ? NeiraTheme.oceanTeal : NeiraTheme.spiceCoral,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  verified ? 'Human verification passed' : 'Security Check (CAPTCHA)',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: verified ? NeiraTheme.oceanTeal : NeiraTheme.warmSand,
                  ),
                ),
              ),
              IconButton(
                key: Key('captcha_refresh_${widget.purpose}'),
                tooltip: 'Refresh CAPTCHA',
                visualDensity: VisualDensity.compact,
                icon: const Icon(Icons.refresh_rounded, size: 18),
                onPressed: _loading ? null : _loadChallenge,
              ),
            ],
          ),
          if (!verified) ...[
            const SizedBox(height: 8),
            Container(
              height: 68,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: NeiraTheme.obsidian,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: Colors.white10),
              ),
              child: _loading
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : (_imageBytes != null
                      ? ClipRRect(
                          borderRadius: BorderRadius.circular(8),
                          child: Image.memory(
                            _imageBytes!,
                            height: 64,
                            fit: BoxFit.contain,
                            errorBuilder: (_, _, _) => const Text(
                              'CAPTCHA preview ready',
                              style: TextStyle(
                                fontSize: 12,
                                color: NeiraTheme.mutedSlate,
                              ),
                            ),
                          ),
                        )
                      : const Text(
                          'Tap refresh to load security code',
                          style: TextStyle(
                            fontSize: 12,
                            color: NeiraTheme.mutedSlate,
                          ),
                        )),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    key: Key('captcha_input_${widget.purpose}'),
                    controller: _answerController,
                    textCapitalization: TextCapitalization.characters,
                    onChanged: widget.controller._setTypedAnswer,
                    decoration: const InputDecoration(
                      isDense: true,
                      labelText: 'Type 5-char code',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                FilledButton.tonal(
                  key: Key('captcha_verify_btn_${widget.purpose}'),
                  onPressed: (_loading || _verifying) ? null : _verifyNow,
                  child: _verifying
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Verify'),
                ),
              ],
            ),
          ],
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(
              _error!,
              style: const TextStyle(color: Colors.redAccent, fontSize: 12),
            ),
          ],
        ],
      ),
    );
  }
}
