import {
  SEED_CHAT_MESSAGES,
  SEED_POSTS,
  SEED_QA,
  SEED_ROOMS,
} from '../data/seedData';
import { getAuthHeaders } from './authSession';
import type {
  ChatMessage,
  ChatReplyQuote,
  ChatRoom,
  CustomTrigger,
  InteractionMode,
  MenfessPost,
  MenfessReply,
  PostAudienceScope,
  QaMessage,
  TriggerTag,
} from '../types/menfess';

export type StorageBackend = 'd1' | 'local';

const KEYS = {
  posts: 'vz_menfess_posts_v1',
  qa: 'vz_menfess_qa_v1',
  rooms: 'vz_menfess_rooms_v1',
  messages: 'vz_menfess_chat_messages_v1',
} as const;

const CHANNEL_NAME = 'vz_menfess_sync_v1';

const FATAL_API_ERRORS = new Set([
  'TRIGGER_FORBIDDEN',
  'TRIGGER_NOT_FOUND',
  'AUDIENCE_HANDLES_REQUIRED',
  'SAFETY_POLICY_VIOLATION',
  'RATE_LIMITED',
  'SLOW_MODE_ACTIVE',
  'SSO_REQUIRED',
  'FORBIDDEN',
  'FORBIDDEN_OWNER_MISMATCH',
  'INVALID_MEDIA_URL',
  'ROOM_EXISTS',
  'ROOM_NOT_FOUND',
  'PAYLOAD_TOO_LARGE',
]);

