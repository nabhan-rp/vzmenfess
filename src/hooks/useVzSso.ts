import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import {
  clearLocalAuth0Cache,
  getAuthHeaders,
  getCanonicalAuthRedirectUri,
  registerAuthTokenProvider,
  stripOAuthParamsFromCurrentUrl,
  stripOAuthParamsFromPath,
} from '../lib/authSession';
import { sanitizeHandleInput } from '../lib/moderation';
import type { VzSsoAccount } from '../types/menfess';

const BLOCKED_WORDS_PREFIX = 'vz_menfess_blocked_words_v2:';
const ALIAS_KEY = 'vz_menfess_anon_alias_v1';

const EMPTY_ACCOUNT: VzSsoAccount = {
  isAuthenticated: false,
  username: '',
  displayName: '',
  blockedWords: [],
};

function generateRandomAlias(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `Anon-${num}`;
}

function readBlockedWords(scopeKey: string): string[] {
  try {
    const raw = localStorage.getItem(`${BLOCKED_WORDS_PREFIX}${scopeKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((w): w is string => typeof w === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeBlockedWords(scopeKey: string, words: string[]): void {
  try {
    localStorage.setItem(`${BLOCKED_WORDS_PREFIX}${scopeKey}`, JSON.stringify(words));
  } catch {
    // Ignore storage error
  }
}

function deriveFallbackHandle(user: {
  nickname?: string;
  preferred_username?: string;
  email?: string;
  name?: string;
  sub?: string;
}): string {
  const candidates = [
    user.preferred_username,
    user.nickname,
    user.email ? user.email.split('@')[0] : undefined,
    user.name ? user.name.replace(/\s+/g, '.') : undefined,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const clean = sanitizeHandleInput(raw);
    if (clean.length >= 2) return clean;
  }
  const suffix = (user.sub || 'member').replace(/[^a-z0-9]/gi, '').slice(-6).toLowerCase();
  return `vz_${suffix || 'member'}`;
}

export function useVzSso() {
  const {
    isLoading: isAuthLoading,
    isAuthenticated,
    error: authError,
    user,
    loginWithRedirect,
    logout: auth0Logout,
    getIdTokenClaims,
    getAccessTokenSilently,
  } = useAuth0();

  const [account, setAccount] = useState<VzSsoAccount>(EMPTY_ACCOUNT);
  const [callbackErrorText, setCallbackErrorText] = useState<string | null>(null);

  const [anonAlias, setAnonAliasState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ALIAS_KEY);
      if (saved && saved.trim().length >= 2) {
        return saved.trim().slice(0, 24);
      }
    } catch {
      // Ignore storage error
    }
    return generateRandomAlias();
  });

  const isAuthRef = useRef(isAuthenticated);
  isAuthRef.current = isAuthenticated;

  // Clean up any leftover OAuth callback params if Auth0 reported an error so reloads never loop
  useEffect(() => {
    if (isAuthLoading) return;
    if (authError) {
      setCallbackErrorText(authError.message || 'AUTH0_CALLBACK_ERROR');
      stripOAuthParamsFromCurrentUrl();
    } else if (isAuthenticated) {
      setCallbackErrorText(null);
      stripOAuthParamsFromCurrentUrl();
    }
  }, [isAuthLoading, isAuthenticated, authError]);

  // Register cryptographic Auth0 ID token getter for all client stores
  useEffect(() => {
    if (!isAuthenticated) {
      registerAuthTokenProvider(null);
      return;
    }

    registerAuthTokenProvider(async () => {
      if (!isAuthRef.current) return null;
      try {
        let claims = await getIdTokenClaims();
        const nowSec = Math.floor(Date.now() / 1000);
        if (!claims?.__raw || (typeof claims.exp === 'number' && claims.exp - nowSec < 60)) {
          await Promise.race([
            getAccessTokenSilently({ cacheMode: 'on' }),
            new Promise<never>((_, reject) =>
              window.setTimeout(() => reject(new Error('TOKEN_REFRESH_TIMEOUT')), 5000)
            ),
          ]);
          claims = await getIdTokenClaims();
        }
        return claims?.__raw || null;
      } catch {
        // Fallback to cached raw ID token if silent refresh failed transiently
        try {
          const fallbackClaims = await getIdTokenClaims();
          return fallbackClaims?.__raw || null;
        } catch {
          return null;
        }
      }
    });

    return () => {
      registerAuthTokenProvider(null);
    };
  }, [isAuthenticated, getIdTokenClaims, getAccessTokenSilently]);

  // Synchronize Auth0 session with verified D1 profile (/api/profile) in the background (non-blocking)
  useEffect(() => {
    let cancelled = false;

    if (isAuthLoading) return;

    if (!isAuthenticated || !user?.sub) {
      setAccount(EMPTY_ACCOUNT);
      return;
    }

    const fallbackHandle = deriveFallbackHandle(user);
    const blockedWords = readBlockedWords(user.sub);

    setAccount({
      isAuthenticated: true,
      sub: user.sub,
      username: fallbackHandle,
      displayName: (user.name || user.nickname || fallbackHandle).slice(0, 64),
      email: user.email,
      picture: user.picture,
      blockedWords,
    });

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 6000);

    const syncProfile = async () => {
      try {
        const claims = await getIdTokenClaims();
        const rawToken = claims?.__raw;
        if (!rawToken || cancelled) return;

        const res = await fetch('/api/profile', {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${rawToken}`,
          },
          signal: controller.signal,
        });
        if (!res.ok) return;
        const contentType = res.headers.get('content-type') || '';
        if (!contentType.includes('application/json')) return;
        const data = (await res.json()) as {
          ok?: boolean;
          profile?: {
            sub: string;
            handle: string;
            displayName?: string;
            picture?: string;
            email?: string;
          };
        };
        if (!cancelled && data.ok && data.profile?.handle) {
          setAccount((prev) => ({
            ...prev,
            isAuthenticated: true,
            sub: data.profile!.sub,
            username: data.profile!.handle,
            displayName: data.profile!.displayName || prev.displayName,
            picture: data.profile!.picture || prev.picture,
            email: data.profile!.email || prev.email,
          }));
        }
      } catch {
        // Offline, timeout, or Vite local dev preview without Worker backend -> keep Auth0 claims
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    void syncProfile();

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isAuthLoading, isAuthenticated, user, getIdTokenClaims]);

  useEffect(() => {
    try {
      localStorage.setItem(ALIAS_KEY, anonAlias);
    } catch {
      // Ignore storage error
    }
  }, [anonAlias]);

  const loginWithAuth0 = useCallback(async () => {
    setCallbackErrorText(null);
    const cleanReturnTo = stripOAuthParamsFromPath(
      window.location.pathname + window.location.search
    );
    await loginWithRedirect({
      appState: { returnTo: cleanReturnTo },
      authorizationParams: {
        redirect_uri: getCanonicalAuthRedirectUri(),
      },
    });
  }, [loginWithRedirect]);

  const signupWithAuth0 = useCallback(async () => {
    setCallbackErrorText(null);
    const cleanReturnTo = stripOAuthParamsFromPath(
      window.location.pathname + window.location.search
    );
    await loginWithRedirect({
      appState: { returnTo: cleanReturnTo },
      authorizationParams: {
        redirect_uri: getCanonicalAuthRedirectUri(),
        screen_hint: 'signup',
      },
    });
  }, [loginWithRedirect]);

  const logoutWithAuth0 = useCallback(() => {
    registerAuthTokenProvider(null);
    clearLocalAuth0Cache();
    setAccount(EMPTY_ACCOUNT);
    setCallbackErrorText(null);
    void auth0Logout({
      logoutParams: {
        returnTo: getCanonicalAuthRedirectUri(),
      },
    });
  }, [auth0Logout]);

  const resetLocalAuthSession = useCallback(() => {
    registerAuthTokenProvider(null);
    clearLocalAuth0Cache();
    setAccount(EMPTY_ACCOUNT);
    setCallbackErrorText(null);
    window.location.reload();
  }, []);

  const updateProfileHandle = useCallback(
    async (
      rawHandle: string,
      rawDisplayName?: string
    ): Promise<
      { ok: true; handle: string; previousHandle: string } | { ok: false; error: string }
    > => {
      const clean = sanitizeHandleInput(rawHandle);
      if (clean.length < 2) {
        return { ok: false, error: 'INVALID_HANDLE' };
      }
      const previousHandle = account.username;
      const nextDisplayName = (rawDisplayName || account.displayName || clean).trim().slice(0, 64);

      let headers = await getAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      });
      if (!headers.Authorization) {
        try {
          const claims = await getIdTokenClaims();
          if (claims?.__raw) {
            headers = { ...headers, Authorization: `Bearer ${claims.__raw}` };
          }
        } catch {
          // Will be handled below
        }
      }

      if (!headers.Authorization) {
        return { ok: false, error: 'AUTH_REQUIRED' };
      }

      try {
        const res = await fetch('/api/profile', {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ handle: clean, displayName: nextDisplayName }),
        });
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as {
            ok?: boolean;
            error?: string;
            previousHandle?: string;
            profile?: { handle: string; displayName: string };
          };
          if (res.ok && data.ok && data.profile) {
            setAccount((prev) => ({
              ...prev,
              username: data.profile!.handle,
              displayName: data.profile!.displayName,
            }));
            return {
              ok: true,
              handle: data.profile.handle,
              previousHandle: data.previousHandle || previousHandle,
            };
          }
          if (res.status !== 503) {
            return { ok: false, error: data.error || `HTTP_${res.status}` };
          }
        }
      } catch {
        // Fallback for local Vite preview without Cloudflare Worker backend
      }

      setAccount((prev) => ({
        ...prev,
        username: clean,
        displayName: nextDisplayName,
      }));
      return { ok: true, handle: clean, previousHandle };
    },
    [account.username, account.displayName, getIdTokenClaims]
  );

  const addBlockedWord = useCallback((rawWord: string) => {
    const clean = rawWord.trim().toLowerCase().slice(0, 32);
    if (clean.length < 2) return;
    setAccount((prev) => {
      const nextWords = prev.blockedWords.includes(clean)
        ? prev.blockedWords
        : [...prev.blockedWords, clean];
      if (prev.sub) writeBlockedWords(prev.sub, nextWords);
      return { ...prev, blockedWords: nextWords };
    });
  }, []);

  const removeBlockedWord = useCallback((word: string) => {
    setAccount((prev) => {
      const nextWords = prev.blockedWords.filter((w) => w !== word);
      if (prev.sub) writeBlockedWords(prev.sub, nextWords);
      return { ...prev, blockedWords: nextWords };
    });
  }, []);

  const setAnonAlias = useCallback((raw: string) => {
    const clean = raw.trim().slice(0, 24);
    setAnonAliasState(clean || generateRandomAlias());
  }, []);

  const rerollAnonAlias = useCallback(() => {
    setAnonAliasState(generateRandomAlias());
  }, []);

  return {
    account,
    anonAlias,
    isAuthLoading,
    authError: callbackErrorText || (authError ? authError.message : null),
    loginWithAuth0,
    signupWithAuth0,
    logoutWithAuth0,
    resetLocalAuthSession,
    updateProfileHandle,
    addBlockedWord,
    removeBlockedWord,
    setAnonAlias,
    rerollAnonAlias,
  };
}
