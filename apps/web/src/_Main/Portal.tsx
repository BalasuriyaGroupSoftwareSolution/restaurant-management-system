import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AllRoutes } from '../Components/Portal/Routes/AllRoutes';
import { AuthProvider } from '../Context/AuthContext';
import { PasswordResetProvider } from '../Context/PasswordResetContext';
import '../Styles/common.scss';
import '../Styles/portal.scss';

function Portal() {
  return (
    <PasswordResetProvider>
      <AuthProvider>
        <AllRoutes />
      </AuthProvider>
    </PasswordResetProvider>
  );
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <BrowserRouter
        basename={
          import.meta.env.VITE_DEV_MODE === 'true' ? '/_Pages/Portal' : undefined
        }
      >
        <Portal />
      </BrowserRouter>
    </StrictMode>,
  );
}
