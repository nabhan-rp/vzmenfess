import { useEffect, useState } from 'react';
import { sanitizeHandleInput } from '../lib/moderation';
import type { VzSsoAccount } from '../types/menfess';

const SSO_KEY = 'vz_menfess_sso_v1';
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

export function useVzSso() {
  const [account, setAccount] = useState<VzSsoAccount>(() => {
    try {
      const raw = localStorage.getItem(SSO_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<VzSsoAccount>;
        if (typeof parsed.isAuthenticated === 'boolean') {
          return {
            isAuthenticated: parsed.isAuthenticated,
            username: typeof parsed.username === 'string' ? parsed.username : '',
            displayName: typeof parsed.displayName === 'string' ? parsed.displayName : '',
            blockedWords: Array.isArray(parsed.blockedWords)
              ? parsed.blockedWords.filter((w): w is string => typeof w === 'string')
              : [],
          };
        }
      }
    } catch {
      // Ignore storage error
    }
    return EMPTY_ACCOUNT;
  });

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

  useEffect(() => {
    try {
      localStorage.setItem(SSO_KEY, JSON.stringify(account));
    } catch {
      // Ignore storage error
    }
  }, [account]);

  useEffect(() => {
    try {
      localStorage.setItem(ALIAS_KEY, anonAlias);
    } catch {
      // Ignore storage error
    }
  }, [anonAlias]);

  const signIn = (rawUsername: string, rawDisplayName?: string) => {
    const clean = sanitizeHandleInput(rawUsername) || 'vzmember';
    setAccount((prev) => ({
      isAuthenticated: true,
      username: clean,
      displayName: (rawDisplayName || '').trim().slice(0, 48) || clean,
      blockedWords: prev.username === clean ? prev.blockedWords : [],
    }));
  };

  const signOut = () => {
    setAccount(EMPTY_ACCOUNT);
  };

  const addBlockedWord = (rawWord: string) => {
    const clean = rawWord.trim().toLowerCase().slice(0, 32);
    if (clean.length < 2) return;
    setAccount((prev) => ({
      ...prev,
      blockedWords: prev.blockedWords.includes(clean)
        ? prev.blockedWords
        : [...prev.blockedWords, clean],
    }));
  };

  const removeBlockedWord = (word: string) => {
    setAccount((prev) => ({
      ...prev,
      blockedWords: prev.blockedWords.filter((w) => w !== word),
    }));
  };

  const setAnonAlias = (raw: string) => {
    const clean = raw.trim().slice(0, 24);
    setAnonAliasState(clean || generateRandomAlias());
  };

  const rerollAnonAlias = () => {
    setAnonAliasState(generateRandomAlias());
  };

  return {
    account,
    anonAlias,
    signIn,
    signOut,
    addBlockedWord,
    removeBlockedWord,
    setAnonAlias,
    rerollAnonAlias,
  };
}
