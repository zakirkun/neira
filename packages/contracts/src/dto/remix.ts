export type DuetLayout = 'SIDE_BY_SIDE' | 'TOP_BOTTOM' | 'REACT_PIP';

export interface DuetRemixMetadata {
  layout: DuetLayout;
}

export interface StitchRemixMetadata {
  stitchStartMs: number;
  stitchEndMs: number;
}

export interface VideoReplyMetadata {
  replyCommentId: string;
  commentAuthorUsername?: string;
  commentExcerpt?: string;
}

export const STITCH_MIN_DURATION_MS = 1000;
export const STITCH_MAX_DURATION_MS = 5000;
