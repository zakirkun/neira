import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { ConsumeMessage } from 'amqplib';
import { asc, eq } from 'drizzle-orm';
import {
  assertQueueWithDlqAndRetries,
  connectRabbitMQ,
  createServiceLogger,
  publishNeiraEvent,
  resolveRequiredSecret,
  scheduleQueueRetryOrDeadLetter,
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
  type ReportCreatedPayload,
  type RoutingKey,
} from '@neira/contracts';
import { adminDb } from '../db/client';
import { outboxEvents } from '../db/schema';

const ADMIN_RETRY_DELAYS_MS = [5_000, 15_000, 60_000];
const BASE_RECONNECT_MS = 2_000;
const MAX_RECONNECT_MS = 30_000;
const OUTBOX_FLUSH_INTERVAL_MS = 15_000;

@Injectable()
export class AdminRabbitMqService implements OnModuleDestroy {
  private readonly logger = createServiceLogger('admin-rbac-service');
  private handle?: RabbitConnectionHandle;
  private connecting?: Promise<RabbitConnectionHandle>;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
  private outboxTimer?: ReturnType<typeof setInterval>;
  private reconnectAttempt = 0;
  private isShuttingDown = false;
  private readonly subscriptions: Array<() => Promise<void>> = [];

  private resolveUrl(): string {
    return resolveRequiredSecret(['RABBITMQ_URL'], {
      devFallback: 'amqp://neira:neira_dev_password@localhost:5672',
      minLength: 12,
      label: 'RABBITMQ_URL',
    });
  }

