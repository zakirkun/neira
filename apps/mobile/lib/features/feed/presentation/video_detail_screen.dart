import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/media/video_player_pool_manager.dart';
import '../../engagement/presentation/comments_bottom_sheet.dart';
import '../data/feed_repository.dart';
import '../domain/video_feed_item.dart';
import 'feed_controller.dart';
import 'widgets/feed_video_tile.dart';

/// Deep-link single video viewer for `/v/:id` links shared externally or via DM cards.
class VideoDetailScreen extends ConsumerStatefulWidget {
  const VideoDetailScreen({super.key, required this.videoId});

  final String videoId;

  @override
  ConsumerState<VideoDetailScreen> createState() => _VideoDetailScreenState();
}

class _VideoDetailScreenState extends ConsumerState<VideoDetailScreen> {
  VideoFeedItem? _item;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadVideo();
  }

  Future<void> _loadVideo() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final fetched =
          await ref.read(feedRepositoryProvider).fetchVideoById(widget.videoId);
      if (!mounted) return;
      setState(() {
        _item = fetched;
        _loading = false;
      });
      ref.read(videoPlayerPoolProvider)
        ..setFeedVisibility(true)
        ..onPageChanged(
          index: 0,
          hlsUrls: [fetched.playableUrl],
          forceReset: true,
        );
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Video not found or unavailable.';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final pool = ref.watch(videoPlayerPoolProvider);
    final item = _item;

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          if (_loading)
            const Center(child: CircularProgressIndicator())
          else if (_error != null || item == null)
            Center(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    _error ?? 'Video unavailable',
                    style: const TextStyle(color: Colors.white70),
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _loadVideo,
                    child: const Text('Retry'),
                  ),
                ],
              ),
            )
          else
            ListenableBuilder(
              listenable: pool,
              builder: (context, _) => FeedVideoTile(
                item: item,
                slot: pool.slotForIndex(0),
                isPaused: pool.isPausedByUser,
                playbackRate: pool.playbackRate,
                onTapPlayPause: () => pool.togglePlayPause(),
                onDoubleTapLike: () async {
                  final ok = await ref
                      .read(feedControllerProvider.notifier)
                      .toggleLike(item.id, forceLike: true);
                  if (ok && mounted && !item.hasLiked) {
                    setState(() {
                      _item = item.copyWith(
                        hasLiked: true,
                        likesCount: item.likesCount + 1,
                      );
                    });
                  }
                },
                onToggleLike: () async {
                  final nextLiked = !item.hasLiked;
                  setState(() {
                    _item = item.copyWith(
                      hasLiked: nextLiked,
                      likesCount:
                          (item.likesCount + (nextLiked ? 1 : -1)).clamp(0, 1 << 30),
                    );
                  });
                  await ref
                      .read(feedControllerProvider.notifier)
                      .toggleLike(item.id);
                },
                onToggleBookmark: () async {
                  final nextSaved = !item.hasBookmarked;
                  setState(() {
                    _item = item.copyWith(
                      hasBookmarked: nextSaved,
                      bookmarksCount: (item.bookmarksCount + (nextSaved ? 1 : -1))
                          .clamp(0, 1 << 30),
                    );
                  });
                  await ref
                      .read(feedControllerProvider.notifier)
                      .toggleBookmark(item.id);
                },
                onOpenComments: () {
                  showModalBottomSheet<void>(
                    context: context,
                    isScrollControlled: true,
                    backgroundColor: Colors.transparent,
                    builder: (_) => CommentsBottomSheet(
                      videoId: item.id,
                      initialCount: item.commentsCount,
                      videoAuthorId: item.authorId,
                    ),
                  );
                },
                onShare: () {
                  ref.read(feedControllerProvider.notifier).recordShare(item.id);
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text('Share link: https://neira.app/v/${item.id}')),
                  );
                },
                onOpenSound: () {
                  if (item.soundId != null && item.soundId!.isNotEmpty) {
                    final encoded =
                        Uri.encodeComponent(item.soundTitle ?? 'Original Sound');
                    context.push('/sounds/${item.soundId}?title=$encoded');
                  }
                },
                onOpenAuthor: () => context.push('/@${item.authorUsername}'),
                onOpenPlace: () {
                  if (item.placeSlug != null && item.placeSlug!.isNotEmpty) {
                    context.push('/places/${item.placeSlug}');
                  }
                },
                onSpeedBoostStart: () => pool.setPlaybackRate(2.0),
                onSpeedBoostEnd: () => pool.setPlaybackRate(1.0),
                onRetryPlayback: () => pool.retryActive(),
              ),
            ),
          Positioned(
            top: 0,
            left: 8,
            child: SafeArea(
              child: IconButton(
                icon: const Icon(Icons.arrow_back_rounded, color: Colors.white),
                onPressed: () {
                  if (context.canPop()) {
                    context.pop();
                  } else {
                    context.go('/feed');
                  }
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}
