import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import type {
  ClientBootTokenRequestDto,
  ClientBootTokenResponseDto,
} from '@neira/contracts';
import {
  DEFAULT_BOOT_TOKEN_TTL_SEC,
  MAX_CLOCK_SKEW_SEC,
  buildBootAttestationMessage,
  buildRequestProofMessage,
  hashDeviceFingerprint,
  hashDeviceId,
  hashPublicKeyThumbprint,
  hashUserAgent,
  signClientBootToken,
  verifyClientBootToken,
  verifyEd25519DeviceSignature,
} from '@neira/common';
import { GatewayRedisService } from '../common/redis.service';
import type { VerifiedDeviceAttestation } from './jwt-auth.guard';

const DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;
const ALLOWED_PLATFORMS = new Set(['IOS', 'ANDROID', 'WEB']);
const DEVICE_PK_PIN_TTL_SEC = 60 * 60 * 24 * 30; // 30 days
const NONCE_TTL_SEC = 120; // 2x clock skew window
const MINT_IP_LIMIT_PER_MIN = 15;
const MINT_IP_WINDOW_SEC = 60;

export interface DeviceTokenStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  setNx(key: string, value: string, ttlSec: number): Promise<boolean>;
  del(key: string): Promise<void>;
  incrementRateLimit(key: string, windowSec: number): Promise<{ count: number; ttlSec: number }>;
  atomicReplaceDeviceToken?(params: {
    activeKey: string;
    revokedKeyPrefix: string;
    newRecordJson: string;
    newTtlSec: number;
    nowSec: number;
    maxRevokeTtlSec: number;
  }): Promise<void>;
}

interface ActiveDeviceTokenRecord {
  jti: string;
  publicKeySpkiBase64: string;
  pkThumbprint: string;
  fpHash: string;
  uaHash: string | null;
  platform: 'IOS' | 'ANDROID' | 'WEB';
  appVersion: string;
  issuedAt: number;
  expiresAt: number;
}

/**
 * In-memory DeviceTokenStore strictly for deterministic unit tests.
 * Runtime gateway always uses Redis (`GatewayRedisService`).
 */
export class InMemoryDeviceTokenStore implements DeviceTokenStore {
  private readonly kv = new Map<string, { value: string; expiresAtMs: number }>();
  private readonly counters = new Map<string, { count: number; expiresAtMs: number }>();

  private now(): number {
    return Date.now();
  }

  private pruneKey(key: string): void {
    const entry = this.kv.get(key);
    if (entry && entry.expiresAtMs <= this.now()) {
      this.kv.delete(key);
    }
  }

  async get(key: string): Promise<string | null> {
    this.pruneKey(key);
    return this.kv.get(key)?.value ?? null;
  }

  async set(key: string, value: string, ttlSec: number): Promise<void> {
    this.kv.set(key, { value, expiresAtMs: this.now() + ttlSec * 1000 });
  }

  async setNx(key: string, value: string, ttlSec: number): Promise<boolean> {
    this.pruneKey(key);
    if (this.kv.has(key)) return false;
    this.kv.set(key, { value, expiresAtMs: this.now() + ttlSec * 1000 });
    return true;
  }

  async del(key: string): Promise<void> {
    this.kv.delete(key);
  }

  async incrementRateLimit(
    key: string,
    windowSec: number,
  ): Promise<{ count: number; ttlSec: number }> {
    const now = this.now();
    const current = this.counters.get(key);
    if (!current || current.expiresAtMs <= now) {
      this.counters.set(key, { count: 1, expiresAtMs: now + windowSec * 1000 });
      return { count: 1, ttlSec: windowSec };
    }
    current.count += 1;
    const ttlSec = Math.max(1, Math.ceil((current.expiresAtMs - now) / 1000));
    return { count: current.count, ttlSec };
  }

