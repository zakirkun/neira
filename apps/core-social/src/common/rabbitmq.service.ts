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
  type ModerationSoundMutedPayload,
  type ModerationUserSuspendedPayload,
  type ModerationVideoRemovedPayload,
  type ModerationVideoShadowRestrictedPayload,
  type RoutingKey,
} from '@neira/contracts';

@Injectable()
export class RabbitMqService implements OnModuleDestroy {
  private readonly logger = createServiceLogger('core-social-service');
  private handle?: RabbitConnectionHandle;

  async getHandle(): Promise<RabbitConnectionHandle> {
    if (!this.handle) {
      const rmqUrl = process.env.RABBITMQ_URL ?? 'amqp://neira:neira_dev_password@localhost:5672';
      this.handle = await connectRabbitMQ(rmqUrl);
    }
    return this.handle;
  }

  async publish<TPayload>(
    routingKey: RoutingKey,
    payload: TPayload,
    correlationId?: string,
  ): Promise<void> {
    const { channel } = await this.getHandle();
    publishNeiraEvent(channel, routingKey, payload, correlationId);
  }

  async subscribeMediaEvents(handlers: {
    onCompleted: (payload: MediaTranscodeCompletedPayload) => Promise<void>;
    onFailed: (payload: MediaTranscodeFailedPayload) => Promise<void>;
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();
    await channel.assertQueue(RABBITMQ_QUEUES.SOCIAL_MEDIA_EVENTS, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': 'neira.dlx',
        'x-dead-letter-routing-key': 'social.dlq',
      },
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

    await channel.consume(
      RABBITMQ_QUEUES.SOCIAL_MEDIA_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const routingKey = msg.fields.routingKey;
          const envelope = JSON.parse(msg.content.toString('utf8')) as EventEnvelope<unknown>;
          if (routingKey === ROUTING_KEYS.MEDIA_TRANSCODE_COMPLETED) {
            await handlers.onCompleted(envelope.payload as MediaTranscodeCompletedPayload);
          } else if (routingKey === ROUTING_KEYS.MEDIA_TRANSCODE_FAILED) {
            await handlers.onFailed(envelope.payload as MediaTranscodeFailedPayload);
          }
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling social.media.events message');
          channel.nack(msg, false, false);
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
    await channel.assertQueue(RABBITMQ_QUEUES.SOCIAL_ENGAGEMENT_EVENTS, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': 'neira.dlx',
        'x-dead-letter-routing-key': 'social.dlq',
      },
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

    await channel.consume(
      RABBITMQ_QUEUES.SOCIAL_ENGAGEMENT_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const envelope = JSON.parse(msg.content.toString('utf8')) as EventEnvelope<unknown>;
          if (msg.fields.routingKey === ROUTING_KEYS.ENGAGEMENT_VIDEO_LIKED) {
            await handlers.onVideoLiked(
              envelope.payload as { videoId: string; actorId: string; authorId: string },
            );
          } else if (
            msg.fields.routingKey === ROUTING_KEYS.REMIX_CREATED &&
            handlers.onRemixCreated
          ) {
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
          channel.nack(msg, false, false);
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
  }): Promise<void> {
    if (process.env.DISABLE_RABBITMQ === 'true') return;
    const { channel } = await this.getHandle();
    await channel.assertQueue(RABBITMQ_QUEUES.SOCIAL_MODERATION_EVENTS, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': 'neira.dlx',
        'x-dead-letter-routing-key': 'social.dlq',
      },
    });
    await channel.bindQueue(
      RABBITMQ_QUEUES.SOCIAL_MODERATION_EVENTS,
      NEIRA_EVENTS_EXCHANGE,
      'moderation.#',
    );

    await channel.consume(
      RABBITMQ_QUEUES.SOCIAL_MODERATION_EVENTS,
      async (msg: ConsumeMessage | null) => {
        if (!msg) return;
        try {
          const rk = msg.fields.routingKey;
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
          }
          channel.ack(msg);
        } catch (err) {
          this.logger.error({ err }, 'Failed handling social.moderation.events message');
          channel.nack(msg, false, false);
        }
      },
      { noAck: false },
    );

    this.logger.info('Subscribed to social.moderation.events queue');
  }

  async onModuleDestroy(): Promise<void> {
    await this.handle?.close();
  }
}
