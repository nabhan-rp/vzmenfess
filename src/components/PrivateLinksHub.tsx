import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Lock,
  MessageSquare,
  MessagesSquare,
  Palette,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import { evaluateModeration } from '../lib/moderation';
import {
  claimPrivateLinkWithKey,
  createPrivateLink,
  deletePrivateLink,
  getVaultManageKey,
  sanitizeSlugClient,
  updatePrivateLinkSettings,
} from '../lib/privateLinkStore';
import { formatRelativeTime } from '../lib/timeFormat';
import {
  buildPrivatePath,
  buildPrivateUrl,
  PRIVATE_MODULE_PREFIX,
  type Language,
  type PrivateExpiryPreset,
  type PrivateLink,
  type PrivateModuleType,
  type PrivateVisibility,
  type VzSsoAccount,
} from '../types/menfess';

interface PrivateLinksHubProps {
  lang: Language;
  links: PrivateLink[];
  account: VzSsoAccount;
  onRefresh: () => Promise<void>;
  onNavigate: (to: string) => void;
  onOpenSsoModal: () => void;
}

const MODULE_OPTIONS: {
  id: PrivateModuleType;
  prefix: string;
  nameId: string;
  nameEn: string;
  descId: string;
  descEn: string;
  defaultTitleId: string;
  defaultTitleEn: string;
  defaultPromptId: string;
  defaultPromptEn: string;
  defaultVisibility: PrivateVisibility;
}[] = [
  {
    id: 'qa',
    prefix: '/q/',
    nameId: 'Kotak Pesan & Q&A Privat',
    nameEn: 'Private Secret Q&A Box',
    descId: 'Terima pertanyaan atau pesan rahasia dari teman, lalu balas & pilih mana yang ingin ditampilkan.',
    descEn: 'Receive anonymous questions or secret notes from friends, then reply and choose what to show.',
    defaultTitleId: 'Tanya atau kirim pesan rahasia ke aku',
    defaultTitleEn: 'Ask me anything or leave a secret note',
    defaultPromptId: 'Tulis pertanyaan jujur, pesan rahasia, atau kesan kamu secara anonim di sini.',
    defaultPromptEn: 'Drop an honest question, secret note, or impression completely anonymously.',
    defaultVisibility: 'answered_public',
  },
  {
    id: 'menfess',
    prefix: '/m/',
    nameId: 'Papan & Linimasa Menfess Privat',
    nameEn: 'Private Menfess Board & Timeline',
    descId: 'Papan menfess 2 kolom & linimasa berutas khusus lingkaran teman, kelas, panitia, atau komunitas.',
    descEn: 'Dedicated 2-column menfess board & threaded timeline for your friend circle, class, or community.',
    defaultTitleId: 'Papan Menfess Lingkaran Kita',
    defaultTitleEn: 'Our Circle Menfess Board',
    defaultPromptId: 'Kirim menfess anonim, cerita santai, atau apresiasi khusus buat teman-teman di link ini.',
    defaultPromptEn: 'Post anonymous menfess, stories, or shoutouts exclusively for holders of this link.',
    defaultVisibility: 'link_holders',
  },
  {
    id: 'chat',
    prefix: '/c/',
    nameId: 'Ruang Obrolan Anonim Privat',
    nameEn: 'Private Anonymous Chat Room',
    descId: 'Kanal obrolan tertutup dengan alias acak sementara, kutip balasan, slow-mode, dan reaksi emoji.',
    descEn: 'Invite-only anonymous chat channel with temporary aliases, quote replies, slow-mode, and reactions.',
    defaultTitleId: 'Obrolan Anonim Tertutup',
    defaultTitleEn: 'Private Anonymous Lounge',
    defaultPromptId: 'Ngobrol santai tanpa identitas asli khusus siapa saja yang menerima tautan ini.',
    defaultPromptEn: 'Chat freely without revealing real identities for anyone holding this invite link.',
    defaultVisibility: 'link_holders',
  },
  {
    id: 'card_prompt',
    prefix: '/k/',
    nameId: 'Kartu Prompt Visual Privat',
    nameEn: 'Private Visual Prompt Card',
    descId: 'Kumpulkan jawaban singkat dari teman lewat satu link lalu ekspor tiap pesan jadi kartu PNG 1080p.',
    descEn: 'Collect short answers via one link and turn every response into a 1080p PNG Visual Card.',
    defaultTitleId: 'Satu kalimat jujur buat aku hari ini',
    defaultTitleEn: 'One honest sentence for me today',
    defaultPromptId: 'Jawab prompt ini secara anonim — jawaban terpilih bisa aku jadikan kartu visual 1080p.',
    defaultPromptEn: 'Reply anonymously to this prompt — selected notes can be exported as 1080p visual cards.',
    defaultVisibility: 'owner_only',
  },
];

