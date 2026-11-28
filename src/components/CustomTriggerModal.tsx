import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Globe,
  Hash,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  checkTriggerAvailability,
  createCustomTrigger,
  deleteCustomTrigger,
  formatTriggerDisplay,
  parseSharedHandlesInput,
  stripTriggerBangs,
  updateCustomTrigger,
} from '../lib/customTriggerStore';
import type {
  CustomTrigger,
  Language,
  TriggerBangPosition,
  TriggerUsageScope,
  VzSsoAccount,
} from '../types/menfess';

interface CustomTriggerModalProps {
  open: boolean;
  lang: Language;
  account: VzSsoAccount;
  triggers: CustomTrigger[];
  onClose: () => void;
  onOpenSsoModal: () => void;
  onSelectTrigger: (displayTag: string) => void;
  onRefreshTriggers: () => Promise<void>;
}

function getScopeLabel(scope: TriggerUsageScope, lang: Language): string {
  if (scope === 'private') return lang === 'id' ? 'Hanya Saya' : 'Only Me';
  if (scope === 'shared') return lang === 'id' ? 'Berbagi ke @username' : 'Shared with @username';
  return lang === 'id' ? 'Publik (Semua Orang)' : 'Public (Anyone)';
}

function getAvailabilityText(reason: string, lang: Language): string {
  switch (reason) {
    case 'AVAILABLE':
      return lang === 'id'
        ? 'Tersedia untuk diklaim!'
        : 'Available to reserve!';
    case 'TAKEN':
    case 'TRIGGER_TAKEN':
      return lang === 'id'
        ? 'Sudah dipakai akun lain (kata dasar telah direservasi).'
        : 'Already taken by another account (base word is reserved).';
    case 'BUILTIN_RESERVED':
      return lang === 'id'
        ? 'Kata ini termasuk tag bawaan sistem (fess!, tanya!, curhat!, dll.).'
        : 'This word is a built-in default trigger.';
    case 'SYSTEM_RESERVED':
      return lang === 'id'
        ? 'Kata ini dicadangkan oleh sistem ekosistem vz.gay.'
        : 'This word is reserved by the vz.gay system.';
    case 'INVALID_LENGTH':
      return lang === 'id'
        ? 'Panjang kata dasar wajib 3–63 karakter.'
        : 'Base word must be 3–63 characters long.';
    case 'INVALID_CHARS':
      return lang === 'id'
        ? 'Gunakan huruf kecil, angka, tanda hubung (-), atau garis bawah (_).'
        : 'Use lowercase letters, numbers, hyphens (-), or underscores (_).';
    case 'SAFETY_POLICY_VIOLATION':
      return lang === 'id'
        ? 'Kata ditolak oleh filter keselamatan komunitas.'
        : 'Word blocked by community safety filter.';
    default:
      return lang === 'id' ? 'Format kata tidak valid.' : 'Invalid word format.';
  }
}

