import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';

class CommentItem {
  const CommentItem({
    required this.id,
    required this.videoId,
    this.authorId,
    required this.authorUsername,
    required this.authorDisplayName,
    required this.body,
    this.parentCommentId,
    this.isPinned = false,
    this.likedByCreator = false,
    this.likesCount = 0,
    this.repliesCount = 0,
    this.hasLiked = false,
  });

  final String id;
  final String videoId;
  final String? authorId;
  final String authorUsername;
  final String authorDisplayName;
  final String body;
  final String? parentCommentId;
  final bool isPinned;
  final bool likedByCreator;
  final int likesCount;
  final int repliesCount;
  final bool hasLiked;

  CommentItem copyWith({
    bool? isPinned,
    bool? hasLiked,
    int? likesCount,
    int? repliesCount,
  }) {
    return CommentItem(
      id: id,
      videoId: videoId,
      authorId: authorId,
      authorUsername: authorUsername,
      authorDisplayName: authorDisplayName,
      body: body,
      parentCommentId: parentCommentId,
      isPinned: isPinned ?? this.isPinned,
      likedByCreator: likedByCreator,
      likesCount: likesCount ?? this.likesCount,
      repliesCount: repliesCount ?? this.repliesCount,
      hasLiked: hasLiked ?? this.hasLiked,
    );
  }

  factory CommentItem.fromJson(Map<String, dynamic> json) {
    final author = json['author'] as Map<String, dynamic>? ?? const {};
    final username = author['username'] as String? ?? 'neira_user';
    final displayName = (author['displayName'] as String?)?.trim();
    return CommentItem(
      id: json['id'] as String,
      videoId: json['videoId'] as String,
      authorId: (author['id'] ?? json['userId']) as String?,
      parentCommentId: json['parentCommentId'] as String?,
      authorUsername: username,
      authorDisplayName:
          (displayName != null && displayName.isNotEmpty) ? displayName : username,
      body: json['body'] as String? ?? '',
      isPinned: json['isPinned'] as bool? ?? false,
      likedByCreator: json['likedByCreator'] as bool? ?? false,
      likesCount: (json['likesCount'] as num?)?.toInt() ?? 0,
      repliesCount: (json['repliesCount'] as num?)?.toInt() ?? 0,
      hasLiked: json['hasLiked'] as bool? ?? false,
    );
  }
}

class WatchTelemetryEvent {
  const WatchTelemetryEvent({
    required this.videoId,
    required this.watchDurationMs,
    required this.completionRatio,
    this.didLoop = false,
    this.didSkipFast = false,
    this.sourceFeed = 'FOR_YOU',
  });

  final String videoId;
  final int watchDurationMs;
  final double completionRatio;
  final bool didLoop;
  final bool didSkipFast;
  final String sourceFeed;

  Map<String, dynamic> toJson() => {
        'videoId': videoId,
        'watchDurationMs': watchDurationMs,
        'completionRatio': completionRatio,
        'didLoop': didLoop,
        'didSkipFast': didSkipFast,
        'sourceFeed': sourceFeed,
      };
}

/// Batches watch telemetry events locally and flushes automatically every [flushThreshold]
/// swipes (default 5) to minimize mobile radio wakeups and backend write load.
class WatchTelemetryBuffer {
  WatchTelemetryBuffer({
    required this.onFlush,
    this.flushThreshold = 5,
  });

  final Future<void> Function(List<WatchTelemetryEvent> batch) onFlush;
  final int flushThreshold;
  final List<WatchTelemetryEvent> _pending = [];

  int get pendingCount => _pending.length;

