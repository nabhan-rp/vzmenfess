import type { PagesFunction } from '../types';
import { resolveAuthUser } from './_auth';
import { checkRateLimit } from './_ratelimit';
import {
  ALLOWED_MODES,
  checkServerModeration,
  computeSenderHash,
  createId,
  jsonResponse,
  readJsonBody,
  sanitizeHandle,
} from './_utils';

interface QaRow {
  id: string;
  pool: string;
  mode: string;
  sender_handle: string | null;
  sender_hash?: string | null;
  recipient_handle: string | null;
  question: string;
  answer: string | null;
  answered_by: string | null;
  status: string;
  scheduled_at: string | null;
  cross_posted_id: string | null;
  answered_at: string | null;
  created_at: string;
}

export const onRequestGet: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const auth = await resolveAuthUser(request, env);
  const viewerHandle = auth?.handle?.toLowerCase() || null;
  const requesterHash = await computeSenderHash(request, env);

  try {
    const nowIso = new Date().toISOString();
    await env.DB.prepare(
      `UPDATE qa_messages
       SET status = 'pending'
       WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?`
    )
      .bind(nowIso)
      .run();

    const url = new URL(request.url);
    const recipient = sanitizeHandle(url.searchParams.get('username'));

    const stmt = recipient
      ? env.DB.prepare(
          `SELECT id, pool, mode, sender_handle, sender_hash, recipient_handle, question, answer, answered_by,
                  status, scheduled_at, cross_posted_id, answered_at, created_at
           FROM qa_messages
           WHERE (recipient_handle = ? OR pool = 'random')
           ORDER BY created_at DESC
           LIMIT 150`
        ).bind(recipient)
      : env.DB.prepare(
          `SELECT id, pool, mode, sender_handle, sender_hash, recipient_handle, question, answer, answered_by,
                  status, scheduled_at, cross_posted_id, answered_at, created_at
           FROM qa_messages
           WHERE status IN ('pending', 'answered')
              OR (pool = 'personal' AND recipient_handle = ?)
              OR (status = 'scheduled' AND sender_hash = ?)
           ORDER BY created_at DESC
           LIMIT 150`
        ).bind(viewerHandle || '__none__', requesterHash);

    const { results } = await stmt.all<QaRow>();

    // Strict server-side filtering: hidden & scheduled Q&A items are NEVER leaked publicly
    const visibleRows = results.filter((row) => {
      const isRecipientOwner = Boolean(
        viewerHandle &&
          row.pool === 'personal' &&
          row.recipient_handle &&
          row.recipient_handle.toLowerCase() === viewerHandle
      );
      if (row.status === 'hidden') {
        return isRecipientOwner;
      }
      if (row.status === 'scheduled') {
        return isRecipientOwner || (Boolean(row.sender_hash) && row.sender_hash === requesterHash);
      }
      return true;
    });

    const messages = visibleRows.map((row) => ({
      id: row.id,
      pool: row.pool,
      mode: row.mode,
      senderHandle: row.mode.startsWith('anon_') ? null : row.sender_handle,
      recipientHandle: row.recipient_handle,
      question: row.question,
      answer: row.answer,
      answeredBy: row.answered_by,
      status: row.status,
      scheduledAt: row.scheduled_at,
      crossPostedId: row.cross_posted_id,
      answeredAt: row.answered_at,
      createdAt: row.created_at,
    }));

    return jsonResponse({ ok: true, source: 'd1', messages });
  } catch {
    return jsonResponse({ ok: false, error: 'DATABASE_ERROR' }, 500);
  }
};

