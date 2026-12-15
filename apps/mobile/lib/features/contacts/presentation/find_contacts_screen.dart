import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/assets/neira_assets.dart';
import '../../../core/theme/neira_theme.dart';
import '../data/contacts_repository.dart';
import '../domain/matched_contact_user.dart';

/// Reusable widget that prompts for Contacts permission, hashes phone numbers
/// locally via SHA-256, and displays matched Neira accounts with 1-tap Follow.
class ContactDiscoveryPanel extends ConsumerStatefulWidget {
  const ContactDiscoveryPanel({
    super.key,
    this.headline = 'Find friends from your contacts',
    this.subtitle =
        'Your phone numbers are hashed locally with SHA-256 on your device before matching and are never stored on Neira servers.',
  });

  final String headline;
  final String subtitle;

  @override
  ConsumerState<ContactDiscoveryPanel> createState() =>
      _ContactDiscoveryPanelState();
}

class _ContactDiscoveryPanelState extends ConsumerState<ContactDiscoveryPanel> {
  bool _loading = false;
  bool _hasScanned = false;
  bool _permissionDenied = false;
  bool _permanentlyDenied = false;
  int _scannedCount = 0;
  String? _errorMessage;
  String _countryCode = '62';
  List<MatchedContactUser> _matches = const [];
  final Set<String> _pendingFollowIds = {};

  static const _countryCodes = <(String code, String label)>[
    ('62', '+62 (ID)'),
    ('60', '+60 (MY)'),
    ('65', '+65 (SG)'),
    ('1', '+1 (US/CA)'),
    ('44', '+44 (UK)'),
    ('61', '+61 (AU)'),
    ('81', '+81 (JP)'),
  ];

  Future<void> _importContacts() async {
    setState(() {
      _loading = true;
      _errorMessage = null;
      _permissionDenied = false;
      _permanentlyDenied = false;
    });

    try {
      final result = await ref
          .read(contactsRepositoryProvider)
          .discoverFromDeviceContacts(defaultCountryCode: _countryCode);
      if (!mounted) return;
      setState(() {
        _loading = false;
        _hasScanned = true;
        _scannedCount = result.scannedCount;
        _matches = result.matches;
        _permissionDenied = result.permissionDenied;
        _permanentlyDenied = result.permanentlyDenied;
      });
    } catch (e) {
      if (!mounted) return;
      final raw = e.toString();
      setState(() {
        _loading = false;
        _errorMessage = raw.startsWith('Exception: ') ? raw.substring(11) : raw;
      });
    }
  }

