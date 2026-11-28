import { evaluateModeration, sanitizeHandleInput } from './moderation';
import { broadcastSyncEvent, type StorageBackend } from './menfessStore';
import type {
  CustomTrigger,
  MenfessPost,
  TriggerBangPosition,
  TriggerUsageScope,
} from '../types/menfess';

const TRIGGERS_LOCAL_KEY = 'vz_menfess_custom_triggers_v1';

export const DEFAULT_TRIGGER_CANONICAL_SET = new Set([
  'fess',
  'tanya',
  'curhat',
  'apresiasi',
  'kampus',
  'karya',
]);

export const RESERVED_SYSTEM_WORDS = new Set([
  'admin',
  'system',
  'moderasi',
  'moderator',
  'official',
  'support',
  'abuse',
  'legal',
  'privacy',
  'terms',
  'api',
  'sso',
]);

export function stripTriggerBangsClient(raw: string): string {
  return raw.trim().replace(/^!+|!+$/g, '').toLowerCase();
}

export function normalizeClientTriggerWord(raw: string): {
  canonicalWord: string;
  inferredPosition: TriggerBangPosition | null;
} | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  let inferredPosition: TriggerBangPosition | null = null;
  if (trimmed.startsWith('!') && !trimmed.endsWith('!')) {
    inferredPosition = 'prefix';
  } else if (trimmed.endsWith('!') && !trimmed.startsWith('!')) {
    inferredPosition = 'suffix';
  }

  const stripped = trimmed.replace(/^!+|!+$/g, '');
  if (stripped.length < 3 || stripped.length > 63) return null;
  if (!/^[a-z0-9_-]{3,63}$/.test(stripped)) return null;
  if (!/[a-z0-9]/.test(stripped)) return null;

  return {
    canonicalWord: stripped,
    inferredPosition,
  };
}

export function formatTriggerTag(
  canonicalWord: string,
  bangPosition: TriggerBangPosition
): string {
  return bangPosition === 'prefix' ? `!${canonicalWord}` : `${canonicalWord}!`;
}

export function parseHandleInputList(raw: string, excludeHandle?: string | null): string[] {
  const excluded = excludeHandle ? excludeHandle.toLowerCase() : null;
  const parts = raw.split(/[\s,;]+/).filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const clean = sanitizeHandleInput(part);
    if (!clean || clean === excluded || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 50) break;
  }
  return out;
}

export function canUserUseTrigger(
  trigger: CustomTrigger,
  actorHandle: string | null
): boolean {
  if (trigger.usageScope === 'public') return true;
  if (!actorHandle) return false;
  const actor = actorHandle.toLowerCase();
  if (trigger.ownerHandle.toLowerCase() === actor) return true;
  if (trigger.usageScope === 'shared') {
    return trigger.sharedHandles.some((h) => h.toLowerCase() === actor);
  }
  return false;
}

export function canUserViewPost(
  post: MenfessPost,
  viewerHandle: string | null,
  allTriggers: CustomTrigger[]
): boolean {
  const scope = post.audienceScope || 'everyone';
  if (scope === 'everyone') return true;
  if (!viewerHandle) return false;

  const viewer = viewerHandle.toLowerCase();
  if (post.isOwnPost) return true;
  if (post.authorSsoHandle && post.authorSsoHandle.toLowerCase() === viewer) return true;
  if (post.senderHandle && post.senderHandle.toLowerCase() === viewer) return true;

  if (scope === 'owner_only') {
    return false;
  }

  if (scope === 'specific_users') {
    return (post.audienceHandles || []).some((h) => h.toLowerCase() === viewer);
  }

  if (scope === 'trigger_circle') {
    const canonical = stripTriggerBangsClient(post.triggerTag);
    const trig = allTriggers.find((t) => t.canonicalWord.toLowerCase() === canonical);
    if (!trig) return false;
    return canUserUseTrigger(trig, viewer);
  }

  return true;
}

function readLocalTriggers(): CustomTrigger[] {
  try {
    const raw = localStorage.getItem(TRIGGERS_LOCAL_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as CustomTrigger[];
    }
  } catch {
    // Ignore read error
  }
  return [];
}

function writeLocalTriggers(list: CustomTrigger[]): void {
  try {
    localStorage.setItem(TRIGGERS_LOCAL_KEY, JSON.stringify(list));
  } catch {
    // Ignore write error
  }
}

