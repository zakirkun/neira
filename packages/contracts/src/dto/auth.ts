export type UserStatus = 'ACTIVE' | 'SUSPENDED' | 'BANNED' | 'DELETED';
export type DmPrivacy = 'EVERYONE' | 'MUTUALS' | 'NONE';

export interface RegisterRequestDto {
  username: string;
  email: string;
  password: string;
  displayName: string;
  deviceId?: string;
  deviceName?: string;
  platform?: 'IOS' | 'ANDROID' | 'WEB';
}

export interface LoginRequestDto {
  identifier: string; // email or username
  password: string;
  deviceId?: string;
  deviceName?: string;
  platform?: 'IOS' | 'ANDROID' | 'WEB';
}

export interface RefreshTokenRequestDto {
  refreshToken: string;
}

export interface LogoutRequestDto {
  refreshToken?: string;
}

export interface UserProfileDto {
  id: string;
  username: string;
  displayName: string;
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
