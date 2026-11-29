import type { CloudflareEnv } from '../types';
import { computeScopedHash, isReservedHandle, sanitizeHandle } from './_utils';

export interface VerifiedAuthUser {
  sub: string;
  handle: string;
  displayName: string;
  picture?: string;
  email?: string;
}

interface JwkKey extends JsonWebKey {
  kid?: string;
  use?: string;
  alg?: string;
}

interface JwksPayload {
  keys: JwkKey[];
}

interface JwtHeader {
  alg?: string;
  typ?: string;
  kid?: string;
}

interface JwtClaims {
  iss?: string;
  sub?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  iat?: number;
  nickname?: string;
  preferred_username?: string;
  name?: string;
  email?: string;
  picture?: string;
}

const DEFAULT_AUTH0_DOMAIN = 'accounts.vz.gay';
const DEFAULT_AUTH0_CLIENT_ID = 'PqjsixbM2v5m1x9BWakveyXx8GuXj0Im';
const JWKS_MEMORY_TTL_MS = 15 * 60 * 1000;
const JWKS_KV_TTL_SECONDS = 3600;

let memoryJwksCache: {
  domain: string;
  expiresAt: number;
  keys: JwkKey[];
} | null = null;

let ssoProfilesTableReady = false;

/**
 * Ensures the VZ Menfess-local `sso_profiles` table exists in Cloudflare D1
 * even before a manual schema migration is run in production.
 */
export async function ensureSsoProfilesTable(db: CloudflareEnv['DB']): Promise<boolean> {
  if (!db) return false;
  if (ssoProfilesTableReady) return true;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS sso_profiles (
          auth0_sub TEXT PRIMARY KEY,
          handle TEXT NOT NULL UNIQUE,
          display_name TEXT,
          email_hash TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      )
      .run();
    await db
      .prepare(
        `CREATE INDEX IF NOT EXISTS idx_sso_profiles_handle ON sso_profiles(handle)`
      )
      .run();
    ssoProfilesTableReady = true;
    return true;
  } catch {
    return false;
  }
}

