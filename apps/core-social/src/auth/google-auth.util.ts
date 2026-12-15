import { createHmac, timingSafeEqual } from 'node:crypto';
import { resolveRequiredSecret } from '@neira/common';

export interface VerifiedGoogleIdentity {
  googleId: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}

export interface GoogleSignupTokenPayload extends VerifiedGoogleIdentity {
  exp: number;
}

function getGoogleSignupSecret(): string {
  return resolveRequiredSecret(['GOOGLE_SIGNUP_SECRET', 'JWT_ACCESS_SECRET'], {
    devFallback: 'dev_neira_access_secret_replace_in_production_32chars',
    minLength: 32,
    label: 'GOOGLE_SIGNUP_SECRET',
  });
}

export function getAllowedGoogleClientIds(): string[] {
  return (process.env.GOOGLE_CLIENT_IDS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Verifies a Google OAuth ID Token via Google's `tokeninfo` endpoint.
 */
export async function verifyGoogleIdToken(
  idToken: string,
  fetchFn: typeof fetch = fetch,
  allowedClientIds = getAllowedGoogleClientIds(),
): Promise<VerifiedGoogleIdentity> {
  if (!idToken || idToken.trim().length < 20) {
    throw new Error('INVALID_GOOGLE_ID_TOKEN');
  }

  if (allowedClientIds.length === 0) {
    throw new Error('GOOGLE_CLIENT_IDS_NOT_CONFIGURED');
  }

  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  const res = await fetchFn(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) {
    throw new Error('GOOGLE_TOKEN_REJECTED');
  }

  const payload = (await res.json()) as {
    sub?: string;
    email?: string;
    email_verified?: string | boolean;
    name?: string;
    picture?: string;
    aud?: string;
    iss?: string;
    exp?: string;
  };

  if (!payload.sub || !payload.email) {
    throw new Error('GOOGLE_TOKEN_INCOMPLETE');
  }
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  if (!emailVerified) {
    throw new Error('GOOGLE_EMAIL_UNVERIFIED');
  }

  if (
    payload.iss &&
    payload.iss !== 'accounts.google.com' &&
    payload.iss !== 'https://accounts.google.com'
  ) {
    throw new Error('GOOGLE_ISSUER_MISMATCH');
  }

  if (!payload.aud || !allowedClientIds.includes(payload.aud)) {
    throw new Error('GOOGLE_AUDIENCE_MISMATCH');
  }

  if (payload.exp && Number(payload.exp) <= Math.floor(Date.now() / 1000)) {
    throw new Error('GOOGLE_TOKEN_EXPIRED');
  }

  return {
    googleId: payload.sub,
    email: payload.email.toLowerCase(),
    displayName: payload.name?.trim() || payload.email.split('@')[0],
    avatarUrl: payload.picture ?? null,
  };
}

export function signGoogleSignupToken(
  identity: VerifiedGoogleIdentity,
  expiresInSec = 1200,
  secret = getGoogleSignupSecret(),
): string {
  const full: GoogleSignupTokenPayload = {
    ...identity,
    exp: Math.floor(Date.now() / 1000) + expiresInSec,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyGoogleSignupToken(
  token: string,
  secret = getGoogleSignupSecret(),
  nowSec = Math.floor(Date.now() / 1000),
): GoogleSignupTokenPayload {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) throw new Error('INVALID_GOOGLE_SIGNUP_TOKEN');

  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('INVALID_GOOGLE_SIGNUP_SIGNATURE');
  }

  const parsed = JSON.parse(
    Buffer.from(encoded, 'base64url').toString('utf8'),
  ) as GoogleSignupTokenPayload;
  if (!parsed.googleId || parsed.exp <= nowSec) {
    throw new Error('GOOGLE_SIGNUP_TOKEN_EXPIRED');
  }
  return parsed;
}
