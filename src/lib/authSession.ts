type TokenProvider = () => Promise<string | null>;

let activeTokenProvider: TokenProvider | null = null;

/**
 * Registers the active Auth0 ID token provider from useVzSso() so client stores
 * can attach cryptographic Authorization: Bearer tokens to Cloudflare Worker API requests.
 */
export function registerAuthTokenProvider(provider: TokenProvider | null): void {
  activeTokenProvider = provider;
}

export async function getAuthBearerToken(): Promise<string | null> {
  if (!activeTokenProvider) return null;
  try {
    return await activeTokenProvider();
  } catch {
    return null;
  }
}

export async function getAuthHeaders(
  baseHeaders?: Record<string, string>
): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(baseHeaders || {}) };
  const token = await getAuthBearerToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

const OAUTH_QUERY_KEYS = ['code', 'state', 'error', 'error_description', 'session_state', 'iss'];

/**
 * Canonical callback & logout URI with trailing slash (e.g. "https://menfess.vz.gay/")
 * matching Auth0 Allowed Callback URLs and Allowed Logout URLs verbatim.
 */
export function getCanonicalAuthRedirectUri(): string {
  if (typeof window === 'undefined') return 'https://menfess.vz.gay/';
  return new URL('/', window.location.origin).toString();
}

/**
 * Strips Auth0 OAuth callback parameters from a relative path so they are never
 * re-injected into returnTo or left behind to cause redirect loops on reload.
 */
export function stripOAuthParamsFromPath(rawPath: string): string {
  if (typeof window === 'undefined') return '/';
  try {
    const safeRaw = rawPath.startsWith('/') ? rawPath : '/';
    const url = new URL(safeRaw, window.location.origin);
    for (const key of OAUTH_QUERY_KEYS) {
      url.searchParams.delete(key);
    }
    const qs = url.searchParams.toString();
    return `${url.pathname || '/'}${qs ? `?${qs}` : ''}`;
  } catch {
    return '/';
  }
}

/**
 * Removes lingering OAuth callback query parameters from the browser address bar.
 */
export function stripOAuthParamsFromCurrentUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    let changed = false;
    for (const key of OAUTH_QUERY_KEYS) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        changed = true;
      }
    }
    if (changed) {
      const qs = url.searchParams.toString();
      const next = `${url.pathname || '/'}${qs ? `?${qs}` : ''}${url.hash || ''}`;
      window.history.replaceState({}, document.title, next);
    }
  } catch {
    // Ignore history API error
  }
}

/**
 * Clears any stale Auth0 SPA SDK transaction or cached token entries from browser storage.
 */
export function clearLocalAuth0Cache(): void {
  if (typeof window === 'undefined') return;
  const clearStorage = (storage: Storage) => {
    try {
      const keysToDelete: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (!key) continue;
        if (
          key.startsWith('@@auth0spajs@@') ||
          key.startsWith('a0.spajs.txs.') ||
          key.startsWith('auth0.')
        ) {
          keysToDelete.push(key);
        }
      }
      for (const key of keysToDelete) {
        storage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors
    }
  };

  clearStorage(window.localStorage);
  clearStorage(window.sessionStorage);
  stripOAuthParamsFromCurrentUrl();
}