export type TriggerAvailabilityReason =
  | 'AVAILABLE'
  | 'TAKEN'
  | 'BUILTIN_RESERVED'
  | 'SYSTEM_RESERVED'
  | 'INVALID_FORMAT'
  | 'SAFETY_POLICY_VIOLATION';

export async function loadCustomTriggers(
  viewerHandle: string | null
): Promise<{ triggers: CustomTrigger[]; backend: StorageBackend }> {
  try {
    const query = viewerHandle ? `?viewer=${encodeURIComponent(viewerHandle)}` : '';
    const res = await fetch(`/api/triggers${query}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const data = (await res.json()) as {
          ok?: boolean;
          source?: string;
          triggers?: CustomTrigger[];
        };
        if (data.ok === true && data.source === 'd1' && Array.isArray(data.triggers)) {
          return { triggers: data.triggers, backend: 'd1' };
        }
      }
    }
  } catch {
    // Fall back to local storage
  }

  const allLocal = readLocalTriggers();
  const visible = allLocal.filter((t) => canUserUseTrigger(t, viewerHandle));
  return { triggers: visible, backend: 'local' };
}

export async function checkTriggerAvailability(rawWord: string): Promise<{
  available: boolean;
  reason: TriggerAvailabilityReason;
  canonicalWord: string | null;
}> {
  const parsed = normalizeClientTriggerWord(rawWord);
  if (!parsed) {
    return { available: false, reason: 'INVALID_FORMAT', canonicalWord: null };
  }
  if (DEFAULT_TRIGGER_CANONICAL_SET.has(parsed.canonicalWord)) {
    return {
      available: false,
      reason: 'BUILTIN_RESERVED',
      canonicalWord: parsed.canonicalWord,
    };
  }
  if (RESERVED_SYSTEM_WORDS.has(parsed.canonicalWord)) {
    return {
      available: false,
      reason: 'SYSTEM_RESERVED',
      canonicalWord: parsed.canonicalWord,
    };
  }
  const mod = evaluateModeration(parsed.canonicalWord, 'id');
  if (!mod.allowed) {
    return {
      available: false,
      reason: 'SAFETY_POLICY_VIOLATION',
      canonicalWord: parsed.canonicalWord,
    };
  }

  try {
    const res = await fetch(
      `/api/triggers?check=${encodeURIComponent(parsed.canonicalWord)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (res.ok) {
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('application/json')) {
        const data = (await res.json()) as {
          ok?: boolean;
          source?: string;
          available?: boolean;
          reason?: TriggerAvailabilityReason;
          canonicalWord?: string | null;
        };
        if (data.ok === true && data.source === 'd1' && typeof data.available === 'boolean') {
          return {
            available: data.available,
            reason: data.reason || (data.available ? 'AVAILABLE' : 'TAKEN'),
            canonicalWord: data.canonicalWord ?? parsed.canonicalWord,
          };
        }
      }
    }
  } catch {
    // Fall back to local check
  }

  const existing = readLocalTriggers().some(
    (t) => t.canonicalWord.toLowerCase() === parsed.canonicalWord
  );
  return {
    available: !existing,
    reason: existing ? 'TAKEN' : 'AVAILABLE',
    canonicalWord: parsed.canonicalWord,
  };
}

export async function createCustomTrigger(input: {
  ownerHandle: string;
  word: string;
  bangPosition: TriggerBangPosition;
  usageScope: TriggerUsageScope;
  sharedHandles: string[];
}): Promise<{ trigger: CustomTrigger; backend: StorageBackend }> {
  const parsed = normalizeClientTriggerWord(input.word);
  if (!parsed) {
    throw new Error('INVALID_TRIGGER_FORMAT');
  }
  if (DEFAULT_TRIGGER_CANONICAL_SET.has(parsed.canonicalWord)) {
    throw new Error('BUILTIN_RESERVED');
  }
  if (RESERVED_SYSTEM_WORDS.has(parsed.canonicalWord)) {
    throw new Error('SYSTEM_RESERVED');
  }

  const mod = evaluateModeration(parsed.canonicalWord, 'id');
  if (!mod.allowed) {
    throw new Error('SAFETY_POLICY_VIOLATION');
  }

  try {
    const res = await fetch('/api/triggers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        source?: string;
        fallbackRequired?: boolean;
        error?: string;
        trigger?: CustomTrigger;
      };
      if (res.ok && data.ok === true && data.source === 'd1' && data.trigger) {
        broadcastSyncEvent('triggers');
        return { trigger: data.trigger, backend: 'd1' };
      }
      if (!data.fallbackRequired && res.status !== 503 && data.error) {
        throw new Error(data.error);
      }
    }
  } catch (err) {
    if (
      err instanceof Error &&
      [
        'TRIGGER_TAKEN',
        'BUILTIN_RESERVED',
        'SYSTEM_RESERVED',
        'INVALID_TRIGGER_FORMAT',
        'SAFETY_POLICY_VIOLATION',
        'SSO_REQUIRED',
      ].includes(err.message)
    ) {
      throw err;
    }
    // Otherwise fall through to local storage fallback
  }

  const current = readLocalTriggers();
  if (current.some((t) => t.canonicalWord.toLowerCase() === parsed.canonicalWord)) {
    throw new Error('TRIGGER_TAKEN');
  }

  const owner = sanitizeHandleInput(input.ownerHandle);
  const shared =
    input.usageScope === 'shared'
      ? parseHandleInputList(input.sharedHandles.join(','), owner)
      : [];
  const trigger: CustomTrigger = {
    canonicalWord: parsed.canonicalWord,
    bangPosition: input.bangPosition,
    displayTag: formatTriggerTag(parsed.canonicalWord, input.bangPosition),
    ownerHandle: owner,
    usageScope: input.usageScope,
    sharedHandles: shared,
    createdAt: new Date().toISOString(),
  };

  writeLocalTriggers([trigger, ...current]);
  broadcastSyncEvent('triggers');
  return { trigger, backend: 'local' };
}

