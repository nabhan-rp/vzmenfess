import type { CloudflareEnv } from '../types';
import { computeScopedHash, isReservedHandle, sanitizeHandle } from './_utils';

export interface VerifiedAuthUser {
  /** Canonical Akun VZ subject (`sub`) */
  sub: string;
  /** Canonical primary key (`auth0_sub`) stored in `sso_profiles` (preserves legacy Auth0 PK) */
  profileKey: string;
  /** Optional legacy Auth0 subject if matched or provided in claims */
  legacySub?: string;
  handle: string;
  displayName: string;
  picture?: string;
  email?: string;
  vzMail?: string;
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

export interface JwtClaims {
  iss?: string;
  sub?: string;
  legacy_sub?: string;
  legacy_auth0_sub?: string;
  aud?: string | string[];
  exp?: number;
  nbf?: number;
  iat?: number;
  nonce?: string;
  nickname?: string;
  preferred_username?: string;
  name?: string;
  email?: string;
  vz_mail?: string;
  picture?: string;
}

const DEFAULT_ACCOUNTS_URL = 'https://accounts.vz.gay';
const DEFAULT_CLIENT_ID = 'vzmenfess';
const JWKS_MEMORY_TTL_MS = 15 * 60 * 1000;
const JWKS_KV_TTL_SECONDS = 3600;

let memoryJwksCache: {
  issuer: string;
  expiresAt: number;
  keys: JwkKey[];
} | null = null;

let ssoProfilesReady = false;
let ssoProfilesHasVzSubColumn = false;

export function getAccountsIssuerUrl(env: CloudflareEnv): string {
  const configured = (env.VZ_ACCOUNTS_URL || '').trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const legacyDomain = (env.AUTH0_DOMAIN || '').trim();
  if (legacyDomain) {
    const normalized = legacyDomain.startsWith('http') ? legacyDomain : `https://${legacyDomain}`;
    return normalized.replace(/\/+$/, '');
  }
  return DEFAULT_ACCOUNTS_URL;
}

export function getConfiguredClientId(env: CloudflareEnv): string {
  return (env.VZ_CLIENT_ID || DEFAULT_CLIENT_ID).trim();
}

/**
 * Ensures `sso_profiles` exists and safely adds the optional `vz_sub` column
 * on existing production D1 databases without breaking legacy `auth0_sub` rows.
 */
export async function ensureSsoProfilesTable(db: CloudflareEnv['DB']): Promise<boolean> {
  if (!db) return false;
  if (ssoProfilesReady) return true;
  try {
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS sso_profiles (
          auth0_sub TEXT PRIMARY KEY,
          vz_sub TEXT DEFAULT NULL,
          handle TEXT NOT NULL UNIQUE,
          display_name TEXT,
          email_hash TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`
      )
      .run();

    // Inspect existing columns so live databases upgraded from Auth0 get `vz_sub` safely
    const { results: cols } = await db
      .prepare(`PRAGMA table_info(sso_profiles)`)
      .all<{ name: string }>();
    const hasVzSub = cols.some((c) => c.name === 'vz_sub');
    if (!hasVzSub) {
      try {
        await db
          .prepare(`ALTER TABLE sso_profiles ADD COLUMN vz_sub TEXT DEFAULT NULL`)
          .run();
        ssoProfilesHasVzSubColumn = true;
      } catch {
        // Column may already have been added concurrently
        ssoProfilesHasVzSubColumn = true;
      }
    } else {
      ssoProfilesHasVzSubColumn = true;
    }

    await db
      .prepare(`CREATE INDEX IF NOT EXISTS idx_sso_profiles_handle ON sso_profiles(handle)`)
      .run();
    if (ssoProfilesHasVzSubColumn) {
      await db
        .prepare(
          `CREATE UNIQUE INDEX IF NOT EXISTS idx_sso_profiles_vz_sub
           ON sso_profiles(vz_sub) WHERE vz_sub IS NOT NULL`
        )
        .run();
    }
    await db
      .prepare(
        `CREATE INDEX IF NOT EXISTS idx_sso_profiles_email_hash ON sso_profiles(email_hash)`
      )
      .run();

    ssoProfilesReady = true;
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
  issuer: string,
  env: CloudflareEnv,
  forceRefresh = false
): Promise<JwkKey[]> {
  const now = Date.now();
  if (
    !forceRefresh &&
    memoryJwksCache &&
    memoryJwksCache.issuer === issuer &&
    memoryJwksCache.expiresAt > now
  ) {
    return memoryJwksCache.keys;
  }

  const kvKey = `vzaccounts:jwks:${issuer}`;
  if (!forceRefresh && env.MENFESS_KV) {
    try {
      const cached = (await env.MENFESS_KV.get(kvKey, 'json')) as JwksPayload | null;
      if (cached && Array.isArray(cached.keys) && cached.keys.length > 0) {
        memoryJwksCache = {
          issuer,
          expiresAt: now + JWKS_MEMORY_TTL_MS,
          keys: cached.keys,
        };
        return cached.keys;
      }
    } catch {
      // Fall through to live JWKS fetch
    }
  }

  let response: Response | null = null;
  // Prefer zero-latency Cloudflare Service Binding VZACCOUNTS when configured
  if (env.VZACCOUNTS) {
    try {
      const boundResp = await env.VZACCOUNTS.fetch(
        'https://vzaccounts.internal/.well-known/jwks.json',
        { headers: { Accept: 'application/json' } }
      );
      if (boundResp.ok) {
        response = boundResp;
      }
    } catch {
      // Fallback to public HTTPS JWKS endpoint
    }
  }

  if (!response) {
    response = await fetch(`${issuer}/.well-known/jwks.json`, {
      headers: { Accept: 'application/json' },
    });
  }

  if (!response.ok) {
    return [];
  }

  const payload = (await response.json()) as JwksPayload;
  if (!payload || !Array.isArray(payload.keys)) {
    return [];
  }

  memoryJwksCache = {
    issuer,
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

function findMatchingJwk(keys: JwkKey[], header: JwtHeader): JwkKey | undefined {
  const expectedKty = header.alg === 'ES256' ? 'EC' : header.alg === 'RS256' ? 'RSA' : null;
  if (!expectedKty) return undefined;

  return keys.find((k) => {
    if (k.kty !== expectedKty) return false;
    if (k.use && k.use !== 'sig') return false;
    if (expectedKty === 'EC' && k.crv && k.crv !== 'P-256') return false;
    if (header.kid && k.kid && k.kid !== header.kid) return false;
    return true;
  });
}

async function verifySignatureWithJwk(
  alg: 'ES256' | 'RS256',
  jwk: JwkKey,
  signingInput: Uint8Array<ArrayBuffer>,
  signatureBytes: Uint8Array<ArrayBuffer>
): Promise<boolean> {
  if (alg === 'ES256') {
    if (!jwk.x || !jwk.y) return false;
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'EC',
        crv: 'P-256',
        x: jwk.x,
        y: jwk.y,
        ext: true,
      },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    return crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      cryptoKey,
      signatureBytes,
      signingInput
    );
  }

  if (!jwk.n || !jwk.e) return false;
  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    {
      kty: 'RSA',
      n: jwk.n,
      e: jwk.e,
      ext: true,
    },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  return crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signatureBytes, signingInput);
}

/**
 * Cryptographically verifies an Akun VZ JWT (`ES256` primary, `RS256` fallback)
 * against JWKS fetched via Service Binding `VZACCOUNTS` or `https://accounts.vz.gay/.well-known/jwks.json`.
 */
export async function verifyVzJwt(token: string, env: CloudflareEnv): Promise<JwtClaims | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;

  const header = base64UrlDecodeJson<JwtHeader>(headerB64);
  const claims = base64UrlDecodeJson<JwtClaims>(payloadB64);
  const signatureBytes = base64UrlDecodeToBytes(signatureB64);

  if (!header || !claims || !signatureBytes) return null;
  if (header.alg !== 'ES256' && header.alg !== 'RS256') return null;

  const issuer = getAccountsIssuerUrl(env).toLowerCase();
  const normalizedIssuer =
    typeof claims.iss === 'string' ? claims.iss.trim().replace(/\/+$/, '').toLowerCase() : '';
  if (normalizedIssuer !== issuer) return null;

  const allowedAudiences = new Set<string>([getConfiguredClientId(env), DEFAULT_CLIENT_ID]);
  if (env.AUTH0_CLIENT_ID && env.AUTH0_CLIENT_ID.trim()) {
    allowedAudiences.add(env.AUTH0_CLIENT_ID.trim());
  }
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

  let keys = await fetchJwks(issuer, env, false);
  let matchingJwk = findMatchingJwk(keys, header);

  // Support key rotation with a single forced JWKS refresh
  if (!matchingJwk) {
    keys = await fetchJwks(issuer, env, true);
    matchingJwk = findMatchingJwk(keys, header);
  }
  if (!matchingJwk) return null;

  try {
    const encoded = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const signingInput = new Uint8Array(new ArrayBuffer(encoded.byteLength));
    signingInput.set(encoded);
    const valid = await verifySignatureWithJwk(
      header.alg,
      matchingJwk,
      signingInput,
      signatureBytes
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
    claims.vz_mail ? claims.vz_mail.split('@')[0] : undefined,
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

interface SsoProfileRow {
  auth0_sub: string;
  vz_sub?: string | null;
  handle: string;
  display_name: string | null;
  email_hash: string | null;
}

export async function resolveOrProvisionProfile(
  claims: JwtClaims,
  env: CloudflareEnv
): Promise<VerifiedAuthUser> {
  const sub = claims.sub!.trim();
  const legacySubClaim = (claims.legacy_sub || claims.legacy_auth0_sub || '').trim() || undefined;
  const displayName = (claims.name || claims.preferred_username || claims.nickname || '')
    .trim()
    .slice(0, 64);
  const picture =
    typeof claims.picture === 'string' && claims.picture.startsWith('https://')
      ? claims.picture.slice(0, 512)
      : undefined;
  const email = typeof claims.email === 'string' ? claims.email.trim().slice(0, 160) : undefined;
  const vzMail =
    typeof claims.vz_mail === 'string' ? claims.vz_mail.trim().slice(0, 160) : undefined;

  if (!env.DB) {
    const fallbackHandle = await deriveCandidateHandle(claims);
    return {
      sub,
      profileKey: sub,
      legacySub: legacySubClaim,
      handle: fallbackHandle,
      displayName: displayName || fallbackHandle,
      picture,
      email,
      vzMail,
    };
  }

  try {
    await ensureSsoProfilesTable(env.DB);

    const emailHashes: string[] = [];
    if (email) {
      emailHashes.push(await computeScopedHash('owner_sso', `email:${email.toLowerCase()}`, env));
    }
    if (vzMail && vzMail.toLowerCase() !== (email || '').toLowerCase()) {
      emailHashes.push(await computeScopedHash('owner_sso', `email:${vzMail.toLowerCase()}`, env));
    }
    const primaryEmailHash = emailHashes[0] || null;

    // 1. Match by vz_sub, auth0_sub IN (sub, legacySub), or email_hash (preserves legacy Auth0 users seamlessly!)
    let existing: SsoProfileRow | null = null;

    if (ssoProfilesHasVzSubColumn) {
      existing = await env.DB.prepare(
        `SELECT auth0_sub, vz_sub, handle, display_name, email_hash
         FROM sso_profiles
         WHERE vz_sub = ? OR auth0_sub = ? OR auth0_sub = ?
         LIMIT 1`
      )
        .bind(sub, sub, legacySubClaim || '__none__')
        .first<SsoProfileRow>();
    } else {
      existing = await env.DB.prepare(
        `SELECT auth0_sub, handle, display_name, email_hash
         FROM sso_profiles
         WHERE auth0_sub = ? OR auth0_sub = ?
         LIMIT 1`
      )
        .bind(sub, legacySubClaim || '__none__')
        .first<SsoProfileRow>();
    }

    // 2. Fallback match by hashed email (links legacy Auth0 users whose new accounts.vz.gay sub differs)
    if (!existing && emailHashes.length > 0) {
      const hash0 = emailHashes[0];
      const hash1 = emailHashes[1] || '__none__';
      const selectCols = ssoProfilesHasVzSubColumn
        ? 'auth0_sub, vz_sub, handle, display_name, email_hash'
        : 'auth0_sub, handle, display_name, email_hash';
      existing = await env.DB.prepare(
        `SELECT ${selectCols}
         FROM sso_profiles
         WHERE email_hash IN (?, ?)
         ORDER BY created_at ASC
         LIMIT 1`
      )
        .bind(hash0, hash1)
        .first<SsoProfileRow>();
    }

    if (existing) {
      // Backfill vz_sub (and email_hash if missing) onto the legacy row without changing auth0_sub PK or handle
      if (ssoProfilesHasVzSubColumn && !existing.vz_sub) {
        try {
          await env.DB.prepare(
            `UPDATE sso_profiles
             SET vz_sub = ?,
                 email_hash = COALESCE(email_hash, ?),
                 updated_at = ?
             WHERE auth0_sub = ?`
          )
            .bind(sub, primaryEmailHash, new Date().toISOString(), existing.auth0_sub)
            .run();
        } catch {
          // Ignore non-fatal backfill collision
        }
      }

      return {
        sub,
        profileKey: existing.auth0_sub,
        legacySub: existing.auth0_sub !== sub ? existing.auth0_sub : legacySubClaim,
        handle: existing.handle,
        displayName: existing.display_name || displayName || existing.handle,
        picture,
        email,
        vzMail,
      };
    }

    // 3. Provision a new VZ Menfess profile for first-time Akun VZ users
    const baseHandle = await deriveCandidateHandle(claims);
    const suffix = await shortSubSuffix(sub);

    const attempts = [
      baseHandle,
      `${baseHandle.slice(0, 24)}_${suffix}`,
      `vz_${suffix}_${Math.floor(Date.now() % 1000)}`,
    ];

    for (const candidate of attempts) {
      if (isReservedHandle(candidate)) continue;
      const nowIso = new Date().toISOString();
      try {
        if (ssoProfilesHasVzSubColumn) {
          await env.DB.prepare(
            `INSERT INTO sso_profiles (auth0_sub, vz_sub, handle, display_name, email_hash, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
            .bind(
              sub,
              sub,
              candidate,
              displayName || candidate,
              primaryEmailHash,
              nowIso,
              nowIso
            )
            .run();
        } else {
          await env.DB.prepare(
            `INSERT INTO sso_profiles (auth0_sub, handle, display_name, email_hash, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          )
            .bind(sub, candidate, displayName || candidate, primaryEmailHash, nowIso, nowIso)
            .run();
        }

        return {
          sub,
          profileKey: sub,
          legacySub: legacySubClaim,
          handle: candidate,
          displayName: displayName || candidate,
          picture,
          email,
          vzMail,
        };
      } catch {
        // Unique collision on handle or concurrent insert for this sub
        const raceRow = ssoProfilesHasVzSubColumn
          ? await env.DB.prepare(
              `SELECT auth0_sub, handle, display_name FROM sso_profiles WHERE vz_sub = ? OR auth0_sub = ? LIMIT 1`
            )
              .bind(sub, sub)
              .first<{ auth0_sub: string; handle: string; display_name: string | null }>()
          : await env.DB.prepare(
              `SELECT auth0_sub, handle, display_name FROM sso_profiles WHERE auth0_sub = ? LIMIT 1`
            )
              .bind(sub)
              .first<{ auth0_sub: string; handle: string; display_name: string | null }>();

        if (raceRow) {
          return {
            sub,
            profileKey: raceRow.auth0_sub,
            legacySub: raceRow.auth0_sub !== sub ? raceRow.auth0_sub : legacySubClaim,
            handle: raceRow.handle,
            displayName: raceRow.display_name || displayName || raceRow.handle,
            picture,
            email,
            vzMail,
          };
        }
      }
    }
  } catch {
    // Graceful fallback if database is unavailable
  }

  const fallbackHandle = await deriveCandidateHandle(claims);
  return {
    sub,
    profileKey: sub,
    legacySub: legacySubClaim,
    handle: fallbackHandle,
    displayName: displayName || fallbackHandle,
    picture,
    email,
    vzMail,
  };
}

export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader) return null;
  const match = /^Bearer\s+([A-Za-z0-9._-]+)$/i.exec(authHeader.trim());
  return match ? match[1] : null;
}

/**
 * Cryptographically verifies the Akun VZ Bearer JWT (if provided) and resolves
 * the canonical VZ Menfess profile from D1. Returns null when unauthenticated
 * or when the token is invalid/expired.
 */
export async function resolveAuthUser(
  request: Request,
  env: CloudflareEnv
): Promise<VerifiedAuthUser | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const claims = await verifyVzJwt(token, env);
  if (!claims) return null;

  return resolveOrProvisionProfile(claims, env);
}

/**
 * Returns sub-bound hashes (covering both new VZ sub and legacy Auth0 sub) plus the
 * legacy handle-bound hash so all existing private links remain accessible after migration.
 */
export async function computeVerifiedOwnerSsoHashes(
  auth: VerifiedAuthUser,
  env: CloudflareEnv
): Promise<{ primaryHash: string; matchHashes: string[] }> {
  const primaryHash = await computeScopedHash('owner_sso', `sub:${auth.sub}`, env);
  const hashes = new Set<string>([primaryHash]);

  if (auth.profileKey && auth.profileKey !== auth.sub) {
    hashes.add(await computeScopedHash('owner_sso', `sub:${auth.profileKey}`, env));
  }
  if (auth.legacySub && auth.legacySub !== auth.sub && auth.legacySub !== auth.profileKey) {
    hashes.add(await computeScopedHash('owner_sso', `sub:${auth.legacySub}`, env));
  }
  hashes.add(await computeScopedHash('owner_sso', auth.handle, env));

  return {
    primaryHash,
    matchHashes: Array.from(hashes),
  };
}

/**
 * Checks whether a @handle is already registered to a verified Akun VZ profile.
 * Returns the owning profile key (`auth0_sub`) or null if unclaimed.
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
