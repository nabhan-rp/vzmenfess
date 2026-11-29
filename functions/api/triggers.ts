import type { PagesFunction } from '../types';
import { resolveAuthUser } from './_auth';
import { checkRateLimit } from './_ratelimit';
import {
  ALLOWED_TRIGGER_SCOPES,
  checkServerModeration,
  computeSenderHash,
  DEFAULT_TRIGGER_WORDS,
  formatTriggerDisplay,
  jsonResponse,
  normalizeTriggerWord,
  readJsonBody,
  RESERVED_SYSTEM_TRIGGER_WORDS,
  safeParseHandleJson,
  sanitizeHandleList,
} from './_utils';

interface CustomTriggerRow {
  canonical_word: string;
  bang_position: 'prefix' | 'suffix';
  display_tag: string;
  owner_handle: string;
  usage_scope: 'private' | 'shared' | 'public';
  shared_handles_json: string;
  created_at: string;
}

const MAX_TRIGGERS_PER_USER = 25;

function mapTriggerRow(row: CustomTriggerRow) {
  const bangPosition = row.bang_position === 'prefix' ? 'prefix' : 'suffix';
  return {
    canonicalWord: row.canonical_word,
    bangPosition,
    displayTag: row.display_tag || formatTriggerDisplay(row.canonical_word, bangPosition),
    ownerHandle: row.owner_handle,
    usageScope: row.usage_scope,
    sharedHandles: safeParseHandleJson(row.shared_handles_json),
    createdAt: row.created_at,
  };
}

export const onRequestGet: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const url = new URL(request.url);
  const checkRaw = url.searchParams.get('check');
  const auth = await resolveAuthUser(request, env);
  const viewer = auth?.handle?.toLowerCase() || null;

  try {
    // Live availability check mode: GET /api/triggers?check=galbay
    if (checkRaw !== null) {
      const senderHash = await computeSenderHash(request, env);
      const rl = await checkRateLimit(env, `trigger_check:${auth ? auth.sub : senderHash}`, 60, 60);
      if (!rl.allowed) {
        return jsonResponse(
          { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
          429,
          { 'Retry-After': String(rl.retryAfterSeconds) }
        );
      }

      const parsed = normalizeTriggerWord(checkRaw);
      if (!parsed) {
        return jsonResponse({
          ok: true,
          source: 'd1',
          available: false,
          reason: 'INVALID_FORMAT',
          canonicalWord: null,
        });
      }

      if (DEFAULT_TRIGGER_WORDS.has(parsed.canonicalWord)) {
        return jsonResponse({
          ok: true,
          source: 'd1',
          available: false,
          reason: 'BUILTIN_RESERVED',
          canonicalWord: parsed.canonicalWord,
        });
      }

      if (RESERVED_SYSTEM_TRIGGER_WORDS.has(parsed.canonicalWord)) {
        return jsonResponse({
          ok: true,
          source: 'd1',
          available: false,
          reason: 'SYSTEM_RESERVED',
          canonicalWord: parsed.canonicalWord,
        });
      }

      const mod = checkServerModeration(parsed.canonicalWord);
      if (!mod.allowed) {
        return jsonResponse({
          ok: true,
          source: 'd1',
          available: false,
          reason: 'SAFETY_POLICY_VIOLATION',
          canonicalWord: parsed.canonicalWord,
        });
      }

      const existing = await env.DB.prepare(
        `SELECT canonical_word FROM custom_triggers WHERE canonical_word = ? LIMIT 1`
      )
        .bind(parsed.canonicalWord)
        .first<{ canonical_word: string }>();

      return jsonResponse({
        ok: true,
        source: 'd1',
        available: !existing,
        reason: existing ? 'TAKEN' : 'AVAILABLE',
        canonicalWord: parsed.canonicalWord,
      });
    }

    // Scoped SQL queries so triggers never vanish behind a global LIMIT 300
    const stmt = viewer
      ? env.DB.prepare(
          `SELECT canonical_word, bang_position, display_tag, owner_handle, usage_scope, shared_handles_json, created_at
           FROM custom_triggers
           WHERE usage_scope = 'public' OR owner_handle = ? OR usage_scope = 'shared'
           ORDER BY created_at DESC
           LIMIT 500`
        ).bind(viewer)
      : env.DB.prepare(
          `SELECT canonical_word, bang_position, display_tag, owner_handle, usage_scope, shared_handles_json, created_at
           FROM custom_triggers
           WHERE usage_scope = 'public'
           ORDER BY created_at DESC
           LIMIT 200`
        );

    const { results } = await stmt.all<CustomTriggerRow>();

    const visible = results
      .map(mapTriggerRow)
      .filter((t) => {
        if (t.usageScope === 'public') return true;
        if (!viewer) return false;
        if (t.ownerHandle.toLowerCase() === viewer) return true;
        if (t.usageScope === 'shared' && t.sharedHandles.includes(viewer)) return true;
        return false;
      });

    return jsonResponse({ ok: true, source: 'd1', triggers: visible });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('no such table')) {
      return jsonResponse({ ok: false, fallbackRequired: true, reason: 'TABLE_NOT_MIGRATED' }, 503);
    }
    return jsonResponse({ ok: false, error: 'DATABASE_ERROR' }, 500);
  }
};

