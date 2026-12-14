import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { createServiceLogger } from '@neira/common';

@WebSocketGateway({
  namespace: '/ws',
  cors: { origin: '*' },
})
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = createServiceLogger('gateway-service');

  handleConnection(client: Socket): void {
    this.logger.debug({ socketId: client.id }, 'WebSocket client connected');
  }

  handleDisconnect(client: Socket): void {
    this.logger.debug({ socketId: client.id }, 'WebSocket client disconnected');
  }

  @SubscribeMessage('ping')
  handlePing() {
    return { event: 'pong', data: { timestamp: new Date().toISOString() } };
  }
}
