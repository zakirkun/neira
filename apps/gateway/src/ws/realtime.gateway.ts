import { OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import type {
  ApiResponse,
  JwtAccessPayload,
  SendDmMessageRequestDto,
  SendDmMessageResponseDto,
} from '@neira/contracts';
import { createServiceLogger } from '@neira/common';
import { GatewayRedisService } from '../common/redis.service';
import { extractWsToken, userRoomName, verifyWsAccessToken } from './ws-auth.util';

@WebSocketGateway({
  namespace: '/ws',
  cors: { origin: '*' },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit {
  @WebSocketServer()
  server!: Server;

  private readonly logger = createServiceLogger('gateway-service');
  private readonly coreSocialUrl = (
    process.env.CORE_SOCIAL_URL ?? 'http://localhost:3001'
  ).replace(/\/$/, '');

  constructor(private readonly redis: GatewayRedisService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.redis.subscribeWsFanout((msg) => {
        this.server?.to(userRoomName(msg.targetUserId)).emit(msg.event, msg.data);
      });
    } catch (err) {
      this.logger.warn({ err }, 'Redis WS Pub/Sub subscription deferred (broker unavailable)');
    }
  }

  async handleConnection(client: Socket): Promise<void> {
    const token = extractWsToken(client.handshake);
    if (!token) {
      client.emit('error', { code: 'TOKEN_MISSING', message: 'WebSocket JWT required' });
      client.disconnect(true);
      return;
    }

    try {
      const user = verifyWsAccessToken(token);
      const revoked = await this.redis.isJtiRevoked(user.jti).catch(() => false);
      if (revoked) {
        client.emit('error', { code: 'TOKEN_REVOKED', message: 'Access token revoked' });
        client.disconnect(true);
        return;
      }

      client.data.user = user;
      await client.join(userRoomName(user.sub));
      await this.redis.markSocketOnline(user.sub, client.id).catch(() => undefined);
      this.logger.debug({ socketId: client.id, userId: user.sub }, 'WS client authenticated');
    } catch {
      client.emit('error', { code: 'TOKEN_INVALID', message: 'Invalid WebSocket JWT' });
      client.disconnect(true);
    }
  }

  async handleDisconnect(client: Socket): Promise<void> {
    const user = client.data.user as JwtAccessPayload | undefined;
    if (user?.sub) {
      await this.redis.markSocketOffline(user.sub, client.id).catch(() => undefined);
    }
    this.logger.debug({ socketId: client.id }, 'WS client disconnected');
  }

  @SubscribeMessage('ping')
  handlePing() {
    return { event: 'pong', data: { timestamp: new Date().toISOString() } };
  }

  @SubscribeMessage('dm:send')
  async handleDmSend(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: SendDmMessageRequestDto,
  ) {
    const user = client.data.user as JwtAccessPayload | undefined;
    if (!user?.sub) {
      return { event: 'dm:error', data: { code: 'UNAUTHORIZED', message: 'Not authenticated' } };
    }

    try {
      const upstream = await fetch(`${this.coreSocialUrl}/internal/dm/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': user.sub,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });

      const body = (await upstream.json()) as ApiResponse<SendDmMessageResponseDto> & {
        error?: { code: string; message: string };
      };

      if (!upstream.ok || !body.success) {
        return {
          event: 'dm:error',
          data: {
            clientMsgId: payload.clientMsgId,
            code: body.error?.code ?? 'DM_SEND_FAILED',
            message: body.error?.message ?? 'Failed to send message',
          },
        };
      }

      const { message, recipientId } = body.data;
      await this.emitToUser(recipientId, 'dm:message', message);

      return {
        event: 'dm:sent',
        data: {
          clientMsgId: payload.clientMsgId,
          messageId: message.id,
          conversationId: message.conversationId,
          createdAt: message.createdAt,
        },
      };
    } catch (err) {
      return {
        event: 'dm:error',
        data: {
          clientMsgId: payload.clientMsgId,
          code: 'UPSTREAM_UNAVAILABLE',
          message: err instanceof Error ? err.message : 'DM service unavailable',
        },
      };
    }
  }

  @SubscribeMessage('dm:typing')
  async handleDmTyping(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { conversationId: string; recipientId: string; isTyping: boolean },
  ) {
    const user = client.data.user as JwtAccessPayload | undefined;
    if (!user?.sub || !payload?.recipientId) return;

    await this.emitToUser(payload.recipientId, 'dm:typing', {
      conversationId: payload.conversationId,
      senderId: user.sub,
      isTyping: Boolean(payload.isTyping),
    });
  }

  @SubscribeMessage('dm:read')
  async handleDmRead(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { conversationId: string; lastReadMessageId: string },
  ) {
    const user = client.data.user as JwtAccessPayload | undefined;
    if (!user?.sub || !payload?.conversationId || !payload?.lastReadMessageId) return;

    try {
      const upstream = await fetch(
        `${this.coreSocialUrl}/internal/dm/conversations/${encodeURIComponent(payload.conversationId)}/read`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-user-id': user.sub,
          },
          body: JSON.stringify({ lastReadMessageId: payload.lastReadMessageId }),
          signal: AbortSignal.timeout(3000),
        },
      );

      if (upstream.ok) {
        const resBody = (await upstream.json()) as ApiResponse<{
          conversationId: string;
          lastReadMessageId: string;
          peerId: string | null;
        }>;
        if (resBody.data?.peerId) {
          await this.emitToUser(resBody.data.peerId, 'dm:read_receipt', {
            conversationId: payload.conversationId,
            readerId: user.sub,
            lastReadMessageId: payload.lastReadMessageId,
          });
        }
      }
    } catch {
      // Best-effort read receipt
    }
  }

  private async emitToUser(targetUserId: string, event: string, data: unknown): Promise<void> {
    try {
      await this.redis.publishWsFanout({ targetUserId, event, data });
    } catch {
      this.server?.to(userRoomName(targetUserId)).emit(event, data);
    }
  }
}
