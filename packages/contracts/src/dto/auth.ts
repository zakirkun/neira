import type { TwoFactorChallengeDto } from './security.js';

export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'BANNED' | 'DELETED';
export type DmPrivacy = 'EVERYONE' | 'MUTUALS' | 'NONE';

export interface RequestOtpRequestDto {
  phone: string;
  purpose?: 'REGISTER' | 'PHONE_VERIFY' | 'PASSWORD_RESET';
  captchaToken?: string;
  captchaChallengeId?: string;
  captchaAnswer?: string;
}

export interface RequestOtpResponseDto {
  phone: string;
  expiresInSec: number;
  resendAfterSec: number;
  channel: 'WHATSAPP';
}

export interface VerifyOtpRequestDto {
  phone: string;
  code: string;
  purpose?: 'REGISTER' | 'PHONE_VERIFY' | 'PASSWORD_RESET';
}

export interface VerifyOtpResponseDto {
  phone: string;
  verified: true;
  otpVerificationToken: string;
  expiresInSec: number;
}

export interface RegisterRequestDto {
  username: string;
  phone: string; // Required E.164 phone number verified via WhatsApp OTP
  otpVerificationToken: string;
  email?: string;
  password: string;
  displayName: string;
  avatarUrl?: string;
  googleSignupToken?: string;
  captchaToken?: string;
  captchaChallengeId?: string;
  captchaAnswer?: string;
  deviceId?: string;
  deviceName?: string;
  platform?: 'IOS' | 'ANDROID' | 'WEB';
}

export interface LoginRequestDto {
  identifier: string; // email, username, or E.164 phone
  password: string;
  captchaToken?: string;
  captchaChallengeId?: string;
  captchaAnswer?: string;
  deviceId?: string;
  deviceName?: string;
  platform?: 'IOS' | 'ANDROID' | 'WEB';
}

export interface GoogleLoginRequestDto {
  idToken: string;
  deviceId?: string;
  deviceName?: string;
  platform?: 'IOS' | 'ANDROID' | 'WEB';
}

export interface GoogleAuthResponseDto {
  isNewUser: boolean;
  auth?: AuthResponseDto;
  twoFactorChallenge?: TwoFactorChallengeDto;
  googleProfile?: {
    email: string;
    displayName: string;
    avatarUrl: string | null;
    googleSignupToken: string;
  };
}

export interface RefreshTokenRequestDto {
  refreshToken: string;
}

export interface LogoutRequestDto {
  refreshToken?: string;
}

export interface ContactMatchRequestDto {
  phoneHashes?: string[];
  phones?: string[];
  defaultCountryCode?: string;
}

export interface MatchedContactUserDto {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isVerified: boolean;
  isFollowing: boolean;
  phoneHash: string;
}

export interface UserProfileDto {
  id: string;
  username: string;
  displayName: string;
  phone?: string | null;
  bio: string | null;
  avatarUrl: string | null;
  avatarThumbhash: string | null;
  isVerified: boolean;
  isPrivate: boolean;
  dmPrivacy: DmPrivacy;
  followersCount: number;
  followingCount: number;
  likesReceivedCount: number;
  isFollowing?: boolean;
  createdAt: string;
}

export interface AuthTokensDto {
  accessToken: string;
  refreshToken: string;
  expiresInSec: number;
  tokenType: 'Bearer';
}

export interface AuthResponseDto {
  tokens: AuthTokensDto;
  user: UserProfileDto;
}

export interface JwtAccessPayload {
  sub: string;
  username: string;
  jti: string;
  iat?: number;
  exp?: number;
}