export const onRequestPost: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const auth = await resolveAuthUser(request, env);
  if (!auth) {
    return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
  }

  const rl = await checkRateLimit(env, `trigger_create:${auth.sub}`, 10, 300);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const bodyResult = await readJsonBody<Record<string, unknown>>(request, 8192);
  if (!bodyResult.ok) {
    return jsonResponse({ ok: false, error: bodyResult.error }, bodyResult.status);
  }
  const payload = bodyResult.data;
  const ownerHandle = auth.handle;

  const parsed = normalizeTriggerWord(payload.word ?? payload.canonicalWord);
  if (!parsed) {
    return jsonResponse({ ok: false, error: 'INVALID_TRIGGER_FORMAT' }, 400);
  }

  if (DEFAULT_TRIGGER_WORDS.has(parsed.canonicalWord)) {
    return jsonResponse({ ok: false, error: 'BUILTIN_RESERVED' }, 409);
  }

  if (RESERVED_SYSTEM_TRIGGER_WORDS.has(parsed.canonicalWord)) {
    return jsonResponse({ ok: false, error: 'SYSTEM_RESERVED' }, 409);
  }

  const mod = checkServerModeration(parsed.canonicalWord);
  if (!mod.allowed) {
    return jsonResponse({ ok: false, error: 'SAFETY_POLICY_VIOLATION' }, 422);
  }

  const bangPosition: 'prefix' | 'suffix' =
    payload.bangPosition === 'prefix' || payload.bangPosition === 'suffix'
      ? payload.bangPosition
      : parsed.inferredPosition || 'suffix';

  const usageScope =
    typeof payload.usageScope === 'string' && ALLOWED_TRIGGER_SCOPES.has(payload.usageScope)
      ? (payload.usageScope as 'private' | 'shared' | 'public')
      : 'private';

  const sharedHandles =
    usageScope === 'shared' ? sanitizeHandleList(payload.sharedHandles, ownerHandle) : [];
  const displayTag = formatTriggerDisplay(parsed.canonicalWord, bangPosition);
  const createdAt = new Date().toISOString();

  try {
    // Prevent trigger squatting: enforce per-account quota
    const ownedCount = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM custom_triggers WHERE owner_handle = ?`
    )
      .bind(ownerHandle)
      .first<{ cnt: number }>();

    if ((ownedCount?.cnt ?? 0) >= MAX_TRIGGERS_PER_USER) {
      return jsonResponse({ ok: false, error: 'TRIGGER_QUOTA_EXCEEDED' }, 429);
    }

    const existing = await env.DB.prepare(
      `SELECT canonical_word FROM custom_triggers WHERE canonical_word = ? LIMIT 1`
    )
      .bind(parsed.canonicalWord)
      .first<{ canonical_word: string }>();

    if (existing) {
      return jsonResponse({ ok: false, error: 'TRIGGER_TAKEN' }, 409);
    }

    await env.DB.prepare(
      `INSERT INTO custom_triggers
        (canonical_word, bang_position, display_tag, owner_handle, usage_scope, shared_handles_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        parsed.canonicalWord,
        bangPosition,
        displayTag,
        ownerHandle,
        usageScope,
        JSON.stringify(sharedHandles),
        createdAt
      )
      .run();

    return jsonResponse(
      {
        ok: true,
        source: 'd1',
        trigger: {
          canonicalWord: parsed.canonicalWord,
          bangPosition,
          displayTag,
          ownerHandle,
          usageScope,
          sharedHandles,
          createdAt,
        },
      },
      201
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('UNIQUE')) {
      return jsonResponse({ ok: false, error: 'TRIGGER_TAKEN' }, 409);
    }
    if (message.includes('no such table')) {
      return jsonResponse({ ok: false, fallbackRequired: true, reason: 'TABLE_NOT_MIGRATED' }, 503);
    }
    return jsonResponse({ ok: false, error: 'INSERT_FAILED' }, 500);
  }
};

