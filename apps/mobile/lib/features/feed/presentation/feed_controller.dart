import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../engagement/data/engagement_repository.dart';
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
    this.hasLoadedOnce = false,
    this.errorMessage,
  });

  final FeedTab activeTab;
  final List<VideoFeedItem> items;
  final String? nextCursor;
  final bool hasMore;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasLoadedOnce;
  final String? errorMessage;

  FeedState copyWith({
    FeedTab? activeTab,
    List<VideoFeedItem>? items,
    String? nextCursor,
    bool clearCursor = false,
    bool? hasMore,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasLoadedOnce,
    String? errorMessage,
    bool clearError = false,
  }) {
    return FeedState(
      activeTab: activeTab ?? this.activeTab,
      items: items ?? this.items,
      nextCursor: clearCursor ? null : (nextCursor ?? this.nextCursor),
      hasMore: hasMore ?? this.hasMore,
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class FeedController extends Notifier<FeedState> {
  int _fetchGeneration = 0;

  @override
  FeedState build() {
    return const FeedState(
      activeTab: FeedTab.forYou,
      items: [],
      isLoading: false,
      hasLoadedOnce: false,
    );
  }

  Future<void> ensureLoaded() async {
    if (state.hasLoadedOnce || state.isLoading) return;
    await refresh();
  }

  Future<void> switchTab(FeedTab tab) async {
    if (state.activeTab == tab && state.items.isNotEmpty) return;
    state = state.copyWith(
      activeTab: tab,
      items: const [],
      isLoading: true,
      clearCursor: true,
      clearError: true,
    );
    await refresh();
  }

  Future<void> refresh() async {
    final gen = ++_fetchGeneration;
    final targetTab = state.activeTab;
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final page = await ref.read(feedRepositoryProvider).fetchFeed(tab: targetTab);
      if (gen != _fetchGeneration) return;
      state = state.copyWith(
        items: page.items,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
        isLoading: false,
        hasLoadedOnce: true,
        clearError: true,
      );
    } catch (e) {
      if (gen != _fetchGeneration) return;
      state = state.copyWith(
        isLoading: false,
        hasMore: false,
        hasLoadedOnce: true,
        errorMessage: _cleanError(e),
      );
    }
  }

  Future<void> maybeLoadMore(int currentIndex) async {
    if (!state.hasMore || state.isLoadingMore || state.nextCursor == null) return;
    if (currentIndex < state.items.length - 3) return;

    final gen = _fetchGeneration;
    state = state.copyWith(isLoadingMore: true);
    try {
      final page = await ref.read(feedRepositoryProvider).fetchFeed(
            tab: state.activeTab,
            cursor: state.nextCursor,
          );
      if (gen != _fetchGeneration) return;
      final existingIds = state.items.map((e) => e.id).toSet();
      final deduped = page.items.where((i) => !existingIds.contains(i.id)).toList();
      state = state.copyWith(
        items: [...state.items, ...deduped],
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
        isLoadingMore: false,
      );
    } catch (_) {
      if (gen != _fetchGeneration) return;
      state = state.copyWith(isLoadingMore: false);
    }
  }

  /// Optimistically toggles Like and persists to `POST/DELETE /videos/:id/like`,
  /// rolling back state on server or network failure.
  Future<bool> toggleLike(String videoId, {bool forceLike = false}) async {
    final idx = state.items.indexWhere((e) => e.id == videoId);
    if (idx < 0) return false;
    final current = state.items[idx];
    if (forceLike && current.hasLiked) return true;

    final nextLiked = forceLike ? true : !current.hasLiked;
    final nextCount = (current.likesCount + (nextLiked ? 1 : -1)).clamp(0, 1 << 30);

    _replaceItem(videoId, current.copyWith(hasLiked: nextLiked, likesCount: nextCount));

    try {
      await ref
          .read(engagementRepositoryProvider)
          .toggleLike(videoId, like: nextLiked);
      return true;
    } catch (_) {
      // Roll back optimistic mutation on API error
      _replaceItem(videoId, current);
      return false;
    }
  }

  /// Optimistically toggles Bookmark and persists to `POST/DELETE /videos/:id/bookmark`,
  /// rolling back state on failure.
  Future<bool> toggleBookmark(String videoId) async {
    final idx = state.items.indexWhere((e) => e.id == videoId);
    if (idx < 0) return false;
    final current = state.items[idx];

    final nextSaved = !current.hasBookmarked;
    final nextCount =
        (current.bookmarksCount + (nextSaved ? 1 : -1)).clamp(0, 1 << 30);

    _replaceItem(
      videoId,
      current.copyWith(hasBookmarked: nextSaved, bookmarksCount: nextCount),
    );

    try {
      await ref
          .read(engagementRepositoryProvider)
          .toggleBookmark(videoId, bookmark: nextSaved);
      return true;
    } catch (_) {
      _replaceItem(videoId, current);
      return false;
    }
  }

  Future<void> recordShare(String videoId) async {
    final idx = state.items.indexWhere((e) => e.id == videoId);
    if (idx >= 0) {
      final current = state.items[idx];
      _replaceItem(videoId, current.copyWith(sharesCount: current.sharesCount + 1));
    }
    try {
      await ref.read(engagementRepositoryProvider).recordShare(videoId);
    } catch (_) {
      // Best-effort share counter sync
    }
  }

  void incrementCommentCount(String videoId, {int delta = 1}) {
    final idx = state.items.indexWhere((e) => e.id == videoId);
    if (idx < 0) return;
    final current = state.items[idx];
    final next = (current.commentsCount + delta).clamp(0, 1 << 30);
    _replaceItem(videoId, current.copyWith(commentsCount: next));
  }

  void _replaceItem(String videoId, VideoFeedItem replacement) {
    final updated = [
      for (final item in state.items)
        if (item.id == videoId) replacement else item,
    ];
    state = state.copyWith(items: updated);
  }

  String _cleanError(Object err) {
    final msg = err.toString();
    return msg.startsWith('Exception: ') ? msg.substring(11) : msg;
  }
}

final feedControllerProvider = NotifierProvider<FeedController, FeedState>(
  FeedController.new,
);
