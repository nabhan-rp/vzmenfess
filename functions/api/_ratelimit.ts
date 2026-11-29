import type { CloudflareEnv } from '../types';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Fixed-window rate limiter backed by Cloudflare KV (MENFESS_KV).
 * Fails open only when KV binding is absent (local unit preview without KV).
 */
export async function checkRateLimit(
  env: CloudflareEnv,
  bucketKey: string,
  maxRequests: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  if (!env.MENFESS_KV) {
    return { allowed: true, remaining: maxRequests, retryAfterSeconds: 0 };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const windowId = Math.floor(nowSec / windowSeconds);
  const retryAfterSeconds = Math.max(1, (windowId + 1) * windowSeconds - nowSec);
  const kvKey = `rl:${bucketKey}:${windowId}`;

  try {
    const raw = (await env.MENFESS_KV.get(kvKey, 'text')) as string | null;
    const count = raw ? parseInt(raw, 10) || 0 : 0;
    if (count >= maxRequests) {
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    const nextCount = count + 1;
    await env.MENFESS_KV.put(kvKey, String(nextCount), {
      expirationTtl: Math.max(60, windowSeconds + 15),
    });

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - nextCount),
      retryAfterSeconds: 0,
    };
  } catch {
    return { allowed: true, remaining: maxRequests, retryAfterSeconds: 0 };
  }
}

interface LockoutState {
  failures: number;
  lockedUntil?: number;
}

const SECRET_MAX_FAILURES = 5;
const SECRET_LOCKOUT_SECONDS = 900; // 15 minutes

export async function checkSecretLockout(
  env: CloudflareEnv,
  scope: 'pin' | 'manage_key',
  slug: string,
  actorKey: string
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  if (!env.MENFESS_KV) {
    return { locked: false, retryAfterSeconds: 0 };
  }

  const kvKey = `lock:${scope}:${slug}:${actorKey}`;
  try {
    const state = (await env.MENFESS_KV.get(kvKey, 'json')) as LockoutState | null;
    if (!state) return { locked: false, retryAfterSeconds: 0 };
    const nowSec = Math.floor(Date.now() / 1000);
    if (state.lockedUntil && state.lockedUntil > nowSec) {
      return { locked: true, retryAfterSeconds: state.lockedUntil - nowSec };
    }
    return { locked: false, retryAfterSeconds: 0 };
  } catch {
    return { locked: false, retryAfterSeconds: 0 };
  }
}

export async function recordSecretFailure(
  env: CloudflareEnv,
  scope: 'pin' | 'manage_key',
  slug: string,
  actorKey: string
): Promise<{ locked: boolean; retryAfterSeconds: number; remainingAttempts: number }> {
  if (!env.MENFESS_KV) {
    return { locked: false, retryAfterSeconds: 0, remainingAttempts: SECRET_MAX_FAILURES };
  }

  const kvKey = `lock:${scope}:${slug}:${actorKey}`;
  const nowSec = Math.floor(Date.now() / 1000);

  try {
    const prev = (await env.MENFESS_KV.get(kvKey, 'json')) as LockoutState | null;
    const failures = (prev?.failures || 0) + 1;
    const locked = failures >= SECRET_MAX_FAILURES;
    const nextState: LockoutState = locked
      ? { failures, lockedUntil: nowSec + SECRET_LOCKOUT_SECONDS }
      : { failures };

    await env.MENFESS_KV.put(kvKey, JSON.stringify(nextState), {
      expirationTtl: SECRET_LOCKOUT_SECONDS + 60,
    });

    return {
      locked,
      retryAfterSeconds: locked ? SECRET_LOCKOUT_SECONDS : 0,
      remainingAttempts: Math.max(0, SECRET_MAX_FAILURES - failures),
    };
  } catch {
    return { locked: false, retryAfterSeconds: 0, remainingAttempts: SECRET_MAX_FAILURES };
  }
}

export async function clearSecretFailures(
  env: CloudflareEnv,
  scope: 'pin' | 'manage_key',
  slug: string,
  actorKey: string
): Promise<void> {
  if (!env.MENFESS_KV) return;
  const kvKey = `lock:${scope}:${slug}:${actorKey}`;
  try {
    if (typeof env.MENFESS_KV.delete === 'function') {
      await env.MENFESS_KV.delete(kvKey);
    } else {
      await env.MENFESS_KV.put(kvKey, JSON.stringify({ failures: 0 }), { expirationTtl: 60 });
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Enforces server-side slow mode cooldown for chat rooms and private chat links.
 */
export async function checkAndSetSlowMode(
  env: CloudflareEnv,
  scopeKey: string,
  actorKey: string,
  slowModeSeconds: number
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const cooldown = Math.max(0, Math.min(60, Math.floor(slowModeSeconds || 0)));
  if (cooldown <= 0 || !env.MENFESS_KV) {
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const kvKey = `slow:${scopeKey}:${actorKey}`;
  const nowMs = Date.now();

  try {
    const raw = (await env.MENFESS_KV.get(kvKey, 'text')) as string | null;
    if (raw) {
      const lastSentMs = parseInt(raw, 10) || 0;
      const elapsedSec = (nowMs - lastSentMs) / 1000;
      if (elapsedSec < cooldown) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil(cooldown - elapsedSec)),
        };
      }
    }

    await env.MENFESS_KV.put(kvKey, String(nowMs), {
      expirationTtl: Math.max(60, cooldown + 15),
    });
    return { allowed: true, retryAfterSeconds: 0 };
  } catch {
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

/**
 * Claims a deduplicated single-action token (e.g., per-post like or per-message emoji reaction)
 * for a given TTL window so one client cannot inflate counts infinitely.
 */
export async function claimDedupAction(
  env: CloudflareEnv,
  dedupKey: string,
  ttlSeconds = 86400
): Promise<boolean> {
  if (!env.MENFESS_KV) return true;
  const kvKey = `dedup:${dedupKey}`;
  try {
    const existing = await env.MENFESS_KV.get(kvKey, 'text');
    if (existing) return false;
    await env.MENFESS_KV.put(kvKey, '1', {
      expirationTtl: Math.max(60, ttlSeconds),
    });
    return true;
  } catch {
    return true;
  }
}
