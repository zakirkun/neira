import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import { BadRequestException, Injectable } from '@nestjs/common';
import { resolveRequiredSecret } from '@neira/common';
import type {
  CaptchaChallengeResponseDto,
  CaptchaPurpose,
  CaptchaVerifyResponseDto,
} from '@neira/contracts';
import { RedisService } from '../common/redis.service';

interface StoredCaptchaChallenge {
  answerHash: string;
  purpose: CaptchaPurpose;
  attempts: number;
}

interface CaptchaTokenPayload {
  jti: string;
  purpose: CaptchaPurpose;
  verified: true;
  exp: number;
}

const CAPTCHA_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Excludes 0/O/1/I
const CAPTCHA_LENGTH = 5;
const CAPTCHA_TTL_SEC = 180; // 3 minutes
const CAPTCHA_TOKEN_TTL_SEC = 300; // 5 minutes
const CAPTCHA_MAX_ATTEMPTS = 3;

// Crisp 5x7 pixel bitmap font for self-hosted pure-TS PNG CAPTCHA rendering
const BITMAP_FONT: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/**
 * Pure-Node RGBA PNG generator for distorted anti-bot CAPTCHA images.
 * Uses Banda Neira palette (#0B1117 obsidian canvas, #0EA5A4 ocean teal & #E07A5F coral glyphs).
 */
export function renderCaptchaPngDataUrl(code: string): string {
  const width = 180;
  const height = 64;
  const rgba = Buffer.alloc(width * height * 4);

  const setPixel = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const idx = (y * width + x) * 4;
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = 255;
  };

  // Fill dark obsidian background with subtle diagonal gradient
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const shade = Math.floor(((x + y) / (width + height)) * 14);
      setPixel(x, y, 11 + shade, 17 + shade, 23 + shade);
    }
  }

  // Background noise speckles
  for (let i = 0; i < 160; i++) {
    const nx = randomInt(0, width);
    const ny = randomInt(0, height);
    const teal = i % 2 === 0;
    setPixel(nx, ny, teal ? 24 : 75, teal ? 95 : 55, teal ? 98 : 65);
  }

  // Draw 5 distorted characters with jitter and shear
  const palette: Array<[number, number, number]> = [
    [14, 165, 164], // Ocean Teal
    [241, 245, 249], // Warm Sand
    [224, 122, 95], // Spice Coral
    [56, 189, 248], // Sea Sky
  ];

  const startX = 16;
  const slotWidth = 30;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i].toUpperCase();
    const glyph = BITMAP_FONT[ch] ?? BITMAP_FONT.A;
    const [r, g, b] = palette[i % palette.length];
    const scale = 3;
    const jitterY = randomInt(10, 26);
    const shearDir = i % 2 === 0 ? 1 : -1;

    for (let gy = 0; gy < glyph.length; gy++) {
      const row = glyph[gy];
      const shearX = Math.round(((gy - 3) * shearDir) * 0.8);
      for (let gx = 0; gx < row.length; gx++) {
        if (row[gx] !== '1') continue;
        const bx = startX + i * slotWidth + gx * scale + shearX;
        const by = jitterY + gy * scale;
        for (let dy = 0; dy < scale; dy++) {
          for (let dx = 0; dx < scale; dx++) {
            setPixel(bx + dx, by + dy, r, g, b);
          }
        }
      }
    }
  }

  // Crossing distractor lines to thwart naive OCR
  for (let l = 0; l < 4; l++) {
    const y0 = randomInt(8, height - 8);
    const y1 = randomInt(8, height - 8);
    for (let x = 4; x < width - 4; x++) {
      const t = x / width;
      const y = Math.round(y0 + (y1 - y0) * t + Math.sin(x * 0.08 + l) * 3);
      setPixel(x, y, 42, 74, 88);
    }
  }

  // Encode raw scanlines (filter type 0 per row)
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', deflateSync(raw, { level: 6 })),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);

  return `data:image/png;base64,${png.toString('base64')}`;
}

function getCaptchaSecret(): string {
  return resolveRequiredSecret(['CAPTCHA_SIGNING_SECRET'], {
    devFallback: 'dev_neira_captcha_secret_replace_in_production_32chars',
    minLength: 32,
    label: 'CAPTCHA_SIGNING_SECRET',
  });
}

function hashCaptchaAnswer(challengeId: string, answer: string): string {
  const normalized = answer.trim().toUpperCase();
  return createHash('sha256').update(`neira:captcha:${challengeId}:${normalized}`).digest('hex');
}

export function signCaptchaToken(
  purpose: CaptchaPurpose,
  expiresInSec = CAPTCHA_TOKEN_TTL_SEC,
  secret = getCaptchaSecret(),
): string {
  const payload: CaptchaTokenPayload = {
    jti: randomBytes(12).toString('base64url'),
    purpose,
    verified: true,
    exp: Math.floor(Date.now() / 1000) + expiresInSec,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyCaptchaTokenSignature(
  token: string,
  expectedPurpose: CaptchaPurpose,
  secret = getCaptchaSecret(),
  nowSec = Math.floor(Date.now() / 1000),
): CaptchaTokenPayload {
  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) {
    throw new Error('CAPTCHA_TOKEN_MALFORMED');
  }
  const encoded = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Error('CAPTCHA_TOKEN_INVALID');
  }

  const parsed = JSON.parse(
    Buffer.from(encoded, 'base64url').toString('utf8'),
  ) as CaptchaTokenPayload;

  if (!parsed.verified || parsed.exp <= nowSec) {
    throw new Error('CAPTCHA_TOKEN_EXPIRED');
  }
  if (parsed.purpose !== expectedPurpose) {
    throw new Error('CAPTCHA_PURPOSE_MISMATCH');
  }
  return parsed;
}

