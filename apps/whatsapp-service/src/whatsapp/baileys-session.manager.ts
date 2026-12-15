import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  createServiceLogger,
  normalizePhoneToE164,
  phoneToWhatsAppJid,
} from '@neira/common';
import type {
  WhatsAppMessageLogDto,
  WhatsAppSessionDto,
  WhatsAppSessionStatus,
} from '@neira/contracts';

export interface BaileysConnectionUpdate {
  connection?: 'open' | 'close' | 'connecting';
  qr?: string;
  lastDisconnect?: { error?: unknown };
}

export interface BaileysSocketLike {
  user?: { id?: string; name?: string };
  ev: {
    on(event: 'creds.update', listener: () => void | Promise<void>): void;
    on(
      event: 'connection.update',
      listener: (update: BaileysConnectionUpdate) => void | Promise<void>,
    ): void;
    removeAllListeners?(event?: string): void;
  };
  onWhatsApp?(...jids: string[]): Promise<Array<{ exists?: boolean; jid?: string }>>;
  sendMessage(
    jid: string,
    content: { text: string },
  ): Promise<{ key?: { id?: string } } | undefined>;
  logout(): Promise<void>;
  end(error?: Error): void;
}

export interface BaileysRuntimeAdapter {
  createSocket(authDir: string): Promise<{
    socket: BaileysSocketLike;
    saveCreds: () => Promise<void>;
    loggedOutCode: number;
  }>;
}

export const BAILEYS_ADAPTER = 'BAILEYS_ADAPTER';

const SESSION_ID_REGEX = /^[a-z0-9-_]{2,48}$/;
const MAX_QR_CYCLES = 5;
const MAX_RECONNECT_ATTEMPTS = 8;
const BASE_RECONNECT_DELAY_MS = 3_000;
const MAX_RECONNECT_DELAY_MS = 60_000;
const CIRCUIT_BREAKER_THRESHOLD = 5;
const CIRCUIT_BREAKER_COOLDOWN_MS = 60_000;
const ON_WHATSAPP_CACHE_TTL_MS = 10 * 60_000;

const createSessionSchema = z.object({
  id: z
    .string()
    .trim()
    .min(2)
    .max(48)
    .regex(/^[a-z0-9-_]+$/, 'Session ID may only contain lowercase letters, digits, - and _'),
  label: z.string().trim().min(2).max(80),
});

const sendMessageSchema = z.object({
  sessionId: z.string().trim().min(1).optional(),
  toPhone: z.string().trim().min(8).max(32),
  text: z.string().trim().min(1).max(4096),
  purpose: z.enum(['OTP', 'NOTIFICATION', 'ADMIN_TEST']).default('NOTIFICATION'),
});

export interface DisconnectClassification {
  status: WhatsAppSessionStatus;
  shouldReconnect: boolean;
  wipeCreds: boolean;
  reason: string;
}

/**
 * Classifies Baileys disconnect HTTP status codes to avoid infinite loops and number bans (`WA-04`).
 */
export function classifyWhatsAppDisconnect(
  statusCode: number | undefined,
  loggedOutCode = 401,
  qrCycles = 0,
): DisconnectClassification {
  if (statusCode === loggedOutCode || statusCode === 401) {
    return { status: 'LOGGED_OUT', shouldReconnect: false, wipeCreds: true, reason: 'loggedOut' };
  }
  if (statusCode === 440) {
    return {
      status: 'DISCONNECTED',
      shouldReconnect: false,
      wipeCreds: false,
      reason: 'connectionReplaced',
    };
  }
  if (statusCode === 403 || statusCode === 405) {
    return {
      status: 'DISCONNECTED',
      shouldReconnect: false,
      wipeCreds: false,
      reason: 'forbiddenOrBanned',
    };
  }
  if (statusCode === 411) {
    return {
      status: 'DISCONNECTED',
      shouldReconnect: false,
      wipeCreds: false,
      reason: 'multideviceMismatch',
    };
  }
  if (statusCode === 500) {
    return {
      status: 'DISCONNECTED',
      shouldReconnect: false,
      wipeCreds: false,
      reason: 'badSession',
    };
  }
  if (statusCode === 408 && qrCycles >= MAX_QR_CYCLES) {
    return {
      status: 'DISCONNECTED',
      shouldReconnect: false,
      wipeCreds: false,
      reason: 'qrTimeoutLimitReached',
    };
  }
  return { status: 'DISCONNECTED', shouldReconnect: true, wipeCreds: false, reason: 'transient' };
}

