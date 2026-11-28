import type { PagesFunction } from '../types';
import {
  ALLOWED_TRIGGER_SCOPES,
  checkServerModeration,
  DEFAULT_TRIGGER_WORDS,
  formatTriggerDisplay,
  jsonResponse,
  normalizeTriggerWord,
  RESERVED_SYSTEM_TRIGGER_WORDS,
  safeParseHandleJson,
  sanitizeHandle,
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
  const viewer = sanitizeHandle(url.searchParams.get('viewer'));

  try {
    // Live availability check mode: GET /api/triggers?check=galbay
    if (checkRaw !== null) {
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

    // List all triggers usable by viewer (public + owned + shared with viewer)
    const { results } = await env.DB.prepare(
      `SELECT canonical_word, bang_position, display_tag, owner_handle, usage_scope, shared_handles_json, created_at
       FROM custom_triggers
       ORDER BY created_at DESC
       LIMIT 300`
    ).all<CustomTriggerRow>();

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

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const ownerHandle = sanitizeHandle(payload.ownerHandle);
  if (!ownerHandle) {
    return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
  }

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

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const ownerHandle = sanitizeHandle(payload.ownerHandle);
  if (!ownerHandle) {
    return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
  }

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

    if (existing.owner_handle.toLowerCase() !== ownerHandle) {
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
       SET bang_position = ?, display_tag = ?, usage_scope = ?, shared_handles_json = ?
       WHERE canonical_word = ?`
    )
      .bind(nextBang, nextDisplay, nextScope, JSON.stringify(nextShared), existing.canonical_word)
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

  let ownerHandle: string | null = null;
  let rawWord: unknown = null;

  const url = new URL(request.url);
  if (url.searchParams.has('canonicalWord') || url.searchParams.has('ownerHandle')) {
    ownerHandle = sanitizeHandle(url.searchParams.get('ownerHandle'));
    rawWord = url.searchParams.get('canonicalWord');
  } else {
    try {
      const payload = (await request.json()) as Record<string, unknown>;
      ownerHandle = sanitizeHandle(payload.ownerHandle);
      rawWord = payload.canonicalWord;
    } catch {
      return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
    }
  }

  if (!ownerHandle) {
    return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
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

    if (existing.owner_handle.toLowerCase() !== ownerHandle) {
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
