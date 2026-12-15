import '../../../core/config/env_config.dart';

class VideoFeedItem {
  const VideoFeedItem({
    required this.id,
    this.authorId,
    required this.authorUsername,
    required this.authorDisplayName,
    this.authorAvatarUrl,
    this.authorVerified = false,
    this.caption,
    this.hlsMasterUrl,
    this.mp4FallbackUrl,
    this.posterUrl,
    this.thumbhash,
    this.soundId,
    this.soundTitle,
    this.soundAuthorUsername,
    this.soundCoverUrl,
    this.placeId,
    this.placeSlug,
    this.placeName,
    this.placeRegion,
    this.remixType,
    this.parentVideoId,
    this.allowComments = true,
    this.allowDuet = true,
    this.allowStitch = true,
    this.allowDownload = true,
    this.durationMs = 15000,
    this.viewsCount = 0,
    this.likesCount = 0,
    this.commentsCount = 0,
    this.bookmarksCount = 0,
    this.sharesCount = 0,
    this.hasLiked = false,
    this.hasBookmarked = false,
  });

  final String id;
  final String? authorId;
  final String authorUsername;
  final String authorDisplayName;
  final String? authorAvatarUrl;
  final bool authorVerified;
  final String? caption;
  final String? hlsMasterUrl;
  final String? mp4FallbackUrl;
  final String? posterUrl;
  final String? thumbhash;
  final String? soundId;
  final String? soundTitle;
  final String? soundAuthorUsername;
  final String? soundCoverUrl;
  final String? placeId;
  final String? placeSlug;
  final String? placeName;
  final String? placeRegion;
  final String? remixType;
  final String? parentVideoId;
  final bool allowComments;
  final bool allowDuet;
  final bool allowStitch;
  final bool allowDownload;
  final int durationMs;
  final int viewsCount;
  final int likesCount;
  final int commentsCount;
  final int bookmarksCount;
  final int sharesCount;
  final bool hasLiked;
  final bool hasBookmarked;

  /// Best available stream URL (adaptive HLS master preferred, MP4 fallback if HLS absent).
  String? get playableUrl {
    if (hlsMasterUrl != null && hlsMasterUrl!.isNotEmpty) return hlsMasterUrl;
    if (mp4FallbackUrl != null && mp4FallbackUrl!.isNotEmpty) return mp4FallbackUrl;
    return null;
  }

  VideoFeedItem copyWith({
    int? likesCount,
    bool? hasLiked,
    int? commentsCount,
    int? bookmarksCount,
    bool? hasBookmarked,
    int? sharesCount,
  }) {
    return VideoFeedItem(
      id: id,
      authorId: authorId,
      authorUsername: authorUsername,
      authorDisplayName: authorDisplayName,
      authorAvatarUrl: authorAvatarUrl,
      authorVerified: authorVerified,
      caption: caption,
      hlsMasterUrl: hlsMasterUrl,
      mp4FallbackUrl: mp4FallbackUrl,
      posterUrl: posterUrl,
      thumbhash: thumbhash,
      soundId: soundId,
      soundTitle: soundTitle,
      soundAuthorUsername: soundAuthorUsername,
      soundCoverUrl: soundCoverUrl,
      placeId: placeId,
      placeSlug: placeSlug,
      placeName: placeName,
      placeRegion: placeRegion,
      remixType: remixType,
      parentVideoId: parentVideoId,
      allowComments: allowComments,
      allowDuet: allowDuet,
      allowStitch: allowStitch,
      allowDownload: allowDownload,
      durationMs: durationMs,
      viewsCount: viewsCount,
      likesCount: likesCount ?? this.likesCount,
      commentsCount: commentsCount ?? this.commentsCount,
      bookmarksCount: bookmarksCount ?? this.bookmarksCount,
      sharesCount: sharesCount ?? this.sharesCount,
      hasLiked: hasLiked ?? this.hasLiked,
      hasBookmarked: hasBookmarked ?? this.hasBookmarked,
    );
  }

  static String? _resolveOptionalUrl(Object? raw) {
    if (raw is! String || raw.trim().isEmpty) return null;
    final resolved = EnvConfig.resolveGatewayUrl(raw);
    return resolved.isEmpty ? null : resolved;
  }

  factory VideoFeedItem.fromJson(Map<String, dynamic> json) {
    final author = json['author'] as Map<String, dynamic>? ?? const {};
    final sound = json['sound'] as Map<String, dynamic>?;
    final place = json['place'] as Map<String, dynamic>?;

    return VideoFeedItem(
      id: json['id'] as String,
      authorId: (author['id'] ?? json['authorId']) as String?,
      authorUsername: author['username'] as String? ?? 'neira',
      authorDisplayName: author['displayName'] as String? ?? 'Neira Creator',
      authorAvatarUrl: _resolveOptionalUrl(author['avatarUrl']),
      authorVerified: author['isVerified'] as bool? ?? false,
      caption: json['caption'] as String?,
      hlsMasterUrl: _resolveOptionalUrl(json['hlsMasterUrl']),
      mp4FallbackUrl: _resolveOptionalUrl(json['mp4FallbackUrl']),
      posterUrl: _resolveOptionalUrl(json['posterUrl']),
      thumbhash: json['thumbhash'] as String?,
      soundId: (sound?['id'] ?? json['soundId']) as String?,
      soundTitle: sound?['title'] as String?,
      soundAuthorUsername: sound?['authorUsername'] as String?,
      soundCoverUrl: _resolveOptionalUrl(sound?['coverUrl']),
      placeId: (place?['id'] ?? json['placeId']) as String?,
      placeSlug: place?['slug'] as String?,
      placeName: place?['name'] as String?,
      placeRegion: place?['region'] as String?,
      remixType: json['remixType'] as String?,
      parentVideoId: json['parentVideoId'] as String?,
      allowComments: json['allowComments'] as bool? ?? true,
      allowDuet: json['allowDuet'] as bool? ?? true,
      allowStitch: json['allowStitch'] as bool? ?? true,
      allowDownload: json['allowDownload'] as bool? ?? true,
      durationMs: (json['durationMs'] as num?)?.toInt() ?? 15000,
      viewsCount: (json['viewsCount'] as num?)?.toInt() ?? 0,
      likesCount: (json['likesCount'] as num?)?.toInt() ?? 0,
      commentsCount: (json['commentsCount'] as num?)?.toInt() ?? 0,
      bookmarksCount: (json['bookmarksCount'] as num?)?.toInt() ?? 0,
      sharesCount: (json['sharesCount'] as num?)?.toInt() ?? 0,
      hasLiked: json['hasLiked'] as bool? ?? false,
      hasBookmarked: json['hasBookmarked'] as bool? ?? false,
    );
  }
}

class FeedPageResult {
  const FeedPageResult({
    required this.items,
    required this.nextCursor,
    required this.hasMore,
  });

  final List<VideoFeedItem> items;
  final String? nextCursor;
  final bool hasMore;
}