  Future<void> _toggleFollow(MatchedContactUser target) async {
    if (_pendingFollowIds.contains(target.id)) return;
    final nextFollow = !target.isFollowing;

    setState(() {
      _pendingFollowIds.add(target.id);
      _matches = _matches
          .map((u) => u.id == target.id ? u.copyWith(isFollowing: nextFollow) : u)
          .toList(growable: false);
    });

    try {
      await ref
          .read(contactsRepositoryProvider)
          .setFollowing(userId: target.id, follow: nextFollow);
    } catch (_) {
      if (!mounted) return;
      // Roll back optimistic toggle on failure
      setState(() {
        _matches = _matches
            .map(
              (u) =>
                  u.id == target.id ? u.copyWith(isFollowing: !nextFollow) : u,
            )
            .toList(growable: false);
      });
    } finally {
      if (mounted) {
        setState(() => _pendingFollowIds.remove(target.id));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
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
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: NeiraTheme.oceanTeal.withValues(alpha: 0.16),
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Icon(
                      Icons.contacts_rounded,
                      color: NeiraTheme.oceanTeal,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      widget.headline,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                widget.subtitle,
                style: const TextStyle(
                  fontSize: 13,
                  color: NeiraTheme.mutedSlate,
                  height: 1.4,
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  const Text(
                    'Default region:',
                    style: TextStyle(fontSize: 12, color: NeiraTheme.mutedSlate),
                  ),
                  const SizedBox(width: 10),
                  DropdownButton<String>(
                    value: _countryCode,
                    isDense: true,
                    dropdownColor: NeiraTheme.surfaceElevated,
                    items: _countryCodes
                        .map(
                          (c) => DropdownMenuItem<String>(
                            value: c.$1,
                            child: Text(c.$2, style: const TextStyle(fontSize: 13)),
                          ),
                        )
                        .toList(growable: false),
                    onChanged: _loading
                        ? null
                        : (val) {
                            if (val != null) setState(() => _countryCode = val);
                          },
                  ),
                ],
              ),
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _loading ? null : _importContacts,
                icon: _loading
                    ? const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Icon(Icons.person_search_rounded),
                label: Text(
                  _hasScanned
                      ? 'Re-scan Phone Contacts'
                      : 'Import Contacts & Find Friends',
                ),
              ),
            ],
          ),
        ),
        if (_permissionDenied) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: Colors.amber.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: Colors.amber.withValues(alpha: 0.35)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Contacts permission not granted',
                  style: TextStyle(
                    fontWeight: FontWeight.w600,
                    color: Colors.amber,
                  ),
                ),
                const SizedBox(height: 4),
                const Text(
                  'Allow contact access to see which of your friends are already sharing stories on Neira.',
                  style: TextStyle(fontSize: 12, color: Colors.white70),
                ),
                if (_permanentlyDenied) ...[
                  const SizedBox(height: 8),
                  TextButton(
                    onPressed: () => ref
                        .read(contactsRepositoryProvider)
                        .openAppPermissionSettings(),
                    child: const Text('Open App Settings'),
                  ),
                ],
              ],
            ),
          ),
        ],
        if (_errorMessage != null) ...[
          const SizedBox(height: 12),
          Text(
            _errorMessage!,
            style: const TextStyle(color: Colors.redAccent, fontSize: 13),
          ),
        ],
        if (_hasScanned && !_permissionDenied && _errorMessage == null) ...[
          const SizedBox(height: 16),
          Text(
            _matches.isEmpty
                ? 'Scanned $_scannedCount contacts — no friends on Neira yet.'
                : 'Found ${_matches.length} friend${_matches.length == 1 ? '' : 's'} on Neira',
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: NeiraTheme.mutedSlate,
            ),
          ),
          const SizedBox(height: 8),
          ..._matches.map(
            (user) => Card(
              color: NeiraTheme.surfaceElevated,
              margin: const EdgeInsets.only(bottom: 8),
              child: ListTile(
                onTap: () => context.push(
                  '/@${Uri.encodeComponent(user.username)}',
                ),
                leading: CircleAvatar(
                  backgroundColor: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
                  backgroundImage:
                      user.avatarUrl != null && user.avatarUrl!.isNotEmpty
                          ? NetworkImage(user.avatarUrl!)
                          : null,
                  child: user.avatarUrl == null || user.avatarUrl!.isEmpty
                      ? Text(
                          user.displayName.isNotEmpty
                              ? user.displayName[0].toUpperCase()
                              : 'N',
                          style: const TextStyle(
                            color: NeiraTheme.oceanTeal,
                            fontWeight: FontWeight.bold,
                          ),
                        )
                      : null,
                ),
                title: Row(
                  children: [
                    Flexible(
                      child: Text(
                        user.displayName,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    if (user.isVerified) ...[
                      const SizedBox(width: 4),
                      const Icon(
                        Icons.verified_rounded,
                        size: 15,
                        color: NeiraTheme.oceanTeal,
                      ),
                    ],
                  ],
                ),
                subtitle: Text(
                  user.contactName != null && user.contactName!.isNotEmpty
                      ? '@${user.username} · In contacts as ${user.contactName}'
                      : '@${user.username}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 12,
                    color: NeiraTheme.mutedSlate,
                  ),
                ),
                trailing: user.isFollowing
                    ? OutlinedButton(
                        onPressed: () => _toggleFollow(user),
                        child: const Text('Following'),
                      )
                    : FilledButton(
                        onPressed: () => _toggleFollow(user),
                        child: const Text('Follow'),
                      ),
              ),
            ),
          ),
        ],
      ],
    );
  }
}

class FindContactsScreen extends StatelessWidget {
  const FindContactsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Find Friends from Contacts')),
      body: const SafeArea(
        child: SingleChildScrollView(
          padding: EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              NeiraIllustrationBanner(
                assetPath: NeiraAssets.contactsFriends,
                height: 148,
              ),
              SizedBox(height: 16),
              ContactDiscoveryPanel(),
            ],
          ),
        ),
      ),
    );
  }
}
