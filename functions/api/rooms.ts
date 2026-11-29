import type { PagesFunction } from '../types';
import { resolveAuthUser } from './_auth';
import {
  checkAndSetSlowMode,
  checkRateLimit,
  claimDedupAction,
} from './_ratelimit';
import {
  ALLOWED_REACTIONS,
  checkServerModeration,
  computeSenderHash,
  createId,
  jsonResponse,
  readJsonBody,
} from './_utils';

interface RoomRow {
  slug: string;
  name: string;
  category: string;
  description_id: string;
  description_en: string;
  slow_mode_seconds: number;
  created_by: string;
  created_at: string;
}

interface ChatRow {
  id: string;
  room_slug: string;
  is_anonymous: number;
  author_alias: string;
  author_handle: string | null;
  body: string;
  reply_to_id: string | null;
  reply_to_author: string | null;
  reply_to_excerpt: string | null;
  reactions_json: string;
  created_at: string;
}

function sanitizeSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (slug.length < 2 || slug.length > 32) return null;
  return slug;
}

export const onRequestGet: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  try {
    const url = new URL(request.url);
    const roomSlug = sanitizeSlug(url.searchParams.get('room'));
    const since = url.searchParams.get('since');

    const { results: roomRows } = await env.DB.prepare(
      `SELECT slug, name, category, description_id, description_en, slow_mode_seconds, created_by, created_at
       FROM chat_rooms
       ORDER BY created_at ASC`
    ).all<RoomRow>();

    let messageRows: ChatRow[] = [];
    if (roomSlug && since) {
      const res = await env.DB.prepare(
        `SELECT id, room_slug, is_anonymous, author_alias, author_handle, body,
                reply_to_id, reply_to_author, reply_to_excerpt, reactions_json, created_at
         FROM chat_messages
         WHERE room_slug = ? AND created_at > ?
         ORDER BY created_at ASC
         LIMIT 100`
      )
        .bind(roomSlug, since)
        .all<ChatRow>();
      messageRows = res.results;
    } else if (roomSlug) {
      // Fetch the LATEST 150 messages in this room, then order chronologically ASC
      const res = await env.DB.prepare(
        `SELECT * FROM (
           SELECT id, room_slug, is_anonymous, author_alias, author_handle, body,
                  reply_to_id, reply_to_author, reply_to_excerpt, reactions_json, created_at
           FROM chat_messages
           WHERE room_slug = ?
           ORDER BY created_at DESC
           LIMIT 150
         ) ORDER BY created_at ASC`
      )
        .bind(roomSlug)
        .all<ChatRow>();
      messageRows = res.results;
    } else {
      // Fetch the LATEST 250 messages overall, then order chronologically ASC
      const res = await env.DB.prepare(
        `SELECT * FROM (
           SELECT id, room_slug, is_anonymous, author_alias, author_handle, body,
                  reply_to_id, reply_to_author, reply_to_excerpt, reactions_json, created_at
           FROM chat_messages
           ORDER BY created_at DESC
           LIMIT 250
         ) ORDER BY created_at ASC`
      ).all<ChatRow>();
      messageRows = res.results;
    }

    const rooms = roomRows.map((r) => ({
      slug: r.slug,
      name: r.name,
      category: r.category === 'ecosystem' ? 'ecosystem' : 'community',
      description: {
        id: r.description_id,
        en: r.description_en,
      },
      slowModeSeconds: r.slow_mode_seconds,
      createdBy: r.created_by,
      createdAt: r.created_at,
    }));

    const messages = messageRows.map((m) => {
      let reactions: Record<string, number> = {};
      try {
        const parsed = JSON.parse(m.reactions_json) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (ALLOWED_REACTIONS.has(k) && typeof v === 'number' && Number.isFinite(v)) {
              reactions[k] = v;
            }
          }
        }
      } catch {
        reactions = {};
      }
      return {
        id: m.id,
        roomSlug: m.room_slug,
        isAnonymous: m.is_anonymous === 1,
        authorAlias: m.author_alias,
        authorHandle: m.is_anonymous === 1 ? null : m.author_handle,
        body: m.body,
        replyTo: m.reply_to_id
          ? {
              id: m.reply_to_id,
              author: m.reply_to_author || 'Anonim',
              excerpt: m.reply_to_excerpt || '',
            }
          : null,
        reactions,
        createdAt: m.created_at,
      };
    });

    return jsonResponse({ ok: true, source: 'd1', rooms, messages });
  } catch {
    return jsonResponse({ ok: false, error: 'DATABASE_ERROR' }, 500);
  }
};

