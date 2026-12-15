import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/env_config.dart';
import '../../../core/network/dio_client.dart';
import '../../feed/domain/video_feed_item.dart';
import '../../sounds/data/sounds_repository.dart';
import '../domain/place_models.dart';

class TrendingHashtagItem {
  const TrendingHashtagItem({
    required this.tag,
    this.videosCount = 0,
    this.viewsCount = 0,
  });

  final String tag;
  final int videosCount;
  final int viewsCount;

  factory TrendingHashtagItem.fromJson(Map<String, dynamic> json) {
    final rawTag = (json['tag'] as String? ?? '').replaceFirst('#', '').trim();
    return TrendingHashtagItem(
      tag: rawTag,
      videosCount: (json['videosCount'] as num?)?.toInt() ?? 0,
      viewsCount: (json['viewsCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class SearchUserItem {
  const SearchUserItem({
    required this.id,
    required this.username,
    required this.displayName,
    this.avatarUrl,
    this.isVerified = false,
    this.followersCount = 0,
  });

  final String id;
  final String username;
  final String displayName;
  final String? avatarUrl;
  final bool isVerified;
  final int followersCount;

  factory SearchUserItem.fromJson(Map<String, dynamic> json) {
    final rawAvatar = json['avatarUrl'] as String?;
    return SearchUserItem(
      id: json['id'] as String,
      username: json['username'] as String,
      displayName: json['displayName'] as String? ?? json['username'] as String,
      avatarUrl: (rawAvatar != null && rawAvatar.isNotEmpty)
          ? EnvConfig.resolveGatewayUrl(rawAvatar)
          : null,
      isVerified: json['isVerified'] as bool? ?? false,
      followersCount: (json['followersCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class UnifiedSearchResult {
  const UnifiedSearchResult({
    this.videos = const [],
    this.users = const [],
    this.sounds = const [],
    this.hashtags = const [],
    this.places = const [],
  });

  final List<VideoFeedItem> videos;
  final List<SearchUserItem> users;
  final List<SoundItem> sounds;
  final List<TrendingHashtagItem> hashtags;
  final List<PlaceItem> places;

  bool get isEmpty =>
      videos.isEmpty &&
      users.isEmpty &&
      sounds.isEmpty &&
      hashtags.isEmpty &&
      places.isEmpty;

  factory UnifiedSearchResult.fromJson(Map<String, dynamic> json) {
    final rawVideos = json['videos'] as List<dynamic>? ?? const [];
    final rawUsers = json['users'] as List<dynamic>? ?? const [];
    final rawSounds = json['sounds'] as List<dynamic>? ?? const [];
    final rawHashtags = json['hashtags'] as List<dynamic>? ?? const [];
    final rawPlaces = json['places'] as List<dynamic>? ?? const [];

    return UnifiedSearchResult(
      videos: rawVideos
          .whereType<Map<String, dynamic>>()
          .map(VideoFeedItem.fromJson)
          .toList(growable: false),
      users: rawUsers
          .whereType<Map<String, dynamic>>()
          .map(SearchUserItem.fromJson)
          .toList(growable: false),
      sounds: rawSounds
          .whereType<Map<String, dynamic>>()
          .map(SoundItem.fromJson)
          .toList(growable: false),
      hashtags: rawHashtags
          .whereType<Map<String, dynamic>>()
          .map(TrendingHashtagItem.fromJson)
          .toList(growable: false),
      places: rawPlaces
          .whereType<Map<String, dynamic>>()
          .map(PlaceItem.fromJson)
          .toList(growable: false),
    );
  }
}

class DiscoveryRepository {
  DiscoveryRepository(this._dio);

  final Dio _dio;

  Future<UnifiedSearchResult> search({
    required String query,
    String type = 'top',
    int limit = 20,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/search',
      queryParameters: {
        'q': query.trim(),
        'type': type,
        'limit': limit,
      },
    );
    final data = res.data?['data'] as Map<String, dynamic>? ?? const {};
    return UnifiedSearchResult.fromJson(data);
  }

  Future<List<TrendingHashtagItem>> fetchTrendingHashtags({
    int limit = 15,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/hashtags/trending',
      queryParameters: {'limit': limit},
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(TrendingHashtagItem.fromJson)
        .toList(growable: false);
  }

  Future<List<VideoFeedItem>> fetchHashtagVideos(
    String tag, {
    int limit = 24,
  }) async {
    final clean = tag.replaceFirst('#', '').trim().toLowerCase();
    final res = await _dio.get<Map<String, dynamic>>(
      '/hashtags/${Uri.encodeComponent(clean)}/videos',
      queryParameters: {'limit': limit},
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(VideoFeedItem.fromJson)
        .toList(growable: false);
  }
}

final discoveryRepositoryProvider = Provider<DiscoveryRepository>((ref) {
  return DiscoveryRepository(ref.watch(dioProvider));
});
