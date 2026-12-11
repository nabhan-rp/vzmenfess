import type { PagesContext } from '../types';
import { computeScopedHash, constantTimeEqual, jsonResponse } from '../api/_utils';

interface CountSummaryRow {
  total: number | string | null;
  last_at: string | null;
}

function pickLatestIsoTimestamp(a: string | null | undefined, b: string | null | undefined): string | null {
  const validA = a && !Number.isNaN(Date.parse(a)) ? a : null;
  const validB = b && !Number.isNaN(Date.parse(b)) ? b : null;
  if (!validA) return validB;
  if (!validB) return validA;
  return Date.parse(validA) >= Date.parse(validB) ? validA : validB;
}

function buildPlaceholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ');
}

/**
 * Strictly READ-ONLY internal endpoint invoked over Cloudflare Worker Service Binding
 * by `vzdashboard` (myaccount.vz.gay) to render a privacy-preserving user activity summary.
 *
 * Route: GET /internal/v1/user-summary
 * Auth:  Constant-time verification of `X-VZ-Internal-Secret` against `env.INTERNAL_RPC_SECRET`.
 * Privacy: Preserves complete anonymity of all other senders; returns ONLY aggregate counts
 *          of the user's own menfess posts & Q&A messages plus latest activity timestamp.
 */