  async atomicReplaceDeviceToken(params: {
    activeKey: string;
    revokedKeyPrefix: string;
    newRecordJson: string;
    newTtlSec: number;
    nowSec: number;
    maxRevokeTtlSec: number;
  }): Promise<void> {
    this.pruneKey(params.activeKey);
    const existingRaw = this.kv.get(params.activeKey)?.value ?? null;
    if (existingRaw) {
      try {
        const existing = JSON.parse(existingRaw) as ActiveDeviceTokenRecord;
        if (existing.jti) {
          const remainingTtl = Math.max(
            60,
            Math.min(params.maxRevokeTtlSec, existing.expiresAt - params.nowSec + 30),
          );
          this.kv.set(`${params.revokedKeyPrefix}${existing.jti}`, {
            value: '1',
            expiresAtMs: this.now() + remainingTtl * 1000,
          });
        }
      } catch {
        // Ignore malformed legacy record
      }
    }
    this.kv.set(params.activeKey, {
      value: params.newRecordJson,
      expiresAtMs: this.now() + params.newTtlSec * 1000,
    });
  }
}

function validateBootTokenRequest(raw: unknown): ClientBootTokenRequestDto {
  if (!raw || typeof raw !== 'object') {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'Request body must be a valid JSON object',
    });
  }

  const body = raw as Record<string, unknown>;
  const deviceId = typeof body.deviceId === 'string' ? body.deviceId.trim() : '';
  const devicePublicKey =
    typeof body.devicePublicKey === 'string' ? body.devicePublicKey.trim() : '';
  const deviceFingerprint =
    typeof body.deviceFingerprint === 'string' ? body.deviceFingerprint.trim() : '';
  const platform = typeof body.platform === 'string' ? body.platform.trim().toUpperCase() : '';
  const appVersion =
    typeof body.appVersion === 'string' && body.appVersion.trim().length > 0
      ? body.appVersion.trim().slice(0, 32)
      : '1.0.0';
  const timestampSec =
    typeof body.timestampSec === 'number' && Number.isInteger(body.timestampSec)
      ? body.timestampSec
      : NaN;
  const nonce = typeof body.nonce === 'string' ? body.nonce.trim() : '';
  const deviceProofSignature =
    typeof body.deviceProofSignature === 'string' ? body.deviceProofSignature.trim() : '';

  if (!DEVICE_ID_PATTERN.test(deviceId)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'deviceId must be 8-128 URL-safe characters',
    });
  }
  if (devicePublicKey.length < 40 || devicePublicKey.length > 256) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'devicePublicKey must be a valid base64url Ed25519 SPKI DER public key',
    });
  }
  if (deviceFingerprint.length < 4 || deviceFingerprint.length > 256) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'deviceFingerprint must be 4-256 characters',
    });
  }
  if (!ALLOWED_PLATFORMS.has(platform)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'platform must be IOS, ANDROID, or WEB',
    });
  }
  if (!Number.isFinite(timestampSec)) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'timestampSec must be an integer Unix timestamp in seconds',
    });
  }
  if (nonce.length < 12 || nonce.length > 128) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'nonce must be 12-128 characters',
    });
  }
  if (deviceProofSignature.length < 64 || deviceProofSignature.length > 256) {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'deviceProofSignature must be a base64url Ed25519 signature',
    });
  }

  // Validate Ed25519 SPKI DER structure up front
  try {
    hashPublicKeyThumbprint(devicePublicKey);
  } catch {
    throw new BadRequestException({
      code: 'VALIDATION_ERROR',
      message: 'devicePublicKey is not a valid Ed25519 SPKI DER key',
    });
  }

  return {
    deviceId,
    devicePublicKey,
    deviceFingerprint,
    platform: platform as 'IOS' | 'ANDROID' | 'WEB',
    appVersion,
    timestampSec,
    nonce,
    deviceProofSignature,
  };
}

/**
 * Hardened Gateway Device Token Service:
 * - Zero hardcoded secrets (per-device HKDF-SHA256 signing keys derived from runtime master secret)
 * - Strictly 1 Device = 1 Unique Active Token enforced atomically in Redis
 * - Pins each device's Ed25519 public key to block deviceId hijacking
 * - Requires Ed25519 Proof-of-Possession + single-use anti-replay nonce on every request
 */
