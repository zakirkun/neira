import '../../../core/config/env_config.dart';
import '../../feed/domain/video_feed_item.dart';

class PlaceItem {
  const PlaceItem({
    required this.id,
    required this.slug,
    required this.name,
    required this.region,
    required this.category,
    required this.latitude,
    required this.longitude,
    this.description,
    this.coverUrl,
    this.distanceKm,
    this.isVerified = false,
    this.isFeatured = false,
    this.videosCount = 0,
  });

  final String id;
  final String slug;
  final String name;
  final String region;
  final String category;
  final double latitude;
  final double longitude;
  final String? description;
  final String? coverUrl;
  final double? distanceKm;
  final bool isVerified;
  final bool isFeatured;
  final int videosCount;

  factory PlaceItem.fromJson(Map<String, dynamic> json) {
    final rawCover = json['coverUrl'] as String?;
    return PlaceItem(
      id: json['id'] as String,
      slug: json['slug'] as String,
      name: json['name'] as String,
      region: json['region'] as String? ?? 'Maluku, ID',
      category: json['category'] as String? ?? 'ISLAND',
      latitude: (json['latitude'] as num?)?.toDouble() ?? -4.5246,
      longitude: (json['longitude'] as num?)?.toDouble() ?? 129.896,
      description: json['description'] as String?,
      coverUrl: (rawCover != null && rawCover.isNotEmpty)
          ? EnvConfig.resolveGatewayUrl(rawCover)
          : null,
      distanceKm: (json['distanceKm'] as num?)?.toDouble(),
      isVerified: json['isVerified'] as bool? ?? false,
      isFeatured: json['isFeatured'] as bool? ?? false,
      videosCount: (json['videosCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class CuratedCollectionItem {
  const CuratedCollectionItem({
    required this.id,
    required this.slug,
    required this.title,
    this.subtitle,
    this.coverUrl,
    this.regionTag,
    this.videosCount = 0,
  });

  final String id;
  final String slug;
  final String title;
  final String? subtitle;
  final String? coverUrl;
  final String? regionTag;
  final int videosCount;

  factory CuratedCollectionItem.fromJson(Map<String, dynamic> json) {
    final rawCover = json['coverUrl'] as String?;
    return CuratedCollectionItem(
      id: json['id'] as String,
      slug: json['slug'] as String,
      title: json['title'] as String,
      subtitle: json['subtitle'] as String?,
      coverUrl: (rawCover != null && rawCover.isNotEmpty)
          ? EnvConfig.resolveGatewayUrl(rawCover)
          : null,
      regionTag: json['regionTag'] as String?,
      videosCount: (json['videosCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class CuratedCollectionDetail {
  const CuratedCollectionDetail({
    required this.collection,
    required this.videos,
  });

  final CuratedCollectionItem collection;
  final List<VideoFeedItem> videos;

  factory CuratedCollectionDetail.fromJson(Map<String, dynamic> json) {
    final colJson = json['collection'] is Map<String, dynamic>
        ? json['collection'] as Map<String, dynamic>
        : json;
    final rawVideos = json['videos'] as List<dynamic>? ?? const [];
    return CuratedCollectionDetail(
      collection: CuratedCollectionItem.fromJson(colJson),
      videos: rawVideos
          .whereType<Map<String, dynamic>>()
          .map(VideoFeedItem.fromJson)
          .toList(growable: false),
    );
  }
}
