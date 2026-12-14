import test from 'node:test';
import assert from 'node:assert/strict';
import { computeInterestAffinityDelta, extractHashtags } from './hashtag-parser.util';

test('extractHashtags parses deduplicated lowercase tags and ignores single-char tags', () => {
  const tags = extractHashtags(
    'Sunset over #BandaNeira and #maluku #bandaneira #a #Spice_Islands_2026!',
  );
  assert.deepEqual(tags, ['bandaneira', 'maluku', 'spice_islands_2026']);
});

test('computeInterestAffinityDelta rewards loops/completions and penalizes fast skips', () => {
  const looped = computeInterestAffinityDelta({ completionRatio: 1.0, didLoop: true });
  const partial = computeInterestAffinityDelta({ completionRatio: 0.5, didLoop: false });
  const skipped = computeInterestAffinityDelta({ completionRatio: 0.05, didSkipFast: true });

  assert.equal(looped, 0.6);
  assert.equal(partial, 0.15);
  assert.equal(skipped, -0.15);
});