function base64UrlDecodeToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function base64UrlDecodeJson<T>(input: string): T | null {
  const bytes = base64UrlDecodeToBytes(input);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function fetchJwks(
  domain: string,
  env: CloudflareEnv,
  forceRefresh = false
): Promise<JwkKey[]> {
  const now = Date.now();
  if (!forceRefresh && memoryJwksCache && memoryJwksCache.domain === domain && memoryJwksCache.expiresAt > now) {
    return memoryJwksCache.keys;
  }

  const kvKey = `auth0:jwks:${domain}`;
  if (!forceRefresh && env.MENFESS_KV) {
    try {
      const cached = (await env.MENFESS_KV.get(kvKey, 'json')) as JwksPayload | null;
      if (cached && Array.isArray(cached.keys) && cached.keys.length > 0) {
        memoryJwksCache = {
          domain,
          expiresAt: now + JWKS_MEMORY_TTL_MS,
          keys: cached.keys,
        };
        return cached.keys;
      }
    } catch {
      // Fall through to live JWKS fetch
    }
  }

  const response = await fetch(`https://${domain}/.well-known/jwks.json`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    return [];
  }
  const payload = (await response.json()) as JwksPayload;
  if (!payload || !Array.isArray(payload.keys)) {
    return [];
  }

  memoryJwksCache = {
    domain,
    expiresAt: now + JWKS_MEMORY_TTL_MS,
    keys: payload.keys,
  };

  if (env.MENFESS_KV) {
    try {
      await env.MENFESS_KV.put(kvKey, JSON.stringify({ keys: payload.keys }), {
        expirationTtl: JWKS_KV_TTL_SECONDS,
      });
    } catch {
      // Non-fatal KV cache miss
    }
  }

  return payload.keys;
}

async function verifyRs256Jwt(
  token: string,
  env: CloudflareEnv
): Promise<JwtClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = base64UrlDecodeJson<JwtHeader>(headerB64);
  const claims = base64UrlDecodeJson<JwtClaims>(payloadB64);
  const signatureBytes = base64UrlDecodeToBytes(signatureB64);

  if (!header || !claims || !signatureBytes) return null;
  if (header.alg !== 'RS256' || !header.kid) return null;

  const domain = (env.AUTH0_DOMAIN || DEFAULT_AUTH0_DOMAIN).trim().toLowerCase();
  const normalizedIssuer = typeof claims.iss === 'string' ? claims.iss.trim().replace(/\/+$/, '').toLowerCase() : '';
  if (normalizedIssuer !== `https://${domain}`) return null;

  const allowedAudiences = new Set<string>([
    (env.AUTH0_CLIENT_ID || DEFAULT_AUTH0_CLIENT_ID).trim(),
  ]);
  if (env.AUTH0_AUDIENCE && env.AUTH0_AUDIENCE.trim()) {
    allowedAudiences.add(env.AUTH0_AUDIENCE.trim());
  }

  const audList = Array.isArray(claims.aud)
    ? claims.aud
    : typeof claims.aud === 'string'
      ? [claims.aud]
      : [];
  if (!audList.some((aud) => allowedAudiences.has(aud))) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== 'number' || nowSec > claims.exp + 30) {
    return null;
  }
  if (typeof claims.nbf === 'number' && nowSec + 30 < claims.nbf) {
    return null;
  }
  if (typeof claims.sub !== 'string' || !claims.sub.trim() || claims.sub.length > 128) {
    return null;
  }

  let keys = await fetchJwks(domain, env, false);
  let matchingJwk = keys.find(
    (k) => k.kid === header.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig')
  );

  // Support Auth0 signing key rotation with a single forced JWKS refresh
  if (!matchingJwk) {
    keys = await fetchJwks(domain, env, true);
    matchingJwk = keys.find(
      (k) => k.kid === header.kid && k.kty === 'RSA' && (!k.use || k.use === 'sig')
    );
  }
  if (!matchingJwk) return null;

  try {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      matchingJwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const valid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signatureBytes,
      signingInput
    );
    return valid ? claims : null;
  } catch {
    return null;
  }
}

async function shortSubSuffix(sub: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`vz:sub:${sub}`));
  return Array.from(new Uint8Array(digest))
    .slice(0, 3)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveCandidateHandle(claims: JwtClaims): Promise<string> {
  const candidates = [
    claims.preferred_username,
    claims.nickname,
    claims.email ? claims.email.split('@')[0] : undefined,
    claims.name ? claims.name.replace(/\s+/g, '.') : undefined,
  ];
  for (const raw of candidates) {
    if (!raw) continue;
    const cleaned = sanitizeHandle(raw.replace(/[^a-zA-Z0-9._-]/g, ''));
    if (cleaned && !isReservedHandle(cleaned)) {
      return cleaned;
    }
  }
  const suffix = await shortSubSuffix(claims.sub || 'user');
  return `vz_${suffix}`;
}

