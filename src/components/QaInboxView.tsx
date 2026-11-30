import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Copy,
  Eye,
  EyeOff,
  Flag,
  Inbox,
  Link2,
  Lock,
  Plus,
  Send,
  ShieldCheck,
  Shuffle,
  Sparkles,
  UserCircle,
  X,
} from 'lucide-react';
import { getModeLabel, MENFESS_COPY, MODE_META } from '../data/menfessI18n';
import {
  evaluateModeration,
  maskMildProfanity,
  sanitizeHandleInput,
} from '../lib/moderation';
import { formatRelativeTime, formatScheduleTime } from '../lib/timeFormat';
import type {
  AbusePrefill,
  InteractionMode,
  Language,
  QaMessage,
  VisualCardDraft,
  VzSsoAccount,
} from '../types/menfess';

interface QaInboxViewProps {
  lang: Language;
  messages: QaMessage[];
  activeUsername: string | null;
  account: VzSsoAccount;
  onNavigate: (to: string) => void;
  onCreateQa: (input: {
    pool: 'random' | 'personal';
    mode: InteractionMode;
    senderHandle: string | null;
    recipientHandle: string | null;
    question: string;
    scheduledAt: string | null;
  }) => Promise<void>;
  onAnswerQa: (input: {
    id: string;
    question: string;
    answer: string;
    actorHandle: string | null;
    crossPostToTimeline: boolean;
  }) => Promise<void>;
  onToggleVisibility: (input: {
    id: string;
    action: 'hide' | 'restore';
    actorHandle: string | null;
  }) => Promise<void>;
  onAddBlockedWord: (word: string) => void;
  onRemoveBlockedWord: (word: string) => void;
  onCreateCard: (draft: VisualCardDraft) => void;
  onReportAbuse: (prefill: AbusePrefill) => void;
  onOpenSsoModal: () => void;
}

const MODES: InteractionMode[] = [
  'anon_to_anon',
  'anon_to_user',
  'user_to_anon',
  'user_to_user',
];

