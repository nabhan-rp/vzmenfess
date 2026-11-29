import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Clock,
  Copy,
  Dice5,
  Eye,
  EyeOff,
  Flag,
  Globe,
  Heart,
  Image as ImageIcon,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  MessageSquareReply,
  Palette,
  Plus,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { TRIGGER_TAGS } from '../data/menfessI18n';
import { stripTriggerBangs } from '../lib/customTriggerStore';
import {
  evaluateModeration,
  isValidHttpUrl,
  maskMildProfanity,
  redactPii,
} from '../lib/moderation';
import {
  claimPrivateLinkWithKey,
  deletePrivateLink,
  getVaultManageKey,
  likePrivateLinkItem,
  loadPrivateLinkView,
  reactPrivateLinkItem,
  replyPrivateLinkItem,
  submitPrivateLinkItem,
  togglePrivateItemHidden,
  togglePrivateItemPublish,
  updatePrivateLinkSettings,
  verifyPrivateLinkPin,
} from '../lib/privateLinkStore';
import { formatClockTime, formatRelativeTime } from '../lib/timeFormat';
import {
  buildPrivatePath,
  buildPrivateUrl,
  type AbusePrefill,
  type ChatReplyQuote,
  type CustomTrigger,
  type Language,
  type PrivateExpiryPreset,
  type PrivateLink,
  type PrivateLinkItem,
  type PrivatePrefix,
  type PrivateVisibility,
  type TriggerTag,
  type VisualCardDraft,
  type VzSsoAccount,
} from '../types/menfess';
import { getModuleShortLabel, getVisibilityLabel } from './PrivateLinksHub';

interface PrivateLinkViewProps {
  lang: Language;
  slug: string;
  routePrefix: PrivatePrefix | null;
  account: VzSsoAccount;
  anonAlias: string;
  customTriggers: CustomTrigger[];
  pickedTriggerSignal?: { tag: string; seq: number } | null;
  onOpenTriggerManager: () => void;
  onChangeAnonAlias: (alias: string) => void;
  onRerollAlias: () => void;
  onNavigate: (to: string) => void;
  onReplacePath: (to: string) => void;
  onCreateCard: (draft: VisualCardDraft) => void;
  onReportAbuse: (prefill: AbusePrefill) => void;
  onVaultChanged: () => Promise<void>;
}

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥'] as const;

