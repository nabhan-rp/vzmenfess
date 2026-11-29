import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  Clock,
  Copy,
  CornerDownRight,
  Flag,
  Globe,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  getModeLabel,
  MENFESS_COPY,
  MODE_META,
  TRIGGER_TAGS,
} from '../data/menfessI18n';
import {
  parseSharedHandlesInput,
  stripTriggerBangs,
} from '../lib/customTriggerStore';
import {
  evaluateModeration,
  isValidHttpUrl,
  maskMildProfanity,
  redactPii,
  sanitizeHandleInput,
} from '../lib/moderation';
import { formatRelativeTime, formatScheduleTime } from '../lib/timeFormat';
import type {
  AbusePrefill,
  CustomTrigger,
  InteractionMode,
  Language,
  MenfessPost,
  MenfessReply,
  PostAudienceScope,
  TriggerTag,
  VisualCardDraft,
  VzSsoAccount,
} from '../types/menfess';

interface MenfessBoardTimelineProps {
  lang: Language;
  posts: MenfessPost[];
  account: VzSsoAccount;
  customTriggers: CustomTrigger[];
  pickedTriggerSignal?: { tag: string; seq: number } | null;
  onOpenTriggerManager: () => void;
  onCreatePost: (input: {
    mode: InteractionMode;
    senderHandle: string | null;
    recipientHandle: string | null;
    triggerTag: TriggerTag;
    body: string;
    mediaUrl: string | null;
    scheduledAt: string | null;
    audienceScope: PostAudienceScope;
    audienceHandles: string[];
  }) => Promise<void>;
  onPublishScheduledNow: (postId: string) => Promise<void>;
  onLikePost: (postId: string) => Promise<void>;
  onAddReply: (input: {
    postId: string;
    parentReplyId: string | null;
    isAnonymous: boolean;
    authorHandle: string | null;
    body: string;
  }) => Promise<void>;
  onCreateCard: (draft: VisualCardDraft) => void;
  onReportAbuse: (prefill: AbusePrefill) => void;
  onOpenInboxHandle: (handle: string) => void;
  onOpenSsoModal: () => void;
}

type BoardTab = 'board' | 'timeline' | 'scheduled';

const MODES: InteractionMode[] = [
  'anon_to_anon',
  'anon_to_user',
  'user_to_anon',
  'user_to_user',
];

