import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Clock,
  Flag,
  Hash,
  Menu,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { MENFESS_COPY } from '../data/menfessI18n';
import { evaluateModeration, maskMildProfanity } from '../lib/moderation';
import { formatClockTime } from '../lib/timeFormat';
import type {
  AbusePrefill,
  ChatMessage,
  ChatReplyQuote,
  ChatRoom,
  Language,
  VzSsoAccount,
} from '../types/menfess';

interface ChatRoomsViewProps {
  lang: Language;
  rooms: ChatRoom[];
  messages: ChatMessage[];
  activeRoomSlug: string | null;
  account: VzSsoAccount;
  anonAlias: string;
  onChangeAnonAlias: (alias: string) => void;
  onRerollAlias: () => void;
  onSelectRoom: (slug: string) => void;
  onCreateRoom: (input: {
    name: string;
    description: string;
    category: 'community' | 'ecosystem';
    slowModeSeconds: number;
    createdBy: string | null;
  }) => Promise<ChatRoom>;
  onSendMessage: (input: {
    roomSlug: string;
    isAnonymous: boolean;
    authorAlias: string;
    authorHandle: string | null;
    body: string;
    replyTo: ChatReplyQuote | null;
  }) => Promise<void>;
  onReactMessage: (messageId: string, emoji: string) => Promise<void>;
  onReportAbuse: (prefill: AbusePrefill) => void;
}

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥'] as const;

