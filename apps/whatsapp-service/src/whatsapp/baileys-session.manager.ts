import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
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
  };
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

interface ManagedSessionState {
  id: string;
  label: string;
  status: WhatsAppSessionStatus;
  phoneNumber: string | null;
  jid: string | null;
  qrCodeDataUrl: string | null;
  qrRaw: string | null;
  messagesSentCount: number;
  lastError: string | null;
  lastConnectedAt: string | null;
  updatedAt: string;
  socket?: BaileysSocketLike;
  manualDisconnect?: boolean;
  reconnectTimer?: ReturnType<typeof setTimeout>;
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
    version: [2, 3000, 1015901307] as [number, number, number],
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
export class BaileysSessionManager implements OnModuleDestroy {
  private readonly logger = createServiceLogger('whatsapp-service');
  private readonly sessions = new Map<string, ManagedSessionState>();
  private readonly messageLogs: WhatsAppMessageLogDto[] = [];
  private readonly authRootDir: string;
  private readonly adapter: BaileysRuntimeAdapter;
  private readonly maxLogs = 200;

  constructor(@Optional() @Inject(BAILEYS_ADAPTER) customAdapter?: BaileysRuntimeAdapter) {
    this.authRootDir =
      process.env.WA_SESSIONS_DIR ?? path.join(process.cwd(), 'data', 'wa-sessions');
    this.adapter = customAdapter ?? { createSocket: createDefaultBaileysSocket };

    const defaultId = process.env.WA_DEFAULT_SESSION_ID ?? 'neira-otp-primary';
    this.sessions.set(defaultId, {
      id: defaultId,
      label: 'Neira Primary OTP Gateway',
      status: 'DISCONNECTED',
      phoneNumber: null,
      jid: null,
      qrCodeDataUrl: null,
      qrRaw: null,
      messagesSentCount: 0,
      lastError: null,
      lastConnectedAt: null,
      updatedAt: new Date().toISOString(),
    });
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

    const created: ManagedSessionState = {
      id: parsed.data.id,
      label: parsed.data.label,
      status: 'DISCONNECTED',
      phoneNumber: null,
      jid: null,
      qrCodeDataUrl: null,
      qrRaw: null,
      messagesSentCount: 0,
      lastError: null,
      lastConnectedAt: null,
      updatedAt: new Date().toISOString(),
    };
    this.sessions.set(created.id, created);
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

    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = undefined;
    }

    state.manualDisconnect = false;
    state.status = 'CONNECTING';
    state.lastError = null;
    state.updatedAt = new Date().toISOString();

    const authDir = path.join(this.authRootDir, sessionId);
    const { socket, saveCreds, loggedOutCode } = await this.adapter.createSocket(authDir);
    state.socket = socket;

    socket.ev.on('creds.update', () => {
      void saveCreds();
    });

    socket.ev.on('connection.update', async (update) => {
      await this.handleConnectionUpdate(state, update, loggedOutCode);
    });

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
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = undefined;
    }
    state.socket?.end();
    state.socket = undefined;
    state.status = 'DISCONNECTED';
    state.qrCodeDataUrl = null;
    state.qrRaw = null;
    state.updatedAt = new Date().toISOString();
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
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = undefined;
    }
    try {
      await state.socket?.logout();
    } catch {
      state.socket?.end();
    }

    state.socket = undefined;
    state.status = 'LOGGED_OUT';
    state.phoneNumber = null;
    state.jid = null;
    state.qrCodeDataUrl = null;
    state.qrRaw = null;
    state.updatedAt = new Date().toISOString();

    const authDir = path.join(this.authRootDir, sessionId);
    await fs.rm(authDir, { recursive: true, force: true }).catch(() => undefined);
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

    const previewText =
      dto.purpose === 'OTP' ? '[OTP Verification Code Redacted]' : dto.text.slice(0, 140);

    if (targetSession.status !== 'CONNECTED' || !targetSession.socket) {
      const failedLog: WhatsAppMessageLogDto = {
        id: randomUUID(),
        sessionId: targetSession.id,
        toPhone: e164Phone,
        toJid,
        purpose: dto.purpose,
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

    try {
      const sent = await targetSession.socket.sendMessage(toJid, { text: dto.text });
      targetSession.messagesSentCount += 1;
      targetSession.updatedAt = new Date().toISOString();

      const log: WhatsAppMessageLogDto = {
        id: randomUUID(),
        sessionId: targetSession.id,
        toPhone: e164Phone,
        toJid,
        purpose: dto.purpose,
        previewText,
        status: 'SENT',
        providerMessageId: sent?.key?.id ?? null,
        errorMessage: null,
        createdAt: new Date().toISOString(),
      };
      this.appendLog(log);
      return log;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Baileys send failed';
      const failedLog: WhatsAppMessageLogDto = {
        id: randomUUID(),
        sessionId: targetSession.id,
        toPhone: e164Phone,
        toJid,
        purpose: dto.purpose,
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

  listLogs(limit = 50): WhatsAppMessageLogDto[] {
    return this.messageLogs.slice(0, Math.min(Math.max(1, limit), this.maxLogs));
  }

  async handleConnectionUpdate(
    state: ManagedSessionState,
    update: BaileysConnectionUpdate,
    loggedOutCode = 401,
  ): Promise<void> {
    if (update.qr) {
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
      state.jid = state.socket?.user?.id ?? state.jid;
      state.phoneNumber = state.jid ? `+${state.jid.split(':')[0].split('@')[0]}` : state.phoneNumber;
      state.lastConnectedAt = new Date().toISOString();
      state.updatedAt = state.lastConnectedAt;
      this.logger.info({ sessionId: state.id, jid: state.jid }, 'WhatsApp Baileys session connected');
    } else if (update.connection === 'close') {
      const boomErr = update.lastDisconnect?.error as Boom | Error | undefined;
      const statusCode =
        boomErr && 'output' in boomErr ? (boomErr as Boom).output?.statusCode : undefined;
      const isLoggedOut = statusCode === loggedOutCode;

      state.socket = undefined;
      state.qrCodeDataUrl = null;
      state.qrRaw = null;
      state.lastError = boomErr instanceof Error ? boomErr.message : 'Connection closed';
      state.status = isLoggedOut ? 'LOGGED_OUT' : 'DISCONNECTED';
      state.updatedAt = new Date().toISOString();

      if (isLoggedOut) {
        const authDir = path.join(this.authRootDir, state.id);
        await fs.rm(authDir, { recursive: true, force: true }).catch(() => undefined);
      } else if (!state.manualDisconnect && process.env.NODE_ENV !== 'test') {
        state.reconnectTimer = setTimeout(() => {
          void this.connectSession(state.id).catch((err) => {
            this.logger.warn({ err, sessionId: state.id }, 'Baileys auto-reconnect failed');
          });
        }, 5000);
        state.reconnectTimer.unref?.();
      }
    }
  }

  onModuleDestroy(): void {
    for (const state of this.sessions.values()) {
      state.manualDisconnect = true;
      if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
      state.socket?.end();
    }
  }

  private appendLog(entry: WhatsAppMessageLogDto): void {
    this.messageLogs.unshift(entry);
    if (this.messageLogs.length > this.maxLogs) {
      this.messageLogs.length = this.maxLogs;
    }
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