function getDefaultScheduleInput(): string {
  const dt = new Date(Date.now() + 30 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function MenfessBoardTimeline({
  lang,
  posts,
  account,
  customTriggers,
  pickedTriggerSignal,
  onOpenTriggerManager,
  onCreatePost,
  onPublishScheduledNow,
  onLikePost,
  onAddReply,
  onCreateCard,
  onReportAbuse,
  onOpenInboxHandle,
  onOpenSsoModal,
}: MenfessBoardTimelineProps) {
  const t = MENFESS_COPY[lang].timeline;

  // Composer state
  const [mode, setMode] = useState<InteractionMode>('anon_to_anon');
  const [triggerTag, setTriggerTag] = useState<TriggerTag>('fess!');
  const [audienceScope, setAudienceScope] = useState<PostAudienceScope>('everyone');
  const [audienceHandlesInput, setAudienceHandlesInput] = useState('');
  const [senderInput, setSenderInput] = useState('');
  const [recipientInput, setRecipientInput] = useState('');
  const [body, setBody] = useState('');
  const [showMediaInput, setShowMediaInput] = useState(false);
  const [mediaUrl, setMediaUrl] = useState('');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleValue, setScheduleValue] = useState(getDefaultScheduleInput);
  const [submitting, setSubmitting] = useState(false);
  const [composerError, setComposerError] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  // Feed filters & view mode
  const [activeTab, setActiveTab] = useState<BoardTab>('timeline');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | InteractionMode>('all');
  const [filterTrigger, setFilterTrigger] = useState<'all' | TriggerTag>('all');

  // Post interactions
  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({
    mf_seed_01: true,
  });
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyTargets, setReplyTargets] = useState<Record<string, MenfessReply | null>>({});
  const [replyAsAnon, setReplyAsAnon] = useState(true);
  const [copiedPostId, setCopiedPostId] = useState<string | null>(null);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  // Sync trigger chosen from CustomTriggerModal
  useEffect(() => {
    if (pickedTriggerSignal?.tag) {
      setTriggerTag(pickedTriggerSignal.tag);
    }
  }, [pickedTriggerSignal]);

  const activeCustomTrigger = useMemo(() => {
    const canonical = stripTriggerBangs(triggerTag);
    return (
      customTriggers.find((ct) => ct.canonicalWord.toLowerCase() === canonical) || null
    );
  }, [customTriggers, triggerTag]);

  // Reset trigger_circle audience if user switches back to a built-in default tag
  useEffect(() => {
    if (!activeCustomTrigger && audienceScope === 'trigger_circle') {
      setAudienceScope('everyone');
    }
  }, [activeCustomTrigger, audienceScope]);

  // Reset audience to everyone if user signs out
  useEffect(() => {
    if (!account.isAuthenticated && audienceScope !== 'everyone') {
      setAudienceScope('everyone');
    }
  }, [account.isAuthenticated, audienceScope]);

  const filterTriggerOptions = useMemo(() => {
    const list: string[] = [...TRIGGER_TAGS];
    const seen = new Set(list.map((tag) => tag.toLowerCase()));
    for (const ct of customTriggers) {
      if (!seen.has(ct.displayTag.toLowerCase())) {
        seen.add(ct.displayTag.toLowerCase());
        list.push(ct.displayTag);
      }
    }
    for (const p of posts) {
      if (p.triggerTag && !seen.has(p.triggerTag.toLowerCase())) {
        seen.add(p.triggerTag.toLowerCase());
        list.push(p.triggerTag);
      }
    }
    return list;
  }, [customTriggers, posts]);

  const modResult = useMemo(() => evaluateModeration(body, lang), [body, lang]);

  const effectiveSenderHandle = account.isAuthenticated
    ? account.username
    : sanitizeHandleInput(senderInput);

  const publishedCount = useMemo(
    () => posts.filter((p) => p.status === 'published').length,
    [posts]
  );
  const scheduledCount = useMemo(
    () => posts.filter((p) => p.status === 'scheduled').length,
    [posts]
  );

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      if (activeTab === 'scheduled') {
        if (post.status !== 'scheduled') return false;
      } else {
        if (post.status !== 'published') return false;
      }
      if (filterMode !== 'all' && post.mode !== filterMode) return false;
      if (filterTrigger !== 'all' && post.triggerTag !== filterTrigger) return false;
      if (q) {
        const hay = [
          post.body,
          post.triggerTag,
          post.senderHandle || '',
          post.recipientHandle || '',
          ...post.replies.map((r) => `${r.body} ${r.authorHandle || ''}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [posts, activeTab, filterMode, filterTrigger, searchQuery]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(''), 3200);
  };

  const handleSubmitPost = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setComposerError('');

    const trimmed = body.trim();
    if (trimmed.length < 3) {
      setComposerError(
        lang === 'id'
          ? 'Isi pesan minimal 3 karakter.'
          : 'Message must be at least 3 characters.'
      );
      return;
    }

    if (!modResult.allowed) {
      setComposerError(modResult.reasons[0] || 'Konten diblokir oleh filter keselamatan.');
      return;
    }

    const needsSender = mode.startsWith('user_');
    const needsRecipient = mode.endsWith('_user');
    const cleanSender = needsSender ? effectiveSenderHandle : null;
    const cleanRecipient = needsRecipient ? sanitizeHandleInput(recipientInput) : null;

    if (needsSender && !cleanSender) {
      setComposerError(
        lang === 'id'
          ? 'Isi username pengirim atau masuk VZ SSO untuk mode User.'
          : 'Enter a sender username or sign in with VZ SSO for User mode.'
      );
      return;
    }

    if (needsRecipient && !cleanRecipient) {
      setComposerError(
        lang === 'id'
          ? 'Masukkan @username penerima untuk mode ini.'
          : 'Enter a target @username for this mode.'
      );
      return;
    }

    const trimmedMedia = mediaUrl.trim();
    if (trimmedMedia && !isValidHttpUrl(trimmedMedia)) {
      setComposerError(
        lang === 'id'
          ? 'URL gambar wajib menggunakan alamat https:// publik yang valid.'
          : 'Image URL must be a valid public https:// address.'
      );
      return;
    }

    let scheduledIso: string | null = null;
    if (scheduleEnabled) {
      const parsed = new Date(scheduleValue);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now() + 30_000) {
        setComposerError(
          lang === 'id'
            ? 'Pilih waktu jadwal minimal 1 menit di masa depan.'
            : 'Choose a scheduled release time at least 1 minute in the future.'
        );
        return;
      }
      scheduledIso = parsed.toISOString();
    }

    const effectiveAudience: PostAudienceScope = account.isAuthenticated
      ? audienceScope
      : 'everyone';
    const parsedAudienceHandles =
      effectiveAudience === 'specific_users'
        ? parseSharedHandlesInput(
            audienceHandlesInput,
            account.isAuthenticated ? account.username : null
          )
        : [];

    if (effectiveAudience === 'specific_users' && parsedAudienceHandles.length === 0) {
      setComposerError(
        lang === 'id'
          ? 'Masukkan minimal satu @username untuk audiens orang tertentu.'
          : 'Enter at least one @username for specific-users audience.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await onCreatePost({
        mode,
        senderHandle: cleanSender,
        recipientHandle: cleanRecipient,
        triggerTag,
        body: maskMildProfanity(trimmed),
        mediaUrl: trimmedMedia || null,
        scheduledAt: scheduledIso,
        audienceScope: effectiveAudience,
        audienceHandles: parsedAudienceHandles,
      });
      setBody('');
      setMediaUrl('');
      setShowMediaInput(false);
      if (scheduleEnabled) {
        setScheduleEnabled(false);
        setActiveTab('scheduled');
        showToast(t.toastScheduled);
      } else {
        showToast(t.toastPublished);
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'TRIGGER_FORBIDDEN') {
        setComposerError(
          lang === 'id'
            ? 'Anda tidak memiliki izin untuk menggunakan trigger kustom tersebut.'
            : 'You do not have permission to use that custom trigger.'
        );
      } else if (code === 'RATE_LIMITED') {
        setComposerError(
          lang === 'id'
            ? 'Terlalu banyak kiriman dalam waktu singkat. Coba lagi sebentar lagi.'
            : 'Too many submissions in a short time. Please try again shortly.'
        );
      } else if (code === 'SSO_REQUIRED') {
        setComposerError(
          lang === 'id'
            ? 'Masuk melalui VZ SSO (accounts.vz.gay) untuk memakai fitur ini.'
            : 'Sign in with VZ SSO (accounts.vz.gay) to use this feature.'
        );
      } else if (code === 'INVALID_MEDIA_URL') {
        setComposerError(
          lang === 'id'
            ? 'URL gambar wajib berupa alamat https:// publik yang valid.'
            : 'Image URL must be a valid public https:// address.'
        );
      } else {
        setComposerError(
          lang === 'id'
            ? 'Gagal mengirim menfess. Coba periksa pilihan trigger & audiens.'
            : 'Failed to publish menfess. Please check your trigger and audience settings.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplySubmit = async (e: FormEvent, postId: string) => {
    e.preventDefault();
    const raw = (replyDrafts[postId] || '').trim();
    if (!raw) return;

    const check = evaluateModeration(raw, lang);
    if (!check.allowed) {
      showToast(check.reasons[0] || 'Balasan ditolak filter moderasi.');
      return;
    }

    const parentReply = replyTargets[postId] || null;
    const useAnon = !account.isAuthenticated || replyAsAnon;

    await onAddReply({
      postId,
      parentReplyId: parentReply ? parentReply.id : null,
      isAnonymous: useAnon,
      authorHandle: useAnon ? null : account.username,
      body: maskMildProfanity(raw),
    });

    setReplyDrafts((prev) => ({ ...prev, [postId]: '' }));
    setReplyTargets((prev) => ({ ...prev, [postId]: null }));
    setExpandedPostIds((prev) => ({ ...prev, [postId]: true }));
  };

  const handleCopyPostLink = async (postId: string) => {
    const url = `https://menfess.vz.gay/timeline#${postId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedPostId(postId);
      window.setTimeout(() => setCopiedPostId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const buildCardFromPost = (post: MenfessPost): VisualCardDraft => {
    const fromLabel = post.senderHandle ? `@${post.senderHandle}` : lang === 'id' ? 'Anonim' : 'Anonymous';
    const toLabel = post.recipientHandle
      ? `@${post.recipientHandle}`
      : lang === 'id'
        ? 'Publik / Anonim'
        : 'Public / Anonymous';
    const topReply = post.replies[0];
    return {
      sourceType: 'menfess',
      mode: post.mode,
      fromLabel,
      toLabel,
      triggerTag: post.triggerTag,
      message: post.body,
      replyText: topReply ? topReply.body : '',
      replyAuthor: topReply
        ? topReply.authorHandle
          ? `@${topReply.authorHandle}`
          : lang === 'id'
            ? 'Anonim'
            : 'Anonymous'
        : '',
      timestampLabel: formatRelativeTime(post.createdAt, lang),
      shareUrl: `https://menfess.vz.gay/timeline#${post.id}`,
    };
  };

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            {t.title}
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            {t.subtitle}
          </p>
        </div>

        {/* Clean Unboxed Counter Summary */}
        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
          <span>
            {publishedCount} {lang === 'id' ? 'tayang' : 'published'}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {scheduledCount} {lang === 'id' ? 'terjadwal' : 'scheduled'}
          </span>
        </div>
      </div>

      {/* Main Composer Card */}
      <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-[#1E232D]">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {t.composerHeading}
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'id'
              ? 'Kirim tanpa login · Filter keselamatan TLD .gay aktif'
              : 'No login required · .gay TLD safety filter active'}
          </span>
        </div>

        <form onSubmit={handleSubmitPost} className="mt-4 space-y-4">
          {/* 4-Mode Interactive Selector */}
          <div className="space-y-1.5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {MODES.map((m) => {
                const active = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    aria-pressed={active}
                    className={`px-3 py-2 text-left rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50/70 dark:bg-blue-500/15 border-blue-600 dark:border-blue-500 text-blue-700 dark:text-blue-300'
                        : 'bg-[#FAFAFA] dark:bg-[#0E1117] border-slate-200 dark:border-[#242A37] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-[#323A4B]'
                    }`}
                  >
                    <div className="text-xs font-semibold whitespace-nowrap truncate">
                      {getModeLabel(m, lang)}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {lang === 'id' ? MODE_META[m].descId : MODE_META[m].descEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sender / Recipient Handles when needed */}
          {(mode.startsWith('user_') || mode.endsWith('_user')) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {mode.startsWith('user_') && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'id' ? 'Dari (Identitas User)' : 'From (User Identity)'}
                  </label>
                  {account.isAuthenticated ? (
                    <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#242A37] text-xs font-mono text-slate-800 dark:text-slate-200">
                      <span>@{account.username}</span>
                      <button
                        type="button"
                        onClick={onOpenSsoModal}
                        className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        {lang === 'id' ? 'Ganti' : 'Switch'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] focus-within:border-blue-600">
                      <span className="pl-3 font-mono text-xs text-slate-400">@</span>
                      <input
                        type="text"
                        maxLength={32}
                        value={senderInput}
                        onChange={(e) => setSenderInput(e.target.value)}
                        placeholder={t.senderPlaceholder}
                        className="w-full px-2 py-2 bg-transparent text-sm font-mono text-slate-900 dark:text-white focus:outline-none"
                      />
                    </div>
                  )}
                </div>
              )}

              {mode.endsWith('_user') && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'id' ? 'Untuk (@username tujuan)' : 'To (Target @username)'}
                  </label>
                  <div className="flex items-center rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] focus-within:border-blue-600">
                    <span className="pl-3 font-mono text-xs text-slate-400">@</span>
                    <input
                      type="text"
                      maxLength={32}
                      value={recipientInput}
                      onChange={(e) => setRecipientInput(e.target.value)}
                      placeholder={t.recipientPlaceholder}
                      className="w-full px-2 py-2 bg-transparent text-sm font-mono text-slate-900 dark:text-white focus:outline-none"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Trigger Tag Bar (Built-in + Public & Authorized Custom Triggers) */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {TRIGGER_TAGS.map((tag) => {
                const active = triggerTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTriggerTag(tag)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-[#191D26] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}

              {customTriggers.map((ct) => {
                const active =
                  stripTriggerBangs(triggerTag) === ct.canonicalWord.toLowerCase();
                return (
                  <button
                    key={ct.canonicalWord}
                    type="button"
                    onClick={() => setTriggerTag(ct.displayTag)}
                    aria-pressed={active}
                    title={
                      ct.usageScope === 'private'
                        ? lang === 'id'
                          ? `Privat milik @${ct.ownerHandle}`
                          : `Private to @${ct.ownerHandle}`
                        : ct.usageScope === 'shared'
                          ? lang === 'id'
                            ? `Berbagi oleh @${ct.ownerHandle}`
                            : `Shared by @${ct.ownerHandle}`
                          : lang === 'id'
                            ? `Publik oleh @${ct.ownerHandle}`
                            : `Public by @${ct.ownerHandle}`
                    }
                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-blue-600 dark:bg-blue-500 border-blue-600 dark:border-blue-500 text-white'
                        : 'bg-blue-50/60 dark:bg-blue-500/10 border-blue-200/80 dark:border-blue-500/25 text-blue-700 dark:text-blue-300 hover:border-blue-400'
                    }`}
                  >
                    {ct.usageScope === 'private' && <Lock className="w-3 h-3 shrink-0" />}
                    {ct.usageScope === 'shared' && <Users className="w-3 h-3 shrink-0" />}
                    {ct.usageScope === 'public' && <Globe className="w-3 h-3 shrink-0" />}
                    <span>{ct.displayTag}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onOpenTriggerManager}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-dashed border-slate-300 dark:border-[#323A4B] text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3 h-3" />
                <span>{lang === 'id' ? 'Kelola !kata' : 'Custom !word'}</span>
              </button>
            </div>

            {/* Post Audience Circle Selector (SSO Users) */}
            {account.isAuthenticated && (
              <div className="p-3 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200/90 dark:border-[#232732] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {lang === 'id' ? 'Siapa yang bisa melihat pos ini:' : 'Who can see this post:'}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setAudienceScope('everyone')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        audienceScope === 'everyone'
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                          : 'bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Globe className="w-3 h-3" />
                      <span>{lang === 'id' ? 'Semua Orang' : 'Everyone'}</span>
                    </button>

                    {activeCustomTrigger && (
                      <button
                        type="button"
                        onClick={() => setAudienceScope('trigger_circle')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          audienceScope === 'trigger_circle'
                            ? 'bg-blue-600 dark:bg-blue-500 text-white'
                            : 'bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <Users className="w-3 h-3" />
                        <span>
                          {lang === 'id'
                            ? `Sesama ${activeCustomTrigger.displayTag}`
                            : `${activeCustomTrigger.displayTag} Circle`}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setAudienceScope('specific_users')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        audienceScope === 'specific_users'
                          ? 'bg-blue-600 dark:bg-blue-500 text-white'
                          : 'bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <UserCheck className="w-3 h-3" />
                      <span>{lang === 'id' ? 'Orang Tertentu' : 'Specific @users'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setAudienceScope('owner_only')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        audienceScope === 'owner_only'
                          ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                          : 'bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Lock className="w-3 h-3" />
                      <span>{lang === 'id' ? 'Hanya Saya' : 'Only Me'}</span>
                    </button>
                  </div>
                </div>

                {audienceScope === 'trigger_circle' && activeCustomTrigger && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {activeCustomTrigger.usageScope === 'public'
                      ? lang === 'id'
                        ? `Trigger ${activeCustomTrigger.displayTag} berstatus Publik — semua pengunjung dapat membaca lingkaran ini.`
                        : `${activeCustomTrigger.displayTag} is Public — all visitors can read this circle.`
                      : lang === 'id'
                        ? `Hanya tampil ke pemilik (@${activeCustomTrigger.ownerHandle})${
                            activeCustomTrigger.sharedHandles.length > 0
                              ? ` dan anggota berbagi (${activeCustomTrigger.sharedHandles.map((h) => `@${h}`).join(', ')})`
                              : ''
                          }.`
                        : `Visible only to owner (@${activeCustomTrigger.ownerHandle})${
                            activeCustomTrigger.sharedHandles.length > 0
                              ? ` and shared members (${activeCustomTrigger.sharedHandles.map((h) => `@${h}`).join(', ')})`
                              : ''
                          }.`}
                  </p>
                )}

                {audienceScope === 'specific_users' && (
                  <input
                    type="text"
                    value={audienceHandlesInput}
                    onChange={(e) => setAudienceHandlesInput(e.target.value)}
                    placeholder={
                      lang === 'id'
                        ? 'Masukkan @username pembaca (mis. @vzteam, @budi, @siti)'
                        : 'Enter reader @usernames (e.g. @vzteam, @budi)'
                    }
                    className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  />
                )}
              </div>
            )}
          </div>

          {/* Message Body */}
          <div>
            <textarea
              rows={3}
              maxLength={1000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t.composerPlaceholder}
              className="w-full px-3.5 py-3 text-sm sm:text-base rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 resize-y"
            />
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowMediaInput((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Lampiran Gambar' : 'Attach Image'}</span>
                </button>

                <label className="inline-flex items-center gap-1.5 cursor-pointer hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={scheduleEnabled}
                    onChange={(e) => setScheduleEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                  />
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>{t.scheduleToggle}</span>
                </label>
              </div>

              <span className="font-mono tabular-nums">{body.length} / 1000</span>
            </div>
          </div>

          {/* Optional Image URL Input */}
          {showMediaInput && (
            <div>
              <input
                type="url"
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder={t.mediaPlaceholder}
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
          )}

          {/* Optional Schedule Datetime Input */}
          {scheduleEnabled && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 p-3 rounded-lg bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732]">
              <label
                htmlFor="menfess-schedule-dt"
                className="text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
              >
                {t.scheduleLabel}
              </label>
              <input
                id="menfess-schedule-dt"
                type="datetime-local"
                value={scheduleValue}
                onChange={(e) => setScheduleValue(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
          )}

          {/* Live Moderation Feedback */}
          {body.trim().length > 0 && modResult.severity !== 'clean' && (
            <div
              role="alert"
              className={`p-3 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-3 ${
                modResult.severity === 'blocked'
                  ? 'bg-rose-50 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300'
                  : 'bg-amber-50 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300'
              }`}
            >
              <div className="flex items-start gap-2">
                {modResult.severity === 'blocked' ? (
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{modResult.reasons[0]}</span>
              </div>

              {modResult.doxxingDetected && (
                <button
                  type="button"
                  onClick={() => setBody((prev) => redactPii(prev))}
                  className="px-2.5 py-1 text-xs font-semibold rounded-md bg-white dark:bg-[#181D27] border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 cursor-pointer whitespace-nowrap"
                >
                  {t.redactBtn}
                </button>
              )}
            </div>
          )}

          {composerError && (
            <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {composerError}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {toastMsg ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                <Check className="w-4 h-4" />
                <span>{toastMsg}</span>
              </span>
            ) : (
              <span className="text-xs text-slate-400 dark:text-slate-500">
                {lang === 'id'
                  ? 'Semua kiriman mematuhi aturan keselamatan & anti-kekerasan ekosistem vz.gay.'
                  : 'All posts follow vz.gay safety and anti-harassment community standards.'}
              </span>
            )}

            <button
              type="submit"
              disabled={submitting || (body.trim().length > 0 && !modResult.allowed)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              {scheduleEnabled ? <CalendarClock className="w-4 h-4" /> : <Send className="w-4 h-4" />}
              <span>{scheduleEnabled ? t.submitSchedule : t.submitPublish}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Dual View Controls + Search & Filters */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Segmented View Switcher: Papan Menfess vs Linimasa Publik vs Terjadwal */}
          <div
            role="tablist"
            aria-label="Menfess View Mode"
            className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-[#151922] border border-slate-200/80 dark:border-[#232732] self-start"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'timeline'}
              onClick={() => setActiveTab('timeline')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'timeline'
                  ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <List className="w-4 h-4" />
              <span>{t.viewTimeline}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'board'}
              onClick={() => setActiveTab('board')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'board'
                  ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
              <span>{t.viewBoard}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'scheduled'}
              onClick={() => setActiveTab('scheduled')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'scheduled'
                  ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Clock className="w-4 h-4" />
              <span>{t.viewScheduled}</span>
              <span className="font-mono text-xs tabular-nums opacity-75">({scheduledCount})</span>
            </button>
          </div>

          {/* Search + Mode/Trigger Filters */}
          <div className="flex flex-wrap items-center gap-2 flex-1 lg:justify-end">
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] focus-within:border-blue-600 min-w-[210px] flex-1 sm:flex-initial">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className="w-full bg-transparent text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              aria-label={t.allModes}
              value={filterMode}
              onChange={(e) => setFilterMode(e.target.value as 'all' | InteractionMode)}
              className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
            >
              <option value="all">{t.allModes}</option>
              {MODES.map((m) => (
                <option key={m} value={m}>
                  {getModeLabel(m, lang)}
                </option>
              ))}
            </select>

            <select
              aria-label={t.allTriggers}
              value={filterTrigger}
              onChange={(e) => setFilterTrigger(e.target.value as 'all' | TriggerTag)}
              className="px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-blue-600"
            >
              <option value="all">{t.allTriggers}</option>
              {filterTriggerOptions.map((tag) => (
                <option key={tag} value={tag}>
                  {tag}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Feed Results */}
        {filteredPosts.length === 0 ? (
          <div className="p-10 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] text-center">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {t.emptyTitle}
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">{t.emptyDesc}</p>
          </div>
        ) : (
          <div
            className={
              activeTab === 'board'
                ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-start'
                : 'max-w-3xl space-y-4'
            }
          >
            {filteredPosts.map((post) => {
              const isExpanded = Boolean(expandedPostIds[post.id]);
              const replyTarget = replyTargets[post.id] || null;
              const topLevelReplies = post.replies.filter((r) => !r.parentReplyId);
              const nestedByParent = new Map<string, MenfessReply[]>();
              for (const r of post.replies) {
                if (r.parentReplyId) {
                  const list = nestedByParent.get(r.parentReplyId) || [];
                  list.push(r);
                  nestedByParent.set(r.parentReplyId, list);
                }
              }

              return (
                <article
                  key={post.id}
                  id={post.id}
                  className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 space-y-3.5"
                >
                  {/* Clean Unboxed Metadata Header (Zero-Pill Discipline) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {post.senderHandle ? `@${post.senderHandle}` : lang === 'id' ? 'Anonim' : 'Anonymous'}
                      </span>
                      <span aria-hidden="true">→</span>
                      {post.recipientHandle ? (
                        <button
                          type="button"
                          onClick={() => onOpenInboxHandle(post.recipientHandle!)}
                          className="font-mono font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          @{post.recipientHandle}
                        </button>
                      ) : (
                        <span>{lang === 'id' ? 'Publik' : 'Public'}</span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        {post.triggerTag}
                      </span>
                      {post.audienceScope && post.audienceScope !== 'everyone' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 font-medium">
                            {post.audienceScope === 'trigger_circle' ? (
                              <>
                                <Users className="w-3 h-3 shrink-0" />
                                <span>
                                  {lang === 'id'
                                    ? `Lingkaran ${post.triggerTag}`
                                    : `${post.triggerTag} Circle`}
                                </span>
                              </>
                            ) : post.audienceScope === 'specific_users' ? (
                              <>
                                <UserCheck className="w-3 h-3 shrink-0" />
                                <span className="font-mono">
                                  {lang === 'id' ? 'Khusus' : 'Only'}{' '}
                                  {(post.audienceHandles || [])
                                    .slice(0, 3)
                                    .map((h) => `@${h}`)
                                    .join(', ')}
                                  {(post.audienceHandles || []).length > 3
                                    ? ` +${(post.audienceHandles || []).length - 3}`
                                    : ''}
                                </span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-3 h-3 shrink-0" />
                                <span>{lang === 'id' ? 'Hanya Saya' : 'Only Me'}</span>
                              </>
                            )}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {post.status === 'scheduled' && post.scheduledAt
                          ? `${t.scheduledPrefix} ${formatScheduleTime(post.scheduledAt, lang)}`
                          : formatRelativeTime(post.createdAt, lang)}
                      </span>
                    </div>

                    <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500">
                      {getModeLabel(post.mode, lang)}
                    </span>
                  </div>

                  {/* Post Content */}
                  <p className="text-sm sm:text-[15px] text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                    {post.body}
                  </p>

                  {/* Optional Image Attachment with Zero-Broken-Image Fallback */}
                  {post.mediaUrl && !brokenImages[post.id] && (
                    <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-[#232732] bg-slate-50 dark:bg-[#0E1117]">
                      <img
                        src={post.mediaUrl}
                        alt={`Lampiran menfess ${post.triggerTag}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, [post.id]: true }))
                        }
                        className="w-full max-h-80 object-cover"
                      />
                    </div>
                  )}

                  {/* Scheduled Drop Action */}
                  {post.status === 'scheduled' && (
                    <div className="pt-2 border-t border-slate-100 dark:border-[#1E232D] flex items-center justify-between gap-3 text-xs">
                      <span className="text-amber-700 dark:text-amber-300 font-medium">
                        {t.scheduledPrefix}: {post.scheduledAt ? formatScheduleTime(post.scheduledAt, lang) : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => onPublishScheduledNow(post.id)}
                        className="px-3 py-1.5 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {t.publishNow}
                      </button>
                    </div>
                  )}

                  {/* Action Footer */}
                  {post.status === 'published' && (
                    <div className="pt-3 border-t border-slate-100 dark:border-[#1E232D] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-4">
                        <button
                          type="button"
                          onClick={() => onLikePost(post.id)}
                          className="inline-flex items-center gap-1.5 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer font-mono tabular-nums"
                        >
                          <Heart className="w-3.5 h-3.5" />
                          <span>{post.likesCount}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPostIds((prev) => ({
                              ...prev,
                              [post.id]: !prev[post.id],
                            }))
                          }
                          className="inline-flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer font-mono tabular-nums"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>
                            {post.replies.length} {t.replyBtn}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onCreateCard(buildCardFromPost(post))}
                          className="inline-flex items-center gap-1.5 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{t.makeCard}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleCopyPostLink(post.id)}
                          className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{copiedPostId === post.id ? t.copied : t.copyLink}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onReportAbuse({
                              targetUrl: `https://menfess.vz.gay/timeline#${post.id}`,
                              category: 'tld_violation',
                              details: `Laporan kiriman menfess (${post.id}): "${post.body.slice(0, 180)}"`,
                            })
                          }
                          className="inline-flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Flag className="w-3.5 h-3.5" />
                          <span>{t.report}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Expandable Threaded Replies */}
                  {isExpanded && post.status === 'published' && (
                    <div className="pt-3 border-t border-slate-100 dark:border-[#1E232D] space-y-3">
                      {topLevelReplies.length > 0 && (
                        <div className="space-y-3">
                          {topLevelReplies.map((reply) => {
                            const children = nestedByParent.get(reply.id) || [];
                            return (
                              <div key={reply.id} className="space-y-2">
                                <div className="p-3 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200/70 dark:border-[#222733] space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-medium text-slate-800 dark:text-slate-200">
                                        {reply.authorHandle
                                          ? `@${reply.authorHandle}`
                                          : lang === 'id'
                                            ? 'Anonim'
                                            : 'Anonymous'}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono tabular-nums">
                                        {formatRelativeTime(reply.createdAt, lang)}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setReplyTargets((prev) => ({
                                          ...prev,
                                          [post.id]: reply,
                                        }))
                                      }
                                      className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                    >
                                      {t.replyBtn}
                                    </button>
                                  </div>
                                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                                    {reply.body}
                                  </p>
                                </div>

                                {/* Nested Sub-Replies */}
                                {children.length > 0 && (
                                  <div className="pl-5 space-y-2">
                                    {children.map((child) => (
                                      <div
                                        key={child.id}
                                        className="p-2.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200/70 dark:border-[#222733] space-y-1"
                                      >
                                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                                          <CornerDownRight className="w-3 h-3 text-slate-400 shrink-0" />
                                          <span className="font-medium text-slate-800 dark:text-slate-200">
                                            {child.authorHandle
                                              ? `@${child.authorHandle}`
                                              : lang === 'id'
                                                ? 'Anonim'
                                                : 'Anonymous'}
                                          </span>
                                          <span aria-hidden="true">·</span>
                                          <span className="font-mono tabular-nums">
                                            {formatRelativeTime(child.createdAt, lang)}
                                          </span>
                                        </div>
                                        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed pl-4">
                                          {child.body}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Reply Input Form */}
                      <form onSubmit={(e) => handleReplySubmit(e, post.id)} className="space-y-2">
                        {replyTarget && (
                          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-blue-50/70 dark:bg-blue-500/10 text-xs text-blue-700 dark:text-blue-300">
                            <span className="truncate">
                              {lang === 'id' ? 'Membalas utas' : 'Replying to thread'}:{' '}
                              {replyTarget.authorHandle ? `@${replyTarget.authorHandle}` : 'Anonim'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setReplyTargets((prev) => ({ ...prev, [post.id]: null }))
                              }
                              className="cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            maxLength={600}
                            value={replyDrafts[post.id] || ''}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                            }
                            placeholder={t.replyPlaceholder}
                            className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#262B38] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                          />
                          <button
                            type="submit"
                            className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {t.replyBtn}
                          </button>
                        </div>

                        {account.isAuthenticated && (
                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={replyAsAnon}
                              onChange={(e) => setReplyAsAnon(e.target.checked)}
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <span>
                              {replyAsAnon
                                ? t.replyAnon
                                : `${t.replyAsUser} @${account.username}`}
                            </span>
                          </label>
                        )}
                      </form>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
