export const NEIRA_EVENTS_EXCHANGE = 'neira.events' as const;
export const NEIRA_DLX_EXCHANGE = 'neira.dlx' as const;

export const RABBITMQ_QUEUES = {
  MEDIA_TRANSCODE: 'media.transcode.queue',
  MEDIA_TRANSCODE_DLQ: 'media.transcode.dlq',
  SOCIAL_MEDIA_EVENTS: 'social.media.events',
  SOCIAL_MODERATION_EVENTS: 'social.moderation.events',
  SOCIAL_ENGAGEMENT_EVENTS: 'social.engagement.events',
  SOCIAL_TELEMETRY_EVENTS: 'social.telemetry.events',
  ADMIN_OPS_EVENTS: 'admin.ops.events',
} as const;

export const ROUTING_KEYS = {
  MEDIA_TRANSCODE_REQUESTED: 'media.transcode.requested',
  MEDIA_TRANSCODE_RETRY: 'media.transcode.retry',
  MEDIA_TRANSCODE_STARTED: 'media.transcode.started',
  MEDIA_TRANSCODE_COMPLETED: 'media.transcode.completed',
  MEDIA_TRANSCODE_FAILED: 'media.transcode.failed',
  MODERATION_VIDEO_REMOVED: 'moderation.video.removed',
  MODERATION_VIDEO_SHADOW_RESTRICTED: 'moderation.video.shadow_restricted',
  MODERATION_USER_SUSPENDED: 'moderation.user.suspended',
  MODERATION_SOUND_MUTED: 'moderation.sound.muted',
  ENGAGEMENT_VIDEO_LIKED: 'engagement.video.liked',
  REMIX_CREATED: 'remix.created',
  ANALYTICS_WATCH_RECORDED: 'analytics.watch.recorded',
  REPORT_CREATED: 'report.created',
  DM_MESSAGE_OFFLINE: 'dm.message.offline',
} as const;

export type RoutingKey = (typeof ROUTING_KEYS)[keyof typeof ROUTING_KEYS];

export interface EventEnvelope<TPayload> {
  eventId: string;
  eventVersion: '1.0';
  correlationId: string;
  occurredAt: string;
  payload: TPayload;
}

export interface MediaTranscodeRequestedPayload {
  videoId: string;
  authorId: string;
  rawObjectKey: string;
  extractOriginalSound: boolean;
  originalSoundTitle?: string;
  generateDownloadMp4: boolean;
}

export interface MediaTranscodeStartedPayload {
  videoId: string;
  workerId: string;
  attempt: number;
}

export interface TranscodedProfileInfo {
  name: '360p' | '480p' | '720p' | '1080p';
  width: number;
  height: number;
  bitrateKbps: number;
  playlistKey: string;
}

export interface MediaTranscodeCompletedPayload {
  videoId: string;
  hlsMasterUrl: string;
  mp4FallbackUrl?: string;
  posterUrl: string;
  animatedPreviewUrl: string;
  thumbhash: string;
  durationMs: number;
  width: number;
  height: number;
  profiles: TranscodedProfileInfo[];
  extractedAudio?: {
    audioUrl: string;
    durationMs: number;
    waveformPeaks: number[];
  };
}

export interface MediaTranscodeFailedPayload {
  videoId: string;
  errorCode: string;
  errorMessage: string;
  attempt: number;
  isFatal: boolean;
}

export interface ModerationVideoRemovedPayload {
  videoId: string;
  authorId: string;
  reason: string;
  moderationActionId: string;
  issuedStrike: boolean;
}

export interface ModerationUserSuspendedPayload {
  userId: string;
  status: 'SUSPENDED' | 'BANNED' | 'ACTIVE';
  expiresAt?: string;
  reason: string;
}

export interface ModerationVideoShadowRestrictedPayload {
  videoId: string;
  reason: string;
  moderationActionId: string;
}

export interface ModerationSoundMutedPayload {
  soundId: string;
  muted: boolean;
  reason: string;
  moderationActionId: string;
}
