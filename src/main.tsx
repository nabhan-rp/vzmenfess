import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Auth0Provider } from '@auth0/auth0-react';
import App from './App.tsx';
import {
  getCanonicalAuthRedirectUri,
  stripOAuthParamsFromPath,
} from './lib/authSession';
import './index.css';

const AUTH0_DOMAIN =
  (import.meta.env.VITE_AUTH0_DOMAIN as string | undefined)?.trim() || 'accounts.vz.gay';
const AUTH0_CLIENT_ID =
  (import.meta.env.VITE_AUTH0_CLIENT_ID as string | undefined)?.trim() ||
  'PqjsixbM2v5m1x9BWakveyXx8GuXj0Im';
const AUTH0_REDIRECT_URI = getCanonicalAuthRedirectUri();

// Ensure returning visitors immediately pick up newly deployed bundles without interrupting active OAuth callbacks
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let swRefreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (swRefreshing) return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('code') || params.has('state')) return;
    swRefreshing = true;
    window.location.reload();
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Auth0Provider
      domain={AUTH0_DOMAIN}
      clientId={AUTH0_CLIENT_ID}
      authorizationParams={{
        redirect_uri: AUTH0_REDIRECT_URI,
      }}
      cacheLocation="localstorage"
      useRefreshTokens={true}
      useRefreshTokensFallback={false}
      authorizeTimeoutInSeconds={10}
      onRedirectCallback={(appState) => {
        const rawTarget =
          appState && typeof appState.returnTo === 'string' && appState.returnTo.startsWith('/')
            ? appState.returnTo
            : window.location.pathname;
        const cleanTarget = stripOAuthParamsFromPath(rawTarget);
        const prevPath = window.location.pathname;
        window.history.replaceState({}, document.title, cleanTarget);
        if (cleanTarget.split('?')[0] !== prevPath) {
          window.dispatchEvent(new PopStateEvent('popstate'));
        }
      }}
    >
      <App />
    </Auth0Provider>
  </StrictMode>
);