function getModuleIcon(moduleType: PrivateModuleType) {
  if (moduleType === 'qa') return MessageSquare;
  if (moduleType === 'menfess') return Send;
  if (moduleType === 'chat') return MessagesSquare;
  return Palette;
}

export function getVisibilityLabel(visibility: PrivateVisibility, lang: Language): string {
  if (visibility === 'owner_only') {
    return lang === 'id' ? 'Hanya Pemilik' : 'Owner Only';
  }
  if (visibility === 'answered_public') {
    return lang === 'id' ? 'Terjawab Tampil' : 'Answered Shown';
  }
  return lang === 'id' ? 'Semua Pemegang Link' : 'All Link Holders';
}

export function getModuleShortLabel(moduleType: PrivateModuleType, lang: Language): string {
  if (moduleType === 'qa') return lang === 'id' ? 'Kotak Q&A' : 'Private Q&A';
  if (moduleType === 'menfess') return lang === 'id' ? 'Menfess Privat' : 'Private Menfess';
  if (moduleType === 'chat') return lang === 'id' ? 'Obrolan Privat' : 'Private Chat';
  return lang === 'id' ? 'Prompt Kartu' : 'Card Prompt';
}

export function PrivateLinksHub({
  lang,
  links,
  account,
  onRefresh,
  onNavigate,
  onOpenSsoModal,
}: PrivateLinksHubProps) {
  const [moduleType, setModuleType] = useState<PrivateModuleType>('qa');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [displayAlias, setDisplayAlias] = useState('Pemilik Link');
  const [useCustomSlug, setUseCustomSlug] = useState(false);
  const [customSlug, setCustomSlug] = useState('');
  const [visibility, setVisibility] = useState<PrivateVisibility>('answered_public');
  const [expiresIn, setExpiresIn] = useState<PrivateExpiryPreset>('forever');
  const [pin, setPin] = useState('');
  const [slowModeSeconds, setSlowModeSeconds] = useState(3);

  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    link: PrivateLink;
    manageKey: string;
  } | null>(null);
  const [showCreatedKey, setShowCreatedKey] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Vault filters & Claim by Manage Key
  const [vaultFilter, setVaultFilter] = useState<'all' | PrivateModuleType>('all');
  const [vaultSearch, setVaultSearch] = useState('');
  const [claimOpen, setClaimOpen] = useState(false);
  const [claimInput, setClaimInput] = useState('');
  const [claimKey, setClaimKey] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [claimBusy, setClaimBusy] = useState(false);
  const [confirmDeleteSlug, setConfirmDeleteSlug] = useState<string | null>(null);

  const activeModuleMeta = MODULE_OPTIONS.find((m) => m.id === moduleType) || MODULE_OPTIONS[0];
  const activePrefix = PRIVATE_MODULE_PREFIX[moduleType];

  const handleSelectModule = (next: PrivateModuleType) => {
    setModuleType(next);
    const meta = MODULE_OPTIONS.find((m) => m.id === next);
    if (meta) {
      setVisibility(meta.defaultVisibility);
    }
    setFormError(null);
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const effectiveTitle =
      title.trim() ||
      (lang === 'id' ? activeModuleMeta.defaultTitleId : activeModuleMeta.defaultTitleEn);
    const effectivePrompt =
      prompt.trim() ||
      (lang === 'id' ? activeModuleMeta.defaultPromptId : activeModuleMeta.defaultPromptEn);
    const effectiveAlias = displayAlias.trim() || (lang === 'id' ? 'Pemilik Link' : 'Link Owner');

    const mod = evaluateModeration(`${effectiveTitle} ${effectivePrompt} ${effectiveAlias}`, lang);
    if (!mod.allowed) {
      setFormError(
        mod.reasons[0] ||
          (lang === 'id'
            ? 'Judul atau teks prompt melanggar kebijakan keselamatan komunitas.'
            : 'Title or prompt text violates community safety policy.')
      );
      return;
    }

    if (useCustomSlug) {
      const cleaned = sanitizeSlugClient(customSlug);
      if (cleaned.length < 3) {
        setFormError(
          lang === 'id'
            ? 'Slug kustom minimal 3 karakter (huruf kecil, angka, tanda hubung).'
            : 'Custom slug must be at least 3 characters (lowercase letters, digits, hyphens).'
        );
        return;
      }
    }

    if (pin.trim() && (pin.trim().length < 4 || pin.trim().length > 12)) {
      setFormError(
        lang === 'id'
          ? 'PIN opsional harus 4–12 karakter.'
          : 'Optional PIN must be 4–12 characters.'
      );
      return;
    }

    setCreating(true);
    try {
      const result = await createPrivateLink({
        moduleType,
        title: effectiveTitle,
        prompt: effectivePrompt,
        displayAlias: effectiveAlias,
        customSlug: useCustomSlug ? customSlug : undefined,
        visibility,
        pin: pin.trim() || undefined,
        expiresIn,
        slowModeSeconds: moduleType === 'chat' ? slowModeSeconds : 3,
        ownerHandle: account.isAuthenticated ? account.username : null,
      });

      setCreatedResult({ link: result.link, manageKey: result.manageKey });
      setShowCreatedKey(false);
      setTitle('');
      setPrompt('');
      setCustomSlug('');
      setPin('');
      await onRefresh();
    } catch (err) {
      const code = err instanceof Error ? err.message : 'CREATE_FAILED';
      if (code === 'SLUG_ALREADY_TAKEN') {
        setFormError(
          lang === 'id'
            ? 'Slug tersebut sudah digunakan. Coba slug lain atau pakai slug acak otomatis.'
            : 'That slug is already taken. Try another slug or use automatic random slug.'
        );
      } else if (code === 'INVALID_CUSTOM_SLUG') {
        setFormError(
          lang === 'id'
            ? 'Slug kustom tidak valid atau merupakan kata yang dicadangkan sistem.'
            : 'Custom slug is invalid or uses a reserved system word.'
        );
      } else {
        setFormError(
          lang === 'id'
            ? 'Gagal membuat tautan privat. Periksa isian Anda dan coba lagi.'
            : 'Failed to create private link. Check your inputs and try again.'
        );
      }
    } finally {
      setCreating(false);
    }
  };

  const handleClaimWithKey = async (e: FormEvent) => {
    e.preventDefault();
    setClaimError(null);

    // Extract slug from pasted URL like https://menfess.vz.gay/q/my-slug or plain slug
    const raw = claimInput.trim();
    const match = /\/(?:[qmcks])\/([a-z0-9-]+)/i.exec(raw);
    const extractedSlug = sanitizeSlugClient(match ? match[1] : raw);

    if (extractedSlug.length < 3 || !claimKey.trim()) {
      setClaimError(
        lang === 'id'
          ? 'Masukkan tautan/slug yang valid serta Kode Pengelola Rahasia.'
          : 'Enter a valid link/slug and the Secret Manage Key.'
      );
      return;
    }

    setClaimBusy(true);
    try {
      const res = await claimPrivateLinkWithKey(extractedSlug, claimKey.trim());
      if (!res.valid || !res.link) {
        setClaimError(
          lang === 'id'
            ? 'Kode Pengelola tidak cocok atau tautan tidak ditemukan.'
            : 'Manage Key did not match or link was not found.'
        );
        return;
      }
      setClaimInput('');
      setClaimKey('');
      setClaimOpen(false);
      await onRefresh();
      onNavigate(buildPrivatePath(res.link.moduleType, res.link.slug));
    } finally {
      setClaimBusy(false);
    }
  };

  const handleToggleClosed = async (link: PrivateLink) => {
    await updatePrivateLinkSettings({
      slug: link.slug,
      isClosed: !link.isClosed,
      ownerHandle: account.isAuthenticated ? account.username : null,
    });
    await onRefresh();
  };

  const handleDelete = async (slug: string) => {
    await deletePrivateLink({
      slug,
      ownerHandle: account.isAuthenticated ? account.username : null,
    });
    setConfirmDeleteSlug(null);
    await onRefresh();
  };

  const filteredLinks = useMemo(() => {
    const q = vaultSearch.trim().toLowerCase();
    return links.filter((link) => {
      if (vaultFilter !== 'all' && link.moduleType !== vaultFilter) return false;
      if (!q) return true;
      return (
        link.slug.toLowerCase().includes(q) ||
        link.title.toLowerCase().includes(q) ||
        link.prompt.toLowerCase().includes(q)
      );
    });
  }, [links, vaultFilter, vaultSearch]);

  const previewSlug = useCustomSlug
    ? sanitizeSlugClient(customSlug) || 'slug-anda'
    : 'k8m4p2x9';

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Page Header */}
      <div className="max-w-3xl space-y-2">
        <p className="font-mono text-xs text-blue-600 dark:text-blue-400">
          menfess.vz.gay/q/ · /m/ · /c/ · /k/
        </p>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          {lang === 'id'
            ? 'Tautan Privat VZ Menfess — Buat & Bagikan 1 per 1'
            : 'VZ Menfess Private Links — Create & Share 1 by 1'}
        </h1>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          {lang === 'id'
            ? 'Buat tautan khusus untuk tiap fitur dengan huruf awalan berbeda sebelum slug. Identitas akun VZ SSO Anda tidak pernah tampil di tautan yang dibagikan.'
            : 'Create standalone private links for each feature with its own letter prefix before the slug. Your VZ SSO account identity never appears on shared links.'}
        </p>
      </div>

      {/* Created Link Share Sheet */}
      {createdResult && (
        <div className="rounded-xl bg-white dark:bg-[#13161C] border border-blue-300 dark:border-blue-500/40 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-blue-700 dark:text-blue-300">
                <Sparkles className="w-4 h-4" />
                <span>
                  {lang === 'id'
                    ? 'Tautan privat siap dibagikan!'
                    : 'Your private link is ready to share!'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {lang === 'id'
                  ? 'Identitas pembuat disembunyikan sepenuhnya. Simpan Kode Pengelola Rahasia di bawah bila Anda ingin membuka manajemen dari perangkat lain.'
                  : 'Creator identity is completely hidden. Save the Secret Manage Key below if you want to manage this link from another device.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreatedResult(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
            >
              {lang === 'id' ? 'Tutup' : 'Dismiss'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Public Share URL */}
            <div className="p-3.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#242A37] space-y-2">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {lang === 'id' ? 'Alamat Tautan untuk Dibagikan' : 'Shareable Link Address'}
              </div>
              <div className="font-mono text-xs sm:text-sm text-slate-900 dark:text-white break-all">
                {buildPrivateUrl(createdResult.link.moduleType, createdResult.link.slug)}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      'created-url',
                      buildPrivateUrl(createdResult.link.moduleType, createdResult.link.slug)
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  {copiedId === 'created-url' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedId === 'created-url'
                      ? lang === 'id'
                        ? 'Tersalin'
                        : 'Copied'
                      : lang === 'id'
                        ? 'Salin Tautan'
                        : 'Copy Link'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(
                      buildPrivatePath(createdResult.link.moduleType, createdResult.link.slug)
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 cursor-pointer whitespace-nowrap"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Buka & Kelola' : 'Open & Manage'}</span>
                </button>
                <a
                  href="https://links.vz.gay"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 whitespace-nowrap"
                >
                  <span>VZ Links</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Secret Manage Key */}
            <div className="p-3.5 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#242A37] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {lang === 'id' ? 'Kode Pengelola Rahasia' : 'Secret Manage Key'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowCreatedKey((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                >
                  {showCreatedKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showCreatedKey ? (lang === 'id' ? 'Sembunyikan' : 'Hide') : (lang === 'id' ? 'Lihat' : 'Show')}</span>
                </button>
              </div>
              <div className="font-mono text-xs sm:text-sm text-slate-900 dark:text-white break-all">
                {showCreatedKey ? createdResult.manageKey : '••••••••••••••••••••••••••••'}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleCopy('created-key', createdResult.manageKey)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 cursor-pointer whitespace-nowrap"
                >
                  {copiedId === 'created-key' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <KeyRound className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedId === 'created-key'
                      ? lang === 'id'
                        ? 'Kode Tersalin'
                        : 'Key Copied'
                      : lang === 'id'
                        ? 'Salin Kode Rahasia'
                        : 'Copy Secret Key'}
                  </span>
                </button>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {account.isAuthenticated
                    ? lang === 'id'
                      ? 'Juga tersinkron tersembunyi ke VZ SSO Anda.'
                      : 'Also privately synced to your VZ SSO.'
                    : lang === 'id'
                      ? 'Tersimpan otomatis di brankas peramban ini.'
                      : 'Auto-saved in this browser vault.'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: 1-by-1 Private Link Creator */}
        <form
          onSubmit={handleCreate}
          className="lg:col-span-6 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6 space-y-5"
        >
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              {lang === 'id' ? 'Buat Tautan Privat Baru' : 'Create a New Private Link'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lang === 'id'
                ? 'Pilih 1 fitur di bawah ini; awalan huruf pada tautan otomatis menyesuaikan jenisnya.'
                : 'Choose 1 feature below; the letter prefix in the URL automatically adapts to its type.'}
            </p>
          </div>

          {/* 4 Module Choices with Distinct Prefixes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {MODULE_OPTIONS.map((opt) => {
              const Icon = getModuleIcon(opt.id);
              const selected = moduleType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectModule(opt.id)}
                  className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                    selected
                      ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-500/12'
                      : 'border-slate-200 dark:border-[#242A37] bg-[#FAFAFA] dark:bg-[#0E1117] hover:border-slate-300 dark:hover:border-[#323A4B]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        selected
                          ? 'text-blue-600 dark:text-blue-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    />
                    <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400">
                      {opt.prefix}$slug
                    </span>
                  </div>
                  <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">
                    {lang === 'id' ? opt.nameId : opt.nameEn}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    {lang === 'id' ? opt.descId : opt.descEn}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Title & Prompt */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'Judul Halaman Tautan' : 'Link Page Title'}
              </label>
              <input
                type="text"
                maxLength={90}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  lang === 'id'
                    ? activeModuleMeta.defaultTitleId
                    : activeModuleMeta.defaultTitleEn
                }
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'Prompt / Ajakan Pembuka' : 'Opening Prompt / Instructions'}
              </label>
              <textarea
                rows={2}
                maxLength={320}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder={
                  lang === 'id'
                    ? activeModuleMeta.defaultPromptId
                    : activeModuleMeta.defaultPromptEn
                }
                className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id'
                  ? 'Alias Netral Pemilik (tanpa username SSO)'
                  : 'Neutral Owner Alias (never shows SSO username)'}
              </label>
              <input
                type="text"
                maxLength={32}
                value={displayAlias}
                onChange={(e) => setDisplayAlias(e.target.value)}
                placeholder="Pemilik Link"
                className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'id'
                  ? 'Hanya label ini yang tampil saat Anda membalas di halaman tautan. Akun VZ SSO Anda tetap tersembunyi total.'
                  : 'Only this neutral label appears when you reply. Your VZ SSO account remains completely hidden.'}
              </p>
            </div>
          </div>

          {/* Slug Mode (Auto Random vs Optional Custom) */}
          <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-[#1E232D]">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {lang === 'id' ? 'Alamat Tautan' : 'Link Address'}
              </label>
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#181C26] border border-slate-200/80 dark:border-[#242A37]">
                <button
                  type="button"
                  onClick={() => setUseCustomSlug(false)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    !useCustomSlug
                      ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'id' ? 'Acak Otomatis' : 'Auto Random'}
                </button>
                <button
                  type="button"
                  onClick={() => setUseCustomSlug(true)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    useCustomSlug
                      ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'id' ? 'Slug Kustom' : 'Custom Slug'}
                </button>
              </div>
            </div>

            {useCustomSlug ? (
              <div className="flex items-center rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] overflow-hidden focus-within:border-blue-600">
                <span className="px-3 py-2 text-xs font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-[#171B24] border-r border-slate-200 dark:border-[#252A36] whitespace-nowrap">
                  menfess.vz.gay/{activePrefix}/
                </span>
                <input
                  type="text"
                  maxLength={36}
                  value={customSlug}
                  onChange={(e) => setCustomSlug(e.target.value)}
                  placeholder="cerita-malam"
                  className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-transparent text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
            ) : (
              <div className="px-3 py-2 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#242A37] font-mono text-xs text-slate-600 dark:text-slate-300">
                https://menfess.vz.gay/
                <span className="text-blue-600 dark:text-blue-400 font-semibold">
                  {activePrefix}
                </span>
                /{previewSlug}{' '}
                <span className="text-slate-400 dark:text-slate-500">
                  ({lang === 'id' ? 'dibuat acak saat disimpan' : 'randomized on create'})
                </span>
              </div>
            )}
          </div>

          {/* Configurable Sharing Visibility */}
          <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-[#1E232D]">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
              {lang === 'id'
                ? 'Setelan Berbagi & Visibilitas Kiriman'
                : 'Sharing & Submission Visibility'}
            </label>
            <div className="grid grid-cols-1 gap-2">
              {(
                [
                  {
                    id: 'owner_only' as PrivateVisibility,
                    titleId: 'Hanya Pemilik',
                    titleEn: 'Owner Only',
                    descId: 'Pengunjung hanya mengirim pesan; semua kiriman masuk hanya terbaca oleh Anda.',
                    descEn: 'Visitors only submit messages; all incoming entries stay private to you.',
                  },
                  {
                    id: 'answered_public' as PrivateVisibility,
                    titleId: 'Terjawab / Disetujui Tampil',
                    titleEn: 'Answered / Approved Shown',
                    descId: 'Pesan masuk tersembunyi dulu hingga Anda balas atau setujui untuk tampil ke pemegang link.',
                    descEn: 'Incoming notes stay hidden until you reply or approve them for link holders.',
                  },
                  {
                    id: 'link_holders' as PrivateVisibility,
                    titleId: 'Semua Pemegang Link',
                    titleEn: 'All Link Holders',
                    descId: 'Semua kiriman langsung tampil untuk siapa saja yang memiliki tautan ini.',
                    descEn: 'All submissions are immediately visible to anyone holding this link.',
                  },
                ]
              ).map((v) => {
                const active = visibility === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setVisibility(v.id)}
                    className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-500/12'
                        : 'border-slate-200 dark:border-[#242A37] bg-[#FAFAFA] dark:bg-[#0E1117]'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      {lang === 'id' ? v.titleId : v.titleEn}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {lang === 'id' ? v.descId : v.descEn}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Expiration, Optional PIN & Chat Slow Mode */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-[#1E232D]">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'Masa Aktif Tautan' : 'Link Expiration'}
              </label>
              <select
                value={expiresIn}
                onChange={(e) => setExpiresIn(e.target.value as PrivateExpiryPreset)}
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
              >
                <option value="forever">
                  {lang === 'id' ? 'Aktif selamanya (tutup manual kapan saja)' : 'Forever (close manually anytime)'}
                </option>
                <option value="24h">{lang === 'id' ? 'Kedaluwarsa dalam 24 jam' : 'Expires in 24 hours'}</option>
                <option value="7d">{lang === 'id' ? 'Kedaluwarsa dalam 7 hari' : 'Expires in 7 days'}</option>
                <option value="30d">{lang === 'id' ? 'Kedaluwarsa dalam 30 hari' : 'Expires in 30 days'}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                {lang === 'id' ? 'PIN Akses Opsional (4–12 karakter)' : 'Optional Access PIN (4–12 chars)'}
              </label>
              <input
                type="password"
                maxLength={12}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder={lang === 'id' ? 'Kosongkan jika tanpa PIN' : 'Leave blank for no PIN'}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>

            {moduleType === 'chat' && (
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                  {lang === 'id' ? 'Jeda Kirim Obrolan (Slow-Mode)' : 'Chat Slow-Mode Cooldown'}
                </label>
                <select
                  value={slowModeSeconds}
                  onChange={(e) => setSlowModeSeconds(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
                >
                  <option value={0}>{lang === 'id' ? 'Tanpa jeda (0 detik)' : 'No cooldown (0s)'}</option>
                  <option value={3}>{lang === 'id' ? '3 detik per pesan' : '3 seconds per message'}</option>
                  <option value={5}>{lang === 'id' ? '5 detik per pesan' : '5 seconds per message'}</option>
                  <option value={10}>{lang === 'id' ? '10 detik per pesan' : '10 seconds per message'}</option>
                </select>
              </div>
            )}
          </div>

          {formError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          {/* Hidden SSO Sync Notice + Submit */}
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
              {account.isAuthenticated ? (
                <span>
                  {lang === 'id'
                    ? 'Sinkron tersembunyi ke VZ SSO aktif (identitas tidak tampil di link).'
                    : 'Hidden VZ SSO vault sync active (identity never shown on link).'}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={onOpenSsoModal}
                  className="text-left hover:text-blue-600 dark:hover:text-blue-400 underline underline-offset-4 cursor-pointer"
                >
                  {lang === 'id'
                    ? 'Opsional: Masuk VZ SSO untuk sinkron brankas lintas perangkat'
                    : 'Optional: Sign in VZ SSO to sync vault across devices'}
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>
                {creating
                  ? lang === 'id'
                    ? 'Membuat...'
                    : 'Creating...'
                  : lang === 'id'
                    ? 'Buat Tautan Privat'
                    : 'Create Private Link'}
              </span>
            </button>
          </div>
        </form>

        {/* Right: My Private Links Vault */}
        <div className="lg:col-span-6 space-y-4">
          <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {lang === 'id' ? 'Brankas Link Privat Saya' : 'My Private Links Vault'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {links.length}{' '}
                  {lang === 'id' ? 'tautan tersimpan' : 'saved links'}
                  {account.isAuthenticated
                    ? lang === 'id'
                      ? ' · Tersinkron tersembunyi (VZ SSO)'
                      : ' · Privately synced (VZ SSO)'
                    : lang === 'id'
                      ? ' · Brankas peramban lokal'
                      : ' · Local browser vault'}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setClaimOpen((prev) => !prev);
                  setClaimError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 cursor-pointer whitespace-nowrap"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{lang === 'id' ? 'Buka dengan Kode' : 'Unlock with Key'}</span>
              </button>
            </div>

            {/* Claim Existing Link by Manage Key */}
            {claimOpen && (
              <form
                onSubmit={handleClaimWithKey}
                className="p-4 rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#242A37] space-y-3"
              >
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {lang === 'id'
                    ? 'Impor Tautan dari Perangkat Lain dengan Kode Pengelola'
                    : 'Import Link from Another Device with Manage Key'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={claimInput}
                    onChange={(e) => setClaimInput(e.target.value)}
                    placeholder="menfess.vz.gay/q/slug atau slug"
                    className="px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  />
                  <input
                    type="password"
                    value={claimKey}
                    onChange={(e) => setClaimKey(e.target.value)}
                    placeholder="vzm_..."
                    className="px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  />
                </div>
                {claimError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{claimError}</p>
                )}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setClaimOpen(false)}
                    className="px-3 py-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer"
                  >
                    {lang === 'id' ? 'Batal' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={claimBusy}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer disabled:opacity-50"
                  >
                    {claimBusy
                      ? lang === 'id'
                        ? 'Memeriksa...'
                        : 'Checking...'
                      : lang === 'id'
                        ? 'Buka & Simpan ke Brankas'
                        : 'Unlock & Save to Vault'}
                  </button>
                </div>
              </form>
            )}

            {/* Filter & Search */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#171B24] border border-slate-200/80 dark:border-[#242A37] overflow-x-auto">
                {(
                  [
                    { id: 'all', label: lang === 'id' ? 'Semua' : 'All' },
                    { id: 'qa', label: '/q/' },
                    { id: 'menfess', label: '/m/' },
                    { id: 'chat', label: '/c/' },
                    { id: 'card_prompt', label: '/k/' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setVaultFilter(tab.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      vaultFilter === tab.id
                        ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={vaultSearch}
                  onChange={(e) => setVaultSearch(e.target.value)}
                  placeholder={lang === 'id' ? 'Cari slug atau judul...' : 'Search slug or title...'}
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#242A37] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>

            {/* Links List or Empty State */}
            {filteredLinks.length === 0 ? (
              <div className="py-10 px-4 text-center rounded-lg border border-dashed border-slate-200 dark:border-[#242A37] space-y-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {links.length === 0
                    ? lang === 'id'
                      ? 'Belum ada tautan privat yang dibuat'
                      : 'No private links created yet'
                    : lang === 'id'
                      ? 'Tidak ada tautan yang cocok dengan filter'
                      : 'No links match your filter'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                  {lang === 'id'
                    ? 'Pilih salah satu dari 4 modul di panel kiri untuk membuat tautan /q/, /m/, /c/, atau /k/ pertama Anda.'
                    : 'Choose any of the 4 modules on the left to create your first /q/, /m/, /c/, or /k/ link.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-[#232732]">
                {filteredLinks.map((link) => {
                  const fullUrl = buildPrivateUrl(link.moduleType, link.slug);
                  const path = buildPrivatePath(link.moduleType, link.slug);
                  const savedKey = getVaultManageKey(link.slug);
                  const statusLabel = link.isClosed
                    ? lang === 'id'
                      ? 'Ditutup'
                      : 'Closed'
                    : link.isExpired
                      ? lang === 'id'
                        ? 'Kedaluwarsa'
                        : 'Expired'
                      : lang === 'id'
                        ? 'Aktif'
                        : 'Active';

                  return (
                    <div key={link.slug} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <button
                            type="button"
                            onClick={() => onNavigate(path)}
                            className="text-left font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer block truncate max-w-full"
                          >
                            {link.title}
                          </button>
                          <div className="font-mono text-xs text-blue-600 dark:text-blue-400 truncate">
                            menfess.vz.gay{path}
                          </div>
                          {/* Clean unboxed metadata */}
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span>{getModuleShortLabel(link.moduleType, lang)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{getVisibilityLabel(link.visibility, lang)}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                link.isClosed || link.isExpired
                                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                                  : 'text-emerald-700 dark:text-emerald-400 font-medium'
                              }
                            >
                              {statusLabel}
                            </span>
                            {link.hasPin && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>PIN</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {link.itemCount ?? 0} {lang === 'id' ? 'kiriman' : 'items'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {formatRelativeTime(link.createdAt, lang)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Row Actions */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigate(path)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>{lang === 'id' ? 'Buka & Kelola' : 'Open & Manage'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopy(`url-${link.slug}`, fullUrl)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 cursor-pointer whitespace-nowrap"
                        >
                          {copiedId === `url-${link.slug}` ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {copiedId === `url-${link.slug}`
                              ? lang === 'id'
                                ? 'Tersalin'
                                : 'Copied'
                              : lang === 'id'
                                ? 'Salin Link'
                                : 'Copy Link'}
                          </span>
                        </button>

                        {savedKey && (
                          <button
                            type="button"
                            onClick={() => handleCopy(`key-${link.slug}`, savedKey)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 cursor-pointer whitespace-nowrap"
                          >
                            {copiedId === `key-${link.slug}` ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <KeyRound className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {copiedId === `key-${link.slug}`
                                ? lang === 'id'
                                  ? 'Kode Tersalin'
                                  : 'Key Copied'
                                : lang === 'id'
                                  ? 'Salin Kode'
                                  : 'Copy Key'}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleToggleClosed(link)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-amber-500/60 cursor-pointer whitespace-nowrap"
                        >
                          {link.isClosed ? (
                            <Unlock className="w-3.5 h-3.5" />
                          ) : (
                            <Lock className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {link.isClosed
                              ? lang === 'id'
                                ? 'Buka Kembali'
                                : 'Reopen'
                              : lang === 'id'
                                ? 'Tutup Link'
                                : 'Close Link'}
                          </span>
                        </button>

                        {confirmDeleteSlug === link.slug ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDelete(link.slug)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              {lang === 'id' ? 'Ya, Hapus' : 'Yes, Delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSlug(null)}
                              className="px-2 py-1.5 text-xs text-slate-500 cursor-pointer"
                            >
                              {lang === 'id' ? 'Batal' : 'Cancel'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSlug(link.slug)}
                            aria-label={lang === 'id' ? 'Hapus tautan' : 'Delete link'}
                            className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
