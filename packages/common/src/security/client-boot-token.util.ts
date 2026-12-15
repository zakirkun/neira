import {
  createHash,
  createHmac,
  createPublicKey,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
  verify,
} from 'node:crypto';

export const CLIENT_BOOT_TOKEN_HEADER = 'x-neira-client-token';
export const CLIENT_DEVICE_ID_HEADER = 'x-neira-device-id';
export const CLIENT_TIMESTAMP_HEADER = 'x-neira-timestamp';
export const CLIENT_NONCE_HEADER = 'x-neira-nonce';
export const CLIENT_SIGNATURE_HEADER = 'x-neira-device-sig';

export const TOKEN_VERSION_PREFIX = 'ngw_v2';
export const DEFAULT_BOOT_TOKEN_TTL_SEC = 900; // 15 minutes
export const MAX_CLOCK_SKEW_SEC = 60;

export interface ClientBootTokenPayload {
  v: 2;
  jti: string; // 192-bit unique token ID (strictly 1 active per device)
  dev: string; // SHA-256 hash of deviceId (raw ID never embedded)
  pk: string; // SHA-256 thumbprint of device Ed25519 SPKI public key
  fp: string; // SHA-256 hash of device hardware/OS fingerprint
  platform: 'IOS' | 'ANDROID' | 'WEB';
  appVersion: string;
  uaHash: string | null;
  iat: number;
  exp: number;
}

// Runtime-generated ephemeral 256-bit key used ONLY in local dev/test when env var is omitted.
// Zero secrets are ever hardcoded in source code; production fails fast if env var is missing.
let ephemeralRuntimeKey: Buffer | null = null;

export function resolveGatewayTokenMasterKey(overrideSecret?: string): Buffer {
  const configured =
    overrideSecret ??
    process.env.GATEWAY_TOKEN_SECRET ??
    process.env.CLIENT_BOOT_TOKEN_SECRET;

  if (configured && configured.trim().length >= 32) {
    return createHash('sha256').update(configured.trim(), 'utf8').digest();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      'FATAL_SECURITY_CONFIG: GATEWAY_TOKEN_SECRET (min 32 chars) must be configured in production',
    );
  }

  if (!ephemeralRuntimeKey) {
    ephemeralRuntimeKey = randomBytes(32);
  }
  return ephemeralRuntimeKey;
}

/**
 * Derives a unique 256-bit HMAC signing key isolated to a specific device via HKDF-SHA256.
 */
export function derivePerDeviceSigningKey(masterKey: Buffer, deviceHash: string): Buffer {
  const derived = hkdfSync(
    'sha256',
    masterKey,
    Buffer.from(deviceHash, 'utf8'),
    Buffer.from('neira:gateway:device-token:v2', 'utf8'),
    32,
  );
  return Buffer.from(derived);
}

export function decodeBase64UrlFlexible(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4;
  const padded = pad === 0 ? normalized : normalized + '='.repeat(4 - pad);
  return Buffer.from(padded, 'base64');
}

export function hashDeviceId(deviceId: string): string {
  const clean = deviceId.trim();
  if (clean.length < 8 || clean.length > 128) {
    throw new Error('INVALID_DEVICE_ID');
  }
  return createHash('sha256').update(`neira:device:${clean}`, 'utf8').digest('hex');
}

