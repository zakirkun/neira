export type VideoVisibility = 'PUBLIC' | 'FOLLOWERS' | 'PRIVATE';
export type VideoStatus =
  | 'UPLOADING'
  | 'PROCESSING'
  | 'PUBLISHED'
  | 'SHADOW_RESTRICTED'
  | 'REMOVED'
  | 'FAILED';
export type RemixType = 'NONE' | 'DUET' | 'STITCH' | 'VIDEO_REPLY';

export interface UploadInitRequestDto {
  caption?: string;
  visibility?: VideoVisibility;
  fileExtension?: 'mp4' | 'mov' | 'webm';
  contentType?: string;
  fileSizeBytes: number;
  soundId?: string;
  placeId?: string;
  parentVideoId?: string;
  replyCommentId?: string;
  remixType?: RemixType;
  remixMetadata?: Record<string, unknown>;
  allowComments?: boolean;
  allowDuet?: boolean;
  allowStitch?: boolean;
  allowDownload?: boolean;
  extractOriginalSound?: boolean;
  originalSoundTitle?: string;
}

export interface UploadInitResponseDto {
  videoId: string;
  rawObjectKey: string;
  uploadUrl: string;
  expiresInSec: number;
  status: 'UPLOADING';
}

export interface UploadCompleteResponseDto {
  videoId: string;
  status: 'PROCESSING';
  queuedAt: string;
}

export interface FeedAuthorSummaryDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  avatarThumbhash: string | null;
  isVerified: boolean;
}

export interface FeedSoundSummaryDto {
  id: string;
  title: string;
  artistName: string;
  audioUrl: string | null;
  coverUrl: string | null;
  durationMs: number;
  status?: 'ACTIVE' | 'MUTED' | 'REMOVED';
}

export interface FeedPlaceSummaryDto {
  id: string;
  slug: string;
  name: string;
  region: string;
}

export interface VideoFeedItemDto {
  id: string;
  caption: string | null;
  status: VideoStatus;
  visibility: VideoVisibility;
  hlsMasterUrl: string | null;
  mp4FallbackUrl: string | null;
  posterUrl: string | null;
  animatedPreviewUrl: string | null;
  thumbhash: string | null;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  aspectRatio: number | null;
  remixType: RemixType;
  parentVideoId: string | null;
  replyCommentId?: string | null;
  remixMetadata?: Record<string, unknown> | null;
  allowComments: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  allowDownload: boolean;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  bookmarksCount: number;
  sharesCount: number;
  hasLiked: boolean;
  hasBookmarked: boolean;
  author: FeedAuthorSummaryDto;
  sound: FeedSoundSummaryDto | null;
  place: FeedPlaceSummaryDto | null;
  publishedAt: string | null;
  createdAt: string;
}
