import type { AuthProvider, AccountStatus } from './enums';

export interface UserProfilePicture {
  profilePicUrl?: string;
  profilePicKey?: string | null;
}

export interface UserAuthDetails {
  authProvider?: AuthProvider;
}

export interface User extends UserProfilePicture, UserAuthDetails {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  status: AccountStatus;
  passwordLastUpdated?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProfile {
  user: User;
}

export interface LoginResult {
  id: string;
}

export interface SessionResponseDto {
  sid: string;
  ip: string;
  userAgent: string;
  createdAt: string;
  lastActiveAt: string;
  isCurrent: boolean;
}

export interface GenericMessageResponse {
  message: string;
}

export interface ApiErrorResponse {
  statusCode: number;
  message: string | string[];
  error?: string;
}
