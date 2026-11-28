import { evaluateModeration, sanitizeHandleInput } from './moderation';
import { broadcastSyncEvent, type StorageBackend } from './menfessStore';
import type {
  CustomTrigger,
  TriggerBangPosition,
  TriggerUsageScope,
} from '../types/menfess';

const LOCAL_TRIGGERS_KEY = 'vz_menfess_custom_triggers_v1';

export const DEFAULT_TRIGGER_WORDS_SET = new Set([
  'fess',
  'tanya',
  'curhat',
  'apresiasi',
  'kampus',
  'karya',
]);

export const RESERVED_SYSTEM_WORDS_SET = new Set([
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

export function stripTriggerBangs(raw: string): string {
  return raw.trim().replace(/^!+|!+$/g, '').toLowerCase();
}

export function formatTriggerDisplay(
  canonicalWord: string,
  bangPosition: TriggerBangPosition
): string {
  return bangPosition === 'prefix' ? `!${canonicalWord}` : `${canonicalWord}!`;
}

export function validateTriggerWordClient(raw: string): {
  valid: boolean;
  canonicalWord: string | null;
  reason?: 'empty' | 'length' | 'chars' | 'builtin' | 'system' | 'moderation';
} {
  const stripped = stripTriggerBangs(raw);
  if (!stripped) {
    return { valid: false, canonicalWord: null, reason: 'empty' };
  }
  if (stripped.length < 3 || stripped.length > 63) {
    return { valid: false, canonicalWord: stripped, reason: 'length' };
  }
  if (!/^[a-z0-9_-]{3,63}$/.test(stripped) || !/[a-z0-9]/.test(stripped)) {
    return { valid: false, canonicalWord: stripped, reason: 'chars' };
  }
  if (DEFAULT_TRIGGER_WORDS_SET.has(stripped)) {
    return { valid: false, canonicalWord: stripped, reason: 'builtin' };
  }
  if (RESERVED_SYSTEM_WORDS_SET.has(stripped)) {
    return { valid: false, canonicalWord: stripped, reason: 'system' };
  }
  const mod = evaluateModeration(stripped, 'id');
  if (!mod.allowed) {
    return { valid: false, canonicalWord: stripped, reason: 'moderation' };
  }
  return { valid: true, canonicalWord: stripped };
}

export function parseSharedHandlesInput(
  raw: string,
  excludeHandle?: string | null
): string[] {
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

function readLocalTriggers(): CustomTrigger[] {
  try {
    const raw = localStorage.getItem(LOCAL_TRIGGERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomTrigger[]) : [];
  } catch {
    return [];
  }
}

function writeLocalTriggers(items: CustomTrigger[]): void {
  try {
    localStorage.setItem(LOCAL_TRIGGERS_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage write error
  }
}

export function getLocalCustomTriggersSnapshot(): CustomTrigger[] {
  return readLocalTriggers();
}

export function canUserUseTrigger(
  trigger: CustomTrigger,
  viewerHandle: string | null
): boolean {
  if (trigger.usageScope === 'public') return true;
  if (!viewerHandle) return false;
  const viewer = viewerHandle.toLowerCase();
  if (trigger.ownerHandle.toLowerCase() === viewer) return true;
  if (trigger.usageScope === 'shared') {
    return trigger.sharedHandles.some((h) => h.toLowerCase() === viewer);
  }
  return false;
}

export async function loadCustomTriggers(viewerHandle: string | null): Promise<{
  triggers: CustomTrigger[];
  backend: StorageBackend;
}> {
  const query = viewerHandle ? `?viewer=${encodeURIComponent(viewerHandle)}` : '';
  try {
    const res = await fetch(`/api/triggers${query}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as {
          ok?: boolean;
          source?: string;
          triggers?: CustomTrigger[];
        };
        if (data.ok && data.source === 'd1' && Array.isArray(data.triggers)) {
          return { triggers: data.triggers, backend: 'd1' };
        }
      }
    }
  } catch {
    // Fall back to localStorage
  }

  const allLocal = readLocalTriggers();
  const visible = allLocal.filter((t) => canUserUseTrigger(t, viewerHandle));
  return { triggers: visible, backend: 'local' };
}

export async function checkTriggerAvailability(rawWord: string): Promise<{
  available: boolean;
  reason: string;
  canonicalWord: string | null;
}> {
  const localCheck = validateTriggerWordClient(rawWord);
  if (!localCheck.valid || !localCheck.canonicalWord) {
    const map: Record<string, string> = {
      empty: 'EMPTY',
      length: 'INVALID_LENGTH',
      chars: 'INVALID_CHARS',
      builtin: 'BUILTIN_RESERVED',
      system: 'SYSTEM_RESERVED',
      moderation: 'SAFETY_POLICY_VIOLATION',
    };
    return {
      available: false,
      reason: map[localCheck.reason || 'empty'] || 'INVALID_FORMAT',
      canonicalWord: localCheck.canonicalWord,
    };
  }

  try {
    const res = await fetch(
      `/api/triggers?check=${encodeURIComponent(localCheck.canonicalWord)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = (await res.json()) as {
          ok?: boolean;
          source?: string;
          available?: boolean;
          reason?: string;
          canonicalWord?: string | null;
        };
        if (data.ok && data.source === 'd1') {
          return {
            available: Boolean(data.available),
            reason: data.reason || (data.available ? 'AVAILABLE' : 'TAKEN'),
            canonicalWord: data.canonicalWord ?? localCheck.canonicalWord,
          };
        }
      }
    }
  } catch {
    // Fall back to local check
  }

  const existing = readLocalTriggers().some(
    (t) => t.canonicalWord.toLowerCase() === localCheck.canonicalWord
  );
  return {
    available: !existing,
    reason: existing ? 'TAKEN' : 'AVAILABLE',
    canonicalWord: localCheck.canonicalWord,
  };
}

export async function createCustomTrigger(input: {
  word: string;
  bangPosition: TriggerBangPosition;
  usageScope: TriggerUsageScope;
  sharedHandles: string[];
  ownerHandle: string;
}): Promise<
  { ok: true; trigger: CustomTrigger; backend: StorageBackend } | { ok: false; error: string }
> {
  const check = validateTriggerWordClient(input.word);
  if (!check.valid || !check.canonicalWord) {
    return { ok: false, error: check.reason?.toUpperCase() || 'INVALID_FORMAT' };
  }

  const cleanOwner = sanitizeHandleInput(input.ownerHandle);
  if (!cleanOwner) {
    return { ok: false, error: 'SSO_REQUIRED' };
  }

  const cleanShared =
    input.usageScope === 'shared'
      ? input.sharedHandles
          .map((h) => sanitizeHandleInput(h))
          .filter((h) => h && h !== cleanOwner)
      : [];

  try {
    const res = await fetch('/api/triggers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        word: check.canonicalWord,
        bangPosition: input.bangPosition,
        usageScope: input.usageScope,
        sharedHandles: cleanShared,
        ownerHandle: cleanOwner,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        source?: string;
        trigger?: CustomTrigger;
        error?: string;
        fallbackRequired?: boolean;
      };
      if (res.ok && data.ok && data.source === 'd1' && data.trigger) {
        broadcastSyncEvent('triggers');
        return { ok: true, trigger: data.trigger, backend: 'd1' };
      }
      if (!data.fallbackRequired && res.status !== 503 && data.error) {
        return { ok: false, error: data.error };
      }
    }
  } catch {
    // Fall back to local storage
  }

  // Local fallback
  const current = readLocalTriggers();
  if (current.some((t) => t.canonicalWord.toLowerCase() === check.canonicalWord)) {
    return { ok: false, error: 'TRIGGER_TAKEN' };
  }

  const now = new Date().toISOString();
  const created: CustomTrigger = {
    canonicalWord: check.canonicalWord,
    bangPosition: input.bangPosition,
    displayTag: formatTriggerDisplay(check.canonicalWord, input.bangPosition),
    ownerHandle: cleanOwner,
    usageScope: input.usageScope,
    sharedHandles: cleanShared,
    createdAt: now,
    updatedAt: now,
  };

  writeLocalTriggers([created, ...current]);
  broadcastSyncEvent('triggers');
  return { ok: true, trigger: created, backend: 'local' };
}

export async function updateCustomTrigger(input: {
  canonicalWord: string;
  bangPosition: TriggerBangPosition;
  usageScope: TriggerUsageScope;
  sharedHandles: string[];
  ownerHandle: string;
}): Promise<
  { ok: true; trigger: CustomTrigger; backend: StorageBackend } | { ok: false; error: string }
> {
  const canonical = stripTriggerBangs(input.canonicalWord);
  const cleanOwner = sanitizeHandleInput(input.ownerHandle);
  if (!cleanOwner) return { ok: false, error: 'SSO_REQUIRED' };

  const cleanShared =
    input.usageScope === 'shared'
      ? input.sharedHandles
          .map((h) => sanitizeHandleInput(h))
          .filter((h) => h && h !== cleanOwner)
      : [];

  try {
    const res = await fetch('/api/triggers', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        canonicalWord: canonical,
        bangPosition: input.bangPosition,
        usageScope: input.usageScope,
        sharedHandles: cleanShared,
        ownerHandle: cleanOwner,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        source?: string;
        trigger?: CustomTrigger;
        error?: string;
        fallbackRequired?: boolean;
      };
      if (res.ok && data.ok && data.source === 'd1' && data.trigger) {
        broadcastSyncEvent('triggers');
        return { ok: true, trigger: data.trigger, backend: 'd1' };
      }
      if (!data.fallbackRequired && res.status !== 503 && data.error) {
        return { ok: false, error: data.error };
      }
    }
  } catch {
    // Fall back to local
  }

  const current = readLocalTriggers();
  const idx = current.findIndex((t) => t.canonicalWord.toLowerCase() === canonical);
  if (idx === -1) return { ok: false, error: 'NOT_FOUND' };
  if (current[idx].ownerHandle.toLowerCase() !== cleanOwner) {
    return { ok: false, error: 'FORBIDDEN' };
  }

  const updated: CustomTrigger = {
    ...current[idx],
    bangPosition: input.bangPosition,
    displayTag: formatTriggerDisplay(canonical, input.bangPosition),
    usageScope: input.usageScope,
    sharedHandles: cleanShared,
    updatedAt: new Date().toISOString(),
  };

  const next = [...current];
  next[idx] = updated;
  writeLocalTriggers(next);
  broadcastSyncEvent('triggers');
  return { ok: true, trigger: updated, backend: 'local' };
}

export async function deleteCustomTrigger(input: {
  canonicalWord: string;
  ownerHandle: string;
}): Promise<{ ok: true; backend: StorageBackend } | { ok: false; error: string }> {
  const canonical = stripTriggerBangs(input.canonicalWord);
  const cleanOwner = sanitizeHandleInput(input.ownerHandle);
  if (!cleanOwner) return { ok: false, error: 'SSO_REQUIRED' };

  try {
    const res = await fetch('/api/triggers', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        canonicalWord: canonical,
        ownerHandle: cleanOwner,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const data = (await res.json()) as {
        ok?: boolean;
        source?: string;
        error?: string;
        fallbackRequired?: boolean;
      };
      if (res.ok && data.ok && data.source === 'd1') {
        broadcastSyncEvent('triggers');
        return { ok: true, backend: 'd1' };
      }
      if (!data.fallbackRequired && res.status !== 503 && data.error) {
        return { ok: false, error: data.error };
      }
    }
  } catch {
    // Fall back to local
  }

  const current = readLocalTriggers();
  const target = current.find((t) => t.canonicalWord.toLowerCase() === canonical);
  if (!target) return { ok: false, error: 'NOT_FOUND' };
  if (target.ownerHandle.toLowerCase() !== cleanOwner) {
    return { ok: false, error: 'FORBIDDEN' };
  }

  writeLocalTriggers(current.filter((t) => t.canonicalWord.toLowerCase() !== canonical));
  broadcastSyncEvent('triggers');
  return { ok: true, backend: 'local' };
}
