import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../domain/video_feed_item.dart';

enum FeedTab { following, forYou, places }

class FeedRepository {
  FeedRepository(this._dio);

  final Dio _dio;

  Future<FeedPageResult> fetchFeed({
    required FeedTab tab,
    String? cursor,
    int limit = 10,
  }) async {
    final endpoint = switch (tab) {
      FeedTab.following => '/feed/following',
      FeedTab.forYou => '/feed/fyp',
      FeedTab.places => '/feed/places',
    };
    final res = await _dio.get<Map<String, dynamic>>(
      endpoint,
      queryParameters: {
        'limit': limit,
        'cursor': ?cursor,
      },
    );

    final envelope = res.data ?? const <String, dynamic>{};
    final rawItems = envelope['data'] as List<dynamic>? ?? const [];
    final pagination = envelope['pagination'] as Map<String, dynamic>? ?? const {};

    return FeedPageResult(
      items: rawItems
          .whereType<Map<String, dynamic>>()
          .map(VideoFeedItem.fromJson)
          .toList(),
      nextCursor: pagination['nextCursor'] as String?,
      hasMore: pagination['hasMore'] as bool? ?? false,
    );
  }

  Future<VideoFeedItem> fetchVideoById(String videoId) async {
    final res = await _dio.get<Map<String, dynamic>>('/videos/$videoId');
    final data = res.data?['data'] as Map<String, dynamic>;
    return VideoFeedItem.fromJson(data);
  }
}

final feedRepositoryProvider = Provider<FeedRepository>((ref) {
  return FeedRepository(ref.watch(dioProvider));
});
