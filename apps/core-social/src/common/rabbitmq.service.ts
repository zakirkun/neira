import { Injectable, OnModuleDestroy } from '@nestjs/common';
import type { ConsumeMessage } from 'amqplib';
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
  type AnalyticsWatchRecordedPayload,
  type DmMessageOfflinePayload,
  type EventEnvelope,
  type MediaTranscodeCompletedPayload,
  type MediaTranscodeFailedPayload,
  type ModerationCommentRemovedPayload,
  type ModerationMessageRemovedPayload,
  type ModerationSoundMutedPayload,
  type ModerationUserSuspendedPayload,
  type ModerationVideoRemovedPayload,
  type ModerationVideoShadowRestrictedPayload,
  type RoutingKey,
} from '@neira/contracts';

const SOCIAL_RETRY_DELAYS_MS = [5_000, 15_000, 60_000];
const BASE_RECONNECT_MS = 2_000;
const MAX_RECONNECT_MS = 30_000;

@Injectable()
export class RabbitMqService implements OnModuleDestroy {
  private readonly logger = createServiceLogger('core-social-service');
  private handle?: RabbitConnectionHandle;
  private connecting?: Promise<RabbitConnectionHandle>;
  private reconnectTimer?: ReturnType<typeof setTimeout>;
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
        this.logger.warn({ err }, 'Core Social RabbitMQ connection error');
      });
      handle.connection.on('close', () => {
        if (this.handle === handle) {
          this.handle = undefined;
          this.scheduleReconnect();
        }
      });
      handle.channel.on('error', (err) => {
        this.logger.warn({ err }, 'Core Social RabbitMQ channel error');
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

  async checkHealth(): Promise<boolean> {
    if (process.env.DISABLE_RABBITMQ === 'true') return true;
    if (this.handle) return true;
    try {
      await this.getHandle();
      return Boolean(this.handle);
    } catch {
      return false;
    }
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
    this.logger.warn({ delayMs, attempt: this.reconnectAttempt }, 'Scheduling Core Social RabbitMQ reconnect');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.rebindAllSubscriptions().catch((err) => {
        this.logger.warn({ err }, 'Core Social RabbitMQ reconnect failed; will retry');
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
    this.logger.info(
      { count: this.subscriptions.length },
      'Core Social RabbitMQ consumers bound after connect/reconnect',
    );
  }

  async startRegisteredSubscriptions(): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true' || process.env.NODE_ENV === 'test') return;
    try {
      await this.rebindAllSubscriptions();
    } catch (err) {
      this.logger.warn({ err }, 'Initial RabbitMQ subscription failed; scheduling automatic retry');
      this.scheduleReconnect();
    }
  }

  async publish<TPayload>(
    routingKey: RoutingKey,
    payload: TPayload,
    correlationId?: string,
  ): Promise<void> {
    const { channel } = await this.getHandle();
    publishNeiraEvent(channel, routingKey, payload, correlationId);
  }

  registerMediaEvents(handlers: {
    onCompleted: (payload: MediaTranscodeCompletedPayload) => Promise<void>;
    onFailed: (payload: MediaTranscodeFailedPayload) => Promise<void>;
  }): void {
    this.subscriptions.push(() => this.subscribeMediaEvents(handlers));
  }

  registerEngagementEvents(handlers: {
    onVideoLiked: (payload: { videoId: string; actorId: string; authorId: string }) => Promise<void>;
    onRemixCreated?: (payload: {
      videoId: string;
      parentVideoId?: string | null;
      replyCommentId?: string | null;
      remixType: 'DUET' | 'STITCH' | 'VIDEO_REPLY';
      actorId: string;
      parentAuthorId: string;
    }) => Promise<void>;
  }): void {
    this.subscriptions.push(() => this.subscribeEngagementEvents(handlers));
  }

  registerModerationEvents(handlers: {
    onVideoRemoved: (payload: ModerationVideoRemovedPayload) => Promise<void>;
    onVideoShadowRestricted: (payload: ModerationVideoShadowRestrictedPayload) => Promise<void>;
    onUserSuspended: (payload: ModerationUserSuspendedPayload) => Promise<void>;
    onSoundMuted: (payload: ModerationSoundMutedPayload) => Promise<void>;
    onCommentRemoved?: (payload: ModerationCommentRemovedPayload) => Promise<void>;
    onMessageRemoved?: (payload: ModerationMessageRemovedPayload) => Promise<void>;
  }): void {
    this.subscriptions.push(() => this.subscribeModerationEvents(handlers));
  }

  registerTelemetryEvents(handlers: {
    onWatchRecorded: (payload: AnalyticsWatchRecordedPayload) => Promise<void>;
  }): void {
    this.subscriptions.push(() => this.subscribeTelemetryEvents(handlers));
  }

  registerOfflineDmEvents(handlers: {
    onOfflineDm: (payload: DmMessageOfflinePayload) => Promise<void>;
  }): void {
    this.subscriptions.push(() => this.subscribeOfflineDmEvents(handlers));
  }

  async subscribeMediaEvents(handlers: {
    onCompleted: (payload: MediaTranscodeCompletedPayload) => Promise<void>;
    onFailed: (payload: MediaTranscodeFailedPayload) => Promise<void>;
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();
    const retryRoutingKey = 'social.media.retry';

    await assertQueueWithDlqAndRetries(channel, {
      queue: RABBITMQ_QUEUES.SOCIAL_MEDIA_EVENTS,
      dlq: RABBITMQ_QUEUES.SOCIAL_DLQ,
      dlqRoutingKey: RABBITMQ_QUEUES.SOCIAL_DLQ,
      retryRoutingKey,
      retryDelaysMs: SOCIAL_RETRY_DELAYS_MS,
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_MEDIA_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      ROUTING_KEYS.MEDIA_TRANSCODE_COMPLETED,
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_MEDIA_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      ROUTING_KEYS.MEDIA_TRANSCODE_FAILED,
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_MEDIA_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      retryRoutingKey,
    );

    await channel.consume(
      RABBITMQ_QUEUES.SOCIAL_MEDIA_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const originalRk =
            (msg.properties.headers?.['x-original-routing-key'] as string | undefined) ??
            msg.fields.routingKey;
          const envelope = JSON.parse(msg.content.toString('utf8')) as EventEnvelope<unknown>;
          if (originalRk === ROUTING_KEYS.MEDIA_TRANSCODE_COMPLETED) {
            await handlers.onCompleted(envelope.payload as MediaTranscodeCompletedPayload);
          } else if (originalRk === ROUTING_KEYS.MEDIA_TRANSCODE_FAILED) {
            await handlers.onFailed(envelope.payload as MediaTranscodeFailedPayload);
          }
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling social.media.events message');
          this.retryOrDeadLetter(channel, msg, RABBITMQ_QUEUES.SOCIAL_MEDIA_EVENTS);
        }
      },
      { noAck: false },
    );

    this.logger.info('Subscribed to social.media.events queue');
  }

  async subscribeEngagementEvents(handlers: {
    onVideoLiked: (payload: { videoId: string; actorId: string; authorId: string }) => Promise<void>;
    onRemixCreated?: (payload: {
      videoId: string;
      parentVideoId?: string | null;
      replyCommentId?: string | null;
      remixType: 'DUET' | 'STITCH' | 'VIDEO_REPLY';
      actorId: string;
      parentAuthorId: string;
    }) => Promise<void>;
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();
    const retryRoutingKey = 'social.engagement.retry';

    await assertQueueWithDlqAndRetries(channel, {
      queue: RABBITMQ_QUEUES.SOCIAL_ENGAGEMENT_EVENTS,
      dlq: RABBITMQ_QUEUES.SOCIAL_DLQ,
      dlqRoutingKey: RABBITMQ_QUEUES.SOCIAL_DLQ,
      retryRoutingKey,
      retryDelaysMs: SOCIAL_RETRY_DELAYS_MS,
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_ENGAGEMENT_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      'engagement.#',
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_ENGAGEMENT_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      ROUTING_KEYS.REMIX_CREATED,
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_ENGAGEMENT_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      retryRoutingKey,
    );

    await channel.consume(
      RABBITMQ_QUEUES.SOCIAL_ENGAGEMENT_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const rk =
            (msg.properties.headers?.['x-original-routing-key'] as string | undefined) ??
            msg.fields.routingKey;
          const envelope = JSON.parse(msg.content.toString('utf8')) as EventEnvelope<unknown>;
          if (rk === ROUTING_KEYS.ENGAGEMENT_VIDEO_LIKED) {
            await handlers.onVideoLiked(
              envelope.payload as { videoId: string; actorId: string; authorId: string },
            );
          } else if (rk === ROUTING_KEYS.REMIX_CREATED && handlers.onRemixCreated) {
            await handlers.onRemixCreated(
              envelope.payload as {
                videoId: string;
                parentVideoId?: string | null;
                replyCommentId?: string | null;
                remixType: 'DUET' | 'STITCH' | 'VIDEO_REPLY';
                actorId: string;
                parentAuthorId: string;
              },
            );
          }
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling social.engagement.events message');
          this.retryOrDeadLetter(channel, msg, RABBITMQ_QUEUES.SOCIAL_ENGAGEMENT_EVENTS);
        }
      },
      { noAck: false },
    );

    this.logger.info('Subscribed to social.engagement.events queue');
  }

  async subscribeModerationEvents(handlers: {
    onVideoRemoved: (payload: ModerationVideoRemovedPayload) => Promise<void>;
    onVideoShadowRestricted: (payload: ModerationVideoShadowRestrictedPayload) => Promise<void>;
    onUserSuspended: (payload: ModerationUserSuspendedPayload) => Promise<void>;
    onSoundMuted: (payload: ModerationSoundMutedPayload) => Promise<void>;
    onCommentRemoved?: (payload: ModerationCommentRemovedPayload) => Promise<void>;
    onMessageRemoved?: (payload: ModerationMessageRemovedPayload) => Promise<void>;
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();
    const retryRoutingKey = 'social.moderation.retry';

    await assertQueueWithDlqAndRetries(channel, {
      queue: RABBITMQ_QUEUES.SOCIAL_MODERATION_EVENTS,
      dlq: RABBITMQ_QUEUES.SOCIAL_DLQ,
      dlqRoutingKey: RABBITMQ_QUEUES.SOCIAL_DLQ,
      retryRoutingKey,
      retryDelaysMs: SOCIAL_RETRY_DELAYS_MS,
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_MODERATION_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      'moderation.#',
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_MODERATION_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      retryRoutingKey,
    );

    await channel.consume(
      RABBITMQ_QUEUES.SOCIAL_MODERATION_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const rk =
            (msg.properties.headers?.['x-original-routing-key'] as string | undefined) ??
            msg.fields.routingKey;
          const envelope = JSON.parse(msg.content.toString('utf8')) as EventEnvelope<unknown>;
          if (rk === ROUTING_KEYS.MODERATION_VIDEO_REMOVED) {
            await handlers.onVideoRemoved(envelope.payload as ModerationVideoRemovedPayload);
          } else if (rk === ROUTING_KEYS.MODERATION_VIDEO_SHADOW_RESTRICTED) {
            await handlers.onVideoShadowRestricted(
              envelope.payload as ModerationVideoShadowRestrictedPayload,
            );
          } else if (rk === ROUTING_KEYS.MODERATION_USER_SUSPENDED) {
            await handlers.onUserSuspended(envelope.payload as ModerationUserSuspendedPayload);
          } else if (rk === ROUTING_KEYS.MODERATION_SOUND_MUTED) {
            await handlers.onSoundMuted(envelope.payload as ModerationSoundMutedPayload);
          } else if (rk === ROUTING_KEYS.MODERATION_COMMENT_REMOVED && handlers.onCommentRemoved) {
            await handlers.onCommentRemoved(envelope.payload as ModerationCommentRemovedPayload);
          } else if (rk === ROUTING_KEYS.MODERATION_MESSAGE_REMOVED && handlers.onMessageRemoved) {
            await handlers.onMessageRemoved(envelope.payload as ModerationMessageRemovedPayload);
          }
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling social.moderation.events message');
          this.retryOrDeadLetter(channel, msg, RABBITMQ_QUEUES.SOCIAL_MODERATION_EVENTS);
        }
      },
      { noAck: false },
    );

    this.logger.info('Subscribed to social.moderation.events queue');
  }

  async subscribeTelemetryEvents(handlers: {
    onWatchRecorded: (payload: AnalyticsWatchRecordedPayload) => Promise<void>;
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();
    const retryRoutingKey = 'social.telemetry.retry';

    await assertQueueWithDlqAndRetries(channel, {
      queue: RABBITMQ_QUEUES.SOCIAL_TELEMETRY_EVENTS,
      dlq: RABBITMQ_QUEUES.SOCIAL_DLQ,
      dlqRoutingKey: RABBITMQ_QUEUES.SOCIAL_DLQ,
      retryRoutingKey,
      retryDelaysMs: SOCIAL_RETRY_DELAYS_MS,
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_TELEMETRY_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      ROUTING_KEYS.ANALYTICS_WATCH_RECORDED,
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_TELEMETRY_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      retryRoutingKey,
    );

    await channel.consume(
      RABBITMQ_QUEUES.SOCIAL_TELEMETRY_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const envelope = JSON.parse(msg.content.toString('utf8')) as EventEnvelope<AnalyticsWatchRecordedPayload>;
          await handlers.onWatchRecorded(envelope.payload);
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling social.telemetry.events message');
          this.retryOrDeadLetter(channel, msg, RABBITMQ_QUEUES.SOCIAL_TELEMETRY_EVENTS);
        }
      },
      { noAck: false },
    );

    this.logger.info('Subscribed to social.telemetry.events queue');
  }

  async subscribeOfflineDmEvents(handlers: {
    onOfflineDm: (payload: DmMessageOfflinePayload) => Promise<void>;
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();
    const retryRoutingKey = 'social.dm.offline.retry';

    await assertQueueWithDlqAndRetries(channel, {
      queue: RABBITMQ_QUEUES.SOCIAL_DM_OFFLINE_EVENTS,
      dlq: RABBITMQ_QUEUES.SOCIAL_DLQ,
      dlqRoutingKey: RABBITMQ_QUEUES.SOCIAL_DLQ,
      retryRoutingKey,
      retryDelaysMs: SOCIAL_RETRY_DELAYS_MS,
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_DM_OFFLINE_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      ROUTING_KEYS.DM_MESSAGE_OFFLINE,
    );
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_DM_OFFLINE_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      retryRoutingKey,
    );

    await channel.consume(
      RABBITMQ_QUEUES.SOCIAL_DM_OFFLINE_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const envelope = JSON.parse(msg.content.toString('utf8')) as EventEnvelope<DmMessageOfflinePayload>;
          await handlers.onOfflineDm(envelope.payload);
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling social.dm.offline.events message');
          this.retryOrDeadLetter(channel, msg, RABBITMQ_QUEUES.SOCIAL_DM_OFFLINE_EVENTS);
        }
      },
      { noAck: false },
    );

    this.logger.info('Subscribed to social.dm.offline.events queue');
  }

  private retryOrDeadLetter(
    channel: RabbitConnectionHandle['channel'],
    msg: ConsumeMessage,
    queue: string,
  ): void {
    // Preserve original routing key across delayed retries
    if (!msg.properties.headers) {
      msg.properties.headers = {};
    }
    if (!msg.properties.headers['x-original-routing-key']) {
      msg.properties.headers['x-original-routing-key'] = msg.fields.routingKey;
    }
    scheduleQueueRetryOrDeadLetter(channel, msg, queue, SOCIAL_RETRY_DELAYS_MS);
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    await this.handle?.close();
    this.handle = undefined;
  }
}
