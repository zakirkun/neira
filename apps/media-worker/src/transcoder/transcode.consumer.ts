import { randomUUID } from 'node:crypto';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { ConsumeMessage } from 'amqplib';
import {
  connectRabbitMQ,
  createServiceLogger,
  publishNeiraEvent,
  type RabbitConnectionHandle,
} from '@neira/common';
import {
  RABBITMQ_QUEUES,
  ROUTING_KEYS,
  type EventEnvelope,
  type MediaTranscodeRequestedPayload,
} from '@neira/contracts';
import { TranscoderPipeline } from './transcoder.pipeline';

const MAX_ATTEMPTS = 3;

@Injectable()
export class TranscodeConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = createServiceLogger('media-worker-service');
  private readonly workerId = `worker_${randomUUID().slice(0, 8)}`;
  private rabbit?: RabbitConnectionHandle;

  constructor(private readonly pipeline: TranscoderPipeline) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const rmqUrl = process.env.RABBITMQ_URL ?? 'amqp://neira:neira_dev_password@localhost:5672';
    this.rabbit = await connectRabbitMQ(rmqUrl);
    await this.rabbit.channel.prefetch(1);
    await this.rabbit.channel.assertQueue(RABBITMQ_QUEUES.MEDIA_TRANSCODE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': 'neira.dlx',
        'x-dead-letter-routing-key': RABBITMQ_QUEUES.MEDIA_TRANSCODE_DLQ,
      },
    });

    await this.rabbit.channel.consume(
      RABBITMQ_QUEUES.MEDIA_TRANSCODE,
      (msg) => void this.handleMessage(msg),
      { noAck: false },
    );

    this.logger.info(
      { workerId: this.workerId, queue: RABBITMQ_QUEUES.MEDIA_TRANSCODE },
      'Media transcoding worker subscribed to RabbitMQ',
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.rabbit?.close();
  }

  private async handleMessage(msg: ConsumeMessage | null): Promise<void> {
    if (!msg || !this.rabbit) return;
    const attempt = Number(msg.properties.headers?.['x-retry-count'] ?? 0) + 1;
    let event: EventEnvelope<MediaTranscodeRequestedPayload> | undefined;

    try {
      event = JSON.parse(
        msg.content.toString('utf8'),
      ) as EventEnvelope<MediaTranscodeRequestedPayload>;

      publishNeiraEvent(
        this.rabbit.channel,
        ROUTING_KEYS.MEDIA_TRANSCODE_STARTED,
        {
          videoId: event.payload.videoId,
          workerId: this.workerId,
          attempt,
        },
        event.correlationId,
      );

      const completed = await this.pipeline.execute(event.payload);

      publishNeiraEvent(
        this.rabbit.channel,
        ROUTING_KEYS.MEDIA_TRANSCODE_COMPLETED,
        completed,
        event.correlationId,
      );

      this.logger.info(
        { videoId: completed.videoId, profiles: completed.profiles.length, attempt },
        'Transcoding completed and published',
      );
      this.rabbit.channel.ack(msg);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const isValidationFailure =
        errorMessage.startsWith('INVALID_MEDIA') || errorMessage.startsWith('DURATION_EXCEEDED');
      const isFatal = isValidationFailure || attempt >= MAX_ATTEMPTS;

      if (event?.payload?.videoId) {
        publishNeiraEvent(
          this.rabbit.channel,
          ROUTING_KEYS.MEDIA_TRANSCODE_FAILED,
          {
            videoId: event.payload.videoId,
            errorCode: isValidationFailure ? 'INVALID_MEDIA' : 'TRANSCODE_ERROR',
            errorMessage,
            attempt,
            isFatal,
          },
          event.correlationId,
        );
      }

      this.logger.error({ err, attempt, isFatal }, 'Transcode job failed');
      this.rabbit.channel.nack(msg, false, false);
    }
  }
}
