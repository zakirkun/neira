import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { ConsumeMessage } from 'amqplib';
import {
  connectRabbitMQ,
  createServiceLogger,
  publishNeiraEvent,
  type RabbitConnectionHandle,
} from '@neira/common';
import {
  NEIRA_EVENTS_EXCHANGE,
  RABBITMQ_QUEUES,
  ROUTING_KEYS,
  type EventEnvelope,
  type MediaTranscodeCompletedPayload,
  type MediaTranscodeFailedPayload,
  type MediaTranscodeRequestedPayload,
  type MediaTranscodeStartedPayload,
  type RoutingKey,
} from '@neira/contracts';

@Injectable()
export class AdminRabbitMqService implements OnModuleDestroy {
  private readonly logger = createServiceLogger('admin-rbac-service');
  private handle?: RabbitConnectionHandle;

  async getHandle(): Promise<RabbitConnectionHandle> {
    if (!this.handle) {
      const url = process.env.RABBITMQ_URL ?? 'amqp://neira:neira_dev_password@localhost:5672';
      this.handle = await connectRabbitMQ(url);
    }
    return this.handle;
  }

  async publish<TPayload>(
    routingKey: RoutingKey,
    payload: TPayload,
    correlationId?: string,
  ): Promise<boolean> {
    if (process.env.DISABLE_RABBITMQ === 'true') return false;
    try {
      const { channel } = await this.getHandle();
      publishNeiraEvent(channel, routingKey, payload, correlationId);
      return true;
    } catch (err) {
      this.logger.warn({ err, routingKey }, 'Failed publishing admin RabbitMQ event (broker offline)');
      return false;
    }
  }

  async subscribeOpsEvents(handlers: {
    onTranscodeRequested: (p: MediaTranscodeRequestedPayload) => Promise<void>;
    onTranscodeStarted: (p: MediaTranscodeStartedPayload) => Promise<void>;
    onTranscodeCompleted: (p: MediaTranscodeCompletedPayload) => Promise<void>;
    onTranscodeFailed: (p: MediaTranscodeFailedPayload) => Promise<void>;
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();

    await channel.assertQueue(RABBITMQ_QUEUES.ADMIN_OPS_EVENTS, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': 'neira.dlx',
        'x-dead-letter-routing-key': 'admin.dlq',
      },
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.ADMIN_OPS_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      'media.transcode.#',
    );

    await channel.consume(
      RABBITMQ_QUEUES.ADMIN_OPS_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const rk = msg.fields.routingKey;
          const envelope = JSON.parse(msg.content.toString('utf8')) as EventEnvelope<unknown>;
          if (rk === ROUTING_KEYS.MEDIA_TRANSCODE_REQUESTED) {
            await handlers.onTranscodeRequested(
              envelope.payload as MediaTranscodeRequestedPayload,
            );
          } else if (rk === ROUTING_KEYS.MEDIA_TRANSCODE_STARTED) {
            await handlers.onTranscodeStarted(envelope.payload as MediaTranscodeStartedPayload);
          } else if (rk === ROUTING_KEYS.MEDIA_TRANSCODE_COMPLETED) {
            await handlers.onTranscodeCompleted(envelope.payload as MediaTranscodeCompletedPayload);
          } else if (rk === ROUTING_KEYS.MEDIA_TRANSCODE_FAILED) {
            await handlers.onTranscodeFailed(envelope.payload as MediaTranscodeFailedPayload);
          }
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling admin.ops.events message');
          channel.nack(msg, false, false);
        }
      },
      { noAck: false },
    );

    this.logger.info('Subscribed to admin.ops.events queue');
  }

  async onModuleDestroy(): Promise<void> {
    await this.handle?.close();
  }
}
