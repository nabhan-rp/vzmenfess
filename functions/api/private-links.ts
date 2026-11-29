import type { PagesFunction } from '../types';
import {
  computeVerifiedOwnerSsoHashes,
  resolveAuthUser,
  type VerifiedAuthUser,
} from './_auth';
import {
  checkAndSetSlowMode,
  checkRateLimit,
  checkSecretLockout,
  claimDedupAction,
  clearSecretFailures,
  recordSecretFailure,
} from './_ratelimit';
import {
  ALLOWED_PRIVATE_MODULES,
  ALLOWED_REACTIONS,
  ALLOWED_VISIBILITIES,
  checkServerModeration,
  computeScopedHash,
  computeSenderHash,
  constantTimeEqual,
  createId,
  generateManageKey,
  generateRandomSlug,
  hashPinPbkdf2,
  jsonResponse,
  readJsonBody,
  resolveAuthorizedTrigger,
  sanitizePrivateSlug,
  validateOptionalHttpUrl,
  verifyPinHash,
} from './_utils';

interface PrivateLinkRow {
  slug: string;
  module_type: 'qa' | 'menfess' | 'chat' | 'card_prompt';
  title: string;
  prompt: string;
  display_alias: string;
  visibility: 'owner_only' | 'answered_public' | 'link_holders';
  pin_hash: string | null;
  manage_key_hash: string;
  owner_sso_hash: string | null;
  expires_at: string | null;
  is_closed: number;
  slow_mode_seconds: number;
  created_at: string;
}

interface PrivateItemRow {
  id: string;
  link_slug: string;
  parent_id: string | null;
  sender_alias: string;
  trigger_tag: string | null;
  body: string;
  media_url: string | null;
  owner_reply: string | null;
  owner_replied_at: string | null;
  is_published: number;
  is_hidden: number;
  scheduled_at: string | null;
  reply_to_id: string | null;
  reply_to_author: string | null;
  reply_to_excerpt: string | null;
  likes_count: number;
  reactions_json: string;
  created_at: string;
}

function isLinkExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).getTime();
  return !Number.isNaN(ts) && ts <= Date.now();
}

function computeExpiresAt(preset: unknown): string | null {
  const now = Date.now();
  if (preset === '24h') return new Date(now + 24 * 60 * 60 * 1000).toISOString();
  if (preset === '7d') return new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
  if (preset === '30d') return new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  return null;
}

function mapPublicLink(row: PrivateLinkRow, itemCount?: number) {
  // STRICT ZERO-LEAK: never serialize manage_key_hash, pin_hash, or owner_sso_hash
  return {
    slug: row.slug,
    moduleType: row.module_type,
    title: row.title,
    prompt: row.prompt,
    displayAlias: row.display_alias,
    visibility: row.visibility,
    hasPin: Boolean(row.pin_hash),
    expiresAt: row.expires_at,
    isClosed: row.is_closed === 1,
    isExpired: isLinkExpired(row.expires_at),
    slowModeSeconds: row.slow_mode_seconds,
    createdAt: row.created_at,
    itemCount: typeof itemCount === 'number' ? itemCount : undefined,
  };
}

function mapPublicItem(row: PrivateItemRow) {
  let reactions: Record<string, number> = {};
  try {
    const parsed = JSON.parse(row.reactions_json) as Record<string, unknown>;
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
    id: row.id,
    linkSlug: row.link_slug,
    parentId: row.parent_id,
    senderAlias: row.sender_alias,
    triggerTag: row.trigger_tag,
    body: row.body,
    mediaUrl: row.media_url,
    ownerReply: row.owner_reply,
    ownerRepliedAt: row.owner_replied_at,
    isPublished: row.is_published === 1,
    isHidden: row.is_hidden === 1,
    scheduledAt: row.scheduled_at,
    replyTo: row.reply_to_id
      ? {
          id: row.reply_to_id,
          author: row.reply_to_author || 'Anonim',
          excerpt: row.reply_to_excerpt || '',
        }
      : null,
    likesCount: row.likes_count,
    reactions,
    createdAt: row.created_at,
  };
}

async function verifyIsOwner(
  row: PrivateLinkRow,
  request: Request,
  env: Parameters<PagesFunction>[0]['env'],
  auth: VerifiedAuthUser | null,
  senderHash: string,
  explicitManageKey?: string | null
): Promise<{ isOwner: boolean; lockedOut?: boolean; retryAfterSeconds?: number }> {
  // 1. Cryptographically verified Auth0 SSO owner check (supports sub-hash + legacy handle-hash)
  if (auth && row.owner_sso_hash) {
    const { matchHashes } = await computeVerifiedOwnerSsoHashes(auth, env);
    for (const candidateHash of matchHashes) {
      if (constantTimeEqual(candidateHash, row.owner_sso_hash)) {
        return { isOwner: true };
      }
    }
  }

  // 2. Manage Key check with KV brute-force lockout protection
  const manageKey = (explicitManageKey || request.headers.get('X-VZ-Manage-Key') || '').trim();
  if (manageKey) {
    const lock = await checkSecretLockout(env, 'manage_key', row.slug, senderHash);
    if (lock.locked) {
      return { isOwner: false, lockedOut: true, retryAfterSeconds: lock.retryAfterSeconds };
    }
    const hash = await computeScopedHash('manage_key', manageKey, env);
    if (constantTimeEqual(hash, row.manage_key_hash)) {
      await clearSecretFailures(env, 'manage_key', row.slug, senderHash);
      return { isOwner: true };
    }
    await recordSecretFailure(env, 'manage_key', row.slug, senderHash);
  }

  return { isOwner: false };
}

