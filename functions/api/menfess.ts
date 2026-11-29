import type { PagesFunction } from '../types';
import { resolveAuthUser } from './_auth';
import { checkRateLimit, claimDedupAction } from './_ratelimit';
import {
  ALLOWED_MODES,
  ALLOWED_POST_AUDIENCES,
  checkServerModeration,
  computeSenderHash,
  createId,
  jsonResponse,
  readJsonBody,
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
  sender_hash?: string | null;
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

function isPostCreator(
  post: PostRow,
  viewerHandle: string | null,
  requesterHash: string
): boolean {
  const authorSso = post.author_sso_handle ? post.author_sso_handle.toLowerCase() : null;
  if (viewerHandle && authorSso && authorSso === viewerHandle.toLowerCase()) {
    return true;
  }
  if (post.sender_hash && post.sender_hash === requesterHash) {
    return true;
  }
  return false;
}

function canViewerReadPost(
  post: PostRow,
  viewer: string | null,
  triggerMap: Map<string, CustomTriggerRow>,
  requesterHash?: string
): boolean {
  if (post.status === 'hidden') return false;
  if (post.status === 'scheduled') {
    return requesterHash ? isPostCreator(post, viewer, requesterHash) : false;
  }

  const scope = post.audience_scope || 'everyone';
  if (scope === 'everyone') return true;
  if (!viewer) return false;

  const viewerLower = viewer.toLowerCase();
  const authorSso = post.author_sso_handle ? post.author_sso_handle.toLowerCase() : null;
  if (authorSso && authorSso === viewerLower) return true;

  if (scope === 'owner_only') {
    return false;
  }

  if (scope === 'specific_users') {
    const allowed = safeParseHandleJson(post.audience_handles_json);
    return allowed.includes(viewerLower);
  }

  if (scope === 'trigger_circle') {
    const canonical = stripTriggerBangs(post.trigger_tag);
    const trig = triggerMap.get(canonical);
    if (!trig) return false;
    if (trig.usage_scope === 'public') return true;
    if (trig.owner_handle.toLowerCase() === viewerLower) return true;
    if (trig.usage_scope === 'shared') {
      const shared = safeParseHandleJson(trig.shared_handles_json);
      return shared.includes(viewerLower);
    }
    return false;
  }

  return true;
}

async function loadTriggerMapForWords(
  db: NonNullable<Parameters<PagesFunction>[0]['env']['DB']>,
  canonicalWords: string[]
): Promise<Map<string, CustomTriggerRow>> {
  const triggerMap = new Map<string, CustomTriggerRow>();
  const unique = Array.from(new Set(canonicalWords.filter(Boolean)));
  if (unique.length === 0) return triggerMap;

  try {
    const chunkSize = 40;
    for (let i = 0; i < unique.length; i += chunkSize) {
      const chunk = unique.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const trigRes = await db
        .prepare(
          `SELECT canonical_word, bang_position, display_tag, owner_handle, usage_scope, shared_handles_json, created_at
           FROM custom_triggers
           WHERE canonical_word IN (${placeholders})`
        )
        .bind(...chunk)
        .all<CustomTriggerRow>();
      for (const row of trigRes.results) {
        triggerMap.set(row.canonical_word.toLowerCase(), row);
      }
    }
  } catch {
    // custom_triggers table not migrated yet
  }

  return triggerMap;
}

export const onRequestGet: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const auth = await resolveAuthUser(request, env);
  const viewer = auth?.handle || null;
  const requesterHash = await computeSenderHash(request, env);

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
        `SELECT id, mode, sender_handle, sender_hash, recipient_handle, trigger_tag, body, media_url,
                status, scheduled_at, likes_count, audience_scope, audience_handles_json,
                author_sso_handle, created_at
         FROM menfess_posts
         WHERE status = 'published'
            OR (status = 'scheduled' AND (sender_hash = ? OR (author_sso_handle IS NOT NULL AND author_sso_handle = ?)))
         ORDER BY created_at DESC
         LIMIT 120`
      )
        .bind(requesterHash, viewer || '__none__')
        .all<PostRow>();
      posts = res.results;
    } catch {
      const legacy = await env.DB.prepare(
        `SELECT id, mode, sender_handle, sender_hash, recipient_handle, trigger_tag, body, media_url,
                status, scheduled_at, likes_count, created_at
         FROM menfess_posts
         WHERE status = 'published'
            OR (status = 'scheduled' AND sender_hash = ?)
         ORDER BY created_at DESC
         LIMIT 120`
      )
        .bind(requesterHash)
        .all<PostRow>();
      posts = legacy.results;
    }

    // Load only custom triggers referenced by trigger_circle posts
    const circleWords = posts
      .filter((p) => p.audience_scope === 'trigger_circle')
      .map((p) => stripTriggerBangs(p.trigger_tag));
    const triggerMap = await loadTriggerMapForWords(env.DB, circleWords);

    const visiblePosts = posts.filter((p) =>
      canViewerReadPost(p, viewer, triggerMap, requesterHash)
    );
    const visiblePostIds = visiblePosts.map((p) => p.id);

    // Fetch replies strictly scoped to the visible posts (no global 500 cutoff)
    const repliesByPost = new Map<string, unknown[]>();
    const chunkSize = 40;
    for (let i = 0; i < visiblePostIds.length; i += chunkSize) {
      const chunk = visiblePostIds.slice(i, i + chunkSize);
      const placeholders = chunk.map(() => '?').join(', ');
      const { results: chunkReplies } = await env.DB.prepare(
        `SELECT id, post_id, parent_reply_id, is_anonymous, author_handle, body, likes_count, created_at
         FROM menfess_replies
         WHERE post_id IN (${placeholders})
         ORDER BY created_at ASC`
      )
        .bind(...chunk)
        .all<ReplyRow>();

      for (const r of chunkReplies) {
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
    }

    const mapped = visiblePosts.map((p) => {
      const audienceScope = p.audience_scope || 'everyone';
      const audienceHandles = safeParseHandleJson(p.audience_handles_json);
      const isOwnPost = isPostCreator(p, viewer, requesterHash);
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

  const parsed = await readJsonBody<Record<string, unknown>>(request, 32768);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
  }
  const payload = parsed.data;

  const auth = await resolveAuthUser(request, env);
  const senderHash = await computeSenderHash(request, env);
  const actorKey = auth ? `sub:${auth.sub}` : `ip:${senderHash}`;

  const rl = await checkRateLimit(env, `menfess_post:${actorKey}`, 10, 60);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const mode =
    typeof payload.mode === 'string' && ALLOWED_MODES.has(payload.mode)
      ? payload.mode
      : 'anon_to_anon';

  // Verified Auth0 SSO handle only — never trust client-supplied actorHandle/senderHandle
  const actorHandle = auth?.handle || null;

  if (mode.startsWith('user_') && !auth) {
    return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
  }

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

  const senderHandle = mode.startsWith('user_') ? auth!.handle : null;
  const recipientHandle = mode.endsWith('_user') ? sanitizeHandle(payload.recipientHandle) : null;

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
          isOwnPost: true,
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

  const parsed = await readJsonBody<Record<string, unknown>>(request, 16384);
  if (!parsed.ok) {
    return jsonResponse({ ok: false, error: parsed.error }, parsed.status);
  }
  const payload = parsed.data;

  const auth = await resolveAuthUser(request, env);
  const viewer = auth?.handle || null;
  const senderHash = await computeSenderHash(request, env);
  const actorKey = auth ? `sub:${auth.sub}` : `ip:${senderHash}`;

  const rl = await checkRateLimit(env, `menfess_patch:${actorKey}`, 30, 60);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const action = typeof payload.action === 'string' ? payload.action : '';
  const postId = typeof payload.postId === 'string' ? payload.postId.trim() : '';
  if (!postId) {
    return jsonResponse({ ok: false, error: 'POST_ID_REQUIRED' }, 400);
  }

  try {
    let targetPost: PostRow | null = null;
    try {
      targetPost = await env.DB.prepare(
        `SELECT id, mode, sender_handle, sender_hash, recipient_handle, trigger_tag, body, media_url,
                status, scheduled_at, likes_count, audience_scope, audience_handles_json,
                author_sso_handle, created_at
         FROM menfess_posts
         WHERE id = ?
         LIMIT 1`
      )
        .bind(postId)
        .first<PostRow>();
    } catch {
      targetPost = await env.DB.prepare(
        `SELECT id, mode, sender_handle, sender_hash, recipient_handle, trigger_tag, body, media_url,
                status, scheduled_at, likes_count, created_at
         FROM menfess_posts
         WHERE id = ?
         LIMIT 1`
      )
        .bind(postId)
        .first<PostRow>();
    }

    if (!targetPost) {
      return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    if (action === 'publish_now') {
      if (targetPost.status !== 'scheduled') {
        return jsonResponse({ ok: true, source: 'd1', status: targetPost.status });
      }
      if (!isPostCreator(targetPost, viewer, senderHash)) {
        return jsonResponse({ ok: false, error: 'FORBIDDEN' }, 403);
      }
      await env.DB.prepare(
        `UPDATE menfess_posts SET status = 'published', scheduled_at = NULL WHERE id = ?`
      )
        .bind(postId)
        .run();
      return jsonResponse({ ok: true, source: 'd1', status: 'published' });
    }

    // IDOR guard: ensure target post is published and viewer is authorized to read it
    const triggerMap =
      targetPost.audience_scope === 'trigger_circle'
        ? await loadTriggerMapForWords(env.DB, [stripTriggerBangs(targetPost.trigger_tag)])
        : new Map<string, CustomTriggerRow>();

    if (
      targetPost.status !== 'published' ||
      !canViewerReadPost(targetPost, viewer, triggerMap, senderHash)
    ) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN' }, 403);
    }

    if (action === 'like') {
      const freshLike = await claimDedupAction(env, `mf_like:${postId}:${actorKey}`, 86400);
      if (!freshLike) {
        return jsonResponse({ ok: true, source: 'd1', alreadyLiked: true });
      }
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
      if (requestedNamed && !auth) {
        return jsonResponse({ ok: false, error: 'SSO_REQUIRED' }, 401);
      }
      const authorHandle = requestedNamed ? auth!.handle : null;
      const isAnonymous = !requestedNamed;

      let parentReplyId: string | null = null;
      if (typeof payload.parentReplyId === 'string' && payload.parentReplyId.trim()) {
        const candidateParent = payload.parentReplyId.trim().slice(0, 48);
        const parentRow = await env.DB.prepare(
          `SELECT id FROM menfess_replies WHERE id = ? AND post_id = ? LIMIT 1`
        )
          .bind(candidateParent, postId)
          .first<{ id: string }>();
        if (!parentRow) {
          return jsonResponse({ ok: false, error: 'INVALID_PARENT_REPLY' }, 400);
        }
        parentReplyId = parentRow.id;
      }

      const replyId = createId('rep');
      const createdAt = new Date().toISOString();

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
