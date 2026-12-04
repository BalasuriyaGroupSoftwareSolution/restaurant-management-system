import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { WebsiteRoutes } from '../Components/Website/Routes/WebsiteRoutes';
import { AuthProvider } from '../Context/AuthContext';
import { PasswordResetProvider } from '../Context/PasswordResetContext';
import '../Styles/common.scss';
import '../Styles/website.scss';

function Website() {
  return (
    <PasswordResetProvider>
      <AuthProvider>
        <WebsiteRoutes />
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
          import.meta.env.VITE_DEV_MODE === 'true' ? '/_Pages/Website' : undefined
        }
      >
        <Website />
      </BrowserRouter>
    </StrictMode>,
  );
}
