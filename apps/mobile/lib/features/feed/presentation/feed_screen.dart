import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/media/video_player_pool_manager.dart';
import '../../engagement/presentation/comments_bottom_sheet.dart';
import '../data/feed_repository.dart';
import 'feed_controller.dart';
import 'widgets/feed_video_tile.dart';

class FeedScreen extends ConsumerStatefulWidget {
  const FeedScreen({super.key});

  @override
  ConsumerState<FeedScreen> createState() => _FeedScreenState();
}

class _FeedScreenState extends ConsumerState<FeedScreen> {
  final PageController _pageController = PageController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final items = ref.read(feedControllerProvider).items;
      if (items.isNotEmpty) {
        ref.read(videoPlayerPoolProvider).onPageChanged(
              index: 0,
              hlsUrls: items.map((e) => e.hlsMasterUrl).toList(),
            );
      }
    });
  }

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final feed = ref.watch(feedControllerProvider);
    final pool = ref.watch(videoPlayerPoolProvider);

    return Scaffold(
      backgroundColor: Colors.black,
      body: Stack(
        children: [
          if (feed.items.isEmpty && feed.isLoading)
            const Center(child: CircularProgressIndicator())
          else
            PageView.builder(
              controller: _pageController,
              scrollDirection: Axis.vertical,
              itemCount: feed.items.length,
              onPageChanged: (index) {
                pool.onPageChanged(
                  index: index,
                  hlsUrls: feed.items.map((e) => e.hlsMasterUrl).toList(),
                );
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
                      isPaused: pool.activeIndex == index && pool.isPausedByUser,
                      playbackRate: pool.activeIndex == index ? pool.playbackRate : 1.0,
                      onTapPlayPause: () => pool.togglePlayPause(),
                      onDoubleTapLike: () => ref
                          .read(feedControllerProvider.notifier)
                          .toggleOptimisticLike(item.id, forceLike: true),
                      onToggleLike: () => ref
                          .read(feedControllerProvider.notifier)
                          .toggleOptimisticLike(item.id),
                      onToggleBookmark: () => ref
                          .read(feedControllerProvider.notifier)
                          .toggleOptimisticBookmark(item.id),
                      onOpenComments: () {
                        showModalBottomSheet<void>(
                          context: context,
                          isScrollControlled: true,
                          backgroundColor: Colors.transparent,
                          builder: (_) => CommentsBottomSheet(
                            videoId: item.id,
                            initialCount: item.commentsCount,
                          ),
                        );
                      },
                      onOpenSound: () {
                        final encodedTitle = Uri.encodeComponent(
                          item.soundTitle ?? 'Original Sound',
                        );
                        context.push('/sounds/${item.id}?title=$encodedTitle');
                      },
                      onSpeedBoostStart: () => pool.setPlaybackRate(2.0),
                      onSpeedBoostEnd: () => pool.setPlaybackRate(1.0),
                    );
                  },
                );
              },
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
                      onTap: () => ref
                          .read(feedControllerProvider.notifier)
                          .switchTab(FeedTab.following),
                    ),
                    const SizedBox(width: 20),
                    _FeedTabChip(
                      label: 'For You',
                      selected: feed.activeTab == FeedTab.forYou,
                      onTap: () =>
                          ref.read(feedControllerProvider.notifier).switchTab(FeedTab.forYou),
                    ),
                    const SizedBox(width: 20),
                    _FeedTabChip(
                      label: 'Places',
                      selected: feed.activeTab == FeedTab.places,
                      onTap: () =>
                          ref.read(feedControllerProvider.notifier).switchTab(FeedTab.places),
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
