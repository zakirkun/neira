import amqp, { type Channel, type ChannelModel, type ConsumeMessage } from 'amqplib';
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

export interface RetryQueueOptions {
  queue: string;
  dlq: string;
  dlqRoutingKey: string;
  retryRoutingKey: string;
  retryDelaysMs?: number[];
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

export async function assertQueueWithDlqAndRetries(
  channel: Channel,
  opts: RetryQueueOptions,
): Promise<void> {
  const delays = opts.retryDelaysMs ?? [5_000, 15_000, 60_000];
  await channel.assertQueue(opts.dlq, { durable: true });
  await channel.bindQueue(opts.dlq, NEIRA_DLX_EXCHANGE, opts.dlqRoutingKey);

  await channel.assertQueue(opts.queue, {
    durable: true,
    arguments: {
      'x-dead-letter-exchange': NEIRA_DLX_EXCHANGE,
      'x-dead-letter-routing-key': opts.dlqRoutingKey,
    },
  });

  for (const delayMs of delays) {
    const retryQueue = `${opts.queue}.retry.${delayMs}`;
    await channel.assertQueue(retryQueue, {
      durable: true,
      arguments: {
        'x-message-ttl': delayMs,
        'x-dead-letter-exchange': NEIRA_EVENTS_EXCHANGE,
        'x-dead-letter-routing-key': opts.retryRoutingKey,
      },
    });
  }
}

export function getMessageRetryCount(msg: ConsumeMessage): number {
  const raw = msg.properties.headers?.['x-retry-count'];
  const parsed = Number(raw ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

export function scheduleQueueRetryOrDeadLetter(
  channel: Channel,
  msg: ConsumeMessage,
  queue: string,
  retryDelaysMs: number[] = [5_000, 15_000, 60_000],
): { retried: boolean; nextRetryCount: number; delayMs?: number } {
  const currentRetries = getMessageRetryCount(msg);
  if (currentRetries < retryDelaysMs.length) {
    const delayMs = retryDelaysMs[currentRetries]!;
    const retryQueue = `${queue}.retry.${delayMs}`;
    const nextRetryCount = currentRetries + 1;
    channel.sendToQueue(retryQueue, msg.content, {
      persistent: true,
      contentType: msg.properties.contentType ?? 'application/json',
      messageId: msg.properties.messageId,
      correlationId: msg.properties.correlationId,
      headers: {
        ...(msg.properties.headers ?? {}),
        'x-retry-count': nextRetryCount,
      },
    });
    channel.ack(msg);
    return { retried: true, nextRetryCount, delayMs };
  }

  channel.nack(msg, false, false);
  return { retried: false, nextRetryCount: currentRetries };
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
