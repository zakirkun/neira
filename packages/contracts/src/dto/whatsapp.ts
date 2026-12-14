export type WhatsAppSessionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'QR_READY'
  | 'CONNECTED'
  | 'LOGGED_OUT';

export interface WhatsAppSessionDto {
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
}

export interface CreateWhatsAppSessionRequestDto {
  id: string;
  label: string;
}

export interface SendWhatsAppMessageRequestDto {
  sessionId?: string;
  toPhone: string;
  text: string;
  purpose?: 'OTP' | 'NOTIFICATION' | 'ADMIN_TEST';
}

export interface WhatsAppMessageLogDto {
  id: string;
  sessionId: string;
  toPhone: string;
  toJid: string;
  purpose: 'OTP' | 'NOTIFICATION' | 'ADMIN_TEST';
  previewText: string;
  status: 'SENT' | 'FAILED';
  providerMessageId: string | null;
  errorMessage: string | null;
  createdAt: string;
}
