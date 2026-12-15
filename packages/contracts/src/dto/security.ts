export type CaptchaPurpose = 'REGISTER' | 'LOGIN' | 'FORGOT_PASSWORD';

export interface ClientBootTokenRequestDto {
  deviceId: string;
  devicePublicKey: string; // Base64URL X.509 SPKI DER Ed25519 public key unique to this device
  deviceFingerprint: string; // OS/model/app fingerprint hash
  platform: 'IOS' | 'ANDROID' | 'WEB';
  appVersion?: string;
  timestampSec: number;
  nonce: string;
  deviceProofSignature: string; // Ed25519 signature over `neira:boot:${deviceId}:${timestampSec}:${nonce}`
}

export interface ClientBootTokenResponseDto {
  clientToken: string;
  tokenId: string;
  deviceHash: string;
  expiresInSec: number;
  issuedAt: string;
}

export interface CaptchaChallengeRequestDto {
  purpose: CaptchaPurpose;
}

export interface CaptchaChallengeResponseDto {
  challengeId: string;
  purpose: CaptchaPurpose;
  imageDataUrl: string;
  prompt: string;
  expiresInSec: number;
}

export interface CaptchaVerifyRequestDto {
  challengeId: string;
  answer: string;
}

export interface CaptchaVerifyResponseDto {
  verified: true;
  captchaToken: string;
  purpose: CaptchaPurpose;
  expiresInSec: number;
}

export interface ForgotPasswordRequestDto {
  identifier: string; // phone, email, or username
  captchaToken?: string;
  captchaChallengeId?: string;
  captchaAnswer?: string;
}

export interface ForgotPasswordRequestResponseDto {
  resetToken: string;
  phoneMasked: string;
  expiresInSec: number;
  resendAfterSec: number;
  channel: 'WHATSAPP';
}

export interface ForgotPasswordResetDto {
  resetToken?: string;
  phone?: string;
  code: string;
  newPassword: string;
  captchaToken?: string;
  captchaChallengeId?: string;
  captchaAnswer?: string;
}

export interface PasskeySummaryDto {
  id: string;
  credentialId: string;
  deviceName: string;
  transports: string[];
  lastUsedAt: string | null;
  createdAt: string;
}

export interface SecurityStatusDto {
  totpEnabled: boolean;
  backupCodesRemaining: number;
  passkeys: PasskeySummaryDto[];
}

export interface TotpSetupResponseDto {
  secret: string;
  otpauthUri: string;
  issuer: string;
  accountName: string;
}

export interface TotpEnableRequestDto {
  code: string;
}

export interface TotpEnableResponseDto {
  enabled: true;
  backupCodes: string[];
}

export interface TotpDisableRequestDto {
  password: string;
  code: string;
}

export interface TwoFactorChallengeDto {
  requiresTwoFactor: true;
  twoFactorChallengeToken: string;
  availableMethods: Array<'TOTP' | 'BACKUP_CODE' | 'PASSKEY'>;
  expiresInSec: number;
}

export interface TwoFactorVerifyLoginRequestDto {
  twoFactorChallengeToken: string;
  code: string;
  deviceId?: string;
  deviceName?: string;
  platform?: 'IOS' | 'ANDROID' | 'WEB';
}

export interface PasskeyRegisterOptionsResponseDto {
  challenge: string;
  rp: { id: string; name: string };
  user: { id: string; name: string; displayName: string };
  pubKeyCredParams: Array<{ type: 'public-key'; alg: number }>;
  timeout: number;
  excludeCredentials: Array<{ id: string; type: 'public-key' }>;
}

export interface PasskeyRegisterVerifyRequestDto {
  credentialId: string;
  publicKeySpkiBase64: string;
  clientDataJsonBase64: string;
  deviceName: string;
  transports?: string[];
}

export interface PasskeyLoginOptionsRequestDto {
  identifier?: string;
}

export interface PasskeyLoginOptionsResponseDto {
  challengeId: string;
  challenge: string;
  rpId: string;
  timeout: number;
  allowCredentials: Array<{ id: string; type: 'public-key' }>;
}

export interface PasskeyLoginVerifyRequestDto {
  challengeId: string;
  credentialId: string;
  clientDataJsonBase64: string;
  authenticatorDataBase64: string;
  signatureBase64: string;
  deviceId?: string;
  deviceName?: string;
  platform?: 'IOS' | 'ANDROID' | 'WEB';
}
