import type { PagesContext } from '../types';
import {
  getAccountsIssuerUrl,
  getConfiguredClientId,
  resolveOrProvisionProfile,
  verifyVzJwt,
} from './_auth';
import { checkRateLimit } from './_ratelimit';
import { computeSenderHash, jsonResponse, readJsonBody } from './_utils';

interface TokenExchangeBody {
  code?: unknown;
  codeVerifier?: unknown;
  redirectUri?: unknown;
  clientId?: unknown;
}

interface UpstreamTokenResponse {
  access_token?: string;
  id_token?: string;
  expires_in?: number;
  token_type?: string;
  error?: string;
  error_description?: string;
}

/**
 * Same-origin OIDC PKCE (S256) authorization code exchange proxy.
 * Uses Cloudflare Service Binding `VZACCOUNTS` when configured (zero latency, no CORS issues),
 * falling back to server-side fetch to `https://accounts.vz.gay/oauth/token`.
 */
export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  const senderHash = await computeSenderHash(request, env);
  const rl = await checkRateLimit(env, `auth_token:${senderHash}`, 20, 300);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const parsed = await readJsonBody<TokenExchangeBody>(request, 4096);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
  }

  const code = typeof parsed.data.code === 'string' ? parsed.data.code.trim() : '';
  const codeVerifier =
    typeof parsed.data.codeVerifier === 'string' ? parsed.data.codeVerifier.trim() : '';
  const redirectUri =
    typeof parsed.data.redirectUri === 'string' ? parsed.data.redirectUri.trim() : '';

  if (
    !code ||
    code.length > 512 ||
    !codeVerifier ||
    codeVerifier.length < 32 ||
    codeVerifier.length > 256 ||
    !redirectUri
  ) {
    return jsonResponse({ ok: false, error: 'INVALID_REQUEST' }, 400);
  }

  // Strictly bind redirectUri to this application's own /auth/callback origin
  const reqUrl = new URL(request.url);
  const expectedRedirectUri = `${reqUrl.origin}/auth/callback`;
  if (redirectUri !== expectedRedirectUri) {
    return jsonResponse({ ok: false, error: 'INVALID_REDIRECT_URI' }, 400);
  }

  const clientId = getConfiguredClientId(env);
  const issuerUrl = getAccountsIssuerUrl(env);

  const formBody = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  }).toString();

  let upstreamResp: Response | null = null;

  if (env.VZACCOUNTS) {
    try {
      upstreamResp = await env.VZACCOUNTS.fetch('https://vzaccounts.internal/oauth/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: formBody,
      });
    } catch {
      upstreamResp = null;
    }
  }

  if (!upstreamResp) {
    try {
      upstreamResp = await fetch(`${issuerUrl}/oauth/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: formBody,
      });
    } catch {
      return jsonResponse({ ok: false, error: 'ACCOUNTS_UNREACHABLE' }, 502);
    }
  }

  let tokenData: UpstreamTokenResponse = {};
  try {
    tokenData = (await upstreamResp.json()) as UpstreamTokenResponse;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_UPSTREAM_RESPONSE' }, 502);
  }

  if (!upstreamResp.ok || !tokenData.id_token) {
    return jsonResponse(
      {
        ok: false,
        error: tokenData.error || 'TOKEN_EXCHANGE_FAILED',
      },
      upstreamResp.status >= 400 && upstreamResp.status < 500 ? 400 : 502
    );
  }

  // Cryptographically verify the returned ID token and resolve/migrate the user's Menfess profile
  const claims = await verifyVzJwt(tokenData.id_token, env);
  if (!claims) {
    return jsonResponse({ ok: false, error: 'INVALID_ID_TOKEN' }, 401);
  }

  const profile = await resolveOrProvisionProfile(claims, env);

  return jsonResponse({
    ok: true,
    idToken: tokenData.id_token,
    accessToken: tokenData.access_token,
    expiresIn: Number(tokenData.expires_in || 3600),
    profile: {
      sub: profile.sub,
      handle: profile.handle,
      displayName: profile.displayName,
      picture: profile.picture,
      email: profile.email || profile.vzMail,
    },
  });
}
