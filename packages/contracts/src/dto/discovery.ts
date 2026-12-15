import type { UserProfileDto } from './auth.js';
import type { PlaceDetailDto } from './places.js';
import type { VideoFeedItemDto } from './video.js';

export interface SoundDetailDto {
  id: string;
  creatorId: string;
  creatorUsername: string | null;
  sourceVideoId: string | null;
  title: string;
  artistName: string;
  audioUrl: string | null;
  coverUrl: string | null;
  waveformPeaks: number[];
  durationMs: number;
  isOriginal: boolean;
  status: 'ACTIVE' | 'MUTED' | 'REMOVED';
  usageCount: number;
  isSaved: boolean;
  createdAt: string;
}

export interface HashtagDto {
  id: string;
  name: string;
  videosCount: number;
  viewsCount: number;
  isFeatured: boolean;
}

export type SearchTabType = 'top' | 'videos' | 'users' | 'sounds' | 'hashtags' | 'places';

export interface UnifiedSearchResultDto {
  query: string;
  videos: VideoFeedItemDto[];
  users: UserProfileDto[];
  sounds: SoundDetailDto[];
  hashtags: HashtagDto[];
  places?: PlaceDetailDto[];
}

export type NotificationType =
  | 'LIKE'
  | 'COMMENT'
  | 'FOLLOW'
  | 'MENTION'
  | 'DUET'
  | 'STITCH'
  | 'VIDEO_REPLY'
  | 'DM'
  | 'SYSTEM';

export interface NotificationDto {
  id: string;
  type: NotificationType;
  entityType: string | null;
  entityId: string | null;
  previewText: string | null;
  thumbnailUrl: string | null;
  isRead: boolean;
  actor: {
    id: string;
    username: string;
    displayName: string;
    avatarUrl: string | null;
  } | null;
  createdAt: string;
}
