import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAuthorDiversityGuard,
  decodeFeedCursor,
  encodeFeedCursor,
  scoreFeedCandidate,
} from './feed-ranker';

test('feed cursor encodes and decodes safely with fallback on malformed input', () => {
  const encoded = encodeFeedCursor({ offset: 20, seedTimestamp: 1700000000000 });
  const decoded = decodeFeedCursor(encoded);
  assert.deepEqual(decoded, { offset: 20, seedTimestamp: 1700000000000 });

  const fallback = decodeFeedCursor('!!!invalid-cursor!!!');
  assert.equal(fallback.offset, 0);
});

test('scoreFeedCandidate favors fresher high-engagement videos over stale low-engagement ones', () => {
  const now = Date.UTC(2026, 11, 14, 12, 0, 0);
  const freshViral = scoreFeedCandidate(
    {
      id: 'v1',
      authorId: 'a1',
      soundId: null,
      viewsCount: 1000,
      likesCount: 250,
      commentsCount: 40,
      bookmarksCount: 30,
      sharesCount: 25,
      publishedAt: new Date(now - 2 * 3600 * 1000),
    },
    now,
  );

  const staleQuiet = scoreFeedCandidate(
    {
      id: 'v2',
      authorId: 'a2',
      soundId: null,
      viewsCount: 1000,
      likesCount: 5,
      commentsCount: 0,
      bookmarksCount: 0,
      sharesCount: 0,
      publishedAt: new Date(now - 96 * 3600 * 1000),
    },
    now,
  );

  assert.ok(freshViral > staleQuiet * 10);
});

test('applyAuthorDiversityGuard prevents consecutive items by the same author or sound', () => {
  const input = [
    { id: '1', authorId: 'alice', soundId: 's1' },
    { id: '2', authorId: 'alice', soundId: 's2' },
    { id: '3', authorId: 'bob', soundId: 's1' },
    { id: '4', authorId: 'charlie', soundId: 's3' },
  ];
  const diversified = applyAuthorDiversityGuard(input);
  assert.equal(diversified[0].id, '1');
  assert.equal(diversified[1].id, '4'); // avoids both alice AND sound s1!
  assert.equal(diversified.length, 4);
});
