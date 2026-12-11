import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Ensure returning visitors immediately pick up newly deployed bundles without interrupting active OIDC callbacks
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    const params = new URLSearchParams(window.location.search);
    if (
      window.location.pathname.startsWith('/auth/callback') ||
      params.has('code') ||
      params.has('state')
    ) {
      return;
    }
    swRefreshing = true;
    window.location.reload();
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
