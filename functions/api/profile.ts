import type { PagesContext } from '../types';
import { ensureSsoProfilesTable, resolveAuthUser } from './_auth';
import { checkRateLimit } from './_ratelimit';
import {
  computeScopedHash,
  isReservedHandle,
  jsonResponse,
  readJsonBody,
  sanitizeHandle,
} from './_utils';

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const auth = await resolveAuthUser(request, env);
  if (!auth) {
    return jsonResponse({ ok: false, error: 'AUTH_REQUIRED' }, 401);
  }

  return jsonResponse({
    ok: true,
    profile: {
      sub: auth.sub,
      handle: auth.handle,
      displayName: auth.displayName,
      picture: auth.picture,
      email: auth.email || auth.vzMail,
    },
  });
}

export async function onRequestPatch({ request, env }: PagesContext): Promise<Response> {
  const auth = await resolveAuthUser(request, env);
  if (!auth) {
    return jsonResponse({ ok: false, error: 'AUTH_REQUIRED' }, 401);
  }
  if (!env.DB) {
    return jsonResponse({ ok: false, error: 'STORAGE_NOT_CONFIGURED' }, 503);
  }

  const rl = await checkRateLimit(env, `profile_patch:${auth.sub}`, 10, 900);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const parsed = await readJsonBody<Record<string, unknown>>(request, 4096);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
  }
  const body = parsed.data;

  const nextHandle =
    body.handle !== undefined ? sanitizeHandle(body.handle) : auth.handle;
  if (!nextHandle) {
    return jsonResponse({ ok: false, error: 'INVALID_HANDLE' }, 400);
  }
  if (isReservedHandle(nextHandle)) {
    return jsonResponse({ ok: false, error: 'RESERVED_HANDLE' }, 400);
  }

  const nextDisplayName =
    typeof body.displayName === 'string' && body.displayName.trim()
      ? body.displayName.trim().slice(0, 64)
      : auth.displayName;

  const previousHandle = auth.handle;
  const profileKey = auth.profileKey || auth.sub;
  const nowIso = new Date().toISOString();

  try {
    const ready = await ensureSsoProfilesTable(env.DB);
    if (!ready) {
      return jsonResponse({ ok: false, error: 'PROFILE_TABLE_UNAVAILABLE' }, 500);
    }

    const conflict = await env.DB.prepare(
      `SELECT auth0_sub FROM sso_profiles WHERE handle = ? AND auth0_sub != ? LIMIT 1`
    )
      .bind(nextHandle, profileKey)
      .first<{ auth0_sub: string }>();

    if (conflict) {
      return jsonResponse({ ok: false, error: 'HANDLE_TAKEN' }, 409);
    }

    const emailForHash = auth.email || auth.vzMail;
    const emailHash = emailForHash
      ? await computeScopedHash('owner_sso', `email:${emailForHash.toLowerCase()}`, env)
      : null;

    await env.DB.prepare(
      `INSERT INTO sso_profiles (auth0_sub, vz_sub, handle, display_name, email_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(auth0_sub) DO UPDATE SET
         vz_sub = COALESCE(sso_profiles.vz_sub, excluded.vz_sub),
         handle = excluded.handle,
         display_name = excluded.display_name,
         email_hash = COALESCE(sso_profiles.email_hash, excluded.email_hash),
         updated_at = excluded.updated_at`
    )
      .bind(profileKey, auth.sub, nextHandle, nextDisplayName, emailHash, nowIso, nowIso)
      .run();

    // Best-effort sync of VZ Menfess-local ownership references when user renames their Menfess handle.
    // Global Akun VZ identity (accounts.vz.gay / myaccount.vz.gay / profile.vz.gay) is NEVER touched.
    if (previousHandle && previousHandle !== nextHandle) {
      try {
        await env.DB.prepare(
          `UPDATE custom_triggers SET owner_handle = ?, updated_at = ? WHERE owner_handle = ?`
        )
          .bind(nextHandle, nowIso, previousHandle)
          .run();
      } catch {
        // Ignore if custom_triggers table is not migrated yet
      }
      try {
        await env.DB.prepare(
          `UPDATE menfess_posts SET author_sso_handle = ? WHERE author_sso_handle = ?`
        )
          .bind(nextHandle, previousHandle)
          .run();
      } catch {
        // Ignore if author_sso_handle column is not migrated yet
      }
    }

    return jsonResponse({
      ok: true,
      previousHandle,
      profile: {
        sub: auth.sub,
        handle: nextHandle,
        displayName: nextDisplayName,
        picture: auth.picture,
        email: auth.email || auth.vzMail,
      },
    });
  } catch {
    return jsonResponse({ ok: false, error: 'PROFILE_UPDATE_FAILED' }, 500);
  }
}