export function CustomTriggerModal({
  open,
  lang,
  account,
  triggers,
  onClose,
  onOpenSsoModal,
  onSelectTrigger,
  onRefreshTriggers,
}: CustomTriggerModalProps) {
  const [wordInput, setWordInput] = useState('');
  const [bangPosition, setBangPosition] = useState<TriggerBangPosition>('suffix');
  const [usageScope, setUsageScope] = useState<TriggerUsageScope>('private');
  const [sharedInput, setSharedInput] = useState('');

  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState<{
    available: boolean;
    reason: string;
    canonicalWord: string | null;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');

  // Inline edit state for owned triggers
  const [editingWord, setEditingWord] = useState<string | null>(null);
  const [editBang, setEditBang] = useState<TriggerBangPosition>('suffix');
  const [editScope, setEditScope] = useState<TriggerUsageScope>('private');
  const [editSharedInput, setEditSharedInput] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [confirmDeleteWord, setConfirmDeleteWord] = useState<string | null>(null);

  const canonicalPreview = useMemo(() => stripTriggerBangs(wordInput), [wordInput]);
  const parsedSharedPreview = useMemo(
    () => parseSharedHandlesInput(sharedInput, account.isAuthenticated ? account.username : null),
    [sharedInput, account.isAuthenticated, account.username]
  );

  const ownedTriggers = useMemo(() => {
    if (!account.isAuthenticated) return [];
    const me = account.username.toLowerCase();
    return triggers.filter((t) => t.ownerHandle.toLowerCase() === me);
  }, [triggers, account.isAuthenticated, account.username]);

  const sharedWithMeTriggers = useMemo(() => {
    if (!account.isAuthenticated) return [];
    const me = account.username.toLowerCase();
    return triggers.filter(
      (t) =>
        t.ownerHandle.toLowerCase() !== me &&
        t.usageScope === 'shared' &&
        t.sharedHandles.some((h) => h.toLowerCase() === me)
    );
  }, [triggers, account.isAuthenticated, account.username]);

  // Debounced live availability check
  useEffect(() => {
    if (!open || !account.isAuthenticated) return;
    if (!wordInput.trim()) {
      setAvailability(null);
      setChecking(false);
      return;
    }

    let cancelled = false;
    setChecking(true);
    const timer = window.setTimeout(async () => {
      const res = await checkTriggerAvailability(wordInput);
      if (!cancelled) {
        setAvailability(res);
        setChecking(false);
      }
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, wordInput, account.isAuthenticated]);

  // Auto-detect cosmetic ! position if user types !word or word!
  const handleWordChange = (val: string) => {
    setWordInput(val);
    setFormError('');
    const trimmed = val.trim();
    if (trimmed.startsWith('!') && !trimmed.endsWith('!')) {
      setBangPosition('prefix');
    } else if (trimmed.endsWith('!') && !trimmed.startsWith('!')) {
      setBangPosition('suffix');
    }
  };

  if (!open) return null;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!account.isAuthenticated || saving) return;
    setFormError('');
    setFormSuccess('');

    if (!availability?.available || !canonicalPreview) {
      setFormError(
        availability
          ? getAvailabilityText(availability.reason, lang)
          : lang === 'id'
            ? 'Masukkan kata dasar 3–63 karakter.'
            : 'Enter a 3–63 character base word.'
      );
      return;
    }

    if (usageScope === 'shared' && parsedSharedPreview.length === 0) {
      setFormError(
        lang === 'id'
          ? 'Masukkan minimal satu @username untuk mode berbagi.'
          : 'Enter at least one @username for shared mode.'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await createCustomTrigger({
        word: canonicalPreview,
        bangPosition,
        usageScope,
        sharedHandles: parsedSharedPreview,
        ownerHandle: account.username,
      });

      if (!res.ok) {
        setFormError(getAvailabilityText(res.error, lang));
        return;
      }

      setWordInput('');
      setSharedInput('');
      setAvailability(null);
      setFormSuccess(
        lang === 'id'
          ? `Trigger ${res.trigger.displayTag} berhasil diklaim!`
          : `Trigger ${res.trigger.displayTag} reserved!`
      );
      await onRefreshTriggers();
      onSelectTrigger(res.trigger.displayTag);
    } finally {
      setSaving(false);
    }
  };

  const startEditing = (trig: CustomTrigger) => {
    setEditingWord(trig.canonicalWord);
    setEditBang(trig.bangPosition);
    setEditScope(trig.usageScope);
    setEditSharedInput(trig.sharedHandles.map((h) => `@${h}`).join(', '));
    setConfirmDeleteWord(null);
  };

  const handleSaveEdit = async (canonicalWord: string) => {
    if (!account.isAuthenticated || editSaving) return;
    setEditSaving(true);
    try {
      const handles = parseSharedHandlesInput(editSharedInput, account.username);
      const res = await updateCustomTrigger({
        canonicalWord,
        bangPosition: editBang,
        usageScope: editScope,
        sharedHandles: handles,
        ownerHandle: account.username,
      });
      if (res.ok) {
        setEditingWord(null);
        await onRefreshTriggers();
      }
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (canonicalWord: string) => {
    if (!account.isAuthenticated) return;
    const res = await deleteCustomTrigger({
      canonicalWord,
      ownerHandle: account.username,
    });
    if (res.ok) {
      setConfirmDeleteWord(null);
      await onRefreshTriggers();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="custom-trigger-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 px-5 py-4 bg-white/95 dark:bg-[#13161C]/95 backdrop-blur-xs border-b border-slate-200 dark:border-[#232732]">
          <div>
            <h2
              id="custom-trigger-modal-title"
              className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white"
            >
              {lang === 'id' ? 'Manajer Trigger Kustom (!kata / kata!)' : 'Custom Trigger Manager (!word / word!)'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lang === 'id'
                ? 'Klaim kata unik (3–63 karakter) khusus akun VZ SSO. Posisi tanda seru hanya kosmetik.'
                : 'Reserve unique words (3–63 chars) with VZ SSO. Exclamation placement is cosmetic only.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'id' ? 'Tutup' : 'Close'}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#1D2230] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-6">
          {!account.isAuthenticated ? (
            <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] p-6 text-center space-y-4">
              <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400">
                <Hash className="w-5 h-5" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {lang === 'id' ? 'Masuk VZ SSO untuk Klaim Trigger' : 'Sign in with VZ SSO to Claim Triggers'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {lang === 'id'
                    ? 'Kata trigger kustom bersifat reservasi unik layaknya username. Masuk dengan akun VZ SSO agar Anda dapat mengklaim, membagikan ke @username tertentu, atau menjadikannya publik.'
                    : 'Custom trigger words use unique username-style reservation. Sign in with VZ SSO to claim your words, share with specific @usernames, or publish them for everyone.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSsoModal();
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg cursor-pointer"
              >
                <span>{lang === 'id' ? 'Masuk VZ SSO Sekarang' : 'Sign in with VZ SSO'}</span>
              </button>
            </div>
          ) : (
            <>
              {/* Claim New Trigger Form */}
              <form
                onSubmit={handleCreate}
                className="rounded-xl bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] p-4 sm:p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {lang === 'id' ? 'Klaim Kata Trigger Baru' : 'Reserve New Trigger Word'}
                  </h3>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                    @{account.username}
                  </span>
                </div>

                {/* Word Input + Bang Position Toggle */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-7 space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
                      <label htmlFor="custom-trigger-word-input" className="font-medium">
                        {lang === 'id' ? 'Kata Dasar (3–63 karakter)' : 'Base Word (3–63 chars)'}
                      </label>
                      <span className="font-mono tabular-nums text-[11px] text-slate-400">
                        {canonicalPreview.length} / 63
                      </span>
                    </div>
                    <input
                      id="custom-trigger-word-input"
                      type="text"
                      maxLength={65}
                      value={wordInput}
                      onChange={(e) => handleWordChange(e.target.value)}
                      placeholder={lang === 'id' ? 'misal: galbay, it-club, circle_26' : 'e.g. galbay, design_club'}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="sm:col-span-5 space-y-1">
                    <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      {lang === 'id' ? 'Posisi Tanda Seru (Kosmetik)' : 'Exclamation Style (Cosmetic)'}
                    </span>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#171B24] border border-slate-200 dark:border-[#252B39]">
                      <button
                        type="button"
                        onClick={() => setBangPosition('suffix')}
                        className={`py-1.5 px-2 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          bangPosition === 'suffix'
                            ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {canonicalPreview ? `${canonicalPreview.slice(0, 12)}!` : 'kata!'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setBangPosition('prefix')}
                        className={`py-1.5 px-2 text-xs font-mono font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          bangPosition === 'prefix'
                            ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {canonicalPreview ? `!${canonicalPreview.slice(0, 12)}` : '!kata'}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live Availability Status */}
                {wordInput.trim().length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5">
                      {checking ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-400" />
                          <span className="text-slate-500 dark:text-slate-400">
                            {lang === 'id' ? 'Memeriksa ketersediaan...' : 'Checking availability...'}
                          </span>
                        </>
                      ) : availability?.available ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="font-medium text-emerald-700 dark:text-emerald-400">
                            {getAvailabilityText(availability.reason, lang)}
                          </span>
                        </>
                      ) : availability ? (
                        <>
                          <AlertCircle className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                          <span className="font-medium text-rose-600 dark:text-rose-400">
                            {getAvailabilityText(availability.reason, lang)}
                          </span>
                        </>
                      ) : null}
                    </div>

                    {canonicalPreview.length >= 3 && (
                      <span className="font-mono text-slate-600 dark:text-slate-300">
                        {lang === 'id' ? 'Tampilan:' : 'Preview:'}{' '}
                        <strong className="text-blue-600 dark:text-blue-400">
                          {formatTriggerDisplay(canonicalPreview, bangPosition)}
                        </strong>
                      </span>
                    )}
                  </div>
                )}

                {/* Usage Permission Scope */}
                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    {lang === 'id' ? 'Izin Pemakaian Tag' : 'Who Can Use This Trigger'}
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'private',
                          icon: Lock,
                          title: lang === 'id' ? 'Hanya Saya' : 'Only Me',
                          desc:
                            lang === 'id'
                              ? 'Orang lain tidak bisa memakai tag ini'
                              : 'Locked exclusively to your account',
                        },
                        {
                          id: 'shared',
                          icon: Users,
                          title: lang === 'id' ? 'Berbagi ke @username' : 'Shared @username',
                          desc:
                            lang === 'id'
                              ? 'Anda + @username tertentu (lingkaran)'
                              : 'You + selected @usernames (circle)',
                        },
                        {
                          id: 'public',
                          icon: Globe,
                          title: lang === 'id' ? 'Publik' : 'Public',
                          desc:
                            lang === 'id'
                              ? 'Tampil di daftar tag semua orang'
                              : 'Listed publicly for everyone to use',
                        },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = usageScope === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setUsageScope(opt.id)}
                          aria-pressed={active}
                          className={`p-2.5 text-left rounded-lg border transition-colors cursor-pointer ${
                            active
                              ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                              : 'border-slate-200 dark:border-[#242A37] bg-white dark:bg-[#13161C] text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            <Icon className="w-3.5 h-3.5 shrink-0" />
                            <span>{opt.title}</span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
                            {opt.desc}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Shared Handles Input */}
                {usageScope === 'shared' && (
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      {lang === 'id'
                        ? 'Daftar @username yang Diizinkan (pisahkan dengan koma atau spasi)'
                        : 'Allowed @usernames (comma or space separated)'}
                    </label>
                    <input
                      type="text"
                      value={sharedInput}
                      onChange={(e) => setSharedInput(e.target.value)}
                      placeholder="@vzteam, @galbay, @teman1"
                      className="w-full px-3 py-2 text-xs sm:text-sm font-mono rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                    />
                    {parsedSharedPreview.length > 0 && (
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {lang === 'id' ? 'Anggota lingkaran:' : 'Circle members:'}{' '}
                        {parsedSharedPreview.map((h) => `@${h}`).join(' · ')}
                      </p>
                    )}
                  </div>
                )}

                {formError && (
                  <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {formError}
                  </p>
                )}

                {formSuccess && (
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {formSuccess}
                  </p>
                )}

                <div className="flex items-center justify-end">
                  <button
                    type="submit"
                    disabled={saving || checking || !availability?.available}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>
                      {saving
                        ? lang === 'id'
                          ? 'Menyimpan...'
                          : 'Saving...'
                        : lang === 'id'
                          ? 'Klaim & Simpan Trigger'
                          : 'Reserve Trigger'}
                    </span>
                  </button>
                </div>
              </form>

              {/* Owned Triggers List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {lang === 'id' ? 'Trigger Milik Saya' : 'My Reserved Triggers'}
                  </h3>
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    {ownedTriggers.length}
                  </span>
                </div>

                {ownedTriggers.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center border border-dashed border-slate-200 dark:border-[#232732] rounded-xl">
                    {lang === 'id'
                      ? 'Belum ada trigger kustom yang Anda klaim. Buat trigger pertama Anda di atas.'
                      : 'You have not reserved any custom triggers yet. Claim your first word above.'}
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-[#232732] rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C]">
                    {ownedTriggers.map((trig) => {
                      const isEditing = editingWord === trig.canonicalWord;
                      const isConfirmDelete = confirmDeleteWord === trig.canonicalWord;

                      return (
                        <div key={trig.canonicalWord} className="p-3.5 sm:p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                                {trig.displayTag}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                                <span>{getScopeLabel(trig.usageScope, lang)}</span>
                                {trig.usageScope === 'shared' && trig.sharedHandles.length > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">
                                      {trig.sharedHandles.map((h) => `@${h}`).join(', ')}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  onSelectTrigger(trig.displayTag);
                                  onClose();
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 rounded-md cursor-pointer whitespace-nowrap"
                              >
                                {lang === 'id' ? 'Pakai' : 'Use'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  isEditing ? setEditingWord(null) : startEditing(trig)
                                }
                                aria-label={lang === 'id' ? 'Ubah trigger' : 'Edit trigger'}
                                className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-md hover:bg-slate-100 dark:hover:bg-[#1D2230] cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {isConfirmDelete ? (
                                <button
                                  type="button"
                                  onClick={() => handleDelete(trig.canonicalWord)}
                                  className="px-2 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer whitespace-nowrap"
                                >
                                  {lang === 'id' ? 'Yakin Hapus' : 'Confirm'}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteWord(trig.canonicalWord)}
                                  aria-label={lang === 'id' ? 'Hapus trigger' : 'Delete trigger'}
                                  className="p-1.5 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 rounded-md hover:bg-slate-100 dark:hover:bg-[#1D2230] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Inline Editor */}
                          {isEditing && (
                            <div className="pt-3 border-t border-slate-100 dark:border-[#1E232D] space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                                    {lang === 'id' ? 'Posisi Tanda Seru' : 'Exclamation Style'}
                                  </span>
                                  <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0E1117]">
                                    <button
                                      type="button"
                                      onClick={() => setEditBang('suffix')}
                                      className={`py-1 px-2 text-xs font-mono rounded-md cursor-pointer ${
                                        editBang === 'suffix'
                                          ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                                          : 'text-slate-500'
                                      }`}
                                    >
                                      {trig.canonicalWord}!
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditBang('prefix')}
                                      className={`py-1 px-2 text-xs font-mono rounded-md cursor-pointer ${
                                        editBang === 'prefix'
                                          ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                                          : 'text-slate-500'
                                      }`}
                                    >
                                      !{trig.canonicalWord}
                                    </button>
                                  </div>
                                </div>

                                <div>
                                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                                    {lang === 'id' ? 'Izin Pakai' : 'Usage Permission'}
                                  </span>
                                  <select
                                    value={editScope}
                                    onChange={(e) =>
                                      setEditScope(e.target.value as TriggerUsageScope)
                                    }
                                    className="w-full px-2.5 py-1.5 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
                                  >
                                    <option value="private">
                                      {lang === 'id' ? 'Hanya Saya' : 'Only Me'}
                                    </option>
                                    <option value="shared">
                                      {lang === 'id' ? 'Berbagi ke @username' : 'Shared with @username'}
                                    </option>
                                    <option value="public">
                                      {lang === 'id' ? 'Publik (Semua Orang)' : 'Public (Anyone)'}
                                    </option>
                                  </select>
                                </div>
                              </div>

                              {editScope === 'shared' && (
                                <input
                                  type="text"
                                  value={editSharedInput}
                                  onChange={(e) => setEditSharedInput(e.target.value)}
                                  placeholder="@vzteam, @galbay"
                                  className="w-full px-3 py-1.5 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
                                />
                              )}

                              <div className="flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingWord(null)}
                                  className="px-3 py-1.5 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                  {lang === 'id' ? 'Batal' : 'Cancel'}
                                </button>
                                <button
                                  type="button"
                                  disabled={editSaving}
                                  onClick={() => handleSaveEdit(trig.canonicalWord)}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer disabled:opacity-50"
                                >
                                  {lang === 'id' ? 'Simpan Perubahan' : 'Save Changes'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Shared With Me Section */}
              {sharedWithMeTriggers.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {lang === 'id' ? 'Dibagikan ke Saya' : 'Shared With Me'}
                    </h3>
                    <span className="font-mono text-xs text-slate-400 tabular-nums">
                      {sharedWithMeTriggers.length}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-[#232732] rounded-xl border border-slate-200 dark:border-[#232732] bg-white dark:bg-[#13161C]">
                    {sharedWithMeTriggers.map((trig) => (
                      <div
                        key={trig.canonicalWord}
                        className="p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                            {trig.displayTag}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {lang === 'id' ? 'Dibagikan oleh' : 'Shared by'}{' '}
                            <span className="font-mono">@{trig.ownerHandle}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectTrigger(trig.displayTag);
                            onClose();
                          }}
                          className="px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 rounded-md cursor-pointer whitespace-nowrap"
                        >
                          {lang === 'id' ? 'Pakai' : 'Use'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