export function extractPhoneFromWhatsAppJid(jid: string | null | undefined): string | null {
  if (!jid) return null;
  if (jid.endsWith('@lid')) return null; // WhatsApp LID opaque identifier is not an E.164 phone
  const local = jid.split('@')[0]?.split(':')[0] ?? '';
  if (!/^\d{8,15}$/.test(local)) return null;
  return `+${local}`;
}

interface PersistedSessionMeta {
  id: string;
  label: string;
  status: WhatsAppSessionStatus;
  phoneNumber: string | null;
  jid: string | null;
  messagesSentCount: number;
  lastError: string | null;
  lastConnectedAt: string | null;
  updatedAt: string;
}

interface ManagedSessionState extends PersistedSessionMeta {
  qrCodeDataUrl: string | null;
  qrRaw: string | null;
  socket?: BaileysSocketLike;
  socketGeneration: number;
  connectInFlight?: Promise<WhatsAppSessionDto>;
  manualDisconnect?: boolean;
  reconnectTimer?: ReturnType<typeof setTimeout>;
  reconnectAttempts: number;
  qrCycles: number;
  sendQueue: Promise<unknown>;
  lastSentAtMs: number;
  recentSessionSendsMs: number[];
  recentRecipientSendsMs: Map<string, number[]>;
  consecutiveFailures: number;
  circuitOpenUntilMs: number;
}

/**
 * Loads `@whiskeysockets/baileys` dynamically so both CJS and ESM distributions work seamlessly.
 */
async function createDefaultBaileysSocket(authDir: string): Promise<{
  socket: BaileysSocketLike;
  saveCreds: () => Promise<void>;
  loggedOutCode: number;
}> {
  await fs.mkdir(authDir, { recursive: true });
  const dynamicImport = new Function('specifier', 'return import(specifier)') as (
    specifier: string,
  ) => Promise<Record<string, unknown>>;
  const mod = await dynamicImport('@whiskeysockets/baileys');

  const makeWASocket = (mod.default ?? mod.makeWASocket) as (
    cfg: Record<string, unknown>,
  ) => BaileysSocketLike;
  const useMultiFileAuthState = mod.useMultiFileAuthState as (dir: string) => Promise<{
    state: unknown;
    saveCreds: () => Promise<void>;
  }>;
  const fetchLatestBaileysVersion = mod.fetchLatestBaileysVersion as () => Promise<{
    version: [number, number, number];
  }>;
  const DisconnectReason = (mod.DisconnectReason ?? { loggedOut: 401 }) as { loggedOut: number };

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({
    version: [2, 3000, 1025190524] as [number, number, number],
  }));

  const socket = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Neira Platform', 'Chrome', '1.0.0'],
    syncFullHistory: false,
  });

  return {
    socket,
    saveCreds,
    loggedOutCode: DisconnectReason.loggedOut ?? 401,
  };
}

@Injectable()
export class BaileysSessionManager implements OnModuleInit, OnModuleDestroy {
  private readonly logger = createServiceLogger('whatsapp-service');
  private readonly sessions = new Map<string, ManagedSessionState>();
  private readonly messageLogs: WhatsAppMessageLogDto[] = [];
  private readonly onWhatsAppCache = new Map<string, { exists: boolean; expiresAtMs: number }>();
  private readonly inFlightTasks = new Set<Promise<unknown>>();
  private readonly authRootDir: string;
  private readonly adapter: BaileysRuntimeAdapter;
  private readonly maxLogs = 200;
  private readonly persistenceEnabled: boolean;
  private readonly maxPerMin: number;
  private readonly maxPerRecipient10Min: number;
  private readonly minSendIntervalMs: number;
  private isShuttingDown = false;

