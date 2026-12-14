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
    return DmSharedVideoCard(
      id: json['id'] as String,
      authorUsername: json['authorUsername'] as String? ?? 'neira',
      caption: json['caption'] as String?,
      posterUrl: json['posterUrl'] as String?,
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

  DmMessageItem copyWith({
    String? id,
    MessageDeliveryState? deliveryState,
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
    );
  }

  factory DmMessageItem.fromJson(Map<String, dynamic> json) {
    final shared = json['sharedVideo'] as Map<String, dynamic>?;
    return DmMessageItem(
      id: json['id'] as String,
      clientMsgId: json['clientMsgId'] as String?,
      conversationId: json['conversationId'] as String,
      senderId: json['senderId'] as String,
      msgType: json['msgType'] as String? ?? 'TEXT',
      body: json['body'] as String?,
      sharedVideo: shared != null ? DmSharedVideoCard.fromJson(shared) : null,
      deliveryState: MessageDeliveryState.sent,
      createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '') ?? DateTime.now(),
    );
  }
}

class DmConversationSummary {
  const DmConversationSummary({
    required this.id,
    required this.peerId,
    required this.peerUsername,
    required this.peerDisplayName,
    required this.lastMessagePreview,
    this.isRequest = false,
    this.unreadCount = 0,
  });

  final String id;
  final String peerId;
  final String peerUsername;
  final String peerDisplayName;
  final String lastMessagePreview;
  final bool isRequest;
  final int unreadCount;
}
