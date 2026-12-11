import { useCallback, useEffect, useRef, useState } from 'react';
import { getAuthHeaders, registerAuthTokenProvider } from '../lib/authSession';
import { sanitizeHandleInput } from '../lib/moderation';
import {
  clearActiveVzSession,
  getActiveVzSession,
  logoutVzOidc,
  processVzOidcCallback,
  saveActiveVzSession,
  startVzOidcLogin,
  type VzOidcSession,
} from '../lib/vzOidc';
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
  vz_mail?: string;
  name?: string;
  sub?: string;
}): string {
  const candidates = [
    user.preferred_username,
    user.nickname,
    user.email ? user.email.split('@')[0] : undefined,
    user.vz_mail ? user.vz_mail.split('@')[0] : undefined,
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

function buildAccountFromSession(session: VzOidcSession): VzSsoAccount {
  const fallbackHandle = deriveFallbackHandle(session.user);
  const resolvedHandle = session.profile?.handle || fallbackHandle;
  const resolvedDisplay = (
    session.profile?.displayName ||
    session.user.name ||
    session.user.preferred_username ||
    resolvedHandle
  ).slice(0, 64);

  return {
    isAuthenticated: true,
    sub: session.profile?.sub || session.user.sub,
    username: resolvedHandle,
    displayName: resolvedDisplay,
    email: session.profile?.email || session.user.email || session.user.vz_mail,
    picture: session.profile?.picture || session.user.picture,
    blockedWords: readBlockedWords(session.user.sub),
  };
}

export function useVzSso() {
  const [session, setSession] = useState<VzOidcSession | null>(() => getActiveVzSession());
  const [account, setAccount] = useState<VzSsoAccount>(() => {
    const initial = getActiveVzSession();
    return initial ? buildAccountFromSession(initial) : EMPTY_ACCOUNT;
  });
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (
      window.location.pathname.replace(/\/+$/, '') === '/auth/callback' ||
      (params.has('code') && params.has('state'))
    );
  });
  const [authError, setAuthError] = useState<string | null>(null);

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

  const sessionRef = useRef<VzOidcSession | null>(session);
  sessionRef.current = session;

  // Handle OIDC PKCE callback on mount (if returning from accounts.vz.gay)
  useEffect(() => {
    let cancelled = false;

    const runCallback = async () => {
      const result = await processVzOidcCallback();
      if (cancelled) return;

      if (result.handled) {
        if (result.ok) {
          setSession(result.session);
          setAccount(buildAccountFromSession(result.session));
          setAuthError(null);
        } else {
          setAuthError(result.error);
        }
      }
      setIsAuthLoading(false);
    };

    void runCallback();

    return () => {
      cancelled = true;
    };
  }, []);

  // Register active OIDC ID token getter for all client stores
  useEffect(() => {
    if (!session) {
      registerAuthTokenProvider(null);
      return;
    }

    registerAuthTokenProvider(async () => {
      const current = sessionRef.current || getActiveVzSession();
      if (!current) return null;
      const nowSec = Math.floor(Date.now() / 1000);
      if (current.expiresAt <= nowSec + 10) {
        clearActiveVzSession();
        setSession(null);
        setAccount(EMPTY_ACCOUNT);
        return null;
      }
      return current.idToken;
    });

    return () => {
      registerAuthTokenProvider(null);
    };
  }, [session]);

  // Synchronize OIDC session with verified Menfess profile (/api/profile) in the background
  useEffect(() => {
    let cancelled = false;
    if (isAuthLoading) return;

    if (!session || !session.user?.sub) {
      setAccount(EMPTY_ACCOUNT);
      return;
    }

    setAccount(buildAccountFromSession(session));

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 6000);

    const syncProfile = async () => {
      try {
        const res = await fetch('/api/profile', {
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${session.idToken}`,
          },
          signal: controller.signal,
        });
        if (!res.ok) {
          if (res.status === 401 && !cancelled) {
            clearActiveVzSession();
            setSession(null);
            setAccount(EMPTY_ACCOUNT);
          }
          return;
        }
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
          const updatedSession: VzOidcSession = {
            ...session,
            profile: data.profile,
          };
          saveActiveVzSession(updatedSession);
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
        // Offline or local Vite preview without backend -> keep verified OIDC claims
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
  }, [isAuthLoading, session]);

  useEffect(() => {
    try {
      localStorage.setItem(ALIAS_KEY, anonAlias);
    } catch {
      // Ignore storage error
    }
  }, [anonAlias]);

  const loginWithVzAccount = useCallback(async () => {
    setAuthError(null);
    await startVzOidcLogin({ screenHint: 'login' });
  }, []);

  const signupWithVzAccount = useCallback(async () => {
    setAuthError(null);
    await startVzOidcLogin({ screenHint: 'signup' });
  }, []);

  const logoutWithVzAccount = useCallback(() => {
    registerAuthTokenProvider(null);
    logoutVzOidc();
    setSession(null);
    setAccount(EMPTY_ACCOUNT);
    setAuthError(null);
  }, []);

  const resetLocalAuthSession = useCallback(() => {
    registerAuthTokenProvider(null);
    clearActiveVzSession();
    setSession(null);
    setAccount(EMPTY_ACCOUNT);
    setAuthError(null);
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

      const headers = await getAuthHeaders({
        'Content-Type': 'application/json',
        Accept: 'application/json',
      });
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
            const active = sessionRef.current || getActiveVzSession();
            if (active) {
              saveActiveVzSession({
                ...active,
                profile: {
                  sub: active.profile?.sub || active.user.sub,
                  handle: data.profile.handle,
                  displayName: data.profile.displayName,
                  picture: active.profile?.picture || active.user.picture,
                  email: active.profile?.email || active.user.email,
                },
              });
            }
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
        // Fallback for local Vite preview without backend
      }

      setAccount((prev) => ({
        ...prev,
        username: clean,
        displayName: nextDisplayName,
      }));
      return { ok: true, handle: clean, previousHandle };
    },
    [account.username, account.displayName]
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
    authError,
    loginWithVzAccount,
    signupWithVzAccount,
    logoutWithVzAccount,
    resetLocalAuthSession,
    updateProfileHandle,
    addBlockedWord,
    removeBlockedWord,
    setAnonAlias,
    rerollAnonAlias,
  };
}
