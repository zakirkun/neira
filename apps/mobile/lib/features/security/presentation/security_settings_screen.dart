import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../../core/assets/neira_assets.dart';
import '../../../core/theme/neira_theme.dart';
import '../data/security_repository.dart';
import '../domain/security_models.dart';

class SecuritySettingsScreen extends ConsumerStatefulWidget {
  const SecuritySettingsScreen({super.key});

  @override
  ConsumerState<SecuritySettingsScreen> createState() =>
      _SecuritySettingsScreenState();
}

class _SecuritySettingsScreenState
    extends ConsumerState<SecuritySettingsScreen> {
  SecurityStatus? _status;
  TotpSetupData? _pendingSetup;
  List<String>? _freshBackupCodes;
  bool _loading = true;
  bool _busy = false;
  String? _error;

  final _totpVerifyController = TextEditingController();
  final _passkeyNameController = TextEditingController(
    text: 'This Mobile Device',
  );

  @override
  void initState() {
    super.initState();
    _loadStatus();
  }

  @override
  void dispose() {
    _totpVerifyController.dispose();
    _passkeyNameController.dispose();
    super.dispose();
  }

  Future<void> _loadStatus() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final status = await ref.read(securityRepositoryProvider).getStatus();
      if (!mounted) return;
      setState(() {
        _status = status;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = _cleanError(e);
      });
    }
  }

  Future<void> _startTotpSetup() async {
    setState(() {
      _busy = true;
      _error = null;
      _freshBackupCodes = null;
    });
    try {
      final setup = await ref.read(securityRepositoryProvider).setupTotp();
      if (!mounted) return;
      setState(() {
        _pendingSetup = setup;
        _busy = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = _cleanError(e);
      });
    }
  }

  Future<void> _confirmEnableTotp() async {
    final code = _totpVerifyController.text.trim();
    if (code.length != 6) {
      setState(() => _error = 'Enter the 6-digit code from your authenticator app.');
      return;
    }

    setState(() {
      _busy = true;
      _error = null;
    });

    try {
      final codes =
          await ref.read(securityRepositoryProvider).enableTotp(code: code);
      if (!mounted) return;
      _totpVerifyController.clear();
      setState(() {
        _pendingSetup = null;
        _freshBackupCodes = codes;
        _busy = false;
      });
      await _loadStatus();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = _cleanError(e);
      });
    }
  }

  Future<void> _showDisableTotpDialog() async {
    final passwordCtrl = TextEditingController();
    final codeCtrl = TextEditingController();

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Disable 2FA Authenticator'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: passwordCtrl,
              obscureText: true,
              decoration: const InputDecoration(
                labelText: 'Account Password',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: codeCtrl,
              decoration: const InputDecoration(
                labelText: '6-digit TOTP or Backup Code',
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
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Disable 2FA'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted) {
      passwordCtrl.dispose();
      codeCtrl.dispose();
      return;
    }

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(securityRepositoryProvider).disableTotp(
            password: passwordCtrl.text,
            code: codeCtrl.text.trim(),
          );
      if (!mounted) return;
      setState(() => _busy = false);
      await _loadStatus();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = _cleanError(e);
      });
    } finally {
      passwordCtrl.dispose();
      codeCtrl.dispose();
    }
  }

  Future<void> _registerPasskey() async {
    final name = _passkeyNameController.text.trim().isEmpty
        ? 'Neira Mobile Device'
        : _passkeyNameController.text.trim();

    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(securityRepositoryProvider)
          .registerPasskey(deviceName: name);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text('Passkey "$name" registered securely.')),
      );
      setState(() => _busy = false);
      await _loadStatus();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = _cleanError(e);
      });
    }
  }

  Future<void> _deletePasskey(PasskeySummary pk) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(securityRepositoryProvider).deletePasskey(
            pk.id,
            credentialId: pk.credentialId,
          );
      if (!mounted) return;
      setState(() => _busy = false);
      await _loadStatus();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = _cleanError(e);
      });
    }
  }

  String _cleanError(Object err) {
    final msg = err.toString();
    return msg.startsWith('Exception: ') ? msg.substring(11) : msg;
  }

  @override
  Widget build(BuildContext context) {
    final status = _status;

    return Scaffold(
      appBar: AppBar(title: const Text('Security · 2FA & Passkeys')),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : SingleChildScrollView(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const NeiraIllustrationBanner(
                      assetPath: NeiraAssets.securityShield,
                      height: 152,
                    ),
                    const SizedBox(height: 16),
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
                          style: const TextStyle(
                            color: Colors.redAccent,
                            fontSize: 13,
                          ),
                        ),
                      ),
                    ],
                    // 2FA Authenticator Card
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: NeiraTheme.surfaceElevated,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                          color: NeiraTheme.oceanTeal.withValues(alpha: 0.28),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              const Icon(
                                Icons.phonelink_lock_rounded,
                                color: NeiraTheme.oceanTeal,
                              ),
                              const SizedBox(width: 10),
                              const Expanded(
                                child: Text(
                                  'Two-Factor Authentication (2FA)',
                                  style: TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                              Chip(
                                label: Text(
                                  (status?.totpEnabled ?? false)
                                      ? 'Enabled'
                                      : 'Off',
                                  style: const TextStyle(fontSize: 11),
                                ),
                                backgroundColor: (status?.totpEnabled ?? false)
                                    ? NeiraTheme.oceanTeal
                                        .withValues(alpha: 0.22)
                                    : Colors.white10,
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(
                            (status?.totpEnabled ?? false)
                                ? 'Protected by TOTP Authenticator App · ${status!.backupCodesRemaining} backup recovery codes remaining.'
                                : 'Add a 6-digit Authenticator App code (Google Authenticator, 1Password, Authy) on every sign-in.',
                            style: const TextStyle(
                              fontSize: 13,
                              color: NeiraTheme.mutedSlate,
                            ),
                          ),
                          const SizedBox(height: 14),
                          if (status?.totpEnabled ?? false)
                            OutlinedButton.icon(
                              onPressed: _busy ? null : _showDisableTotpDialog,
                              icon: const Icon(Icons.shield_outlined),
                              label: const Text('Disable 2FA'),
                            )
                          else if (_pendingSetup == null)
                            FilledButton.icon(
                              key: const Key('security_setup_2fa_btn'),
                              onPressed: _busy ? null : _startTotpSetup,
                              icon: const Icon(Icons.qr_code_2_rounded),
                              label: const Text('Enable 2FA Authenticator'),
                            )
                          else ...[
                            Center(
                              child: Container(
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: QrImageView(
                                  data: _pendingSetup!.otpauthUri,
                                  size: 164,
                                ),
                              ),
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                  child: SelectableText(
                                    'Secret: ${_pendingSetup!.secret}',
                                    style: const TextStyle(
                                      fontFamily: 'monospace',
                                      fontSize: 12,
                                      color: NeiraTheme.oceanTeal,
                                    ),
                                  ),
                                ),
                                IconButton(
                                  tooltip: 'Copy Secret',
                                  icon: const Icon(Icons.copy_rounded, size: 18),
                                  onPressed: () {
                                    Clipboard.setData(
                                      ClipboardData(
                                        text: _pendingSetup!.secret,
                                      ),
                                    );
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text('2FA secret copied'),
                                      ),
                                    );
                                  },
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            TextField(
                              key: const Key('security_totp_code_field'),
                              controller: _totpVerifyController,
                              keyboardType: TextInputType.number,
                              maxLength: 6,
                              inputFormatters: [
                                FilteringTextInputFormatter.digitsOnly,
                              ],
                              decoration: const InputDecoration(
                                labelText: 'Enter 6-digit Authenticator Code',
                                border: OutlineInputBorder(),
                              ),
                            ),
                            const SizedBox(height: 8),
                            FilledButton(
                              key: const Key('security_confirm_2fa_btn'),
                              onPressed: _busy ? null : _confirmEnableTotp,
                              child: const Text('Verify & Activate 2FA'),
                            ),
                          ],
                          if (_freshBackupCodes != null) ...[
                            const SizedBox(height: 14),
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: NeiraTheme.obsidian,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: NeiraTheme.spiceCoral
                                      .withValues(alpha: 0.45),
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Text(
                                    'Save Your One-Time Backup Codes',
                                    style: TextStyle(
                                      fontWeight: FontWeight.bold,
                                      color: NeiraTheme.spiceCoral,
                                    ),
                                  ),
                                  const SizedBox(height: 8),
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 6,
                                    children: _freshBackupCodes!
                                        .map(
                                          (c) => Chip(
                                            label: Text(
                                              c,
                                              style: const TextStyle(
                                                fontFamily: 'monospace',
                                                fontSize: 12,
                                              ),
                                            ),
                                          ),
                                        )
                                        .toList(),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(height: 18),
                    // Passkeys (WebAuthn ES256) Card
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: NeiraTheme.surfaceElevated,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                          color: NeiraTheme.spiceCoral.withValues(alpha: 0.28),
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const Row(
                            children: [
                              Icon(
                                Icons.fingerprint_rounded,
                                color: NeiraTheme.spiceCoral,
                              ),
                              SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  'Passkeys (Passwordless FIDO2)',
                                  style: TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          const Text(
                            'Sign in passwordlessly using a device-bound Ed25519 FIDO2/WebAuthn Passkey stored in encrypted device secure storage.',
                            style: TextStyle(
                              fontSize: 13,
                              color: NeiraTheme.mutedSlate,
                            ),
                          ),
                          const SizedBox(height: 14),
                          TextField(
                            key: const Key('security_passkey_name_field'),
                            controller: _passkeyNameController,
                            decoration: const InputDecoration(
                              isDense: true,
                              labelText: 'Passkey Device Label',
                              border: OutlineInputBorder(),
                            ),
                          ),
                          const SizedBox(height: 10),
                          FilledButton.icon(
                            key: const Key('security_add_passkey_btn'),
                            onPressed: _busy ? null : _registerPasskey,
                            icon: const Icon(Icons.key_rounded),
                            label: const Text('Create Passkey on This Device'),
                          ),
                          const SizedBox(height: 14),
                          if ((status?.passkeys ?? const []).isEmpty)
                            const Text(
                              'No Passkeys registered yet.',
                              style: TextStyle(
                                fontSize: 12,
                                color: NeiraTheme.mutedSlate,
                              ),
                            )
                          else
                            ...status!.passkeys.map(
                              (pk) => ListTile(
                                contentPadding: EdgeInsets.zero,
                                leading: const Icon(
                                  Icons.vpn_key_rounded,
                                  color: NeiraTheme.oceanTeal,
                                ),
                                title: Text(pk.deviceName),
                                subtitle: Text(
                                  pk.lastUsedAt != null
                                      ? 'Last used: ${pk.lastUsedAt}'
                                      : 'Registered: ${pk.createdAt}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: NeiraTheme.mutedSlate,
                                  ),
                                ),
                                trailing: IconButton(
                                  tooltip: 'Remove Passkey',
                                  icon: const Icon(
                                    Icons.delete_outline_rounded,
                                    color: Colors.redAccent,
                                  ),
                                  onPressed:
                                      _busy ? null : () => _deletePasskey(pk),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
      ),
    );
  }
}
