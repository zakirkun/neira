import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../domain/dm_models.dart';

class InboxScreen extends StatefulWidget {
  const InboxScreen({super.key});

  @override
  State<InboxScreen> createState() => _InboxScreenState();
}

class _InboxScreenState extends State<InboxScreen> {
  String _selectedCategory = 'All';
  bool _allRead = false;

  static const _categories = ['All', 'Likes', 'Comments', 'Followers', 'Remixes'];

  static const _demoConversations = [
    DmConversationSummary(
      id: 'conv-banda-1',
      peerId: 'usr-spice',
      peerUsername: 'spice_routes',
      peerDisplayName: 'Nusantara Spice Routes',
      lastMessagePreview: 'Shared a Neira video · Fort Belgica Sunset',
      unreadCount: 1,
    ),
    DmConversationSummary(
      id: 'conv-banda-2',
      peerId: 'usr-diver',
      peerUsername: 'maluku_diver',
      peerDisplayName: 'Maluku Reef Diver',
      lastMessagePreview: 'Let us duet that lava reef dive clip!',
      isRequest: true,
    ),
  ];

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Inbox'),
          actions: [
            TextButton(
              onPressed: () => setState(() => _allRead = true),
              child: const Text('Mark read'),
            ),
          ],
          bottom: const TabBar(
            tabs: [
              Tab(text: 'Messages'),
              Tab(text: 'Activity'),
            ],
          ),
        ),
        body: TabBarView(
          children: [
            // Tab 1: Real-time 1-on-1 Direct Messages & Message Requests
            ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: _demoConversations.length,
              separatorBuilder: (_, _) => const SizedBox(height: 8),
              itemBuilder: (context, idx) {
                final conv = _demoConversations[idx];
                return Card(
                  color: NeiraTheme.surfaceElevated,
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor: NeiraTheme.oceanTeal.withValues(alpha: 0.2),
                      child: Text(
                        conv.peerDisplayName[0].toUpperCase(),
                        style: const TextStyle(color: NeiraTheme.oceanTeal),
                      ),
                    ),
                    title: Row(
                      children: [
                        Text(
                          '@${conv.peerUsername}',
                          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                        ),
                        if (conv.isRequest) ...[
                          const SizedBox(width: 6),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                            decoration: BoxDecoration(
                              color: NeiraTheme.spiceCoral.withValues(alpha: 0.2),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: const Text(
                              'Request',
                              style: TextStyle(fontSize: 10, color: NeiraTheme.spiceCoral),
                            ),
                          ),
                        ],
                      ],
                    ),
                    subtitle: Text(
                      conv.lastMessagePreview,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 12.5, color: Colors.white60),
                    ),
                    trailing: conv.unreadCount > 0 && !_allRead
                        ? CircleAvatar(
                            radius: 10,
                            backgroundColor: NeiraTheme.oceanTeal,
                            child: Text(
                              '${conv.unreadCount}',
                              style: const TextStyle(fontSize: 10, color: Color(0xFF042F2E)),
                            ),
                          )
                        : const Icon(Icons.chevron_right_rounded),
                    onTap: () => context.push(
                      '/dm/${conv.id}?peer=${Uri.encodeComponent(conv.peerUsername)}',
                    ),
                  ),
                );
              },
            ),

            // Tab 2: Activity Notifications
            Column(
              children: [
                const SizedBox(height: 8),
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
                        icon: Icons.switch_video_rounded,
                        iconColor: Colors.amberAccent,
                        title: '@nusantara_lens created a Duet with your video',
                        subtitle: '1h ago',
                        unread: false,
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ],
        ),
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