function getDefaultSchedule(): string {
  const dt = new Date(Date.now() + 20 * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

export function QaInboxView({
  lang,
  messages,
  activeUsername,
  account,
  onNavigate,
  onCreateQa,
  onAnswerQa,
  onToggleVisibility,
  onAddBlockedWord,
  onRemoveBlockedWord,
  onCreateCard,
  onReportAbuse,
  onOpenSsoModal,
}: QaInboxViewProps) {
  const t = MENFESS_COPY[lang].inbox;

  const [subTab, setSubTab] = useState<'random' | 'personal'>(
    activeUsername ? 'personal' : 'random'
  );
  const [lookupInput, setLookupInput] = useState(activeUsername || 'vzteam');
  const [selectedHandle, setSelectedHandle] = useState(activeUsername || 'vzteam');

  // Sync URL /@username into personal view
  useEffect(() => {
    if (activeUsername) {
      setSubTab('personal');
      setSelectedHandle(activeUsername);
      setLookupInput(activeUsername);
      setRecipientInput(activeUsername);
      setMode((prev) => (prev === 'user_to_user' ? 'user_to_user' : 'anon_to_user'));
    }
  }, [activeUsername]);

  // Ask composer state
  const [mode, setMode] = useState<InteractionMode>(
    activeUsername ? 'anon_to_user' : 'anon_to_anon'
  );
  const [senderInput, setSenderInput] = useState('');
  const [recipientInput, setRecipientInput] = useState(activeUsername || 'vzteam');
  const [question, setQuestion] = useState('');
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleValue, setScheduleValue] = useState(getDefaultSchedule);
  const [askError, setAskError] = useState('');
  const [askToast, setAskToast] = useState('');
  const [sending, setSending] = useState(false);

  // Random pool picker & inbox filters
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'answered' | 'scheduled' | 'hidden'>('all');
  const [randomModeFilter, setRandomModeFilter] = useState<'all' | InteractionMode>('all');
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [crossPostFlags, setCrossPostFlags] = useState<Record<string, boolean>>({});
  const [newBlockedWord, setNewBlockedWord] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const isPersonalOwner =
    subTab === 'personal' &&
    account.isAuthenticated &&
    account.username.toLowerCase() === selectedHandle.toLowerCase();

  const effectiveBlockedWords = isPersonalOwner ? account.blockedWords : [];
  const modResult = useMemo(
    () => evaluateModeration(question, lang, effectiveBlockedWords),
    [question, lang, effectiveBlockedWords]
  );

  // Sync composer mode when toggling random vs personal
  useEffect(() => {
    if (subTab === 'personal') {
      setRecipientInput(selectedHandle);
      setMode((prev) =>
        prev === 'user_to_anon' || prev === 'user_to_user' ? 'user_to_user' : 'anon_to_user'
      );
    }
  }, [subTab, selectedHandle]);

  const randomMessages = useMemo(() => {
    return messages.filter((m) => {
      if (m.pool !== 'random' || m.status === 'hidden') return false;
      if (randomModeFilter !== 'all' && m.mode !== randomModeFilter) return false;
      return true;
    });
  }, [messages, randomModeFilter]);

  const personalMessages = useMemo(() => {
    // Non-owners can NEVER view another user's personal inbox messages
    if (!isPersonalOwner) return [];
    return messages.filter((m) => {
      if (m.pool !== 'personal') return false;
      if (m.recipientHandle?.toLowerCase() !== selectedHandle.toLowerCase()) return false;
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      return true;
    });
  }, [messages, selectedHandle, isPersonalOwner, statusFilter]);

  const displayedList = subTab === 'random' ? randomMessages : personalMessages;

  const handleOpenHandle = (e: FormEvent) => {
    e.preventDefault();
    const clean = sanitizeHandleInput(lookupInput);
    if (!clean) return;
    setSelectedHandle(clean);
    setSubTab('personal');
    onNavigate(`/@${clean}`);
  };

  const handlePickRandom = () => {
    const candidates = randomMessages.filter((m) => m.status === 'pending');
    const pool = candidates.length > 0 ? candidates : randomMessages;
    if (pool.length === 0) return;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    setHighlightedId(picked.id);
    const el = document.getElementById(`qa-${picked.id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleSendQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (sending) return;
    setAskError('');

    const trimmed = question.trim();
    if (trimmed.length < 3) {
      setAskError(
        lang === 'id'
          ? 'Pertanyaan minimal 3 karakter.'
          : 'Question must be at least 3 characters.'
      );
      return;
    }

    if (!modResult.allowed) {
      setAskError(modResult.reasons[0] || 'Pertanyaan diblokir filter moderasi.');
      return;
    }

    const activeMode: InteractionMode =
      subTab === 'personal'
        ? mode.startsWith('user_')
          ? 'user_to_user'
          : 'anon_to_user'
        : mode;

    const cleanSender = activeMode.startsWith('user_')
      ? account.isAuthenticated
        ? account.username
        : sanitizeHandleInput(senderInput)
      : null;

    const cleanRecipient =
      subTab === 'personal'
        ? selectedHandle
        : activeMode.endsWith('_user')
          ? sanitizeHandleInput(recipientInput)
          : null;

    if (activeMode.startsWith('user_') && !cleanSender) {
      setAskError(
        lang === 'id'
          ? 'Masukkan username pengirim atau masuk VZ SSO.'
          : 'Enter sender username or sign in with VZ SSO.'
      );
      return;
    }

    if ((subTab === 'personal' || activeMode.endsWith('_user')) && !cleanRecipient) {
      setAskError(
        lang === 'id'
          ? 'Masukkan @username penerima.'
          : 'Enter recipient @username.'
      );
      return;
    }

    let scheduledIso: string | null = null;
    if (scheduleEnabled) {
      const dt = new Date(scheduleValue);
      if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now() + 30_000) {
        setAskError(
          lang === 'id'
            ? 'Jadwal harus minimal 1 menit dari sekarang.'
            : 'Schedule time must be at least 1 minute in the future.'
        );
        return;
      }
      scheduledIso = dt.toISOString();
    }

    setSending(true);
    try {
      await onCreateQa({
        pool: subTab,
        mode: activeMode,
        senderHandle: cleanSender,
        recipientHandle: cleanRecipient,
        question: maskMildProfanity(trimmed),
        scheduledAt: scheduledIso,
      });
      setQuestion('');
      setScheduleEnabled(false);
      setAskToast(
        scheduledIso
          ? lang === 'id'
            ? 'Pertanyaan berhasil dijadwalkan.'
            : 'Question scheduled.'
          : lang === 'id'
            ? 'Pertanyaan terkirim ke Inbox Q&A.'
            : 'Question delivered to Q&A Inbox.'
      );
      window.setTimeout(() => setAskToast(''), 3000);
    } finally {
      setSending(false);
    }
  };

  const handleSubmitAnswer = async (e: FormEvent, msg: QaMessage) => {
    e.preventDefault();
    const raw = (answerDrafts[msg.id] || '').trim();
    if (!raw) return;

    const check = evaluateModeration(raw, lang);
    if (!check.allowed) return;

    await onAnswerQa({
      id: msg.id,
      question: msg.question,
      answer: maskMildProfanity(raw),
      actorHandle: account.isAuthenticated ? account.username : null,
      crossPostToTimeline: Boolean(crossPostFlags[msg.id]),
    });

    setAnswerDrafts((prev) => ({ ...prev, [msg.id]: '' }));
  };

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const personalUrl = `https://menfess.vz.gay/@${selectedHandle}`;
  const embedSnippet = `<a href="${personalUrl}" target="_blank" rel="noopener noreferrer">Kirim Menfess & Q&A Anonim ke @${selectedHandle} (VZ Menfess)</a>`;

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-7">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            {t.title}
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
            {t.subtitle}
          </p>
        </div>

        {/* Mode Tabs: Random 4-Mode vs Personal @username */}
        <div
          role="tablist"
          aria-label="Inbox Mode"
          className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-[#151922] border border-slate-200/80 dark:border-[#232732] self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'random'}
            onClick={() => {
              setSubTab('random');
              onNavigate('/inbox');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'random'
                ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Shuffle className="w-4 h-4" />
            <span>{t.tabRandom}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'personal'}
            onClick={() => {
              const handle = account.isAuthenticated ? account.username : selectedHandle;
              setSubTab('personal');
              setSelectedHandle(handle);
              onNavigate(`/@${handle}`);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'personal'
                ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Inbox className="w-4 h-4" />
            <span>{t.tabPersonal}</span>
          </button>
        </div>
      </div>

      {/* Personal @username Bar */}
      {subTab === 'personal' && (
        <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <UserCircle className="w-9 h-9 text-blue-600 dark:text-blue-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-base font-bold text-slate-900 dark:text-white">
                  @{selectedHandle}
                </span>
                <span className="text-xs text-slate-400">·</span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 truncate">
                  menfess.vz.gay/@{selectedHandle}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isPersonalOwner
                  ? lang === 'id'
                    ? 'Anda masuk sebagai pemilik kotak masuk ini (VZ SSO aktif).'
                    : 'Signed in as the owner of this inbox (VZ SSO active).'
                  : lang === 'id'
                    ? `Mode kirim pesan ke @${selectedHandle}. Isi kotak masuk bersifat privat dan hanya dapat dibuka oleh pemiliknya.`
                    : `Send-message mode for @${selectedHandle}. Inbox contents are private and visible only to the owner.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {account.isAuthenticated && !isPersonalOwner && (
              <button
                type="button"
                onClick={() => {
                  setSelectedHandle(account.username);
                  setLookupInput(account.username);
                  setSubTab('personal');
                  onNavigate(`/@${account.username}`);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/30 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-500/25 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Inbox className="w-3.5 h-3.5" />
                <span>
                  {lang === 'id'
                    ? `Inbox Saya (@${account.username})`
                    : `My Inbox (@${account.username})`}
                </span>
              </button>
            )}

            <form onSubmit={handleOpenHandle} className="flex items-center gap-2">
              <div className="flex items-center rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] focus-within:border-blue-600">
                <span className="pl-2.5 font-mono text-xs text-slate-400">@</span>
                <input
                  type="text"
                  value={lookupInput}
                  onChange={(e) => setLookupInput(e.target.value)}
                  placeholder={t.lookupPlaceholder}
                  className="w-40 px-2 py-2 bg-transparent text-xs font-mono text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{t.lookupBtn}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Main 2-Column Grid: Left (Composer + Feed), Right (Integration + Owner Controls) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Ask Question Card */}
          <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                {subTab === 'personal'
                  ? `${t.askHeading} → @${selectedHandle}`
                  : `${t.askHeading} (${t.tabRandom})`}
              </h2>
              {subTab === 'random' && (
                <button
                  type="button"
                  onClick={handlePickRandom}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-500/10 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-500/20 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>{t.randomPickBtn}</span>
                </button>
              )}
            </div>

            <form onSubmit={handleSendQuestion} className="space-y-3.5">
              {/* 4-Mode Selector (all 4 in Random; Anon->User or User->User in Personal) */}
              <div
                className={`grid gap-2 ${
                  subTab === 'random' ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'
                }`}
              >
                {(subTab === 'random'
                  ? MODES
                  : (['anon_to_user', 'user_to_user'] as InteractionMode[])
                ).map((m) => {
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
                          : 'bg-[#FAFAFA] dark:bg-[#0E1117] border-slate-200 dark:border-[#242A37] text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <div className="text-xs font-semibold truncate">{getModeLabel(m, lang)}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {lang === 'id' ? MODE_META[m].descId : MODE_META[m].descEn}
                      </div>
                    </button>
                  );
                })}
              </div>

              {(mode.startsWith('user_') || (subTab === 'random' && mode.endsWith('_user'))) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {mode.startsWith('user_') && (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'id' ? 'Username Pengirim' : 'Sender Username'}
                      </label>
                      {account.isAuthenticated ? (
                        <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#242A37] text-xs font-mono text-slate-800 dark:text-slate-200">
                          @{account.username}
                        </div>
                      ) : (
                        <input
                          type="text"
                          value={senderInput}
                          onChange={(e) => setSenderInput(e.target.value)}
                          placeholder="username"
                          className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                        />
                      )}
                    </div>
                  )}

                  {subTab === 'random' && mode.endsWith('_user') && (
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        {lang === 'id' ? 'Target @username' : 'Target @username'}
                      </label>
                      <input
                        type="text"
                        value={recipientInput}
                        onChange={(e) => setRecipientInput(e.target.value)}
                        placeholder="vzteam"
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  )}
                </div>
              )}

              <textarea
                rows={3}
                maxLength={700}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={t.askPlaceholder}
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />

              {question.trim().length > 0 && !modResult.allowed && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {modResult.reasons[0]}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scheduleEnabled}
                    onChange={(e) => setScheduleEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Jadwalkan pengiriman' : 'Schedule delivery'}</span>
                </label>

                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {question.length} / 700
                </span>
              </div>

              {scheduleEnabled && (
                <input
                  type="datetime-local"
                  value={scheduleValue}
                  onChange={(e) => setScheduleValue(e.target.value)}
                  className="px-3 py-1.5 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
                />
              )}

              {askError && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {askError}
                </p>
              )}

              <div className="flex items-center justify-between gap-3">
                {askToast ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    <Check className="w-4 h-4" />
                    <span>{askToast}</span>
                  </span>
                ) : (
                  <span />
                )}

                <button
                  type="submit"
                  disabled={sending || (question.trim().length > 0 && !modResult.allowed)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{scheduleEnabled ? t.askScheduleSubmit : t.askSubmit}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Filter Row & Q&A Cards List — Strictly hidden when viewing another user's personal @username box */}
          {subTab === 'personal' && !isPersonalOwner ? (
            <div className="p-6 sm:p-7 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200/70 dark:border-blue-500/25 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                    {lang === 'id'
                      ? `Kotak Masuk @${selectedHandle} Bersifat Privat`
                      : `@${selectedHandle}'s Inbox Is Private`}
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {lang === 'id'
                      ? `Halaman menfess.vz.gay/@${selectedHandle} khusus digunakan untuk mengirim pertanyaan atau pesan anonim ke @${selectedHandle}. Demi keamanan privasi, daftar pesan yang masuk hanya dapat dilihat oleh pemilik @${selectedHandle} yang terverifikasi VZ SSO.`
                      : `The menfess.vz.gay/@${selectedHandle} page is exclusively for sending anonymous questions or messages to @${selectedHandle}. To protect privacy, incoming messages are only visible to the verified VZ SSO owner of @${selectedHandle}.`}
                  </p>
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-2.5">
                {account.isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedHandle(account.username);
                      setLookupInput(account.username);
                      setSubTab('personal');
                      onNavigate(`/@${account.username}`);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer"
                  >
                    <Inbox className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'id'
                        ? `Buka Kotak Masuk Saya (@${account.username})`
                        : `Open My Personal Inbox (@${account.username})`}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenSsoModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'id'
                        ? `Pemilik @${selectedHandle}? Masuk VZ SSO`
                        : `Owner of @${selectedHandle}? Sign in with VZ SSO`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSubTab('random');
                    onNavigate('/inbox');
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#191D26] hover:bg-slate-200 dark:hover:bg-[#232938] rounded-lg transition-colors cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'id' ? 'Lihat Kolam Q&A Acak Publik' : 'Browse Public Random Q&A Pool'}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {subTab === 'random' ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['all', ...MODES] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setRandomModeFilter(m)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                          randomModeFilter === m
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : 'bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {m === 'all' ? (lang === 'id' ? 'Semua 4 Mode' : 'All 4 Modes') : getModeLabel(m, lang)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: lang === 'id' ? 'Semua' : 'All' },
                        { id: 'pending', label: t.statusPending },
                        { id: 'answered', label: t.statusAnswered },
                        { id: 'scheduled' as const, label: t.statusScheduled },
                        { id: 'hidden' as const, label: t.statusHidden },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setStatusFilter(item.id)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                          statusFilter === item.id
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : 'bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                )}

                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {displayedList.length} Q&amp;A
                </span>
              </div>

              {displayedList.length === 0 ? (
                <div className="p-8 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] text-center text-sm text-slate-500 dark:text-slate-400">
                  {lang === 'id'
                    ? 'Belum ada pesan Q&A pada filter ini.'
                    : 'No Q&A messages in this filter yet.'}
                </div>
              ) : (
                <div className="space-y-4">
                  {displayedList.map((msg) => {
                    const canAnswer =
                      msg.status === 'pending' &&
                      (msg.pool === 'random' || isPersonalOwner);
                    const isHighlighted = highlightedId === msg.id;

                return (
                  <article
                    key={msg.id}
                    id={`qa-${msg.id}`}
                    className={`rounded-xl bg-white dark:bg-[#13161C] border p-5 space-y-3.5 transition-colors ${
                      isHighlighted
                        ? 'border-blue-600 dark:border-blue-400'
                        : 'border-slate-200 dark:border-[#232732]'
                    }`}
                  >
                    {/* Metadata */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {msg.senderHandle
                            ? `@${msg.senderHandle}`
                            : lang === 'id'
                              ? 'Anonim'
                              : 'Anonymous'}
                        </span>
                        <span aria-hidden="true">→</span>
                        <span className="font-mono">
                          {msg.recipientHandle
                            ? `@${msg.recipientHandle}`
                            : lang === 'id'
                              ? 'Acak / Anonim'
                              : 'Random / Anon'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {msg.status === 'scheduled' && msg.scheduledAt
                            ? formatScheduleTime(msg.scheduledAt, lang)
                            : formatRelativeTime(msg.createdAt, lang)}
                        </span>
                      </div>

                      <span className="font-mono text-[11px] text-slate-400">
                        {getModeLabel(msg.mode, lang)}
                      </span>
                    </div>

                    {/* Question */}
                    <p className="text-sm sm:text-[15px] font-medium text-slate-900 dark:text-white leading-relaxed">
                      {msg.question}
                    </p>

                    {/* Existing Answer */}
                    {msg.answer && (
                      <div className="p-3.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200/80 dark:border-[#232732] space-y-1.5">
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-blue-600 dark:text-blue-400">
                            {msg.answeredBy && msg.answeredBy !== 'Anonim'
                              ? `@${msg.answeredBy}`
                              : lang === 'id'
                                ? 'Dijawab Anonim'
                                : 'Answered Anonymously'}
                          </span>
                          {msg.answeredAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {formatRelativeTime(msg.answeredAt, lang)}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                          {msg.answer}
                        </p>
                      </div>
                    )}

                    {/* Inline Answer Form */}
                    {canAnswer && (
                      <form
                        onSubmit={(e) => handleSubmitAnswer(e, msg)}
                        className="pt-2 space-y-2.5 border-t border-slate-100 dark:border-[#1E232D]"
                      >
                        <textarea
                          rows={2}
                          maxLength={1000}
                          value={answerDrafts[msg.id] || ''}
                          onChange={(e) =>
                            setAnswerDrafts((prev) => ({ ...prev, [msg.id]: e.target.value }))
                          }
                          placeholder={t.answerPlaceholder}
                          className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#262B38] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(crossPostFlags[msg.id])}
                              onChange={(e) =>
                                setCrossPostFlags((prev) => ({
                                  ...prev,
                                  [msg.id]: e.target.checked,
                                }))
                              }
                              className="rounded border-slate-300 text-blue-600"
                            />
                            <span>{t.crossPostLabel}</span>
                          </label>
                          <button
                            type="submit"
                            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            {t.answerSubmit}
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Action Bar */}
                    <div className="pt-2.5 border-t border-slate-100 dark:border-[#1E232D] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            onCreateCard({
                              sourceType: 'qa',
                              mode: msg.mode,
                              fromLabel: msg.senderHandle
                                ? `@${msg.senderHandle}`
                                : lang === 'id'
                                  ? 'Anonim'
                                  : 'Anonymous',
                              toLabel: msg.recipientHandle
                                ? `@${msg.recipientHandle}`
                                : lang === 'id'
                                  ? 'Q&A Publik'
                                  : 'Public Q&A',
                              triggerTag: 'tanya!',
                              message: msg.question,
                              replyText: msg.answer || '',
                              replyAuthor: msg.answeredBy
                                ? msg.answeredBy === 'Anonim'
                                  ? 'Anonim'
                                  : `@${msg.answeredBy}`
                                : '',
                              timestampLabel: formatRelativeTime(msg.createdAt, lang),
                              shareUrl: msg.recipientHandle
                                ? `https://menfess.vz.gay/@${msg.recipientHandle}`
                                : 'https://menfess.vz.gay/inbox',
                            })
                          }
                          className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Buat Kartu' : 'Visual Card'}</span>
                        </button>

                        {isPersonalOwner && (
                          <button
                            type="button"
                            onClick={() =>
                              onToggleVisibility({
                                id: msg.id,
                                action: msg.status === 'hidden' ? 'restore' : 'hide',
                                actorHandle: account.username,
                              })
                            }
                            className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            {msg.status === 'hidden' ? (
                              <>
                                <Eye className="w-3.5 h-3.5" />
                                <span>{t.restoreBtn}</span>
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3.5 h-3.5" />
                                <span>{t.hideBtn}</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onReportAbuse({
                            targetUrl: msg.recipientHandle
                              ? `https://menfess.vz.gay/@${msg.recipientHandle}#${msg.id}`
                              : `https://menfess.vz.gay/inbox#${msg.id}`,
                            category: 'tld_violation',
                            details: `Laporan pesan Q&A (${msg.id}): "${msg.question.slice(0, 180)}"`,
                          })
                        }
                        className="inline-flex items-center gap-1 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                        <span>{lang === 'id' ? 'Laporkan' : 'Report'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
            </>
          )}
        </div>

        {/* Right Sidebar: Owner SSO Panel + VZ Links/Profile Integration + Quick Boxes */}
        <aside className="lg:col-span-4 space-y-5">
          {/* VZ Links & VZ Profile Integration */}
          <div className="p-5 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] space-y-3.5">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                {t.integrationTitle}
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {t.integrationDesc}
            </p>

            <div className="p-2.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] font-mono text-xs text-slate-800 dark:text-slate-200 truncate">
              {personalUrl}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => copyValue('url', personalUrl)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'url' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'url' ? (lang === 'id' ? 'Tersalin' : 'Copied') : t.copyInboxLink}</span>
              </button>

              <button
                type="button"
                onClick={() => copyValue('embed', embedSnippet)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#191D26] hover:bg-slate-200 dark:hover:bg-[#232938] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedKey === 'embed' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{t.copyEmbedCode}</span>
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-[#1E232D] space-y-2 text-xs">
              <a
                href={`https://links.vz.gay/?add=${encodeURIComponent(personalUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                <span>{t.openVzLinks}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
              <a
                href={`https://profile.vz.gay/${encodeURIComponent(selectedHandle)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between text-blue-600 dark:text-blue-400 hover:underline font-medium"
              >
                <span>{t.openVzProfile}/{selectedHandle}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          {/* Owner Controls / Optional VZ SSO */}
          <div className="p-5 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] space-y-3.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                {t.ownerPanelTitle}
              </h3>
            </div>

            {!account.isAuthenticated ? (
              <>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t.ownerSignInHint}
                </p>
                <button
                  type="button"
                  onClick={onOpenSsoModal}
                  className="w-full py-2 px-3.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer"
                >
                  {MENFESS_COPY[lang].nav.signIn}
                </button>
              </>
            ) : (
              <div className="space-y-3">
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  {lang === 'id' ? 'Masuk sebagai' : 'Signed in as'}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedHandle(account.username);
                      setSubTab('personal');
                      onNavigate(`/@${account.username}`);
                    }}
                    className="font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    @{account.username}
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-[#1E232D] space-y-2.5">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {t.blockedWordsTitle}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newBlockedWord}
                      onChange={(e) => setNewBlockedWord(e.target.value)}
                      placeholder={t.blockedWordsPlaceholder}
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#262B38] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (newBlockedWord.trim().length >= 2) {
                          onAddBlockedWord(newBlockedWord);
                          setNewBlockedWord('');
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{t.addWordBtn}</span>
                    </button>
                  </div>

                  {account.blockedWords.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {account.blockedWords.map((word) => (
                        <button
                          key={word}
                          type="button"
                          onClick={() => onRemoveBlockedWord(word)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-mono rounded-md bg-slate-100 dark:bg-[#191D26] text-slate-700 dark:text-slate-300 hover:text-rose-600 cursor-pointer"
                        >
                          <span>{word}</span>
                          <X className="w-3 h-3" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Quick Send Target Directory */}
          <div className="p-5 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] space-y-2.5">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {lang === 'id' ? 'Kirim Cepat ke @username' : 'Quick Send to @username'}
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-[#1E232D] text-xs">
              {['vzteam', 'galbay', ...(account.isAuthenticated ? [account.username] : [])]
                .filter((v, i, arr) => arr.indexOf(v) === i)
                .map((handle) => {
                  const isOwnHandle =
                    account.isAuthenticated &&
                    account.username.toLowerCase() === handle.toLowerCase();
                  return (
                    <button
                      key={handle}
                      type="button"
                      onClick={() => {
                        setSelectedHandle(handle);
                        setLookupInput(handle);
                        setSubTab('personal');
                        onNavigate(`/@${handle}`);
                      }}
                      className="w-full py-2 flex items-center justify-between text-left hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                    >
                      <span className="font-mono font-medium">
                        @{handle}{' '}
                        {isOwnHandle && (
                          <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                            ({lang === 'id' ? 'Inbox Saya' : 'My Inbox'})
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-slate-400">
                        {isOwnHandle
                          ? lang === 'id'
                            ? 'Buka Inbox'
                            : 'Open Inbox'
                          : lang === 'id'
                            ? 'Kirim Pesan →'
                            : 'Send Message →'}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
