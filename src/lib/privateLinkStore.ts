import { getAuthHeaders } from './authSession';
import { broadcastSyncEvent, type StorageBackend } from './menfessStore';
import type {
  ChatReplyQuote,
  PrivateExpiryPreset,
  PrivateLink,
  PrivateLinkItem,
  PrivateModuleType,
  PrivateVaultEntry,
  PrivateVisibility,
} from '../types/menfess';

const LOCAL_KEYS = {
  links: 'vz_menfess_private_links_v1',
  items: 'vz_menfess_private_items_v1',
  vault: 'vz_menfess_private_vault_v1',
} as const;

const RESERVED_SLUGS = new Set([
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

interface StoredPrivateLink extends PrivateLink {
  pinHash: string | null;
  manageKeyHash: string;
  ownerSsoHash: string | null;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as T;
  } catch {
    // Ignore storage read error
  }
  return fallback;
}

function writeJson<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage write error
  }
}

export function sanitizeSlugClient(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
}

function makeLocalId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${rand}`;
}

function generateLocalSlug(length = 8): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function generateLocalManageKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = 'vzm_';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

async function hashLocal(scope: 'manage_key' | 'pin' | 'owner_sso', value: string): Promise<string> {
  const normalized = `vz:local:${scope}:${value.trim()}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash if SubtleCrypto unavailable in non-secure context
  let h = 2166136261;
  for (let i = 0; i < normalized.length; i += 1) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv_${(h >>> 0).toString(16)}`;
}

function computeExpiresAt(preset: PrivateExpiryPreset): string | null {
  const now = Date.now();
  if (preset === '24h') return new Date(now + 24 * 60 * 60 * 1000).toISOString();
  if (preset === '7d') return new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString();
  if (preset === '30d') return new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString();
  return null;
}

function checkExpired(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const ts = new Date(expiresAt).getTime();
  return !Number.isNaN(ts) && ts <= Date.now();
}

function stripSecrets(row: StoredPrivateLink, itemCount?: number): PrivateLink {
  return {
    slug: row.slug,
    moduleType: row.moduleType,
    title: row.title,
    prompt: row.prompt,
    displayAlias: row.displayAlias,
    visibility: row.visibility,
    hasPin: Boolean(row.pinHash),
    expiresAt: row.expiresAt,
    isClosed: row.isClosed,
    isExpired: checkExpired(row.expiresAt),
    slowModeSeconds: row.slowModeSeconds,
    createdAt: row.createdAt,
    itemCount,
  };
}

// ---------- Local Vault Management ----------

export function getPrivateVaultEntries(): PrivateVaultEntry[] {
  return readJson<PrivateVaultEntry[]>(LOCAL_KEYS.vault, []);
}

export function getVaultManageKey(slug: string): string | null {
  const found = getPrivateVaultEntries().find((e) => e.slug === slug);
  return found ? found.manageKey : null;
}

export function saveVaultEntry(entry: PrivateVaultEntry): void {
  const entries = getPrivateVaultEntries();
  const filtered = entries.filter((e) => e.slug !== entry.slug);
  writeJson(LOCAL_KEYS.vault, [entry, ...filtered]);
}

export function removeVaultEntry(slug: string): void {
  const entries = getPrivateVaultEntries().filter((e) => e.slug !== slug);
  writeJson(LOCAL_KEYS.vault, entries);
}

// ---------- API Helpers ----------

async function buildHeaders(opts: {
  manageKey?: string | null;
  pin?: string | null;
  json?: boolean;
}): Promise<Record<string, string>> {
  const base: Record<string, string> = {};
  if (opts.json) base['Content-Type'] = 'application/json';
  if (opts.manageKey) base['X-VZ-Manage-Key'] = opts.manageKey;
  if (opts.pin) base['X-VZ-Pin'] = opts.pin;
  return getAuthHeaders(base);
}

// ---------- Store Operations ----------

export interface CreatePrivateLinkInput {
  moduleType: PrivateModuleType;
  title: string;
  prompt: string;
  displayAlias: string;
  customSlug?: string;
  visibility: PrivateVisibility;
  pin?: string;
  expiresIn: PrivateExpiryPreset;
  slowModeSeconds?: number;
  ownerHandle?: string | null;
}

export interface CreatePrivateLinkResult {
  link: PrivateLink;
  manageKey: string;
  backend: StorageBackend;
}

export async function createPrivateLink(
  input: CreatePrivateLinkInput
): Promise<CreatePrivateLinkResult> {
  const customSlug = input.customSlug ? sanitizeSlugClient(input.customSlug) : '';
  if (
    input.customSlug &&
    input.customSlug.trim() &&
    (customSlug.length < 3 || RESERVED_SLUGS.has(customSlug))
  ) {
    throw new Error('INVALID_CUSTOM_SLUG');
  }

  try {
    const res = await fetch('/api/private-links', {
      method: 'POST',
      headers: await buildHeaders({ json: true }),
      body: JSON.stringify({
        action: 'create_link',
        moduleType: input.moduleType,
        title: input.title,
        prompt: input.prompt,
        displayAlias: input.displayAlias || 'Pemilik Link',
        customSlug: customSlug || undefined,
        visibility: input.visibility,
        pin: input.pin?.trim() || undefined,
        expiresIn: input.expiresIn,
        slowModeSeconds: input.slowModeSeconds ?? 3,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as { ok: boolean; link: PrivateLink; manageKey: string };
      if (data.ok && data.link && data.manageKey) {
        saveVaultEntry({
          slug: data.link.slug,
          moduleType: data.link.moduleType,
          manageKey: data.manageKey,
          createdAt: data.link.createdAt,
        });
        broadcastSyncEvent('private_links');
        return { link: data.link, manageKey: data.manageKey, backend: 'd1' };
      }
    } else if (res.status !== 503 && res.status !== 404) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'CREATE_FAILED');
    }
  } catch (err) {
    if (
      err instanceof Error &&
      [
        'SLUG_ALREADY_TAKEN',
        'INVALID_CUSTOM_SLUG',
        'SAFETY_POLICY_VIOLATION',
        'INVALID_PIN_LENGTH',
        'RATE_LIMITED',
      ].includes(err.message)
    ) {
      throw err;
    }
    // Fall back to local storage
  }

  const localLinks = readJson<StoredPrivateLink[]>(LOCAL_KEYS.links, []);
  let slug = customSlug;
  if (slug) {
    if (localLinks.some((l) => l.slug === slug)) {
      throw new Error('SLUG_ALREADY_TAKEN');
    }
  } else {
    slug = generateLocalSlug(8);
    while (localLinks.some((l) => l.slug === slug)) {
      slug = generateLocalSlug(8);
    }
  }

  const manageKey = generateLocalManageKey();
  const manageKeyHash = await hashLocal('manage_key', manageKey);
  const pinHash = input.pin?.trim() ? await hashLocal('pin', input.pin.trim()) : null;
  const ownerSsoHash = input.ownerHandle?.trim()
    ? await hashLocal('owner_sso', input.ownerHandle.trim().toLowerCase())
    : null;

  const stored: StoredPrivateLink = {
    slug,
    moduleType: input.moduleType,
    title: input.title.trim(),
    prompt: input.prompt.trim(),
    displayAlias: input.displayAlias.trim().slice(0, 32) || 'Pemilik Link',
    visibility: input.visibility,
    hasPin: Boolean(pinHash),
    pinHash,
    manageKeyHash,
    ownerSsoHash,
    expiresAt: computeExpiresAt(input.expiresIn),
    isClosed: false,
    isExpired: false,
    slowModeSeconds: Math.min(30, Math.max(0, input.slowModeSeconds ?? 3)),
    createdAt: new Date().toISOString(),
  };

  writeJson(LOCAL_KEYS.links, [stored, ...localLinks]);
  saveVaultEntry({
    slug: stored.slug,
    moduleType: stored.moduleType,
    manageKey,
    createdAt: stored.createdAt,
  });
  broadcastSyncEvent('private_links');

  return {
    link: stripSecrets(stored, 0),
    manageKey,
    backend: 'local',
  };
}

export async function loadMyPrivateLinks(ownerHandle?: string | null): Promise<{
  links: PrivateLink[];
  backend: StorageBackend;
}> {
  const vaultEntries = getPrivateVaultEntries();
  const bySlug = new Map<string, PrivateLink>();
  let backend: StorageBackend = 'local';

  // 1. Try D1 Auth0 SSO vault sync if signed in
  if (ownerHandle) {
    try {
      const res = await fetch('/api/private-links?scope=vault', {
        headers: await buildHeaders({}),
      });
      if (res.ok) {
        const data = (await res.json()) as { ok: boolean; links?: PrivateLink[] };
        if (data.ok && Array.isArray(data.links)) {
          backend = 'd1';
          for (const link of data.links) {
            bySlug.set(link.slug, link);
          }
        }
      }
    } catch {
      // Fallback below
    }
  }

  // 2. Fetch any vault links stored on D1 that weren't in SSO vault
  if (vaultEntries.length > 0) {
    for (const entry of vaultEntries) {
      if (bySlug.has(entry.slug)) continue;
      try {
        const res = await fetch(
          `/api/private-links?slug=${encodeURIComponent(entry.slug)}`,
          {
            headers: await buildHeaders({ manageKey: entry.manageKey }),
          }
        );
        if (res.ok) {
          const data = (await res.json()) as { ok: boolean; link?: PrivateLink };
          if (data.ok && data.link) {
            backend = 'd1';
            bySlug.set(data.link.slug, data.link);
          }
        }
      } catch {
        // Ignore single fetch fallback
      }
    }
  }

  // 3. Merge local storage links matching vault OR hidden SSO hash
  const localLinks = readJson<StoredPrivateLink[]>(LOCAL_KEYS.links, []);
  const localItems = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []);
  const vaultSlugSet = new Set(vaultEntries.map((v) => v.slug));
  const localSsoHash = ownerHandle
    ? await hashLocal('owner_sso', ownerHandle.trim().toLowerCase())
    : null;

  for (const row of localLinks) {
    if (bySlug.has(row.slug)) continue;
    const isInVault = vaultSlugSet.has(row.slug);
    const isSsoMatch = Boolean(localSsoHash && row.ownerSsoHash === localSsoHash);
    if (isInVault || isSsoMatch) {
      const count = localItems.filter(
        (item) => item.linkSlug === row.slug && !item.isHidden
      ).length;
      bySlug.set(row.slug, stripSecrets(row, count));
    }
  }

  const sorted = Array.from(bySlug.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  return { links: sorted, backend };
}

export interface LoadPrivateLinkViewResult {
  found: boolean;
  link: PrivateLink | null;
  items: PrivateLinkItem[];
  isOwner: boolean;
  locked: boolean;
  backend: StorageBackend;
}

export async function loadPrivateLinkView(params: {
  slug: string;
  pin?: string | null;
  manageKey?: string | null;
  ownerHandle?: string | null;
}): Promise<LoadPrivateLinkViewResult> {
  const cleanSlug = sanitizeSlugClient(params.slug);
  const effectiveManageKey = params.manageKey || getVaultManageKey(cleanSlug);

  try {
    const res = await fetch(
      `/api/private-links?slug=${encodeURIComponent(cleanSlug)}`,
      {
        headers: await buildHeaders({
          manageKey: effectiveManageKey,
          pin: params.pin,
        }),
      }
    );

    if (res.ok) {
      const data = (await res.json()) as {
        ok: boolean;
        link: PrivateLink;
        items: PrivateLinkItem[];
        isOwner: boolean;
        locked: boolean;
      };
      if (data.ok && data.link) {
        return {
          found: true,
          link: data.link,
          items: data.items || [],
          isOwner: Boolean(data.isOwner),
          locked: Boolean(data.locked),
          backend: 'd1',
        };
      }
    }
  } catch {
    // Fall back to local
  }

  const localLinks = readJson<StoredPrivateLink[]>(LOCAL_KEYS.links, []);
  const found = localLinks.find((l) => l.slug === cleanSlug);
  if (!found) {
    return {
      found: false,
      link: null,
      items: [],
      isOwner: false,
      locked: false,
      backend: 'local',
    };
  }

  let isOwner = false;
  if (effectiveManageKey) {
    const keyHash = await hashLocal('manage_key', effectiveManageKey);
    if (keyHash === found.manageKeyHash) isOwner = true;
  }
  if (!isOwner && params.ownerHandle && found.ownerSsoHash) {
    const ssoHash = await hashLocal('owner_sso', params.ownerHandle.trim().toLowerCase());
    if (ssoHash === found.ownerSsoHash) isOwner = true;
  }

  let pinUnlocked = !found.pinHash || isOwner;
  if (!pinUnlocked && params.pin?.trim()) {
    const pHash = await hashLocal('pin', params.pin.trim());
    if (pHash === found.pinHash) pinUnlocked = true;
  }

  if (!pinUnlocked) {
    return {
      found: true,
      link: stripSecrets(found, undefined),
      items: [],
      isOwner: false,
      locked: true,
      backend: 'local',
    };
  }

  const allItems = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []).filter(
    (item) => item.linkSlug === found.slug
  );
  const count = allItems.filter((item) => !item.isHidden).length;
  const publicLink = stripSecrets(found, count);

  const nowMs = Date.now();
  const visibleItems = allItems
    .filter((item) => {
      if (isOwner) return true;
      if (item.isHidden) return false;
      if (item.scheduledAt && new Date(item.scheduledAt).getTime() > nowMs) return false;
      if (found.visibility === 'owner_only') return false;
      if (found.visibility === 'answered_public') {
        return item.isPublished || Boolean(item.ownerReply);
      }
      return true;
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return {
    found: true,
    link: publicLink,
    items: visibleItems,
    isOwner,
    locked: false,
    backend: 'local',
  };
}

export async function verifyPrivateLinkPin(
  slug: string,
  pin: string
): Promise<{ valid: boolean; lockedOut?: boolean; retryAfterSeconds?: number }> {
  const cleanSlug = sanitizeSlugClient(slug);
  try {
    const res = await fetch('/api/private-links', {
      method: 'POST',
      headers: await buildHeaders({ json: true }),
      body: JSON.stringify({ action: 'verify_pin', slug: cleanSlug, pin }),
    });
    if (res.status === 429) {
      const errData = (await res.json().catch(() => ({}))) as { retryAfterSeconds?: number };
      return {
        valid: false,
        lockedOut: true,
        retryAfterSeconds: errData.retryAfterSeconds || 900,
      };
    }
    if (res.ok) {
      const data = (await res.json()) as { ok: boolean; valid?: boolean };
      return { valid: Boolean(data.valid) };
    }
  } catch {
    // Fallback
  }

  const found = readJson<StoredPrivateLink[]>(LOCAL_KEYS.links, []).find(
    (l) => l.slug === cleanSlug
  );
  if (!found) return { valid: false };
  if (!found.pinHash) return { valid: true };
  const hash = await hashLocal('pin', pin);
  return { valid: hash === found.pinHash };
}

export async function claimPrivateLinkWithKey(
  slug: string,
  manageKey: string
): Promise<{
  valid: boolean;
  link?: PrivateLink;
  lockedOut?: boolean;
  retryAfterSeconds?: number;
}> {
  const cleanSlug = sanitizeSlugClient(slug);
  const trimmedKey = manageKey.trim();
  if (!cleanSlug || !trimmedKey) return { valid: false };

  try {
    const res = await fetch('/api/private-links', {
      method: 'POST',
      headers: await buildHeaders({ json: true }),
      body: JSON.stringify({
        action: 'verify_manage_key',
        slug: cleanSlug,
        manageKey: trimmedKey,
      }),
    });
    if (res.status === 429) {
      const errData = (await res.json().catch(() => ({}))) as { retryAfterSeconds?: number };
      return {
        valid: false,
        lockedOut: true,
        retryAfterSeconds: errData.retryAfterSeconds || 900,
      };
    }
    if (res.ok) {
      const data = (await res.json()) as { ok: boolean; valid?: boolean; link?: PrivateLink };
      if (data.valid && data.link) {
        saveVaultEntry({
          slug: data.link.slug,
          moduleType: data.link.moduleType,
          manageKey: trimmedKey,
          createdAt: data.link.createdAt,
        });
        broadcastSyncEvent('private_links');
        return { valid: true, link: data.link };
      }
      return { valid: false };
    }
  } catch {
    // Fallback
  }

  const found = readJson<StoredPrivateLink[]>(LOCAL_KEYS.links, []).find(
    (l) => l.slug === cleanSlug
  );
  if (!found) return { valid: false };
  const hash = await hashLocal('manage_key', trimmedKey);
  if (hash !== found.manageKeyHash) return { valid: false };

  const publicLink = stripSecrets(found);
  saveVaultEntry({
    slug: publicLink.slug,
    moduleType: publicLink.moduleType,
    manageKey: trimmedKey,
    createdAt: publicLink.createdAt,
  });
  broadcastSyncEvent('private_links');
  return { valid: true, link: publicLink };
}

export async function submitPrivateLinkItem(input: {
  slug: string;
  body: string;
  senderAlias?: string;
  triggerTag?: string | null;
  mediaUrl?: string | null;
  parentId?: string | null;
  scheduledAt?: string | null;
  replyTo?: ChatReplyQuote | null;
  pin?: string | null;
  manageKey?: string | null;
  ownerHandle?: string | null;
}): Promise<PrivateLinkItem> {
  const cleanSlug = sanitizeSlugClient(input.slug);
  const effectiveManageKey = input.manageKey || getVaultManageKey(cleanSlug);

  try {
    const res = await fetch('/api/private-links', {
      method: 'POST',
      headers: await buildHeaders({
        manageKey: effectiveManageKey,
        pin: input.pin,
        json: true,
      }),
      body: JSON.stringify({
        action: 'submit_item',
        slug: cleanSlug,
        body: input.body,
        senderAlias: input.senderAlias || 'Anonim',
        triggerTag: input.triggerTag || null,
        mediaUrl: input.mediaUrl || null,
        parentId: input.parentId || null,
        scheduledAt: input.scheduledAt || null,
        replyTo: input.replyTo || null,
      }),
    });

    if (res.ok) {
      const data = (await res.json()) as { ok: boolean; item: PrivateLinkItem };
      if (data.ok && data.item) {
        broadcastSyncEvent('private_links');
        return data.item;
      }
    } else if (res.status !== 503 && res.status !== 404) {
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errData.error || 'SUBMIT_FAILED');
    }
  } catch (err) {
    if (
      err instanceof Error &&
      [
        'LINK_CLOSED_OR_EXPIRED',
        'PIN_REQUIRED',
        'PIN_LOCKED_OUT',
        'SAFETY_POLICY_VIOLATION',
        'RATE_LIMITED',
        'SLOW_MODE_ACTIVE',
        'INVALID_MEDIA_URL',
        'TRIGGER_FORBIDDEN',
      ].includes(err.message)
    ) {
      throw err;
    }
    // Local fallback
  }

  const localLinks = readJson<StoredPrivateLink[]>(LOCAL_KEYS.links, []);
  const target = localLinks.find((l) => l.slug === cleanSlug);
  if (!target) throw new Error('NOT_FOUND');
  if (target.isClosed || checkExpired(target.expiresAt)) {
    throw new Error('LINK_CLOSED_OR_EXPIRED');
  }

  const newItem: PrivateLinkItem = {
    id: makeLocalId('pli'),
    linkSlug: target.slug,
    parentId: input.parentId || null,
    senderAlias: (input.senderAlias || 'Anonim').trim().slice(0, 24) || 'Anonim',
    triggerTag: input.triggerTag || null,
    body: input.body.trim(),
    mediaUrl: input.mediaUrl || null,
    ownerReply: null,
    ownerRepliedAt: null,
    isPublished: target.visibility === 'link_holders',
    isHidden: false,
    scheduledAt: input.scheduledAt || null,
    replyTo: input.replyTo || null,
    likesCount: 0,
    reactions: {},
    createdAt: new Date().toISOString(),
  };

  const localItems = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []);
  writeJson(LOCAL_KEYS.items, [newItem, ...localItems]);
  broadcastSyncEvent('private_links');
  return newItem;
}

export async function likePrivateLinkItem(params: {
  slug: string;
  itemId: string;
  pin?: string | null;
}): Promise<void> {
  const cleanSlug = sanitizeSlugClient(params.slug);
  try {
    const res = await fetch('/api/private-links', {
      method: 'PATCH',
      headers: await buildHeaders({
        pin: params.pin,
        manageKey: getVaultManageKey(cleanSlug),
        json: true,
      }),
      body: JSON.stringify({ action: 'like_item', slug: cleanSlug, itemId: params.itemId }),
    });
    if (res.ok) {
      broadcastSyncEvent('private_links');
      return;
    }
  } catch {
    // Fallback
  }

  const items = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []);
  writeJson(
    LOCAL_KEYS.items,
    items.map((item) =>
      item.id === params.itemId && item.linkSlug === cleanSlug
        ? { ...item, likesCount: item.likesCount + 1 }
        : item
    )
  );
  broadcastSyncEvent('private_links');
}

export async function reactPrivateLinkItem(params: {
  slug: string;
  itemId: string;
  emoji: string;
  pin?: string | null;
}): Promise<void> {
  const cleanSlug = sanitizeSlugClient(params.slug);
  try {
    const res = await fetch('/api/private-links', {
      method: 'PATCH',
      headers: await buildHeaders({
        pin: params.pin,
        manageKey: getVaultManageKey(cleanSlug),
        json: true,
      }),
      body: JSON.stringify({
        action: 'react_item',
        slug: cleanSlug,
        itemId: params.itemId,
        emoji: params.emoji,
      }),
    });
    if (res.ok) {
      broadcastSyncEvent('private_links');
      return;
    }
  } catch {
    // Fallback
  }

  const items = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []);
  writeJson(
    LOCAL_KEYS.items,
    items.map((item) => {
      if (item.id !== params.itemId || item.linkSlug !== cleanSlug) return item;
      const nextReactions = { ...item.reactions };
      nextReactions[params.emoji] = (nextReactions[params.emoji] || 0) + 1;
      return { ...item, reactions: nextReactions };
    })
  );
  broadcastSyncEvent('private_links');
}

export async function replyPrivateLinkItem(params: {
  slug: string;
  itemId: string;
  reply: string;
  publish?: boolean;
  manageKey?: string | null;
  ownerHandle?: string | null;
}): Promise<void> {
  const cleanSlug = sanitizeSlugClient(params.slug);
  const effectiveManageKey = params.manageKey || getVaultManageKey(cleanSlug);

  try {
    const res = await fetch('/api/private-links', {
      method: 'PATCH',
      headers: await buildHeaders({
        manageKey: effectiveManageKey,
        json: true,
      }),
      body: JSON.stringify({
        action: 'reply_item',
        slug: cleanSlug,
        itemId: params.itemId,
        reply: params.reply,
        publish: params.publish !== false,
      }),
    });
    if (res.ok) {
      broadcastSyncEvent('private_links');
      return;
    }
  } catch {
    // Fallback
  }

  const items = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []);
  const nowIso = new Date().toISOString();
  writeJson(
    LOCAL_KEYS.items,
    items.map((item) =>
      item.id === params.itemId && item.linkSlug === cleanSlug
        ? {
            ...item,
            ownerReply: params.reply.trim(),
            ownerRepliedAt: nowIso,
            isPublished: params.publish !== false,
          }
        : item
    )
  );
  broadcastSyncEvent('private_links');
}

export async function togglePrivateItemPublish(params: {
  slug: string;
  itemId: string;
  isPublished: boolean;
  manageKey?: string | null;
  ownerHandle?: string | null;
}): Promise<void> {
  const cleanSlug = sanitizeSlugClient(params.slug);
  const effectiveManageKey = params.manageKey || getVaultManageKey(cleanSlug);

  try {
    const res = await fetch('/api/private-links', {
      method: 'PATCH',
      headers: await buildHeaders({
        manageKey: effectiveManageKey,
        json: true,
      }),
      body: JSON.stringify({
        action: 'toggle_item_publish',
        slug: cleanSlug,
        itemId: params.itemId,
        isPublished: params.isPublished,
      }),
    });
    if (res.ok) {
      broadcastSyncEvent('private_links');
      return;
    }
  } catch {
    // Fallback
  }

  const items = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []);
  writeJson(
    LOCAL_KEYS.items,
    items.map((item) =>
      item.id === params.itemId && item.linkSlug === cleanSlug
        ? { ...item, isPublished: params.isPublished }
        : item
    )
  );
  broadcastSyncEvent('private_links');
}

export async function togglePrivateItemHidden(params: {
  slug: string;
  itemId: string;
  isHidden: boolean;
  manageKey?: string | null;
  ownerHandle?: string | null;
}): Promise<void> {
  const cleanSlug = sanitizeSlugClient(params.slug);
  const effectiveManageKey = params.manageKey || getVaultManageKey(cleanSlug);

  try {
    const res = await fetch('/api/private-links', {
      method: 'PATCH',
      headers: await buildHeaders({
        manageKey: effectiveManageKey,
        json: true,
      }),
      body: JSON.stringify({
        action: 'toggle_item_hidden',
        slug: cleanSlug,
        itemId: params.itemId,
        isHidden: params.isHidden,
      }),
    });
    if (res.ok) {
      broadcastSyncEvent('private_links');
      return;
    }
  } catch {
    // Fallback
  }

  const items = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []);
  writeJson(
    LOCAL_KEYS.items,
    items.map((item) =>
      item.id === params.itemId && item.linkSlug === cleanSlug
        ? { ...item, isHidden: params.isHidden }
        : item
    )
  );
  broadcastSyncEvent('private_links');
}

export async function updatePrivateLinkSettings(params: {
  slug: string;
  title?: string;
  prompt?: string;
  displayAlias?: string;
  visibility?: PrivateVisibility;
  isClosed?: boolean;
  pin?: string;
  removePin?: boolean;
  expiresIn?: PrivateExpiryPreset;
  manageKey?: string | null;
  ownerHandle?: string | null;
}): Promise<PrivateLink | null> {
  const cleanSlug = sanitizeSlugClient(params.slug);
  const effectiveManageKey = params.manageKey || getVaultManageKey(cleanSlug);

  try {
    const res = await fetch('/api/private-links', {
      method: 'PATCH',
      headers: await buildHeaders({
        manageKey: effectiveManageKey,
        json: true,
      }),
      body: JSON.stringify({
        action: 'update_settings',
        slug: cleanSlug,
        title: params.title,
        prompt: params.prompt,
        displayAlias: params.displayAlias,
        visibility: params.visibility,
        isClosed: params.isClosed,
        pin: params.pin,
        removePin: params.removePin,
        expiresIn: params.expiresIn,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { ok: boolean; link?: PrivateLink };
      broadcastSyncEvent('private_links');
      return data.link || null;
    }
  } catch {
    // Fallback
  }

  const localLinks = readJson<StoredPrivateLink[]>(LOCAL_KEYS.links, []);
  let updatedRow: StoredPrivateLink | null = null;
  const nextPinHash =
    params.pin && params.pin.trim() ? await hashLocal('pin', params.pin.trim()) : undefined;

  const nextLinks = localLinks.map((row) => {
    if (row.slug !== cleanSlug) return row;
    const pinHash = params.removePin
      ? null
      : nextPinHash !== undefined
        ? nextPinHash
        : row.pinHash;
    const expiresAt =
      params.expiresIn !== undefined ? computeExpiresAt(params.expiresIn) : row.expiresAt;
    updatedRow = {
      ...row,
      title: params.title !== undefined ? params.title.trim() || row.title : row.title,
      prompt: params.prompt !== undefined ? params.prompt.trim() || row.prompt : row.prompt,
      displayAlias:
        params.displayAlias !== undefined
          ? params.displayAlias.trim().slice(0, 32) || row.displayAlias
          : row.displayAlias,
      visibility: params.visibility ?? row.visibility,
      isClosed: params.isClosed ?? row.isClosed,
      pinHash,
      hasPin: Boolean(pinHash),
      expiresAt,
      isExpired: checkExpired(expiresAt),
    };
    return updatedRow;
  });

  writeJson(LOCAL_KEYS.links, nextLinks);
  broadcastSyncEvent('private_links');
  return updatedRow ? stripSecrets(updatedRow) : null;
}

export async function deletePrivateLink(params: {
  slug: string;
  manageKey?: string | null;
  ownerHandle?: string | null;
}): Promise<void> {
  const cleanSlug = sanitizeSlugClient(params.slug);
  const effectiveManageKey = params.manageKey || getVaultManageKey(cleanSlug);

  try {
    const res = await fetch(`/api/private-links?slug=${encodeURIComponent(cleanSlug)}`, {
      method: 'DELETE',
      headers: await buildHeaders({
        manageKey: effectiveManageKey,
      }),
    });
    if (res.ok) {
      removeVaultEntry(cleanSlug);
      broadcastSyncEvent('private_links');
      return;
    }
  } catch {
    // Fallback
  }

  const localLinks = readJson<StoredPrivateLink[]>(LOCAL_KEYS.links, []).filter(
    (l) => l.slug !== cleanSlug
  );
  const localItems = readJson<PrivateLinkItem[]>(LOCAL_KEYS.items, []).filter(
    (item) => item.linkSlug !== cleanSlug
  );
  writeJson(LOCAL_KEYS.links, localLinks);
  writeJson(LOCAL_KEYS.items, localItems);
  removeVaultEntry(cleanSlug);
  broadcastSyncEvent('private_links');
}
