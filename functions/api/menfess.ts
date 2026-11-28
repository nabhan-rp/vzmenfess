import type { PagesFunction } from '../types';
import {
  ALLOWED_MODES,
  ALLOWED_POST_AUDIENCES,
  checkServerModeration,
  computeSenderHash,
  createId,
  jsonResponse,
  resolveAuthorizedTrigger,
  safeParseHandleJson,
  sanitizeHandle,
  sanitizeHandleList,
  stripTriggerBangs,
  validateOptionalHttpUrl,
  type CustomTriggerRow,
} from './_utils';

interface PostRow {
  id: string;
  mode: string;
  sender_handle: string | null;
  recipient_handle: string | null;
  trigger_tag: string;
  body: string;
  media_url: string | null;
  status: string;
  scheduled_at: string | null;
  likes_count: number;
  audience_scope?: string | null;
  audience_handles_json?: string | null;
  author_sso_handle?: string | null;
  created_at: string;
}

interface ReplyRow {
  id: string;
  post_id: string;
  parent_reply_id: string | null;
  is_anonymous: number;
  author_handle: string | null;
  body: string;
  likes_count: number;
  created_at: string;
}

function canViewerReadPost(
  post: PostRow,
  viewer: string | null,
  triggerMap: Map<string, CustomTriggerRow>
): boolean {
  const scope = post.audience_scope || 'everyone';
  if (scope === 'everyone') return true;
  if (!viewer) return false;

  const authorSso = post.author_sso_handle ? post.author_sso_handle.toLowerCase() : null;
  if (authorSso && authorSso === viewer) return true;

  if (scope === 'owner_only') {
    return false;
  }

  if (scope === 'specific_users') {
    const allowed = safeParseHandleJson(post.audience_handles_json);
    return allowed.includes(viewer);
  }

  if (scope === 'trigger_circle') {
    const canonical = stripTriggerBangs(post.trigger_tag);
    const trig = triggerMap.get(canonical);
    if (!trig) return false;
    if (trig.usage_scope === 'public') return true;
    if (trig.owner_handle.toLowerCase() === viewer) return true;
    if (trig.usage_scope === 'shared') {
      const shared = safeParseHandleJson(trig.shared_handles_json);
      return shared.includes(viewer);
    }
    return false;
  }

  return true;
}

