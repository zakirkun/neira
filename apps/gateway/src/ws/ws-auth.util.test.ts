import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { extractWsToken, userRoomName, verifyWsAccessToken } from './ws-auth.util';

test('extractWsToken supports Socket.IO auth payload and Bearer header', () => {
  assert.equal(extractWsToken({ auth: { token: 'tok-1' } }), 'tok-1');
  assert.equal(extractWsToken({ auth: { token: 'Bearer tok-2' } }), 'tok-2');
  assert.equal(extractWsToken({ headers: { authorization: 'Bearer tok-3' } }), 'tok-3');
  assert.equal(extractWsToken({}), null);
});

test('verifyWsAccessToken validates JWT and formats user rooms deterministically', () => {
  const secret = 'test-ws-secret-32-chars-minimum!';
  const token = jwt.sign({ sub: 'usr-42', username: 'neira_user', jti: 'j-42' }, secret, {
    expiresIn: 60,
  });

  const payload = verifyWsAccessToken(token, secret);
  assert.equal(payload.sub, 'usr-42');
  assert.equal(userRoomName(payload.sub), 'user:usr-42');
  assert.throws(() => verifyWsAccessToken('invalid.jwt.token', secret));
});