export const onRequestPost: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const bodyResult = await readJsonBody<Record<string, unknown>>(request, 16384);
  if (!bodyResult.ok) {
    return jsonResponse({ ok: false, error: bodyResult.error }, bodyResult.status);
  }
  const payload = bodyResult.data;

  const auth = await resolveAuthUser(request, env);
  const senderHash = await computeSenderHash(request, env);
  const actorKey = auth ? `sub:${auth.sub}` : `ip:${senderHash}`;
  const action = typeof payload.action === 'string' ? payload.action : 'message';

  try {
    if (action === 'create_room') {
      const rl = await checkRateLimit(env, `room_create:${actorKey}`, 3, 3600);
      if (!rl.allowed) {
        return jsonResponse(
          { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
          429,
          { 'Retry-After': String(rl.retryAfterSeconds) }
        );
      }

      const slug = sanitizeSlug(payload.name);
      if (!slug) {
        return jsonResponse({ ok: false, error: 'INVALID_ROOM_NAME' }, 400);
      }
      const desc = typeof payload.description === 'string' ? payload.description.trim() : '';
      if (desc.length < 4 || desc.length > 180) {
        return jsonResponse({ ok: false, error: 'INVALID_ROOM_DESCRIPTION' }, 400);
      }
      const modCheck = checkServerModeration(`${slug} ${desc}`);
      if (!modCheck.allowed) {
        return jsonResponse({ ok: false, error: 'SAFETY_POLICY_VIOLATION' }, 422);
      }

      const existing = await env.DB.prepare(
        `SELECT slug FROM chat_rooms WHERE slug = ? LIMIT 1`
      )
        .bind(slug)
        .first<{ slug: string }>();

      if (existing) {
        return jsonResponse({ ok: false, error: 'ROOM_EXISTS' }, 409);
      }

      // User-created channels are strictly 'community'; 'ecosystem' is reserved for official seeded rooms
      const category = 'community';
      const slowMode = Math.min(30, Math.max(0, Number(payload.slowModeSeconds) || 3));
      const createdBy = auth ? auth.handle : 'komunitas';
      const createdAt = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO chat_rooms (slug, name, category, description_id, description_en, slow_mode_seconds, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(slug, slug, category, desc, desc, slowMode, createdBy, createdAt)
        .run();

      return jsonResponse(
        {
          ok: true,
          source: 'd1',
          room: {
            slug,
            name: slug,
            category,
            description: { id: desc, en: desc },
            slowModeSeconds: slowMode,
            createdBy,
            createdAt,
          },
        },
        201
      );
    }

    if (action === 'react') {
      const rl = await checkRateLimit(env, `room_react:${actorKey}`, 40, 60);
      if (!rl.allowed) {
        return jsonResponse(
          { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
          429,
          { 'Retry-After': String(rl.retryAfterSeconds) }
        );
      }

      const messageId = typeof payload.messageId === 'string' ? payload.messageId.trim() : '';
      const emoji = typeof payload.emoji === 'string' ? payload.emoji.trim() : '';
      if (!messageId || !ALLOWED_REACTIONS.has(emoji)) {
        return jsonResponse({ ok: false, error: 'INVALID_REACTION' }, 400);
      }

      const row = await env.DB.prepare(
        `SELECT reactions_json FROM chat_messages WHERE id = ?`
      )
        .bind(messageId)
        .first<{ reactions_json: string }>();

      if (!row) {
        return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
      }

      const reactions: Record<string, number> = Object.create(null);
      try {
        const parsed = JSON.parse(row.reactions_json) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          for (const [key, val] of Object.entries(parsed)) {
            if (ALLOWED_REACTIONS.has(key) && typeof val === 'number' && Number.isFinite(val)) {
              reactions[key] = val;
            }
          }
        }
      } catch {
        // Fallback to empty map
      }

      const freshReaction = await claimDedupAction(
        env,
        `room_react:${messageId}:${emoji}:${actorKey}`,
        86400
      );
      if (!freshReaction) {
        return jsonResponse({ ok: true, source: 'd1', reactions, alreadyReacted: true });
      }

      reactions[emoji] = (reactions[emoji] || 0) + 1;

      await env.DB.prepare(`UPDATE chat_messages SET reactions_json = ? WHERE id = ?`)
        .bind(JSON.stringify(reactions), messageId)
        .run();

      return jsonResponse({ ok: true, source: 'd1', reactions });
    }

    // Default: post message
    const rl = await checkRateLimit(env, `room_msg:${actorKey}`, 25, 60);
    if (!rl.allowed) {
      return jsonResponse(
        { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
        429,
        { 'Retry-After': String(rl.retryAfterSeconds) }
      );
    }

    const roomSlug = sanitizeSlug(payload.roomSlug);
    const body = typeof payload.body === 'string' ? payload.body.trim() : '';
    if (!roomSlug || body.length < 1 || body.length > 600) {
      return jsonResponse({ ok: false, error: 'INVALID_MESSAGE' }, 400);
    }

    const roomRow = await env.DB.prepare(
      `SELECT slug, slow_mode_seconds FROM chat_rooms WHERE slug = ? LIMIT 1`
    )
      .bind(roomSlug)
      .first<{ slug: string; slow_mode_seconds: number }>();

    if (!roomRow) {
      return jsonResponse({ ok: false, error: 'ROOM_NOT_FOUND' }, 404);
    }

    // Enforce room slow-mode server-side via KV
    if (roomRow.slow_mode_seconds > 0) {
      const slow = await checkAndSetSlowMode(
        env,
        `room:${roomRow.slug}`,
        actorKey,
        roomRow.slow_mode_seconds
      );
      if (!slow.allowed) {
        return jsonResponse(
          { ok: false, error: 'SLOW_MODE_ACTIVE', retryAfterSeconds: slow.retryAfterSeconds },
          429,
          { 'Retry-After': String(slow.retryAfterSeconds) }
        );
      }
    }

    const modCheck = checkServerModeration(body);
    if (!modCheck.allowed) {
      return jsonResponse({ ok: false, error: modCheck.reason || 'BLOCKED' }, 422);
    }

    const requestedNamed = payload.isAnonymous === false;
    if (requestedNamed && !auth) {
      return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
    }
    const authorHandle = requestedNamed ? auth!.handle : null;
    const isAnonymous = !requestedNamed;
    const rawAlias = typeof payload.authorAlias === 'string' ? payload.authorAlias.trim() : '';
    const authorAlias = isAnonymous
      ? rawAlias.slice(0, 24) || 'Anon-VZ'
      : `@${authorHandle}`;

    // Authoritative quote lookup in D1 within the same room (prevents quote spoofing)
    let verifiedReplyTo: { id: string; author: string; excerpt: string } | null = null;
    if (
      payload.replyTo &&
      typeof payload.replyTo === 'object' &&
      typeof (payload.replyTo as { id?: unknown }).id === 'string'
    ) {
      const refId = String((payload.replyTo as { id: string }).id).trim().slice(0, 48);
      if (refId) {
        const refRow = await env.DB.prepare(
          `SELECT id, author_alias, body FROM chat_messages WHERE id = ? AND room_slug = ? LIMIT 1`
        )
          .bind(refId, roomRow.slug)
          .first<{ id: string; author_alias: string; body: string }>();
        if (refRow) {
          verifiedReplyTo = {
            id: refRow.id,
            author: refRow.author_alias.slice(0, 32),
            excerpt: refRow.body.slice(0, 120),
          };
        }
      }
    }

    const id = createId('msg');
    const createdAt = new Date().toISOString();

    await env.DB.prepare(
      `INSERT INTO chat_messages
        (id, room_slug, is_anonymous, author_alias, author_handle, sender_hash, body, reply_to_id, reply_to_author, reply_to_excerpt, reactions_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`
    )
      .bind(
        id,
        roomRow.slug,
        isAnonymous ? 1 : 0,
        authorAlias,
        authorHandle,
        senderHash,
        body,
        verifiedReplyTo?.id ?? null,
        verifiedReplyTo?.author ?? null,
        verifiedReplyTo?.excerpt ?? null,
        createdAt
      )
      .run();

    return jsonResponse(
      {
        ok: true,
        source: 'd1',
        message: {
          id,
          roomSlug: roomRow.slug,
          isAnonymous,
          authorAlias,
          authorHandle,
          body,
          replyTo: verifiedReplyTo,
          reactions: {},
          createdAt,
        },
      },
      201
    );
  } catch {
    return jsonResponse({ ok: false, error: 'ROOM_ACTION_FAILED' }, 500);
  }
};
