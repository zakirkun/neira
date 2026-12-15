import test from 'node:test';
import assert from 'node:assert/strict';
import { signMediaUploadTicket, verifyMediaUploadTicket } from './media-ticket.util';

test('signMediaUploadTicket and verifyMediaUploadTicket validate payload and reject tampering or expiry', () => {
  const secret = 'test-signing-secret-32-chars-minimum';
  const token = signMediaUploadTicket(
    {
      videoId: 'vid-1',
      authorId: 'usr-1',
      rawObjectKey: 'raw/usr-1/vid-1/source.mp4',
      contentType: 'video/mp4',
      maxBytes: 1024 * 1024,
    },
    600,
    secret,
  );

  const verified = verifyMediaUploadTicket(token, secret);
  assert.equal(verified.videoId, 'vid-1');
  assert.equal(verified.rawObjectKey, 'raw/usr-1/vid-1/source.mp4');
  assert.ok(verified.jti.startsWith('mut_'));

  const token2 = signMediaUploadTicket(
    {
      videoId: 'vid-1',
      authorId: 'usr-1',
      rawObjectKey: 'raw/usr-1/vid-1/source.mp4',
      contentType: 'video/mp4',
      maxBytes: 1024 * 1024,
    },
    600,
    secret,
  );
  assert.notEqual(verifyMediaUploadTicket(token2, secret).jti, verified.jti);

  // Tampered signature must fail
  assert.throws(() => verifyMediaUploadTicket(`${token}x`, secret), /INVALID_TICKET_SIGNATURE/);

  // Expired ticket must fail
  assert.throws(
    () => verifyMediaUploadTicket(token, secret, verified.exp + 1),
    /TICKET_EXPIRED/,
  );
});
