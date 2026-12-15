import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { createServiceLogger } from '@neira/common';
import type { DmMessageOfflinePayload, NotificationDto, NotificationType } from '@neira/contracts';
import { socialDb } from '../db/client';
import { authSessions, notifications, users } from '../db/schema';
import { RedisService } from '../common/redis.service';

export type NotificationCategory = 'ALL' | 'LIKE' | 'COMMENT' | 'FOLLOW' | 'REMIX' | 'SYSTEM';

const CATEGORY_TYPE_MAP: Record<Exclude<NotificationCategory, 'ALL'>, NotificationType[]> = {
  LIKE: ['LIKE'],
  COMMENT: ['COMMENT', 'MENTION'],
  FOLLOW: ['FOLLOW'],
  REMIX: ['DUET', 'STITCH', 'VIDEO_REPLY'],
  SYSTEM: ['SYSTEM', 'DM'],
};

@Injectable()
export class NotificationsService {
  private readonly logger = createServiceLogger('core-social-service');

  constructor(private readonly redis: RedisService) {}

  async create(input: {
    recipientId: string;
    actorId?: string | null;
    type: NotificationType;
    entityType?: string;
    entityId?: string;
    previewText?: string;
    thumbnailUrl?: string | null;
  }): Promise<void> {
    // Never notify users of their own actions
    if (input.actorId && input.actorId === input.recipientId) {
      return;
    }

    const [created] = await socialDb
      .insert(notifications)
      .values({
        recipientId: input.recipientId,
        actorId: input.actorId ?? null,
        type: input.type,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        previewText: input.previewText ?? null,
        thumbnailUrl: input.thumbnailUrl ?? null,
      })
      .returning();

    if (created) {
      await this.redis
        .publishWsFanout({
          targetUserId: input.recipientId,
          event: 'notification:new',
          data: {
            id: created.id,
            type: created.type,
            entityType: created.entityType,
            entityId: created.entityId,
            previewText: created.previewText,
            thumbnailUrl: created.thumbnailUrl,
            isRead: false,
            actorId: created.actorId,
            createdAt: created.createdAt.toISOString(),
          },
        })
        .catch(() => undefined);

      // Dispatch push notification if recipient is offline
      const online = await this.redis.isUserOnline(input.recipientId);
      if (!online) {
        await this.dispatchPushNotification({
          recipientId: input.recipientId,
          title: 'Neira',
          body: input.previewText ?? `New ${input.type.toLowerCase()} activity`,
          data: {
            notificationId: created.id,
            type: created.type,
            entityType: created.entityType ?? '',
            entityId: created.entityId ?? '',
          },
        }).catch(() => undefined);
      }
    }
  }

  async handleOfflineDmNotification(payload: DmMessageOfflinePayload): Promise<void> {
    await this.create({
      recipientId: payload.recipientId,
      actorId: payload.senderId,
      type: 'DM',
      entityType: 'CONVERSATION',
      entityId: payload.conversationId,
      previewText: payload.previewText.slice(0, 140),
    });
  }

  /**
   * Sends push notifications to active device FCM/APNs tokens via configured push gateway webhook.
   */
  async dispatchPushNotification(input: {
    recipientId: string;
    title: string;
    body: string;
    data?: Record<string, string>;
  }): Promise<{ dispatched: number }> {
    const tokenRows = await socialDb
      .select({ fcmToken: authSessions.fcmToken, platform: authSessions.platform })
      .from(authSessions)
      .where(
        and(
          eq(authSessions.userId, input.recipientId),
          isNull(authSessions.revokedAt),
          isNotNull(authSessions.fcmToken),
        ),
      )
      .limit(10);

    const tokens = Array.from(
      new Set(tokenRows.map((r) => r.fcmToken).filter((t): t is string => Boolean(t))),
    );
    if (tokens.length === 0) return { dispatched: 0 };

    const pushEndpoint = process.env.FCM_PUSH_WEBHOOK_URL?.trim();
    const pushAuthKey = process.env.FCM_SERVER_KEY?.trim();

    if (!pushEndpoint) {
      this.logger.debug(
        { recipientId: input.recipientId, tokenCount: tokens.length, type: input.data?.type },
        'Push notification queued (FCM_PUSH_WEBHOOK_URL not configured in this environment)',
      );
      return { dispatched: 0 };
    }

    const res = await fetch(pushEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(pushAuthKey ? { Authorization: `Bearer ${pushAuthKey}` } : {}),
      },
      body: JSON.stringify({
        tokens,
        notification: { title: input.title, body: input.body },
        data: input.data ?? {},
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!res.ok) {
      throw new Error(`Push dispatch HTTP ${res.status}`);
    }
    return { dispatched: tokens.length };
  }

  async list(
    recipientId: string,
    category: NotificationCategory = 'ALL',
    limitRaw = 30,
  ): Promise<{ items: NotificationDto[]; unreadCount: number }> {
    const limit = Math.min(Math.max(1, limitRaw), 100);
    const conditions = [eq(notifications.recipientId, recipientId)];

    if (category !== 'ALL' && CATEGORY_TYPE_MAP[category]) {
      conditions.push(inArray(notifications.type, CATEGORY_TYPE_MAP[category]));
    }

    const [rows, unreadRows] = await Promise.all([
      socialDb
        .select({
          notif: notifications,
          actor: {
            id: users.id,
            username: users.username,
            displayName: users.displayName,
            avatarUrl: users.avatarUrl,
          },
        })
        .from(notifications)
        .leftJoin(users, eq(notifications.actorId, users.id))
        .where(and(...conditions))
        .orderBy(desc(notifications.createdAt))
        .limit(limit),
      socialDb
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(and(eq(notifications.recipientId, recipientId), eq(notifications.isRead, false))),
    ]);

    return {
      items: rows.map((r) => ({
        id: r.notif.id,
        type: r.notif.type as NotificationType,
        entityType: r.notif.entityType,
        entityId: r.notif.entityId,
        previewText: r.notif.previewText,
        thumbnailUrl: r.notif.thumbnailUrl,
        isRead: r.notif.isRead,
        actor: r.actor?.id ? r.actor : null,
        createdAt: r.notif.createdAt.toISOString(),
      })),
      unreadCount: unreadRows[0]?.count ?? 0,
    };
  }

  async markRead(
    recipientId: string,
    input: { notificationId?: string; markAll?: boolean },
  ): Promise<{ updated: boolean }> {
    if (input.markAll || !input.notificationId) {
      await socialDb
        .update(notifications)
        .set({ isRead: true })
        .where(and(eq(notifications.recipientId, recipientId), eq(notifications.isRead, false)));
      return { updated: true };
    }

    await socialDb
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(eq(notifications.id, input.notificationId), eq(notifications.recipientId, recipientId)),
      );
    return { updated: true };
  }
}
