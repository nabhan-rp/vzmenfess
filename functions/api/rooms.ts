import type { PagesFunction } from '../types';
import {
  checkServerModeration,
  computeSenderHash,
  createId,
  jsonResponse,
  sanitizeHandle,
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
      const res = await env.DB.prepare(
        `SELECT id, room_slug, is_anonymous, author_alias, author_handle, body,
                reply_to_id, reply_to_author, reply_to_excerpt, reactions_json, created_at
         FROM chat_messages
         WHERE room_slug = ?
         ORDER BY created_at ASC
         LIMIT 150`
      )
        .bind(roomSlug)
        .all<ChatRow>();
      messageRows = res.results;
    } else {
      const res = await env.DB.prepare(
        `SELECT id, room_slug, is_anonymous, author_alias, author_handle, body,
                reply_to_id, reply_to_author, reply_to_excerpt, reactions_json, created_at
         FROM chat_messages
         ORDER BY created_at ASC
         LIMIT 250`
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
        reactions = JSON.parse(m.reactions_json) as Record<string, number>;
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

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  const action = typeof payload.action === 'string' ? payload.action : 'message';

  try {
    if (action === 'create_room') {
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

      const category = payload.category === 'ecosystem' ? 'ecosystem' : 'community';
      const slowMode = Math.min(30, Math.max(0, Number(payload.slowModeSeconds) || 3));
      const createdBy = sanitizeHandle(payload.createdBy) || 'komunitas';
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
      const ALLOWED_REACTIONS = new Set(['👍', '❤️', '🔥', '😂', '🙌', '✨', '👀', '🙏']);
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
      reactions[emoji] = (reactions[emoji] || 0) + 1;

      await env.DB.prepare(`UPDATE chat_messages SET reactions_json = ? WHERE id = ?`)
        .bind(JSON.stringify(reactions), messageId)
        .run();

      return jsonResponse({ ok: true, source: 'd1', reactions });
    }

    // Default: post message
    const roomSlug = sanitizeSlug(payload.roomSlug);
    const body = typeof payload.body === 'string' ? payload.body.trim() : '';
    if (!roomSlug || body.length < 1 || body.length > 600) {
      return jsonResponse({ ok: false, error: 'INVALID_MESSAGE' }, 400);
    }

    const modCheck = checkServerModeration(body);
    if (!modCheck.allowed) {
      return jsonResponse({ ok: false, error: modCheck.reason || 'BLOCKED' }, 422);
    }

    const requestedNamed = payload.isAnonymous === false;
    const authorHandle = requestedNamed ? sanitizeHandle(payload.authorHandle) : null;
    if (requestedNamed && !authorHandle) {
      return jsonResponse({ ok: false, error: 'AUTHOR_HANDLE_REQUIRED' }, 400);
    }
    const isAnonymous = !requestedNamed;
    const rawAlias = typeof payload.authorAlias === 'string' ? payload.authorAlias.trim() : '';
    const authorAlias = isAnonymous
      ? rawAlias.slice(0, 24) || 'Anon-VZ'
      : `@${authorHandle}`;

    const replyTo =
      payload.replyTo && typeof payload.replyTo === 'object'
        ? (payload.replyTo as { id?: string; author?: string; excerpt?: string })
        : null;

    const id = createId('msg');
    const createdAt = new Date().toISOString();
    const senderHash = await computeSenderHash(request, env);

    await env.DB.prepare(
      `INSERT INTO chat_messages
        (id, room_slug, is_anonymous, author_alias, author_handle, sender_hash, body, reply_to_id, reply_to_author, reply_to_excerpt, reactions_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)`
    )
      .bind(
        id,
        roomSlug,
        isAnonymous ? 1 : 0,
        authorAlias,
        authorHandle,
        senderHash,
        body,
        replyTo?.id ? String(replyTo.id).slice(0, 48) : null,
        replyTo?.author ? String(replyTo.author).slice(0, 32) : null,
        replyTo?.excerpt ? String(replyTo.excerpt).slice(0, 120) : null,
        createdAt
      )
      .run();

    return jsonResponse(
      {
        ok: true,
        source: 'd1',
        message: {
          id,
          roomSlug,
          isAnonymous,
          authorAlias,
          authorHandle,
          body,
          replyTo: replyTo?.id
            ? {
                id: String(replyTo.id),
                author: String(replyTo.author || 'Anonim'),
                excerpt: String(replyTo.excerpt || ''),
              }
            : null,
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
