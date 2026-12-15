import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BadRequestException, HttpException, ServiceUnavailableException } from '@nestjs/common';
import {
  BaileysSessionManager,
  classifyWhatsAppDisconnect,
  extractPhoneFromWhatsAppJid,
  type BaileysConnectionUpdate,
  type BaileysSocketLike,
} from './baileys-session.manager';

function createMockBaileysAdapter() {
  let connectionHandler: ((u: BaileysConnectionUpdate) => void | Promise<void>) | undefined;
  const sentMessages: Array<{ jid: string; text: string }> = [];
  let loggedOut = false;

  const mockSocket: BaileysSocketLike = {
    user: { id: '6281234567890:1@s.whatsapp.net', name: 'Neira Bot' },
    ev: {
      on(
        event: 'creds.update' | 'connection.update',
        listener: (update: BaileysConnectionUpdate) => void | Promise<void>,
      ) {
        if (event === 'connection.update') {
          connectionHandler = listener;
        }
      },
    },
    async sendMessage(jid: string, content: { text: string }) {
      sentMessages.push({ jid, text: content.text });
      return { key: { id: `wamid_${sentMessages.length}` } };
    },
    async logout() {
      loggedOut = true;
    },
    end() {
      // noop
    },
  };

  return {
    adapter: {
      async createSocket() {
        return {
          socket: mockSocket,
          saveCreds: async () => undefined,
          loggedOutCode: 401,
        };
      },
    },
    emitConnectionUpdate: (u: BaileysConnectionUpdate) => connectionHandler?.(u),
    sentMessages,
    wasLoggedOut: () => loggedOut,
  };
}

test('BaileysSessionManager transitions DISCONNECTED -> QR_READY -> CONNECTED and sends redacted OTP logs', async () => {
  const mock = createMockBaileysAdapter();
  const manager = new BaileysSessionManager(mock.adapter);

  const session = manager.createSession({ id: 'neira-wa-test', label: 'Test WA Gateway' });
  assert.equal(session.status, 'DISCONNECTED');

  // Cannot send before connected
  await assert.rejects(
    () =>
      manager.sendTextMessage({
        sessionId: 'neira-wa-test',
        toPhone: '0812-3456-7890',
        text: 'Code 123456',
        purpose: 'OTP',
      }),
    ServiceUnavailableException,
  );

  await manager.connectSession('neira-wa-test');

  // Emit QR event -> generates Data URL for Admin Panel
  await mock.emitConnectionUpdate({ qr: '2@mock-baileys-qr-payload' });
  const qrSession = manager.getSession('neira-wa-test');
  assert.equal(qrSession.status, 'QR_READY');
  assert.ok(qrSession.qrCodeDataUrl?.startsWith('data:image/png;base64,'));

  // Emit open -> clears QR and records phone number
  await mock.emitConnectionUpdate({ connection: 'open' });
  const openSession = manager.getSession('neira-wa-test');
  assert.equal(openSession.status, 'CONNECTED');
  assert.equal(openSession.qrCodeDataUrl, null);
  assert.equal(openSession.phoneNumber, '+6281234567890');

  // Send OTP message -> normalizes 0812 to 62812...@s.whatsapp.net and redacts OTP in logs
  const log = await manager.sendTextMessage({
    sessionId: 'neira-wa-test',
    toPhone: '0812-9999-8888',
    text: 'Your Neira OTP is 654321',
    purpose: 'OTP',
  });
  assert.equal(log.status, 'SENT');
  assert.equal(log.toJid, '6281299998888@s.whatsapp.net');
  assert.equal(log.previewText, '[OTP Verification Code Redacted]');
  assert.equal(mock.sentMessages.length, 1);

  await manager.logoutSession('neira-wa-test');
  assert.equal(mock.wasLoggedOut(), true);
  assert.equal(manager.getSession('neira-wa-test').status, 'LOGGED_OUT');
});

test('classifyWhatsAppDisconnect halts reconnect on terminal codes and allows transient retries', () => {
  assert.equal(classifyWhatsAppDisconnect(401, 401).wipeCreds, true);
  assert.equal(classifyWhatsAppDisconnect(440, 401).shouldReconnect, false);
  assert.equal(classifyWhatsAppDisconnect(403, 401).shouldReconnect, false);
  assert.equal(classifyWhatsAppDisconnect(405, 401).shouldReconnect, false);
  assert.equal(classifyWhatsAppDisconnect(411, 401).shouldReconnect, false);
  assert.equal(classifyWhatsAppDisconnect(500, 401).shouldReconnect, false);
  assert.equal(classifyWhatsAppDisconnect(408, 401, 5).shouldReconnect, false);
  assert.equal(classifyWhatsAppDisconnect(503, 401, 0).shouldReconnect, true);

  assert.equal(extractPhoneFromWhatsAppJid('6281234567890:1@s.whatsapp.net'), '+6281234567890');
  assert.equal(extractPhoneFromWhatsAppJid('1829348129384@lid'), null);
});

