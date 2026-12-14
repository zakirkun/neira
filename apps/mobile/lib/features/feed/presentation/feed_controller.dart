import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/feed_repository.dart';
import '../domain/video_feed_item.dart';

class FeedState {
  const FeedState({
    this.activeTab = FeedTab.forYou,
    this.items = const [],
    this.nextCursor,
    this.hasMore = false,
    this.isLoading = false,
    this.isLoadingMore = false,
  });

  final FeedTab activeTab;
  final List<VideoFeedItem> items;
  final String? nextCursor;
  final bool hasMore;
  final bool isLoading;
  final bool isLoadingMore;

  FeedState copyWith({
    FeedTab? activeTab,
    List<VideoFeedItem>? items,
    String? nextCursor,
    bool clearCursor = false,
    bool? hasMore,
    bool? isLoading,
    bool? isLoadingMore,
  }) {
    return FeedState(
      activeTab: activeTab ?? this.activeTab,
      items: items ?? this.items,
      nextCursor: clearCursor ? null : (nextCursor ?? this.nextCursor),
      hasMore: hasMore ?? this.hasMore,
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
    );
  }
}

/// Sample Banda Neira showcase items displayed when the local backend has no
/// published videos yet, keeping the playback shell interactive out of the box.
const List<VideoFeedItem> kNeiraFallbackShowcaseItems = [
  VideoFeedItem(
    id: 'showcase-banda-1',
    authorUsername: 'banda_stories',
    authorDisplayName: 'Banda Neira Stories',
    authorVerified: true,
    caption: 'Golden hour drifting past Gunung Api and Fort Belgica #BandaNeira #Maluku',
    soundTitle: 'Original Sound - @banda_stories',
    placeName: 'Benteng Belgica',
    placeRegion: 'Banda Neira, Maluku',
    durationMs: 22000,
    likesCount: 1420,
    commentsCount: 84,
    bookmarksCount: 312,
    sharesCount: 95,
  ),
  VideoFeedItem(
    id: 'showcase-banda-2',
    authorUsername: 'spice_routes',
    authorDisplayName: 'Nusantara Spice Routes',
    authorVerified: true,
    caption: 'Fresh nutmeg harvest in the morning mist across Pulau Rhun #NeiraTrails #SpiceIslands',
    soundTitle: 'Tifa Maluku Acoustic',
    placeName: 'Pulau Rhun',
    placeRegion: 'Kepulauan Banda, ID',
    durationMs: 18000,
    likesCount: 980,
    commentsCount: 41,
    bookmarksCount: 205,
    sharesCount: 62,
  ),
];

class FeedController extends Notifier<FeedState> {
  @override
  FeedState build() {
    return const FeedState(
      activeTab: FeedTab.forYou,
      items: kNeiraFallbackShowcaseItems,
    );
  }

  Future<void> switchTab(FeedTab tab) async {
    if (state.activeTab == tab && state.items.isNotEmpty) return;
    state = state.copyWith(activeTab: tab, isLoading: true, clearCursor: true);
    await refresh();
  }

  Future<void> refresh() async {
    state = state.copyWith(isLoading: true);
    try {
      final page = await ref.read(feedRepositoryProvider).fetchFeed(tab: state.activeTab);
      state = state.copyWith(
        items: page.items.isNotEmpty ? page.items : kNeiraFallbackShowcaseItems,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
        isLoading: false,
      );
    } catch (_) {
      state = state.copyWith(
        items: state.items.isNotEmpty ? state.items : kNeiraFallbackShowcaseItems,
        isLoading: false,
        hasMore: false,
      );
    }
  }

  Future<void> maybeLoadMore(int currentIndex) async {
    if (!state.hasMore || state.isLoadingMore || state.nextCursor == null) return;
    if (currentIndex < state.items.length - 3) return;

    state = state.copyWith(isLoadingMore: true);
    try {
      final page = await ref.read(feedRepositoryProvider).fetchFeed(
            tab: state.activeTab,
            cursor: state.nextCursor,
          );
      state = state.copyWith(
        items: [...state.items, ...page.items],
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
        isLoadingMore: false,
      );
    } catch (_) {
      state = state.copyWith(isLoadingMore: false);
    }
  }

  void toggleOptimisticLike(String videoId, {bool forceLike = false}) {
    final updated = state.items.map((item) {
      if (item.id != videoId) return item;
      if (forceLike && item.hasLiked) return item;
      final nextLiked = forceLike ? true : !item.hasLiked;
      final nextCount = (item.likesCount + (nextLiked ? 1 : -1)).clamp(0, 1 << 30);
      return item.copyWith(hasLiked: nextLiked, likesCount: nextCount);
    }).toList();
    state = state.copyWith(items: updated);
  }

  void toggleOptimisticBookmark(String videoId) {
    final updated = state.items.map((item) {
      if (item.id != videoId) return item;
      final nextSaved = !item.hasBookmarked;
      final nextCount = (item.bookmarksCount + (nextSaved ? 1 : -1)).clamp(0, 1 << 30);
      return item.copyWith(hasBookmarked: nextSaved, bookmarksCount: nextCount);
    }).toList();
    state = state.copyWith(items: updated);
  }
}

final feedControllerProvider = NotifierProvider<FeedController, FeedState>(
  FeedController.new,
);
