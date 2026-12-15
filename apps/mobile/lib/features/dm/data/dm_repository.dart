import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/dio_client.dart';
import '../domain/dm_models.dart';

class DmRepository {
  DmRepository(this._dio);

  final Dio _dio;

  Future<List<DmConversationSummary>> listConversations({
    bool requestsOnly = false,
    int limit = 30,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/dm/conversations',
      queryParameters: {
        'requests': requestsOnly ? 'true' : 'false',
        'limit': limit,
      },
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(DmConversationSummary.fromJson)
        .toList(growable: false);
  }

  Future<({String conversationId, bool isRequest})> openConversation(
    String recipientId,
  ) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/dm/conversations',
      data: {'recipientId': recipientId},
    );
    final data = res.data!['data'] as Map<String, dynamic>;
    return (
      conversationId: data['conversationId'] as String,
      isRequest: data['isRequest'] as bool? ?? false,
    );
  }

  Future<void> acceptRequest(String conversationId) async {
    await _dio.post<void>('/dm/conversations/$conversationId/accept');
  }

  Future<List<DmMessageItem>> listMessages(
    String conversationId, {
    int limit = 50,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/dm/conversations/$conversationId/messages',
      queryParameters: {'limit': limit},
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(DmMessageItem.fromJson)
        .toList(growable: false);
  }

  Future<DmMessageItem> sendMessage({
    String? clientMsgId,
    String? conversationId,
    String? recipientId,
    String msgType = 'TEXT',
    String? body,
    String? sharedVideoId,
  }) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/dm/messages',
      data: {
        'clientMsgId': ?clientMsgId,
        'conversationId': ?conversationId,
        'recipientId': ?recipientId,
        'msgType': msgType,
        'body': ?body,
        'sharedVideoId': ?sharedVideoId,
      },
    );
    final data = res.data!['data'] as Map<String, dynamic>;
    final msgJson = data['message'] is Map<String, dynamic>
        ? data['message'] as Map<String, dynamic>
        : data;
    return DmMessageItem.fromJson(msgJson);
  }

  Future<void> markConversationRead(
    String conversationId,
    String lastReadMessageId,
  ) async {
    await _dio.post<void>(
      '/dm/conversations/$conversationId/read',
      data: {'lastReadMessageId': lastReadMessageId},
    );
  }

  Future<void> reactToMessage(String messageId, String emoji) async {
    await _dio.post<void>(
      '/dm/messages/$messageId/react',
      data: {'emoji': emoji},
    );
  }

  Future<void> updateDmPrivacy(String dmPrivacy) async {
    await _dio.patch<void>(
      '/dm/settings',
      data: {'dmPrivacy': dmPrivacy},
    );
  }

  Future<List<NotificationItem>> listNotifications({
    String category = 'ALL',
    int limit = 40,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/notifications',
      queryParameters: {
        'category': category,
        'limit': limit,
      },
    );
    final raw = res.data?['data'] as List<dynamic>? ?? const [];
    return raw
        .whereType<Map<String, dynamic>>()
        .map(NotificationItem.fromJson)
        .toList(growable: false);
  }

  Future<void> markNotificationsRead({List<String>? notificationIds}) async {
    await _dio.post<void>(
      '/notifications/mark-read',
      data: {
        if (notificationIds != null && notificationIds.isNotEmpty)
          'notificationIds': notificationIds,
      },
    );
  }
}

final dmRepositoryProvider = Provider<DmRepository>((ref) {
  return DmRepository(ref.watch(dioProvider));
});