  constructor(
    @Optional() @Inject(BAILEYS_ADAPTER) customAdapter?: BaileysRuntimeAdapter,
    @Optional()
    options?: { authRootDir?: string; persistenceEnabled?: boolean; minSendIntervalMs?: number },
  ) {
    this.authRootDir =
      options?.authRootDir ??
      process.env.WA_SESSIONS_DIR ??
      path.join(process.cwd(), 'data', 'wa-sessions');
    this.adapter = customAdapter ?? { createSocket: createDefaultBaileysSocket };
    this.persistenceEnabled =
      options?.persistenceEnabled ??
      (process.env.WA_DISABLE_DISK_PERSISTENCE !== 'true' && process.env.NODE_ENV !== 'test');

    this.maxPerMin = Math.max(1, Number(process.env.WA_MAX_PER_MIN ?? 30));
    this.maxPerRecipient10Min = Math.max(1, Number(process.env.WA_MAX_PER_RECIPIENT_10MIN ?? 5));
    this.minSendIntervalMs =
      options?.minSendIntervalMs ??
      (process.env.NODE_ENV === 'test'
        ? 0
        : Math.max(0, Number(process.env.WA_SEND_MIN_INTERVAL_MS ?? 250)));

    const envDefaultId = (process.env.WA_DEFAULT_SESSION_ID ?? 'neira-otp-primary').trim();
    const defaultId = SESSION_ID_REGEX.test(envDefaultId) ? envDefaultId : 'neira-otp-primary';
    this.sessions.set(defaultId, this.createInitialState(defaultId, 'Neira Primary OTP Gateway'));
  }

  async onModuleInit(): Promise<void> {
    await this.restorePersistedState();

    if (process.env.NODE_ENV === 'test' || process.env.WA_DISABLE_AUTO_RECONNECT === 'true') {
      return;
    }

    // Auto-reconnect previously paired sessions that have creds.json on disk (`WA-02`)
    for (const state of this.sessions.values()) {
      if (state.status === 'LOGGED_OUT') continue;
      const credsPath = path.join(this.resolveSessionDir(state.id), 'creds.json');
      if (existsSync(credsPath)) {
        this.logger.info({ sessionId: state.id }, 'Auto-reconnecting persisted WhatsApp session');
        void this.connectSession(state.id).catch((err) => {
          this.logger.warn({ err, sessionId: state.id }, 'Auto-reconnect on boot failed');
        });
      }
    }
  }

  listSessions(): WhatsAppSessionDto[] {
    return Array.from(this.sessions.values()).map((s) => this.toDto(s));
  }

  getSession(sessionId: string): WhatsAppSessionDto {
    const state = this.sessions.get(sessionId);
    if (!state) {
      throw new NotFoundException({
        code: 'WA_SESSION_NOT_FOUND',
        message: `WhatsApp session '${sessionId}' not found`,
      });
    }
    return this.toDto(state);
  }