async function resolveOrProvisionProfile(
  claims: JwtClaims,
  env: CloudflareEnv
): Promise<VerifiedAuthUser> {
  const sub = claims.sub!.trim();
  const displayName = (claims.name || claims.nickname || '').trim().slice(0, 64);
  const picture =
    typeof claims.picture === 'string' && claims.picture.startsWith('https://')
      ? claims.picture.slice(0, 512)
      : undefined;
  const email = typeof claims.email === 'string' ? claims.email.slice(0, 160) : undefined;

  if (!env.DB) {
    const fallbackHandle = await deriveCandidateHandle(claims);
    return {
      sub,
      handle: fallbackHandle,
      displayName: displayName || fallbackHandle,
      picture,
      email,
    };
  }

  try {
    await ensureSsoProfilesTable(env.DB);
    const existing = await env.DB.prepare(
      `SELECT auth0_sub, handle, display_name FROM sso_profiles WHERE auth0_sub = ? LIMIT 1`
    )
      .bind(sub)
      .first<{ auth0_sub: string; handle: string; display_name: string | null }>();

    if (existing) {
      return {
        sub,
        handle: existing.handle,
        displayName: existing.display_name || displayName || existing.handle,
        picture,
        email,
      };
    }

    const baseHandle = await deriveCandidateHandle(claims);
    const suffix = await shortSubSuffix(sub);
    const emailHash = email
      ? await computeScopedHash('owner_sso', `email:${email.toLowerCase()}`, env)
      : null;

    const attempts = [
      baseHandle,
      `${baseHandle.slice(0, 24)}_${suffix}`,
      `vz_${suffix}_${Math.floor(Date.now() % 1000)}`,
    ];

    for (const candidate of attempts) {
      if (isReservedHandle(candidate)) continue;
      try {
        await env.DB.prepare(
          `INSERT INTO sso_profiles (auth0_sub, handle, display_name, email_hash, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
          .bind(
            sub,
            candidate,
            displayName || candidate,
            emailHash,
            new Date().toISOString(),
            new Date().toISOString()
          )
          .run();

        return {
          sub,
          handle: candidate,
          displayName: displayName || candidate,
          picture,
          email,
        };
      } catch {
        // Unique collision on handle or race condition; check if our sub was inserted concurrently
        const raceRow = await env.DB.prepare(
          `SELECT handle, display_name FROM sso_profiles WHERE auth0_sub = ? LIMIT 1`
        )
          .bind(sub)
          .first<{ handle: string; display_name: string | null }>();
        if (raceRow) {
          return {
            sub,
            handle: raceRow.handle,
            displayName: raceRow.display_name || displayName || raceRow.handle,
            picture,
            email,
          };
        }
      }
    }
  } catch {
    // Graceful fallback if sso_profiles migration hasn't been executed yet
  }

  const fallbackHandle = await deriveCandidateHandle(claims);
  return {
    sub,
    handle: fallbackHandle,
    displayName: displayName || fallbackHandle,
    picture,
    email,
  };
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader) return null;
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/i.exec(authHeader.trim());
  return match ? match[1] : null;
}

/**
 * Cryptographically verifies the Auth0 Bearer JWT (if provided) and resolves
 * the canonical VZ Menfess profile from D1. Returns null when unauthenticated
 * or when the token is invalid/expired.
 */
export async function resolveAuthUser(
  request: Request,
  env: CloudflareEnv
): Promise<VerifiedAuthUser | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const claims = await verifyRs256Jwt(token, env);
  if (!claims) return null;

  return resolveOrProvisionProfile(claims, env);
}

/**
 * Returns both the primary Auth0-sub-bound hash and the legacy handle-bound hash
 * so newly created private links bind to `sub` while existing links remain accessible
 * to the verified owner of that handle.
 */
export async function computeVerifiedOwnerSsoHashes(
  auth: VerifiedAuthUser,
  env: CloudflareEnv
): Promise<{ primaryHash: string; matchHashes: string[] }> {
  const primaryHash = await computeScopedHash('owner_sso', `sub:${auth.sub}`, env);
  const legacyHandleHash = await computeScopedHash('owner_sso', auth.handle, env);
  return {
    primaryHash,
    matchHashes: [primaryHash, legacyHandleHash],
  };
}

/**
 * Checks whether a @handle is already registered to a verified Auth0 account.
 * Returns the owning `auth0_sub` or null if unclaimed.
 */
export async function findClaimedHandleOwner(
  env: CloudflareEnv,
  handle: string
): Promise<string | null> {
  if (!env.DB) return null;
  const clean = sanitizeHandle(handle);
  if (!clean) return null;
  try {
    await ensureSsoProfilesTable(env.DB);
    const row = await env.DB.prepare(
      `SELECT auth0_sub FROM sso_profiles WHERE handle = ? LIMIT 1`
    )
      .bind(clean)
      .first<{ auth0_sub: string }>();
    return row?.auth0_sub || null;
  } catch {
    return null;
  }
}
