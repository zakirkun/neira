import test from 'node:test';
import assert from 'node:assert/strict';
import { ServiceUnavailableException } from '@nestjs/common';
import {
  BaileysSessionManager,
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
