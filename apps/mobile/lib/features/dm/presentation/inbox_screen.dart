import 'package:flutter/material.dart';

import '../../../core/theme/neira_theme.dart';

class InboxScreen extends StatefulWidget {
  const InboxScreen({super.key});

  @override
  State<InboxScreen> createState() => _InboxScreenState();
}

class _InboxScreenState extends State<InboxScreen> {
  String _selectedCategory = 'All';
  bool _allRead = false;

  static const _categories = ['All', 'Likes', 'Comments', 'Followers', 'Remixes'];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Activity & Inbox'),
        actions: [
          TextButton(
            onPressed: () => setState(() => _allRead = true),
            child: const Text('Mark read'),
          ),
        ],
      ),
      body: Column(
        children: [
          SizedBox(
            height: 44,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              scrollDirection: Axis.horizontal,
              itemCount: _categories.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, idx) {
                final cat = _categories[idx];
                return ChoiceChip(
                  label: Text(cat),
                  selected: _selectedCategory == cat,
                  onSelected: (_) => setState(() => _selectedCategory = cat),
                );
              },
            ),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                _ActivityRow(
                  icon: Icons.favorite_rounded,
                  iconColor: NeiraTheme.spiceCoral,
                  title: '@spice_routes liked your video',
                  subtitle: '2m ago · Benteng Belgica Sunset',
                  unread: !_allRead,
                ),
                _ActivityRow(
                  icon: Icons.mode_comment_rounded,
                  iconColor: NeiraTheme.oceanTeal,
                  title: '@maluku_diver commented',
                  subtitle: '14m ago · "Adding this spot to my Banda Neira list!"',
                  unread: !_allRead,
                ),
                _ActivityRow(
                  icon: Icons.person_add_rounded,
                  iconColor: Colors.amberAccent,
                  title: '@nusantara_lens started following you',
                  subtitle: '1h ago',
                  unread: false,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ActivityRow extends StatelessWidget {
  const _ActivityRow({
    required this.icon,
    required this.iconColor,
    required this.title,
    required this.subtitle,
    required this.unread,
  });

  final IconData icon;
  final Color iconColor;
  final String title;
  final String subtitle;
  final bool unread;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(vertical: 4),
      leading: CircleAvatar(
        backgroundColor: iconColor.withValues(alpha: 0.16),
        child: Icon(icon, color: iconColor, size: 20),
      ),
      title: Text(title, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
      subtitle: Text(subtitle, style: const TextStyle(fontSize: 12.5, color: Colors.white60)),
      trailing: unread
          ? const CircleAvatar(radius: 4.5, backgroundColor: NeiraTheme.oceanTeal)
          : null,
    );
  }
}
