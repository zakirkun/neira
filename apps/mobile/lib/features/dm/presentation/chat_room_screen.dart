import 'dart:async';

import 'package:drift/drift.dart' as drift;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/database/app_database.dart';
import '../../../core/theme/neira_theme.dart';
import '../../auth/presentation/auth_controller.dart';
import '../data/dm_repository.dart';
import '../data/dm_socket_service.dart';
import '../domain/dm_models.dart';

class ChatRoomScreen extends ConsumerStatefulWidget {
  const ChatRoomScreen({
    super.key,
    required this.conversationId,
    required this.peerUsername,
    this.peerId,
  });

  final String conversationId;
  final String peerUsername;
  final String? peerId;

  @override
  ConsumerState<ChatRoomScreen> createState() => _ChatRoomScreenState();
}

class _ChatRoomScreenState extends ConsumerState<ChatRoomScreen> {
  final _inputController = TextEditingController();
  final _scrollController = ScrollController();

  List<DmMessageItem> _messages = const [];
  bool _loading = true;
  bool _peerTyping = false;
  Timer? _typingResetTimer;

  StreamSubscription<DmMessageItem>? _incomingSub;
  StreamSubscription<Map<String, dynamic>>? _sentAckSub;
  StreamSubscription<Map<String, dynamic>>? _typingSub;
  StreamSubscription<Map<String, dynamic>>? _readSub;

  @override
  void initState() {
    super.initState();
    _loadInitialMessages();
    _bindSocketListeners();
  }

  void _bindSocketListeners() {
    final socket = ref.read(dmSocketServiceProvider);
    final myUserId = ref.read(authControllerProvider).user?.id;

    _incomingSub = socket.incomingMessages.listen((msg) {
      if (msg.conversationId != widget.conversationId || !mounted) return;
      _upsertInMemoryAndCache(msg);
      if (msg.senderId != myUserId) {
        socket.sendReadReceipt(
          conversationId: widget.conversationId,
          lastReadMessageId: msg.id,
        );
      }
    });

    _sentAckSub = socket.sentAcks.listen((ack) {
      if (!mounted) return;
      final clientMsgId = ack['clientMsgId'] as String?;
      final serverId = ack['messageId'] as String? ?? ack['id'] as String?;
      if (clientMsgId == null) return;

      setState(() {
        _messages = _messages.map((m) {
          if (m.clientMsgId == clientMsgId || m.id == clientMsgId) {
            final updated = m.copyWith(
              id: serverId ?? m.id,
              deliveryState: MessageDeliveryState.sent,
            );
            unawaited(_persistCachedMessage(updated));
            return updated;
          }
          return m;
        }).toList();
      });
    });

    _typingSub = socket.typingEvents.listen((event) {
      if (event['conversationId'] != widget.conversationId || !mounted) return;
      final isTyping = event['isTyping'] == true;
      setState(() => _peerTyping = isTyping);
      _typingResetTimer?.cancel();
      if (isTyping) {
        _typingResetTimer = Timer(const Duration(seconds: 4), () {
          if (mounted) setState(() => _peerTyping = false);
        });
      }
    });

    _readSub = socket.readReceipts.listen((event) {
      if (event['conversationId'] != widget.conversationId || !mounted) return;
      setState(() {
        _messages = _messages.map((m) {
          if (m.senderId == myUserId &&
              m.deliveryState != MessageDeliveryState.failed) {
            return m.copyWith(deliveryState: MessageDeliveryState.read);
          }
          return m;
        }).toList();
      });
    });
  }

