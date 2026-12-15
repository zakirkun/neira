import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/env_config.dart';
import '../../../core/network/dio_client.dart';
import '../../feed/domain/video_feed_item.dart';

class SoundItem {
  const SoundItem({
    required this.id,
    required this.title,
    this.authorUsername,
    this.audioUrl,
    this.coverUrl,
    this.durationMs = 15000,
    this.usageCount = 0,
    this.isOriginal = false,
    this.isMuted = false,
    this.isSaved = false,
    this.waveformPeaks = const [],
  });

  final String id;
  final String title;
  final String? authorUsername;
  final String? audioUrl;
  final String? coverUrl;
  final int durationMs;
  final int usageCount;
  final bool isOriginal;
  final bool isMuted;
  final bool isSaved;
  final List<double> waveformPeaks;

  SoundItem copyWith({bool? isSaved}) {
    return SoundItem(
      id: id,
      title: title,
      authorUsername: authorUsername,
      audioUrl: audioUrl,
      coverUrl: coverUrl,
      durationMs: durationMs,
      usageCount: usageCount,
      isOriginal: isOriginal,
      isMuted: isMuted,
      isSaved: isSaved ?? this.isSaved,
      waveformPeaks: waveformPeaks,
    );
  }

  static String? _resolveUrl(Object? raw) {
    if (raw is! String || raw.trim().isEmpty) return null;
    final resolved = EnvConfig.resolveGatewayUrl(raw);
    return resolved.isEmpty ? null : resolved;
  }

  factory SoundItem.fromJson(Map<String, dynamic> json) {
    final rawPeaks = json['waveformPeaks'] as List<dynamic>? ?? const [];
    final peaks = rawPeaks
        .whereType<num>()
        .map((n) => n.toDouble().clamp(0.05, 1.0))
        .toList(growable: false);

    return SoundItem(
      id: json['id'] as String,
      title: json['title'] as String? ?? 'Original Sound',
      authorUsername: json['authorUsername'] as String?,
      audioUrl: _resolveUrl(json['audioUrl']),
      coverUrl: _resolveUrl(json['coverUrl']),
      durationMs: (json['durationMs'] as num?)?.toInt() ?? 15000,
      usageCount: (json['usageCount'] as num?)?.toInt() ?? 0,
      isOriginal: json['isOriginal'] as bool? ?? false,
      isMuted: json['isMuted'] as bool? ?? false,
      isSaved: json['isSaved'] as bool? ?? false,
      waveformPeaks: peaks,
    );
  }
}

class SoundsRepository {
  SoundsRepository(this._dio);

  final Dio _dio;

  Future<List<SoundItem>> listSounds({
    String? query,
    bool savedOnly = false,
    int limit = 25,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/sounds',
      queryParameters: {
        if (query != null && query.trim().isNotEmpty) 'q': query.trim(),
        if (savedOnly) 'saved': 'true',
        'limit': limit,
      },
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(SoundItem.fromJson)
        .toList(growable: false);
  }

  Future<SoundItem> getSoundById(String soundId) async {
    final res = await _dio.get<Map<String, dynamic>>('/sounds/$soundId');
    return SoundItem.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<List<VideoFeedItem>> getSoundVideos(
    String soundId, {
    int limit = 24,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/sounds/$soundId/videos',
      queryParameters: {'limit': limit},
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(VideoFeedItem.fromJson)
        .toList(growable: false);
  }

  Future<void> setSaved(String soundId, {required bool save}) async {
    if (save) {
      await _dio.post<void>('/sounds/$soundId/save');
    } else {
      await _dio.delete<void>('/sounds/$soundId/save');
    }
  }
}

final soundsRepositoryProvider = Provider<SoundsRepository>((ref) {
  return SoundsRepository(ref.watch(dioProvider));
});
