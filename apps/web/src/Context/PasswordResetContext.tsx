import { useState, type ReactNode } from 'react';

import { PasswordResetContext } from './usePasswordReset';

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
