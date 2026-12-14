import type { FeedAuthorSummaryDto } from './video.js';

export interface LikeToggleResponseDto {
  videoId: string;
  liked: boolean;
  likesCount: number;
}

export interface BookmarkFolderDto {
  id: string;
  name: string;
  isDefault: boolean;
  createdAt: string;
}

export interface BookmarkToggleResponseDto {
  videoId: string;
  bookmarked: boolean;
  folderId: string | null;
  bookmarksCount: number;
}

export interface ShareTrackResponseDto {
  videoId: string;
  shareUrl: string;
  sharesCount: number;
}

export interface CommentDto {
  id: string;
  videoId: string;
  parentCommentId: string | null;
  videoReplyId: string | null;
  body: string;
  isPinned: boolean;
  likedByCreator: boolean;
  likesCount: number;
  repliesCount: number;
  hasLiked: boolean;
  author: FeedAuthorSummaryDto;
  createdAt: string;
}

export interface CreateCommentRequestDto {
  body: string;
  parentCommentId?: string;
}

export interface WatchEventInputDto {
  videoId: string;
  watchDurationMs: number;
  completionRatio: number;
  didLoop?: boolean;
  didSkipFast?: boolean;
  sourceFeed?: 'FOR_YOU' | 'FOLLOWING' | 'PLACE' | 'SOUND' | 'PROFILE' | 'DM';
}

export interface WatchBatchRequestDto {
  events: WatchEventInputDto[];
}

export interface WatchBatchResponseDto {
  ingested: number;
}
