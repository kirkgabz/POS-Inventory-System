import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'sweetalert2/dist/sweetalert2.min.css';
import './styles.css';
import App from './App';
import { applyTheme, getCachedThemeId } from './lib/theme';
import { initPwa } from './lib/pwa';

// installable app: service worker + install prompt
initPwa();

// Paint the last-used theme before React renders (no colour flash)
applyTheme(getCachedThemeId());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