export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const configuredSecret = (env.INTERNAL_RPC_SECRET || '').trim();
  if (!configuredSecret) {
    return jsonResponse({ ok: false, error: 'INTERNAL_RPC_NOT_CONFIGURED' }, 503);
  }

  const providedSecret = (request.headers.get('X-VZ-Internal-Secret') || '').trim();
  if (!constantTimeEqual(providedSecret, configuredSecret)) {
    return jsonResponse({ ok: false, error: 'UNAUTHORIZED' }, 401);
  }

  const userSub = (request.headers.get('X-VZ-User-Sub') || '').trim().slice(0, 160);
  const legacySub = (request.headers.get('X-VZ-Legacy-Sub') || '').trim().slice(0, 160);
  const userEmail = (request.headers.get('X-VZ-User-Email') || '').trim().toLowerCase().slice(0, 160);
  // Support both X-VZ-User-VzMail (vzdashboard ecosystemAggregator) and X-VZ-Mail
  const vzMail = (
    request.headers.get('X-VZ-User-VzMail') ||
    request.headers.get('X-VZ-Mail') ||
    ''
  )
    .trim()
    .toLowerCase()
    .slice(0, 160);

  if (!userSub && !legacySub && !userEmail && !vzMail) {
    return jsonResponse({ ok: false, error: 'MISSING_USER_IDENTITY' }, 400);
  }

  let menfessCount = 0;
  let qaCount = 0;
  let lastActivityAt: string | null = null;
  let primaryHandle: string | null = null;

  if (env.DB) {
    const emailHashes: string[] = [];
    if (userEmail) {
      emailHashes.push(await computeScopedHash('owner_sso', `email:${userEmail}`, env));
    }
    if (vzMail && vzMail !== userEmail) {
      emailHashes.push(await computeScopedHash('owner_sso', `email:${vzMail}`, env));
    }

    const subCandidates = Array.from(new Set([userSub, legacySub].filter(Boolean)));
    const matchedHandles = new Set<string>();

    // Step 1 (READ-ONLY): Resolve user's VZ Menfess handle(s) from sso_profiles
    try {
      const conditions: string[] = [];
      const bindings: unknown[] = [];

      if (subCandidates.length > 0) {
        const ph = buildPlaceholders(subCandidates.length);
        conditions.push(`auth0_sub IN (${ph})`);
        bindings.push(...subCandidates);
        conditions.push(`vz_sub IN (${ph})`);
        bindings.push(...subCandidates);
      }
      if (emailHashes.length > 0) {
        const ph = buildPlaceholders(emailHashes.length);
        conditions.push(`email_hash IN (${ph})`);
        bindings.push(...emailHashes);
      }

      if (conditions.length > 0) {
        let profileRows: { handle: string }[] = [];
        try {
          const res = await env.DB.prepare(
            `SELECT handle FROM sso_profiles WHERE ${conditions.join(' OR ')} LIMIT 10`
          )
            .bind(...bindings)
            .all<{ handle: string }>();
          profileRows = res.results || [];
        } catch {
          // Graceful fallback if `vz_sub` column has not been added to live D1 yet
          const fallbackConditions: string[] = [];
          const fallbackBindings: unknown[] = [];
          if (subCandidates.length > 0) {
            const ph = buildPlaceholders(subCandidates.length);
            fallbackConditions.push(`auth0_sub IN (${ph})`);
            fallbackBindings.push(...subCandidates);
          }
          if (emailHashes.length > 0) {
            const ph = buildPlaceholders(emailHashes.length);
            fallbackConditions.push(`email_hash IN (${ph})`);
            fallbackBindings.push(...emailHashes);
          }
          if (fallbackConditions.length > 0) {
            const res = await env.DB.prepare(
              `SELECT handle FROM sso_profiles WHERE ${fallbackConditions.join(' OR ')} LIMIT 10`
            )
              .bind(...fallbackBindings)
              .all<{ handle: string }>();
            profileRows = res.results || [];
          }
        }

        for (const row of profileRows) {
          const clean = (row.handle || '').trim().toLowerCase();
          if (clean) {
            if (!primaryHandle) primaryHandle = clean;
            matchedHandles.add(clean);
          }
        }
      }
    } catch {
      // sso_profiles unavailable — return clean zero summary
    }

    const handles = Array.from(matchedHandles);

    // Step 2 (READ-ONLY): Count user's menfess_posts & qa_messages strictly scoped to matched handles
    if (handles.length > 0) {
      const ph = buildPlaceholders(handles.length);

      try {
        let postRow: CountSummaryRow | null = null;
        try {
          postRow = await env.DB.prepare(
            `SELECT COUNT(*) AS total, MAX(created_at) AS last_at
             FROM menfess_posts
             WHERE LOWER(author_sso_handle) IN (${ph}) OR LOWER(sender_handle) IN (${ph})`
          )
            .bind(...handles, ...handles)
            .first<CountSummaryRow>();
        } catch {
          // Fallback if author_sso_handle column is not migrated yet
          postRow = await env.DB.prepare(
            `SELECT COUNT(*) AS total, MAX(created_at) AS last_at
             FROM menfess_posts
             WHERE LOWER(sender_handle) IN (${ph})`
          )
            .bind(...handles)
            .first<CountSummaryRow>();
        }
        menfessCount = Number(postRow?.total || 0);
        lastActivityAt = pickLatestIsoTimestamp(lastActivityAt, postRow?.last_at);
      } catch {
        // Non-fatal read error
      }

      try {
        const qaRow = await env.DB.prepare(
          `SELECT COUNT(*) AS total, MAX(created_at) AS last_at
           FROM qa_messages
           WHERE (pool = 'personal' AND LOWER(recipient_handle) IN (${ph}))
              OR LOWER(sender_handle) IN (${ph})`
        )
          .bind(...handles, ...handles)
          .first<CountSummaryRow>();
        qaCount = Number(qaRow?.total || 0);
        lastActivityAt = pickLatestIsoTimestamp(lastActivityAt, qaRow?.last_at);
      } catch {
        // Non-fatal read error
      }
    }
  }

  const itemCount = menfessCount + qaCount;
  const hasActivity = itemCount > 0 || Boolean(primaryHandle);
  const headlineId = `${menfessCount} kiriman menfess & ${qaCount} pesan Q&A`;
  const headlineEn = `${menfessCount} menfess posts & ${qaCount} Q&A messages`;

  return jsonResponse({
    ok: true,
    serviceId: 'vzmenfess',
    status: 'active',
    hasActivity,
    headline: headlineId,
    summaryId: headlineId,
    summaryEn: headlineEn,
    itemCount,
    lastActivityAt,
    highlights: [
      {
        label: 'Kiriman menfess',
        labelId: 'Kiriman menfess',
        labelEn: 'Menfess posts',
        value: String(menfessCount),
      },
      {
        label: 'Pesan Q&A',
        labelId: 'Pesan Q&A',
        labelEn: 'Q&A messages',
        value: String(qaCount),
      },
    ],
  });
}
