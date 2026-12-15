import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import '../../../core/config/env_config.dart';
import '../../../core/storage/token_storage.dart';
import '../../auth/domain/auth_models.dart';
import '../../auth/presentation/auth_controller.dart';
import '../domain/dm_models.dart';

class DmSocketService {
  io.Socket? _socket;
  String? _connectedToken;

  final _incomingController = StreamController<DmMessageItem>.broadcast();
  final _sentAckController = StreamController<Map<String, dynamic>>.broadcast();
  final _typingController = StreamController<Map<String, dynamic>>.broadcast();
  final _readReceiptController =
      StreamController<Map<String, dynamic>>.broadcast();
  final _notificationController =
      StreamController<NotificationItem>.broadcast();
  final _reactionController =
      StreamController<Map<String, dynamic>>.broadcast();

  Stream<DmMessageItem> get incomingMessages => _incomingController.stream;
  Stream<Map<String, dynamic>> get sentAcks => _sentAckController.stream;
  Stream<Map<String, dynamic>> get typingEvents => _typingController.stream;
  Stream<Map<String, dynamic>> get readReceipts =>
      _readReceiptController.stream;
  Stream<NotificationItem> get incomingNotifications =>
      _notificationController.stream;
  Stream<Map<String, dynamic>> get reactionEvents => _reactionController.stream;

  bool get isConnected => _socket?.connected == true;

  void connect(String accessToken) {
    if (accessToken.isEmpty) return;
    if (_connectedToken == accessToken && _socket != null) return;
    disconnect();
    _connectedToken = accessToken;

    _socket = io.io(
      EnvConfig.wsBaseUrl,
      io.OptionBuilder()
          .setTransports(['websocket'])
          .disableAutoConnect()
          .setAuth({'token': accessToken})
          .build(),
    );

    _socket!.on('dm:message', (data) {
      if (data is Map) {
        _incomingController.add(
          DmMessageItem.fromJson(Map<String, dynamic>.from(data)),
        );
      }
    });

    _socket!.on('dm:sent', (data) {
      if (data is Map) {
        _sentAckController.add(Map<String, dynamic>.from(data));
      }
    });

    _socket!.on('dm:typing', (data) {
      if (data is Map) {
        _typingController.add(Map<String, dynamic>.from(data));
      }
    });

    _socket!.on('dm:read_receipt', (data) {
      if (data is Map) {
        _readReceiptController.add(Map<String, dynamic>.from(data));
      }
    });

    _socket!.on('dm:reaction', (data) {
      if (data is Map) {
        _reactionController.add(Map<String, dynamic>.from(data));
      }
    });

    _socket!.on('notification:new', (data) {
      if (data is Map) {
        _notificationController.add(
          NotificationItem.fromJson(Map<String, dynamic>.from(data)),
        );
      }
    });

    _socket!.connect();
  }

  void sendMessage({
    required String clientMsgId,
    String? conversationId,
    String? recipientId,
    String msgType = 'TEXT',
    String? body,
    String? sharedVideoId,
  }) {
    _socket?.emit('dm:send', {
      'clientMsgId': clientMsgId,
      'conversationId': ?conversationId,
      'recipientId': ?recipientId,
      'msgType': msgType,
      'body': ?body,
      'sharedVideoId': ?sharedVideoId,
    });
  }

  void sendTyping({
    required String conversationId,
    required String recipientId,
    required bool isTyping,
  }) {
    _socket?.emit('dm:typing', {
      'conversationId': conversationId,
      'recipientId': recipientId,
      'isTyping': isTyping,
    });
  }

  void sendReadReceipt({
    required String conversationId,
    required String lastReadMessageId,
  }) {
    _socket?.emit('dm:read', {
      'conversationId': conversationId,
      'lastReadMessageId': lastReadMessageId,
    });
  }

  void disconnect() {
    _connectedToken = null;
    _socket?.dispose();
    _socket = null;
  }

  void dispose() {
    disconnect();
    _incomingController.close();
    _sentAckController.close();
    _typingController.close();
    _readReceiptController.close();
    _notificationController.close();
    _reactionController.close();
  }
}

final dmSocketServiceProvider = Provider<DmSocketService>((ref) {
  final svc = DmSocketService();
  final tokenStorage = ref.watch(tokenStorageProvider);
  final allowNetworkSockets =
      !kIsWeb && !Platform.environment.containsKey('FLUTTER_TEST');

  Future<void> syncSocketForAuth(AuthState authState) async {
    if (!allowNetworkSockets) return;
    if (authState.isAuthenticated) {
      final accessToken = await tokenStorage.getAccessToken();
      if (accessToken != null && accessToken.isNotEmpty) {
        svc.connect(accessToken);
      }
    } else {
      svc.disconnect();
    }
  }

  ref.listen<AuthState>(authControllerProvider, (_, next) {
    unawaited(syncSocketForAuth(next));
  });

  // Trigger immediately if already authenticated when provider initializes
  unawaited(syncSocketForAuth(ref.read(authControllerProvider)));

  ref.onDispose(svc.dispose);
  return svc;
});
