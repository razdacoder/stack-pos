import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';
import { TillBrandingProvider } from './branding/TillBrandingProvider';

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <TillBrandingProvider>
      <App />
    </TillBrandingProvider>
  </StrictMode>,
);
