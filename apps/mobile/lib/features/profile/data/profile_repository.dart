import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../../auth/domain/auth_models.dart';
import '../../feed/domain/video_feed_item.dart';

class SessionDeviceItem {
  const SessionDeviceItem({
    required this.id,
    this.deviceId,
    this.deviceName,
    this.platform,
    this.ipAddress,
    required this.createdAt,
    required this.expiresAt,
  });

  final String id;
  final String? deviceId;
  final String? deviceName;
  final String? platform;
  final String? ipAddress;
  final String createdAt;
  final String expiresAt;

  factory SessionDeviceItem.fromJson(Map<String, dynamic> json) {
    return SessionDeviceItem(
      id: json['id'] as String,
      deviceId: json['deviceId'] as String?,
      deviceName: json['deviceName'] as String?,
      platform: json['platform'] as String?,
      ipAddress: json['ipAddress'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      expiresAt: json['expiresAt'] as String? ?? '',
    );
  }
}

class ProfileRepository {
  ProfileRepository(this._dio);

  final Dio _dio;

  Future<NeiraUser> fetchMe() async {
    final res = await _dio.get<Map<String, dynamic>>('/users/me');
    return NeiraUser.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<NeiraUser> fetchByUsername(String username) async {
    final clean = username.replaceFirst('@', '').trim();
    final res = await _dio.get<Map<String, dynamic>>(
      '/users/${Uri.encodeComponent(clean)}',
    );
    return NeiraUser.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<NeiraUser> updateProfile({
    String? displayName,
    String? bio,
    String? avatarUrl,
    bool? isPrivate,
  }) async {
    final res = await _dio.patch<Map<String, dynamic>>(
      '/users/me',
      data: {
        if (displayName != null) 'displayName': displayName.trim(),
        if (bio != null) 'bio': bio.trim(),
        if (avatarUrl != null && avatarUrl.trim().isNotEmpty)
          'avatarUrl': avatarUrl.trim(),
        'isPrivate': ?isPrivate,
      },
    );
    return NeiraUser.fromJson(res.data!['data'] as Map<String, dynamic>);
  }

  Future<List<VideoFeedItem>> fetchUserVideos(
    String username, {
    int limit = 24,
  }) async {
    final clean = username.replaceFirst('@', '').trim();
    final res = await _dio.get<Map<String, dynamic>>(
      '/users/${Uri.encodeComponent(clean)}/videos',
      queryParameters: {'limit': limit},
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(VideoFeedItem.fromJson)
        .toList(growable: false);
  }

  Future<List<VideoFeedItem>> fetchUserLikes(
    String username, {
    int limit = 24,
  }) async {
    final clean = username.replaceFirst('@', '').trim();
    final res = await _dio.get<Map<String, dynamic>>(
      '/users/${Uri.encodeComponent(clean)}/likes',
      queryParameters: {'limit': limit},
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(VideoFeedItem.fromJson)
        .toList(growable: false);
  }

  Future<List<VideoFeedItem>> fetchMyBookmarks({int limit = 24}) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/bookmarks',
      queryParameters: {'limit': limit},
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(VideoFeedItem.fromJson)
        .toList(growable: false);
  }

  Future<void> toggleFollow(String userId, {required bool follow}) async {
    if (follow) {
      await _dio.post<void>('/users/$userId/follow');
    } else {
      await _dio.delete<void>('/users/$userId/follow');
    }
  }

  Future<void> toggleBlock(String userId, {required bool block}) async {
    if (block) {
      await _dio.post<void>('/users/$userId/block');
    } else {
      await _dio.delete<void>('/users/$userId/block');
    }
  }

  Future<void> toggleMute(String userId, {required bool mute}) async {
    if (mute) {
      await _dio.post<void>('/users/$userId/mute');
    } else {
      await _dio.delete<void>('/users/$userId/mute');
    }
  }

  Future<List<SessionDeviceItem>> listSessions() async {
    final res = await _dio.get<Map<String, dynamic>>('/users/me/sessions');
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(SessionDeviceItem.fromJson)
        .toList(growable: false);
  }

  Future<void> revokeSession(String sessionId) async {
    await _dio.delete<void>('/users/me/sessions/$sessionId');
  }

  Future<void> deleteVideo(String videoId) async {
    await _dio.delete<void>('/videos/$videoId');
  }
}

final profileRepositoryProvider = Provider<ProfileRepository>((ref) {
  return ProfileRepository(ref.watch(dioProvider));
});