  createSession(rawBody: unknown): WhatsAppSessionDto {
    const parsed = createSessionSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues.map((i) => i.message).join('; '),
      });
    }
    if (this.sessions.has(parsed.data.id)) {
      throw new ConflictException({
        code: 'WA_SESSION_EXISTS',
        message: `WhatsApp session '${parsed.data.id}' already exists`,
      });
    }

    const created = this.createInitialState(parsed.data.id, parsed.data.label);
    this.sessions.set(created.id, created);
    void this.persistSessionsMeta();
    return this.toDto(created);
  }

  async connectSession(sessionId: string): Promise<WhatsAppSessionDto> {
    const state = this.sessions.get(sessionId);
    if (!state) {
      throw new NotFoundException({
        code: 'WA_SESSION_NOT_FOUND',
        message: `WhatsApp session '${sessionId}' not found`,
      });
    }

    // Per-session connect lock prevents socket leaks on concurrent connect / Refresh QR (`WA-03`)
    if (state.connectInFlight) {
      return state.connectInFlight;
    }

    const task = this.doConnectSession(state).finally(() => {
      if (state.connectInFlight === task) {
        state.connectInFlight = undefined;
      }
    });
    state.connectInFlight = task;
    return task;
  }

  private async doConnectSession(state: ManagedSessionState): Promise<WhatsAppSessionDto> {
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = undefined;
    }

    // Cleanly tear down any live previous socket & detach listeners before spawning a new one (`WA-03`)
    this.teardownSocket(state);

    state.manualDisconnect = false;
    state.status = 'CONNECTING';
    state.lastError = null;
    state.updatedAt = new Date().toISOString();

    const generation = ++state.socketGeneration;
    const authDir = this.resolveSessionDir(state.id);
    const { socket, saveCreds, loggedOutCode } = await this.adapter.createSocket(authDir);

    if (this.isShuttingDown || state.manualDisconnect || state.socketGeneration !== generation) {
      try {
        socket.end();
      } catch {
        // ignore
      }
      return this.toDto(state);
    }

    state.socket = socket;

    // Catch all async errors in event listeners so Node.js 22 never crashes on unhandled rejection (`WA-06`)
    socket.ev.on('creds.update', () => {
      const saveTask = Promise.resolve()
        .then(() => saveCreds())
        .catch((err) => {
          this.logger.error({ err, sessionId: state.id }, 'Baileys creds.update save failed');
        });
      this.trackTask(saveTask);
      return saveTask;
    });

    socket.ev.on('connection.update', (update) => {
      const updateTask = this.handleConnectionUpdate(state, update, loggedOutCode, generation).catch(
        (err) => {
          this.logger.error({ err, sessionId: state.id }, 'Baileys connection.update handler failed');
        },
      );
      this.trackTask(updateTask);
      return updateTask;
    });

    void this.persistSessionsMeta();
    return this.toDto(state);
  }

  async disconnectSession(sessionId: string): Promise<WhatsAppSessionDto> {
    const state = this.sessions.get(sessionId);
    if (!state) {
      throw new NotFoundException({
        code: 'WA_SESSION_NOT_FOUND',
        message: `WhatsApp session '${sessionId}' not found`,
      });
    }
    state.manualDisconnect = true;
    state.socketGeneration += 1;
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = undefined;
    }
    this.teardownSocket(state);
    state.status = 'DISCONNECTED';
    state.qrCodeDataUrl = null;
    state.qrRaw = null;
    state.updatedAt = new Date().toISOString();
    await this.persistSessionsMeta();
    return this.toDto(state);
  }

  async logoutSession(sessionId: string): Promise<WhatsAppSessionDto> {
    const state = this.sessions.get(sessionId);
    if (!state) {
      throw new NotFoundException({
        code: 'WA_SESSION_NOT_FOUND',
        message: `WhatsApp session '${sessionId}' not found`,
      });
    }

    state.manualDisconnect = true;
    state.socketGeneration += 1;
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = undefined;
    }
    try {
      await state.socket?.logout();
    } catch {
      this.teardownSocket(state);
    }

    this.teardownSocket(state);
    state.status = 'LOGGED_OUT';
    state.phoneNumber = null;
    state.jid = null;
    state.qrCodeDataUrl = null;
    state.qrRaw = null;
    state.reconnectAttempts = 0;
    state.qrCycles = 0;
    state.updatedAt = new Date().toISOString();

    const authDir = this.resolveSessionDir(sessionId);
    await fs.rm(authDir, { recursive: true, force: true }).catch(() => undefined);
    await this.persistSessionsMeta();
    return this.toDto(state);
  }

  async deleteSession(sessionId: string): Promise<{ deleted: true; id: string }> {
    const state = this.sessions.get(sessionId);
    if (!state) {
      throw new NotFoundException({
        code: 'WA_SESSION_NOT_FOUND',
        message: `WhatsApp session '${sessionId}' not found`,
      });
    }
    await this.logoutSession(sessionId);
    this.sessions.delete(sessionId);
    await this.persistSessionsMeta();
    return { deleted: true, id: sessionId };
  }

  async sendTextMessage(rawBody: unknown): Promise<WhatsAppMessageLogDto> {
    const parsed = sendMessageSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: parsed.error.issues.map((i) => i.message).join('; '),
      });
    }

    const dto = parsed.data;
    let e164Phone: string;
    let toJid: string;
    try {
      e164Phone = normalizePhoneToE164(dto.toPhone);
      toJid = phoneToWhatsAppJid(e164Phone);
    } catch {
      throw new BadRequestException({
        code: 'INVALID_PHONE_NUMBER',
        message: 'Phone number must be valid E.164 or local mobile format',
      });
    }

    const targetSession = dto.sessionId
      ? this.sessions.get(dto.sessionId)
      : Array.from(this.sessions.values()).find((s) => s.status === 'CONNECTED') ??
        Array.from(this.sessions.values())[0];

    if (!targetSession) {
      throw new ServiceUnavailableException({
        code: 'WA_NO_SESSION',
        message: 'No WhatsApp session is configured',
      });
    }

    // Serialize outbound messages per session with anti-ban rate limits & circuit breaker (`WA-05`)
    const task = targetSession.sendQueue
      .catch(() => undefined)
      .then(() =>
        this.executeSerializedSend(targetSession, {
          e164Phone,
          toJid,
          text: dto.text,
          purpose: dto.purpose,
        }),
      );
    targetSession.sendQueue = task.catch(() => undefined);
    this.trackTask(task);
    return task;
  }

  private async executeSerializedSend(
    targetSession: ManagedSessionState,
    params: {
      e164Phone: string;
      toJid: string;
      text: string;
      purpose: 'OTP' | 'NOTIFICATION' | 'ADMIN_TEST';
    },
  ): Promise<WhatsAppMessageLogDto> {
    const previewText =
      params.purpose === 'OTP' ? '[OTP Verification Code Redacted]' : params.text.slice(0, 140);
    const now = Date.now();

    if (targetSession.circuitOpenUntilMs > now) {
      const waitSec = Math.ceil((targetSession.circuitOpenUntilMs - now) / 1000);
      throw new ServiceUnavailableException({
        code: 'WA_CIRCUIT_OPEN',
        message: `WhatsApp session circuit breaker open after repeated failures; retry in ${waitSec}s`,
      });
    }

    // Enforce global per-session & per-recipient sliding window anti-ban limits
    this.enforceAntiBanLimits(targetSession, params.e164Phone, now);

    if (targetSession.status !== 'CONNECTED' || !targetSession.socket) {
      const failedLog: WhatsAppMessageLogDto = {
        id: randomUUID(),
        sessionId: targetSession.id,
        toPhone: params.e164Phone,
        toJid: params.toJid,
        purpose: params.purpose,
        previewText,
        status: 'FAILED',
        providerMessageId: null,
        errorMessage: `Session '${targetSession.id}' is not connected (${targetSession.status})`,
        createdAt: new Date().toISOString(),
      };
      this.appendLog(failedLog);
      throw new ServiceUnavailableException({
        code: 'WA_SESSION_DISCONNECTED',
        message: failedLog.errorMessage ?? 'WhatsApp session is not connected',
      });
    }

    // Optional cached `onWhatsApp(jid)` existence check to avoid spamming unregistered accounts
    if (typeof targetSession.socket.onWhatsApp === 'function') {
      const exists = await this.checkRecipientOnWhatsApp(targetSession.socket, params.toJid);
      if (!exists) {
        throw new BadRequestException({
          code: 'WA_NUMBER_NOT_REGISTERED',
          message: 'This phone number is not registered on WhatsApp',
        });
      }
    }

    // Anti-ban minimum inter-message spacing delay
    const elapsedSinceLast = Date.now() - targetSession.lastSentAtMs;
    if (this.minSendIntervalMs > 0 && elapsedSinceLast < this.minSendIntervalMs) {
      await new Promise((resolve) => setTimeout(resolve, this.minSendIntervalMs - elapsedSinceLast));
    }

    try {
      const sent = await targetSession.socket.sendMessage(params.toJid, { text: params.text });
      const sentNow = Date.now();
      targetSession.lastSentAtMs = sentNow;
      targetSession.consecutiveFailures = 0;
      targetSession.circuitOpenUntilMs = 0;
      targetSession.recentSessionSendsMs.push(sentNow);
      const perRecip = targetSession.recentRecipientSendsMs.get(params.e164Phone) ?? [];
      perRecip.push(sentNow);
      targetSession.recentRecipientSendsMs.set(params.e164Phone, perRecip);

      targetSession.messagesSentCount += 1;
      targetSession.updatedAt = new Date().toISOString();

      const log: WhatsAppMessageLogDto = {
        id: randomUUID(),
        sessionId: targetSession.id,
        toPhone: params.e164Phone,
        toJid: params.toJid,
        purpose: params.purpose,
        previewText,
        status: 'SENT',
        providerMessageId: sent?.key?.id ?? null,
        errorMessage: null,
        createdAt: new Date().toISOString(),
      };
      this.appendLog(log);
      void this.persistSessionsMeta();
      return log;
    } catch (err) {
      targetSession.consecutiveFailures += 1;
      if (targetSession.consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
        targetSession.circuitOpenUntilMs = Date.now() + CIRCUIT_BREAKER_COOLDOWN_MS;
        this.logger.warn(
          { sessionId: targetSession.id, failures: targetSession.consecutiveFailures },
          'WhatsApp session tripped circuit breaker',
        );
      }

      const errorMessage = err instanceof Error ? err.message : 'Baileys send failed';
      const failedLog: WhatsAppMessageLogDto = {
        id: randomUUID(),
        sessionId: targetSession.id,
        toPhone: params.e164Phone,
        toJid: params.toJid,
        purpose: params.purpose,
        previewText,
        status: 'FAILED',
        providerMessageId: null,
        errorMessage,
        createdAt: new Date().toISOString(),
      };
      this.appendLog(failedLog);
      throw new ServiceUnavailableException({
        code: 'WA_SEND_FAILED',
        message: errorMessage,
      });
    }
  }

  private enforceAntiBanLimits(state: ManagedSessionState, recipientPhone: string, nowMs: number): void {
    const oneMinAgo = nowMs - 60_000;
    state.recentSessionSendsMs = state.recentSessionSendsMs.filter((t) => t > oneMinAgo);
    if (state.recentSessionSendsMs.length >= this.maxPerMin) {
      throw new HttpException(
        {
          code: 'WA_RATE_LIMITED',
          message: `WhatsApp session rate limit reached (${this.maxPerMin}/min)`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const tenMinAgo = nowMs - 10 * 60_000;
    const recipList = (state.recentRecipientSendsMs.get(recipientPhone) ?? []).filter(
      (t) => t > tenMinAgo,
    );
    state.recentRecipientSendsMs.set(recipientPhone, recipList);
    if (recipList.length >= this.maxPerRecipient10Min) {
      throw new HttpException(
        {
          code: 'WA_RECIPIENT_RATE_LIMITED',
          message: `Too many WhatsApp messages to this recipient (${this.maxPerRecipient10Min}/10m)`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async checkRecipientOnWhatsApp(
    socket: BaileysSocketLike,
    jid: string,
  ): Promise<boolean> {
    const now = Date.now();
    const cached = this.onWhatsAppCache.get(jid);
    if (cached && cached.expiresAtMs > now) {
      return cached.exists;
    }

    try {
      const results = await socket.onWhatsApp!(jid);
      const exists = Boolean(results?.[0]?.exists);
      this.onWhatsAppCache.set(jid, { exists, expiresAtMs: now + ON_WHATSAPP_CACHE_TTL_MS });
      return exists;
    } catch {
      // Fail-open on transient lookup errors to avoid false rejections
      return true;
    }
  }

  listLogs(limit = 50): WhatsAppMessageLogDto[] {
    return this.messageLogs.slice(0, Math.min(Math.max(1, limit), this.maxLogs));
  }

  async handleConnectionUpdate(
    state: ManagedSessionState,
    update: BaileysConnectionUpdate,
    loggedOutCode = 401,
    generation?: number,
  ): Promise<void> {
    if (generation !== undefined && state.socketGeneration !== generation) {
      return; // Ignore stale events from a previously replaced socket (`WA-03`)
    }

    if (update.qr) {
      state.qrCycles += 1;
      if (state.qrCycles > MAX_QR_CYCLES) {
        state.lastError = 'QR code expired after max unscanned refresh cycles; click Connect to retry';
        state.status = 'DISCONNECTED';
        state.qrCodeDataUrl = null;
        state.qrRaw = null;
        this.teardownSocket(state);
        state.updatedAt = new Date().toISOString();
        await this.persistSessionsMeta();
        return;
      }
      state.status = 'QR_READY';
      state.qrRaw = update.qr;
      state.qrCodeDataUrl = await QRCode.toDataURL(update.qr, { width: 280, margin: 2 });
      state.updatedAt = new Date().toISOString();
    }

    if (update.connection === 'open') {
      state.status = 'CONNECTED';
      state.qrCodeDataUrl = null;
      state.qrRaw = null;
      state.lastError = null;
      state.reconnectAttempts = 0;
      state.qrCycles = 0;
      state.consecutiveFailures = 0;
      state.circuitOpenUntilMs = 0;
      state.jid = state.socket?.user?.id ?? state.jid;
      state.phoneNumber = extractPhoneFromWhatsAppJid(state.jid) ?? state.phoneNumber;
      state.lastConnectedAt = new Date().toISOString();
      state.updatedAt = state.lastConnectedAt;
      this.logger.info({ sessionId: state.id, jid: state.jid }, 'WhatsApp Baileys session connected');
      await this.persistSessionsMeta();
    } else if (update.connection === 'close') {
      const boomErr = update.lastDisconnect?.error as Boom | Error | undefined;
      const statusCode =
        boomErr && 'output' in boomErr ? (boomErr as Boom).output?.statusCode : undefined;
      const classification = classifyWhatsAppDisconnect(statusCode, loggedOutCode, state.qrCycles);

      this.teardownSocket(state);
      state.qrCodeDataUrl = null;
      state.qrRaw = null;
      state.lastError =
        boomErr instanceof Error
          ? `${boomErr.message} (${classification.reason})`
          : `Connection closed (${classification.reason})`;
      state.status = classification.status;
      state.updatedAt = new Date().toISOString();

      if (classification.wipeCreds) {
        const authDir = this.resolveSessionDir(state.id);
        await fs.rm(authDir, { recursive: true, force: true }).catch(() => undefined);
      } else if (
        classification.shouldReconnect &&
        !state.manualDisconnect &&
        !this.isShuttingDown &&
        process.env.NODE_ENV !== 'test' &&
        state.reconnectAttempts < MAX_RECONNECT_ATTEMPTS
      ) {
        if (state.reconnectTimer) {
          clearTimeout(state.reconnectTimer);
          state.reconnectTimer = undefined;
        }
        const jitterMs = Math.floor(Math.random() * 1500);
        const delayMs =
          Math.min(BASE_RECONNECT_DELAY_MS * 2 ** state.reconnectAttempts, MAX_RECONNECT_DELAY_MS) +
          jitterMs;
        state.reconnectAttempts += 1;
        this.logger.warn(
          { sessionId: state.id, statusCode, attempt: state.reconnectAttempts, delayMs },
          'Scheduling WhatsApp Baileys reconnect with exponential backoff',
        );
        state.reconnectTimer = setTimeout(() => {
          state.reconnectTimer = undefined;
          void this.connectSession(state.id).catch((err) => {
            this.logger.warn({ err, sessionId: state.id }, 'Baileys auto-reconnect failed');
          });
        }, delayMs);
        state.reconnectTimer.unref?.();
      } else if (!classification.shouldReconnect) {
        this.logger.warn(
          { sessionId: state.id, statusCode, reason: classification.reason },
          'WhatsApp session closed with terminal disconnect code; auto-reconnect halted',
        );
      }

      await this.persistSessionsMeta();
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.isShuttingDown = true;
    for (const state of this.sessions.values()) {
      state.manualDisconnect = true;
      if (state.reconnectTimer) {
        clearTimeout(state.reconnectTimer);
        state.reconnectTimer = undefined;
      }
    }

    // Drain in-flight credential saves & message sends before terminating sockets (`WA-10`)
    if (this.inFlightTasks.size > 0) {
      await Promise.race([
        Promise.allSettled(Array.from(this.inFlightTasks)),
        new Promise<void>((resolve) => setTimeout(resolve, 5000)),
      ]);
    }

    for (const state of this.sessions.values()) {
      this.teardownSocket(state);
    }
    await this.persistSessionsMeta();
  }

  private teardownSocket(state: ManagedSessionState): void {
    const sock = state.socket;
    state.socket = undefined;
    if (!sock) return;
    try {
      sock.ev.removeAllListeners?.('creds.update');
      sock.ev.removeAllListeners?.('connection.update');
    } catch {
      // ignore
    }
    try {
      sock.end();
    } catch {
      // ignore
    }
  }

  private resolveSessionDir(sessionId: string): string {
    if (!SESSION_ID_REGEX.test(sessionId)) {
      throw new BadRequestException({ code: 'INVALID_SESSION_ID', message: 'Invalid session ID' });
    }
    return path.join(this.authRootDir, sessionId);
  }

  private createInitialState(id: string, label: string): ManagedSessionState {
    return {
      id,
      label,
      status: 'DISCONNECTED',
      phoneNumber: null,
      jid: null,
      qrCodeDataUrl: null,
      qrRaw: null,
      messagesSentCount: 0,
      lastError: null,
      lastConnectedAt: null,
      updatedAt: new Date().toISOString(),
      socketGeneration: 0,
      reconnectAttempts: 0,
      qrCycles: 0,
      sendQueue: Promise.resolve(),
      lastSentAtMs: 0,
      recentSessionSendsMs: [],
      recentRecipientSendsMs: new Map(),
      consecutiveFailures: 0,
      circuitOpenUntilMs: 0,
    };
  }

  private async restorePersistedState(): Promise<void> {
    if (!this.persistenceEnabled) return;
    try {
      await fs.mkdir(this.authRootDir, { recursive: true });
      const metaPath = path.join(this.authRootDir, 'sessions-meta.json');
      if (existsSync(metaPath)) {
        const raw = await fs.readFile(metaPath, 'utf8');
        const list = JSON.parse(raw) as PersistedSessionMeta[];
        if (Array.isArray(list)) {
          for (const item of list) {
            if (!item?.id || !SESSION_ID_REGEX.test(item.id)) continue;
            const restored = this.createInitialState(item.id, item.label || item.id);
            restored.status = item.status === 'LOGGED_OUT' ? 'LOGGED_OUT' : 'DISCONNECTED';
            restored.phoneNumber = item.phoneNumber ?? null;
            restored.jid = item.jid ?? null;
            restored.messagesSentCount = Number(item.messagesSentCount ?? 0);
            restored.lastError = item.lastError ?? null;
            restored.lastConnectedAt = item.lastConnectedAt ?? null;
            restored.updatedAt = item.updatedAt ?? new Date().toISOString();
            this.sessions.set(restored.id, restored);
          }
        }
      }

      // Recover any credential directories containing creds.json not listed in meta
      const entries = await fs.readdir(this.authRootDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory() || !SESSION_ID_REGEX.test(entry.name)) continue;
        if (this.sessions.has(entry.name)) continue;
        if (existsSync(path.join(this.authRootDir, entry.name, 'creds.json'))) {
          this.sessions.set(entry.name, this.createInitialState(entry.name, entry.name));
        }
      }

      const logsPath = path.join(this.authRootDir, 'message-logs.json');
      if (existsSync(logsPath)) {
        const rawLogs = await fs.readFile(logsPath, 'utf8');
        const parsedLogs = JSON.parse(rawLogs) as WhatsAppMessageLogDto[];
        if (Array.isArray(parsedLogs)) {
          this.messageLogs.splice(0, this.messageLogs.length, ...parsedLogs.slice(0, this.maxLogs));
        }
      }
    } catch (err) {
      this.logger.warn({ err }, 'Failed restoring persisted WhatsApp session state');
    }
  }

  private async persistSessionsMeta(): Promise<void> {
    if (!this.persistenceEnabled) return;
    try {
      await fs.mkdir(this.authRootDir, { recursive: true });
      const payload: PersistedSessionMeta[] = Array.from(this.sessions.values()).map((s) => ({
        id: s.id,
        label: s.label,
        status: s.status,
        phoneNumber: s.phoneNumber,
        jid: s.jid,
        messagesSentCount: s.messagesSentCount,
        lastError: s.lastError,
        lastConnectedAt: s.lastConnectedAt,
        updatedAt: s.updatedAt,
      }));
      const metaPath = path.join(this.authRootDir, 'sessions-meta.json');
      const tmpPath = `${metaPath}.${randomUUID()}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      await fs.rename(tmpPath, metaPath);
    } catch {
      // Ignore transient disk write failures
    }
  }

  private async persistMessageLogs(): Promise<void> {
    if (!this.persistenceEnabled) return;
    try {
      await fs.mkdir(this.authRootDir, { recursive: true });
      const logsPath = path.join(this.authRootDir, 'message-logs.json');
      const tmpPath = `${logsPath}.${randomUUID()}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(this.messageLogs.slice(0, this.maxLogs)), 'utf8');
      await fs.rename(tmpPath, logsPath);
    } catch {
      // Ignore transient disk write failures
    }
  }

  private trackTask<T>(promise: Promise<T>): void {
    const settled = promise.then(
      () => undefined,
      () => undefined,
    );
    this.inFlightTasks.add(settled);
    void settled.finally(() => {
      this.inFlightTasks.delete(settled);
    });
  }

  private appendLog(entry: WhatsAppMessageLogDto): void {
    this.messageLogs.unshift(entry);
    if (this.messageLogs.length > this.maxLogs) {
      this.messageLogs.length = this.maxLogs;
    }
    void this.persistMessageLogs();
  }

  private toDto(s: ManagedSessionState): WhatsAppSessionDto {
    return {
      id: s.id,
      label: s.label,
      status: s.status,
      phoneNumber: s.phoneNumber,
      jid: s.jid,
      qrCodeDataUrl: s.qrCodeDataUrl,
      qrRaw: s.qrRaw,
      messagesSentCount: s.messagesSentCount,
      lastError: s.lastError,
      lastConnectedAt: s.lastConnectedAt,
      updatedAt: s.updatedAt,
    };
  }
}
