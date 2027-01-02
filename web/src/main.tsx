import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { MobileConfigView } from './components/MobileConfigView';
import { migrateGeminiModelStorage } from './services/omAiService';

migrateGeminiModelStorage();

function isMobileConfigRoute(): boolean {
  try {
    const path = window.location.pathname || '';
    const hash = window.location.hash || '';
    const params = new URLSearchParams(window.location.search);
    return (
      path.startsWith('/config') ||
      hash.startsWith('#/config') ||
      params.has('linkPin') ||
      params.has('code')
    );
  } catch {
    return false;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isMobileConfigRoute() ? <MobileConfigView /> : <App />}
  </StrictMode>
);
