export type Language = 'id' | 'en';

export type InteractionMode =
  | 'anon_to_anon'
  | 'anon_to_user'
  | 'user_to_anon'
  | 'user_to_user';

export type DefaultTriggerTag =
  | 'fess!'
  | 'tanya!'
  | 'curhat!'
  | 'apresiasi!'
  | 'kampus!'
  | 'karya!';

export type TriggerTag = string;

export type TriggerBangPosition = 'prefix' | 'suffix';
export type TriggerUsageScope = 'private' | 'shared' | 'public';
export type PostAudienceScope = 'everyone' | 'trigger_circle' | 'specific_users' | 'owner_only';

export interface CustomTrigger {
  canonicalWord: string;
  bangPosition: TriggerBangPosition;
  displayTag: string;
  ownerHandle: string;
  usageScope: TriggerUsageScope;
  sharedHandles: string[];
  createdAt: string;
  updatedAt?: string;
}

export interface MenfessReply {
  id: string;
  postId: string;
  parentReplyId: string | null;
  isAnonymous: boolean;
  authorHandle: string | null;
  body: string;
  likesCount: number;
  createdAt: string;
}

export interface MenfessPost {
  id: string;
  mode: InteractionMode;
  senderHandle: string | null;
  recipientHandle: string | null;
  triggerTag: TriggerTag;
  body: string;
  mediaUrl: string | null;
  status: 'published' | 'scheduled' | 'hidden';
  scheduledAt: string | null;
  likesCount: number;
  createdAt: string;
  replies: MenfessReply[];
  audienceScope?: PostAudienceScope;
  audienceHandles?: string[];
  authorSsoHandle?: string | null;
  isOwnPost?: boolean;
}

export interface QaMessage {
  id: string;
  pool: 'random' | 'personal';
  mode: InteractionMode;
  senderHandle: string | null;
  recipientHandle: string | null;
  question: string;
  answer: string | null;
  answeredBy: string | null;
  status: 'pending' | 'answered' | 'scheduled' | 'hidden';
  scheduledAt: string | null;
  crossPostedId: string | null;
  answeredAt: string | null;
  createdAt: string;
}

export interface ChatRoom {
  slug: string;
  name: string;
  category: 'community' | 'ecosystem';
  description: {
    id: string;
    en: string;
  };
  slowModeSeconds: number;
  createdBy: string;
  createdAt: string;
}

export interface ChatReplyQuote {
  id: string;
  author: string;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  roomSlug: string;
  isAnonymous: boolean;
  authorAlias: string;
  authorHandle: string | null;
  body: string;
  replyTo: ChatReplyQuote | null;
  reactions: Record<string, number>;
  createdAt: string;
}

export interface VisualCardDraft {
  sourceType: 'menfess' | 'qa' | 'custom';
  mode: InteractionMode;
  fromLabel: string;
  toLabel: string;
  triggerTag: string;
  message: string;
  replyText: string;
  replyAuthor: string;
  timestampLabel: string;
  shareUrl: string;
}

export interface AbusePrefill {
  targetUrl: string;
  category: string;
  details: string;
}

export interface VzSsoAccount {
  isAuthenticated: boolean;
  sub?: string;
  username: string;
  displayName: string;
  email?: string;
  picture?: string;
  blockedWords: string[];
}

export type PrivateModuleType = 'qa' | 'menfess' | 'chat' | 'card_prompt';
export type PrivatePrefix = 'q' | 'm' | 'c' | 'k';
export type PrivateVisibility = 'owner_only' | 'answered_public' | 'link_holders';
export type PrivateExpiryPreset = 'forever' | '24h' | '7d' | '30d';

export const PRIVATE_MODULE_PREFIX: Record<PrivateModuleType, PrivatePrefix> = {
  qa: 'q',
  menfess: 'm',
  chat: 'c',
  card_prompt: 'k',
};

export const PREFIX_TO_MODULE: Record<PrivatePrefix, PrivateModuleType> = {
  q: 'qa',
  m: 'menfess',
  c: 'chat',
  k: 'card_prompt',
};

export function buildPrivatePath(moduleType: PrivateModuleType, slug: string): string {
  return `/${PRIVATE_MODULE_PREFIX[moduleType]}/${slug}`;
}

export function buildPrivateUrl(moduleType: PrivateModuleType, slug: string): string {
  return `https://menfess.vz.gay${buildPrivatePath(moduleType, slug)}`;
}

export interface PrivateLink {
  slug: string;
  moduleType: PrivateModuleType;
  title: string;
  prompt: string;
  displayAlias: string;
  visibility: PrivateVisibility;
  hasPin: boolean;
  expiresAt: string | null;
  isClosed: boolean;
  isExpired: boolean;
  slowModeSeconds: number;
  createdAt: string;
  itemCount?: number;
}

export interface PrivateLinkItem {
  id: string;
  linkSlug: string;
  parentId: string | null;
  senderAlias: string;
  triggerTag: string | null;
  body: string;
  mediaUrl: string | null;
  ownerReply: string | null;
  ownerRepliedAt: string | null;
  isPublished: boolean;
  isHidden: boolean;
  scheduledAt: string | null;
  replyTo: ChatReplyQuote | null;
  likesCount: number;
  reactions: Record<string, number>;
  createdAt: string;
}

export interface PrivateVaultEntry {
  slug: string;
  moduleType: PrivateModuleType;
  manageKey: string;
  createdAt: string;
}

