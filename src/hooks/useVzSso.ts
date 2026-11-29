import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth0 } from '@auth0/auth0-react';
import { getAuthHeaders, registerAuthTokenProvider } from '../lib/authSession';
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
  const [profileSyncing, setProfileSyncing] = useState(false);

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
          await getAccessTokenSilently();
          claims = await getIdTokenClaims();
        }
        return claims?.__raw || null;
      } catch {
        return null;
      }
    });

    return () => {
      registerAuthTokenProvider(null);
    };
  }, [isAuthenticated, getIdTokenClaims, getAccessTokenSilently]);

  // Synchronize Auth0 session with verified D1 profile (/api/profile)
  useEffect(() => {
    let cancelled = false;

    if (isAuthLoading) return;

    if (!isAuthenticated || !user?.sub) {
      setAccount(EMPTY_ACCOUNT);
      setProfileSyncing(false);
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

    const syncProfile = async () => {
      setProfileSyncing(true);
      try {
        const headers = await getAuthHeaders({ Accept: 'application/json' });
        if (!headers.Authorization) return;
        const res = await fetch('/api/profile', { headers });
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
        // Offline or Vite local dev preview without Worker backend -> keep Auth0 claims
      } finally {
        if (!cancelled) setProfileSyncing(false);
      }
    };

    void syncProfile();

    return () => {
      cancelled = true;
    };
  }, [isAuthLoading, isAuthenticated, user]);

  useEffect(() => {
    try {
      localStorage.setItem(ALIAS_KEY, anonAlias);
    } catch {
      // Ignore storage error
    }
  }, [anonAlias]);

  const loginWithAuth0 = useCallback(async () => {
    await loginWithRedirect({
      appState: { returnTo: window.location.pathname + window.location.search },
    });
  }, [loginWithRedirect]);

  const signupWithAuth0 = useCallback(async () => {
    await loginWithRedirect({
      appState: { returnTo: window.location.pathname + window.location.search },
      authorizationParams: {
        screen_hint: 'signup',
      },
    });
  }, [loginWithRedirect]);

  const logoutWithAuth0 = useCallback(() => {
    registerAuthTokenProvider(null);
    setAccount(EMPTY_ACCOUNT);
    void auth0Logout({
      logoutParams: {
        returnTo: window.location.origin,
      },
    });
  }, [auth0Logout]);

  const updateProfileHandle = useCallback(
    async (
      rawHandle: string,
      rawDisplayName?: string
    ): Promise<{ ok: true } | { ok: false; error: string }> => {
      const clean = sanitizeHandleInput(rawHandle);
      if (clean.length < 2) {
        return { ok: false, error: 'INVALID_HANDLE' };
      }
      const nextDisplayName = (rawDisplayName || account.displayName || clean).trim().slice(0, 64);

      try {
        const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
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
            profile?: { handle: string; displayName: string };
          };
          if (res.ok && data.ok && data.profile) {
            setAccount((prev) => ({
              ...prev,
              username: data.profile!.handle,
              displayName: data.profile!.displayName,
            }));
            return { ok: true };
          }
          if (res.status !== 503 && data.error) {
            return { ok: false, error: data.error };
          }
        }
      } catch {
        // Fallback for local preview without Worker backend
      }

      setAccount((prev) => ({
        ...prev,
        username: clean,
        displayName: nextDisplayName,
      }));
      return { ok: true };
    },
    [account.displayName]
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
    isAuthLoading: isAuthLoading || profileSyncing,
    authError: authError ? authError.message : null,
    loginWithAuth0,
    signupWithAuth0,
    logoutWithAuth0,
    updateProfileHandle,
    addBlockedWord,
    removeBlockedWord,
    setAnonAlias,
    rerollAnonAlias,
  };
}