  async getHandle(): Promise<RabbitConnectionHandle> {
    if (this.handle) return this.handle;
    if (this.connecting) return this.connecting;

    this.connecting = (async () => {
      const handle = await connectRabbitMQ(this.resolveUrl());
      this.reconnectAttempt = 0;

      handle.connection.on('error', (err) => {
        this.logger.warn({ err }, 'Admin RabbitMQ connection error');
      });
      handle.connection.on('close', () => {
        if (this.handle === handle) {
          this.handle = undefined;
          this.scheduleReconnect();
        }
      });
      handle.channel.on('error', (err) => {
        this.logger.warn({ err }, 'Admin RabbitMQ channel error');
      });
      handle.channel.on('close', () => {
        if (this.handle === handle) {
          this.handle = undefined;
          this.scheduleReconnect();
        }
      });

      this.handle = handle;
      return handle;
    })().finally(() => {
      this.connecting = undefined;
    });

    return this.connecting;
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
    this.logger.warn({ delayMs, attempt: this.reconnectAttempt }, 'Scheduling Admin RabbitMQ reconnect');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.rebindAllSubscriptions()
        .then(() => this.flushPendingOutbox())
        .catch((err) => {
          this.logger.warn({ err }, 'Admin RabbitMQ reconnect failed; will retry');
          this.scheduleReconnect();
        });
    }, delayMs);
    this.reconnectTimer.unref?.();
  }

  private async rebindAllSubscriptions(): Promise<void> {
    if (this.isShuttingDown || this.subscriptions.length === 0) return;
    await this.getHandle();
    for (const register of this.subscriptions) {
      await register();
    }
  }

  async startRegisteredSubscriptions(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true' || process.env.NODE_ENV === 'test') return;

    if (!this.outboxTimer) {
      this.outboxTimer = setInterval(() => {
        void this.flushPendingOutbox().catch((err) => {
          this.logger.debug({ err }, 'Outbox periodic flush skipped');
        });
      }, OUTBOX_FLUSH_INTERVAL_MS);
      this.outboxTimer.unref?.();
    }

    try {
      await this.rebindAllSubscriptions();
      await this.flushPendingOutbox();
    } catch (err) {
      this.logger.warn({ err }, 'Initial Admin RabbitMQ subscription failed; scheduling retry');
      this.scheduleReconnect();
    }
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

  /**
   * Publishes an event immediately when RabbitMQ is reachable, or durably persists it in
   * `outbox_events` so moderation/retry side effects are guaranteed delivery once the broker recovers.
   */
  async publishOrEnqueueOutbox<TPayload extends Record<string, unknown>>(
    routingKey: RoutingKey,
    payload: TPayload,
    correlationId?: string,
  ): Promise<{ published: boolean; queuedOutbox: boolean }> {
    const published = await this.publish(routingKey, payload, correlationId);
    if (published) {
      return { published: true, queuedOutbox: false };
    }

    await adminDb.insert(outboxEvents).values({
      routingKey,
      payload,
      correlationId: correlationId ?? null,
      status: 'PENDING',
      attempts: 0,
      lastError: 'Broker unavailable during immediate publish',
    });
    this.scheduleReconnect();
    return { published: false, queuedOutbox: true };
  }

  async flushPendingOutbox(batchSize = 50): Promise<number> {
    if (process.env.DISABLE_RABBITMQ === 'true' || process.env.NODE_ENV === 'test') return 0;

    const pending = await adminDb
      .select()
      .from(outboxEvents)
      .where(eq(outboxEvents.status, 'PENDING'))
      .orderBy(asc(outboxEvents.createdAt))
      .limit(batchSize);

    if (pending.length === 0) return 0;

    const { channel } = await this.getHandle();
    let flushed = 0;

    for (const row of pending) {
      try {
        publishNeiraEvent(
          channel,
          row.routingKey as RoutingKey,
          row.payload,
          row.correlationId ?? undefined,
        );
        await adminDb
          .update(outboxEvents)
          .set({
            status: 'PUBLISHED',
            attempts: row.attempts + 1,
            publishedAt: new Date(),
            lastError: null,
          })
          .where(eq(outboxEvents.id, row.id));
        flushed += 1;
      } catch (err) {
        await adminDb
          .update(outboxEvents)
          .set({
            attempts: row.attempts + 1,
            lastError: err instanceof Error ? err.message : String(err),
          })
          .where(eq(outboxEvents.id, row.id));
        break;
      }
    }

    if (flushed > 0) {
      this.logger.info({ flushed }, 'Flushed pending Admin RBAC outbox events to RabbitMQ');
    }
    return flushed;
  }

  registerOpsEvents(handlers: {
    onTranscodeRequested: (p: MediaTranscodeRequestedPayload) => Promise<void>;
    onTranscodeStarted: (p: MediaTranscodeStartedPayload) => Promise<void>;
    onTranscodeCompleted: (p: MediaTranscodeCompletedPayload) => Promise<void>;
    onTranscodeFailed: (p: MediaTranscodeFailedPayload) => Promise<void>;
    onReportCreated?: (p: ReportCreatedPayload) => Promise<void>;
  }): void {
    this.subscriptions.push(() => this.subscribeOpsEvents(handlers));
  }

  async subscribeOpsEvents(handlers: {
    onTranscodeRequested: (p: MediaTranscodeRequestedPayload) => Promise<void>;
    onTranscodeStarted: (p: MediaTranscodeStartedPayload) => Promise<void>;
    onTranscodeCompleted: (p: MediaTranscodeCompletedPayload) => Promise<void>;
    onTranscodeFailed: (p: MediaTranscodeFailedPayload) => Promise<void>;
    onReportCreated?: (p: ReportCreatedPayload) => Promise<void>;
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();
    const retryRoutingKey = 'admin.ops.retry';

    await assertQueueWithDlqAndRetries(channel, {
      queue: RABBITMQ_QUEUES.ADMIN_OPS_EVENTS,
      dlq: RABBITMQ_QUEUES.ADMIN_DLQ,
      dlqRoutingKey: RABBITMQ_QUEUES.ADMIN_DLQ,
      retryRoutingKey,
      retryDelaysMs: ADMIN_RETRY_DELAYS_MS,
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.ADMIN_OPS_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      'media.transcode.#',
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.ADMIN_OPS_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      ROUTING_KEYS.REPORT_CREATED,
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.ADMIN_OPS_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      retryRoutingKey,
    );

    await channel.consume(
      RABBITMQ_QUEUES.ADMIN_OPS_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const rk =
            (msg.properties.headers?.['x-original-routing-key'] as string | undefined) ??
            msg.fields.routingKey;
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
          } else if (rk === ROUTING_KEYS.REPORT_CREATED && handlers.onReportCreated) {
            await handlers.onReportCreated(envelope.payload as ReportCreatedPayload);
          }
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling admin.ops.events message');
          if (!msg.properties.headers) msg.properties.headers = {};
          if (!msg.properties.headers['x-original-routing-key']) {
            msg.properties.headers['x-original-routing-key'] = msg.fields.routingKey;
          }
          scheduleQueueRetryOrDeadLetter(
            channel,
            msg,
            RABBITMQ_QUEUES.ADMIN_OPS_EVENTS,
            ADMIN_RETRY_DELAYS_MS,
          );
        }
      },
      { noAck: false },
    );

    this.logger.info('Subscribed to admin.ops.events queue (media.transcode.# & report.created)');
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    if (this.outboxTimer) {
      clearInterval(this.outboxTimer);
      this.outboxTimer = undefined;
    }
    await this.handle?.close();
    this.handle = undefined;
  }
}
