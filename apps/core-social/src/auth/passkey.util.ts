import { createHash, createPublicKey, timingSafeEqual, verify } from 'node:crypto';

export interface ParsedClientData {
  type: string;
  challenge: string;
  origin?: string;
}

export interface ParsedAuthenticatorData {
  rpIdHash: Buffer;
  flags: number;
  userPresent: boolean;
  userVerified: boolean;
  signCount: number;
}

export function decodeBase64Flexible(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad === 0 ? normalized : normalized + '='.repeat(4 - pad);
  return Buffer.from(padded, 'base64');
}

export function parseAndVerifyClientData(
  clientDataJsonBase64: string,
  expectedType: 'webauthn.create' | 'webauthn.get',
  expectedChallenge: string,
): ParsedClientData {
  let parsed: ParsedClientData;
  try {
    const raw = decodeBase64Flexible(clientDataJsonBase64).toString('utf8');
    parsed = JSON.parse(raw) as ParsedClientData;
  } catch {
    throw new Error('PASSKEY_INVALID_CLIENT_DATA');
  }

  if (parsed.type !== expectedType) {
    throw new Error('PASSKEY_TYPE_MISMATCH');
  }

  const a = Buffer.from(parsed.challenge ?? '', 'utf8');
  const b = Buffer.from(expectedChallenge, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('PASSKEY_CHALLENGE_MISMATCH');
  }

  return parsed;
}

export function parseAuthenticatorData(authenticatorDataBase64: string): ParsedAuthenticatorData {
  const buf = decodeBase64Flexible(authenticatorDataBase64);
  if (buf.length < 37) {
    throw new Error('PASSKEY_INVALID_AUTH_DATA');
  }
  const rpIdHash = buf.subarray(0, 32);
  const flags = buf[32];
  const signCount = buf.readUInt32BE(33);

  return {
    rpIdHash,
    flags,
    userPresent: (flags & 0x01) !== 0,
    userVerified: (flags & 0x04) !== 0,
    signCount,
  };
}

export function assertValidEcPublicKeySpki(publicKeySpkiBase64: string): number {
  const der = decodeBase64Flexible(publicKeySpkiBase64);
  const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
  if (key.asymmetricKeyType === 'ec') return -7; // COSE ES256
  if (key.asymmetricKeyType === 'ed25519') return -8; // COSE EdDSA
  throw new Error('PASSKEY_UNSUPPORTED_KEY_TYPE');
}

/**
 * Verifies a WebAuthn / FIDO2 assertion signature over `authenticatorData || SHA-256(clientDataJSON)`.
 * Supports COSE -7 (ECDSA P-256 DER or IEEE-P1363) and COSE -8 (Ed25519).
 */
export function verifyPasskeyAssertionSignature(params: {
  publicKeySpkiBase64: string;
  authenticatorDataBase64: string;
  clientDataJsonBase64: string;
  signatureBase64: string;
}): boolean {
  const keyDer = decodeBase64Flexible(params.publicKeySpkiBase64);
  const publicKey = createPublicKey({ key: keyDer, format: 'der', type: 'spki' });
  const authData = decodeBase64Flexible(params.authenticatorDataBase64);
  const clientDataRaw = decodeBase64Flexible(params.clientDataJsonBase64);
  const clientDataHash = createHash('sha256').update(clientDataRaw).digest();
  const signedPayload = Buffer.concat([authData, clientDataHash]);
  const signature = decodeBase64Flexible(params.signatureBase64);

  if (publicKey.asymmetricKeyType === 'ed25519') {
    return verify(null, signedPayload, publicKey, signature);
  }

  if (verify('sha256', signedPayload, publicKey, signature)) {
    return true;
  }

  // Fallback for raw 64-byte IEEE-P1363 signatures from mobile keystores
  if (signature.length === 64) {
    return verify(
      'sha256',
      signedPayload,
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      signature,
    );
  }
  return false;
}
