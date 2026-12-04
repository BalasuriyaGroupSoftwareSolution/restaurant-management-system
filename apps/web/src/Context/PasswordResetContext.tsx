import { createContext, useState, useContext, type ReactNode } from 'react';

interface PasswordResetContextType {
  resetToken: string | null;
  storeResetToken: (token: string | null) => void;
}

const PasswordResetContext = createContext<PasswordResetContextType | undefined>(undefined);

export const usePasswordReset = (): PasswordResetContextType => {
  const context = useContext(PasswordResetContext);
  if (!context) {
    throw new Error('usePasswordReset must be used within a PasswordResetProvider');
  }
  return context;
};

export const PasswordResetProvider = ({ children }: { children: ReactNode }) => {
  const [resetToken, setResetToken] = useState<string | null>(() =>
    sessionStorage.getItem('resetToken'),
  );

  const storeResetToken = (token: string | null) => {
    if (token === null) {
      sessionStorage.removeItem('resetToken');
    } else {
      sessionStorage.setItem('resetToken', token);
    }
    setResetToken(token);
  };

  return (
    <PasswordResetContext.Provider value={{ resetToken, storeResetToken }}>
      {children}
    </PasswordResetContext.Provider>
  );
};
