class VideoFeedItem {
  const VideoFeedItem({
    required this.id,
    required this.authorUsername,
    required this.authorDisplayName,
    this.authorAvatarUrl,
    this.authorVerified = false,
    this.caption,
    this.hlsMasterUrl,
    this.posterUrl,
    this.thumbhash,
    this.soundTitle,
    this.placeName,
    this.placeRegion,
    this.durationMs = 15000,
    this.likesCount = 0,
    this.commentsCount = 0,
    this.bookmarksCount = 0,
    this.sharesCount = 0,
    this.hasLiked = false,
    this.hasBookmarked = false,
  });

  final String id;
  final String authorUsername;
  final String authorDisplayName;
  final String? authorAvatarUrl;
  final bool authorVerified;
  final String? caption;
  final String? hlsMasterUrl;
  final String? posterUrl;
  final String? thumbhash;
  final String? soundTitle;
  final String? placeName;
  final String? placeRegion;
  final int durationMs;
  final int likesCount;
  final int commentsCount;
  final int bookmarksCount;
  final int sharesCount;
  final bool hasLiked;
  final bool hasBookmarked;

  VideoFeedItem copyWith({
    int? likesCount,
    bool? hasLiked,
    int? bookmarksCount,
    bool? hasBookmarked,
  }) {
    return VideoFeedItem(
      id: id,
      authorUsername: authorUsername,
      authorDisplayName: authorDisplayName,
      authorAvatarUrl: authorAvatarUrl,
      authorVerified: authorVerified,
      caption: caption,
      hlsMasterUrl: hlsMasterUrl,
      posterUrl: posterUrl,
      thumbhash: thumbhash,
      soundTitle: soundTitle,
      placeName: placeName,
      placeRegion: placeRegion,
      durationMs: durationMs,
      likesCount: likesCount ?? this.likesCount,
      commentsCount: commentsCount,
      bookmarksCount: bookmarksCount ?? this.bookmarksCount,
      sharesCount: sharesCount,
      hasLiked: hasLiked ?? this.hasLiked,
      hasBookmarked: hasBookmarked ?? this.hasBookmarked,
    );
  }

  factory VideoFeedItem.fromJson(Map<String, dynamic> json) {
    final author = json['author'] as Map<String, dynamic>? ?? const {};
    final sound = json['sound'] as Map<String, dynamic>?;
    final place = json['place'] as Map<String, dynamic>?;

    return VideoFeedItem(
      id: json['id'] as String,
      authorUsername: author['username'] as String? ?? 'neira',
      authorDisplayName: author['displayName'] as String? ?? 'Neira Creator',
      authorAvatarUrl: author['avatarUrl'] as String?,
      authorVerified: author['isVerified'] as bool? ?? false,
      caption: json['caption'] as String?,
      hlsMasterUrl: json['hlsMasterUrl'] as String?,
      posterUrl: json['posterUrl'] as String?,
      thumbhash: json['thumbhash'] as String?,
      soundTitle: sound?['title'] as String?,
      placeName: place?['name'] as String?,
      placeRegion: place?['region'] as String?,
      durationMs: (json['durationMs'] as num?)?.toInt() ?? 15000,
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
