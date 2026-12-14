import {
  STITCH_MAX_DURATION_MS,
  STITCH_MIN_DURATION_MS,
  type DuetLayout,
  type RemixType,
} from '@neira/contracts';

export interface ParentVideoRemixInfo {
  id: string;
  status: string;
  visibility: string;
  allowDuet: boolean;
  allowStitch: boolean;
  durationMs: number | null;
}

const VALID_DUET_LAYOUTS: readonly DuetLayout[] = ['SIDE_BY_SIDE', 'TOP_BOTTOM', 'REACT_PIP'];

export function validateRemixRequest(params: {
  remixType: RemixType;
  parentVideo: ParentVideoRemixInfo | null;
  replyCommentId?: string;
  remixMetadata?: Record<string, unknown>;
}): { valid: true } | { valid: false; code: string; message: string } {
  if (params.remixType === 'NONE') {
    return { valid: true };
  }

  if (params.remixType === 'VIDEO_REPLY') {
    if (!params.replyCommentId) {
      return {
        valid: false,
        code: 'REPLY_COMMENT_REQUIRED',
        message: 'replyCommentId is required for VIDEO_REPLY remixes',
      };
    }
    return { valid: true };
  }

  const parent = params.parentVideo;
  if (!parent) {
    return {
      valid: false,
      code: 'PARENT_VIDEO_NOT_FOUND',
      message: 'Parent video must exist for DUET or STITCH remixes',
    };
  }

  if (parent.status !== 'PUBLISHED' || parent.visibility !== 'PUBLIC') {
    return {
      valid: false,
      code: 'PARENT_VIDEO_UNAVAILABLE',
      message: 'Only public published videos can be remixed',
    };
  }

  if (params.remixType === 'DUET') {
    if (!parent.allowDuet) {
      return {
        valid: false,
        code: 'DUET_DISABLED',
        message: 'Creator has disabled Duets on this video',
      };
    }
    const layout = params.remixMetadata?.layout;
    if (layout !== undefined && !VALID_DUET_LAYOUTS.includes(layout as DuetLayout)) {
      return {
        valid: false,
        code: 'INVALID_DUET_LAYOUT',
        message: `Duet layout must be one of: ${VALID_DUET_LAYOUTS.join(', ')}`,
      };
    }
    return { valid: true };
  }

  if (params.remixType === 'STITCH') {
    if (!parent.allowStitch) {
      return {
        valid: false,
        code: 'STITCH_DISABLED',
        message: 'Creator has disabled Stitches on this video',
      };
    }
    const startMs = Number(params.remixMetadata?.stitchStartMs ?? 0);
    const endMs = Number(params.remixMetadata?.stitchEndMs ?? 0);
    const clipLen = endMs - startMs;

    if (
      !Number.isFinite(startMs) ||
      !Number.isFinite(endMs) ||
      startMs < 0 ||
      clipLen < STITCH_MIN_DURATION_MS ||
      clipLen > STITCH_MAX_DURATION_MS
    ) {
      return {
        valid: false,
        code: 'INVALID_STITCH_RANGE',
        message: `Stitch clip length must be between ${STITCH_MIN_DURATION_MS}ms and ${STITCH_MAX_DURATION_MS}ms`,
      };
    }

    if (parent.durationMs && endMs > parent.durationMs) {
      return {
        valid: false,
        code: 'STITCH_EXCEEDS_PARENT',
        message: 'Stitch end time exceeds parent video duration',
      };
    }

    return { valid: true };
  }

  return { valid: true };
}
