import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import {
  ROUTING_KEYS,
  type DmConversationDto,
  type DmMessageDto,
  type DmMessageType,
  type DmPrivacy,
  type DmSharedVideoSnapshotDto,
  type SendDmMessageResponseDto,
} from '@neira/contracts';
import { socialDb } from '../db/client';
import {
  conversationParticipants,
  conversations,
  follows,
  messages,
  userBlocks,
  users,
  videos,
} from '../db/schema';
import { parseWithSchema } from '../auth/auth.validation';
import { AccessControlService } from '../common/access-control.service';
import { RedisService } from '../common/redis.service';
import { RabbitMqService } from '../common/rabbitmq.service';
import { buildCanonicalPairKey, evaluateDmPrivacyPolicy } from './dm-policy.util';

const openConversationSchema = z.object({
  recipientId: z.string().uuid(),
});

// Disallow client-originated SYSTEM messages (`CS-20`)
const sendMessageSchema = z
  .object({
    clientMsgId: z.string().max(128).optional(),
    conversationId: z.string().uuid().optional(),
    recipientId: z.string().uuid().optional(),
    msgType: z.enum(['TEXT', 'VIDEO_SHARE', 'IMAGE']).default('TEXT'),
    body: z.string().max(4000).optional(),
    sharedVideoId: z.string().uuid().optional(),
    mediaUrl: z.string().max(1000).optional(),
  })
  .refine((d) => Boolean(d.conversationId || d.recipientId), {
    message: 'Either conversationId or recipientId is required',
  });

export function isTrustedDmMediaUrl(mediaUrl: string): boolean {
  const trimmed = mediaUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/assets/dm/') && !trimmed.includes('..')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    const mediaBase = (process.env.MINIO_PUBLIC_MEDIA_BASE_URL ?? 'http://localhost:8080').replace(
      /\/$/,
      '',
    );
    const allowedOrigin = new URL(mediaBase).origin;
    return (
      parsed.origin === allowedOrigin &&
      parsed.pathname.startsWith('/assets/dm/') &&
      !parsed.pathname.includes('..')
    );
  } catch {
    return false;
  }
}

const readReceiptSchema = z.object({
  lastReadMessageId: z.string().uuid(),
});

const reactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

const dmSettingsSchema = z.object({
  dmPrivacy: z.enum(['EVERYONE', 'MUTUALS', 'NONE']),
});

@Injectable()
export class DmService {
  constructor(
    private readonly redis: RedisService,
    private readonly rabbitmq: RabbitMqService,
    private readonly accessControl: AccessControlService,
  ) {}
  async listConversations(
    userId: string,
    requestsOnly = false,
    limitRaw = 30,
  ): Promise<DmConversationDto[]> {
    const limit = Math.min(Math.max(1, limitRaw), 100);

    const memberships = await socialDb
      .select({
        conversation: conversations,
        participant: conversationParticipants,
      })
      .from(conversationParticipants)
      .innerJoin(conversations, eq(conversationParticipants.conversationId, conversations.id))
      .where(
        and(
          eq(conversationParticipants.userId, userId),
          requestsOnly
            ? eq(conversationParticipants.isAccepted, false)
            : eq(conversationParticipants.isAccepted, true),
        ),
      )
      .orderBy(desc(conversations.lastMessageAt), desc(conversations.createdAt))
      .limit(limit);

    if (memberships.length === 0) return [];

    const convIds = memberships.map((m) => m.conversation.id);

    const peerRows = await socialDb
      .select({
        conversationId: conversationParticipants.conversationId,
        peer: {
          id: users.id,
          username: users.username,
          displayName: users.displayName,
          avatarUrl: users.avatarUrl,
          isVerified: users.isVerified,
        },
      })
      .from(conversationParticipants)
      .innerJoin(users, eq(conversationParticipants.userId, users.id))
      .where(
        and(
          inArray(conversationParticipants.conversationId, convIds),
          ne(conversationParticipants.userId, userId),
        ),
      );

    const peerByConv = new Map(peerRows.map((p) => [p.conversationId, p.peer]));

    const lastMsgIds = memberships
      .map((m) => m.conversation.lastMessageId)
      .filter((id): id is string => Boolean(id));

    const hydratedLastMsgs =
      lastMsgIds.length > 0 ? await this.hydrateMessagesByIds(lastMsgIds) : [];
    const lastMsgById = new Map(hydratedLastMsgs.map((m) => [m.id, m]));

    const result: DmConversationDto[] = [];
    for (const m of memberships) {
      const peer = peerByConv.get(m.conversation.id);
      if (!peer) continue;
      result.push({
        id: m.conversation.id,
        isRequest: m.conversation.isRequest,
        isAccepted: m.participant.isAccepted,
        isMuted: m.participant.isMuted,
        lastReadMessageId: m.participant.lastReadMessageId,
        lastMessageAt: m.conversation.lastMessageAt
          ? m.conversation.lastMessageAt.toISOString()
          : null,
        lastMessage: m.conversation.lastMessageId
          ? (lastMsgById.get(m.conversation.lastMessageId) ?? null)
          : null,
        peer,
      });
    }

    return result;
  }

