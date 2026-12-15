import '../../../core/config/env_config.dart';

enum MessageDeliveryState { sending, sent, read, failed }

class DmSharedVideoCard {
  const DmSharedVideoCard({
    required this.id,
    required this.authorUsername,
    this.caption,
    this.posterUrl,
  });

  final String id;
  final String authorUsername;
  final String? caption;
  final String? posterUrl;

  factory DmSharedVideoCard.fromJson(Map<String, dynamic> json) {
    final rawPoster = json['posterUrl'] as String?;
    return DmSharedVideoCard(
      id: json['id'] as String,
      authorUsername: json['authorUsername'] as String? ?? 'neira',
      caption: json['caption'] as String?,
      posterUrl: (rawPoster != null && rawPoster.isNotEmpty)
          ? EnvConfig.resolveGatewayUrl(rawPoster)
          : null,
    );
  }
}

class DmMessageItem {
  const DmMessageItem({
    required this.id,
    required this.conversationId,
    required this.senderId,
    required this.msgType,
    required this.createdAt,
    this.clientMsgId,
    this.body,
    this.sharedVideo,
    this.deliveryState = MessageDeliveryState.sent,
    this.reactions = const [],
  });

  final String id;
  final String? clientMsgId;
  final String conversationId;
  final String senderId;
  final String msgType; // TEXT | VIDEO_SHARE | IMAGE | SYSTEM
  final String? body;
  final DmSharedVideoCard? sharedVideo;
  final MessageDeliveryState deliveryState;
  final DateTime createdAt;
  final List<String> reactions;

  DmMessageItem copyWith({
    String? id,
    MessageDeliveryState? deliveryState,
    List<String>? reactions,
  }) {
    return DmMessageItem(
      id: id ?? this.id,
      clientMsgId: clientMsgId,
      conversationId: conversationId,
      senderId: senderId,
      msgType: msgType,
      body: body,
      sharedVideo: sharedVideo,
      deliveryState: deliveryState ?? this.deliveryState,
      createdAt: createdAt,
      reactions: reactions ?? this.reactions,
    );
  }

  factory DmMessageItem.fromJson(Map<String, dynamic> json) {
    final shared = json['sharedVideo'] as Map<String, dynamic>?;
    final rawReactions = json['reactions'] as List<dynamic>? ?? const [];
    final parsedReactions = <String>[];
    for (final r in rawReactions) {
      if (r is String) {
        parsedReactions.add(r);
      } else if (r is Map<String, dynamic> && r['emoji'] is String) {
        parsedReactions.add(r['emoji'] as String);
      }
    }

    return DmMessageItem(
      id: json['id'] as String,
      clientMsgId: json['clientMsgId'] as String?,
      conversationId: json['conversationId'] as String,
      senderId: json['senderId'] as String,
      msgType: json['msgType'] as String? ?? 'TEXT',
      body: json['body'] as String?,
      sharedVideo: shared != null ? DmSharedVideoCard.fromJson(shared) : null,
      deliveryState: MessageDeliveryState.sent,
      createdAt:
          DateTime.tryParse(json['createdAt'] as String? ?? '') ??
          DateTime.now(),
      reactions: parsedReactions,
    );
  }
}

class DmConversationSummary {
  const DmConversationSummary({
    required this.id,
    required this.peerId,
    required this.peerUsername,
    required this.peerDisplayName,
    this.peerAvatarUrl,
    this.peerVerified = false,
    required this.lastMessagePreview,
    this.lastMessageId,
    this.lastReadMessageId,
    this.isRequest = false,
    this.isAccepted = true,
    this.unreadCount = 0,
  });

  final String id;
  final String peerId;
  final String peerUsername;
  final String peerDisplayName;
  final String? peerAvatarUrl;
  final bool peerVerified;
  final String lastMessagePreview;
  final String? lastMessageId;
  final String? lastReadMessageId;
  final bool isRequest;
  final bool isAccepted;
  final int unreadCount;

  factory DmConversationSummary.fromJson(Map<String, dynamic> json) {
    final peer = json['peer'] as Map<String, dynamic>? ?? const {};
    final lastMsg = json['lastMessage'] as Map<String, dynamic>?;
    final rawAvatar = peer['avatarUrl'] as String?;
    final lastBody = lastMsg?['body'] as String?;
    final lastType = lastMsg?['msgType'] as String?;
    final preview = (lastBody != null && lastBody.trim().isNotEmpty)
        ? lastBody
        : lastType == 'VIDEO_SHARE'
            ? 'Shared a Neira video'
            : lastType == 'IMAGE'
                ? 'Sent an image'
                : 'Start chatting';

    final lastMsgId = lastMsg?['id'] as String?;
    final lastReadId = json['lastReadMessageId'] as String?;
    final rawUnread = (json['unreadCount'] as num?)?.toInt();
    final inferredUnread = rawUnread ??
        ((lastMsgId != null && lastMsgId != lastReadId) ? 1 : 0);

    return DmConversationSummary(
      id: json['id'] as String,
      peerId: peer['id'] as String? ?? '',
      peerUsername: peer['username'] as String? ?? 'neira_user',
      peerDisplayName:
          peer['displayName'] as String? ?? peer['username'] as String? ?? 'User',
      peerAvatarUrl: (rawAvatar != null && rawAvatar.isNotEmpty)
          ? EnvConfig.resolveGatewayUrl(rawAvatar)
          : null,
      peerVerified: peer['isVerified'] as bool? ?? false,
      lastMessagePreview: preview,
      lastMessageId: lastMsgId,
      lastReadMessageId: lastReadId,
      isRequest: json['isRequest'] as bool? ?? false,
      isAccepted: json['isAccepted'] as bool? ?? true,
      unreadCount: inferredUnread,
    );
  }
}

class NotificationItem {
  const NotificationItem({
    required this.id,
    required this.type,
    this.entityType,
    this.entityId,
    this.actorUsername,
    this.actorDisplayName,
    this.previewText,
    this.isRead = false,
    required this.createdAt,
  });

  final String id;
  final String type;
  final String? entityType;
  final String? entityId;
  final String? actorUsername;
  final String? actorDisplayName;
  final String? previewText;
  final bool isRead;
  final DateTime createdAt;

  NotificationItem copyWith({bool? isRead}) {
    return NotificationItem(
      id: id,
      type: type,
      entityType: entityType,
      entityId: entityId,
      actorUsername: actorUsername,
      actorDisplayName: actorDisplayName,
      previewText: previewText,
      isRead: isRead ?? this.isRead,
      createdAt: createdAt,
    );
  }

  factory NotificationItem.fromJson(Map<String, dynamic> json) {
    final actor = json['actor'] as Map<String, dynamic>?;
    return NotificationItem(
      id: json['id'] as String? ?? '',
      type: (json['type'] as String? ?? 'SYSTEM').toUpperCase(),
      entityType: json['entityType'] as String?,
      entityId: json['entityId'] as String?,
      actorUsername: actor?['username'] as String?,
      actorDisplayName: actor?['displayName'] as String?,
      previewText: json['previewText'] as String?,
      isRead: json['isRead'] as bool? ?? false,
      createdAt:
          DateTime.tryParse(json['createdAt'] as String? ?? '') ??
          DateTime.now(),
    );
  }
}
