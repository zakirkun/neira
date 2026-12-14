import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/neira_theme.dart';
import '../data/dm_socket_service.dart';
import '../domain/dm_models.dart';

class ChatRoomScreen extends ConsumerStatefulWidget {
  const ChatRoomScreen({
    super.key,
    required this.conversationId,
    required this.peerUsername,
  });

  final String conversationId;
  final String peerUsername;

  @override
  ConsumerState<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends ConsumerState<ChatRoomScreen> {
  final _inputController = TextEditingController();
  late List<DmMessageItem> _messages;

  @override
  void initState() {
    super.initState();
    _messages = [
      DmMessageItem(
        id: 'msg-demo-1',
        conversationId: widget.conversationId,
        senderId: 'peer',
        msgType: 'VIDEO_SHARE',
        body: 'Check out this sunset over Fort Belgica!',
        sharedVideo: const DmSharedVideoCard(
          id: 'showcase-banda-1',
          authorUsername: 'banda_stories',
          caption: 'Golden hour drifting past Gunung Api and Fort Belgica #BandaNeira',
        ),
        deliveryState: MessageDeliveryState.read,
        createdAt: DateTime.now().subtract(const Duration(minutes: 6)),
      ),
      DmMessageItem(
        id: 'msg-demo-2',
        conversationId: widget.conversationId,
        senderId: 'me',
        msgType: 'TEXT',
        body: 'Saving this spot for our Maluku trip!',
        deliveryState: MessageDeliveryState.read,
        createdAt: DateTime.now().subtract(const Duration(minutes: 3)),
      ),
    ];
  }

  void _sendText() {
    final text = _inputController.text.trim();
    if (text.isEmpty) return;

    final clientMsgId = 'cmsg_${DateTime.now().millisecondsSinceEpoch}';
    final optimistic = DmMessageItem(
      id: clientMsgId,
      clientMsgId: clientMsgId,
      conversationId: widget.conversationId,
      senderId: 'me',
      msgType: 'TEXT',
      body: text,
      deliveryState: MessageDeliveryState.sending,
      createdAt: DateTime.now(),
    );

    setState(() {
      _messages = [..._messages, optimistic];
      _inputController.clear();
    });

    ref.read(dmSocketServiceProvider).sendMessage(
          clientMsgId: clientMsgId,
          conversationId: widget.conversationId,
          body: text,
        );
  }

  @override
  void dispose() {
    _inputController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text('@${widget.peerUsername}'),
      ),
      body: Column(
        children: [
          Expanded(
            child: ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: _messages.length,
              itemBuilder: (context, idx) {
                final msg = _messages[idx];
                final isMine = msg.senderId == 'me';
                return Align(
                  alignment: isMine ? Alignment.centerRight : Alignment.centerLeft,
                  child: Container(
                    constraints: const BoxConstraints(maxWidth: 280),
                    margin: const EdgeInsets.only(bottom: 12),
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: isMine
                          ? NeiraTheme.oceanTeal.withValues(alpha: 0.24)
                          : NeiraTheme.surfaceElevated,
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: isMine
                            ? NeiraTheme.oceanTeal.withValues(alpha: 0.45)
                            : Colors.white12,
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (msg.sharedVideo != null) ...[
                          GestureDetector(
                            onTap: () => context.go('/feed'),
                            child: Container(
                              padding: const EdgeInsets.all(10),
                              margin: const EdgeInsets.only(bottom: 8),
                              decoration: BoxDecoration(
                                color: Colors.black38,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Row(
                                children: [
                                  Container(
                                    width: 44,
                                    height: 60,
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(8),
                                      gradient: const LinearGradient(
                                        colors: [NeiraTheme.oceanTeal, NeiraTheme.spiceCoral],
                                      ),
                                    ),
                                    child: const Icon(Icons.play_arrow_rounded),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          '@${msg.sharedVideo!.authorUsername}',
                                          style: const TextStyle(
                                            fontSize: 12,
                                            fontWeight: FontWeight.bold,
                                            color: NeiraTheme.oceanTeal,
                                          ),
                                        ),
                                        const SizedBox(height: 2),
                                        Text(
                                          msg.sharedVideo!.caption ?? 'Shared Neira Video',
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(fontSize: 11.5),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ],
                        if (msg.body != null && msg.body!.isNotEmpty)
                          Text(msg.body!, style: const TextStyle(fontSize: 14)),
                        if (isMine) ...[
                          const SizedBox(height: 4),
                          Align(
                            alignment: Alignment.bottomRight,
                            child: Text(
                              msg.deliveryState.name,
                              style: const TextStyle(fontSize: 10, color: Colors.white54),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                );
              },
            ),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 6, 12, 12),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _inputController,
                      onSubmitted: (_) => _sendText(),
                      decoration: const InputDecoration(
                        hintText: 'Message...',
                        isDense: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(
                    onPressed: _sendText,
                    icon: const Icon(Icons.send_rounded, size: 18),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
