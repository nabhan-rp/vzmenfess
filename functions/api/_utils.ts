import type { CloudflareEnv } from '../types';

export const ALLOWED_MODES = new Set([
  'anon_to_anon',
  'anon_to_user',
  'user_to_anon',
  'user_to_user',
]);

export const ALLOWED_TRIGGERS = new Set([
  'fess!',
  'tanya!',
  'curhat!',
  'apresiasi!',
  'kampus!',
  'karya!',
]);

const SEVERE_BLOCKED_PATTERNS = [
  /\b(csam|cp\s*link|child\s*porn|pedofil|eksploitasi\s*anak)\b/i,
  /\b(bunuh\s*diri|ajak\s*bunuh|kill\s*yourself|kys\b)\b/i,
  /\b(siksa\s*hewan|bantai\s*hewan|animal\s*cruelty|jual\s*satwa\s*dilindungi)\b/i,
  /\b(narkoba\s*ready|jual\s*sabu|jual\s*ganja|senjata\s*api\s*ilegal)\b/i,
  /\b(anjing\s*bangsat|babi\s*kau|faggot|tranny|nigger|kafir\s*laknat)\b/i,
];

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export function sanitizeHandle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^@+/, '').toLowerCase();
  if (!cleaned || cleaned.length > 32) return null;
  if (!/^[a-z0-9._-]+$/.test(cleaned)) return null;
  return cleaned;
}

export function validateOptionalHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 1024) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      Boolean(parsed.username) ||
      Boolean(parsed.password)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function checkServerModeration(text: string): { allowed: boolean; reason?: string } {
  const normalized = text.trim();
  if (!normalized) {
    return { allowed: false, reason: 'EMPTY_CONTENT' };
  }
  for (const pattern of SEVERE_BLOCKED_PATTERNS) {
    if (pattern.test(normalized)) {
      return { allowed: false, reason: 'SAFETY_POLICY_VIOLATION' };
    }
  }
  return { allowed: true };
}

