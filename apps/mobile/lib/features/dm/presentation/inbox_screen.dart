import 'dart:async';

import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../../discovery/data/discovery_repository.dart';
import '../data/dm_repository.dart';
import '../data/dm_socket_service.dart';
import '../domain/dm_models.dart';

class InboxScreen extends ConsumerStatefulWidget {
  const InboxScreen({
    super.key,
    this.shareVideoId,
    this.shareCaption,
  });

  final String? shareVideoId;
  final String? shareCaption;

  @override
  ConsumerState<InboxScreen> createState() => _InboxScreenState();
}

class _InboxScreenState extends ConsumerState<InboxScreen> {
  String _selectedCategory = 'ALL';
  List<DmConversationSummary> _conversations = const [];
  List<DmConversationSummary> _requests = const [];
  List<NotificationItem> _notifications = const [];
  bool _loading = true;
  String? _error;

  StreamSubscription<DmMessageItem>? _msgSub;
  StreamSubscription<NotificationItem>? _notifSub;

  static const _categories = <(String apiValue, String label)>[
    ('ALL', 'All'),
    ('LIKE', 'Likes'),
    ('COMMENT', 'Comments'),
    ('FOLLOW', 'Followers'),
    ('REMIX', 'Remixes'),
    ('SYSTEM', 'System'),
  ];

  @override
  void initState() {
    super.initState();
    _loadInbox();
    final socket = ref.read(dmSocketServiceProvider);
    _msgSub = socket.incomingMessages.listen((_) => _loadConversationsOnly());
    _notifSub = socket.incomingNotifications.listen((notif) {
      if (!mounted) return;
      setState(() {
        _notifications = [notif, ..._notifications];
      });
    });
  }

  @override
  void dispose() {
    _msgSub?.cancel();
    _notifSub?.cancel();
    super.dispose();
  }

