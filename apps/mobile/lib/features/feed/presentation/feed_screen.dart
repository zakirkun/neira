import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/media/video_player_pool_manager.dart';
import '../../../core/theme/neira_theme.dart';
import '../../auth/presentation/auth_controller.dart';
import '../../engagement/data/engagement_repository.dart';
import '../../engagement/presentation/comments_bottom_sheet.dart';
import '../data/feed_repository.dart';
import '../domain/video_feed_item.dart';
import 'feed_controller.dart';
import 'widgets/feed_video_tile.dart';

class FeedScreen extends ConsumerStatefulWidget {
  const FeedScreen({super.key});

  @override
  ConsumerState<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends ConsumerState<FeedScreen> {
  final PageController _pageController = PageController();
  late final WatchTelemetryBuffer _telemetryBuffer;
  VideoFeedItem? _activeWatchItem;
  DateTime? _activeWatchStartedAt;
  FeedTab _activeWatchTab = FeedTab.forYou;

  @override
  void initState() {
    super.initState();
    _telemetryBuffer = ref.read(watchTelemetryBufferProvider);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final notifier = ref.read(feedControllerProvider.notifier);
      unawaited(notifier.ensureLoaded());
      final state = ref.read(feedControllerProvider);
      if (state.items.isNotEmpty) {
        _bindPoolAndStartWatch(state.items, 0, state.activeTab, forceReset: true);
      }
    });
  }

  @override
  void dispose() {
    _recordCurrentWatch(flushNow: true);
    _pageController.dispose();
    super.dispose();
  }

  String _sourceFeedName(FeedTab tab) {
    return switch (tab) {
      FeedTab.following => 'FOLLOWING',
      FeedTab.forYou => 'FOR_YOU',
      FeedTab.places => 'PLACES',
    };
  }

  void _recordCurrentWatch({bool flushNow = false}) {
    final item = _activeWatchItem;
    final startedAt = _activeWatchStartedAt;
    _activeWatchItem = null;
    _activeWatchStartedAt = null;

    if (item != null && startedAt != null) {
      final elapsedMs = DateTime.now().difference(startedAt).inMilliseconds;
      if (elapsedMs >= 200) {
        unawaited(
          _telemetryBuffer.record(
            videoId: item.id,
            watchDurationMs: elapsedMs,
            videoDurationMs: item.durationMs,
            didLoop: item.durationMs > 0 && elapsedMs >= item.durationMs,
            sourceFeed: _sourceFeedName(_activeWatchTab),
          ),
        );
      }
    }

    if (flushNow) {
      unawaited(_telemetryBuffer.flush());
    }
  }

  void _bindPoolAndStartWatch(
    List<VideoFeedItem> items,
    int index,
    FeedTab tab, {
    bool forceReset = false,
  }) {
    if (items.isEmpty || index < 0 || index >= items.length) return;
    _activeWatchItem = items[index];
    _activeWatchStartedAt = DateTime.now();
    _activeWatchTab = tab;
    ref.read(videoPlayerPoolProvider).onPageChanged(
          index: index,
          hlsUrls: items.map((e) => e.playableUrl).toList(),
          forceReset: forceReset,
        );
  }

  Future<void> _switchTab(FeedTab tab) async {
    _recordCurrentWatch(flushNow: true);
    if (_pageController.hasClients) {
      _pageController.jumpToPage(0);
    }
    await ref.read(feedControllerProvider.notifier).switchTab(tab);
  }

  void _handleAuthGatedAction(Future<bool> Function() action) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Text('Sign in to like, bookmark, or comment on videos.'),
          action: SnackBarAction(
            label: 'Sign In',
            onPressed: () => context.push('/login'),
          ),
        ),
      );
      return;
    }
    final ok = await action();
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not sync action. Please retry.')),
      );
    }
  }

  Future<void> _openShareAndQuickActions(VideoFeedItem item) async {
    final pool = ref.read(videoPlayerPoolProvider);
    final shareUrl = 'https://neira.app/v/${item.id}';

    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: NeiraTheme.surfaceElevated,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetCtx) {
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            return SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Share & Playback Controls',
                      style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                    ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 10,
                      runSpacing: 10,
                      children: [
                        ActionChip(
                          avatar: const Icon(Icons.link_rounded, size: 18),
                          label: const Text('Copy Link'),
                          onPressed: () async {
                            await Clipboard.setData(ClipboardData(text: shareUrl));
                            await ref
                                .read(feedControllerProvider.notifier)
                                .recordShare(item.id);
                            if (sheetCtx.mounted) Navigator.of(sheetCtx).pop();
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                const SnackBar(content: Text('Video link copied!')),
                              );
                            }
                          },
                        ),
                        ActionChip(
                          avatar: const Icon(Icons.send_rounded, size: 18),
                          label: const Text('Share to DM'),
                          onPressed: () {
                            ref
                                .read(feedControllerProvider.notifier)
                                .recordShare(item.id);
                            Navigator.of(sheetCtx).pop();
                            final caption = Uri.encodeComponent(
                              item.caption ?? 'Neira Video',
                            );
                            context.go('/inbox?shareVideoId=${item.id}&caption=$caption');
                          },
                        ),
                        if (item.allowDuet)
                          ActionChip(
                            avatar: const Icon(Icons.view_column_rounded, size: 18),
                            label: const Text('Duet'),
                            onPressed: () {
                              Navigator.of(sheetCtx).pop();
                              context.go(
                                '/create?remix=DUET&parentVideoId=${item.id}',
                              );
                            },
                          ),
                        if (item.allowStitch)
                          ActionChip(
                            avatar: const Icon(Icons.content_cut_rounded, size: 18),
                            label: const Text('Stitch'),
                            onPressed: () {
                              Navigator.of(sheetCtx).pop();
                              context.go(
                                '/create?remix=STITCH&parentVideoId=${item.id}',
                              );
                            },
                          ),
                        ActionChip(
                          avatar: const Icon(
                            Icons.flag_outlined,
                            size: 18,
                            color: NeiraTheme.spiceCoral,
                          ),
                          label: const Text('Report'),
                          onPressed: () {
                            Navigator.of(sheetCtx).pop();
                            _showReportDialog(item);
                          },
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    const Divider(color: Colors.white12),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        const Text(
                          'Speed',
                          style: TextStyle(fontSize: 13, color: Colors.white70),
                        ),
                        const SizedBox(width: 10),
                        for (final rate in const [0.5, 1.0, 1.5, 2.0])
                          Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: ChoiceChip(
                              label: Text('${rate}x'),
                              selected: (pool.playbackRate - rate).abs() < 0.05,
                              onSelected: (_) {
                                pool.setPlaybackRate(rate);
                                setSheetState(() {});
                              },
                            ),
                          ),
                      ],
                    ),
                    SwitchListTile.adaptive(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Data Saver (Cap at 480p)'),
                      subtitle: const Text(
                        'Reduces cellular bandwidth on HLS streams',
                        style: TextStyle(fontSize: 11, color: Colors.white54),
                      ),
                      value: pool.dataSaverEnabled,
                      onChanged: (val) {
                        pool.setDataSaverEnabled(val);
                        setSheetState(() {});
                      },
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _showReportDialog(VideoFeedItem item) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please sign in to submit a safety report.')),
      );
      return;
    }

    String selectedReason = 'SPAM';
    final detailsCtrl = TextEditingController();
    final submitted = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Report Video'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                initialValue: selectedReason,
                decoration: const InputDecoration(
                  labelText: 'Reason',
                  border: OutlineInputBorder(),
                ),
                items: const [
                  DropdownMenuItem(value: 'SPAM', child: Text('Spam or Scam')),
                  DropdownMenuItem(value: 'HARASSMENT', child: Text('Harassment')),
                  DropdownMenuItem(value: 'HATE_SPEECH', child: Text('Hate Speech')),
                  DropdownMenuItem(value: 'VIOLENCE', child: Text('Violence')),
                  DropdownMenuItem(value: 'COPYRIGHT', child: Text('Copyright')),
                  DropdownMenuItem(value: 'MISINFORMATION', child: Text('Misinformation')),
                  DropdownMenuItem(value: 'OTHER', child: Text('Other')),
                ],
                onChanged: (val) {
                  if (val != null) setDialogState(() => selectedReason = val);
                },
              ),
              const SizedBox(height: 12),
              TextField(
                controller: detailsCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Additional Details (Optional)',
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
              child: const Text('Submit Report'),
            ),
          ],
        ),
      ),
    );

    final details = detailsCtrl.text;
    detailsCtrl.dispose();
    if (submitted != true || !mounted) return;

    try {
      await ref.read(engagementRepositoryProvider).reportContent(
            targetType: 'VIDEO',
            targetId: item.id,
            reason: selectedReason,
            details: details,
          );
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Report submitted. Thank you for keeping Neira safe.'),
          ),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Failed to submit report. Please retry.')),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<FeedState>(feedControllerProvider, (prev, next) {
      final tabChanged = prev != null && prev.activeTab != next.activeTab;
      final becamePopulated =
          (prev == null || prev.items.isEmpty) && next.items.isNotEmpty;
      final replacedFirst = prev != null &&
          prev.items.isNotEmpty &&
          next.items.isNotEmpty &&
          prev.items.first.id != next.items.first.id;

      if (tabChanged && _pageController.hasClients) {
        _pageController.jumpToPage(0);
      }

      if (next.items.isNotEmpty && (tabChanged || becamePopulated || replacedFirst)) {
        _bindPoolAndStartWatch(
          next.items,
          0,
          next.activeTab,
          forceReset: tabChanged || replacedFirst,
        );
      }
    });

    final feed = ref.watch(feedControllerProvider);
    final pool = ref.watch(videoPlayerPoolProvider);

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          if (feed.items.isEmpty && feed.isLoading)
            const Center(child: CircularProgressIndicator())
          else if (feed.items.isEmpty && feed.errorMessage != null)
            Center(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.wifi_off_rounded,
                      size: 48,
                      color: NeiraTheme.spiceCoral,
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Could not load feed',
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      feed.errorMessage!,
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: Colors.white60, fontSize: 13),
                    ),
                    const SizedBox(height: 18),
                    FilledButton.icon(
                      onPressed: () =>
                          ref.read(feedControllerProvider.notifier).refresh(),
                      icon: const Icon(Icons.refresh_rounded),
                      label: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            )
          else if (feed.items.isEmpty)
            Center(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.video_library_outlined,
                      size: 48,
                      color: NeiraTheme.oceanTeal,
                    ),
                    const SizedBox(height: 12),
                    Text(
                      feed.activeTab == FeedTab.following
                          ? 'Follow creators to see their stories here'
                          : 'No stories published here yet',
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Pull to refresh or explore Banda Neira landmarks in Places.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.white60, fontSize: 13),
                    ),
                    const SizedBox(height: 18),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        OutlinedButton.icon(
                          onPressed: () =>
                              ref.read(feedControllerProvider.notifier).refresh(),
                          icon: const Icon(Icons.refresh_rounded),
                          label: const Text('Refresh'),
                        ),
                        const SizedBox(width: 10),
                        FilledButton.icon(
                          onPressed: () => context.go('/create'),
                          icon: const Icon(Icons.videocam_rounded),
                          label: const Text('Create Story'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            )
          else
            RefreshIndicator(
              onRefresh: () async {
                _recordCurrentWatch(flushNow: true);
                await ref.read(feedControllerProvider.notifier).refresh();
              },
              child: PageView.builder(
                controller: _pageController,
                scrollDirection: Axis.vertical,
                itemCount: feed.items.length,
                onPageChanged: (index) {
                  _recordCurrentWatch();
                  _bindPoolAndStartWatch(feed.items, index, feed.activeTab);
                  ref.read(feedControllerProvider.notifier).maybeLoadMore(index);
                },
                itemBuilder: (context, index) {
                  final item = feed.items[index];
                  return ListenableBuilder(
                    listenable: pool,
                    builder: (context, _) {
                      return FeedVideoTile(
                        item: item,
                        slot: pool.slotForIndex(index),
                        isPaused:
                            pool.activeIndex == index && pool.isPausedByUser,
                        playbackRate:
                            pool.activeIndex == index ? pool.playbackRate : 1.0,
                        onTapPlayPause: () => pool.togglePlayPause(),
                        onDoubleTapLike: () => _handleAuthGatedAction(
                          () => ref
                              .read(feedControllerProvider.notifier)
                              .toggleLike(item.id, forceLike: true),
                        ),
                        onToggleLike: () => _handleAuthGatedAction(
                          () => ref
                              .read(feedControllerProvider.notifier)
                              .toggleLike(item.id),
                        ),
                        onToggleBookmark: () => _handleAuthGatedAction(
                          () => ref
                              .read(feedControllerProvider.notifier)
                              .toggleBookmark(item.id),
                        ),
                        onOpenComments: () {
                          if (!item.allowComments) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text(
                                  'Comments are turned off for this video.',
                                ),
                              ),
                            );
                            return;
                          }
                          showModalBottomSheet<void>(
                            context: context,
                            isScrollControlled: true,
                            backgroundColor: Colors.transparent,
                            builder: (_) => CommentsBottomSheet(
                              videoId: item.id,
                              initialCount: item.commentsCount,
                              videoAuthorId: item.authorId,
                              onCommentPosted: () => ref
                                  .read(feedControllerProvider.notifier)
                                  .incrementCommentCount(item.id),
                            ),
                          );
                        },
                        onShare: () => _openShareAndQuickActions(item),
                        onOpenSound: () {
                          final soundId = item.soundId;
                          if (soundId == null || soundId.isEmpty) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                content: Text('Original audio track details unavailable.'),
                              ),
                            );
                            return;
                          }
                          final encodedTitle = Uri.encodeComponent(
                            item.soundTitle ?? 'Original Sound',
                          );
                          context.push('/sounds/$soundId?title=$encodedTitle');
                        },
                        onOpenAuthor: () {
                          context.push('/@${item.authorUsername}');
                        },
                        onOpenPlace: () {
                          final slug = item.placeSlug;
                          if (slug != null && slug.isNotEmpty) {
                            context.push('/places/$slug');
                          } else {
                            context.go('/places');
                          }
                        },
                        onSpeedBoostStart: () => pool.setPlaybackRate(2.0),
                        onSpeedBoostEnd: () => pool.setPlaybackRate(1.0),
                        onRetryPlayback: () => pool.retryActive(),
                      );
                    },
                  );
                },
              ),
            ),

          // Top Feed Mode Switcher (Following | For You | Places)
          Positioned(
            top: 0,
            left: 0,
            right: 0,
            child: SafeArea(
              bottom: false,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    _FeedTabChip(
                      label: 'Following',
                      selected: feed.activeTab == FeedTab.following,
                      onTap: () => _switchTab(FeedTab.following),
                    ),
                    const SizedBox(width: 20),
                    _FeedTabChip(
                      label: 'For You',
                      selected: feed.activeTab == FeedTab.forYou,
                      onTap: () => _switchTab(FeedTab.forYou),
                    ),
                    const SizedBox(width: 20),
                    _FeedTabChip(
                      label: 'Places',
                      selected: feed.activeTab == FeedTab.places,
                      onTap: () => _switchTab(FeedTab.places),
                    ),
                    const SizedBox(width: 12),
                    IconButton(
                      tooltip: 'Search',
                      icon: const Icon(Icons.search_rounded, color: Colors.white),
                      onPressed: () => context.push('/search'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _FeedTabChip extends StatelessWidget {
  const _FeedTabChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 15,
              fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
              color: selected ? Colors.white : Colors.white60,
            ),
          ),
          const SizedBox(height: 4),
          AnimatedContainer(
            duration: const Duration(milliseconds: 180),
            height: 2.5,
            width: selected ? 24 : 0,
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
        ],
      ),
    );
  }
}
