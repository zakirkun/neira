import amqp, { type Channel, type ChannelModel } from 'amqplib';
import { randomUUID } from 'node:crypto';
import {
  NEIRA_DLX_EXCHANGE,
  NEIRA_EVENTS_EXCHANGE,
  type EventEnvelope,
  type RoutingKey,
} from '@neira/contracts';

export interface RabbitConnectionHandle {
  connection: ChannelModel;
  channel: Channel;
  close: () => Promise<void>;
}

export async function connectRabbitMQ(url: string): Promise<RabbitConnectionHandle> {
  const connection = await amqp.connect(url);
  const channel = await connection.createChannel();

  await channel.assertExchange(NEIRA_EVENTS_EXCHANGE, 'topic', { durable: true });
  await channel.assertExchange(NEIRA_DLX_EXCHANGE, 'direct', { durable: true });

  return {
    connection,
    channel,
    close: async () => {
      await channel.close().catch(() => undefined);
      await connection.close().catch(() => undefined);
    },
  };
}

export function publishNeiraEvent<TPayload>(
  channel: Channel,
  routingKey: RoutingKey,
  payload: TPayload,
  correlationId?: string,
): EventEnvelope<TPayload> {
  const envelope: EventEnvelope<TPayload> = {
    eventId: randomUUID(),
    eventVersion: '1.0',
    correlationId: correlationId ?? `evt_${randomUUID()}`,
    occurredAt: new Date().toISOString(),
    payload,
  };

  channel.publish(
    NEIRA_EVENTS_EXCHANGE,
    routingKey,
    Buffer.from(JSON.stringify(envelope)),
    {
      persistent: true,
      contentType: 'application/json',
      messageId: envelope.eventId,
      correlationId: envelope.correlationId,
      headers: {
        'x-event-version': envelope.eventVersion,
        'x-correlation-id': envelope.correlationId,
        'x-occurred-at': envelope.occurredAt,
      },
    },
  );

  return envelope;
}