  Future<void> _loadInitialMessages() async {
    // 1. Offline-first read from Drift local cache (non-blocking if unavailable)
    unawaited(() async {
      try {
        final cached = await ref
            .read(appDatabaseProvider)
            .listCachedMessages(widget.conversationId)
            .timeout(const Duration(seconds: 2));
        if (mounted && cached.isNotEmpty && _messages.isEmpty) {
          setState(() {
            _messages = cached.map(_fromCachedRow).toList();
            _loading = false;
          });
        }
      } catch (_) {}
    }());

    // 2. Authoritative fetch from Gateway/Core-Social
    try {
      final fetched = await ref
          .read(dmRepositoryProvider)
          .listMessages(widget.conversationId);
      if (!mounted) return;
      setState(() {
        _messages = fetched;
        _loading = false;
      });
      for (final m in fetched) {
        unawaited(_persistCachedMessage(m));
      }
      if (fetched.isNotEmpty) {
        final last = fetched.last;
        final myId = ref.read(authControllerProvider).user?.id;
        if (last.senderId != myId) {
          unawaited(
            ref
                .read(dmRepositoryProvider)
                .markConversationRead(widget.conversationId, last.id)
                .catchError((_) {}),
          );
        }
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  DmMessageItem _fromCachedRow(CachedDmMessage row) {
    final state = MessageDeliveryState.values.firstWhere(
      (s) => s.name == row.deliveryState,
      orElse: () => MessageDeliveryState.sent,
    );
    return DmMessageItem(
      id: row.id,
      clientMsgId: row.clientMsgId,
      conversationId: row.conversationId,
      senderId: row.senderId,
      msgType: row.msgType,
      body: row.body,
      sharedVideo: row.sharedVideoId != null
          ? DmSharedVideoCard(
              id: row.sharedVideoId!,
              authorUsername: widget.peerUsername,
              caption: row.sharedVideoCaption,
            )
          : null,
      deliveryState: state,
      createdAt: row.createdAt,
    );
  }

  Future<void> _persistCachedMessage(DmMessageItem msg) async {
    try {
      await ref.read(appDatabaseProvider).upsertCachedMessage(
            CachedDmMessagesCompanion.insert(
              id: msg.id,
              clientMsgId: drift.Value(msg.clientMsgId),
              conversationId: msg.conversationId,
              senderId: msg.senderId,
              msgType: drift.Value(msg.msgType),
              body: drift.Value(msg.body),
              sharedVideoId: drift.Value(msg.sharedVideo?.id),
              sharedVideoCaption: drift.Value(msg.sharedVideo?.caption),
              deliveryState: drift.Value(msg.deliveryState.name),
              createdAt: drift.Value(msg.createdAt),
            ),
          );
    } catch (_) {}
  }

  void _upsertInMemoryAndCache(DmMessageItem msg) {
    setState(() {
      final existsIdx = _messages.indexWhere(
        (m) =>
            m.id == msg.id ||
            (msg.clientMsgId != null && m.clientMsgId == msg.clientMsgId),
      );
      if (existsIdx >= 0) {
        final copy = List<DmMessageItem>.from(_messages);
        copy[existsIdx] = msg;
        _messages = copy;
      } else {
        _messages = [..._messages, msg];
      }
    });
    unawaited(_persistCachedMessage(msg));
  }

  Future<void> _sendText() async {
    final text = _inputController.text.trim();
    if (text.isEmpty) return;

    final myId = ref.read(authControllerProvider).user?.id ?? 'me';
    final clientMsgId = 'cmsg_${DateTime.now().millisecondsSinceEpoch}';
    final optimistic = DmMessageItem(
      id: clientMsgId,
      clientMsgId: clientMsgId,
      conversationId: widget.conversationId,
      senderId: myId,
      msgType: 'TEXT',
      body: text,
      deliveryState: MessageDeliveryState.sending,
      createdAt: DateTime.now(),
    );

    setState(() {
      _messages = [..._messages, optimistic];
      _inputController.clear();
    });
    unawaited(_persistCachedMessage(optimistic));

    final socket = ref.read(dmSocketServiceProvider);
    if (socket.isConnected) {
      socket.sendMessage(
        clientMsgId: clientMsgId,
        conversationId: widget.conversationId,
        recipientId: widget.peerId,
        body: text,
      );
      return;
    }

    // HTTP fallback when WebSocket is disconnected
    try {
      final persisted = await ref.read(dmRepositoryProvider).sendMessage(
            clientMsgId: clientMsgId,
            conversationId: widget.conversationId,
            recipientId: widget.peerId,
            body: text,
          );
      if (mounted) _upsertInMemoryAndCache(persisted);
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _messages = _messages.map((m) {
          if (m.clientMsgId == clientMsgId) {
            return m.copyWith(deliveryState: MessageDeliveryState.failed);
          }
          return m;
        }).toList();
      });
    }
  }

  Future<void> _pickReaction(DmMessageItem msg) async {
    const emojis = ['❤️', '🔥', '😂', '👍', '🌊'];
    final chosen = await showModalBottomSheet<String>(
      context: context,
      backgroundColor: NeiraTheme.surfaceElevated,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 16),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceEvenly,
            children: emojis
                .map(
                  (e) => InkWell(
                    borderRadius: BorderRadius.circular(24),
                    onTap: () => Navigator.of(ctx).pop(e),
                    child: Padding(
                      padding: const EdgeInsets.all(10),
                      child: Text(e, style: const TextStyle(fontSize: 28)),
                    ),
                  ),
                )
                .toList(),
          ),
        ),
      ),
    );
    if (chosen == null || !mounted) return;

    setState(() {
      _messages = _messages.map((m) {
        if (m.id == msg.id) {
          return m.copyWith(reactions: [...m.reactions, chosen]);
        }
        return m;
      }).toList();
    });

    try {
      await ref.read(dmRepositoryProvider).reactToMessage(msg.id, chosen);
    } catch (_) {}
  }

  @override
  void dispose() {
    _typingResetTimer?.cancel();
    _incomingSub?.cancel();
    _sentAckSub?.cancel();
    _typingSub?.cancel();
    _readSub?.cancel();
    _inputController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final myUserId = ref.watch(authControllerProvider).user?.id;

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('@${widget.peerUsername}'),
            if (_peerTyping)
              const Text(
                'typing...',
                style: TextStyle(fontSize: 11, color: NeiraTheme.oceanTeal),
              ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'View Profile',
            icon: const Icon(Icons.person_outline_rounded),
            onPressed: () => context.push('/@${widget.peerUsername}'),
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _messages.isEmpty
                    ? const Center(
                        child: Text(
                          'Say hello to start the conversation!',
                          style: TextStyle(color: Colors.white54),
                        ),
                      )
                    : ListView.builder(
                        controller: _scrollController,
                        padding: const EdgeInsets.all(16),
                        itemCount: _messages.length,
                        itemBuilder: (context, idx) {
                          final msg = _messages[idx];
                          final isMine =
                              msg.senderId == myUserId || msg.senderId == 'me';
                          return Align(
                            alignment: isMine
                                ? Alignment.centerRight
                                : Alignment.centerLeft,
                            child: GestureDetector(
                              onLongPress: () => _pickReaction(msg),
                              child: Container(
                                constraints:
                                    const BoxConstraints(maxWidth: 280),
                                margin: const EdgeInsets.only(bottom: 12),
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: isMine
                                      ? NeiraTheme.oceanTeal
                                          .withValues(alpha: 0.24)
                                      : NeiraTheme.surfaceElevated,
                                  borderRadius: BorderRadius.circular(14),
                                  border: Border.all(
                                    color: isMine
                                        ? NeiraTheme.oceanTeal
                                            .withValues(alpha: 0.45)
                                        : Colors.white12,
                                  ),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    if (msg.sharedVideo != null) ...[
                                      GestureDetector(
                                        onTap: () => context.push(
                                          '/v/${msg.sharedVideo!.id}',
                                        ),
                                        child: Container(
                                          padding: const EdgeInsets.all(10),
                                          margin:
                                              const EdgeInsets.only(bottom: 8),
                                          decoration: BoxDecoration(
                                            color: Colors.black38,
                                            borderRadius:
                                                BorderRadius.circular(10),
                                          ),
                                          child: Row(
                                            children: [
                                              Container(
                                                width: 44,
                                                height: 60,
                                                decoration: BoxDecoration(
                                                  borderRadius:
                                                      BorderRadius.circular(8),
                                                  gradient:
                                                      const LinearGradient(
                                                    colors: [
                                                      NeiraTheme.oceanTeal,
                                                      NeiraTheme.spiceCoral,
                                                    ],
                                                  ),
                                                ),
                                                child: const Icon(
                                                  Icons.play_arrow_rounded,
                                                ),
                                              ),
                                              const SizedBox(width: 10),
                                              Expanded(
                                                child: Column(
                                                  crossAxisAlignment:
                                                      CrossAxisAlignment.start,
                                                  children: [
                                                    Text(
                                                      '@${msg.sharedVideo!.authorUsername}',
                                                      style: const TextStyle(
                                                        fontSize: 12,
                                                        fontWeight:
                                                            FontWeight.bold,
                                                        color: NeiraTheme
                                                            .oceanTeal,
                                                      ),
                                                    ),
                                                    const SizedBox(height: 2),
                                                    Text(
                                                      msg.sharedVideo!
                                                              .caption ??
                                                          'Shared Neira Video',
                                                      maxLines: 2,
                                                      overflow:
                                                          TextOverflow.ellipsis,
                                                      style: const TextStyle(
                                                        fontSize: 11.5,
                                                      ),
                                                    ),
                                                  ],
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    ],
                                    if (msg.body != null &&
                                        msg.body!.isNotEmpty)
                                      Text(
                                        msg.body!,
                                        style: const TextStyle(fontSize: 14),
                                      ),
                                    if (msg.reactions.isNotEmpty) ...[
                                      const SizedBox(height: 6),
                                      Wrap(
                                        spacing: 4,
                                        children: msg.reactions
                                            .map(
                                              (r) => Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                  horizontal: 6,
                                                  vertical: 2,
                                                ),
                                                decoration: BoxDecoration(
                                                  color: Colors.black26,
                                                  borderRadius:
                                                      BorderRadius.circular(10),
                                                ),
                                                child: Text(
                                                  r,
                                                  style: const TextStyle(
                                                    fontSize: 12,
                                                  ),
                                                ),
                                              ),
                                            )
                                            .toList(),
                                      ),
                                    ],
                                    if (isMine) ...[
                                      const SizedBox(height: 4),
                                      Align(
                                        alignment: Alignment.bottomRight,
                                        child: Text(
                                          msg.deliveryState.name,
                                          style: TextStyle(
                                            fontSize: 10,
                                            color: msg.deliveryState ==
                                                    MessageDeliveryState.failed
                                                ? Colors.redAccent
                                                : Colors.white54,
                                          ),
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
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
                      onChanged: (val) {
                        if (widget.peerId != null &&
                            widget.peerId!.isNotEmpty) {
                          ref.read(dmSocketServiceProvider).sendTyping(
                                conversationId: widget.conversationId,
                                recipientId: widget.peerId!,
                                isTyping: val.trim().isNotEmpty,
                              );
                        }
                      },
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