export function PrivateLinkView({
  lang,
  slug,
  routePrefix,
  account,
  anonAlias,
  customTriggers,
  pickedTriggerSignal,
  onOpenTriggerManager,
  onChangeAnonAlias,
  onRerollAlias,
  onNavigate,
  onReplacePath,
  onCreateCard,
  onReportAbuse,
  onVaultChanged,
}: PrivateLinkViewProps) {
  const [loading, setLoading] = useState(true);
  const [found, setFound] = useState(true);
  const [link, setLink] = useState<PrivateLink | null>(null);
  const [items, setItems] = useState<PrivateLinkItem[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [locked, setLocked] = useState(false);

  // Access PIN (held in memory only, never persisted)
  const [enteredPin, setEnteredPin] = useState('');
  const [unlockedPin, setUnlockedPin] = useState<string | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  // Unlock owner panel via Manage Key modal
  const [manageModalOpen, setManageModalOpen] = useState(false);
  const [manageKeyInput, setManageKeyInput] = useState('');
  const [manageError, setManageError] = useState<string | null>(null);

  // Owner Settings Drawer
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editPrompt, setEditPrompt] = useState('');
  const [editAlias, setEditAlias] = useState('');
  const [editVisibility, setEditVisibility] = useState<PrivateVisibility>('owner_only');
  const [editPin, setEditPin] = useState('');
  const [editExpiry, setEditExpiry] = useState<'' | PrivateExpiryPreset>('');
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Composer State (adaptive across qa / menfess / chat / card_prompt)
  const [body, setBody] = useState('');
  const [triggerTag, setTriggerTag] = useState<TriggerTag>('fess!');
  const [mediaUrl, setMediaUrl] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [replyQuote, setReplyQuote] = useState<ChatReplyQuote | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [piiWarning, setPiiWarning] = useState<string | null>(null);

  // Menfess board/timeline switch & nested reply state
  const [menfessLayout, setMenfessLayout] = useState<'timeline' | 'board'>('timeline');
  const [activeReplyParentId, setActiveReplyParentId] = useState<string | null>(null);
  const [threadReplyBody, setThreadReplyBody] = useState('');

  // Owner reply to Q&A / Card Prompt item
  const [ownerReplyTargetId, setOwnerReplyTargetId] = useState<string | null>(null);
  const [ownerReplyText, setOwnerReplyText] = useState('');
  const [ownerReplyPublish, setOwnerReplyPublish] = useState(true);

  // Chat slow-mode cooldown & search
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [chatSearch, setChatSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadView = useCallback(
    async (pinOverride?: string | null) => {
      const res = await loadPrivateLinkView({
        slug,
        pin: pinOverride !== undefined ? pinOverride : unlockedPin,
        ownerHandle: account.isAuthenticated ? account.username : null,
      });

      setFound(res.found);
      setLink(res.link);
      setItems(res.items);
      setIsOwner(res.isOwner);
      setLocked(res.locked);
      setLoading(false);

      // Normalize URL to canonical typed prefix (/q/, /m/, /c/, /k/) if accessed via /s/$slug or mismatched prefix
      if (res.found && res.link) {
        const canonicalPath = buildPrivatePath(res.link.moduleType, res.link.slug);
        if (!routePrefix || `/${routePrefix}/${res.link.slug}` !== canonicalPath) {
          onReplacePath(canonicalPath);
        }
      }
    },
    [slug, unlockedPin, account.isAuthenticated, account.username, routePrefix, onReplacePath]
  );

  // Reset transient PIN & error state whenever navigating to a different private link slug
  useEffect(() => {
    setUnlockedPin(null);
    setEnteredPin('');
    setPinError(null);
    setManageError(null);
    setSubmitError(null);
    setSubmitSuccess(null);
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    void loadView();
  }, [loadView]);

  // Sync settings form values when link loads
  useEffect(() => {
    if (!link) return;
    setEditTitle(link.title);
    setEditPrompt(link.prompt);
    setEditAlias(link.displayAlias);
    setEditVisibility(link.visibility);
  }, [link]);

  // Slow-mode countdown timer for private chat
  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  // Live polling for private chat rooms
  useEffect(() => {
    if (!link || link.moduleType !== 'chat' || locked) return;
    const poll = window.setInterval(() => {
      void loadView();
    }, 6_000);
    return () => window.clearInterval(poll);
  }, [link, locked, loadView]);

  // Live PII check
  useEffect(() => {
    if (!body.trim()) {
      setPiiWarning(null);
      return;
    }
    const mod = evaluateModeration(body, lang);
    setPiiWarning(
      mod.doxxingDetected
        ? lang === 'id'
          ? 'Terdeteksi kemungkinan nomor telepon, email, atau identitas pribadi. Lindungi privasi dengan menyensornya.'
          : 'Potential phone number, email, or personal ID detected. Protect privacy by redacting it.'
        : null
    );
  }, [body, lang]);

  // Sync custom trigger picked from CustomTriggerModal (kept strictly above early returns)
  useEffect(() => {
    if (pickedTriggerSignal?.tag) {
      setTriggerTag(pickedTriggerSignal.tag);
    }
  }, [pickedTriggerSignal]);

  // Derived item lists per module (must stay above all conditional early returns)
  const rootMenfessItems = useMemo(
    () => items.filter((item) => !item.parentId),
    [items]
  );

  const repliesByParent = useMemo(() => {
    const map = new Map<string, PrivateLinkItem[]>();
    for (const item of items) {
      if (!item.parentId) continue;
      const list = map.get(item.parentId) || [];
      list.push(item);
      map.set(item.parentId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }
    return map;
  }, [items]);

  const chatStreamItems = useMemo(() => {
    const q = chatSearch.trim().toLowerCase();
    return [...items]
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .filter((m) => !q || m.body.toLowerCase().includes(q) || m.senderAlias.toLowerCase().includes(q));
  }, [items, chatSearch]);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Ignore
    }
  };

  const handleUnlockPin = async (e: FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (!enteredPin.trim()) return;
    const result = await verifyPrivateLinkPin(slug, enteredPin.trim());
    if (result.lockedOut) {
      const mins = Math.max(1, Math.ceil((result.retryAfterSeconds || 900) / 60));
      setPinError(
        lang === 'id'
          ? `Terlalu banyak percobaan PIN salah. Coba lagi dalam ${mins} menit.`
          : `Too many incorrect PIN attempts. Try again in ${mins} minute(s).`
      );
      return;
    }
    if (!result.valid) {
      setPinError(
        lang === 'id' ? 'PIN salah. Coba periksa kembali.' : 'Incorrect PIN. Please try again.'
      );
      return;
    }
    const pinVal = enteredPin.trim();
    setUnlockedPin(pinVal);
    setEnteredPin('');
    await loadView(pinVal);
  };

  const handleUnlockManageKey = async (e: FormEvent) => {
    e.preventDefault();
    setManageError(null);
    if (!manageKeyInput.trim()) return;
    const res = await claimPrivateLinkWithKey(slug, manageKeyInput.trim());
    if (res.lockedOut) {
      const mins = Math.max(1, Math.ceil((res.retryAfterSeconds || 900) / 60));
      setManageError(
        lang === 'id'
          ? `Terlalu banyak percobaan Kode Pengelola salah. Coba lagi dalam ${mins} menit.`
          : `Too many invalid Manage Key attempts. Try again in ${mins} minute(s).`
      );
      return;
    }
    if (!res.valid) {
      setManageError(
        lang === 'id'
          ? 'Kode Pengelola tidak valid untuk tautan ini.'
          : 'Invalid Manage Key for this link.'
      );
      return;
    }
    setManageKeyInput('');
    setManageModalOpen(false);
    await onVaultChanged();
    await loadView();
  };

  const handleSubmitEntry = async (e: FormEvent) => {
    e.preventDefault();
    if (!link) return;
    setSubmitError(null);
    setSubmitSuccess(null);

    const trimmed = body.trim();
    if (!trimmed) return;

    if (link.moduleType === 'chat' && cooldownLeft > 0) {
      return;
    }

    const mod = evaluateModeration(trimmed, lang);
    if (!mod.allowed) {
      setSubmitError(
        mod.reasons[0] ||
          (lang === 'id'
            ? 'Pesan diblokir karena melanggar kebijakan keselamatan komunitas.'
            : 'Message blocked due to community safety policy.')
      );
      return;
    }

    if (link.moduleType === 'menfess' && mediaUrl.trim() && !isValidHttpUrl(mediaUrl.trim())) {
      setSubmitError(
        lang === 'id'
          ? 'Tautan gambar harus berupa URL https:// publik yang valid.'
          : 'Image URL must be a valid public https:// link.'
      );
      return;
    }

    setSubmitting(true);
    try {
      await submitPrivateLinkItem({
        slug: link.slug,
        body: maskMildProfanity(trimmed),
        senderAlias: link.moduleType === 'chat' ? anonAlias : 'Anonim',
        triggerTag: link.moduleType === 'menfess' ? triggerTag : null,
        mediaUrl: link.moduleType === 'menfess' && mediaUrl.trim() ? mediaUrl.trim() : null,
        scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : null,
        replyTo: link.moduleType === 'chat' ? replyQuote : null,
        pin: unlockedPin,
        ownerHandle: account.isAuthenticated ? account.username : null,
      });

      setBody('');
      setMediaUrl('');
      setScheduledAt('');
      setReplyQuote(null);

      if (link.moduleType === 'chat' && link.slowModeSeconds > 0) {
        setCooldownLeft(link.slowModeSeconds);
      }

      if (!isOwner && link.visibility !== 'link_holders') {
        setSubmitSuccess(
          lang === 'id'
            ? 'Pesan anonim terkirim! Pesan hanya terlihat oleh pemilik link sampai dibalas atau ditampilkan.'
            : 'Anonymous message sent! Only the link owner can read it unless they choose to publish it.'
        );
      } else {
        setSubmitSuccess(
          lang === 'id' ? 'Kiriman anonim berhasil dikirim.' : 'Anonymous entry submitted.'
        );
      }
      window.setTimeout(() => setSubmitSuccess(null), 4500);
      await loadView();
      await onVaultChanged();
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'LINK_CLOSED_OR_EXPIRED') {
        setSubmitError(
          lang === 'id'
            ? 'Tautan ini sudah ditutup atau kedaluwarsa.'
            : 'This link is closed or expired.'
        );
      } else if (code === 'SLOW_MODE_ACTIVE') {
        setSubmitError(
          lang === 'id'
            ? 'Mode lambat aktif. Tunggu beberapa detik sebelum mengirim lagi.'
            : 'Slow mode is active. Please wait a few seconds before sending again.'
        );
      } else if (code === 'RATE_LIMITED') {
        setSubmitError(
          lang === 'id'
            ? 'Terlalu banyak kiriman dalam waktu singkat. Coba lagi sebentar lagi.'
            : 'Too many submissions in a short time. Please try again shortly.'
        );
      } else if (code === 'PIN_LOCKED_OUT') {
        setSubmitError(
          lang === 'id'
            ? 'Verifikasi PIN dikunci sementara karena terlalu banyak percobaan gagal.'
            : 'PIN verification is temporarily locked due to too many failed attempts.'
        );
      } else if (code === 'INVALID_MEDIA_URL') {
        setSubmitError(
          lang === 'id'
            ? 'Tautan gambar wajib berupa URL https:// publik yang valid.'
            : 'Image URL must be a valid public https:// link.'
        );
      } else {
        setSubmitError(
          lang === 'id' ? 'Gagal mengirim pesan. Coba lagi.' : 'Failed to submit message. Try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleThreadReply = async (parentId: string) => {
    if (!link) return;
    const trimmed = threadReplyBody.trim();
    if (!trimmed) return;
    const mod = evaluateModeration(trimmed, lang);
    if (!mod.allowed) {
      setSubmitError(
        mod.reasons[0] ||
          (lang === 'id'
            ? 'Balasan melanggar kebijakan keselamatan komunitas.'
            : 'Reply violates community safety policy.')
      );
      return;
    }

    await submitPrivateLinkItem({
      slug: link.slug,
      parentId,
      body: maskMildProfanity(trimmed),
      senderAlias: isOwner ? link.displayAlias : 'Anonim',
      pin: unlockedPin,
      ownerHandle: account.isAuthenticated ? account.username : null,
    });
    setThreadReplyBody('');
    setActiveReplyParentId(null);
    await loadView();
  };

  const handleOwnerReply = async (itemId: string) => {
    if (!link) return;
    const trimmed = ownerReplyText.trim();
    if (!trimmed) return;
    const mod = evaluateModeration(trimmed, lang);
    if (!mod.allowed) return;

    await replyPrivateLinkItem({
      slug: link.slug,
      itemId,
      reply: maskMildProfanity(trimmed),
      publish: ownerReplyPublish,
      ownerHandle: account.isAuthenticated ? account.username : null,
    });
    setOwnerReplyTargetId(null);
    setOwnerReplyText('');
    await loadView();
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!link) return;
    await updatePrivateLinkSettings({
      slug: link.slug,
      title: editTitle,
      prompt: editPrompt,
      displayAlias: editAlias,
      visibility: editVisibility,
      pin: editPin.trim() || undefined,
      expiresIn: editExpiry || undefined,
      ownerHandle: account.isAuthenticated ? account.username : null,
    });
    setEditPin('');
    setEditExpiry('');
    setSettingsSaved(true);
    window.setTimeout(() => setSettingsSaved(false), 2000);
    await loadView();
    await onVaultChanged();
  };

  const handleRemovePin = async () => {
    if (!link) return;
    await updatePrivateLinkSettings({
      slug: link.slug,
      removePin: true,
      ownerHandle: account.isAuthenticated ? account.username : null,
    });
    await loadView();
    await onVaultChanged();
  };

  const handleToggleClosed = async () => {
    if (!link) return;
    await updatePrivateLinkSettings({
      slug: link.slug,
      isClosed: !link.isClosed,
      ownerHandle: account.isAuthenticated ? account.username : null,
    });
    await loadView();
    await onVaultChanged();
  };

  const handleDeleteLink = async () => {
    if (!link) return;
    await deletePrivateLink({
      slug: link.slug,
      ownerHandle: account.isAuthenticated ? account.username : null,
    });
    await onVaultChanged();
    onNavigate('/s');
  };

  const openVisualCardForItem = (item: PrivateLinkItem) => {
    if (!link) return;
    const fullUrl = buildPrivateUrl(link.moduleType, link.slug);
    onCreateCard({
      sourceType: link.moduleType === 'menfess' ? 'menfess' : 'qa',
      mode: 'anon_to_anon',
      fromLabel: item.senderAlias || 'Anonim',
      toLabel: link.displayAlias,
      triggerTag:
        item.triggerTag || (link.moduleType === 'card_prompt' ? 'prompt!' : 'privat!'),
      message: item.body,
      replyText: item.ownerReply || '',
      replyAuthor: link.displayAlias,
      timestampLabel: formatRelativeTime(item.createdAt, lang),
      shareUrl: fullUrl,
    });
  };

  const reportItem = (item?: PrivateLinkItem) => {
    if (!link) return;
    const fullUrl = buildPrivateUrl(link.moduleType, link.slug);
    onReportAbuse({
      targetUrl: fullUrl,
      category: 'abuse',
      details: item
        ? `Laporan kiriman pada tautan privat (${fullUrl}), ID ${item.id}: "${item.body.slice(0, 140)}"`
        : `Laporan tautan privat (${fullUrl}): "${link.title}"`,
    });
  };

  // Loading state
  if (loading) {
    return (
      <section className="max-w-[960px] mx-auto px-4 sm:px-6 py-12">
        <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-8 animate-pulse space-y-4">
          <div className="h-4 w-40 bg-slate-200 dark:bg-[#232732] rounded" />
          <div className="h-7 w-2/3 bg-slate-200 dark:bg-[#232732] rounded" />
          <div className="h-4 w-full bg-slate-200 dark:bg-[#232732] rounded" />
        </div>
      </section>
    );
  }

  // Not found state
  if (!found || !link) {
    return (
      <section className="max-w-[760px] mx-auto px-4 sm:px-6 py-14 text-center space-y-5">
        <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-8 space-y-4">
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            {lang === 'id' ? 'Tautan Privat Tidak Ditemukan' : 'Private Link Not Found'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            {lang === 'id'
              ? 'Tautan ini mungkin sudah dihapus oleh pemiliknya, salah ketik, atau hanya tersimpan di peramban pembuat (mode lokal).'
              : 'This link may have been deleted by its owner, mistyped, or only stored locally in the creator browser.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/s')}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>{lang === 'id' ? 'Buat Link Privat Sendiri' : 'Create Your Own Private Link'}</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  const canonicalUrl = buildPrivateUrl(link.moduleType, link.slug);
  const canonicalPath = buildPrivatePath(link.moduleType, link.slug);
  const savedManageKey = getVaultManageKey(link.slug);
  const submissionsBlocked = link.isClosed || link.isExpired;

  return (
    <section className="max-w-[1040px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      {/* Top Breadcrumb + Owner Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/s')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{lang === 'id' ? 'Semua Link Privat' : 'All Private Links'}</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleCopy('share-url', canonicalUrl)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 cursor-pointer whitespace-nowrap"
          >
            {copiedId === 'share-url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>
              {copiedId === 'share-url'
                ? lang === 'id'
                  ? 'Link Tersalin'
                  : 'Link Copied'
                : lang === 'id'
                  ? 'Salin Link'
                  : 'Copy Link'}
            </span>
          </button>

          {isOwner ? (
            <button
              type="button"
              onClick={() => setSettingsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Setelan Pemilik' : 'Owner Settings'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setManageModalOpen(true);
                setManageError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 cursor-pointer whitespace-nowrap"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{lang === 'id' ? 'Kelola Link' : 'Manage Link'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => reportItem()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer whitespace-nowrap"
          >
            <Flag className="w-3.5 h-3.5" />
            <span>{lang === 'id' ? 'Lapor' : 'Report'}</span>
          </button>
        </div>
      </div>

      {/* Zero-Leak Link Header Card */}
      <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-blue-600 dark:text-blue-400">
            menfess.vz.gay{canonicalPath}
          </span>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span>{getModuleShortLabel(link.moduleType, lang)}</span>
            <span aria-hidden="true">·</span>
            <span>{getVisibilityLabel(link.visibility, lang)}</span>
            {link.hasPin && (
              <>
                <span aria-hidden="true">·</span>
                <span>{lang === 'id' ? 'Dilindungi PIN' : 'PIN Protected'}</span>
              </>
            )}
            {link.expiresAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {link.isExpired
                    ? lang === 'id'
                      ? 'Kedaluwarsa'
                      : 'Expired'
                    : `${lang === 'id' ? 'Aktif s/d' : 'Active until'} ${new Date(
                        link.expiresAt
                      ).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US')}`}
                </span>
              </>
            )}
            {isOwner && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-blue-600 dark:text-blue-400 font-medium">
                  {lang === 'id' ? 'Mode Pemilik Aktif' : 'Owner Mode Active'}
                </span>
              </>
            )}
          </div>
        </div>

        <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          {link.title}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          {link.prompt}
        </p>

        {/* Strict zero-leak privacy note */}
        <div className="pt-2 border-t border-slate-100 dark:border-[#1E232D] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>
              {lang === 'id'
                ? `Dikelola secara anonim oleh "${link.displayAlias}" · Identitas pembuat tidak ditampilkan.`
                : `Hosted anonymously by "${link.displayAlias}" · Creator identity is never displayed.`}
            </span>
          </div>
          <span className="font-mono tabular-nums">
            {items.length} {lang === 'id' ? 'kiriman' : 'items'}
          </span>
        </div>
      </div>

      {/* Owner Settings Panel */}
      {isOwner && settingsOpen && (
        <form
          onSubmit={handleSaveSettings}
          className="rounded-xl bg-white dark:bg-[#13161C] border border-blue-300 dark:border-blue-500/40 p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {lang === 'id' ? 'Pengaturan & Kontrol Tautan Privat' : 'Private Link Controls & Settings'}
            </h2>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'Judul' : 'Title'}
              </label>
              <input
                type="text"
                maxLength={90}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'Alias Netral Pemilik' : 'Neutral Owner Alias'}
              </label>
              <input
                type="text"
                maxLength={32}
                value={editAlias}
                onChange={(e) => setEditAlias(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'Prompt Pembuka' : 'Opening Prompt'}
              </label>
              <textarea
                rows={2}
                maxLength={320}
                value={editPrompt}
                onChange={(e) => setEditPrompt(e.target.value)}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'Visibilitas Kiriman' : 'Submission Visibility'}
              </label>
              <select
                value={editVisibility}
                onChange={(e) => setEditVisibility(e.target.value as PrivateVisibility)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
              >
                <option value="owner_only">
                  {lang === 'id' ? 'Hanya Pemilik' : 'Owner Only'}
                </option>
                <option value="answered_public">
                  {lang === 'id' ? 'Terjawab / Disetujui Tampil' : 'Answered / Approved Shown'}
                </option>
                <option value="link_holders">
                  {lang === 'id' ? 'Semua Pemegang Link' : 'All Link Holders'}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'Ubah Masa Aktif' : 'Update Expiration'}
              </label>
              <select
                value={editExpiry}
                onChange={(e) => setEditExpiry(e.target.value as '' | PrivateExpiryPreset)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
              >
                <option value="">{lang === 'id' ? 'Pertahankan saat ini' : 'Keep current'}</option>
                <option value="forever">{lang === 'id' ? 'Aktif selamanya' : 'Forever'}</option>
                <option value="24h">{lang === 'id' ? '24 jam dari sekarang' : '24h from now'}</option>
                <option value="7d">{lang === 'id' ? '7 hari dari sekarang' : '7 days from now'}</option>
                <option value="30d">{lang === 'id' ? '30 hari dari sekarang' : '30 days from now'}</option>
              </select>
            </div>

            <div className="md:col-span-2 flex flex-wrap items-end gap-2.5">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  {link.hasPin
                    ? lang === 'id'
                      ? 'Ganti PIN Baru (opsional)'
                      : 'Set New PIN (optional)'
                    : lang === 'id'
                      ? 'Pasang PIN Akses (4–12 karakter)'
                      : 'Add Access PIN (4–12 chars)'}
                </label>
                <input
                  type="password"
                  maxLength={12}
                  value={editPin}
                  onChange={(e) => setEditPin(e.target.value)}
                  placeholder="••••"
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
                />
              </div>
              {link.hasPin && (
                <button
                  type="button"
                  onClick={handleRemovePin}
                  className="px-3 py-2 text-xs font-medium text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {lang === 'id' ? 'Hapus PIN' : 'Remove PIN'}
                </button>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-[#1E232D] flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleClosed}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-amber-500/60 cursor-pointer whitespace-nowrap"
              >
                {link.isClosed ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>
                  {link.isClosed
                    ? lang === 'id'
                      ? 'Buka Kembali Link'
                      : 'Reopen Link'
                    : lang === 'id'
                      ? 'Tutup Link Manual'
                      : 'Close Link Manually'}
                </span>
              </button>

              {savedManageKey && (
                <button
                  type="button"
                  onClick={() => handleCopy('owner-key', savedManageKey)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {copiedId === 'owner-key' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedId === 'owner-key'
                      ? lang === 'id'
                        ? 'Kode Tersalin'
                        : 'Key Copied'
                      : lang === 'id'
                        ? 'Salin Kode Pengelola'
                        : 'Copy Manage Key'}
                  </span>
                </button>
              )}

              <a
                href="https://links.vz.gay"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400"
              >
                <span>VZ Links</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>

              {confirmDelete ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDeleteLink}
                    className="px-3 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer"
                  >
                    {lang === 'id' ? 'Konfirmasi Hapus Permanen' : 'Confirm Permanent Delete'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-2 text-xs text-slate-500 cursor-pointer"
                  >
                    {lang === 'id' ? 'Batal' : 'Cancel'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Hapus Link' : 'Delete Link'}</span>
                </button>
              )}
            </div>

            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {settingsSaved ? <Check className="w-3.5 h-3.5" /> : null}
              <span>
                {settingsSaved
                  ? lang === 'id'
                    ? 'Tersimpan'
                    : 'Saved'
                  : lang === 'id'
                    ? 'Simpan Setelan'
                    : 'Save Settings'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* PIN Gate (if locked for visitor) */}
      {locked ? (
        <form
          onSubmit={handleUnlockPin}
          className="max-w-md mx-auto rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-6 space-y-4 text-center"
        >
          <div className="inline-flex items-center justify-center w-10 h-10 rounded-xl bg-slate-100 dark:bg-[#1B202C] text-blue-600 dark:text-blue-400 mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              {lang === 'id' ? 'Tautan Ini Dilindungi PIN' : 'This Link Is PIN Protected'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'id'
                ? 'Masukkan PIN dari pembuat tautan untuk membuka halaman ini.'
                : 'Enter the PIN shared by the link creator to unlock this page.'}
            </p>
          </div>
          <input
            type="password"
            maxLength={12}
            value={enteredPin}
            onChange={(e) => setEnteredPin(e.target.value)}
            placeholder={lang === 'id' ? 'Masukkan PIN...' : 'Enter PIN...'}
            className="w-full px-3.5 py-2.5 text-center font-mono text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
          />
          {pinError && <p className="text-xs text-red-600 dark:text-red-400">{pinError}</p>}
          <button
            type="submit"
            className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
          >
            {lang === 'id' ? 'Buka Tautan' : 'Unlock Link'}
          </button>
        </form>
      ) : (
        <>
          {/* Closed / Expired Banner */}
          {submissionsBlocked && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-800 dark:text-amber-300">
                <Lock className="w-4 h-4 shrink-0" />
                <span>
                  {link.isClosed
                    ? lang === 'id'
                      ? 'Tautan ini sedang ditutup manual oleh pemiliknya dan tidak menerima kiriman baru.'
                      : 'This link has been manually closed by its owner and is no longer accepting submissions.'
                    : lang === 'id'
                      ? 'Masa aktif tautan ini telah kedaluwarsa.'
                      : 'This link has expired and is no longer accepting submissions.'}
                </span>
              </div>
              {isOwner && (
                <button
                  type="button"
                  onClick={handleToggleClosed}
                  className="px-3 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-500/50 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {lang === 'id' ? 'Buka Kembali' : 'Reopen'}
                </button>
              )}
            </div>
          )}

          {/* Adaptive Composer (Active unless closed/expired) */}
          {!submissionsBlocked && (
            <form
              onSubmit={handleSubmitEntry}
              className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6 space-y-4"
            >
              {/* Module-specific composer header */}
              {link.moduleType === 'menfess' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {TRIGGER_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setTriggerTag(tag)}
                      className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        triggerTag === tag
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold'
                          : 'border-slate-200 dark:border-[#242A37] text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tag}
                    </button>
                  ))}

                  {customTriggers.map((ct) => {
                    const active =
                      stripTriggerBangs(triggerTag) === ct.canonicalWord.toLowerCase();
                    return (
                      <button
                        key={ct.canonicalWord}
                        type="button"
                        onClick={() => setTriggerTag(ct.displayTag)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'border-blue-600 dark:border-blue-500 bg-blue-600 dark:bg-blue-500 text-white font-semibold'
                            : 'border-blue-200/80 dark:border-blue-500/30 bg-blue-50/60 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300'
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
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-dashed border-slate-300 dark:border-[#323A4B] text-slate-600 dark:text-slate-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{lang === 'id' ? 'Kelola !kata' : 'Custom !word'}</span>
                  </button>
                </div>
              )}

              {link.moduleType === 'chat' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-[#1E232D]">
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <span>{lang === 'id' ? 'Alias Anonim Anda:' : 'Your Anon Alias:'}</span>
                    <input
                      type="text"
                      maxLength={20}
                      value={anonAlias}
                      onChange={(e) => onChangeAnonAlias(e.target.value)}
                      className="w-32 px-2 py-1 text-xs font-mono rounded-md bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#252A36] text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={onRerollAlias}
                      title={lang === 'id' ? 'Acak alias baru' : 'Reroll alias'}
                      className="p-1.5 rounded-md border border-slate-200 dark:border-[#252A36] text-slate-500 hover:text-blue-600 cursor-pointer"
                    >
                      <Dice5 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {link.slowModeSeconds > 0 && (
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Slow-mode: {link.slowModeSeconds}s
                    </span>
                  )}
                </div>
              )}

              {replyQuote && link.moduleType === 'chat' && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-100 dark:bg-[#191D26] text-xs text-slate-600 dark:text-slate-300">
                  <span className="truncate">
                    {lang === 'id' ? 'Membalas' : 'Replying to'} <strong>{replyQuote.author}</strong>:{' '}
                    {replyQuote.excerpt}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyQuote(null)}
                    className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <textarea
                rows={link.moduleType === 'chat' ? 2 : 3}
                maxLength={link.moduleType === 'chat' ? 600 : 1000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={
                  link.moduleType === 'chat'
                    ? lang === 'id'
                      ? 'Ketik pesan anonim ke ruang obrolan privat ini...'
                      : 'Type an anonymous message into this private room...'
                    : link.moduleType === 'menfess'
                      ? lang === 'id'
                        ? 'Tulis menfess anonim khusus pemegang tautan ini...'
                        : 'Write an anonymous menfess exclusively for this private link...'
                      : link.moduleType === 'card_prompt'
                        ? lang === 'id'
                          ? 'Tulis jawaban singkat & jujur untuk prompt kartu ini...'
                          : 'Write a short honest response for this visual prompt...'
                        : lang === 'id'
                          ? 'Tulis pesan rahasia atau pertanyaan anonim Anda di sini...'
                          : 'Write your secret message or anonymous question here...'
                }
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />

              {/* Optional Media URL & Scheduled Drop (for Menfess / Q&A) */}
              {(link.moduleType === 'menfess' || link.moduleType === 'qa') && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {link.moduleType === 'menfess' && (
                    <div className="relative">
                      <ImageIcon className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="url"
                        value={mediaUrl}
                        onChange={(e) => setMediaUrl(e.target.value)}
                        placeholder={
                          lang === 'id'
                            ? 'Tautan gambar opsional (https://...)'
                            : 'Optional image URL (https://...)'
                        }
                        className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#252A36] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  )}
                  <div className="relative">
                    <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="datetime-local"
                      value={scheduledAt}
                      onChange={(e) => setScheduledAt(e.target.value)}
                      aria-label={lang === 'id' ? 'Jadwalkan pengiriman (opsional)' : 'Schedule drop (optional)'}
                      className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#252A36] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>
              )}

              {/* Anti-Doxxing PII Warning */}
              {piiWarning && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-300">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{piiWarning}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setBody((prev) => redactPii(prev))}
                    className="px-2.5 py-1 text-xs font-semibold bg-amber-600 text-white rounded-md cursor-pointer whitespace-nowrap"
                  >
                    {lang === 'id' ? 'Sensor Otomatis' : 'Auto-Redact'}
                  </button>
                </div>
              )}

              {submitError && (
                <p className="text-xs text-red-600 dark:text-red-400">{submitError}</p>
              )}
              {submitSuccess && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  {submitSuccess}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Dikirim secara anonim tanpa perlu login.'
                    : 'Sent anonymously with no sign-in required.'}
                </span>
                <button
                  type="submit"
                  disabled={submitting || !body.trim() || cooldownLeft > 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-4 h-4" />
                  <span>
                    {cooldownLeft > 0
                      ? `${cooldownLeft}s`
                      : submitting
                        ? lang === 'id'
                          ? 'Mengirim...'
                          : 'Sending...'
                        : lang === 'id'
                          ? 'Kirim Anonim'
                          : 'Send Anonymously'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* MODULE 3: PRIVATE CHAT ROOM STREAM */}
          {link.moduleType === 'chat' ? (
            <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-[#1E232D]">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  {lang === 'id' ? 'Aliran Obrolan Privat' : 'Private Chat Stream'}
                </h2>
                <div className="relative w-full sm:w-60">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={chatSearch}
                    onChange={(e) => setChatSearch(e.target.value)}
                    placeholder={lang === 'id' ? 'Cari pesan...' : 'Search messages...'}
                    className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#242A37] text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {!isOwner && link.visibility === 'owner_only' ? (
                <p className="py-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Ruang ini disetel ke mode "Hanya Pemilik". Pesan yang Anda kirim hanya terbaca oleh pemilik tautan.'
                    : 'This room is set to "Owner Only". Messages you send are only visible to the link owner.'}
                </p>
              ) : chatStreamItems.length === 0 ? (
                <p className="py-8 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Belum ada pesan di ruang obrolan privat ini. Mulai percakapan pertama di atas.'
                    : 'No messages in this private room yet. Start the first conversation above.'}
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-[#1E232D]">
                  {chatStreamItems.map((msg) => (
                    <div key={msg.id} className="py-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900 dark:text-white">
                            {msg.senderAlias}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">·</span>
                          <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatClockTime(msg.createdAt, lang)}
                          </span>
                          {isOwner && msg.isHidden && (
                            <>
                              <span aria-hidden="true" className="text-slate-400">·</span>
                              <span className="text-amber-700 dark:text-amber-400">
                                {lang === 'id' ? 'Disembunyikan' : 'Hidden'}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setReplyQuote({
                                id: msg.id,
                                author: msg.senderAlias,
                                excerpt: msg.body.slice(0, 80),
                              })
                            }
                            className="text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400 cursor-pointer"
                          >
                            {lang === 'id' ? 'Kutip' : 'Quote'}
                          </button>
                          {isOwner && (
                            <button
                              type="button"
                              onClick={async () => {
                                await togglePrivateItemHidden({
                                  slug: link.slug,
                                  itemId: msg.id,
                                  isHidden: !msg.isHidden,
                                  ownerHandle: account.isAuthenticated ? account.username : null,
                                });
                                await loadView();
                              }}
                              className="text-slate-500 hover:text-amber-600 cursor-pointer"
                            >
                              {msg.isHidden
                                ? lang === 'id'
                                  ? 'Pulihkan'
                                  : 'Restore'
                                : lang === 'id'
                                  ? 'Sembunyikan'
                                  : 'Hide'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => reportItem(msg)}
                            className="text-slate-400 hover:text-red-600 cursor-pointer"
                            aria-label="Report"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {msg.replyTo && (
                        <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-[#191D26] text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-mono font-medium">{msg.replyTo.author}:</span>{' '}
                          {msg.replyTo.excerpt}
                        </div>
                      )}

                      <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap break-words">
                        {msg.body}
                      </p>

                      {/* Reactions */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {Object.entries(msg.reactions).map(([emoji, count]) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={async () => {
                              await reactPrivateLinkItem({
                                slug: link.slug,
                                itemId: msg.id,
                                emoji,
                                pin: unlockedPin,
                              });
                              await loadView();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-md bg-slate-100 dark:bg-[#191D26] hover:bg-blue-50 dark:hover:bg-blue-500/15 text-slate-700 dark:text-slate-200 cursor-pointer tabular-nums"
                          >
                            <span>{emoji}</span>
                            <span>{count}</span>
                          </button>
                        ))}
                        {QUICK_EMOJIS.filter((e) => !msg.reactions[e]).map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={async () => {
                              await reactPrivateLinkItem({
                                slug: link.slug,
                                itemId: msg.id,
                                emoji,
                                pin: unlockedPin,
                              });
                              await loadView();
                            }}
                            className="px-1.5 py-0.5 text-xs rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#191D26] cursor-pointer"
                            aria-label={`React ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* MODULES 1, 2, 4: Q&A, PRIVATE MENFESS BOARD/TIMELINE, AND CARD PROMPT */
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                  {link.moduleType === 'menfess'
                    ? lang === 'id'
                      ? 'Kiriman Menfess Privat'
                      : 'Private Menfess Feed'
                    : link.moduleType === 'card_prompt'
                      ? lang === 'id'
                        ? 'Jawaban Prompt Masuk'
                        : 'Incoming Prompt Responses'
                      : lang === 'id'
                        ? 'Pesan & Q&A Masuk'
                        : 'Incoming Messages & Q&A'}
                </h2>

                {link.moduleType === 'menfess' && (
                  <div className="inline-flex p-1 rounded-lg bg-slate-100 dark:bg-[#171B24] border border-slate-200/80 dark:border-[#242A37]">
                    <button
                      type="button"
                      onClick={() => setMenfessLayout('timeline')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        menfessLayout === 'timeline'
                          ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                      <span>{lang === 'id' ? 'Linimasa' : 'Timeline'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMenfessLayout('board')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        menfessLayout === 'board'
                          ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                      <span>{lang === 'id' ? 'Papan 2 Kolom' : '2-Col Board'}</span>
                    </button>
                  </div>
                )}
              </div>

              {!isOwner && link.visibility === 'owner_only' ? (
                <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    {lang === 'id'
                      ? 'Mode Privasi Penuh (Hanya Pemilik)'
                      : 'Full Privacy Mode (Owner Only)'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {lang === 'id'
                      ? 'Seluruh pesan yang dikirim melalui tautan ini hanya bisa dibaca oleh pemilik link.'
                      : 'All messages sent through this link can only be read by the link owner.'}
                  </p>
                </div>
              ) : (link.moduleType === 'menfess' ? rootMenfessItems : items).length === 0 ? (
                <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-8 text-center space-y-1.5">
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    {lang === 'id' ? 'Belum ada kiriman untuk ditampilkan' : 'No submissions to display yet'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {!isOwner && link.visibility === 'answered_public'
                      ? lang === 'id'
                        ? 'Kiriman baru akan tampil di sini setelah dibalas atau disetujui oleh pemilik link.'
                        : 'New messages will appear here once answered or approved by the link owner.'
                      : lang === 'id'
                        ? 'Bagikan tautan ini ke teman-teman untuk mulai menerima kiriman anonim.'
                        : 'Share this link with friends to start receiving anonymous messages.'}
                  </p>
                </div>
              ) : (
                <div
                  className={
                    link.moduleType === 'menfess' && menfessLayout === 'board'
                      ? 'grid grid-cols-1 md:grid-cols-2 gap-4'
                      : 'space-y-4'
                  }
                >
                  {(link.moduleType === 'menfess' ? rootMenfessItems : items).map((item) => {
                    const childReplies = repliesByParent.get(item.id) || [];
                    return (
                      <article
                        key={item.id}
                        className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 space-y-3"
                      >
                        {/* Clean unboxed metadata */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                              {item.senderAlias}
                            </span>
                            {item.triggerTag && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-blue-600 dark:text-blue-400">
                                  {item.triggerTag}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {formatRelativeTime(item.createdAt, lang)}
                            </span>
                            {isOwner && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    item.isHidden
                                      ? 'text-red-600 dark:text-red-400'
                                      : item.isPublished
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                  }
                                >
                                  {item.isHidden
                                    ? lang === 'id'
                                      ? 'Disembunyikan'
                                      : 'Hidden'
                                    : item.isPublished
                                      ? lang === 'id'
                                        ? 'Tampil ke Pemegang Link'
                                        : 'Visible to Holders'
                                      : lang === 'id'
                                        ? 'Privat (Hanya Pemilik)'
                                        : 'Private (Owner Only)'}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Body */}
                        <p className="text-sm sm:text-[15px] text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                          {item.body}
                        </p>

                        {/* Optional Image */}
                        {item.mediaUrl && isValidHttpUrl(item.mediaUrl) && (
                          <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-[#242A37] bg-slate-100 dark:bg-[#0E1117]">
                            <img
                              src={item.mediaUrl}
                              alt={lang === 'id' ? 'Lampiran menfess privat' : 'Private menfess media'}
                              referrerPolicy="no-referrer"
                              className="w-full max-h-80 object-cover"
                            />
                          </div>
                        )}

                        {/* Owner's Neutral Reply */}
                        {item.ownerReply && (
                          <div className="p-3.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200/80 dark:border-[#242A37] space-y-1">
                            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                                {link.displayAlias}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{lang === 'id' ? 'Balasan Pemilik' : 'Owner Reply'}</span>
                              {item.ownerRepliedAt && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
                                    {formatRelativeTime(item.ownerRepliedAt, lang)}
                                  </span>
                                </>
                              )}
                            </div>
                            <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap break-words">
                              {item.ownerReply}
                            </p>
                          </div>
                        )}

                        {/* Inline Owner Reply Editor */}
                        {isOwner && ownerReplyTargetId === item.id && (
                          <div className="p-3.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-blue-300 dark:border-blue-500/40 space-y-2.5">
                            <textarea
                              rows={2}
                              maxLength={1000}
                              value={ownerReplyText}
                              onChange={(e) => setOwnerReplyText(e.target.value)}
                              placeholder={
                                lang === 'id'
                                  ? `Balas sebagai "${link.displayAlias}" (identitas SSO tetap tersembunyi)...`
                                  : `Reply as "${link.displayAlias}" (SSO identity stays hidden)...`
                              }
                              className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={ownerReplyPublish}
                                  onChange={(e) => setOwnerReplyPublish(e.target.checked)}
                                />
                                <span>
                                  {lang === 'id'
                                    ? 'Tampilkan ke pemegang link'
                                    : 'Publish to link holders'}
                                </span>
                              </label>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setOwnerReplyTargetId(null)}
                                  className="px-2.5 py-1 text-xs text-slate-500 cursor-pointer"
                                >
                                  {lang === 'id' ? 'Batal' : 'Cancel'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOwnerReply(item.id)}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                                >
                                  {lang === 'id' ? 'Kirim Balasan' : 'Send Reply'}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Action Bar */}
                        <div className="pt-2 border-t border-slate-100 dark:border-[#1E232D] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-3">
                            {link.moduleType === 'menfess' && (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await likePrivateLinkItem({
                                      slug: link.slug,
                                      itemId: item.id,
                                      pin: unlockedPin,
                                    });
                                    await loadView();
                                  }}
                                  className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer tabular-nums"
                                >
                                  <Heart className="w-3.5 h-3.5" />
                                  <span>{item.likesCount}</span>
                                </button>

                                {!submissionsBlocked && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setActiveReplyParentId((prev) =>
                                        prev === item.id ? null : item.id
                                      )
                                    }
                                    className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer tabular-nums"
                                  >
                                    <MessageSquareReply className="w-3.5 h-3.5" />
                                    <span>
                                      {childReplies.length} {lang === 'id' ? 'balasan' : 'replies'}
                                    </span>
                                  </button>
                                )}
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => openVisualCardForItem(item)}
                              className={`inline-flex items-center gap-1 cursor-pointer ${
                                link.moduleType === 'card_prompt'
                                  ? 'font-semibold text-blue-600 dark:text-blue-400 hover:underline'
                                  : 'text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400'
                              }`}
                            >
                              <Palette className="w-3.5 h-3.5" />
                              <span>
                                {lang === 'id' ? 'Kartu Visual 1080p' : '1080p Visual Card'}
                              </span>
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2.5">
                            {isOwner && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOwnerReplyTargetId(item.id);
                                    setOwnerReplyText(item.ownerReply || '');
                                    setOwnerReplyPublish(true);
                                  }}
                                  className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  {item.ownerReply
                                    ? lang === 'id'
                                      ? 'Edit Balasan'
                                      : 'Edit Reply'
                                    : lang === 'id'
                                      ? 'Balas'
                                      : 'Reply'}
                                </button>

                                <button
                                  type="button"
                                  onClick={async () => {
                                    await togglePrivateItemPublish({
                                      slug: link.slug,
                                      itemId: item.id,
                                      isPublished: !item.isPublished,
                                      ownerHandle: account.isAuthenticated ? account.username : null,
                                    });
                                    await loadView();
                                  }}
                                  className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                  {item.isPublished ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                  <span>
                                    {item.isPublished
                                      ? lang === 'id'
                                        ? 'Tarik Privat'
                                        : 'Make Private'
                                      : lang === 'id'
                                        ? 'Tampilkan'
                                        : 'Publish'}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  onClick={async () => {
                                    await togglePrivateItemHidden({
                                      slug: link.slug,
                                      itemId: item.id,
                                      isHidden: !item.isHidden,
                                      ownerHandle: account.isAuthenticated ? account.username : null,
                                    });
                                    await loadView();
                                  }}
                                  className="text-slate-500 hover:text-amber-600 cursor-pointer"
                                >
                                  {item.isHidden
                                    ? lang === 'id'
                                      ? 'Pulihkan'
                                      : 'Restore'
                                    : lang === 'id'
                                      ? 'Sembunyikan'
                                      : 'Hide'}
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => reportItem(item)}
                              className="inline-flex items-center gap-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                            >
                              <Flag className="w-3.5 h-3.5" />
                              <span>{lang === 'id' ? 'Lapor' : 'Report'}</span>
                            </button>
                          </div>
                        </div>

                        {/* Nested Menfess Replies */}
                        {link.moduleType === 'menfess' &&
                          (childReplies.length > 0 || activeReplyParentId === item.id) && (
                            <div className="pt-2 space-y-2.5 pl-4 border-t border-slate-100 dark:border-[#1E232D]">
                              {childReplies.map((rep) => (
                                <div key={rep.id} className="space-y-0.5 text-xs">
                                  <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                                      {rep.senderAlias}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span className="tabular-nums">
                                      {formatRelativeTime(rep.createdAt, lang)}
                                    </span>
                                  </div>
                                  <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                                    {rep.body}
                                  </p>
                                </div>
                              ))}

                              {activeReplyParentId === item.id && !submissionsBlocked && (
                                <div className="flex items-center gap-2 pt-1">
                                  <input
                                    type="text"
                                    maxLength={500}
                                    value={threadReplyBody}
                                    onChange={(e) => setThreadReplyBody(e.target.value)}
                                    placeholder={
                                      lang === 'id'
                                        ? 'Tulis balasan anonim...'
                                        : 'Write an anonymous reply...'
                                    }
                                    className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleThreadReply(item.id)}
                                    className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                                  >
                                    {lang === 'id' ? 'Balas' : 'Reply'}
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Manage Key Unlock Modal */}
      {manageModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => setManageModalOpen(false)}
        >
          <form
            onSubmit={handleUnlockManageKey}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {lang === 'id' ? 'Buka Mode Pemilik Link' : 'Unlock Link Owner Mode'}
              </h3>
              <button
                type="button"
                onClick={() => setManageModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'id'
                ? 'Masukkan Kode Pengelola Rahasia (vzm_...) yang diberikan saat tautan ini dibuat. Jika dibuat dengan akun VZ SSO, Anda juga cukup masuk ke akun VZ SSO yang sama.'
                : 'Enter the Secret Manage Key (vzm_...) issued when this link was created. If created while signed into VZ SSO, signing into the same VZ SSO account also unlocks it automatically.'}
            </p>
            <input
              type="password"
              value={manageKeyInput}
              onChange={(e) => setManageKeyInput(e.target.value)}
              placeholder="vzm_..."
              className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
            />
            {manageError && <p className="text-xs text-red-600 dark:text-red-400">{manageError}</p>}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setManageModalOpen(false)}
                className="px-3 py-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
              >
                {lang === 'id' ? 'Batal' : 'Cancel'}
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
              >
                {lang === 'id' ? 'Buka Kelola' : 'Unlock Owner Mode'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
