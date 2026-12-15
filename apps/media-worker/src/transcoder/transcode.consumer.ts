import { randomUUID } from 'node:crypto';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { ConsumeMessage } from 'amqplib';
import {
  connectRabbitMQ,
  createServiceLogger,
  publishNeiraEvent,
  resolveRequiredSecret,
  type RabbitConnectionHandle,
} from '@neira/common';
import {
  NEIRA_DLX_EXCHANGE,
  NEIRA_EVENTS_EXCHANGE,
  RABBITMQ_QUEUES,
  ROUTING_KEYS,
  type EventEnvelope,
  type MediaTranscodeRequestedPayload,
} from '@neira/contracts';
import { TranscoderPipeline } from './transcoder.pipeline';

export const MAX_TRANSCODE_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [10_000, 30_000, 120_000] as const;
const BASE_RECONNECT_MS = 2_000;
const MAX_RECONNECT_MS = 30_000;
const SHUTDOWN_DRAIN_TIMEOUT_MS = 30_000;

export interface FailureDecision {
  action: 'RETRY' | 'DLQ_FATAL';
  isFatal: boolean;
  isValidationFailure: boolean;
  nextRetryCount: number;
  retryDelayMs: number;
}

export function decideTranscodeFailureAction(
  attempt: number,
  errorMessage: string,
): FailureDecision {
  const isValidationFailure =
    errorMessage.startsWith('INVALID_MEDIA') || errorMessage.startsWith('DURATION_EXCEEDED');
  const isFatal = isValidationFailure || attempt >= MAX_TRANSCODE_ATTEMPTS;
  const retryDelayMs =
    RETRY_DELAYS_MS[Math.min(Math.max(attempt - 1, 0), RETRY_DELAYS_MS.length - 1)];

  return {
    action: isFatal ? 'DLQ_FATAL' : 'RETRY',
    isFatal,
    isValidationFailure,
    nextRetryCount: attempt,
    retryDelayMs,
  };
}