test('BaileysSessionManager cleans up previous socket on reconnect, persists metadata, and enforces anti-ban limits', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'neira-wa-test-'));
  let endedSockets = 0;
  let removedListeners = 0;
  let shouldFailSend = false;
  let onWhatsAppExists = true;
  let latestHandler: ((u: BaileysConnectionUpdate) => void | Promise<void>) | undefined;

  const adapter = {
    async createSocket() {
      const sock: BaileysSocketLike = {
        user: { id: '6281111222233:2@s.whatsapp.net', name: 'Neira Bot' },
        ev: {
          on(
            event: 'creds.update' | 'connection.update',
            listener: (u: BaileysConnectionUpdate) => void | Promise<void>,
          ) {
            if (event === 'connection.update') latestHandler = listener;
          },
          removeAllListeners() {
            removedListeners += 1;
          },
        },
        async onWhatsApp(jid: string) {
          return [{ exists: onWhatsAppExists, jid }];
        },
        async sendMessage() {
          if (shouldFailSend) throw new Error('NETWORK_DROP');
          return { key: { id: 'wamid_ok' } };
        },
        async logout() {
          // noop
        },
        end() {
          endedSockets += 1;
        },
      };
      return { socket: sock, saveCreds: async () => undefined, loggedOutCode: 401 };
    },
  };

  try {
    const manager = new BaileysSessionManager(adapter, {
      authRootDir: tmpDir,
      persistenceEnabled: true,
      minSendIntervalMs: 0,
    });
    manager.createSession({ id: 'wa-persisted', label: 'Persisted OTP' });
    await manager.connectSession('wa-persisted');
    // Reconnecting again tears down prior socket & detaches listeners
    await manager.connectSession('wa-persisted');
    assert.equal(endedSockets, 1);
    assert.ok(removedListeners >= 2);

    await latestHandler?.({ connection: 'open' });

    // Unregistered WhatsApp number rejected cleanly via onWhatsApp check
    onWhatsAppExists = false;
    await assert.rejects(
      () =>
        manager.sendTextMessage({
          sessionId: 'wa-persisted',
          toPhone: '+6281999990000',
          text: 'Test',
          purpose: 'NOTIFICATION',
        }),
      BadRequestException,
    );
    onWhatsAppExists = true;

    // Enforce per-recipient anti-ban rate limit (default 5 per 10min)
    for (let i = 0; i < 5; i += 1) {
      const res = await manager.sendTextMessage({
        sessionId: 'wa-persisted',
        toPhone: '+6281222223333',
        text: `Msg ${i}`,
        purpose: 'NOTIFICATION',
      });
      assert.equal(res.status, 'SENT');
    }
    await assert.rejects(
      () =>
        manager.sendTextMessage({
          sessionId: 'wa-persisted',
          toPhone: '+6281222223333',
          text: 'Msg 6 blocked',
          purpose: 'NOTIFICATION',
        }),
      (err: unknown) => err instanceof HttpException && err.getStatus() === 429,
    );

    // 5 consecutive send failures trip circuit breaker
    shouldFailSend = true;
    for (let i = 0; i < 5; i += 1) {
      await assert.rejects(
        () =>
          manager.sendTextMessage({
            sessionId: 'wa-persisted',
            toPhone: `+628133333444${i}`,
            text: 'Fail',
            purpose: 'NOTIFICATION',
          }),
        ServiceUnavailableException,
      );
    }
    shouldFailSend = false;
    await assert.rejects(
      () =>
        manager.sendTextMessage({
          sessionId: 'wa-persisted',
          toPhone: '+6281444445555',
          text: 'Blocked by circuit breaker',
          purpose: 'NOTIFICATION',
        }),
      (err: unknown) =>
        err instanceof ServiceUnavailableException &&
        JSON.stringify(err.getResponse()).includes('WA_CIRCUIT_OPEN'),
    );

    await manager.onModuleDestroy();

    // New manager instance restores persisted session metadata & logs from disk
    const restored = new BaileysSessionManager(adapter, {
      authRootDir: tmpDir,
      persistenceEnabled: true,
    });
    await restored.onModuleInit();
    const restoredSession = restored.getSession('wa-persisted');
    assert.equal(restoredSession.label, 'Persisted OTP');
    assert.equal(restoredSession.messagesSentCount, 5);
    assert.ok(restored.listLogs(20).length >= 5);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