export const onRequestGet: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const url = new URL(request.url);
  const viewer = sanitizeHandle(url.searchParams.get('viewer'));

  try {
    const nowIso = new Date().toISOString();

    // Auto-publish scheduled posts whose drop time has arrived
    await env.DB.prepare(
      `UPDATE menfess_posts
       SET status = 'published'
       WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?`
    )
      .bind(nowIso)
      .run();

    let posts: PostRow[] = [];
    try {
      const res = await env.DB.prepare(
        `SELECT id, mode, sender_handle, recipient_handle, trigger_tag, body, media_url,
                status, scheduled_at, likes_count, audience_scope, audience_handles_json,
                author_sso_handle, created_at
         FROM menfess_posts
         WHERE status IN ('published', 'scheduled')
         ORDER BY created_at DESC
         LIMIT 120`
      ).all<PostRow>();
      posts = res.results;
    } catch {
      // Defensive fallback for existing D1 tables before audience columns are migrated
      const legacy = await env.DB.prepare(
        `SELECT id, mode, sender_handle, recipient_handle, trigger_tag, body, media_url,
                status, scheduled_at, likes_count, created_at
         FROM menfess_posts
         WHERE status IN ('published', 'scheduled')
         ORDER BY created_at DESC
         LIMIT 120`
      ).all<PostRow>();
      posts = legacy.results;
    }

    // Load custom triggers map for trigger_circle membership evaluation
    const triggerMap = new Map<string, CustomTriggerRow>();
    try {
      const trigRes = await env.DB.prepare(
        `SELECT canonical_word, bang_position, display_tag, owner_handle, usage_scope, shared_handles_json, created_at
         FROM custom_triggers
         LIMIT 400`
      ).all<CustomTriggerRow>();
      for (const row of trigRes.results) {
        triggerMap.set(row.canonical_word.toLowerCase(), row);
      }
    } catch {
      // custom_triggers table not migrated yet
    }

    const visiblePosts = posts.filter((p) => canViewerReadPost(p, viewer, triggerMap));
    const visiblePostIds = new Set(visiblePosts.map((p) => p.id));

    const { results: replies } = await env.DB.prepare(
      `SELECT id, post_id, parent_reply_id, is_anonymous, author_handle, body, likes_count, created_at
       FROM menfess_replies
       ORDER BY created_at ASC
       LIMIT 500`
    ).all<ReplyRow>();

    const repliesByPost = new Map<string, unknown[]>();
    for (const r of replies) {
      if (!visiblePostIds.has(r.post_id)) continue;
      const list = repliesByPost.get(r.post_id) || [];
      list.push({
        id: r.id,
        postId: r.post_id,
        parentReplyId: r.parent_reply_id,
        isAnonymous: r.is_anonymous === 1,
        authorHandle: r.is_anonymous === 1 ? null : r.author_handle,
        body: r.body,
        likesCount: r.likes_count,
        createdAt: r.created_at,
      });
      repliesByPost.set(r.post_id, list);
    }

    const mapped = visiblePosts.map((p) => {
      const audienceScope = p.audience_scope || 'everyone';
      const audienceHandles = safeParseHandleJson(p.audience_handles_json);
      const isOwnPost = Boolean(
        viewer && p.author_sso_handle && p.author_sso_handle.toLowerCase() === viewer
      );
      return {
        id: p.id,
        mode: p.mode,
        senderHandle: p.mode.startsWith('anon_') ? null : p.sender_handle,
        recipientHandle: p.mode.endsWith('_user') ? p.recipient_handle : null,
        triggerTag: p.trigger_tag,
        body: p.body,
        mediaUrl: p.media_url,
        status: p.status,
        scheduledAt: p.scheduled_at,
        likesCount: p.likes_count,
        audienceScope,
        audienceHandles,
        isOwnPost,
        createdAt: p.created_at,
        replies: repliesByPost.get(p.id) || [],
      };
    });

    return jsonResponse({ ok: true, source: 'd1', posts: mapped });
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

  const mode =
    typeof payload.mode === 'string' && ALLOWED_MODES.has(payload.mode)
      ? payload.mode
      : 'anon_to_anon';

  const actorHandle = sanitizeHandle(payload.actorHandle ?? payload.authorSsoHandle);
  const resolvedTrigger = await resolveAuthorizedTrigger(env, payload.triggerTag, actorHandle);
  if (!resolvedTrigger.allowed) {
    return jsonResponse(
      { ok: false, error: resolvedTrigger.reason || 'TRIGGER_FORBIDDEN' },
      403
    );
  }
  const triggerTag = resolvedTrigger.displayTag;

  const body = typeof payload.body === 'string' ? payload.body.trim() : '';
  if (body.length < 3 || body.length > 1000) {
    return jsonResponse({ ok: false, error: 'BODY_LENGTH_INVALID' }, 400);
  }

  const modCheck = checkServerModeration(body);
  if (!modCheck.allowed) {
    return jsonResponse({ ok: false, error: modCheck.reason || 'BLOCKED' }, 422);
  }

  const senderHandle = mode.startsWith('user_') ? sanitizeHandle(payload.senderHandle) : null;
  const recipientHandle = mode.endsWith('_user') ? sanitizeHandle(payload.recipientHandle) : null;

  if (mode.startsWith('user_') && !senderHandle) {
    return jsonResponse({ ok: false, error: 'SENDER_HANDLE_REQUIRED' }, 400);
  }
  if (mode.endsWith('_user') && !recipientHandle) {
    return jsonResponse({ ok: false, error: 'RECIPIENT_HANDLE_REQUIRED' }, 400);
  }

  const mediaUrl = payload.mediaUrl ? validateOptionalHttpUrl(payload.mediaUrl) : null;
  if (payload.mediaUrl && !mediaUrl) {
    return jsonResponse({ ok: false, error: 'INVALID_MEDIA_URL' }, 400);
  }

  const rawAudience =
    typeof payload.audienceScope === 'string' && ALLOWED_POST_AUDIENCES.has(payload.audienceScope)
      ? payload.audienceScope
      : 'everyone';

  // Non-SSO guests can only publish publicly
  const audienceScope = actorHandle ? rawAudience : 'everyone';
  const audienceHandles =
    audienceScope === 'specific_users'
      ? sanitizeHandleList(payload.audienceHandles, actorHandle)
      : [];

  if (audienceScope === 'specific_users' && audienceHandles.length === 0) {
    return jsonResponse({ ok: false, error: 'AUDIENCE_HANDLES_REQUIRED' }, 400);
  }

  let scheduledAt: string | null = null;
  let status: 'published' | 'scheduled' = 'published';
  if (typeof payload.scheduledAt === 'string' && payload.scheduledAt.trim()) {
    const parsedDate = new Date(payload.scheduledAt);
    if (!Number.isNaN(parsedDate.getTime()) && parsedDate.getTime() > Date.now() + 30_000) {
      scheduledAt = parsedDate.toISOString();
      status = 'scheduled';
    }
  }

  const id = createId('mf');
  const createdAt = new Date().toISOString();
  const senderHash = await computeSenderHash(request, env);

  try {
    try {
      await env.DB.prepare(
        `INSERT INTO menfess_posts
          (id, mode, sender_handle, sender_hash, recipient_handle, trigger_tag, body, media_url,
           status, scheduled_at, likes_count, audience_scope, audience_handles_json, author_sso_handle, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      )
        .bind(
          id,
          mode,
          senderHandle,
          senderHash,
          recipientHandle,
          triggerTag,
          body,
          mediaUrl,
          status,
          scheduledAt,
          audienceScope,
          JSON.stringify(audienceHandles),
          actorHandle,
          createdAt
        )
        .run();
    } catch (insertErr) {
      const msg = insertErr instanceof Error ? insertErr.message : '';
      // Fallback for legacy schema ONLY when post is public ('everyone')
      if (audienceScope === 'everyone' && msg.includes('no column named')) {
        await env.DB.prepare(
          `INSERT INTO menfess_posts
            (id, mode, sender_handle, sender_hash, recipient_handle, trigger_tag, body, media_url, status, scheduled_at, likes_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
        )
          .bind(
            id,
            mode,
            senderHandle,
            senderHash,
            recipientHandle,
            triggerTag,
            body,
            mediaUrl,
            status,
            scheduledAt,
            createdAt
          )
          .run();
      } else {
        throw insertErr;
      }
    }

    return jsonResponse(
      {
        ok: true,
        source: 'd1',
        post: {
          id,
          mode,
          senderHandle,
          recipientHandle,
          triggerTag,
          body,
          mediaUrl,
          status,
          scheduledAt,
          likesCount: 0,
          audienceScope,
          audienceHandles,
          isOwnPost: Boolean(actorHandle),
          createdAt,
          replies: [],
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

  const action = typeof payload.action === 'string' ? payload.action : '';
  const postId = typeof payload.postId === 'string' ? payload.postId.trim() : '';
  if (!postId) {
    return jsonResponse({ ok: false, error: 'POST_ID_REQUIRED' }, 400);
  }

  try {
    if (action === 'like') {
      await env.DB.prepare(
        `UPDATE menfess_posts SET likes_count = likes_count + 1 WHERE id = ?`
      )
        .bind(postId)
        .run();
      return jsonResponse({ ok: true, source: 'd1' });
    }

    if (action === 'reply') {
      const body = typeof payload.body === 'string' ? payload.body.trim() : '';
      if (body.length < 1 || body.length > 600) {
        return jsonResponse({ ok: false, error: 'REPLY_LENGTH_INVALID' }, 400);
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
      const parentReplyId =
        typeof payload.parentReplyId === 'string' && payload.parentReplyId.trim()
          ? payload.parentReplyId.trim().slice(0, 48)
          : null;

      const replyId = createId('rep');
      const createdAt = new Date().toISOString();
      const senderHash = await computeSenderHash(request, env);

      await env.DB.prepare(
        `INSERT INTO menfess_replies
          (id, post_id, parent_reply_id, is_anonymous, author_handle, sender_hash, body, likes_count, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
        .bind(
          replyId,
          postId,
          parentReplyId,
          isAnonymous ? 1 : 0,
          authorHandle,
          senderHash,
          body,
          createdAt
        )
        .run();

      return jsonResponse(
        {
          ok: true,
          source: 'd1',
          reply: {
            id: replyId,
            postId,
            parentReplyId,
            isAnonymous,
            authorHandle,
            body,
            likesCount: 0,
            createdAt,
          },
        },
        201
      );
    }

    return jsonResponse({ ok: false, error: 'UNSUPPORTED_ACTION' }, 400);
  } catch {
    return jsonResponse({ ok: false, error: 'UPDATE_FAILED' }, 500);
  }
};