  Future<void> record({
    required String videoId,
    required int watchDurationMs,
    required int videoDurationMs,
    bool didLoop = false,
    String sourceFeed = 'FOR_YOU',
  }) async {
    final ratio = videoDurationMs > 0
        ? (watchDurationMs / videoDurationMs).clamp(0.0, 5.0)
        : 0.0;

    _pending.add(
      WatchTelemetryEvent(
        videoId: videoId,
        watchDurationMs: watchDurationMs,
        completionRatio: double.parse(ratio.toStringAsFixed(3)),
        didLoop: didLoop,
        didSkipFast: watchDurationMs < 1500 && ratio < 0.25,
        sourceFeed: sourceFeed,
      ),
    );

    if (_pending.length >= flushThreshold) {
      await flush();
    }
  }

  Future<void> flush() async {
    if (_pending.isEmpty) return;
    final batch = List<WatchTelemetryEvent>.from(_pending);
    _pending.clear();
    try {
      await onFlush(batch);
    } catch (_) {
      // Re-queue up to 25 events on transient offline failure
      final combined = [...batch, ..._pending];
      _pending
        ..clear()
        ..addAll(combined.take(25));
    }
  }
}

class EngagementRepository {
  EngagementRepository(this._dio);

  final Dio _dio;

  Future<void> toggleLike(String videoId, {required bool like}) async {
    if (like) {
      await _dio.post<void>('/videos/$videoId/like');
    } else {
      await _dio.delete<void>('/videos/$videoId/like');
    }
  }

  Future<void> toggleBookmark(
    String videoId, {
    required bool bookmark,
    String? folderId,
  }) async {
    if (bookmark) {
      await _dio.post<void>(
        '/videos/$videoId/bookmark',
        data: {'folderId': ?folderId},
      );
    } else {
      await _dio.delete<void>('/videos/$videoId/bookmark');
    }
  }

  Future<void> recordShare(String videoId) async {
    await _dio.post<void>('/videos/$videoId/share');
  }

  Future<List<CommentItem>> fetchComments(String videoId) async {
    final res = await _dio.get<Map<String, dynamic>>('/videos/$videoId/comments');
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(CommentItem.fromJson)
        .toList();
  }

  Future<List<CommentItem>> fetchCommentReplies(String commentId) async {
    final res =
        await _dio.get<Map<String, dynamic>>('/comments/$commentId/replies');
    final list = res.data?['data'] as List<dynamic>? ?? const [];
    return list
        .whereType<Map<String, dynamic>>()
        .map(CommentItem.fromJson)
        .toList();
  }

  Future<CommentItem> postComment({
    required String videoId,
    required String body,
    String? parentCommentId,
  }) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/videos/$videoId/comments',
      data: {
        'body': body,
        'parentCommentId': ?parentCommentId,
      },
    );
    return CommentItem.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<void> toggleCommentLike(String commentId, {required bool like}) async {
    if (like) {
      await _dio.post<void>('/comments/$commentId/like');
    } else {
      await _dio.delete<void>('/comments/$commentId/like');
    }
  }

  Future<void> pinComment(String commentId) async {
    await _dio.post<void>('/comments/$commentId/pin');
  }

  Future<void> deleteComment(String commentId) async {
    await _dio.delete<void>('/comments/$commentId');
  }

  Future<void> reportContent({
    required String targetType,
    required String targetId,
    required String reason,
    String? details,
  }) async {
    await _dio.post<void>(
      '/reports',
      data: {
        'targetType': targetType,
        'targetId': targetId,
        'reason': reason,
        if (details != null && details.trim().isNotEmpty)
          'details': details.trim(),
      },
    );
  }

  Future<void> sendWatchBatch(List<WatchTelemetryEvent> events) async {
    if (events.isEmpty) return;
    await _dio.post<void>(
      '/telemetry/watch-batch',
      data: {'events': events.map((e) => e.toJson()).toList()},
    );
  }
}

final engagementRepositoryProvider = Provider<EngagementRepository>((ref) {
  return EngagementRepository(ref.watch(dioProvider));
});

final watchTelemetryBufferProvider = Provider<WatchTelemetryBuffer>((ref) {
  final repo = ref.watch(engagementRepositoryProvider);
  return WatchTelemetryBuffer(
    onFlush: (batch) => repo.sendWatchBatch(batch),
  );
});
