import 'package:flutter_test/flutter_test.dart';
import 'package:neira_mobile/features/dm/domain/dm_models.dart';

void main() {
  test('DmMessageItem parses inline VIDEO_SHARE snapshot and updates delivery state', () {
    final msg = DmMessageItem.fromJson({
      'id': 'msg-1',
      'clientMsgId': 'c-1',
      'conversationId': 'conv-1',
      'senderId': 'usr-1',
      'msgType': 'VIDEO_SHARE',
      'body': 'Watch this!',
      'sharedVideo': {
        'id': 'vid-banda',
        'authorUsername': 'banda_stories',
        'caption': 'Sunset at Fort Belgica',
      },
      'createdAt': '2026-12-14T10:00:00.000Z',
    });

    expect(msg.msgType, 'VIDEO_SHARE');
    expect(msg.sharedVideo?.id, 'vid-banda');
    expect(msg.sharedVideo?.authorUsername, 'banda_stories');
    expect(msg.deliveryState, MessageDeliveryState.sent);

    final readMsg = msg.copyWith(deliveryState: MessageDeliveryState.read);
    expect(readMsg.deliveryState, MessageDeliveryState.read);
  });
}
