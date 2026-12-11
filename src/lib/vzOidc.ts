import {
  clearLegacyAuthCache,
  getCanonicalAuthCallbackUri,
  stripOAuthParamsFromCurrentUrl,
  stripOAuthParamsFromPath,
} from './authSession';

export interface VzOidcUserClaims {
  sub: string;
  iss?: string;
  aud?: string | string[];
  exp?: number;
  iat?: number;
  nonce?: string;
  preferred_username?: string;
  nickname?: string;
  name?: string;
  given_name?: string;
  family_name?: string;
  email?: string;
  email_verified?: boolean;
  vz_mail?: string;
  vz_mail_activated?: boolean;
  picture?: string;
}

export interface VzSyncedProfile {
  sub: string;
  handle: string;
  displayName?: string;
  picture?: string;
  email?: string;
}

export interface VzOidcSession {
  idToken: string;
  accessToken?: string;
  expiresAt: number; // Unix seconds
  user: VzOidcUserClaims;
  profile?: VzSyncedProfile;
}

interface PkceTransaction {
  state: string;
  nonce: string;
  codeVerifier: string;
  redirectUri: string;
  returnTo: string;
  createdAt: number;
}

const TX_STORAGE_KEY = 'vz_menfess_oidc_tx_v1';
const SESSION_STORAGE_KEY = 'vz_menfess_oidc_session_v1';
const TX_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_ACCOUNTS_URL = 'https://accounts.vz.gay';
const DEFAULT_CLIENT_ID = 'vzmenfess';

let inMemorySession: VzOidcSession | null = null;
let pendingCallbackPromise: Promise<VzOidcCallbackResult> | null = null;

export type VzOidcCallbackResult =
  | { handled: false }
  | { handled: true; ok: true; session: VzOidcSession; returnTo: string }
  | { handled: true; ok: false; error: string; returnTo: string };

export function getVzAccountsUrl(): string {
  const configured = (import.meta.env.VITE_VZ_ACCOUNTS_URL as string | undefined)?.trim();
  return (configured || DEFAULT_ACCOUNTS_URL).replace(/\/+$/, '');
}

export function getVzClientId(): string {
  const configured = (import.meta.env.VITE_VZ_CLIENT_ID as string | undefined)?.trim();
  return configured || DEFAULT_CLIENT_ID;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateRandomBase64Url(byteLength = 48): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function computePkceChallengeS256(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64UrlEncode(new Uint8Array(digest));
}

export function decodeJwtPayload<T = Record<string, unknown>>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const binary = atob(normalized + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

function readTransaction(): PkceTransaction | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(TX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PkceTransaction;
    if (
      !parsed ||
      typeof parsed.state !== 'string' ||
      typeof parsed.codeVerifier !== 'string' ||
      typeof parsed.redirectUri !== 'string'
    ) {
      return null;
    }
    if (Date.now() - (parsed.createdAt || 0) > TX_MAX_AGE_MS) {
      window.sessionStorage.removeItem(TX_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeTransaction(tx: PkceTransaction): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(TX_STORAGE_KEY, JSON.stringify(tx));
  } catch {
    // Ignore storage error
  }
}

function clearTransaction(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(TX_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
}

function isSessionFresh(session: VzOidcSession | null): session is VzOidcSession {
  if (!session || !session.idToken || !session.user?.sub) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  return typeof session.expiresAt === 'number' && session.expiresAt > nowSec + 15;
}

export function getActiveVzSession(): VzOidcSession | null {
  if (isSessionFresh(inMemorySession)) {
    return inMemorySession;
  }
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VzOidcSession;
    if (!isSessionFresh(parsed)) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      inMemorySession = null;
      return null;
    }
    inMemorySession = parsed;
    return parsed;
  } catch {
    return null;
  }
}

export function saveActiveVzSession(session: VzOidcSession): void {
  inMemorySession = session;
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Keep in-memory session even if sessionStorage is restricted
  }
}

export function clearActiveVzSession(): void {
  inMemorySession = null;
  clearTransaction();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage error
    }
  }
  clearLegacyAuthCache();
}

export async function startVzOidcLogin(options?: {
  screenHint?: 'login' | 'signup';
  returnTo?: string;
}): Promise<void> {
  if (typeof window === 'undefined') return;

  const accountsUrl = getVzAccountsUrl();
  const clientId = getVzClientId();
  const redirectUri = getCanonicalAuthCallbackUri();
  const codeVerifier = generateRandomBase64Url(48);
  const codeChallenge = await computePkceChallengeS256(codeVerifier);
  const state = generateRandomBase64Url(24);
  const nonce = generateRandomBase64Url(24);

  const rawReturnTo =
    options?.returnTo || `${window.location.pathname}${window.location.search}`;
  const cleanReturnTo = rawReturnTo.startsWith('/auth/callback')
    ? '/'
    : stripOAuthParamsFromPath(rawReturnTo);

  writeTransaction({
    state,
    nonce,
    codeVerifier,
    redirectUri,
    returnTo: cleanReturnTo || '/',
    createdAt: Date.now(),
  });

  const authUrl = new URL(`${accountsUrl}/oauth/authorize`);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', redirectUri);
  authUrl.searchParams.set('scope', 'openid profile email');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  if (options?.screenHint === 'signup') {
    authUrl.searchParams.set('screen_hint', 'signup');
  }

  window.location.assign(authUrl.toString());
}

function isOidcCallbackUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const isCallbackPath = window.location.pathname.replace(/\/+$/, '') === '/auth/callback';
  return isCallbackPath || (params.has('code') && params.has('state')) || params.has('error');
}

async function exchangeCodeForTokens(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
}): Promise<{
  idToken: string;
  accessToken?: string;
  expiresIn?: number;
  profile?: VzSyncedProfile;
}> {
  // Primary: same-origin Worker token proxy (uses Cloudflare Service Binding VZACCOUNTS, zero CORS issues)
  const proxyResponse = await fetch('/api/auth/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(params),
  });

  const proxyContentType = proxyResponse.headers.get('content-type') || '';
  if (proxyContentType.includes('application/json')) {
    const data = (await proxyResponse.json()) as {
      ok?: boolean;
      error?: string;
      idToken?: string;
      accessToken?: string;
      expiresIn?: number;
      profile?: VzSyncedProfile;
    };
    if (!proxyResponse.ok || !data.ok || !data.idToken) {
      throw new Error(data.error || 'TOKEN_EXCHANGE_FAILED');
    }
    return {
      idToken: data.idToken,
      accessToken: data.accessToken,
      expiresIn: data.expiresIn,
      profile: data.profile,
    };
  }

  // Fallback for local Vite preview without Worker mounted: direct PKCE token exchange
  const accountsUrl = getVzAccountsUrl();
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    client_id: params.clientId,
    redirect_uri: params.redirectUri,
    code_verifier: params.codeVerifier,
  });
  const directResponse = await fetch(`${accountsUrl}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });
  if (!directResponse.ok) {
    throw new Error('TOKEN_EXCHANGE_FAILED');
  }
  const directData = (await directResponse.json()) as {
    id_token?: string;
    access_token?: string;
    expires_in?: number;
  };
  if (!directData.id_token) {
    throw new Error('INVALID_TOKEN_RESPONSE');
  }
  return {
    idToken: directData.id_token,
    accessToken: directData.access_token,
    expiresIn: directData.expires_in,
  };
}

function finalizeCallbackUrl(targetPath: string): void {
  if (typeof window === 'undefined') return;
  const cleanTarget = stripOAuthParamsFromPath(targetPath || '/');
  const prevPath = window.location.pathname;
  window.history.replaceState({}, document.title, cleanTarget);
  if (cleanTarget.split('?')[0] !== prevPath) {
    window.dispatchEvent(new PopStateEvent('popstate'));
  }
}

export async function processVzOidcCallback(): Promise<VzOidcCallbackResult> {
  if (typeof window === 'undefined' || !isOidcCallbackUrl()) {
    return { handled: false };
  }

  if (pendingCallbackPromise) {
    return pendingCallbackPromise;
  }

  pendingCallbackPromise = (async (): Promise<VzOidcCallbackResult> => {
    const params = new URLSearchParams(window.location.search);
    const errorParam = params.get('error');
    const errorDesc = params.get('error_description');
    const code = params.get('code');
    const returnedState = params.get('state');

    const tx = readTransaction();
    // Single-use PKCE transaction: clear immediately so reloads never replay stale state
    clearTransaction();
    const returnTo = tx?.returnTo || '/';

    if (errorParam) {
      finalizeCallbackUrl(returnTo);
      return {
        handled: true,
        ok: false,
        error: errorDesc || errorParam,
        returnTo,
      };
    }

    if (!code || !returnedState) {
      finalizeCallbackUrl(returnTo);
      return {
        handled: true,
        ok: false,
        error: 'CALLBACK_INCOMPLETE',
        returnTo,
      };
    }

    if (!tx || tx.state !== returnedState) {
      finalizeCallbackUrl(returnTo);
      return {
        handled: true,
        ok: false,
        error: 'INVALID_STATE',
        returnTo,
      };
    }

    try {
      const exchanged = await exchangeCodeForTokens({
        code,
        codeVerifier: tx.codeVerifier,
        redirectUri: tx.redirectUri,
        clientId: getVzClientId(),
      });

      const claims = decodeJwtPayload<VzOidcUserClaims>(exchanged.idToken);
      if (!claims || typeof claims.sub !== 'string' || !claims.sub.trim()) {
        throw new Error('INVALID_ID_TOKEN');
      }
      if (claims.nonce && tx.nonce && claims.nonce !== tx.nonce) {
        throw new Error('INVALID_NONCE');
      }

      const nowSec = Math.floor(Date.now() / 1000);
      const expiresAt =
        typeof claims.exp === 'number'
          ? claims.exp
          : nowSec + Math.max(300, Number(exchanged.expiresIn || 3600));

      const session: VzOidcSession = {
        idToken: exchanged.idToken,
        accessToken: exchanged.accessToken,
        expiresAt,
        user: claims,
        profile: exchanged.profile,
      };

      saveActiveVzSession(session);
      finalizeCallbackUrl(returnTo);
      return {
        handled: true,
        ok: true,
        session,
        returnTo,
      };
    } catch (err) {
      stripOAuthParamsFromCurrentUrl();
      finalizeCallbackUrl(returnTo);
      return {
        handled: true,
        ok: false,
        error: err instanceof Error ? err.message : 'TOKEN_EXCHANGE_FAILED',
        returnTo,
      };
    } finally {
      pendingCallbackPromise = null;
    }
  })();

  return pendingCallbackPromise;
}

export function logoutVzOidc(): void {
  clearActiveVzSession();
}
