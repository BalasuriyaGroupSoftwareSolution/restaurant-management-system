export interface DeviceSession {
  sid: string;
  userId: string;
  tokenHash: string;
  userAgent?: string;
  ip?: string;
  createdAt: number;
  lastActiveAt: number;
}

export interface SessionResponseDto {
  sid: string;
  userAgent?: string;
  ip?: string;
  createdAt: string;
  lastActiveAt: string;
  isCurrent: boolean;
}

export interface CachedGraceToken {
  accessToken: string;
  refreshToken: string;
}
