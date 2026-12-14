const HASHTAG_REGEX = /#([\p{L}\p{N}_]{2,50})/gu;

/**
 * Extracts unique, lowercase, normalized hashtag names (without `#`) from a caption.
 */
export function extractHashtags(caption: string | null | undefined, maxTags = 15): string[] {
  if (!caption) return [];
  const seen = new Set<string>();
  const result: string[] = [];

  for (const match of caption.matchAll(HASHTAG_REGEX)) {
    const normalized = match[1].toLowerCase();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
      if (result.length >= maxTags) break;
    }
  }

  return result;
}

/**
 * Computes interest affinity delta for a watched video's hashtags.
 * Strong positive signal for completion/loops; mild negative signal for fast skips (<1.5s).
 */
export function computeInterestAffinityDelta(input: {
  completionRatio: number;
  didLoop?: boolean;
  didSkipFast?: boolean;
}): number {
  if (input.didSkipFast) return -0.15;
  const clamped = Math.min(Math.max(input.completionRatio, 0), 2);
  let delta = clamped >= 0.8 ? 0.35 : clamped >= 0.4 ? 0.15 : 0.02;
  if (input.didLoop) {
    delta += 0.25;
  }
  return Number(delta.toFixed(3));
}