  async openConversation(
    senderId: string,
    rawBody: unknown,
  ): Promise<{ conversationId: string; isRequest: boolean }> {
    const dto = parseWithSchema(openConversationSchema, rawBody);
    return this.getOrCreateConversation(senderId, dto.recipientId);
  }

  async acceptRequest(
    userId: string,
    conversationId: string,
  ): Promise<{ conversationId: string; accepted: true }> {
    const updated = await socialDb.transaction(async (tx) => {
      const rows = await tx
        .update(conversationParticipants)
        .set({ isAccepted: true })
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            eq(conversationParticipants.userId, userId),
            eq(conversationParticipants.isAccepted, false),
          ),
        )
        .returning({ userId: conversationParticipants.userId });

      if (rows.length === 0) {
        return false;
      }

      await tx
        .update(conversations)
        .set({ isRequest: false })
        .where(eq(conversations.id, conversationId));

      return true;
    });

    if (!updated) {
      throw new ForbiddenException({
        code: 'DM_REQUEST_ACCEPT_FORBIDDEN',
        message: 'Only the pending recipient of a message request can accept it',
      });
    }

    return { conversationId, accepted: true };
  }

  async listMessages(
    userId: string,
    conversationId: string,
    limitRaw = 40,
  ): Promise<DmMessageDto[]> {
    await this.assertParticipant(userId, conversationId);
    const limit = Math.min(Math.max(1, limitRaw), 100);

    const rows = await socialDb
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), isNull(messages.deletedAt)))
      .orderBy(desc(messages.createdAt))
      .limit(limit);

    return this.hydrateMessageRows(rows.reverse());
  }

  async sendMessage(
    senderId: string,
    rawBody: unknown,
  ): Promise<SendDmMessageResponseDto> {
    const dto = parseWithSchema(sendMessageSchema, rawBody);

    if (dto.msgType === 'TEXT' && (!dto.body || dto.body.trim().length === 0)) {
      throw new BadRequestException({ code: 'EMPTY_MESSAGE', message: 'Message body is required' });
    }
    if (dto.msgType === 'VIDEO_SHARE') {
      if (!dto.sharedVideoId) {
        throw new BadRequestException({
          code: 'SHARED_VIDEO_REQUIRED',
          message: 'sharedVideoId is required for VIDEO_SHARE messages',
        });
      }
      const sharedVideo = await this.accessControl.assertVideoAccessible(
        dto.sharedVideoId,
        senderId,
        { requirePublished: true },
      );
      if (sharedVideo.visibility !== 'PUBLIC') {
        throw new ForbiddenException({
          code: 'VIDEO_NOT_SHAREABLE',
          message: 'Only public published videos can be shared in direct messages',
        });
      }
    }
    if (dto.msgType === 'IMAGE') {
      if (!dto.mediaUrl || !isTrustedDmMediaUrl(dto.mediaUrl)) {
        throw new BadRequestException({
          code: 'INVALID_DM_MEDIA_URL',
          message: 'IMAGE messages must reference a trusted Neira /assets/dm/ asset URL',
        });
      }
    }

    let conversationId = dto.conversationId;
    let recipientId = dto.recipientId;
    let isRequest = false;

    if (!conversationId) {
      const opened = await this.getOrCreateConversation(senderId, recipientId!);
      conversationId = opened.conversationId;
      isRequest = opened.isRequest;
    } else {
      await this.assertParticipant(senderId, conversationId);
      const [peerRow] = await socialDb
        .select({ userId: conversationParticipants.userId })
        .from(conversationParticipants)
        .where(
          and(
            eq(conversationParticipants.conversationId, conversationId),
            ne(conversationParticipants.userId, senderId),
          ),
        )
        .limit(1);

      if (!peerRow) {
        throw new NotFoundException({
          code: 'CONVERSATION_PEER_NOT_FOUND',
          message: 'Recipient not found in conversation',
        });
      }
      recipientId = peerRow.userId;

      const [recipient] = await socialDb
        .select({ status: users.status, dmPrivacy: users.dmPrivacy })
        .from(users)
        .where(eq(users.id, recipientId))
        .limit(1);
      if (!recipient || recipient.status !== 'ACTIVE') {
        throw new ForbiddenException({
          code: 'RECIPIENT_UNAVAILABLE',
          message: 'Recipient account is no longer active',
        });
      }
      if (recipient.dmPrivacy === 'NONE') {
        throw new ForbiddenException({
          code: 'DM_DISABLED',
          message: 'This user has disabled direct messages',
        });
      }

      const blocked = await this.checkBlockedEitherWay(senderId, recipientId);
      if (blocked) {
        throw new ForbiddenException({
          code: 'USER_BLOCKED',
          message: 'Cannot send messages to a blocked user',
        });
      }
    }

    const [created] = await socialDb.transaction(async (tx) => {
      const inserted = await tx
        .insert(messages)
        .values({
          conversationId,
          senderId,
          msgType: dto.msgType,
          body: dto.body?.trim() ?? null,
          sharedVideoId: dto.msgType === 'VIDEO_SHARE' ? (dto.sharedVideoId ?? null) : null,
          mediaUrl: dto.msgType === 'IMAGE' ? (dto.mediaUrl?.trim() ?? null) : null,
          reactions: {},
        })
        .returning();

      await tx
        .update(conversations)
        .set({
          lastMessageId: inserted[0].id,
          lastMessageAt: inserted[0].createdAt,
        })
        .where(eq(conversations.id, conversationId));

      return inserted;
    });

    const [hydrated] = await this.hydrateMessageRows([created]);
    const finalMessage: DmMessageDto = {
      ...hydrated,
      ...(dto.clientMsgId ? { clientMsgId: dto.clientMsgId } : {}),
    };

    // Real-time fanout to online peer via Redis Pub/Sub -> Gateway Socket.IO (`CS-12`)
    await this.redis
      .publishWsFanout({
        targetUserId: recipientId!,
        event: 'dm:message',
        data: { message: finalMessage, isRequest },
      })
      .catch(() => undefined);

    // If recipient is offline, publish `dm.message.offline` for notification & push dispatch
    const recipientOnline = await this.redis.isUserOnline(recipientId!);
    if (!recipientOnline) {
      const previewText =
        dto.msgType === 'IMAGE'
          ? 'Sent an image'
          : dto.msgType === 'VIDEO_SHARE'
            ? 'Shared a video'
            : (dto.body?.trim() ?? 'New message').slice(0, 140);
      await this.rabbitmq
        .publish(ROUTING_KEYS.DM_MESSAGE_OFFLINE, {
          messageId: finalMessage.id,
          conversationId,
          senderId,
          recipientId: recipientId!,
          msgType: dto.msgType,
          previewText,
        })
        .catch(() => undefined);
    }

    return {
      message: finalMessage,
      recipientId: recipientId!,
      isRequest,
    };
  }

  async markRead(
    userId: string,
    conversationId: string,
    rawBody: unknown,
  ): Promise<{ conversationId: string; lastReadMessageId: string; peerId: string | null }> {
    const dto = parseWithSchema(readReceiptSchema, rawBody);
    await this.assertParticipant(userId, conversationId);

    await socialDb
      .update(conversationParticipants)
      .set({ lastReadMessageId: dto.lastReadMessageId })
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      );

    const [peer] = await socialDb
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          ne(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);

    if (peer?.userId) {
      await this.redis
        .publishWsFanout({
          targetUserId: peer.userId,
          event: 'dm:read',
          data: {
            conversationId,
            readerId: userId,
            lastReadMessageId: dto.lastReadMessageId,
          },
        })
        .catch(() => undefined);
    }

    return {
      conversationId,
      lastReadMessageId: dto.lastReadMessageId,
      peerId: peer?.userId ?? null,
    };
  }

  async toggleReaction(
    userId: string,
    messageId: string,
    rawBody: unknown,
  ): Promise<{ messageId: string; reactions: Record<string, string> }> {
    const dto = parseWithSchema(reactionSchema, rawBody);
    const [msg] = await socialDb
      .select()
      .from(messages)
      .where(and(eq(messages.id, messageId), isNull(messages.deletedAt)))
      .limit(1);

    if (!msg) {
      throw new NotFoundException({ code: 'MESSAGE_NOT_FOUND', message: 'Message not found' });
    }
    await this.assertParticipant(userId, msg.conversationId);

    const nextReactions = await socialDb.transaction(async (tx) => {
      const [locked] = await tx
        .select({ reactions: messages.reactions })
        .from(messages)
        .where(eq(messages.id, messageId))
        .for('update')
        .limit(1);

      const updated = { ...(locked?.reactions ?? {}) };
      if (updated[userId] === dto.emoji) {
        delete updated[userId];
      } else {
        updated[userId] = dto.emoji;
      }

      await tx.update(messages).set({ reactions: updated }).where(eq(messages.id, messageId));
      return updated;
    });

    const [peer] = await socialDb
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, msg.conversationId),
          ne(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);

    if (peer?.userId) {
      await this.redis
        .publishWsFanout({
          targetUserId: peer.userId,
          event: 'dm:reaction',
          data: {
            conversationId: msg.conversationId,
            messageId,
            userId,
            reactions: nextReactions,
          },
        })
        .catch(() => undefined);
    }

    return { messageId, reactions: nextReactions };
  }

  async updateSettings(userId: string, rawBody: unknown): Promise<{ dmPrivacy: DmPrivacy }> {
    const dto = parseWithSchema(dmSettingsSchema, rawBody);
    await socialDb
      .update(users)
      .set({ dmPrivacy: dto.dmPrivacy, updatedAt: new Date() })
      .where(eq(users.id, userId));

    return { dmPrivacy: dto.dmPrivacy };
  }

  private async getOrCreateConversation(
    senderId: string,
    recipientId: string,
  ): Promise<{ conversationId: string; isRequest: boolean }> {
    let pairKey: string;
    try {
      pairKey = buildCanonicalPairKey(senderId, recipientId);
    } catch {
      throw new BadRequestException({
        code: 'INVALID_RECIPIENT',
        message: 'Cannot start a direct message conversation with yourself',
      });
    }

    const [recipient] = await socialDb
      .select({ id: users.id, dmPrivacy: users.dmPrivacy, status: users.status })
      .from(users)
      .where(eq(users.id, recipientId))
      .limit(1);

    if (!recipient || recipient.status !== 'ACTIVE') {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'Recipient not found' });
    }

    const [isBlocked, mutualCount] = await Promise.all([
      this.checkBlockedEitherWay(senderId, recipientId),
      this.checkMutualFollow(senderId, recipientId),
    ]);

    const policy = evaluateDmPrivacyPolicy({
      isBlocked,
      recipientDmPrivacy: recipient.dmPrivacy as DmPrivacy,
      isMutualFollow: mutualCount,
    });

    if (!policy.allowed) {
      throw new ForbiddenException({
        code: policy.reasonCode ?? 'DM_FORBIDDEN',
        message:
          policy.reasonCode === 'USER_BLOCKED'
            ? 'Direct messaging is blocked between these users'
            : 'This user has disabled direct messages',
      });
    }

    const [existing] = await socialDb
      .select()
      .from(conversations)
      .where(eq(conversations.pairKey, pairKey))
      .limit(1);

    if (existing) {
      return { conversationId: existing.id, isRequest: existing.isRequest };
    }

    try {
      const [created] = await socialDb.transaction(async (tx) => {
        const inserted = await tx
          .insert(conversations)
          .values({ pairKey, isRequest: policy.isRequest })
          .returning();

        await tx.insert(conversationParticipants).values([
          { conversationId: inserted[0].id, userId: senderId, isAccepted: true },
          {
            conversationId: inserted[0].id,
            userId: recipientId,
            isAccepted: !policy.isRequest,
          },
        ]);

        return inserted;
      });

      return { conversationId: created.id, isRequest: policy.isRequest };
    } catch (err) {
      const pgCode = (err as { code?: string; cause?: { code?: string } })?.code ??
        (err as { cause?: { code?: string } })?.cause?.code;
      if (pgCode === '23505') {
        const [raced] = await socialDb
          .select()
          .from(conversations)
          .where(eq(conversations.pairKey, pairKey))
          .limit(1);
        if (raced) {
          return { conversationId: raced.id, isRequest: raced.isRequest };
        }
      }
      throw err;
    }
  }

  private async assertParticipant(userId: string, conversationId: string): Promise<void> {
    const [row] = await socialDb
      .select({ userId: conversationParticipants.userId })
      .from(conversationParticipants)
      .where(
        and(
          eq(conversationParticipants.conversationId, conversationId),
          eq(conversationParticipants.userId, userId),
        ),
      )
      .limit(1);

    if (!row) {
      throw new ForbiddenException({
        code: 'CONVERSATION_FORBIDDEN',
        message: 'You are not a participant of this conversation',
      });
    }
  }

  private async checkBlockedEitherWay(userA: string, userB: string): Promise<boolean> {
    const rows = await socialDb
      .select({ blockerId: userBlocks.blockerId })
      .from(userBlocks)
      .where(
        or(
          and(eq(userBlocks.blockerId, userA), eq(userBlocks.blockedId, userB)),
          and(eq(userBlocks.blockerId, userB), eq(userBlocks.blockedId, userA)),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  private async checkMutualFollow(userA: string, userB: string): Promise<boolean> {
    const rows = await socialDb
      .select({ followerId: follows.followerId })
      .from(follows)
      .where(
        and(
          eq(follows.status, 'ACTIVE'),
          or(
            and(eq(follows.followerId, userA), eq(follows.followingId, userB)),
            and(eq(follows.followerId, userB), eq(follows.followingId, userA)),
          ),
        ),
      );
    return rows.length === 2;
  }

  private async hydrateMessagesByIds(ids: string[]): Promise<DmMessageDto[]> {
    const rows = await socialDb
      .select()
      .from(messages)
      .where(inArray(messages.id, ids));
    return this.hydrateMessageRows(rows);
  }

  private async hydrateMessageRows(
    rows: Array<typeof messages.$inferSelect>,
  ): Promise<DmMessageDto[]> {
    const sharedVideoIds = rows
      .map((r) => r.sharedVideoId)
      .filter((id): id is string => Boolean(id));

    const videoSnapshots = new Map<string, DmSharedVideoSnapshotDto>();
    if (sharedVideoIds.length > 0) {
      const videoRows = await socialDb
        .select({
          id: videos.id,
          caption: videos.caption,
          posterUrl: videos.posterUrl,
          thumbhash: videos.thumbhash,
          authorUsername: users.username,
        })
        .from(videos)
        .innerJoin(users, eq(videos.authorId, users.id))
        .where(inArray(videos.id, sharedVideoIds));

      for (const v of videoRows) {
        videoSnapshots.set(v.id, v);
      }
    }

    return rows.map((r) => ({
      id: r.id,
      conversationId: r.conversationId,
      senderId: r.senderId,
      msgType: r.msgType as DmMessageType,
      body: r.body,
      sharedVideoId: r.sharedVideoId,
      sharedVideo: r.sharedVideoId ? (videoSnapshots.get(r.sharedVideoId) ?? null) : null,
      mediaUrl: r.mediaUrl,
      reactions: r.reactions ?? {},
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
