import test from 'node:test';
import assert from 'node:assert/strict';
import {
  signGoogleSignupToken,
  verifyGoogleIdToken,
  verifyGoogleSignupToken,
} from './google-auth.util';

test('verifyGoogleIdToken validates verified Google response and checks audience', async () => {
  const mockFetch = (async () =>
    ({
      ok: true,
      json: async () => ({
        sub: 'google-sub-123',
        email: 'Banda@Example.com',
        email_verified: 'true',
        name: 'Banda Explorer',
        picture: 'https://lh3.googleusercontent.com/avatar',
        aud: 'neira-android-client-id',
        exp: String(Math.floor(Date.now() / 1000) + 300),
      }),
    }) as Response) as unknown as typeof fetch;

  const identity = await verifyGoogleIdToken(
    'mock_google_id_token_with_sufficient_length',
    mockFetch,
    ['neira-android-client-id'],
  );
  assert.equal(identity.googleId, 'google-sub-123');
  assert.equal(identity.email, 'banda@example.com');

  await assert.rejects(
    () =>
      verifyGoogleIdToken(
        'mock_google_id_token_with_sufficient_length',
        mockFetch,
        ['wrong-client-id'],
      ),
    /GOOGLE_AUDIENCE_MISMATCH/,
  );

  const signupToken = signGoogleSignupToken(identity, 600, 'test-secret-32chars-minimum-value');
  const decoded = verifyGoogleSignupToken(signupToken, 'test-secret-32chars-minimum-value');
  assert.equal(decoded.googleId, 'google-sub-123');

  // Empty GOOGLE_CLIENT_IDS must fail closed (never skip aud check)
  await assert.rejects(
    () => verifyGoogleIdToken('mock_google_id_token_with_sufficient_length', mockFetch, []),
    /GOOGLE_CLIENT_IDS_NOT_CONFIGURED/,
  );
});