export async function updateCustomTrigger(input: {
  ownerHandle: string;
  canonicalWord: string;
  bangPosition: TriggerBangPosition;
  usageScope: TriggerUsageScope;
  sharedHandles: string[];
}): Promise<{ trigger: CustomTrigger; backend: StorageBackend }> {
  try {
    const res = await fetch('/api/triggers', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        source?: string;
        fallbackRequired?: boolean;
        error?: string;
        trigger?: CustomTrigger;
      };
      if (res.ok && data.ok === true && data.source === 'd1' && data.trigger) {
        broadcastSyncEvent('triggers');
        return { trigger: data.trigger, backend: 'd1' };
      }
      if (!data.fallbackRequired && res.status !== 503 && data.error) {
        throw new Error(data.error);
      }
    }
  } catch (err) {
    if (err instanceof Error && ['FORBIDDEN', 'NOT_FOUND', 'SSO_REQUIRED'].includes(err.message)) {
      throw err;
    }
  }

  const current = readLocalTriggers();
  const owner = sanitizeHandleInput(input.ownerHandle);
  const idx = current.findIndex(
    (t) =>
      t.canonicalWord.toLowerCase() === input.canonicalWord.toLowerCase() &&
      t.ownerHandle.toLowerCase() === owner
  );
  if (idx === -1) {
    throw new Error('NOT_FOUND');
  }

  const shared =
    input.usageScope === 'shared'
      ? parseHandleInputList(input.sharedHandles.join(','), owner)
      : [];
  const updated: CustomTrigger = {
    ...current[idx],
    bangPosition: input.bangPosition,
    displayTag: formatTriggerTag(current[idx].canonicalWord, input.bangPosition),
    usageScope: input.usageScope,
    sharedHandles: shared,
    updatedAt: new Date().toISOString(),
  };
  const next = [...current];
  next[idx] = updated;
  writeLocalTriggers(next);
  broadcastSyncEvent('triggers');
  return { trigger: updated, backend: 'local' };
}

export async function deleteCustomTrigger(input: {
  ownerHandle: string;
  canonicalWord: string;
}): Promise<void> {
  try {
    const res = await fetch('/api/triggers', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        source?: string;
        fallbackRequired?: boolean;
        error?: string;
      };
      if (res.ok && data.ok === true && data.source === 'd1') {
        broadcastSyncEvent('triggers');
        return;
      }
      if (!data.fallbackRequired && res.status !== 503 && data.error) {
        throw new Error(data.error);
      }
    }
  } catch (err) {
    if (err instanceof Error && ['FORBIDDEN', 'NOT_FOUND', 'SSO_REQUIRED'].includes(err.message)) {
      throw err;
    }
  }

  const owner = sanitizeHandleInput(input.ownerHandle);
  const current = readLocalTriggers();
  const next = current.filter(
    (t) =>
      !(
        t.canonicalWord.toLowerCase() === input.canonicalWord.toLowerCase() &&
        t.ownerHandle.toLowerCase() === owner
      )
  );
  writeLocalTriggers(next);
  broadcastSyncEvent('triggers');
}
