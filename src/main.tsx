import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Auth0Provider } from '@auth0/auth0-react';
import App from './App.tsx';
import './index.css';

const AUTH0_DOMAIN =
  (import.meta.env.VITE_AUTH0_DOMAIN as string | undefined)?.trim() || 'accounts.vz.gay';
const AUTH0_CLIENT_ID =
  (import.meta.env.VITE_AUTH0_CLIENT_ID as string | undefined)?.trim() ||
  'PqjsixbM2v5m1x9BWakveyXx8GuXj0Im';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Auth0Provider
      domain={AUTH0_DOMAIN}
      clientId={AUTH0_CLIENT_ID}
      authorizationParams={{
        redirect_uri: window.location.origin,
      }}
      cacheLocation="memory"
      useRefreshTokens={true}
      onRedirectCallback={(appState) => {
        const target =
          appState && typeof appState.returnTo === 'string' && appState.returnTo.startsWith('/')
            ? appState.returnTo
            : window.location.pathname;
        window.history.replaceState({}, document.title, target);
      }}
    >
      <App />
    </Auth0Provider>
  </StrictMode>
);