export const onRequestPatch: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const auth = await resolveAuthUser(request, env);
  if (!auth) {
    return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
  }

  const rl = await checkRateLimit(env, `trigger_mutate:${auth.sub}`, 20, 300);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const bodyResult = await readJsonBody<Record<string, unknown>>(request, 8192);
  if (!bodyResult.ok) {
    return jsonResponse({ ok: false, error: bodyResult.error }, bodyResult.status);
  }
  const payload = bodyResult.data;
  const ownerHandle = auth.handle;

  const parsed = normalizeTriggerWord(payload.canonicalWord);
  if (!parsed) {
    return jsonResponse({ ok: false, error: 'INVALID_TRIGGER_FORMAT' }, 400);
  }

  try {
    const existing = await env.DB.prepare(
      `SELECT canonical_word, bang_position, display_tag, owner_handle, usage_scope, shared_handles_json, created_at
       FROM custom_triggers
       WHERE canonical_word = ?
       LIMIT 1`
    )
      .bind(parsed.canonicalWord)
      .first<CustomTriggerRow>();

    if (!existing) {
      return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    if (existing.owner_handle.toLowerCase() !== ownerHandle.toLowerCase()) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN' }, 403);
    }

    const nextBang: 'prefix' | 'suffix' =
      payload.bangPosition === 'prefix' || payload.bangPosition === 'suffix'
        ? payload.bangPosition
        : existing.bang_position;

    const nextScope =
      typeof payload.usageScope === 'string' && ALLOWED_TRIGGER_SCOPES.has(payload.usageScope)
        ? (payload.usageScope as 'private' | 'shared' | 'public')
        : existing.usage_scope;

    const nextShared =
      nextScope === 'shared'
        ? payload.sharedHandles !== undefined
          ? sanitizeHandleList(payload.sharedHandles, ownerHandle)
          : safeParseHandleJson(existing.shared_handles_json)
        : [];

    const nextDisplay = formatTriggerDisplay(existing.canonical_word, nextBang);

    await env.DB.prepare(
      `UPDATE custom_triggers
       SET bang_position = ?, display_tag = ?, usage_scope = ?, shared_handles_json = ?, updated_at = ?
       WHERE canonical_word = ?`
    )
      .bind(
        nextBang,
        nextDisplay,
        nextScope,
        JSON.stringify(nextShared),
        new Date().toISOString(),
        existing.canonical_word
      )
      .run();

    return jsonResponse({
      ok: true,
      source: 'd1',
      trigger: {
        canonicalWord: existing.canonical_word,
        bangPosition: nextBang,
        displayTag: nextDisplay,
        ownerHandle: existing.owner_handle,
        usageScope: nextScope,
        sharedHandles: nextShared,
        createdAt: existing.created_at,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('no such table')) {
      return jsonResponse({ ok: false, fallbackRequired: true, reason: 'TABLE_NOT_MIGRATED' }, 503);
    }
    return jsonResponse({ ok: false, error: 'UPDATE_FAILED' }, 500);
  }
};

export const onRequestDelete: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const auth = await resolveAuthUser(request, env);
  if (!auth) {
    return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
  }

  const rl = await checkRateLimit(env, `trigger_mutate:${auth.sub}`, 20, 300);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  let rawWord: unknown = null;
  const url = new URL(request.url);
  if (url.searchParams.has('canonicalWord')) {
    rawWord = url.searchParams.get('canonicalWord');
  } else {
    const bodyResult = await readJsonBody<Record<string, unknown>>(request, 4096);
    if (!bodyResult.ok) {
      return jsonResponse({ ok: false, error: bodyResult.error }, bodyResult.status);
    }
    rawWord = bodyResult.data.canonicalWord;
  }

  const parsed = normalizeTriggerWord(rawWord);
  if (!parsed) {
    return jsonResponse({ ok: false, error: 'INVALID_TRIGGER_FORMAT' }, 400);
  }

  try {
    const existing = await env.DB.prepare(
      `SELECT owner_handle FROM custom_triggers WHERE canonical_word = ? LIMIT 1`
    )
      .bind(parsed.canonicalWord)
      .first<{ owner_handle: string }>();

    if (!existing) {
      return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    if (existing.owner_handle.toLowerCase() !== auth.handle.toLowerCase()) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN' }, 403);
    }

    await env.DB.prepare(`DELETE FROM custom_triggers WHERE canonical_word = ?`)
      .bind(parsed.canonicalWord)
      .run();

    return jsonResponse({ ok: true, source: 'd1', deleted: parsed.canonicalWord });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('no such table')) {
      return jsonResponse({ ok: false, fallbackRequired: true, reason: 'TABLE_NOT_MIGRATED' }, 503);
    }
    return jsonResponse({ ok: false, error: 'DELETE_FAILED' }, 500);
  }
};
