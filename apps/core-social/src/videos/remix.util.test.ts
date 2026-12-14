import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRemixRequest, type ParentVideoRemixInfo } from './remix.util';

const publicParent: ParentVideoRemixInfo = {
  id: 'vid-parent',
  status: 'PUBLISHED',
  visibility: 'PUBLIC',
  allowDuet: true,
  allowStitch: true,
  durationMs: 15000,
};

test('validateRemixRequest allows valid Duet & Stitch and enforces 1s-5s stitch bounds', () => {
  const duetOk = validateRemixRequest({
    remixType: 'DUET',
    parentVideo: publicParent,
    remixMetadata: { layout: 'SIDE_BY_SIDE' },
  });
  assert.equal(duetOk.valid, true);

  const stitchOk = validateRemixRequest({
    remixType: 'STITCH',
    parentVideo: publicParent,
    remixMetadata: { stitchStartMs: 1000, stitchEndMs: 5000 },
  });
  assert.equal(stitchOk.valid, true);

  const stitchTooLong = validateRemixRequest({
    remixType: 'STITCH',
    parentVideo: publicParent,
    remixMetadata: { stitchStartMs: 0, stitchEndMs: 7000 },
  });
  assert.equal(stitchTooLong.valid, false);
  if (!stitchTooLong.valid) assert.equal(stitchTooLong.code, 'INVALID_STITCH_RANGE');
});

test('validateRemixRequest blocks disabled Duet and requires replyCommentId for VIDEO_REPLY', () => {
  const disabled = validateRemixRequest({
    remixType: 'DUET',
    parentVideo: { ...publicParent, allowDuet: false },
  });
  assert.equal(disabled.valid, false);
  if (!disabled.valid) assert.equal(disabled.code, 'DUET_DISABLED');

  const missingComment = validateRemixRequest({
    remixType: 'VIDEO_REPLY',
    parentVideo: null,
  });
  assert.equal(missingComment.valid, false);
  if (!missingComment.valid) assert.equal(missingComment.code, 'REPLY_COMMENT_REQUIRED');
});
