export interface FeedCursorPayload {
  offset: number;
  seedTimestamp: number;
}

export interface RankableVideoCandidate {
  id: string;
  authorId: string;
  soundId: string | null;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  bookmarksCount: number;
  sharesCount: number;
  publishedAt: Date;
  affinityBoost?: number;
}

export function encodeFeedCursor(cursor: FeedCursorPayload): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

export function decodeFeedCursor(raw: string | undefined): FeedCursorPayload {
  if (!raw) {
    return { offset: 0, seedTimestamp: Date.now() };
  }
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<FeedCursorPayload>;
    const offset = typeof parsed.offset === 'number' && parsed.offset >= 0 ? Math.floor(parsed.offset) : 0;
    const seedTimestamp =
      typeof parsed.seedTimestamp === 'number' && parsed.seedTimestamp > 0
        ? parsed.seedTimestamp
        : Date.now();
    return { offset, seedTimestamp };
  } catch {
    return { offset: 0, seedTimestamp: Date.now() };
  }
}

/**
 * v1 Hybrid For-You heuristic ranker:
 * Combines engagement velocity, affinity match, and exponential recency decay.
 */
export function scoreFeedCandidate(
  candidate: RankableVideoCandidate,
  nowMs = Date.now(),
): number {
  const weightedEngagement =
    candidate.likesCount * 2 +
    candidate.commentsCount * 4 +
    candidate.bookmarksCount * 5 +
    candidate.sharesCount * 6;

  // Laplacified denominator so brand-new uploads still get discovery exposure
  const velocity = (weightedEngagement + 10) / Math.max(candidate.viewsCount + 25, 25);

  const ageHours = Math.max(0, (nowMs - candidate.publishedAt.getTime()) / (1000 * 60 * 60));
  const recencyDecay = Math.exp(-ageHours / 48); // 48-hour half-life curve
  const affinity = 1 + Math.max(0, candidate.affinityBoost ?? 0);

  return Number((velocity * recencyDecay * affinity * 100).toFixed(4));
}

/**
 * Diversity guardrail: avoids placing two consecutive items from the same author or
 * reusing the same sound back-to-back when an alternative candidate exists later in the window (`CS-22`).
 */
export function applyAuthorDiversityGuard<
  T extends { authorId: string; soundId?: string | null },
>(items: readonly T[]): T[] {
  const remaining = [...items];
  const ordered: T[] = [];

  while (remaining.length > 0) {
    const prev = ordered.length > 0 ? ordered[ordered.length - 1] : null;
    const lastAuthor = prev?.authorId ?? null;
    const lastSound = prev?.soundId ?? null;

    let chosenIdx = remaining.findIndex(
      (item) =>
        item.authorId !== lastAuthor && (!lastSound || !item.soundId || item.soundId !== lastSound),
    );
    if (chosenIdx < 0) {
      chosenIdx = remaining.findIndex((item) => item.authorId !== lastAuthor);
    }
    if (chosenIdx < 0) {
      chosenIdx = 0;
    }

    ordered.push(remaining.splice(chosenIdx, 1)[0]);
  }

  return ordered;
}
