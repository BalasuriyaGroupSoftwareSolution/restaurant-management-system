import { createContext, useContext } from 'react';

export interface PasswordResetContextType {
  resetToken: string | null;
  storeResetToken: (token: string | null) => void;
}

export const PasswordResetContext = createContext<PasswordResetContextType | undefined>(undefined);

export const usePasswordReset = (): PasswordResetContextType => {
  const context = useContext(PasswordResetContext);
  if (!context) {
    throw new Error('usePasswordReset must be used within a PasswordResetProvider');
  }
  return context;
};
