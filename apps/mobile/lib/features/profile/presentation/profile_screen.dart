import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/media/video_player_pool_manager.dart';
import '../../../core/theme/neira_theme.dart';
import '../../auth/domain/auth_models.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../dm/data/dm_repository.dart';
import '../../engagement/data/engagement_repository.dart';
import '../../feed/domain/video_feed_item.dart';
import '../data/profile_repository.dart';

/// Full Profile screen supporting both the signed-in user (`/profile`)
/// and public creator profiles (`/@:username`).
class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key, this.username});

  /// Null means the currently authenticated user's own profile.
  final String? username;

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  NeiraUser? _profile;
  List<VideoFeedItem> _videos = const [];
  List<VideoFeedItem> _likes = const [];
  List<VideoFeedItem> _bookmarks = const [];
  bool _loading = false;
  bool _followBusy = false;
  String? _error;

  bool get _isOwnProfile {
    final currentUser = ref.read(authControllerProvider).user;
    if (widget.username == null || widget.username!.trim().isEmpty) return true;
    return currentUser != null &&
        currentUser.username.toLowerCase() ==
            widget.username!.replaceFirst('@', '').toLowerCase();
  }

  @override
  void initState() {
    super.initState();
    _loadProfileData();
  }

  @override
  void didUpdateWidget(covariant ProfileScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.username != widget.username) {
      _loadProfileData();
    }
  }

  Future<void> _loadProfileData() async {
    final currentUser = ref.read(authControllerProvider).user;
    if (_isOwnProfile && currentUser == null) {
      setState(() {
        _profile = null;
        _videos = const [];
        _likes = const [];
        _bookmarks = const [];
        _loading = false;
        _error = null;
      });
      return;
    }

    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final repo = ref.read(profileRepositoryProvider);
      final targetUser = _isOwnProfile
          ? await repo.fetchMe()
          : await repo.fetchByUsername(widget.username!);

      if (_isOwnProfile) {
        ref.read(authControllerProvider.notifier).updateUser(targetUser);
      }

      final futures = <Future<List<VideoFeedItem>>>[
        repo.fetchUserVideos(targetUser.username).catchError((_) => <VideoFeedItem>[]),
        repo.fetchUserLikes(targetUser.username).catchError((_) => <VideoFeedItem>[]),
        if (_isOwnProfile)
          repo.fetchMyBookmarks().catchError((_) => <VideoFeedItem>[]),
      ];
      final grids = await Future.wait(futures);

      if (!mounted) return;
      setState(() {
        _profile = targetUser;
        _videos = grids[0];
        _likes = grids[1];
        _bookmarks = grids.length > 2 ? grids[2] : const [];
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _profile ??= _isOwnProfile ? currentUser : null;
        if (_profile == null) {
          _error = 'Profile not found or unavailable.';
        }
      });
    }
  }

  Future<void> _toggleFollow() async {
    final target = _profile;
    if (target == null || _followBusy) return;
    if (!ref.read(authControllerProvider).isAuthenticated) {
      context.push('/login');
      return;
    }
    final nextFollowing = !target.isFollowing;
    setState(() {
      _followBusy = true;
      _profile = target.copyWith(
        isFollowing: nextFollowing,
        followersCount:
            (target.followersCount + (nextFollowing ? 1 : -1)).clamp(0, 1 << 30),
      );
    });
    try {
      await ref
          .read(profileRepositoryProvider)
          .toggleFollow(target.id, follow: nextFollowing);
    } catch (_) {
      if (mounted) setState(() => _profile = target);
    } finally {
      if (mounted) setState(() => _followBusy = false);
    }
  }

  Future<void> _messageUser() async {
    final target = _profile;
    if (target == null) return;
    if (!ref.read(authControllerProvider).isAuthenticated) {
      context.push('/login');
      return;
    }
    try {
      final opened =
          await ref.read(dmRepositoryProvider).openConversation(target.id);
      if (!mounted) return;
      context.push(
        '/dm/${opened.conversationId}?peer=${Uri.encodeComponent(target.username)}&peerId=${Uri.encodeComponent(target.id)}',
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Unable to message this user due to privacy settings.'),
          ),
        );
      }
    }
  }

  Future<void> _handleModerationAction(String action) async {
    final target = _profile;
    if (target == null) return;
    try {
      if (action == 'block') {
        await ref
            .read(profileRepositoryProvider)
            .toggleBlock(target.id, block: true);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Blocked @${target.username}.')),
          );
          if (context.canPop()) context.pop();
        }
      } else if (action == 'mute') {
        await ref
            .read(profileRepositoryProvider)
            .toggleMute(target.id, mute: true);
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Muted @${target.username}.')),
          );
        }
      } else if (action == 'report') {
        await ref.read(engagementRepositoryProvider).reportContent(
              targetType: 'USER',
              targetId: target.id,
              reason: 'HARASSMENT',
              details: 'Reported profile @${target.username}',
            );
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('User reported to safety team.')),
          );
        }
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Action failed. Please try again.')),
        );
      }
    }
  }

  Future<void> _confirmDeleteVideo(VideoFeedItem video) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Video'),
        content: const Text(
          'Permanently remove this video from your profile and feed?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await ref.read(profileRepositoryProvider).deleteVideo(video.id);
      if (mounted) {
        setState(() {
          _videos = _videos.where((v) => v.id != video.id).toList();
        });
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Failed to delete video.')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authControllerProvider);
    final pool = ref.watch(videoPlayerPoolProvider);
    final isOwn = _isOwnProfile;
    final user = _profile ?? (isOwn ? auth.user : null);

    // Guest view when signed out on own profile tab
    if (isOwn && auth.user == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Profile')),
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(28),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  CircleAvatar(
                    radius: 42,
                    backgroundColor:
                        NeiraTheme.oceanTeal.withValues(alpha: 0.18),
                    child: const Icon(
                      Icons.person_outline_rounded,
                      size: 46,
                      color: NeiraTheme.oceanTeal,
                    ),
                  ),
                  const SizedBox(height: 16),
                  const Text(
                    'Sign in to Neira',
                    style: TextStyle(fontSize: 22, fontWeight: FontWeight.bold),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Publish Banda Neira stories, save bookmarks, chat with friends, and secure your account with 2FA & Passkeys.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: NeiraTheme.mutedSlate, height: 1.4),
                  ),
                  const SizedBox(height: 24),
                  FilledButton.icon(
                    onPressed: () => context.go('/onboarding'),
                    icon: const Icon(Icons.chat_rounded),
                    label: const Text('Register with WhatsApp OTP'),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton(
                    onPressed: () => context.go('/login'),
                    child: const Text('Sign In / Continue with Google'),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    final tabCount = isOwn ? 3 : 2;

    return DefaultTabController(
      length: tabCount,
      child: Scaffold(
        appBar: AppBar(
          title: Text(
            user != null ? '@${user.username}' : (widget.username ?? 'Profile'),
          ),
          actions: [
            if (isOwn) ...[
              IconButton(
                tooltip: 'Active Sessions',
                icon: const Icon(Icons.devices_rounded),
                onPressed: () => context.push('/profile/sessions'),
              ),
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
            ] else if (user != null) ...[
              PopupMenuButton<String>(
                onSelected: _handleModerationAction,
                itemBuilder: (_) => const [
                  PopupMenuItem(value: 'mute', child: Text('Mute User')),
                  PopupMenuItem(value: 'block', child: Text('Block User')),
                  PopupMenuItem(value: 'report', child: Text('Report Profile')),
                ],
              ),
            ],
          ],
        ),
        body: _loading && user == null
            ? const Center(child: CircularProgressIndicator())
            : _error != null && user == null
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(_error!, style: const TextStyle(color: Colors.white60)),
                        const SizedBox(height: 12),
                        FilledButton(
                          onPressed: _loadProfileData,
                          child: const Text('Retry'),
                        ),
                      ],
                    ),
                  )
                : RefreshIndicator(
                    onRefresh: _loadProfileData,
                    child: NestedScrollView(
                      headerSliverBuilder: (context, _) => [
                        SliverToBoxAdapter(
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(20, 14, 20, 12),
                            child: Column(
                              children: [
                                CircleAvatar(
                                  radius: 44,
                                  backgroundColor: NeiraTheme.oceanTeal
                                      .withValues(alpha: 0.2),
                                  backgroundImage: (user?.avatarUrl != null &&
                                          user!.avatarUrl!.isNotEmpty)
                                      ? CachedNetworkImageProvider(
                                          user.avatarUrl!,
                                        )
                                      : null,
                                  child: (user?.avatarUrl == null ||
                                          user!.avatarUrl!.isEmpty)
                                      ? Text(
                                          (user?.displayName.isNotEmpty ??
                                                  false)
                                              ? user!.displayName[0]
                                                  .toUpperCase()
                                              : 'N',
                                          style: const TextStyle(
                                            fontSize: 28,
                                            fontWeight: FontWeight.bold,
                                            color: NeiraTheme.oceanTeal,
                                          ),
                                        )
                                      : null,
                                ),
                                const SizedBox(height: 12),
                                Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: [
                                    Text(
                                      user?.displayName ?? 'Creator',
                                      style: const TextStyle(
                                        fontSize: 20,
                                        fontWeight: FontWeight.bold,
                                      ),
                                    ),
                                    if (user?.isVerified ?? false) ...[
                                      const SizedBox(width: 6),
                                      const Icon(
                                        Icons.verified_rounded,
                                        size: 18,
                                        color: NeiraTheme.oceanTeal,
                                      ),
                                    ],
                                  ],
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '@${user?.username ?? ''}',
                                  style: const TextStyle(
                                    color: NeiraTheme.mutedSlate,
                                    fontSize: 13,
                                  ),
                                ),
                                if (user?.bio != null &&
                                    user!.bio!.trim().isNotEmpty) ...[
                                  const SizedBox(height: 10),
                                  Text(
                                    user.bio!,
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(
                                      fontSize: 13.5,
                                      height: 1.4,
                                    ),
                                  ),
                                ],
                                const SizedBox(height: 16),
                                Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceEvenly,
                                  children: [
                                    _StatColumn(
                                      label: 'Following',
                                      value: '${user?.followingCount ?? 0}',
                                    ),
                                    _StatColumn(
                                      label: 'Followers',
                                      value: '${user?.followersCount ?? 0}',
                                    ),
                                    _StatColumn(
                                      label: 'Likes',
                                      value:
                                          '${user?.likesReceivedCount ?? 0}',
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 16),
                                if (isOwn) ...[
                                  Wrap(
                                    spacing: 8,
                                    runSpacing: 8,
                                    alignment: WrapAlignment.center,
                                    children: [
                                      FilledButton.icon(
                                        onPressed: () async {
                                          await context.push('/profile/edit');
                                          if (mounted) _loadProfileData();
                                        },
                                        icon: const Icon(
                                          Icons.edit_outlined,
                                          size: 16,
                                        ),
                                        label: const Text('Edit Profile'),
                                      ),
                                      OutlinedButton.icon(
                                        key: const Key('profile_security_btn'),
                                        onPressed: () =>
                                            context.push('/security'),
                                        icon: const Icon(
                                          Icons.verified_user_rounded,
                                          size: 16,
                                        ),
                                        label: const Text('Security'),
                                      ),
                                      OutlinedButton.icon(
                                        onPressed: () =>
                                            context.push('/contacts/find'),
                                        icon: const Icon(
                                          Icons.contacts_rounded,
                                          size: 16,
                                        ),
                                        label: const Text('Contacts'),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(height: 10),
                                  ListenableBuilder(
                                    listenable: pool,
                                    builder: (context, _) {
                                      final cacheMb = (pool.cachedMediaBytes /
                                              (1024 * 1024))
                                          .toStringAsFixed(1);
                                      return Column(
                                        children: [
                                          SwitchListTile.adaptive(
                                            dense: true,
                                            contentPadding: EdgeInsets.zero,
                                            title: const Text(
                                              'Data Saver (480p max)',
                                              style: TextStyle(fontSize: 13),
                                            ),
                                            value: pool.dataSaverEnabled,
                                            onChanged: pool.setDataSaverEnabled,
                                          ),
                                          Row(
                                            mainAxisAlignment:
                                                MainAxisAlignment.center,
                                            children: [
                                              TextButton.icon(
                                                key: const Key(
                                                  'profile_clear_cache_btn',
                                                ),
                                                onPressed: () async {
                                                  await pool.clearVideoCache();
                                                  if (!context.mounted) return;
                                                  ScaffoldMessenger.of(context)
                                                      .showSnackBar(
                                                    const SnackBar(
                                                      content: Text(
                                                        'Offline HLS video cache cleared.',
                                                      ),
                                                    ),
                                                  );
                                                },
                                                icon: const Icon(
                                                  Icons
                                                      .cleaning_services_outlined,
                                                  size: 16,
                                                ),
                                                label: Text(
                                                  'Clear Cache ($cacheMb MB)',
                                                ),
                                              ),
                                              TextButton.icon(
                                                onPressed: () => ref
                                                    .read(
                                                      authControllerProvider
                                                          .notifier,
                                                    )
                                                    .logout(),
                                                icon: const Icon(
                                                  Icons.logout_rounded,
                                                  size: 16,
                                                ),
                                                label: const Text('Sign Out'),
                                              ),
                                            ],
                                          ),
                                        ],
                                      );
                                    },
                                  ),
                                ] else ...[
                                  Row(
                                    mainAxisAlignment: MainAxisAlignment.center,
                                    children: [
                                      FilledButton.icon(
                                        onPressed:
                                            _followBusy ? null : _toggleFollow,
                                        icon: Icon(
                                          (user?.isFollowing ?? false)
                                              ? Icons.check_rounded
                                              : Icons.person_add_alt_1_rounded,
                                          size: 18,
                                        ),
                                        label: Text(
                                          (user?.isFollowing ?? false)
                                              ? 'Following'
                                              : 'Follow',
                                        ),
                                      ),
                                      const SizedBox(width: 10),
                                      OutlinedButton.icon(
                                        onPressed: _messageUser,
                                        icon: const Icon(
                                          Icons.chat_bubble_outline_rounded,
                                          size: 16,
                                        ),
                                        label: const Text('Message'),
                                      ),
                                    ],
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                        SliverToBoxAdapter(
                          child: TabBar(
                            tabs: [
                              Tab(text: 'Videos (${_videos.length})'),
                              Tab(text: 'Liked (${_likes.length})'),
                              if (isOwn)
                                Tab(text: 'Saved (${_bookmarks.length})'),
                            ],
                          ),
                        ),
                      ],
                      body: TabBarView(
                        children: [
                          _VideoGrid(
                            videos: _videos,
                            emptyText: 'No published videos yet.',
                            onTap: (v) => context.push('/v/${v.id}'),
                            onLongPress: isOwn ? _confirmDeleteVideo : null,
                          ),
                          _VideoGrid(
                            videos: _likes,
                            emptyText: 'No liked videos yet.',
                            onTap: (v) => context.push('/v/${v.id}'),
                          ),
                          if (isOwn)
                            _VideoGrid(
                              videos: _bookmarks,
                              emptyText: 'No bookmarked videos yet.',
                              onTap: (v) => context.push('/v/${v.id}'),
                            ),
                        ],
                      ),
                    ),
                  ),
      ),
    );
  }
}

class _StatColumn extends StatelessWidget {
  const _StatColumn({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          value,
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          style: const TextStyle(fontSize: 12, color: NeiraTheme.mutedSlate),
        ),
      ],
    );
  }
}

class _VideoGrid extends StatelessWidget {
  const _VideoGrid({
    required this.videos,
    required this.emptyText,
    required this.onTap,
    this.onLongPress,
  });

  final List<VideoFeedItem> videos;
  final String emptyText;
  final void Function(VideoFeedItem video) onTap;
  final void Function(VideoFeedItem video)? onLongPress;

  @override
  Widget build(BuildContext context) {
    if (videos.isEmpty) {
      return Center(
        child: Text(emptyText, style: const TextStyle(color: Colors.white54)),
      );
    }

    return GridView.builder(
      padding: const EdgeInsets.all(8),
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 3,
        crossAxisSpacing: 6,
        mainAxisSpacing: 6,
        childAspectRatio: 9 / 16,
      ),
      itemCount: videos.length,
      itemBuilder: (context, idx) {
        final v = videos[idx];
        return GestureDetector(
          onTap: () => onTap(v),
          onLongPress: onLongPress != null ? () => onLongPress!(v) : null,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Stack(
              fit: StackFit.expand,
              children: [
                if (v.posterUrl != null)
                  CachedNetworkImage(
                    imageUrl: v.posterUrl!,
                    fit: BoxFit.cover,
                    errorWidget: (_, _, _) =>
                        Container(color: NeiraTheme.surfaceElevated),
                  )
                else
                  Container(
                    color: NeiraTheme.surfaceElevated,
                    child: const Icon(
                      Icons.play_arrow_rounded,
                      color: Colors.white54,
                    ),
                  ),
                Positioned(
                  left: 6,
                  bottom: 6,
                  child: Row(
                    children: [
                      const Icon(
                        Icons.play_arrow_rounded,
                        size: 14,
                        color: Colors.white,
                      ),
                      Text(
                        '${v.viewsCount}',
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