async function verifyLinkPinWithLockout(
  row: PrivateLinkRow,
  providedPin: string,
  env: Parameters<PagesFunction>[0]['env'],
  senderHash: string
): Promise<{ valid: boolean; lockedOut?: boolean; retryAfterSeconds?: number }> {
  if (!row.pin_hash) return { valid: true };
  if (!providedPin.trim()) return { valid: false };

  const lock = await checkSecretLockout(env, 'pin', row.slug, senderHash);
  if (lock.locked) {
    return { valid: false, lockedOut: true, retryAfterSeconds: lock.retryAfterSeconds };
  }

  const matched = await verifyPinHash(providedPin, row.pin_hash, env);
  if (matched) {
    await clearSecretFailures(env, 'pin', row.slug, senderHash);
    return { valid: true };
  }

  const failure = await recordSecretFailure(env, 'pin', row.slug, senderHash);
  return {
    valid: false,
    lockedOut: failure.locked,
    retryAfterSeconds: failure.retryAfterSeconds,
  };
}

export const onRequestGet: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const url = new URL(request.url);
  const slugParam = sanitizePrivateSlug(url.searchParams.get('slug'));
  const scope = url.searchParams.get('scope');
  const auth = await resolveAuthUser(request, env);
  const senderHash = await computeSenderHash(request, env);

  try {
    // Vault sync for verified Auth0 SSO owner ONLY (never trust unsigned X-VZ-Owner-Handle)
    if (scope === 'vault') {
      if (!auth) {
        return jsonResponse({ ok: true, source: 'd1', links: [] });
      }
      const { matchHashes } = await computeVerifiedOwnerSsoHashes(auth, env);
      const { results } = await env.DB.prepare(
        `SELECT l.*,
                (SELECT COUNT(*) FROM private_link_items i WHERE i.link_slug = l.slug AND i.is_hidden = 0) AS item_count
         FROM private_links l
         WHERE l.owner_sso_hash IN (?, ?)
         ORDER BY l.created_at DESC
         LIMIT 100`
      )
        .bind(matchHashes[0], matchHashes[1])
        .all<PrivateLinkRow & { item_count: number }>();

      return jsonResponse({
        ok: true,
        source: 'd1',
        links: results.map((r) => mapPublicLink(r, r.item_count)),
      });
    }

    // Single private link view (/q/$slug, /m/$slug, /c/$slug, /k/$slug)
    if (!slugParam) {
      return jsonResponse({ ok: false, error: 'SLUG_REQUIRED' }, 400);
    }

    const row = await env.DB.prepare(`SELECT * FROM private_links WHERE slug = ?`)
      .bind(slugParam)
      .first<PrivateLinkRow>();

    if (!row) {
      return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    const ownerCheck = await verifyIsOwner(row, request, env, auth, senderHash);
    if (ownerCheck.lockedOut) {
      return jsonResponse(
        {
          ok: false,
          error: 'MANAGE_KEY_LOCKED_OUT',
          retryAfterSeconds: ownerCheck.retryAfterSeconds,
        },
        429,
        { 'Retry-After': String(ownerCheck.retryAfterSeconds || 900) }
      );
    }

    const isOwner = ownerCheck.isOwner;
    let pinUnlocked = !row.pin_hash || isOwner;

    if (!pinUnlocked) {
      const providedPin = (request.headers.get('X-VZ-Pin') || '').trim();
      if (providedPin) {
        const pinCheck = await verifyLinkPinWithLockout(row, providedPin, env, senderHash);
        if (pinCheck.lockedOut) {
          return jsonResponse(
            {
              ok: false,
              error: 'PIN_LOCKED_OUT',
              retryAfterSeconds: pinCheck.retryAfterSeconds,
            },
            429,
            { 'Retry-After': String(pinCheck.retryAfterSeconds || 900) }
          );
        }
        pinUnlocked = pinCheck.valid;
      }
    }

    // Never expose itemCount when link is PIN-locked
    if (!pinUnlocked) {
      return jsonResponse({
        ok: true,
        source: 'd1',
        link: mapPublicLink(row, undefined),
        isOwner: false,
        locked: true,
        items: [],
      });
    }

    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM private_link_items WHERE link_slug = ? AND is_hidden = 0`
    )
      .bind(row.slug)
      .first<{ cnt: number }>();

    const publicLink = mapPublicLink(row, countRow?.cnt ?? 0);

    // Filter hidden items in SQL for non-owners so visible items aren't pushed past LIMIT 200
    const itemStmt = isOwner
      ? env.DB.prepare(
          `SELECT id, link_slug, parent_id, sender_alias, trigger_tag, body, media_url,
                  owner_reply, owner_replied_at, is_published, is_hidden, scheduled_at,
                  reply_to_id, reply_to_author, reply_to_excerpt, likes_count, reactions_json, created_at
           FROM private_link_items
           WHERE link_slug = ?
           ORDER BY created_at DESC
           LIMIT 200`
        ).bind(row.slug)
      : env.DB.prepare(
          `SELECT id, link_slug, parent_id, sender_alias, trigger_tag, body, media_url,
                  owner_reply, owner_replied_at, is_published, is_hidden, scheduled_at,
                  reply_to_id, reply_to_author, reply_to_excerpt, likes_count, reactions_json, created_at
           FROM private_link_items
           WHERE link_slug = ? AND is_hidden = 0
           ORDER BY created_at DESC
           LIMIT 200`
        ).bind(row.slug);

    const { results: itemRows } = await itemStmt.all<PrivateItemRow>();

    const nowMs = Date.now();
    const visibleItems = itemRows
      .filter((item) => {
        if (isOwner) return true;
        if (item.is_hidden === 1) return false;
        if (item.scheduled_at && new Date(item.scheduled_at).getTime() > nowMs) return false;
        if (row.visibility === 'owner_only') return false;
        if (row.visibility === 'answered_public') {
          return item.is_published === 1 || Boolean(item.owner_reply);
        }
        return true;
      })
      .map(mapPublicItem);

    return jsonResponse({
      ok: true,
      source: 'd1',
      link: publicLink,
      isOwner,
      locked: false,
      items: visibleItems,
    });
  } catch {
    return jsonResponse({ ok: false, error: 'DATABASE_ERROR' }, 500);
  }
};

export const onRequestPost: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const bodyResult = await readJsonBody<Record<string, unknown>>(request, 32768);
  if (!bodyResult.ok) {
    return jsonResponse({ ok: false, error: bodyResult.error }, bodyResult.status);
  }
  const payload = bodyResult.data;

  const auth = await resolveAuthUser(request, env);
  const senderHash = await computeSenderHash(request, env);
  const actorKey = auth ? `sub:${auth.sub}` : `ip:${senderHash}`;
  const action = typeof payload.action === 'string' ? payload.action : 'create_link';

  try {
    // 1. Create a brand new private link
    if (action === 'create_link') {
      const rl = await checkRateLimit(env, `plink_create:${actorKey}`, 8, 600);
      if (!rl.allowed) {
        return jsonResponse(
          { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
          429,
          { 'Retry-After': String(rl.retryAfterSeconds) }
        );
      }

      const moduleType =
        typeof payload.moduleType === 'string' && ALLOWED_PRIVATE_MODULES.has(payload.moduleType)
          ? (payload.moduleType as PrivateLinkRow['module_type'])
          : 'qa';
      const title = typeof payload.title === 'string' ? payload.title.trim() : '';
      const prompt = typeof payload.prompt === 'string' ? payload.prompt.trim() : '';
      const displayAliasRaw =
        typeof payload.displayAlias === 'string' ? payload.displayAlias.trim() : '';
      const displayAlias = displayAliasRaw.slice(0, 32) || 'Pemilik Link';

      if (title.length < 2 || title.length > 90) {
        return jsonResponse({ ok: false, error: 'INVALID_TITLE' }, 400);
      }
      if (prompt.length < 3 || prompt.length > 320) {
        return jsonResponse({ ok: false, error: 'INVALID_PROMPT' }, 400);
      }

      const modCheck = checkServerModeration(`${title} ${prompt} ${displayAlias}`);
      if (!modCheck.allowed) {
        return jsonResponse({ ok: false, error: 'SAFETY_POLICY_VIOLATION' }, 422);
      }

      const visibility =
        typeof payload.visibility === 'string' && ALLOWED_VISIBILITIES.has(payload.visibility)
          ? (payload.visibility as PrivateLinkRow['visibility'])
          : moduleType === 'qa' || moduleType === 'card_prompt'
            ? 'answered_public'
            : 'link_holders';

      let slug = '';
      if (typeof payload.customSlug === 'string' && payload.customSlug.trim()) {
        const sanitized = sanitizePrivateSlug(payload.customSlug);
        if (!sanitized) {
          return jsonResponse({ ok: false, error: 'INVALID_CUSTOM_SLUG' }, 400);
        }
        const exists = await env.DB.prepare(`SELECT slug FROM private_links WHERE slug = ?`)
          .bind(sanitized)
          .first<{ slug: string }>();
        if (exists) {
          return jsonResponse({ ok: false, error: 'SLUG_ALREADY_TAKEN' }, 409);
        }
        slug = sanitized;
      } else {
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const candidate = generateRandomSlug(8);
          const exists = await env.DB.prepare(`SELECT slug FROM private_links WHERE slug = ?`)
            .bind(candidate)
            .first<{ slug: string }>();
          if (!exists) {
            slug = candidate;
            break;
          }
        }
        if (!slug) {
          return jsonResponse({ ok: false, error: 'SLUG_GENERATION_FAILED' }, 500);
        }
      }

      const rawPin = typeof payload.pin === 'string' ? payload.pin.trim() : '';
      if (rawPin && (rawPin.length < 4 || rawPin.length > 12)) {
        return jsonResponse({ ok: false, error: 'INVALID_PIN_LENGTH' }, 400);
      }
      // PBKDF2-SHA256 (100,000 iterations + per-link 16-byte random salt)
      const pinHash = rawPin ? await hashPinPbkdf2(rawPin, env) : null;

      const manageKey = generateManageKey();
      const manageKeyHash = await computeScopedHash('manage_key', manageKey, env);

      // Hidden verified Auth0 SSO linkage (never exposed to public/visitors)
      let ownerSsoHash: string | null = null;
      if (auth) {
        const { primaryHash } = await computeVerifiedOwnerSsoHashes(auth, env);
        ownerSsoHash = primaryHash;
      }

      const expiresAt = computeExpiresAt(payload.expiresIn);
      const slowModeSeconds = Math.min(30, Math.max(0, Number(payload.slowModeSeconds) || 3));
      const createdAt = new Date().toISOString();

      await env.DB.prepare(
        `INSERT INTO private_links
          (slug, module_type, title, prompt, display_alias, visibility, pin_hash, manage_key_hash, owner_sso_hash, expires_at, is_closed, slow_mode_seconds, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
        .bind(
          slug,
          moduleType,
          title,
          prompt,
          displayAlias,
          visibility,
          pinHash,
          manageKeyHash,
          ownerSsoHash,
          expiresAt,
          slowModeSeconds,
          createdAt
        )
        .run();

      return jsonResponse(
        {
          ok: true,
          source: 'd1',
          manageKey,
          link: {
            slug,
            moduleType,
            title,
            prompt,
            displayAlias,
            visibility,
            hasPin: Boolean(pinHash),
            expiresAt,
            isClosed: false,
            isExpired: false,
            slowModeSeconds,
            createdAt,
            itemCount: 0,
          },
        },
        201
      );
    }

    // 2. Submit an item (Q&A message, Private Menfess post/reply, Private Chat message, Card prompt response)
    if (action === 'submit_item') {
      const rl = await checkRateLimit(env, `plink_submit:${actorKey}`, 15, 60);
      if (!rl.allowed) {
        return jsonResponse(
          { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
          429,
          { 'Retry-After': String(rl.retryAfterSeconds) }
        );
      }

      const slug = sanitizePrivateSlug(payload.slug);
      if (!slug) {
        return jsonResponse({ ok: false, error: 'SLUG_REQUIRED' }, 400);
      }

      const row = await env.DB.prepare(`SELECT * FROM private_links WHERE slug = ?`)
        .bind(slug)
        .first<PrivateLinkRow>();
      if (!row) {
        return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
      }
      if (row.is_closed === 1 || isLinkExpired(row.expires_at)) {
        return jsonResponse({ ok: false, error: 'LINK_CLOSED_OR_EXPIRED' }, 403);
      }

      const ownerCheck = await verifyIsOwner(row, request, env, auth, senderHash);
      if (ownerCheck.lockedOut) {
        return jsonResponse(
          {
            ok: false,
            error: 'MANAGE_KEY_LOCKED_OUT',
            retryAfterSeconds: ownerCheck.retryAfterSeconds,
          },
          429,
          { 'Retry-After': String(ownerCheck.retryAfterSeconds || 900) }
        );
      }
      const isOwner = ownerCheck.isOwner;

      if (row.pin_hash && !isOwner) {
        const providedPin = (
          request.headers.get('X-VZ-Pin') ||
          (typeof payload.pin === 'string' ? payload.pin : '')
        ).trim();
        const pinCheck = await verifyLinkPinWithLockout(row, providedPin, env, senderHash);
        if (pinCheck.lockedOut) {
          return jsonResponse(
            {
              ok: false,
              error: 'PIN_LOCKED_OUT',
              retryAfterSeconds: pinCheck.retryAfterSeconds,
            },
            429,
            { 'Retry-After': String(pinCheck.retryAfterSeconds || 900) }
          );
        }
        if (!pinCheck.valid) {
          return jsonResponse({ ok: false, error: 'PIN_REQUIRED' }, 403);
        }
      }

      // Enforce server-side slow-mode for non-owner chat/submissions
      if (!isOwner && row.slow_mode_seconds > 0) {
        const slow = await checkAndSetSlowMode(
          env,
          `plink:${row.slug}`,
          actorKey,
          row.slow_mode_seconds
        );
        if (!slow.allowed) {
          return jsonResponse(
            { ok: false, error: 'SLOW_MODE_ACTIVE', retryAfterSeconds: slow.retryAfterSeconds },
            429,
            { 'Retry-After': String(slow.retryAfterSeconds) }
          );
        }
      }

      const body = typeof payload.body === 'string' ? payload.body.trim() : '';
      if (body.length < 1 || body.length > 1000) {
        return jsonResponse({ ok: false, error: 'BODY_LENGTH_INVALID' }, 400);
      }

      const modCheck = checkServerModeration(body);
      if (!modCheck.allowed) {
        return jsonResponse({ ok: false, error: 'SAFETY_POLICY_VIOLATION' }, 422);
      }

      const mediaUrl = payload.mediaUrl ? validateOptionalHttpUrl(payload.mediaUrl) : null;
      if (payload.mediaUrl && !mediaUrl) {
        return jsonResponse({ ok: false, error: 'INVALID_MEDIA_URL' }, 400);
      }

      let triggerTag: string | null = null;
      if (typeof payload.triggerTag === 'string' && payload.triggerTag.trim()) {
        const resolved = await resolveAuthorizedTrigger(
          env,
          payload.triggerTag,
          auth?.handle || null
        );
        if (!resolved.allowed) {
          return jsonResponse(
            { ok: false, error: resolved.reason || 'TRIGGER_FORBIDDEN' },
            403
          );
        }
        triggerTag = resolved.displayTag;
      }

      const senderAliasRaw =
        typeof payload.senderAlias === 'string' ? payload.senderAlias.trim() : '';
      const senderAlias = senderAliasRaw.slice(0, 24) || 'Anonim';

      // Verify parentId belongs to this exact link_slug
      let parentId: string | null = null;
      if (typeof payload.parentId === 'string' && payload.parentId.trim()) {
        const candidateParent = payload.parentId.trim().slice(0, 48);
        const parentRow = await env.DB.prepare(
          `SELECT id FROM private_link_items WHERE id = ? AND link_slug = ? AND is_hidden = 0 LIMIT 1`
        )
          .bind(candidateParent, row.slug)
          .first<{ id: string }>();
        if (!parentRow) {
          return jsonResponse({ ok: false, error: 'INVALID_PARENT_ITEM' }, 400);
        }
        parentId = parentRow.id;
      }

      let scheduledAt: string | null = null;
      if (typeof payload.scheduledAt === 'string' && payload.scheduledAt.trim()) {
        const parsedDate = new Date(payload.scheduledAt);
        if (!Number.isNaN(parsedDate.getTime()) && parsedDate.getTime() > Date.now() + 30_000) {
          scheduledAt = parsedDate.toISOString();
        }
      }

      // Authoritative replyTo quote lookup in D1 (prevents spoofed quote author/excerpt)
      let verifiedReplyTo: { id: string; author: string; excerpt: string } | null = null;
      if (
        payload.replyTo &&
        typeof payload.replyTo === 'object' &&
        typeof (payload.replyTo as { id?: unknown }).id === 'string'
      ) {
        const refId = String((payload.replyTo as { id: string }).id).trim().slice(0, 48);
        if (refId) {
          const refRow = await env.DB.prepare(
            `SELECT id, sender_alias, body FROM private_link_items WHERE id = ? AND link_slug = ? AND is_hidden = 0 LIMIT 1`
          )
            .bind(refId, row.slug)
            .first<{ id: string; sender_alias: string; body: string }>();
          if (refRow) {
            verifiedReplyTo = {
              id: refRow.id,
              author: refRow.sender_alias.slice(0, 32),
              excerpt: refRow.body.slice(0, 120),
            };
          }
        }
      }

      const id = createId('pli');
      const createdAt = new Date().toISOString();
      const isPublished = row.visibility === 'link_holders' ? 1 : 0;

      await env.DB.prepare(
        `INSERT INTO private_link_items
          (id, link_slug, parent_id, sender_alias, sender_hash, trigger_tag, body, media_url, is_published, is_hidden, scheduled_at, reply_to_id, reply_to_author, reply_to_excerpt, likes_count, reactions_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 0, '{}', ?)`
      )
        .bind(
          id,
          row.slug,
          parentId,
          senderAlias,
          senderHash,
          triggerTag,
          body,
          mediaUrl,
          isPublished,
          scheduledAt,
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
          item: {
            id,
            linkSlug: row.slug,
            parentId,
            senderAlias,
            triggerTag,
            body,
            mediaUrl,
            ownerReply: null,
            ownerRepliedAt: null,
            isPublished: isPublished === 1,
            isHidden: false,
            scheduledAt,
            replyTo: verifiedReplyTo,
            likesCount: 0,
            reactions: {},
            createdAt,
          },
        },
        201
      );
    }

    // 3. Verify PIN explicitly (with KV brute-force lockout)
    if (action === 'verify_pin') {
      const slug = sanitizePrivateSlug(payload.slug);
      const pin = typeof payload.pin === 'string' ? payload.pin.trim() : '';
      if (!slug || !pin) {
        return jsonResponse({ ok: false, error: 'PIN_REQUIRED' }, 400);
      }

      const lock = await checkSecretLockout(env, 'pin', slug, senderHash);
      if (lock.locked) {
        return jsonResponse(
          { ok: false, error: 'PIN_LOCKED_OUT', retryAfterSeconds: lock.retryAfterSeconds },
          429,
          { 'Retry-After': String(lock.retryAfterSeconds) }
        );
      }

      const row = await env.DB.prepare(`SELECT * FROM private_links WHERE slug = ?`)
        .bind(slug)
        .first<PrivateLinkRow>();
      if (!row) {
        return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
      }
      if (!row.pin_hash) {
        return jsonResponse({ ok: true, valid: true });
      }

      const check = await verifyLinkPinWithLockout(row, pin, env, senderHash);
      if (check.lockedOut) {
        return jsonResponse(
          { ok: false, error: 'PIN_LOCKED_OUT', retryAfterSeconds: check.retryAfterSeconds },
          429,
          { 'Retry-After': String(check.retryAfterSeconds || 900) }
        );
      }
      return jsonResponse({ ok: true, valid: check.valid });
    }

    // 4. Verify Manage Key explicitly (with KV brute-force lockout)
    if (action === 'verify_manage_key') {
      const slug = sanitizePrivateSlug(payload.slug);
      const manageKey = typeof payload.manageKey === 'string' ? payload.manageKey.trim() : '';
      if (!slug || !manageKey) {
        return jsonResponse({ ok: false, error: 'MANAGE_KEY_REQUIRED' }, 400);
      }

      const lock = await checkSecretLockout(env, 'manage_key', slug, senderHash);
      if (lock.locked) {
        return jsonResponse(
          {
            ok: false,
            error: 'MANAGE_KEY_LOCKED_OUT',
            retryAfterSeconds: lock.retryAfterSeconds,
          },
          429,
          { 'Retry-After': String(lock.retryAfterSeconds) }
        );
      }

      const row = await env.DB.prepare(`SELECT * FROM private_links WHERE slug = ?`)
        .bind(slug)
        .first<PrivateLinkRow>();
      if (!row) {
        return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
      }

      const hash = await computeScopedHash('manage_key', manageKey, env);
      const valid = constantTimeEqual(hash, row.manage_key_hash);
      if (valid) {
        await clearSecretFailures(env, 'manage_key', slug, senderHash);
      } else {
        const failure = await recordSecretFailure(env, 'manage_key', slug, senderHash);
        if (failure.locked) {
          return jsonResponse(
            {
              ok: false,
              error: 'MANAGE_KEY_LOCKED_OUT',
              retryAfterSeconds: failure.retryAfterSeconds,
            },
            429,
            { 'Retry-After': String(failure.retryAfterSeconds) }
          );
        }
      }

      return jsonResponse({
        ok: true,
        valid,
        link: valid ? mapPublicLink(row) : undefined,
      });
    }

    return jsonResponse({ ok: false, error: 'UNSUPPORTED_ACTION' }, 400);
  } catch {
    return jsonResponse({ ok: false, error: 'OPERATION_FAILED' }, 500);
  }
};

