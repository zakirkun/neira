import { Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { NotificationDto, NotificationType } from '@neira/contracts';
import { socialDb } from '../db/client';
import { notifications, users } from '../db/schema';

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

    await socialDb.insert(notifications).values({
      recipientId: input.recipientId,
      actorId: input.actorId ?? null,
      type: input.type,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
      previewText: input.previewText ?? null,
      thumbnailUrl: input.thumbnailUrl ?? null,
    });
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
