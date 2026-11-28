import type { PagesFunction } from '../types';
import {
  ALLOWED_MODES,
  checkServerModeration,
  computeSenderHash,
  createId,
  jsonResponse,
  sanitizeHandle,
} from './_utils';

interface QaRow {
  id: string;
  pool: string;
  mode: string;
  sender_handle: string | null;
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
          `SELECT id, pool, mode, sender_handle, recipient_handle, question, answer, answered_by,
                  status, scheduled_at, cross_posted_id, answered_at, created_at
           FROM qa_messages
           WHERE recipient_handle = ? OR pool = 'random'
           ORDER BY created_at DESC
           LIMIT 120`
        ).bind(recipient)
      : env.DB.prepare(
          `SELECT id, pool, mode, sender_handle, recipient_handle, question, answer, answered_by,
                  status, scheduled_at, cross_posted_id, answered_at, created_at
           FROM qa_messages
           ORDER BY created_at DESC
           LIMIT 120`
        );

    const { results } = await stmt.all<QaRow>();

    const messages = results.map((row) => ({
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

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const pool = payload.pool === 'personal' ? 'personal' : 'random';
  const mode =
    typeof payload.mode === 'string' && ALLOWED_MODES.has(payload.mode)
      ? payload.mode
      : pool === 'personal'
        ? 'anon_to_user'
        : 'anon_to_anon';

  const question = typeof payload.question === 'string' ? payload.question.trim() : '';
  if (question.length < 3 || question.length > 700) {
    return jsonResponse({ ok: false, error: 'QUESTION_LENGTH_INVALID' }, 400);
  }

  const modCheck = checkServerModeration(question);
  if (!modCheck.allowed) {
    return jsonResponse({ ok: false, error: modCheck.reason || 'BLOCKED' }, 422);
  }

  const senderHandle = mode.startsWith('user_') ? sanitizeHandle(payload.senderHandle) : null;
  const recipientHandle =
    pool === 'personal' || mode.endsWith('_user')
      ? sanitizeHandle(payload.recipientHandle)
      : null;

  if (mode.startsWith('user_') && !senderHandle) {
    return jsonResponse({ ok: false, error: 'SENDER_HANDLE_REQUIRED' }, 400);
  }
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
  const senderHash = await computeSenderHash(request, env);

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

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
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

    const actorHandle = sanitizeHandle(payload.actorHandle);

    // Ownership check for personal inbox mutations
    if (
      existing.pool === 'personal' &&
      existing.recipient_handle &&
      actorHandle !== existing.recipient_handle
    ) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN_OWNER_MISMATCH' }, 403);
    }

    if (action === 'answer') {
      const answer = typeof payload.answer === 'string' ? payload.answer.trim() : '';
      if (answer.length < 1 || answer.length > 1000) {
        return jsonResponse({ ok: false, error: 'ANSWER_LENGTH_INVALID' }, 400);
      }

      const modCheck = checkServerModeration(answer);
      if (!modCheck.allowed) {
        return jsonResponse({ ok: false, error: modCheck.reason || 'BLOCKED' }, 422);
      }

      const answeredAt = new Date().toISOString();
      const answeredBy = actorHandle || 'anonim';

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
