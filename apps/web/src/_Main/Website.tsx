import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { WebsiteRoutes } from '../Components/Website/Routes/WebsiteRoutes';
import { AuthProvider } from '../Context/AuthContext';
import { registerPwaServiceWorker } from '../pwa/register';
import '../Styles/common.scss';
import '../Styles/website.scss';

registerPwaServiceWorker();

/** The public DineFlow website. AuthProvider is only used to show "Open back office" to signed-in visitors. */
function Website() {
  return (
    <AuthProvider>
      <WebsiteRoutes />
    </AuthProvider>
  );
}

const rootElement = document.getElementById('root');
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <BrowserRouter basename={import.meta.env.DEV ? '/_Pages/Website' : undefined}>
        <Website />
      </BrowserRouter>
    </StrictMode>,
  );
}