@Injectable()
export class CaptchaService {
  constructor(private readonly redis: RedisService) {}

  async createChallenge(
    purpose: CaptchaPurpose,
    codeGenerator?: () => string,
  ): Promise<CaptchaChallengeResponseDto> {
    const challengeId = randomUUID();
    const code = codeGenerator
      ? codeGenerator().trim().toUpperCase()
      : Array.from(
          { length: CAPTCHA_LENGTH },
          () => CAPTCHA_ALPHABET[randomInt(0, CAPTCHA_ALPHABET.length)],
        ).join('');

    const record: StoredCaptchaChallenge = {
      answerHash: hashCaptchaAnswer(challengeId, code),
      purpose,
      attempts: 0,
    };

    await this.redis.set(this.challengeKey(challengeId), JSON.stringify(record), CAPTCHA_TTL_SEC);

    return {
      challengeId,
      purpose,
      imageDataUrl: renderCaptchaPngDataUrl(code),
      prompt: 'Enter the 5 characters shown in the security image',
      expiresInSec: CAPTCHA_TTL_SEC,
    };
  }

  async verifyChallenge(
    challengeId: string,
    answer: string,
    expectedPurpose?: CaptchaPurpose,
  ): Promise<CaptchaVerifyResponseDto> {
    const key = this.challengeKey(challengeId);
    const raw = await this.redis.get(key);
    if (!raw) {
      throw new BadRequestException({
        code: 'CAPTCHA_EXPIRED',
        message: 'Security challenge expired or already used. Please refresh CAPTCHA.',
      });
    }

    const record = JSON.parse(raw) as StoredCaptchaChallenge;
    if (expectedPurpose && record.purpose !== expectedPurpose) {
      throw new BadRequestException({
        code: 'CAPTCHA_PURPOSE_MISMATCH',
        message: 'Security challenge does not match this action.',
      });
    }

    const expected = Buffer.from(record.answerHash, 'utf8');
    const provided = Buffer.from(hashCaptchaAnswer(challengeId, answer), 'utf8');

    if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
      const nextAttempts = record.attempts + 1;
      if (nextAttempts >= CAPTCHA_MAX_ATTEMPTS) {
        await this.redis.del(key);
        throw new BadRequestException({
          code: 'CAPTCHA_MAX_ATTEMPTS',
          message: 'Too many wrong CAPTCHA answers. Please refresh for a new code.',
        });
      }
      const remainingTtl =
        typeof this.redis.ttl === 'function' ? await this.redis.ttl(key).catch(() => -1) : -1;
      await this.redis.set(
        key,
        JSON.stringify({ ...record, attempts: nextAttempts }),
        remainingTtl > 0 ? remainingTtl : CAPTCHA_TTL_SEC,
      );
      throw new BadRequestException({
        code: 'CAPTCHA_INVALID',
        message: 'Incorrect security code. Please try again.',
      });
    }

    // Single-use challenge: delete immediately on success
    await this.redis.del(key);
    const captchaToken = signCaptchaToken(record.purpose, CAPTCHA_TOKEN_TTL_SEC);

    return {
      verified: true,
      captchaToken,
      purpose: record.purpose,
      expiresInSec: CAPTCHA_TOKEN_TTL_SEC,
    };
  }

  /**
   * Enforces CAPTCHA validation on Register, Login, and Forgot Password endpoints.
   * Accepts either a pre-verified single-use `captchaToken` OR inline `captchaChallengeId` + `captchaAnswer`.
   */
  async assertValid(
    purpose: CaptchaPurpose,
    input: {
      captchaToken?: string;
      captchaChallengeId?: string;
      captchaAnswer?: string;
    },
  ): Promise<void> {
    if (
      process.env.DISABLE_CAPTCHA_FOR_TESTS === 'true' &&
      process.env.NODE_ENV !== 'production'
    ) {
      return;
    }

    if (input.captchaToken) {
      let payload: CaptchaTokenPayload;
      try {
        payload = verifyCaptchaTokenSignature(input.captchaToken, purpose);
      } catch (err) {
        throw new BadRequestException({
          code: 'CAPTCHA_TOKEN_INVALID',
          message:
            err instanceof Error
              ? `Security verification failed (${err.message}). Please complete the CAPTCHA again.`
              : 'Security verification failed',
        });
      }

      const usedKey = `captcha:used:${payload.jti}`;
      const remaining = Math.max(payload.exp - Math.floor(Date.now() / 1000), 10);
      if (typeof this.redis.setNx === 'function') {
        const claimed = await this.redis.setNx(usedKey, '1', remaining);
        if (!claimed) {
          throw new BadRequestException({
            code: 'CAPTCHA_REPLAYED',
            message: 'Security verification already used. Please solve a fresh CAPTCHA.',
          });
        }
      } else {
        const alreadyUsed = await this.redis.get(usedKey);
        if (alreadyUsed) {
          throw new BadRequestException({
            code: 'CAPTCHA_REPLAYED',
            message: 'Security verification already used. Please solve a fresh CAPTCHA.',
          });
        }
        await this.redis.set(usedKey, '1', remaining);
      }
      return;
    }

    if (input.captchaChallengeId && input.captchaAnswer) {
      await this.verifyChallenge(input.captchaChallengeId, input.captchaAnswer, purpose);
      return;
    }

    throw new BadRequestException({
      code: 'CAPTCHA_REQUIRED',
      message: 'Please complete the security CAPTCHA verification to continue.',
    });
  }

  private challengeKey(id: string): string {
    return `captcha:challenge:${id}`;
  }
}
