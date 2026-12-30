import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { CustomerScreen } from './screens/CustomerScreen';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* The customer's window has no till bridge, so it must not load the till's screens. */}
    {window.location.hash === '#customer' ? <CustomerScreen /> : <App />}
  </StrictMode>,
);