export const onRequestPost: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const parsed = await readJsonBody<Record<string, unknown>>(request, 16384);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
  }
  const payload = parsed.data;

  const auth = await resolveAuthUser(request, env);
  const senderHash = await computeSenderHash(request, env);
  const actorKey = auth ? `sub:${auth.sub}` : `ip:${senderHash}`;

  const rl = await checkRateLimit(env, `inbox_post:${actorKey}`, 12, 60);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const pool = payload.pool === 'personal' ? 'personal' : 'random';
  const mode =
    typeof payload.mode === 'string' && ALLOWED_MODES.has(payload.mode)
      ? payload.mode
      : pool === 'personal'
        ? 'anon_to_user'
        : 'anon_to_anon';

  if (mode.startsWith('user_') && !auth) {
    return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
  }

  const question = typeof payload.question === 'string' ? payload.question.trim() : '';
  if (question.length < 3 || question.length > 700) {
    return jsonResponse({ ok: false, error: 'QUESTION_LENGTH_INVALID' }, 400);
  }

  const modCheck = checkServerModeration(question);
  if (!modCheck.allowed) {
    return jsonResponse({ ok: false, error: modCheck.reason || 'BLOCKED' }, 422);
  }

  const senderHandle = mode.startsWith('user_') ? auth!.handle : null;
  const recipientHandle =
    pool === 'personal' || mode.endsWith('_user')
      ? sanitizeHandle(payload.recipientHandle)
      : null;

  if ((pool === 'personal' || mode.endsWith('_user')) && !recipientHandle) {
    return jsonResponse({ ok: false, error: 'RECIPIENT_HANDLE_REQUIRED' }, 400);
  }

  let scheduledAt: string | null = null;
  let status: 'pending' | 'scheduled' = 'pending';
  if (typeof payload.scheduledAt === 'string' && payload.scheduledAt.trim()) {
    const parsedDate = new Date(payload.scheduledAt);
    if (!Number.isNaN(parsedDate.getTime()) && parsedDate.getTime() > Date.now() + 30_000) {
      scheduledAt = parsedDate.toISOString();
      status = 'scheduled';
    }
  }

  const id = createId('qa');
  const createdAt = new Date().toISOString();

  try {
    await env.DB.prepare(
      `INSERT INTO qa_messages
        (id, pool, mode, sender_handle, sender_hash, recipient_handle, question, status, scheduled_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        pool,
        mode,
        senderHandle,
        senderHash,
        recipientHandle,
        question,
        status,
        scheduledAt,
        createdAt
      )
      .run();

    return jsonResponse(
      {
        ok: true,
        source: 'd1',
        message: {
          id,
          pool,
          mode,
          senderHandle,
          recipientHandle,
          question,
          answer: null,
          answeredBy: null,
          status,
          scheduledAt,
          crossPostedId: null,
          answeredAt: null,
          createdAt,
        },
      },
      201
    );
  } catch {
    return jsonResponse({ ok: false, error: 'INSERT_FAILED' }, 500);
  }
};

export const onRequestPatch: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const parsed = await readJsonBody<Record<string, unknown>>(request, 16384);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
  }
  const payload = parsed.data;

  const auth = await resolveAuthUser(request, env);
  const senderHash = await computeSenderHash(request, env);
  const actorKey = auth ? `sub:${auth.sub}` : `ip:${senderHash}`;

  const rl = await checkRateLimit(env, `inbox_patch:${actorKey}`, 20, 60);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const id = typeof payload.id === 'string' ? payload.id.trim() : '';
  const action = typeof payload.action === 'string' ? payload.action : '';
  if (!id) {
    return jsonResponse({ ok: false, error: 'ID_REQUIRED' }, 400);
  }

  try {
    const existing = await env.DB.prepare(
      `SELECT id, pool, recipient_handle, status FROM qa_messages WHERE id = ?`
    )
      .bind(id)
      .first<{ id: string; pool: string; recipient_handle: string | null; status: string }>();

    if (!existing) {
      return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    // Strict verified Auth0 ownership check for personal inbox mutations
    if (existing.pool === 'personal') {
      if (!auth) {
        return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
      }
      if (
        !existing.recipient_handle ||
        auth.handle.toLowerCase() !== existing.recipient_handle.toLowerCase()
      ) {
        return jsonResponse({ ok: false, error: 'FORBIDDEN_OWNER_MISMATCH' }, 403);
      }
    }

    if (action === 'answer') {
      if (existing.status === 'hidden' && existing.pool !== 'personal') {
        return jsonResponse({ ok: false, error: 'FORBIDDEN' }, 403);
      }

      const answer = typeof payload.answer === 'string' ? payload.answer.trim() : '';
      if (answer.length < 1 || answer.length > 1000) {
        return jsonResponse({ ok: false, error: 'ANSWER_LENGTH_INVALID' }, 400);
      }

      const modCheck = checkServerModeration(answer);
      if (!modCheck.allowed) {
        return jsonResponse({ ok: false, error: modCheck.reason || 'BLOCKED' }, 422);
      }

      const answeredAt = new Date().toISOString();
      const answeredBy = auth ? auth.handle : 'anonim';

      await env.DB.prepare(
        `UPDATE qa_messages
         SET answer = ?, answered_by = ?, status = 'answered', answered_at = ?
         WHERE id = ?`
      )
        .bind(answer, answeredBy, answeredAt, id)
        .run();

      return jsonResponse({ ok: true, source: 'd1', answeredAt, answeredBy });
    }

    if (action === 'hide' || action === 'restore') {
      // Only the verified owner of a personal inbox can hide/restore their own inbox items
      if (existing.pool !== 'personal') {
        return jsonResponse({ ok: false, error: 'FORBIDDEN' }, 403);
      }
      const nextStatus = action === 'hide' ? 'hidden' : 'pending';
      await env.DB.prepare(`UPDATE qa_messages SET status = ? WHERE id = ?`)
        .bind(nextStatus, id)
        .run();
      return jsonResponse({ ok: true, source: 'd1', status: nextStatus });
    }

    return jsonResponse({ ok: false, error: 'UNSUPPORTED_ACTION' }, 400);
  } catch {
    return jsonResponse({ ok: false, error: 'UPDATE_FAILED' }, 500);
  }
};