export function hashPublicKeyThumbprint(publicKeySpkiBase64: string): string {
  const der = decodeBase64UrlFlexible(publicKeySpkiBase64);
  const key = createPublicKey({ key: der, format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('INVALID_DEVICE_PUBLIC_KEY_TYPE');
  }
  return createHash('sha256').update(der).digest('hex').slice(0, 32);
}

export function hashDeviceFingerprint(fingerprint: string): string {
  const clean = fingerprint.trim();
  if (!clean) throw new Error('INVALID_DEVICE_FINGERPRINT');
  return createHash('sha256').update(`neira:fp:${clean}`, 'utf8').digest('hex').slice(0, 32);
}

export function hashUserAgent(userAgent?: string): string | null {
  const clean = userAgent?.trim();
  if (!clean) return null;
  return createHash('sha256').update(clean.toLowerCase(), 'utf8').digest('hex').slice(0, 16);
}

export function buildBootAttestationMessage(params: {
  deviceId: string;
  timestampSec: number;
  nonce: string;
}): Buffer {
  return Buffer.from(
    `neira:boot:${params.deviceId.trim()}:${params.timestampSec}:${params.nonce.trim()}`,
    'utf8',
  );
}

export function buildRequestProofMessage(params: {
  method: string;
  path: string;
  timestampSec: number;
  nonce: string;
  tokenId: string;
}): Buffer {
  const cleanPath = (params.path.split('?')[0] ?? '/').trim();
  return Buffer.from(
    `neira:req:${params.method.toUpperCase()}:${cleanPath}:${params.timestampSec}:${params.nonce.trim()}:${params.tokenId}`,
    'utf8',
  );
}

export function verifyEd25519DeviceSignature(params: {
  publicKeySpkiBase64: string;
  message: Buffer;
  signatureBase64: string;
}): boolean {
  try {
    const keyDer = decodeBase64UrlFlexible(params.publicKeySpkiBase64);
    const pubKey = createPublicKey({ key: keyDer, format: 'der', type: 'spki' });
    if (pubKey.asymmetricKeyType !== 'ed25519') return false;
    const sig = decodeBase64UrlFlexible(params.signatureBase64);
    if (sig.length !== 64) return false;
    return verify(null, params.message, pubKey, sig);
  } catch {
    return false;
  }
}

export function signClientBootToken(
  input: {
    deviceId: string;
    devicePublicKey: string;
    deviceFingerprint: string;
    platform: 'IOS' | 'ANDROID' | 'WEB';
    appVersion?: string;
    userAgent?: string;
    expiresInSec?: number;
  },
  masterSecretOverride?: string,
): {
  token: string;
  tokenId: string;
  deviceHash: string;
  expiresInSec: number;
  issuedAt: string;
  payload: ClientBootTokenPayload;
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresInSec = input.expiresInSec ?? DEFAULT_BOOT_TOKEN_TTL_SEC;
  const deviceHash = hashDeviceId(input.deviceId);
  const pkThumbprint = hashPublicKeyThumbprint(input.devicePublicKey);
  const fpHash = hashDeviceFingerprint(input.deviceFingerprint);
  const tokenId = randomBytes(24).toString('base64url'); // 192-bit collision-proof unique JTI

  const payload: ClientBootTokenPayload = {
    v: 2,
    jti: tokenId,
    dev: deviceHash,
    pk: pkThumbprint,
    fp: fpHash,
    platform: input.platform,
    appVersion: (input.appVersion ?? '1.0.0').trim().slice(0, 32),
    uaHash: hashUserAgent(input.userAgent),
    iat: nowSec,
    exp: nowSec + expiresInSec,
  };

  const masterKey = resolveGatewayTokenMasterKey(masterSecretOverride);
  const deviceKey = derivePerDeviceSigningKey(masterKey, deviceHash);
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${TOKEN_VERSION_PREFIX}.${encoded}`;
  const sig = createHmac('sha256', deviceKey).update(signingInput).digest('base64url');

  return {
    token: `${signingInput}.${sig}`,
    tokenId,
    deviceHash,
    expiresInSec,
    issuedAt: new Date(nowSec * 1000).toISOString(),
    payload,
  };
}

export function verifyClientBootToken(
  token: string,
  options?: {
    expectedDeviceId?: string;
    expectedUserAgent?: string;
    masterSecretOverride?: string;
    nowSec?: number;
  },
): ClientBootTokenPayload {
  const nowSec = options?.nowSec ?? Math.floor(Date.now() / 1000);
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION_PREFIX) {
    throw new Error('CLIENT_TOKEN_MALFORMED');
  }

  const [prefix, encoded, providedSig] = parts;
  let parsed: ClientBootTokenPayload;
  try {
    parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as ClientBootTokenPayload;
  } catch {
    throw new Error('CLIENT_TOKEN_MALFORMED');
  }

  if (parsed.v !== 2 || !parsed.dev || !parsed.jti || !parsed.pk) {
    throw new Error('CLIENT_TOKEN_MALFORMED');
  }

  const masterKey = resolveGatewayTokenMasterKey(options?.masterSecretOverride);
  const deviceKey = derivePerDeviceSigningKey(masterKey, parsed.dev);
  const expectedSig = createHmac('sha256', deviceKey)
    .update(`${prefix}.${encoded}`)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('CLIENT_TOKEN_INVALID_SIGNATURE');
  }

  if (typeof parsed.exp !== 'number' || !Number.isFinite(parsed.exp) || parsed.exp <= nowSec) {
    throw new Error('CLIENT_TOKEN_EXPIRED');
  }

  if (options?.expectedDeviceId) {
    const expectedDevHash = hashDeviceId(options.expectedDeviceId);
    const da = Buffer.from(parsed.dev, 'utf8');
    const db = Buffer.from(expectedDevHash, 'utf8');
    if (da.length !== db.length || !timingSafeEqual(da, db)) {
      throw new Error('CLIENT_TOKEN_DEVICE_MISMATCH');
    }
  }

  if (parsed.uaHash) {
    const actualUaHash = hashUserAgent(options?.expectedUserAgent);
    if (!actualUaHash) {
      throw new Error('CLIENT_TOKEN_UA_MISMATCH');
    }
    const ua = Buffer.from(parsed.uaHash, 'utf8');
    const ub = Buffer.from(actualUaHash, 'utf8');
    if (ua.length !== ub.length || !timingSafeEqual(ua, ub)) {
      throw new Error('CLIENT_TOKEN_UA_MISMATCH');
    }
  }

  return parsed;
}
