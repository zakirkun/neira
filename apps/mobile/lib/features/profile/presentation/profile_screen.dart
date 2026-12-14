import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/media/video_player_pool_manager.dart';
import '../../../core/theme/neira_theme.dart';
import '../../auth/presentation/auth_controller.dart';

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);
    final user = auth.user;

    return Scaffold(
      appBar: AppBar(
        title: Text(user != null ? '@${user.username}' : 'Creator Profile'),
        actions: [
          IconButton(
            tooltip: 'Security (2FA & Passkeys)',
            icon: const Icon(Icons.security_rounded),
            onPressed: () => context.push('/security'),
          ),
          IconButton(
            tooltip: 'Find Friends from Contacts',
            icon: const Icon(Icons.person_add_alt_1_rounded),
            onPressed: () => context.push('/contacts/find'),
          ),
        ],
      ),
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                CircleAvatar(
                  radius: 40,
                  backgroundColor: NeiraTheme.oceanTeal.withValues(alpha: 0.18),
                  child: const Icon(
                    Icons.person_outline_rounded,
                    size: 44,
                    color: NeiraTheme.oceanTeal,
                  ),
                ),
                const SizedBox(height: 16),
                Text(
                  user?.displayName ?? 'Creator Profile',
                  style: const TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  user != null
                      ? '@${user.username}${user.phone != null ? ' · ${user.phone}' : ''}'
                      : 'Videos, Liked clips, Bookmark collections, and Saved Sounds.',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: NeiraTheme.mutedSlate),
                ),
                const SizedBox(height: 24),
                FilledButton.icon(
                  onPressed: () => context.push('/contacts/find'),
                  icon: const Icon(Icons.contacts_rounded),
                  label: const Text('Find Friends from Contacts'),
                ),
                const SizedBox(height: 10),
                OutlinedButton.icon(
                  key: const Key('profile_security_btn'),
                  onPressed: () => context.push('/security'),
                  icon: const Icon(Icons.verified_user_rounded),
                  label: const Text('Security · 2FA & Passkeys'),
                ),
                const SizedBox(height: 10),
                TextButton.icon(
                  key: const Key('profile_clear_cache_btn'),
                  onPressed: () async {
                    final pool = ref.read(videoPlayerPoolProvider);
                    await pool.clearVideoCache();
                    if (!context.mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Offline HLS video cache cleared.'),
                      ),
                    );
                  },
                  icon: const Icon(Icons.cleaning_services_outlined, size: 18),
                  label: Text(
                    'Clear Video Cache (${(ref.watch(videoPlayerPoolProvider).cachedMediaBytes / (1024 * 1024)).toStringAsFixed(1)} MB)',
                  ),
                ),
                const SizedBox(height: 12),
                if (user == null) ...[
                  OutlinedButton.icon(
                    onPressed: () => context.go('/onboarding'),
                    icon: const Icon(Icons.chat_rounded),
                    label: const Text('Register with WhatsApp OTP'),
                  ),
                  const SizedBox(height: 8),
                  TextButton(
                    onPressed: () => context.go('/login'),
                    child: const Text('Sign In / Continue with Google'),
                  ),
                ] else ...[
                  TextButton.icon(
                    onPressed: () =>
                        ref.read(authControllerProvider.notifier).logout(),
                    icon: const Icon(Icons.logout_rounded),
                    label: const Text('Sign Out'),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