export function ChatRoomsView({
  lang,
  rooms,
  messages,
  activeRoomSlug,
  account,
  anonAlias,
  onChangeAnonAlias,
  onRerollAlias,
  onSelectRoom,
  onCreateRoom,
  onSendMessage,
  onReactMessage,
  onReportAbuse,
}: ChatRoomsViewProps) {
  const t = MENFESS_COPY[lang].rooms;

  const currentSlug = useMemo(() => {
    if (activeRoomSlug && rooms.some((r) => r.slug === activeRoomSlug)) {
      return activeRoomSlug;
    }
    return rooms[0]?.slug || 'lobi-anonim';
  }, [activeRoomSlug, rooms]);

  const currentRoom = useMemo(
    () => rooms.find((r) => r.slug === currentSlug) || rooms[0],
    [rooms, currentSlug]
  );

  const [mobileChannelsOpen, setMobileChannelsOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [roomSearch, setRoomSearch] = useState('');
  const [useSsoIdentity, setUseSsoIdentity] = useState(false);
  const [editingAlias, setEditingAlias] = useState(false);
  const [aliasDraft, setAliasDraft] = useState(anonAlias);

  const [draft, setDraft] = useState('');
  const [replyTarget, setReplyTarget] = useState<ChatReplyQuote | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [sendError, setSendError] = useState('');

  // Create room form state
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [newRoomSlow, setNewRoomSlow] = useState(3);
  const [createRoomError, setCreateRoomError] = useState('');

  const bottomRef = useRef<HTMLDivElement>(null);

  const roomMessages = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    return messages.filter((m) => {
      if (m.roomSlug !== currentSlug) return false;
      if (!q) return true;
      return (
        m.body.toLowerCase().includes(q) ||
        m.authorAlias.toLowerCase().includes(q)
      );
    });
  }, [messages, currentSlug, roomSearch]);

  const modCheck = useMemo(() => evaluateModeration(draft, lang), [draft, lang]);

  useEffect(() => {
    setAliasDraft(anonAlias);
  }, [anonAlias]);

  useEffect(() => {
    setReplyTarget(null);
    setSendError('');
  }, [currentSlug]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [roomMessages.length, currentSlug]);

  const countByRoom = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of messages) {
      counts[m.roomSlug] = (counts[m.roomSlug] || 0) + 1;
    }
    return counts;
  }, [messages]);

  const communityRooms = rooms.filter((r) => r.category === 'community');
  const ecosystemRooms = rooms.filter((r) => r.category === 'ecosystem');

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    setSendError('');
    if (cooldownLeft > 0) return;

    const trimmed = draft.trim();
    if (!trimmed) return;

    if (!modCheck.allowed) {
      setSendError(modCheck.reasons[0] || 'Pesan diblokir oleh filter moderasi.');
      return;
    }

    const isAnonymous = !(account.isAuthenticated && useSsoIdentity);
    try {
      await onSendMessage({
        roomSlug: currentSlug,
        isAnonymous,
        authorAlias: isAnonymous ? anonAlias : `@${account.username}`,
        authorHandle: isAnonymous ? null : account.username,
        body: maskMildProfanity(trimmed),
        replyTo: replyTarget,
      });

      setDraft('');
      setReplyTarget(null);
      if (currentRoom && currentRoom.slowModeSeconds > 0) {
        setCooldownLeft(currentRoom.slowModeSeconds);
      }
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'SLOW_MODE_ACTIVE') {
        setSendError(
          lang === 'id'
            ? 'Mode lambat aktif. Tunggu beberapa detik sebelum mengirim lagi.'
            : 'Slow mode is active. Please wait a few seconds before sending again.'
        );
      } else if (code === 'RATE_LIMITED') {
        setSendError(
          lang === 'id'
            ? 'Terlalu banyak pesan dalam 1 menit. Tunggu sebentar ya.'
            : 'Too many messages in 1 minute. Please wait a moment.'
        );
      } else if (code === 'SSO_REQUIRED') {
        setSendError(
          lang === 'id'
            ? 'Silakan masuk ulang ke VZ SSO untuk mengirim dengan @handle.'
            : 'Please sign in again with VZ SSO to send using your @handle.'
        );
      } else {
        setSendError(
          lang === 'id' ? 'Gagal mengirim pesan. Coba lagi.' : 'Failed to send message. Try again.'
        );
      }
    }
  };

  const handleCreateRoom = async (e: FormEvent) => {
    e.preventDefault();
    setCreateRoomError('');
    const slug = newRoomName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-\s]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');

    if (slug.length < 2) {
      setCreateRoomError(
        lang === 'id'
          ? 'Nama kanal minimal 2 karakter huruf/angka.'
          : 'Channel name must be at least 2 alphanumeric characters.'
      );
      return;
    }

    if (rooms.some((r) => r.slug === slug)) {
      setCreateRoomError(
        lang === 'id'
          ? `Kanal #${slug} sudah tersedia.`
          : `Channel #${slug} already exists.`
      );
      return;
    }

    const desc = newRoomDesc.trim();
    if (desc.length < 4) {
      setCreateRoomError(
        lang === 'id'
          ? 'Deskripsi kanal minimal 4 karakter.'
          : 'Channel description must be at least 4 characters.'
      );
      return;
    }

    const check = evaluateModeration(`${slug} ${desc}`, lang);
    if (!check.allowed) {
      setCreateRoomError(check.reasons[0] || 'Nama/deskripsi kanal melanggar aturan keselamatan.');
      return;
    }

    try {
      const created = await onCreateRoom({
        name: slug,
        description: maskMildProfanity(desc),
        category: 'community',
        slowModeSeconds: newRoomSlow,
        createdBy: account.isAuthenticated ? account.username : 'komunitas',
      });

      setNewRoomName('');
      setNewRoomDesc('');
      setCreateModalOpen(false);
      onSelectRoom(created.slug);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code === 'ROOM_EXISTS') {
        setCreateRoomError(
          lang === 'id'
            ? `Kanal #${slug} sudah tersedia.`
            : `Channel #${slug} already exists.`
        );
      } else if (code === 'RATE_LIMITED') {
        setCreateRoomError(
          lang === 'id'
            ? 'Batas pembuatan kanal baru tercapai. Coba lagi nanti.'
            : 'Channel creation rate limit reached. Try again later.'
        );
      } else {
        setCreateRoomError(
          lang === 'id' ? 'Gagal membuat kanal baru.' : 'Failed to create channel.'
        );
      }
    }
  };

  const renderChannelList = () => (
    <div className="flex flex-col h-full">
      <div className="p-3.5 border-b border-slate-200 dark:border-[#232732] flex items-center justify-between gap-2">
        <span className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          {lang === 'id' ? 'Kanal Tematik' : 'Thematic Channels'}
        </span>
        <button
          type="button"
          onClick={() => setCreateModalOpen(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 rounded-md transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{t.newRoomBtn}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-5">
        {/* Category 1: Community */}
        <div className="space-y-1">
          <div className="px-2 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-1.5">
            {t.catCommunity}
          </div>
          {communityRooms.map((room) => {
            const active = room.slug === currentSlug;
            return (
              <button
                key={room.slug}
                type="button"
                onClick={() => {
                  onSelectRoom(room.slug);
                  setMobileChannelsOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs sm:text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#191D26]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-mono truncate">
                  <Hash className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  <span className="truncate">{room.name}</span>
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                  {countByRoom[room.slug] || 0}
                </span>
              </button>
            );
          })}
        </div>

        {/* Category 2: Ecosystem */}
        <div className="space-y-1">
          <div className="px-2 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-1.5">
            {t.catEcosystem}
          </div>
          {ecosystemRooms.map((room) => {
            const active = room.slug === currentSlug;
            return (
              <button
                key={room.slug}
                type="button"
                onClick={() => {
                  onSelectRoom(room.slug);
                  setMobileChannelsOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs sm:text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#191D26]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 font-mono truncate">
                  <Hash className="w-3.5 h-3.5 opacity-60 shrink-0" />
                  <span className="truncate">{room.name}</span>
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                  {countByRoom[room.slug] || 0}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Identity Footer in Sidebar */}
      <div className="p-3 border-t border-slate-200 dark:border-[#232732] bg-[#FAFAFA] dark:bg-[#0E1117] space-y-2">
        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>{t.aliasLabel}</span>
          {!useSsoIdentity && (
            <button
              type="button"
              onClick={onRerollAlias}
              title="Acak alias baru"
              className="inline-flex items-center gap-1 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>{lang === 'id' ? 'Acak' : 'Reroll'}</span>
            </button>
          )}
        </div>

        {account.isAuthenticated && useSsoIdentity ? (
          <div className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 truncate">
            @{account.username}
          </div>
        ) : editingAlias ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              onChangeAnonAlias(aliasDraft);
              setEditingAlias(false);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              type="text"
              maxLength={24}
              value={aliasDraft}
              onChange={(e) => setAliasDraft(e.target.value)}
              className="flex-1 min-w-0 px-2 py-1 text-xs font-mono rounded bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              className="px-2 py-1 text-xs font-semibold bg-blue-600 text-white rounded cursor-pointer"
            >
              OK
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white truncate">
              {anonAlias}
            </span>
            <button
              type="button"
              onClick={() => setEditingAlias(true)}
              className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {lang === 'id' ? 'Ubah' : 'Edit'}
            </button>
          </div>
        )}

        {account.isAuthenticated && (
          <button
            type="button"
            onClick={() => setUseSsoIdentity((prev) => !prev)}
            className="w-full py-1.5 px-2.5 text-[11px] font-medium rounded-md border border-slate-200 dark:border-[#262B38] bg-white dark:bg-[#13161C] text-slate-700 dark:text-slate-300 hover:border-blue-500/60 transition-colors cursor-pointer"
          >
            {useSsoIdentity ? t.useAnonAlias : `${t.useSsoHandle} (@${account.username})`}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          {t.title}
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">{t.subtitle}</p>
      </div>

      {/* Discord-Style Workspace Frame */}
      <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] overflow-hidden grid grid-cols-1 md:grid-cols-[260px_1fr] h-[calc(100dvh-235px)] min-h-[440px] md:h-[700px] md:min-h-[600px] max-h-[760px]">
        {/* Desktop Left Channel Rail */}
        <aside className="hidden md:block border-r border-slate-200 dark:border-[#232732] bg-white dark:bg-[#101319] overflow-hidden">
          {renderChannelList()}
        </aside>

        {/* Main Chat Panel */}
        <div className="flex flex-col h-full min-h-0 overflow-hidden">
          {/* Channel Header */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileChannelsOpen(true)}
                className="md:hidden inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-[#262B38] text-slate-700 dark:text-slate-200 cursor-pointer shrink-0"
              >
                <Menu className="w-4 h-4" />
                <span>{t.channelsToggle}</span>
              </button>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Hash className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <h2 className="font-mono text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                    {currentRoom?.name || currentSlug}
                  </h2>
                  {currentRoom && currentRoom.slowModeSeconds > 0 && (
                    <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 tabular-nums ml-2">
                      <Clock className="w-3 h-3" />
                      <span>{currentRoom.slowModeSeconds}s</span>
                    </span>
                  )}
                </div>
                {currentRoom && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-lg">
                    {currentRoom.description[lang]}
                  </p>
                )}
              </div>
            </div>

            {/* In-Channel Search */}
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#262B38] w-full sm:w-52">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={roomSearch}
                onChange={(e) => setRoomSearch(e.target.value)}
                placeholder={t.searchInRoom}
                className="w-full bg-transparent text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
              />
              {roomSearch && (
                <button
                  type="button"
                  onClick={() => setRoomSearch('')}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4 bg-[#FAFAFA]/60 dark:bg-[#0B0D11]/50">
            {roomMessages.length === 0 ? (
              <div className="h-full flex items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400 py-16">
                {t.emptyRoom}
              </div>
            ) : (
              roomMessages.map((msg) => {
                const reactionEntries = Object.entries(msg.reactions).filter(([, c]) => c > 0);
                return (
                  <div
                    key={msg.id}
                    className="group rounded-xl bg-white dark:bg-[#13161C] border border-slate-200/80 dark:border-[#232732] p-3.5 space-y-2"
                  >
                    {/* Reply Quote Reference */}
                    {msg.replyTo && (
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0E1117] px-2.5 py-1.5 rounded-md border border-slate-200/60 dark:border-[#202530]">
                        <Reply className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="font-mono font-medium text-slate-700 dark:text-slate-300 shrink-0">
                          {msg.replyTo.author}
                        </span>
                        <span className="truncate">{msg.replyTo.excerpt}</span>
                      </div>
                    )}

                    {/* Sender + Time */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`font-mono font-semibold truncate ${
                            msg.authorHandle
                              ? 'text-blue-600 dark:text-blue-400'
                              : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {msg.authorAlias}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {formatClockTime(msg.createdAt, lang)}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-slate-400">
                        <button
                          type="button"
                          onClick={() =>
                            setReplyTarget({
                              id: msg.id,
                              author: msg.authorAlias,
                              excerpt: msg.body.slice(0, 88),
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                        >
                          <Reply className="w-3 h-3" />
                          <span>{lang === 'id' ? 'Balas' : 'Reply'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onReportAbuse({
                              targetUrl: `https://menfess.vz.gay/rooms/${msg.roomSlug}#${msg.id}`,
                              category: 'tld_violation',
                              details: `Laporan pesan di #${msg.roomSlug} oleh ${msg.authorAlias}: "${msg.body.slice(0, 180)}"`,
                            })
                          }
                          aria-label={lang === 'id' ? 'Laporkan pesan' : 'Report message'}
                          className="hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Flag className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Message Body */}
                    <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap break-words">
                      {msg.body}
                    </p>

                    {/* Reactions Row */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {reactionEntries.map(([emoji, count]) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => onReactMessage(msg.id, emoji)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-xs rounded-md bg-slate-100 dark:bg-[#191D26] border border-slate-200/80 dark:border-[#262B38] text-slate-700 dark:text-slate-200 hover:border-blue-500/60 cursor-pointer font-mono tabular-nums"
                        >
                          <span>{emoji}</span>
                          <span>{count}</span>
                        </button>
                      ))}

                      <div className="inline-flex items-center gap-1 ml-1 opacity-75 group-hover:opacity-100 transition-opacity">
                        {QUICK_EMOJIS.filter((e) => !msg.reactions[e]).map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => onReactMessage(msg.id, emoji)}
                            aria-label={`React ${emoji}`}
                            className="px-1.5 py-0.5 text-xs rounded hover:bg-slate-100 dark:hover:bg-[#1D2230] cursor-pointer"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Bottom Composer */}
          <form
            onSubmit={handleSend}
            className="p-3.5 border-t border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C] space-y-2"
          >
            {replyTarget && (
              <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-blue-50/70 dark:bg-blue-500/10 text-xs text-blue-700 dark:text-blue-300">
                <span className="truncate">
                  {t.replyingTo} <strong className="font-mono">{replyTarget.author}</strong>:{' '}
                  {replyTarget.excerpt}
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  className="cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {draft.trim().length > 0 && !modCheck.allowed && (
              <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>{modCheck.reasons[0]}</span>
              </div>
            )}

            {sendError && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{sendError}</p>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={600}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`${t.messagePlaceholder} #${currentRoom?.name || currentSlug}...`}
                className="flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                disabled={cooldownLeft > 0 || !draft.trim() || !modCheck.allowed}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span className="font-mono tabular-nums">
                  {cooldownLeft > 0 ? `${cooldownLeft}s` : t.sendBtn}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Mobile Channels Slide-Over Drawer */}
      {mobileChannelsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 md:hidden flex bg-black/55 backdrop-blur-xs"
          onClick={() => setMobileChannelsOpen(false)}
        >
          <div
            className="w-[280px] h-full bg-white dark:bg-[#101319] border-r border-slate-200 dark:border-[#232732]"
            onClick={(e) => e.stopPropagation()}
          >
            {renderChannelList()}
          </div>
        </div>
      )}

      {/* Create Thematic Channel Modal */}
      {createModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
          onClick={() => setCreateModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] shadow-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {t.newRoomHeading}
              </h3>
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRoom} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  #slug
                </label>
                <input
                  type="text"
                  required
                  maxLength={32}
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder={t.roomNamePlaceholder}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'id' ? 'Deskripsi Kanal' : 'Channel Description'}
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={180}
                  value={newRoomDesc}
                  onChange={(e) => setNewRoomDesc(e.target.value)}
                  placeholder={t.roomDescPlaceholder}
                  className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.roomCategoryLabel}
                  </label>
                  <div className="w-full px-3 py-2 text-xs rounded-lg bg-slate-100 dark:bg-[#0E1117] border border-slate-200 dark:border-[#2A303E] text-slate-700 dark:text-slate-300">
                    {t.catCommunity}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {t.slowModeLabel}
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={newRoomSlow}
                    onChange={(e) => setNewRoomSlow(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {createRoomError && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{createRoomError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer"
                >
                  {t.createRoomSubmit}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