export const onRequestPatch: PagesFunction = async ({ request, env }) => {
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

  const rl = await checkRateLimit(env, `plink_patch:${actorKey}`, 30, 60);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const slug = sanitizePrivateSlug(payload.slug);
  const action = typeof payload.action === 'string' ? payload.action : '';
  if (!slug || !action) {
    return jsonResponse({ ok: false, error: 'SLUG_AND_ACTION_REQUIRED' }, 400);
  }

  try {
    const row = await env.DB.prepare(`SELECT * FROM private_links WHERE slug = ?`)
      .bind(slug)
      .first<PrivateLinkRow>();
    if (!row) {
      return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    // Visitor-permitted engagement actions (PIN-checked with lockout if link has PIN)
    if (action === 'like_item' || action === 'react_item') {
      const ownerCheck = await verifyIsOwner(row, request, env, auth, senderHash);
      if (ownerCheck.lockedOut) {
        return jsonResponse(
          {
            ok: false,
            error: 'MANAGE_KEY_LOCKED_OUT',
            retryAfterSeconds: ownerCheck.retryAfterSeconds,
          },
          429,
          { 'Retry-After': String(ownerCheck.retryAfterSeconds || 900) }
        );
      }

      if (row.pin_hash && !ownerCheck.isOwner) {
        const providedPin = (request.headers.get('X-VZ-Pin') || '').trim();
        const pinCheck = await verifyLinkPinWithLockout(row, providedPin, env, senderHash);
        if (pinCheck.lockedOut) {
          return jsonResponse(
            { ok: false, error: 'PIN_LOCKED_OUT', retryAfterSeconds: pinCheck.retryAfterSeconds },
            429,
            { 'Retry-After': String(pinCheck.retryAfterSeconds || 900) }
          );
        }
        if (!pinCheck.valid) {
          return jsonResponse({ ok: false, error: 'PIN_REQUIRED' }, 403);
        }
      }

      const itemId = typeof payload.itemId === 'string' ? payload.itemId.trim() : '';
      if (!itemId) {
        return jsonResponse({ ok: false, error: 'ITEM_ID_REQUIRED' }, 400);
      }

      if (action === 'like_item') {
        const freshLike = await claimDedupAction(env, `pli_like:${slug}:${itemId}:${actorKey}`, 86400);
        if (!freshLike) {
          return jsonResponse({ ok: true, source: 'd1', alreadyLiked: true });
        }
        await env.DB.prepare(
          `UPDATE private_link_items SET likes_count = likes_count + 1 WHERE id = ? AND link_slug = ? AND is_hidden = 0`
        )
          .bind(itemId, slug)
          .run();
        return jsonResponse({ ok: true, source: 'd1' });
      }

      const emoji = typeof payload.emoji === 'string' ? payload.emoji.trim() : '';
      if (!ALLOWED_REACTIONS.has(emoji)) {
        return jsonResponse({ ok: false, error: 'INVALID_REACTION' }, 400);
      }

      const itemRow = await env.DB.prepare(
        `SELECT reactions_json FROM private_link_items WHERE id = ? AND link_slug = ? AND is_hidden = 0`
      )
        .bind(itemId, slug)
        .first<{ reactions_json: string }>();
      if (!itemRow) {
        return jsonResponse({ ok: false, error: 'ITEM_NOT_FOUND' }, 404);
      }

      const reactions: Record<string, number> = Object.create(null);
      try {
        const parsed = JSON.parse(itemRow.reactions_json) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed)) {
            if (ALLOWED_REACTIONS.has(k) && typeof v === 'number' && Number.isFinite(v)) {
              reactions[k] = v;
            }
          }
        }
      } catch {
        // Fallback empty
      }

      const freshReaction = await claimDedupAction(
        env,
        `pli_react:${slug}:${itemId}:${emoji}:${actorKey}`,
        86400
      );
      if (!freshReaction) {
        return jsonResponse({ ok: true, source: 'd1', reactions, alreadyReacted: true });
      }

      reactions[emoji] = (reactions[emoji] || 0) + 1;

      await env.DB.prepare(
        `UPDATE private_link_items SET reactions_json = ? WHERE id = ? AND link_slug = ?`
      )
        .bind(JSON.stringify(reactions), itemId, slug)
        .run();
      return jsonResponse({ ok: true, source: 'd1', reactions });
    }

    // All remaining PATCH actions require Owner authorization (Manage Key OR verified Auth0 SSO hash)
    const ownerCheck = await verifyIsOwner(
      row,
      request,
      env,
      auth,
      senderHash,
      typeof payload.manageKey === 'string' ? payload.manageKey : null
    );
    if (ownerCheck.lockedOut) {
      return jsonResponse(
        {
          ok: false,
          error: 'MANAGE_KEY_LOCKED_OUT',
          retryAfterSeconds: ownerCheck.retryAfterSeconds,
        },
        429,
        { 'Retry-After': String(ownerCheck.retryAfterSeconds || 900) }
      );
    }
    if (!ownerCheck.isOwner) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN_OWNER_REQUIRED' }, 403);
    }

    if (action === 'reply_item') {
      const itemId = typeof payload.itemId === 'string' ? payload.itemId.trim() : '';
      const reply = typeof payload.reply === 'string' ? payload.reply.trim() : '';
      if (!itemId || reply.length < 1 || reply.length > 1000) {
        return jsonResponse({ ok: false, error: 'INVALID_REPLY' }, 400);
      }
      const modCheck = checkServerModeration(reply);
      if (!modCheck.allowed) {
        return jsonResponse({ ok: false, error: 'SAFETY_POLICY_VIOLATION' }, 422);
      }
      const publishItem = payload.publish !== false ? 1 : 0;
      const repliedAt = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE private_link_items
         SET owner_reply = ?, owner_replied_at = ?, is_published = ?
         WHERE id = ? AND link_slug = ?`
      )
        .bind(reply, repliedAt, publishItem, itemId, slug)
        .run();
      return jsonResponse({ ok: true, source: 'd1', repliedAt });
    }

    if (action === 'toggle_item_publish') {
      const itemId = typeof payload.itemId === 'string' ? payload.itemId.trim() : '';
      const nextPublished = payload.isPublished ? 1 : 0;
      await env.DB.prepare(
        `UPDATE private_link_items SET is_published = ? WHERE id = ? AND link_slug = ?`
      )
        .bind(nextPublished, itemId, slug)
        .run();
      return jsonResponse({ ok: true, source: 'd1' });
    }

    if (action === 'toggle_item_hidden') {
      const itemId = typeof payload.itemId === 'string' ? payload.itemId.trim() : '';
      const nextHidden = payload.isHidden ? 1 : 0;
      await env.DB.prepare(
        `UPDATE private_link_items SET is_hidden = ? WHERE id = ? AND link_slug = ?`
      )
        .bind(nextHidden, itemId, slug)
        .run();
      return jsonResponse({ ok: true, source: 'd1' });
    }

    if (action === 'update_settings') {
      const nextTitle =
        typeof payload.title === 'string' && payload.title.trim().length >= 2
          ? payload.title.trim().slice(0, 90)
          : row.title;
      const nextPrompt =
        typeof payload.prompt === 'string' && payload.prompt.trim().length >= 3
          ? payload.prompt.trim().slice(0, 320)
          : row.prompt;
      const nextAlias =
        typeof payload.displayAlias === 'string' && payload.displayAlias.trim()
          ? payload.displayAlias.trim().slice(0, 32)
          : row.display_alias;
      const nextVisibility =
        typeof payload.visibility === 'string' && ALLOWED_VISIBILITIES.has(payload.visibility)
          ? payload.visibility
          : row.visibility;
      const nextClosed =
        typeof payload.isClosed === 'boolean' ? (payload.isClosed ? 1 : 0) : row.is_closed;

      let nextPinHash = row.pin_hash;
      if (payload.removePin === true) {
        nextPinHash = null;
      } else if (typeof payload.pin === 'string' && payload.pin.trim()) {
        const trimmedPin = payload.pin.trim();
        if (trimmedPin.length < 4 || trimmedPin.length > 12) {
          return jsonResponse({ ok: false, error: 'INVALID_PIN_LENGTH' }, 400);
        }
        nextPinHash = await hashPinPbkdf2(trimmedPin, env);
      }

      let nextExpiresAt = row.expires_at;
      if (payload.expiresIn !== undefined) {
        nextExpiresAt = computeExpiresAt(payload.expiresIn);
      }

      const modCheck = checkServerModeration(`${nextTitle} ${nextPrompt} ${nextAlias}`);
      if (!modCheck.allowed) {
        return jsonResponse({ ok: false, error: 'SAFETY_POLICY_VIOLATION' }, 422);
      }

      await env.DB.prepare(
        `UPDATE private_links
         SET title = ?, prompt = ?, display_alias = ?, visibility = ?, pin_hash = ?, expires_at = ?, is_closed = ?
         WHERE slug = ?`
      )
        .bind(
          nextTitle,
          nextPrompt,
          nextAlias,
          nextVisibility,
          nextPinHash,
          nextExpiresAt,
          nextClosed,
          slug
        )
        .run();

      const updated = await env.DB.prepare(`SELECT * FROM private_links WHERE slug = ?`)
        .bind(slug)
        .first<PrivateLinkRow>();

      return jsonResponse({
        ok: true,
        source: 'd1',
        link: updated ? mapPublicLink(updated) : undefined,
      });
    }

    return jsonResponse({ ok: false, error: 'UNSUPPORTED_ACTION' }, 400);
  } catch {
    return jsonResponse({ ok: false, error: 'UPDATE_FAILED' }, 500);
  }
};

export const onRequestDelete: PagesFunction = async ({ request, env }) => {
  if (!env.DB) {
    return jsonResponse({ ok: false, fallbackRequired: true, reason: 'D1_NOT_BOUND' }, 503);
  }

  const auth = await resolveAuthUser(request, env);
  const senderHash = await computeSenderHash(request, env);
  const actorKey = auth ? `sub:${auth.sub}` : `ip:${senderHash}`;

  const rl = await checkRateLimit(env, `plink_delete:${actorKey}`, 10, 300);
  if (!rl.allowed) {
    return jsonResponse(
      { ok: false, error: 'RATE_LIMITED', retryAfterSeconds: rl.retryAfterSeconds },
      429,
      { 'Retry-After': String(rl.retryAfterSeconds) }
    );
  }

  const url = new URL(request.url);
  const slug = sanitizePrivateSlug(url.searchParams.get('slug'));
  if (!slug) {
    return jsonResponse({ ok: false, error: 'SLUG_REQUIRED' }, 400);
  }

  try {
    const row = await env.DB.prepare(`SELECT * FROM private_links WHERE slug = ?`)
      .bind(slug)
      .first<PrivateLinkRow>();
    if (!row) {
      return jsonResponse({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    const ownerCheck = await verifyIsOwner(row, request, env, auth, senderHash);
    if (ownerCheck.lockedOut) {
      return jsonResponse(
        {
          ok: false,
          error: 'MANAGE_KEY_LOCKED_OUT',
          retryAfterSeconds: ownerCheck.retryAfterSeconds,
        },
        429,
        { 'Retry-After': String(ownerCheck.retryAfterSeconds || 900) }
      );
    }
    if (!ownerCheck.isOwner) {
      return jsonResponse({ ok: false, error: 'FORBIDDEN_OWNER_REQUIRED' }, 403);
    }

    await env.DB.prepare(`DELETE FROM private_link_items WHERE link_slug = ?`).bind(slug).run();
    await env.DB.prepare(`DELETE FROM private_links WHERE slug = ?`).bind(slug).run();

    return jsonResponse({ ok: true, source: 'd1' });
  } catch {
    return jsonResponse({ ok: false, error: 'DELETE_FAILED' }, 500);
  }
};
