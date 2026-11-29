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