@Injectable()
export class TranscodeConsumerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = createServiceLogger('media-worker-service');
  private readonly workerId = `worker_${randomUUID().slice(0, 8)}`;
  private rabbit?: RabbitConnectionHandle;
  private consumerTag?: string;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private reconnectAttempt = 0;
  private isShuttingDown = false;
  private readonly inFlightJobs = new Set<Promise<void>>();
  private readonly activeVideoIds = new Set<string>();

  constructor(private readonly pipeline: TranscoderPipeline) {}

  async onModuleInit(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true' || process.env.NODE_ENV === 'test') return;
    try {
      await this.connectAndConsume();
    } catch (err) {
      this.logger.warn({ err }, 'Initial media-worker RabbitMQ connect failed; scheduling retry');
      this.scheduleReconnect();
    }
  }

  private async connectAndConsume(): Promise<void> {
    if (this.isShuttingDown) return;

    const rmqUrl = resolveRequiredSecret(['RABBITMQ_URL'], {
      devFallback: 'amqp://neira:neira_dev_password@localhost:5672',
      minLength: 10,
      label: 'RABBITMQ_URL',
    });

    const handle = await connectRabbitMQ(rmqUrl);
    this.reconnectAttempt = 0;
    this.rabbit = handle;

    handle.connection.on('error', (err) => {
      this.logger.warn({ err }, 'Media worker RabbitMQ connection error');
    });
    handle.connection.on('close', () => {
      if (this.rabbit === handle) {
        this.rabbit = undefined;
        this.consumerTag = undefined;
        this.scheduleReconnect();
      }
    });
    handle.channel.on('error', (err) => {
      this.logger.warn({ err }, 'Media worker RabbitMQ channel error');
    });
    handle.channel.on('close', () => {
      if (this.rabbit === handle) {
        this.rabbit = undefined;
        this.consumerTag = undefined;
        this.scheduleReconnect();
      }
    });

    const { channel } = handle;
    await channel.prefetch(1);

    // Assert & bind DLQ + main transcode queue explicitly (never assume definitions.json preloaded)
    await channel.assertQueue(RABBITMQ_QUEUES.MEDIA_TRANSCODE_DLQ, { durable: true });
    await channel.bindQueue(
      RABBITMQ_QUEUES.MEDIA_TRANSCODE_DLQ,
      NEIRA_DLX_EXCHANGE,
      RABBITMQ_QUEUES.MEDIA_TRANSCODE_DLQ,
    );

    await channel.assertQueue(RABBITMQ_QUEUES.MEDIA_TRANSCODE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': NEIRA_DLX_EXCHANGE,
        'x-dead-letter-routing-key': RABBITMQ_QUEUES.MEDIA_TRANSCODE_DLQ,
      },
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.MEDIA_TRANSCODE,
      NEIRA_EVENTS_EXCHANGE,
      ROUTING_KEYS.MEDIA_TRANSCODE_REQUESTED,
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.MEDIA_TRANSCODE,
      NEIRA_EVENTS_EXCHANGE,
      ROUTING_KEYS.MEDIA_TRANSCODE_RETRY,
    );

    // Assert TTL-backed delayed retry queues that dead-letter back into neira.events
    for (const delayMs of RETRY_DELAYS_MS) {
      await channel.assertQueue(`media.transcode.retry.${delayMs}`, {
        durable: true,
        arguments: {
          'x-message-ttl': delayMs,
          'x-dead-letter-exchange': NEIRA_EVENTS_EXCHANGE,
          'x-dead-letter-routing-key': ROUTING_KEYS.MEDIA_TRANSCODE_RETRY,
        },
      });
    }

    const consumeRes = await channel.consume(
      RABBITMQ_QUEUES.MEDIA_TRANSCODE,
      (msg) => {
        const jobPromise = this.handleMessage(msg, handle);
        this.inFlightJobs.add(jobPromise);
        void jobPromise.finally(() => {
          this.inFlightJobs.delete(jobPromise);
        });
      },
      { noAck: false },
    );
    this.consumerTag = consumeRes.consumerTag;

    this.logger.info(
      { workerId: this.workerId, queue: RABBITMQ_QUEUES.MEDIA_TRANSCODE },
      'Media transcoding worker subscribed to RabbitMQ',
    );
  }

  private scheduleReconnect(): void {
    if (
      this.isShuttingDown ||
      process.env.DISABLE_RABBITMQ === 'true' ||
      process.env.NODE_ENV === 'test' ||
      this.reconnectTimer
    ) {
      return;
    }

    const delayMs = Math.min(BASE_RECONNECT_MS * 2 ** this.reconnectAttempt, MAX_RECONNECT_MS);
    this.reconnectAttempt += 1;
    this.logger.warn({ delayMs, attempt: this.reconnectAttempt }, 'Scheduling media-worker RabbitMQ reconnect');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connectAndConsume().catch((err) => {
        this.logger.warn({ err }, 'Media worker RabbitMQ reconnect failed; retrying');
        this.scheduleReconnect();
      });
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }

    // Stop receiving new messages and drain active FFmpeg jobs gracefully (`MW-06`)
    if (this.rabbit && this.consumerTag) {
      await this.rabbit.channel.cancel(this.consumerTag).catch(() => undefined);
    }

    if (this.inFlightJobs.size > 0) {
      this.logger.info(
        { activeJobs: this.inFlightJobs.size },
        'Draining in-flight FFmpeg transcoding jobs before shutdown',
      );
      await Promise.race([
        Promise.allSettled(Array.from(this.inFlightJobs)),
        new Promise<void>((resolve) => setTimeout(resolve, SHUTDOWN_DRAIN_TIMEOUT_MS)),
      ]);
    }

    await this.rabbit?.close();
    this.rabbit = undefined;
  }

  private async handleMessage(
    msg: ConsumeMessage | null,
    handle: RabbitConnectionHandle,
  ): Promise<void> {
    if (!msg) return;
    const attempt = Number(msg.properties.headers?.['x-retry-count'] ?? 0) + 1;
    const isExplicitRetry = msg.fields.routingKey === ROUTING_KEYS.MEDIA_TRANSCODE_RETRY;
    let event: EventEnvelope<MediaTranscodeRequestedPayload> | undefined;
    let lockedVideoId: string | null = null;

    try {
      event = JSON.parse(
        msg.content.toString('utf8'),
      ) as EventEnvelope<MediaTranscodeRequestedPayload>;

      const videoId = event.payload.videoId;

      // Per-videoId in-flight guard + redelivery idempotency check (`MW-08`)
      if (this.activeVideoIds.has(videoId)) {
        this.logger.warn({ videoId }, 'Duplicate concurrent transcode delivery skipped');
        handle.channel.ack(msg);
        return;
      }

      if (!isExplicitRetry && attempt === 1 && (await this.pipeline.hasExistingOutput(videoId))) {
        this.logger.info(
          { videoId },
          'Skipping duplicate redelivery because transcoded HLS output already exists',
        );
        handle.channel.ack(msg);
        return;
      }

      this.activeVideoIds.add(videoId);
      lockedVideoId = videoId;

      publishNeiraEvent(
        handle.channel,
        ROUTING_KEYS.MEDIA_TRANSCODE_STARTED,
        {
          videoId,
          workerId: this.workerId,
          attempt,
        },
        event.correlationId,
      );

      const completed = await this.pipeline.execute(event.payload);

      publishNeiraEvent(
        handle.channel,
        ROUTING_KEYS.MEDIA_TRANSCODE_COMPLETED,
        completed,
        event.correlationId,
      );

      this.logger.info(
        { videoId: completed.videoId, profiles: completed.profiles.length, attempt },
        'Transcoding completed and published',
      );
      handle.channel.ack(msg);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      const decision = decideTranscodeFailureAction(attempt, errorMessage);

      if (event?.payload?.videoId) {
        try {
          publishNeiraEvent(
            handle.channel,
            ROUTING_KEYS.MEDIA_TRANSCODE_FAILED,
            {
              videoId: event.payload.videoId,
              errorCode: decision.isValidationFailure ? 'INVALID_MEDIA' : 'TRANSCODE_ERROR',
              errorMessage,
              attempt,
              isFatal: decision.isFatal,
            },
            event.correlationId,
          );
        } catch {
          // Channel may already be closed
        }
      }

      try {
        if (decision.action === 'RETRY') {
          const retryQueue = `media.transcode.retry.${decision.retryDelayMs}`;
          handle.channel.sendToQueue(retryQueue, msg.content, {
            persistent: true,
            contentType: 'application/json',
            correlationId: msg.properties.correlationId,
            headers: {
              ...(msg.properties.headers ?? {}),
              'x-retry-count': decision.nextRetryCount,
            },
          });
          this.logger.warn(
            { err, attempt, retryQueue },
            'Transcode job failed transiently; scheduled delayed retry',
          );
          handle.channel.ack(msg);
          return;
        }

        this.logger.error({ err, attempt, isFatal: true }, 'Transcode job failed fatally; routing to DLQ');
        handle.channel.nack(msg, false, false);
      } catch (ackErr) {
        this.logger.warn({ err: ackErr }, 'Failed acknowledging/dead-lettering transcode message');
      }
    } finally {
      if (lockedVideoId) {
        this.activeVideoIds.delete(lockedVideoId);
      }
    }
  }
}