export async function computeSenderHash(request: Request, env: CloudflareEnv): Promise<string> {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'unknown';
  const ua = request.headers.get('User-Agent') || 'ua';
  const dayBucket = new Date().toISOString().slice(0, 10);
  const salt = env.SENDER_HASH_SALT || 'vz-menfess-ephemeral-salt';
  const input = new TextEncoder().encode(`${salt}:${dayBucket}:${ip}:${ua.slice(0, 64)}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function createId(prefix: string): string {
  const random = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  return `${prefix}_${random}`;
}

export const ALLOWED_PRIVATE_MODULES = new Set(['qa', 'menfess', 'chat', 'card_prompt']);

export const ALLOWED_VISIBILITIES = new Set(['owner_only', 'answered_public', 'link_holders']);

export const ALLOWED_REACTIONS = new Set(['👍', '❤️', '🔥', '😂', '🙌', '✨', '👀', '🙏']);

const RESERVED_PRIVATE_SLUGS = new Set([
  'new',
  'create',
  'api',
  'admin',
  'inbox',
  'rooms',
  'cards',
  'legal',
  'timeline',
  'board',
  'settings',
  'manage',
]);

export function sanitizePrivateSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (cleaned.length < 3 || cleaned.length > 36) return null;
  if (RESERVED_PRIVATE_SLUGS.has(cleaned)) return null;
  return cleaned;
}

export function generateRandomSlug(length = 8): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function generateManageKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let out = 'vzm_';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export async function computeScopedHash(
  scope: 'manage_key' | 'pin' | 'owner_sso',
  value: string,
  env: CloudflareEnv
): Promise<string> {
  const salt = env.SENDER_HASH_SALT || 'vz-menfess-ephemeral-salt';
  const input = new TextEncoder().encode(`vz:${scope}:${salt}:${value.trim()}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function constantTimeEqual(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export const DEFAULT_TRIGGER_WORDS = new Set([
  'fess',
  'tanya',
  'curhat',
  'apresiasi',
  'kampus',
  'karya',
]);

export const RESERVED_SYSTEM_TRIGGER_WORDS = new Set([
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

export const ALLOWED_TRIGGER_SCOPES = new Set(['private', 'shared', 'public']);

export const ALLOWED_POST_AUDIENCES = new Set([
  'everyone',
  'trigger_circle',
  'specific_users',
  'owner_only',
]);

export function stripTriggerBangs(raw: string): string {
  return raw.trim().replace(/^!+|!+$/g, '').toLowerCase();
}

export function normalizeTriggerWord(raw: unknown): {
  canonicalWord: string;
  inferredPosition: 'prefix' | 'suffix' | null;
} | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  let inferredPosition: 'prefix' | 'suffix' | null = null;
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

export function formatTriggerDisplay(
  canonicalWord: string,
  bangPosition: 'prefix' | 'suffix'
): string {
  return bangPosition === 'prefix' ? `!${canonicalWord}` : `${canonicalWord}!`;
}

export function sanitizeHandleList(raw: unknown, excludeHandle?: string | null): string[] {
  const excluded = excludeHandle ? excludeHandle.toLowerCase() : null;
  const tokens: unknown[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        tokens.push(...item.split(/[\s,;]+/));
      }
    }
  } else if (typeof raw === 'string') {
    tokens.push(...raw.split(/[\s,;]+/));
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of tokens) {
    const clean = sanitizeHandle(part);
    if (!clean || clean === excluded || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 50) break;
  }
  return out;
}

export function safeParseHandleJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return sanitizeHandleList(parsed);
  } catch {
    return [];
  }
}

export function canUseCustomTrigger(
  trigger: {
    ownerHandle: string;
    usageScope: string;
    sharedHandles: string[];
  },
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

export interface CustomTriggerRow {
  canonical_word: string;
  bang_position: 'prefix' | 'suffix';
  display_tag: string;
  owner_handle: string;
  usage_scope: 'private' | 'shared' | 'public';
  shared_handles_json: string;
  created_at: string;
  updated_at?: string;
}

export async function resolveAuthorizedTrigger(
  env: CloudflareEnv,
  rawTriggerTag: unknown,
  actorHandle: string | null
): Promise<{
  allowed: boolean;
  displayTag: string;
  canonicalWord: string;
  isDefault: boolean;
  triggerRow?: CustomTriggerRow;
  reason?: string;
}> {
  if (typeof rawTriggerTag !== 'string' || !rawTriggerTag.trim()) {
    return {
      allowed: true,
      displayTag: 'fess!',
      canonicalWord: 'fess',
      isDefault: true,
    };
  }

  const trimmed = rawTriggerTag.trim().toLowerCase();
  if (ALLOWED_TRIGGERS.has(trimmed)) {
    return {
      allowed: true,
      displayTag: trimmed,
      canonicalWord: stripTriggerBangs(trimmed),
      isDefault: true,
    };
  }

  const canonical = stripTriggerBangs(trimmed);
  if (!canonical || canonical.length < 3 || canonical.length > 63 || !env.DB) {
    return {
      allowed: false,
      displayTag: 'fess!',
      canonicalWord: 'fess',
      isDefault: true,
      reason: 'TRIGGER_NOT_FOUND',
    };
  }

  try {
    const row = await env.DB.prepare(
      `SELECT canonical_word, bang_position, display_tag, owner_handle, usage_scope, shared_handles_json, created_at
       FROM custom_triggers
       WHERE canonical_word = ?
       LIMIT 1`
    )
      .bind(canonical)
      .first<CustomTriggerRow>();

    if (!row) {
      return {
        allowed: false,
        displayTag: 'fess!',
        canonicalWord: canonical,
        isDefault: false,
        reason: 'TRIGGER_NOT_FOUND',
      };
    }

    const sharedHandles = safeParseHandleJson(row.shared_handles_json);
    const allowed = canUseCustomTrigger(
      {
        ownerHandle: row.owner_handle,
        usageScope: row.usage_scope,
        sharedHandles,
      },
      actorHandle
    );

    return {
      allowed,
      displayTag: row.display_tag || formatTriggerDisplay(row.canonical_word, row.bang_position),
      canonicalWord: row.canonical_word,
      isDefault: false,
      triggerRow: row,
      reason: allowed ? undefined : 'TRIGGER_FORBIDDEN',
    };
  } catch {
    return {
      allowed: false,
      displayTag: 'fess!',
      canonicalWord: canonical,
      isDefault: false,
      reason: 'TRIGGER_TABLE_UNAVAILABLE',
    };
  }
}
