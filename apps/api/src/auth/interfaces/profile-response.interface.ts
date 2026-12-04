import { AccountStatus } from '../../user-domain/user/enums/account-status.enum.js';
import { AuthProvider } from '../enums/auth-provider.enum.js';

export interface ProfileResponse {
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    status: AccountStatus;
    passwordLastUpdated?: Date | null;
    profilePicKey?: string | null;
    profilePicUrl?: string;
    authProvider?: AuthProvider;
    createdAt?: Date;
    updatedAt?: Date;
  };
}