  Future<void> _loadInbox() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final repo = ref.read(dmRepositoryProvider);
      final results = await Future.wait([
        repo.listConversations(requestsOnly: false),
        repo.listConversations(requestsOnly: true),
        repo.listNotifications(category: _selectedCategory),
      ]);
      if (!mounted) return;
      setState(() {
        _conversations = results[0] as List<DmConversationSummary>;
        _requests = results[1] as List<DmConversationSummary>;
        _notifications = results[2] as List<NotificationItem>;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load inbox right now.';
      });
    }
  }

  Future<void> _loadConversationsOnly() async {
    try {
      final repo = ref.read(dmRepositoryProvider);
      final results = await Future.wait([
        repo.listConversations(requestsOnly: false),
        repo.listConversations(requestsOnly: true),
      ]);
      if (!mounted) return;
      setState(() {
        _conversations = results[0];
        _requests = results[1];
      });
    } catch (_) {}
  }

  Future<void> _loadNotificationsForCategory(String category) async {
    setState(() => _selectedCategory = category);
    try {
      final list = await ref
          .read(dmRepositoryProvider)
          .listNotifications(category: category);
      if (mounted) setState(() => _notifications = list);
    } catch (_) {}
  }

  Future<void> _markAllNotificationsRead() async {
    try {
      await ref.read(dmRepositoryProvider).markNotificationsRead();
      if (!mounted) return;
      setState(() {
        _notifications =
            _notifications.map((n) => n.copyWith(isRead: true)).toList();
      });
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Unable to mark notifications read.')),
        );
      }
    }
  }

  Future<void> _acceptRequest(DmConversationSummary conv) async {
    try {
      await ref.read(dmRepositoryProvider).acceptRequest(conv.id);
      await _loadConversationsOnly();
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Failed to accept message request.')),
        );
      }
    }
  }

  Future<void> _openConversation(DmConversationSummary conv) async {
    if (widget.shareVideoId != null && widget.shareVideoId!.isNotEmpty) {
      try {
        await ref.read(dmRepositoryProvider).sendMessage(
              conversationId: conv.id,
              msgType: 'VIDEO_SHARE',
              body: widget.shareCaption ?? 'Check out this Neira video!',
              sharedVideoId: widget.shareVideoId,
            );
      } catch (_) {}
    }
    if (!mounted) return;
    context.push(
      '/dm/${conv.id}?peer=${Uri.encodeComponent(conv.peerUsername)}&peerId=${Uri.encodeComponent(conv.peerId)}',
    );
  }

  Future<void> _showNewChatDialog() async {
    final searchCtrl = TextEditingController();
    List<SearchUserItem> users = const [];
    bool searching = false;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Start New Message'),
          content: SizedBox(
            width: double.maxFinite,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(
                  controller: searchCtrl,
                  decoration: InputDecoration(
                    labelText: 'Search @username',
                    border: const OutlineInputBorder(),
                    suffixIcon: IconButton(
                      icon: const Icon(Icons.search_rounded),
                      onPressed: () async {
                        final q = searchCtrl.text.trim();
                        if (q.isEmpty) return;
                        setDialogState(() => searching = true);
                        try {
                          final res = await ref
                              .read(discoveryRepositoryProvider)
                              .search(query: q, type: 'users');
                          setDialogState(() {
                            users = res.users;
                            searching = false;
                          });
                        } catch (_) {
                          setDialogState(() => searching = false);
                        }
                      },
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                if (searching)
                  const Padding(
                    padding: EdgeInsets.all(12),
                    child: CircularProgressIndicator(),
                  )
                else if (users.isEmpty)
                  const Text(
                    'Search a creator username to start chatting.',
                    style: TextStyle(fontSize: 12, color: Colors.white54),
                  )
                else
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 220),
                    child: ListView.builder(
                      shrinkWrap: true,
                      itemCount: users.length,
                      itemBuilder: (_, idx) {
                        final u = users[idx];
                        return ListTile(
                          dense: true,
                          title: Text(u.displayName),
                          subtitle: Text('@${u.username}'),
                          onTap: () async {
                            Navigator.of(ctx).pop();
                            try {
                              final opened = await ref
                                  .read(dmRepositoryProvider)
                                  .openConversation(u.id);
                              if (!mounted) return;
                              context.push(
                                '/dm/${opened.conversationId}?peer=${Uri.encodeComponent(u.username)}&peerId=${Uri.encodeComponent(u.id)}',
                              );
                            } catch (_) {
                              if (mounted) {
                                ScaffoldMessenger.of(context).showSnackBar(
                                  const SnackBar(
                                    content: Text(
                                      'Unable to message this user due to privacy settings.',
                                    ),
                                  ),
                                );
                              }
                            }
                          },
                        );
                      },
                    ),
                  ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: const Text('Close'),
            ),
          ],
        ),
      ),
    );
    searchCtrl.dispose();
  }

  Future<void> _showDmPrivacyDialog() async {
    String selected = 'MUTUALS';
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Direct Message Privacy'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final option in const [
                ('EVERYONE', 'Everyone'),
                ('MUTUALS', 'Mutual Followers Only'),
                ('NONE', 'No One'),
              ])
                ListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(
                    selected == option.$1
                        ? Icons.radio_button_checked_rounded
                        : Icons.radio_button_off_rounded,
                    color: selected == option.$1
                        ? NeiraTheme.oceanTeal
                        : Colors.white54,
                  ),
                  title: Text(option.$2),
                  onTap: () => setDialogState(() => selected = option.$1),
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
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );
    if (ok == true && mounted) {
      try {
        await ref.read(dmRepositoryProvider).updateDmPrivacy(selected);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('DM privacy updated to $selected.')),
          );
        }
      } catch (_) {}
    }
  }

  IconData _iconForNotification(String type) {
    return switch (type) {
      'LIKE' => Icons.favorite_rounded,
      'COMMENT' || 'MENTION' => Icons.mode_comment_rounded,
      'FOLLOW' => Icons.person_add_rounded,
      'DUET' || 'STITCH' || 'VIDEO_REPLY' => Icons.switch_video_rounded,
      'DM' => Icons.chat_bubble_rounded,
      _ => Icons.notifications_rounded,
    };
  }

  Color _colorForNotification(String type) {
    return switch (type) {
      'LIKE' => NeiraTheme.spiceCoral,
      'COMMENT' || 'MENTION' => NeiraTheme.oceanTeal,
      'FOLLOW' => Colors.lightBlueAccent,
      'DUET' || 'STITCH' || 'VIDEO_REPLY' => Colors.amberAccent,
      _ => Colors.white70,
    };
  }

  @override
  Widget build(BuildContext context) {
    final allConversations = [..._conversations, ..._requests];

    return DefaultTabController(
      length: 2,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Inbox'),
          actions: [
            IconButton(
              tooltip: 'New Message',
              icon: const Icon(Icons.edit_square),
              onPressed: _showNewChatDialog,
            ),
            IconButton(
              tooltip: 'DM Privacy Settings',
              icon: const Icon(Icons.tune_rounded),
              onPressed: _showDmPrivacyDialog,
            ),
            TextButton(
              onPressed: _markAllNotificationsRead,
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
        body: Column(
          children: [
            if (widget.shareVideoId != null &&
                widget.shareVideoId!.isNotEmpty)
              Container(
                width: double.infinity,
                padding:
                    const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                color: NeiraTheme.oceanTeal.withValues(alpha: 0.18),
                child: const Text(
                  'Tap any conversation below to share this video via DM.',
                  style: TextStyle(fontSize: 12.5, color: NeiraTheme.oceanTeal),
                ),
              ),
            Expanded(
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                      ? Center(
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                _error!,
                                style: const TextStyle(color: Colors.white60),
                              ),
                              const SizedBox(height: 10),
                              FilledButton(
                                onPressed: _loadInbox,
                                child: const Text('Retry'),
                              ),
                            ],
                          ),
                        )
                      : TabBarView(
                          children: [
                            // Tab 1: Live Direct Messages & Message Requests
                            RefreshIndicator(
                              onRefresh: _loadInbox,
                              child: allConversations.isEmpty
                                  ? ListView(
                                      children: const [
                                        SizedBox(height: 120),
                                        Center(
                                          child: Text(
                                            'No messages yet. Tap the compose icon to start a chat!',
                                            style: TextStyle(
                                              color: Colors.white54,
                                            ),
                                          ),
                                        ),
                                      ],
                                    )
                                  : ListView.separated(
                                      padding: const EdgeInsets.all(16),
                                      itemCount: allConversations.length,
                                      separatorBuilder: (_, _) =>
                                          const SizedBox(height: 8),
                                      itemBuilder: (context, idx) {
                                        final conv = allConversations[idx];
                                        final initial =
                                            conv.peerDisplayName.isNotEmpty
                                                ? conv.peerDisplayName[0]
                                                    .toUpperCase()
                                                : 'N';
                                        return Card(
                                          color: NeiraTheme.surfaceElevated,
                                          child: ListTile(
                                            leading: CircleAvatar(
                                              backgroundColor: NeiraTheme
                                                  .oceanTeal
                                                  .withValues(alpha: 0.2),
                                              backgroundImage:
                                                  conv.peerAvatarUrl != null
                                                      ? CachedNetworkImageProvider(
                                                          conv.peerAvatarUrl!,
                                                        )
                                                      : null,
                                              child: conv.peerAvatarUrl == null
                                                  ? Text(
                                                      initial,
                                                      style: const TextStyle(
                                                        color: NeiraTheme
                                                            .oceanTeal,
                                                      ),
                                                    )
                                                  : null,
                                            ),
                                            title: Row(
                                              children: [
                                                Flexible(
                                                  child: Text(
                                                    '@${conv.peerUsername}',
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: const TextStyle(
                                                      fontWeight:
                                                          FontWeight.w600,
                                                      fontSize: 14,
                                                    ),
                                                  ),
                                                ),
                                                if (!conv.isAccepted ||
                                                    conv.isRequest) ...[
                                                  const SizedBox(width: 6),
                                                  Container(
                                                    padding: const EdgeInsets
                                                        .symmetric(
                                                      horizontal: 6,
                                                      vertical: 1,
                                                    ),
                                                    decoration: BoxDecoration(
                                                      color: NeiraTheme
                                                          .spiceCoral
                                                          .withValues(
                                                        alpha: 0.2,
                                                      ),
                                                      borderRadius:
                                                          BorderRadius.circular(
                                                        4,
                                                      ),
                                                    ),
                                                    child: const Text(
                                                      'Request',
                                                      style: TextStyle(
                                                        fontSize: 10,
                                                        color: NeiraTheme
                                                            .spiceCoral,
                                                      ),
                                                    ),
                                                  ),
                                                ],
                                              ],
                                            ),
                                            subtitle: Text(
                                              conv.lastMessagePreview,
                                              maxLines: 1,
                                              overflow: TextOverflow.ellipsis,
                                              style: const TextStyle(
                                                fontSize: 12.5,
                                                color: Colors.white60,
                                              ),
                                            ),
                                            trailing: !conv.isAccepted
                                                ? FilledButton.tonal(
                                                    onPressed: () =>
                                                        _acceptRequest(conv),
                                                    child: const Text('Accept'),
                                                  )
                                                : (conv.unreadCount > 0
                                                    ? CircleAvatar(
                                                        radius: 10,
                                                        backgroundColor:
                                                            NeiraTheme
                                                                .oceanTeal,
                                                        child: Text(
                                                          '${conv.unreadCount}',
                                                          style:
                                                              const TextStyle(
                                                            fontSize: 10,
                                                            color: Color(
                                                              0xFF042F2E,
                                                            ),
                                                          ),
                                                        ),
                                                      )
                                                    : const Icon(
                                                        Icons
                                                            .chevron_right_rounded,
                                                      )),
                                            onTap: () =>
                                                _openConversation(conv),
                                          ),
                                        );
                                      },
                                    ),
                            ),

                            // Tab 2: Live Activity Notifications
                            Column(
                              children: [
                                const SizedBox(height: 8),
                                SizedBox(
                                  height: 44,
                                  child: ListView.separated(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 16,
                                    ),
                                    scrollDirection: Axis.horizontal,
                                    itemCount: _categories.length,
                                    separatorBuilder: (_, _) =>
                                        const SizedBox(width: 8),
                                    itemBuilder: (context, idx) {
                                      final (apiVal, label) = _categories[idx];
                                      return ChoiceChip(
                                        label: Text(label),
                                        selected: _selectedCategory == apiVal,
                                        onSelected: (_) =>
                                            _loadNotificationsForCategory(
                                          apiVal,
                                        ),
                                      );
                                    },
                                  ),
                                ),
                                Expanded(
                                  child: RefreshIndicator(
                                    onRefresh: () =>
                                        _loadNotificationsForCategory(
                                      _selectedCategory,
                                    ),
                                    child: _notifications.isEmpty
                                        ? ListView(
                                            children: const [
                                              SizedBox(height: 100),
                                              Center(
                                                child: Text(
                                                  'No notifications in this category yet.',
                                                  style: TextStyle(
                                                    color: Colors.white54,
                                                  ),
                                                ),
                                              ),
                                            ],
                                          )
                                        : ListView.builder(
                                            padding: const EdgeInsets.all(16),
                                            itemCount: _notifications.length,
                                            itemBuilder: (context, idx) {
                                              final n = _notifications[idx];
                                              final actorLabel =
                                                  n.actorUsername != null
                                                      ? '@${n.actorUsername}'
                                                      : 'Neira';
                                              return _ActivityRow(
                                                icon:
                                                    _iconForNotification(n.type),
                                                iconColor:
                                                    _colorForNotification(
                                                  n.type,
                                                ),
                                                title: n.previewText ??
                                                    '$actorLabel · ${n.type.toLowerCase()}',
                                                subtitle: actorLabel,
                                                unread: !n.isRead,
                                                onTap: () {
                                                  if (n.entityType == 'VIDEO' &&
                                                      n.entityId != null) {
                                                    context.push(
                                                      '/v/${n.entityId}',
                                                    );
                                                  } else if (n.actorUsername !=
                                                      null) {
                                                    context.push(
                                                      '/@${n.actorUsername}',
                                                    );
                                                  }
                                                },
                                              );
                                            },
                                          ),
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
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
    this.onTap,
  });

  final IconData icon;
  final Color iconColor;
  final String title;
  final String subtitle;
  final bool unread;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      onTap: onTap,
      contentPadding: const EdgeInsets.symmetric(vertical: 4),
      leading: CircleAvatar(
        backgroundColor: iconColor.withValues(alpha: 0.16),
        child: Icon(icon, color: iconColor, size: 20),
      ),
      title: Text(
        title,
        style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
      ),
      subtitle: Text(
        subtitle,
        style: const TextStyle(fontSize: 12.5, color: Colors.white60),
      ),
      trailing: unread
          ? const CircleAvatar(
              radius: 4.5,
              backgroundColor: NeiraTheme.oceanTeal,
            )
          : null,
    );
  }
}
