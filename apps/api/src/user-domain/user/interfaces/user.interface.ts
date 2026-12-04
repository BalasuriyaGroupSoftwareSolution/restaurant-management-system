import { AuthProvider } from '../../../auth/enums/auth-provider.enum.js';
import { AccountStatus } from '../enums/account-status.enum.js';

export interface User {
  id: string;
  email: string;
  passwordHash: string | null;
  status: AccountStatus;
  refreshTokenHash: string | null;
  resetTokenVersion: number;
  firstName: string;
  lastName: string;
  profilePicKey?: string | null;
  profilePicUrl?: string;
  authProvider?: AuthProvider;
  googleId?: string | null;
  facebookId?: string | null;
  githubId?: string | null;
  passwordLastUpdated?: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}