@Injectable()
export class DeviceTokenService {
  constructor(
    @Inject(GatewayRedisService)
    private readonly store: DeviceTokenStore,
  ) {}

  private activeKey(devHash: string): string {
    return `gw:device:active:${devHash}`;
  }

  private pkPinKey(devHash: string): string {
    return `gw:device:pk:${devHash}`;
  }

  private revokedJtiKey(jti: string): string {
    return `gw:token:revoked:${jti}`;
  }

  private bootNonceKey(devHash: string, nonce: string): string {
    return `gw:nonce:boot:${devHash}:${nonce}`;
  }

  private reqNonceKey(devHash: string, nonce: string): string {
    return `gw:nonce:req:${devHash}:${nonce}`;
  }

  async issueDeviceToken(
    rawBody: unknown,
    context: {
      userAgent?: string;
      ipAddress?: string;
      nowSec?: number;
      masterSecretOverride?: string;
    } = {},
  ): Promise<ClientBootTokenResponseDto> {
    const dto = validateBootTokenRequest(rawBody);
    const nowSec = context.nowSec ?? Math.floor(Date.now() / 1000);

    // 1. Per-IP mint throttle to deter synthetic device farms
    const ipKey = `gw:device:mint-rl:${(context.ipAddress ?? 'unknown').trim()}`;
    const mintRl = await this.store.incrementRateLimit(ipKey, MINT_IP_WINDOW_SEC);
    if (mintRl.count > MINT_IP_LIMIT_PER_MIN) {
      throw new HttpException(
        {
          code: 'DEVICE_MINT_RATE_LIMITED',
          message: `Too many device token requests. Retry after ${mintRl.ttlSec}s.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // 2. Enforce tight clock skew window (±60s)
    if (Math.abs(nowSec - dto.timestampSec) > MAX_CLOCK_SKEW_SEC) {
      throw new ForbiddenException({
        code: 'CLIENT_CLOCK_SKEW',
        message: 'Device clock is out of sync. Please enable automatic time and relaunch.',
      });
    }

    const devHash = hashDeviceId(dto.deviceId);
    const pkThumbprint = hashPublicKeyThumbprint(dto.devicePublicKey);

    // 3. Verify Ed25519 boot attestation signature BEFORE consuming nonce
    const bootMsg = buildBootAttestationMessage({
      deviceId: dto.deviceId,
      timestampSec: dto.timestampSec,
      nonce: dto.nonce,
    });
    const validSig = verifyEd25519DeviceSignature({
      publicKeySpkiBase64: dto.devicePublicKey,
      message: bootMsg,
      signatureBase64: dto.deviceProofSignature,
    });
    if (!validSig) {
      throw new ForbiddenException({
        code: 'DEVICE_ATTESTATION_INVALID',
        message: 'Device cryptographic attestation signature is invalid.',
      });
    }

    // 4. Pin device Ed25519 public key (blocks hijacking an existing deviceId with another key)
    const pinnedPk = await this.store.get(this.pkPinKey(devHash));
    if (pinnedPk && pinnedPk !== dto.devicePublicKey) {
      throw new ForbiddenException({
        code: 'DEVICE_KEY_MISMATCH',
        message: 'Device identity key mismatch detected. Re-install or clear device registration.',
      });
    }

    // 5. Reject replayed boot attestation nonces
    const nonceClaimed = await this.store.setNx(
      this.bootNonceKey(devHash, dto.nonce),
      '1',
      NONCE_TTL_SEC,
    );
    if (!nonceClaimed) {
      throw new ForbiddenException({
        code: 'REPLAY_ATTACK_DETECTED',
        message: 'Duplicate attestation nonce detected.',
      });
    }

    // Refresh/establish device public key pin (30 days sliding TTL)
    await this.store.set(this.pkPinKey(devHash), dto.devicePublicKey, DEVICE_PK_PIN_TTL_SEC);

    // 6. Mint brand-new unique ngw_v2 token with per-device HKDF key and 192-bit random JTI
    const signed = signClientBootToken(
      {
        deviceId: dto.deviceId,
        devicePublicKey: dto.devicePublicKey,
        deviceFingerprint: dto.deviceFingerprint,
        platform: dto.platform,
        appVersion: dto.appVersion,
        userAgent: context.userAgent,
        expiresInSec: DEFAULT_BOOT_TOKEN_TTL_SEC,
      },
      context.masterSecretOverride,
    );

    const activeRecord: ActiveDeviceTokenRecord = {
      jti: signed.tokenId,
      publicKeySpkiBase64: dto.devicePublicKey,
      pkThumbprint,
      fpHash: hashDeviceFingerprint(dto.deviceFingerprint),
      uaHash: hashUserAgent(context.userAgent),
      platform: dto.platform,
      appVersion: dto.appVersion ?? '1.0.0',
      issuedAt: signed.payload.iat,
      expiresAt: signed.payload.exp,
    };

    const newRecordJson = JSON.stringify(activeRecord);

    // 7. Strictly enforce 1 Device = 1 Active Unique Token atomically via Redis Lua (`GW-22`)
    if (typeof this.store.atomicReplaceDeviceToken === 'function') {
      await this.store.atomicReplaceDeviceToken({
        activeKey: this.activeKey(devHash),
        revokedKeyPrefix: 'gw:token:revoked:',
        newRecordJson,
        newTtlSec: signed.expiresInSec,
        nowSec,
        maxRevokeTtlSec: DEFAULT_BOOT_TOKEN_TTL_SEC,
      });
    } else {
      const existingRaw = await this.store.get(this.activeKey(devHash));
      if (existingRaw) {
        try {
          const existing = JSON.parse(existingRaw) as ActiveDeviceTokenRecord;
          if (existing.jti) {
            const remainingTtl = Math.max(
              60,
              Math.min(DEFAULT_BOOT_TOKEN_TTL_SEC, existing.expiresAt - nowSec + 30),
            );
            await this.store.set(this.revokedJtiKey(existing.jti), '1', remainingTtl);
          }
        } catch {
          // Malformed legacy entry will be cleanly overwritten below
        }
      }
      await this.store.set(this.activeKey(devHash), newRecordJson, signed.expiresInSec);
    }

    return {
      clientToken: signed.token,
      tokenId: signed.tokenId,
      deviceHash: signed.deviceHash,
      expiresInSec: signed.expiresInSec,
      issuedAt: signed.issuedAt,
    };
  }

  async verifyRequestAttestation(params: {
    token?: string;
    deviceId?: string;
    timestampHeader?: string;
    nonce?: string;
    signature?: string;
    method: string;
    path: string;
    userAgent?: string;
    nowSec?: number;
    masterSecretOverride?: string;
  }): Promise<VerifiedDeviceAttestation> {
    const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);

    const deviceId = params.deviceId?.trim();
    const nonce = params.nonce?.trim();
    const signature = params.signature?.trim();
    const timestampSec = params.timestampHeader ? Number(params.timestampHeader.trim()) : NaN;

    if (!params.token) {
      throw new ForbiddenException({
        code: 'CLIENT_BOOT_TOKEN_REQUIRED',
        message: 'Valid device gateway token is required. Restart the app to refresh.',
      });
    }

    if (
      !deviceId ||
      !nonce ||
      !signature ||
      !Number.isInteger(timestampSec) ||
      nonce.length < 12 ||
      nonce.length > 128
    ) {
      throw new ForbiddenException({
        code: 'DEVICE_POP_HEADERS_REQUIRED',
        message:
          'Device proof-of-possession headers (device ID, timestamp, nonce, signature) are required.',
      });
    }

    // 1. Validate clock skew (±60s)
    if (Math.abs(nowSec - timestampSec) > MAX_CLOCK_SKEW_SEC) {
      throw new ForbiddenException({
        code: 'CLIENT_CLOCK_SKEW',
        message: 'Request timestamp outside allowed window.',
      });
    }

    // 2. Cryptographically verify per-device HKDF-signed ngw_v2 token
    let payload;
    try {
      payload = verifyClientBootToken(params.token, {
        expectedDeviceId: deviceId,
        expectedUserAgent: params.userAgent,
        nowSec,
        masterSecretOverride: params.masterSecretOverride,
      });
    } catch (err) {
      throw new ForbiddenException({
        code: 'CLIENT_BOOT_TOKEN_INVALID',
        message:
          err instanceof Error
            ? `Device gateway token rejected (${err.message}). Please relaunch the app.`
            : 'Device gateway token rejected.',
      });
    }

    // 3. Reject explicitly revoked/superseded tokens
    const isRevoked = await this.store.get(this.revokedJtiKey(payload.jti));
    if (isRevoked === '1') {
      throw new ForbiddenException({
        code: 'DEVICE_TOKEN_SUPERSEDED',
        message: 'This device token was superseded or revoked. Refresh your session.',
      });
    }

    // 4. Verify strictly 1 active unique token for this device in Redis
    const activeRaw = await this.store.get(this.activeKey(payload.dev));
    if (!activeRaw) {
      throw new ForbiddenException({
        code: 'DEVICE_TOKEN_NOT_ACTIVE',
        message: 'No active gateway token found for this device. Please re-authenticate.',
      });
    }

    let active: ActiveDeviceTokenRecord;
    try {
      active = JSON.parse(activeRaw) as ActiveDeviceTokenRecord;
    } catch {
      throw new ForbiddenException({
        code: 'DEVICE_TOKEN_NOT_ACTIVE',
        message: 'Corrupted device token record. Please relaunch the app.',
      });
    }

    if (active.jti !== payload.jti || active.pkThumbprint !== payload.pk) {
      throw new ForbiddenException({
        code: 'DEVICE_TOKEN_SUPERSEDED',
        message: 'Device token is no longer the active token for this device.',
      });
    }

    // 5. Verify Ed25519 per-request Proof-of-Possession signature against pinned public key
    const reqMsg = buildRequestProofMessage({
      method: params.method,
      path: params.path,
      timestampSec,
      nonce,
      tokenId: payload.jti,
    });
    const validPop = verifyEd25519DeviceSignature({
      publicKeySpkiBase64: active.publicKeySpkiBase64,
      message: reqMsg,
      signatureBase64: signature,
    });
    if (!validPop) {
      throw new ForbiddenException({
        code: 'DEVICE_POP_SIGNATURE_INVALID',
        message: 'Device request proof-of-possession signature is invalid.',
      });
    }

    // 6. Lock single-use request nonce to prevent replay attacks
    const nonceFresh = await this.store.setNx(
      this.reqNonceKey(payload.dev, nonce),
      '1',
      NONCE_TTL_SEC,
    );
    if (!nonceFresh) {
      throw new ForbiddenException({
        code: 'REPLAY_ATTACK_DETECTED',
        message: 'Replayed signed request detected and blocked.',
      });
    }

    return {
      deviceId,
      deviceHash: payload.dev,
      tokenId: payload.jti,
      platform: payload.platform,
    };
  }

  async revokeDeviceToken(deviceId: string): Promise<{ revoked: boolean; tokenId?: string }> {
    const devHash = hashDeviceId(deviceId);
    const activeRaw = await this.store.get(this.activeKey(devHash));
    if (!activeRaw) {
      return { revoked: false };
    }

    let revokedTokenId: string | undefined;
    try {
      const active = JSON.parse(activeRaw) as ActiveDeviceTokenRecord;
      if (active.jti) {
        revokedTokenId = active.jti;
        await this.store.set(this.revokedJtiKey(active.jti), '1', DEFAULT_BOOT_TOKEN_TTL_SEC);
      }
    } catch {
      // Ignore parse error; still delete active key
    }

    await this.store.del(this.activeKey(devHash));
    return { revoked: true, tokenId: revokedTokenId };
  }
}
