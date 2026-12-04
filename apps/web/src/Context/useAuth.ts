import { createContext, useContext } from 'react';
import type { User, SessionResponseDto } from '../API/responses.interfaces';
import type { LoginParams, CreateUserParams, UpdateUserParams } from '../API/requests.interfaces';

export interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  loading: boolean;
  sessions: SessionResponseDto[];
  login: (credentials: LoginParams) => Promise<{ success: boolean; message?: string }>;
  signup: (params: CreateUserParams) => Promise<{ success: boolean; message?: string }>;
  updateUserProfile: (params: UpdateUserParams) => Promise<{ success: boolean; message?: string; user?: User }>;
  logout: () => Promise<void>;
  checkAuth: () => Promise<void>;
  refreshAuth: () => Promise<boolean>;
  fetchSessions: () => Promise<void>;
  revokeSession: (sid: string) => Promise<boolean>;
  revokeOtherSessions: () => Promise<boolean>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