function makeLocalId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${rand}`;
}

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      return JSON.parse(raw) as T;
    }
  } catch {
    // Ignore storage read error
  }
  return fallback;
}

function writeLocal<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage write error
  }
}

export type SyncTopic = 'posts' | 'qa' | 'rooms' | 'private_links' | 'triggers';

export function broadcastSyncEvent(topic: SyncTopic): void {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) return;
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage({ topic, at: Date.now() });
    ch.close();
  } catch {
    // Ignore broadcast error
  }
}

export function subscribeSyncEvents(onTopic: (topic: SyncTopic) => void): () => void {
  if (typeof window === 'undefined' || !('BroadcastChannel' in window)) {
    return () => {};
  }
  const ch = new BroadcastChannel(CHANNEL_NAME);
  ch.onmessage = (event: MessageEvent<{ topic?: SyncTopic }>) => {
    if (event.data?.topic) {
      onTopic(event.data.topic);
    }
  };
  return () => ch.close();
}

function promoteDueLocalPosts(posts: MenfessPost[]): MenfessPost[] {
  const now = Date.now();
  let changed = false;
  const next = posts.map((post) => {
    if (
      post.status === 'scheduled' &&
      post.scheduledAt &&
      new Date(post.scheduledAt).getTime() <= now
    ) {
      changed = true;
      return { ...post, status: 'published' as const };
    }
    return post;
  });
  if (changed) {
    writeLocal(KEYS.posts, next);
  }
  return next;
}

function promoteDueLocalQa(items: QaMessage[]): QaMessage[] {
  const now = Date.now();
  let changed = false;
  const next = items.map((item) => {
    if (
      item.status === 'scheduled' &&
      item.scheduledAt &&
      new Date(item.scheduledAt).getTime() <= now
    ) {
      changed = true;
      return { ...item, status: 'pending' as const };
    }
    return item;
  });
  if (changed) {
    writeLocal(KEYS.qa, next);
  }
  return next;
}

async function tryApiJson<T>(
  url: string,
  init?: RequestInit,
  options?: { propagateErrors?: boolean }
): Promise<T | null> {
  try {
    const headers = await getAuthHeaders({
      'Content-Type': 'application/json',
      ...((init?.headers as Record<string, string>) || {}),
    });
    const res = await fetch(url, {
      ...init,
      headers,
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = (await res.json()) as T & {
      ok?: boolean;
      source?: string;
      error?: string;
      fallbackRequired?: boolean;
    };
    if (res.ok && data && data.ok === true && data.source === 'd1') {
      return data;
    }
    if (
      options?.propagateErrors &&
      !data?.fallbackRequired &&
      res.status !== 503 &&
      data?.error &&
      FATAL_API_ERRORS.has(data.error)
    ) {
      throw new Error(data.error);
    }
    return null;
  } catch (err) {
    if (options?.propagateErrors && err instanceof Error && FATAL_API_ERRORS.has(err.message)) {
      throw err;
    }
    return null;
  }
}

function stripBangsLocal(tag: string): string {
  return tag.trim().replace(/^!+|!+$/g, '').toLowerCase();
}

function readLocalCustomTriggersRaw(): CustomTrigger[] {
  try {
    const raw = localStorage.getItem('vz_menfess_custom_triggers_v1');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomTrigger[]) : [];
  } catch {
    return [];
  }
}

function canViewerReadLocalPost(
  post: MenfessPost,
  viewerHandle: string | null,
  customTriggers: CustomTrigger[]
): boolean {
  const scope = post.audienceScope || 'everyone';
  if (scope === 'everyone') return true;
  if (!viewerHandle) return false;
  const viewer = viewerHandle.toLowerCase();

  const author = post.authorSsoHandle?.toLowerCase() || post.senderHandle?.toLowerCase() || null;
  if (author && author === viewer) return true;

  if (scope === 'owner_only') return false;

  if (scope === 'specific_users') {
    return (post.audienceHandles || []).some((h) => h.toLowerCase() === viewer);
  }

  if (scope === 'trigger_circle') {
    const canonical = stripBangsLocal(post.triggerTag);
    const trig = customTriggers.find((t) => t.canonicalWord.toLowerCase() === canonical);
    if (!trig) return false;
    if (trig.usageScope === 'public') return true;
    if (trig.ownerHandle.toLowerCase() === viewer) return true;
    if (trig.usageScope === 'shared') {
      return trig.sharedHandles.some((h) => h.toLowerCase() === viewer);
    }
    return false;
  }

  return true;
}

export async function loadMenfessPosts(viewerHandle: string | null = null): Promise<{
  posts: MenfessPost[];
  backend: StorageBackend;
}> {
  const remote = await tryApiJson<{ ok: true; source: 'd1'; posts: MenfessPost[] }>(
    '/api/menfess'
  );
  if (remote) {
    return { posts: remote.posts, backend: 'd1' };
  }
  const allLocal = promoteDueLocalPosts(readLocal<MenfessPost[]>(KEYS.posts, SEED_POSTS));
  const localTriggers = readLocalCustomTriggersRaw();
  const visible = allLocal
    .filter((p) => canViewerReadLocalPost(p, viewerHandle, localTriggers))
    .map((p) => ({
      ...p,
      isOwnPost: Boolean(
        viewerHandle &&
          (p.authorSsoHandle?.toLowerCase() === viewerHandle.toLowerCase() ||
            p.senderHandle?.toLowerCase() === viewerHandle.toLowerCase())
      ),
    }));
  return { posts: visible, backend: 'local' };
}

export async function createMenfessPost(input: {
  mode: InteractionMode;
  senderHandle: string | null;
  recipientHandle: string | null;
  triggerTag: TriggerTag;
  body: string;
  mediaUrl: string | null;
  scheduledAt: string | null;
  audienceScope?: PostAudienceScope;
  audienceHandles?: string[];
  actorHandle?: string | null;
}): Promise<{ post: MenfessPost; backend: StorageBackend }> {
  const remote = await tryApiJson<{ ok: true; source: 'd1'; post: MenfessPost }>(
    '/api/menfess',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    { propagateErrors: true }
  );
  if (remote) {
    return { post: remote.post, backend: 'd1' };
  }

  const isScheduled =
    Boolean(input.scheduledAt) && new Date(input.scheduledAt!).getTime() > Date.now() + 15_000;

  const audienceScope: PostAudienceScope = input.actorHandle
    ? input.audienceScope || 'everyone'
    : 'everyone';
  const audienceHandles =
    audienceScope === 'specific_users' ? input.audienceHandles || [] : [];

  const post: MenfessPost = {
    id: makeLocalId('mf'),
    mode: input.mode,
    senderHandle: input.mode.startsWith('anon_') ? null : input.senderHandle,
    recipientHandle: input.mode.endsWith('_user') ? input.recipientHandle : null,
    triggerTag: input.triggerTag,
    body: input.body,
    mediaUrl: input.mediaUrl,
    status: isScheduled ? 'scheduled' : 'published',
    scheduledAt: isScheduled ? input.scheduledAt : null,
    likesCount: 0,
    audienceScope,
    audienceHandles,
    authorSsoHandle: input.actorHandle || null,
    isOwnPost: Boolean(input.actorHandle),
    createdAt: new Date().toISOString(),
    replies: [],
  };

  const current = readLocal<MenfessPost[]>(KEYS.posts, SEED_POSTS);
  const next = [post, ...current.filter((p) => p.id !== post.id)];
  writeLocal(KEYS.posts, next);
  broadcastSyncEvent('posts');
  return { post, backend: 'local' };
}

export async function publishScheduledPostNow(postId: string): Promise<void> {
  const remote = await tryApiJson<{ ok: true; source: 'd1' }>(
    '/api/menfess',
    {
      method: 'PATCH',
      body: JSON.stringify({ action: 'publish_now', postId }),
    },
    { propagateErrors: true }
  );
  if (remote) return;

  const current = readLocal<MenfessPost[]>(KEYS.posts, SEED_POSTS);
  const next = current.map((p) =>
    p.id === postId
      ? { ...p, status: 'published' as const, scheduledAt: null, createdAt: new Date().toISOString() }
      : p
  );
  writeLocal(KEYS.posts, next);
  broadcastSyncEvent('posts');
}

export async function likeMenfessPost(postId: string): Promise<void> {
  const remote = await tryApiJson<{ ok: true; source: 'd1' }>('/api/menfess', {
    method: 'PATCH',
    body: JSON.stringify({ action: 'like', postId }),
  });
  if (remote) return;

  const current = readLocal<MenfessPost[]>(KEYS.posts, SEED_POSTS);
  const next = current.map((p) =>
    p.id === postId ? { ...p, likesCount: p.likesCount + 1 } : p
  );
  writeLocal(KEYS.posts, next);
  broadcastSyncEvent('posts');
}

export async function addMenfessReply(input: {
  postId: string;
  parentReplyId: string | null;
  isAnonymous: boolean;
  authorHandle: string | null;
  body: string;
}): Promise<MenfessReply> {
  const remote = await tryApiJson<{ ok: true; source: 'd1'; reply: MenfessReply }>(
    '/api/menfess',
    {
      method: 'PATCH',
      body: JSON.stringify({ action: 'reply', ...input }),
    },
    { propagateErrors: true }
  );
  if (remote) return remote.reply;

  const reply: MenfessReply = {
    id: makeLocalId('rep'),
    postId: input.postId,
    parentReplyId: input.parentReplyId,
    isAnonymous: input.isAnonymous,
    authorHandle: input.isAnonymous ? null : input.authorHandle,
    body: input.body,
    likesCount: 0,
    createdAt: new Date().toISOString(),
  };

  const current = readLocal<MenfessPost[]>(KEYS.posts, SEED_POSTS);
  const next = current.map((p) =>
    p.id === input.postId
      ? { ...p, replies: [...p.replies.filter((r) => r.id !== reply.id), reply] }
      : p
  );
  writeLocal(KEYS.posts, next);
  broadcastSyncEvent('posts');
  return reply;
}

export async function loadQaMessages(viewerHandle: string | null = null): Promise<{
  messages: QaMessage[];
  backend: StorageBackend;
}> {
  const remote = await tryApiJson<{ ok: true; source: 'd1'; messages: QaMessage[] }>(
    '/api/inbox'
  );
  if (remote) {
    return { messages: remote.messages, backend: 'd1' };
  }
  const normalizedViewer = viewerHandle?.trim().toLowerCase() || null;
  const local = promoteDueLocalQa(readLocal<QaMessage[]>(KEYS.qa, SEED_QA)).filter((item) => {
    if (item.pool === 'personal') {
      return Boolean(
        normalizedViewer &&
          item.recipientHandle &&
          item.recipientHandle.toLowerCase() === normalizedViewer
      );
    }
    return item.status !== 'hidden';
  });
  return { messages: local, backend: 'local' };
}

export async function createQaMessage(input: {
  pool: 'random' | 'personal';
  mode: InteractionMode;
  senderHandle: string | null;
  recipientHandle: string | null;
  question: string;
  scheduledAt: string | null;
}): Promise<QaMessage> {
  const remote = await tryApiJson<{ ok: true; source: 'd1'; message: QaMessage }>(
    '/api/inbox',
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
    { propagateErrors: true }
  );
  if (remote) return remote.message;

  const isScheduled =
    Boolean(input.scheduledAt) && new Date(input.scheduledAt!).getTime() > Date.now() + 15_000;

  const msg: QaMessage = {
    id: makeLocalId('qa'),
    pool: input.pool,
    mode: input.mode,
    senderHandle: input.mode.startsWith('anon_') ? null : input.senderHandle,
    recipientHandle: input.recipientHandle,
    question: input.question,
    answer: null,
    answeredBy: null,
    status: isScheduled ? 'scheduled' : 'pending',
    scheduledAt: isScheduled ? input.scheduledAt : null,
    crossPostedId: null,
    answeredAt: null,
    createdAt: new Date().toISOString(),
  };

  const current = readLocal<QaMessage[]>(KEYS.qa, SEED_QA);
  const next = [msg, ...current.filter((item) => item.id !== msg.id)];
  writeLocal(KEYS.qa, next);
  broadcastSyncEvent('qa');
  return msg;
}

export async function answerQaMessage(input: {
  id: string;
  question?: string;
  answer: string;
  actorHandle: string | null;
  crossPostToTimeline: boolean;
}): Promise<void> {
  const remote = await tryApiJson<{ ok: true; source: 'd1' }>(
    '/api/inbox',
    {
      method: 'PATCH',
      body: JSON.stringify({
        action: 'answer',
        id: input.id,
        answer: input.answer,
      }),
    },
    { propagateErrors: true }
  );

  const current = readLocal<QaMessage[]>(KEYS.qa, SEED_QA);
  const target = current.find((m) => m.id === input.id);
  const questionText = (input.question || target?.question || '').trim();

  let crossPostedId: string | null = null;
  if (input.crossPostToTimeline && questionText) {
    const qaSummary = `Q: "${questionText}"\n\nA: ${input.answer}`;
    const created = await createMenfessPost({
      mode: input.actorHandle ? 'user_to_anon' : 'anon_to_anon',
      senderHandle: input.actorHandle,
      recipientHandle: null,
      triggerTag: 'tanya!',
      body: qaSummary,
      mediaUrl: null,
      scheduledAt: null,
      actorHandle: input.actorHandle,
    });
    crossPostedId = created.post.id;
  }

  if (remote) return;

  const next = current.map((m) =>
    m.id === input.id
      ? {
          ...m,
          answer: input.answer,
          answeredBy: input.actorHandle || 'Anonim',
          status: 'answered' as const,
          answeredAt: new Date().toISOString(),
          crossPostedId,
        }
      : m
  );
  writeLocal(KEYS.qa, next);
  broadcastSyncEvent('qa');
}

export async function setQaMessageVisibility(input: {
  id: string;
  action: 'hide' | 'restore';
  actorHandle: string | null;
}): Promise<void> {
  const remote = await tryApiJson<{ ok: true; source: 'd1' }>(
    '/api/inbox',
    {
      method: 'PATCH',
      body: JSON.stringify({ id: input.id, action: input.action }),
    },
    { propagateErrors: true }
  );
  if (remote) return;

  const current = readLocal<QaMessage[]>(KEYS.qa, SEED_QA);
  const next = current.map((m) =>
    m.id === input.id
      ? {
          ...m,
          status:
            input.action === 'hide'
              ? ('hidden' as const)
              : m.answer
                ? ('answered' as const)
                : ('pending' as const),
        }
      : m
  );
  writeLocal(KEYS.qa, next);
  broadcastSyncEvent('qa');
}

export async function loadRoomsAndMessages(roomSlug?: string): Promise<{
  rooms: ChatRoom[];
  messages: ChatMessage[];
  backend: StorageBackend;
}> {
  const query = roomSlug ? `?room=${encodeURIComponent(roomSlug)}` : '';
  const remote = await tryApiJson<{
    ok: true;
    source: 'd1';
    rooms: ChatRoom[];
    messages: ChatMessage[];
  }>(`/api/rooms${query}`);
  if (remote) {
    return { rooms: remote.rooms, messages: remote.messages, backend: 'd1' };
  }

  const rooms = readLocal<ChatRoom[]>(KEYS.rooms, SEED_ROOMS);
  const allMsgs = readLocal<ChatMessage[]>(KEYS.messages, SEED_CHAT_MESSAGES);
  const messages = roomSlug ? allMsgs.filter((m) => m.roomSlug === roomSlug) : allMsgs;
  return { rooms, messages, backend: 'local' };
}

export async function createChatRoom(input: {
  name: string;
  description: string;
  category: 'community' | 'ecosystem';
  slowModeSeconds: number;
  createdBy: string | null;
}): Promise<ChatRoom> {
  const remote = await tryApiJson<{ ok: true; source: 'd1'; room: ChatRoom }>(
    '/api/rooms',
    {
      method: 'POST',
      body: JSON.stringify({
        action: 'create_room',
        name: input.name,
        description: input.description,
        category: 'community',
        slowModeSeconds: input.slowModeSeconds,
      }),
    },
    { propagateErrors: true }
  );
  if (remote) return remote.room;

  const slug = input.name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-\s]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  const room: ChatRoom = {
    slug: slug || makeLocalId('room'),
    name: slug || makeLocalId('room'),
    category: 'community',
    description: {
      id: input.description.trim(),
      en: input.description.trim(),
    },
    slowModeSeconds: Math.min(30, Math.max(0, input.slowModeSeconds)),
    createdBy: input.createdBy || 'komunitas',
    createdAt: new Date().toISOString(),
  };

  const current = readLocal<ChatRoom[]>(KEYS.rooms, SEED_ROOMS);
  if (!current.some((r) => r.slug === room.slug)) {
    writeLocal(KEYS.rooms, [...current, room]);
    broadcastSyncEvent('rooms');
  }
  return room;
}

export async function sendRoomMessage(input: {
  roomSlug: string;
  isAnonymous: boolean;
  authorAlias: string;
  authorHandle: string | null;
  body: string;
  replyTo: ChatReplyQuote | null;
}): Promise<ChatMessage> {
  const remote = await tryApiJson<{ ok: true; source: 'd1'; message: ChatMessage }>(
    '/api/rooms',
    {
      method: 'POST',
      body: JSON.stringify({ action: 'message', ...input }),
    },
    { propagateErrors: true }
  );
  if (remote) return remote.message;

  const msg: ChatMessage = {
    id: makeLocalId('msg'),
    roomSlug: input.roomSlug,
    isAnonymous: input.isAnonymous,
    authorAlias: input.isAnonymous ? input.authorAlias : `@${input.authorHandle || 'member'}`,
    authorHandle: input.isAnonymous ? null : input.authorHandle,
    body: input.body,
    replyTo: input.replyTo,
    reactions: {},
    createdAt: new Date().toISOString(),
  };

  const current = readLocal<ChatMessage[]>(KEYS.messages, SEED_CHAT_MESSAGES);
  writeLocal(KEYS.messages, [...current.filter((m) => m.id !== msg.id), msg]);
  broadcastSyncEvent('rooms');
  return msg;
}

export async function reactToRoomMessage(messageId: string, emoji: string): Promise<void> {
  const remote = await tryApiJson<{ ok: true; source: 'd1' }>('/api/rooms', {
    method: 'POST',
    body: JSON.stringify({ action: 'react', messageId, emoji }),
  });
  if (remote) return;

  const current = readLocal<ChatMessage[]>(KEYS.messages, SEED_CHAT_MESSAGES);
  const next = current.map((m) => {
    if (m.id !== messageId) return m;
    return {
      ...m,
      reactions: {
        ...m.reactions,
        [emoji]: (m.reactions[emoji] || 0) + 1,
      },
    };
  });
  writeLocal(KEYS.messages, next);
  broadcastSyncEvent('rooms');
}
