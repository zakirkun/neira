import type { DmPrivacy } from './auth.js';

export type DmMessageType = 'TEXT' | 'VIDEO_SHARE' | 'IMAGE' | 'SYSTEM';

export interface DmPeerSummaryDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
}

export interface DmSharedVideoSnapshotDto {
  id: string;
  caption: string | null;
  posterUrl: string | null;
  thumbhash: string | null;
  authorUsername: string;
}

export interface DmMessageDto {
  id: string;
  clientMsgId?: string;
  conversationId: string;
  senderId: string;
  msgType: DmMessageType;
  body: string | null;
  sharedVideoId: string | null;
  sharedVideo: DmSharedVideoSnapshotDto | null;
  mediaUrl: string | null;
  reactions: Record<string, string>;
  createdAt: string;
}

export interface DmConversationDto {
  id: string;
  isRequest: boolean;
  isAccepted: boolean;
  isMuted: boolean;
  lastReadMessageId: string | null;
  lastMessageAt: string | null;
  lastMessage: DmMessageDto | null;
  peer: DmPeerSummaryDto;
}

export interface SendDmMessageRequestDto {
  clientMsgId?: string;
  conversationId?: string;
  recipientId?: string;
  msgType?: DmMessageType;
  body?: string;
  sharedVideoId?: string;
  mediaUrl?: string;
}

export interface SendDmMessageResponseDto {
  message: DmMessageDto;
  recipientId: string;
  isRequest: boolean;
}

export interface UpdateDmSettingsRequestDto {
  dmPrivacy: DmPrivacy;
}
