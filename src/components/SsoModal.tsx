import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { MENFESS_COPY } from '../data/menfessI18n';
import { sanitizeHandleInput } from '../lib/moderation';
import type { Language, VzSsoAccount } from '../types/menfess';

interface SsoModalProps {
  open: boolean;
  lang: Language;
  account: VzSsoAccount;
  isLoading: boolean;
  authError: string | null;
  onClose: () => void;
  onLoginAuth0: () => Promise<void>;
  onSignupAuth0: () => Promise<void>;
  onLogoutAuth0: () => void;
  onResetSession: () => void;
  onUpdateHandle: (
    handle: string,
    displayName?: string
  ) => Promise<
    { ok: true; handle: string; previousHandle: string } | { ok: false; error: string }
  >;
  onHandleRenamed?: (previousHandle: string, nextHandle: string) => void;
  onOpenMyInbox: (username: string) => void;
}

export function SsoModal({
  open,
  lang,
  account,
  isLoading,
  authError,
  onClose,
  onLoginAuth0,
  onSignupAuth0,
  onLogoutAuth0,
  onResetSession,
  onUpdateHandle,
  onHandleRenamed,
  onOpenMyInbox,
}: SsoModalProps) {
  const [editingProfile, setEditingProfile] = useState(false);
  const [handleInput, setHandleInput] = useState(account.username || '');
  const [displayNameInput, setDisplayNameInput] = useState(account.displayName || '');
  const [saving, setSaving] = useState(false);
  const [redirecting, setRedirecting] = useState<'login' | 'signup' | null>(null);
  const [error, setError] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  const t = MENFESS_COPY[lang].sso;

  useEffect(() => {
    if (!open) return;
    setHandleInput(account.username || '');
    setDisplayNameInput(account.displayName || '');
    setEditingProfile(false);
    setError('');
    setSavedNotice(false);
    setRedirecting(null);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, account.username, account.displayName, onClose]);

  // 8-second anti-hang watchdog so users are never trapped on an infinite verification spinner
  useEffect(() => {
    if (!open || !isLoading) {
      setLoadingTimedOut(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setLoadingTimedOut(true);
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [open, isLoading]);

  if (!open) return null;

  const formatAuthError = (rawMessage: string): string => {
    const lower = rawMessage.toLowerCase();
    if (
      lower.includes('failed to fetch') ||
      lower.includes('network') ||
      lower.includes('cors') ||
      lower.includes('origin')
    ) {
      return lang === 'id'
        ? 'Pertukaran token dengan accounts.vz.gay ditolak browser/CORS. Pastikan https://menfess.vz.gay sudah ditambahkan di Allowed Web Origins dashboard Auth0, lalu coba lagi.'
        : 'Token exchange with accounts.vz.gay was blocked by browser/CORS. Ensure https://menfess.vz.gay is added to Allowed Web Origins in Auth0, then try again.';
    }
    if (lower.includes('timeout')) {
      return lang === 'id'
        ? 'Verifikasi sesi accounts.vz.gay melewati batas waktu. Klik "Reset Sesi Lokal" lalu masuk kembali.'
        : 'Session verification with accounts.vz.gay timed out. Click "Reset Local Session" and sign in again.';
    }
    if (lower.includes('invalid state') || lower.includes('transaction')) {
      return lang === 'id'
        ? 'Sesi callback Auth0 kedaluwarsa atau sudah dipakai. Klik "Masuk VZ SSO" untuk memulai sesi baru.'
        : 'The Auth0 callback state expired or was already used. Click "Sign In with SSO" to start a fresh login.';
    }
    return rawMessage;
  };

  const handleLogin = async () => {
    setError('');
    setRedirecting('login');
    try {
      await onLoginAuth0();
    } catch (err) {
      setRedirecting(null);
      setError(
        err instanceof Error
          ? err.message
          : lang === 'id'
            ? 'Gagal memulai sesi masuk Auth0.'
            : 'Failed to start Auth0 login session.'
      );
    }
  };

  const handleSignup = async () => {
    setError('');
    setRedirecting('signup');
    try {
      await onSignupAuth0();
    } catch (err) {
      setRedirecting(null);
      setError(
        err instanceof Error
          ? err.message
          : lang === 'id'
            ? 'Gagal membuka pendaftaran Auth0.'
            : 'Failed to open Auth0 signup.'
      );
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSavedNotice(false);
    const clean = sanitizeHandleInput(handleInput);
    if (clean.length < 2) {
      setError(
        lang === 'id'
          ? 'Handle minimal 2 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).'
          : 'Handle must be at least 2 characters (letters, numbers, dot, underscore, or dash).'
      );
      return;
    }

    setSaving(true);
    const res = await onUpdateHandle(clean, displayNameInput);
    setSaving(false);

    if (!res.ok) {
      const code = res.error;
      if (code === 'HANDLE_TAKEN') {
        setError(
          lang === 'id'
            ? `Handle @${clean} sudah dipakai akun VZ Menfess lain.`
            : `Handle @${clean} is already claimed by another VZ Menfess account.`
        );
      } else if (code === 'RESERVED_HANDLE') {
        setError(
          lang === 'id'
            ? `Handle @${clean} dicadangkan oleh sistem.`
            : `Handle @${clean} is reserved by the system.`
        );
      } else if (code === 'INVALID_HANDLE') {
        setError(
          lang === 'id'
            ? 'Format handle tidak valid. Gunakan 2–32 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).'
            : 'Invalid handle format. Use 2–32 characters (letters, numbers, dot, underscore, or dash).'
        );
      } else if (code === 'AUTH_REQUIRED') {
        setError(
          lang === 'id'
            ? 'Sesi token login perlu diperbarui. Silakan keluar lalu masuk kembali melalui VZ SSO.'
            : 'Your login token needs to be refreshed. Please sign out and sign in again with VZ SSO.'
        );
      } else if (code === 'RATE_LIMITED') {
        setError(
          lang === 'id'
            ? 'Terlalu banyak perubahan profil. Coba lagi beberapa menit lagi.'
            : 'Too many profile updates. Please try again in a few minutes.'
        );
      } else {
        setError(
          lang === 'id'
            ? `Gagal menyimpan perubahan handle (${code}). Coba lagi sesaat lagi.`
            : `Failed to save handle update (${code}). Please try again shortly.`
        );
      }
      return;
    }

    if (onHandleRenamed && res.previousHandle !== res.handle) {
      onHandleRenamed(res.previousHandle, res.handle);
    }
    setEditingProfile(false);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.title}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] shadow-2xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-xs text-blue-600 dark:text-blue-400">
              accounts.vz.gay · Auth0 SSO
            </p>
            <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
              {t.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'id' ? 'Tutup' : 'Close'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-[#262B38] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {t.subtitle}
        </p>

        {isLoading && !loadingTimedOut ? (
          <div className="py-6 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
            <Loader2 className="w-5 h-5 animate-spin text-blue-600 dark:text-blue-400" />
            <span className="text-xs font-mono">
              {lang === 'id'
                ? 'Memverifikasi sesi accounts.vz.gay...'
                : 'Verifying accounts.vz.gay session...'}
            </span>
          </div>
        ) : account.isAuthenticated ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {account.picture ? (
                    <img
                      src={account.picture}
                      alt={account.username}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-[#262B38] shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 flex items-center justify-center shrink-0">
                      <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white truncate">
                      <span className="font-mono truncate">@{account.username}</span>
                    </div>
                    {account.email && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {account.email}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingProfile((prev) => !prev);
                    setError('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500 transition-colors cursor-pointer shrink-0"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{lang === 'id' ? 'Ubah @' : 'Edit @'}</span>
                </button>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {t.activeHint}
              </p>
              {savedNotice && (
                <p className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'id' ? 'Handle berhasil diperbarui.' : 'Handle updated successfully.'}
                  </span>
                </p>
              )}
            </div>

            {editingProfile && (
              <form
                onSubmit={handleSaveProfile}
                className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] space-y-3"
              >
                <div>
                  <label
                    htmlFor="vz-sso-handle-edit"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    {t.usernameLabel}
                  </label>
                  <div className="mt-1 flex items-center rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] focus-within:border-blue-600">
                    <span className="pl-3 font-mono text-sm text-slate-400">@</span>
                    <input
                      id="vz-sso-handle-edit"
                      type="text"
                      required
                      maxLength={32}
                      value={handleInput}
                      onChange={(e) => setHandleInput(e.target.value)}
                      placeholder={t.usernamePlaceholder}
                      className="w-full px-2 py-2 bg-transparent text-sm font-mono text-slate-900 dark:text-white focus:outline-none"
                    />
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {t.handleScopeNote}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="vz-sso-displayname-edit"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    {t.displayNameLabel}
                  </label>
                  <input
                    id="vz-sso-displayname-edit"
                    type="text"
                    maxLength={48}
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    placeholder={t.displayNamePlaceholder}
                    className="mt-1 w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#13161C] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  />
                </div>

                {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingProfile(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                  >
                    {lang === 'id' ? 'Batal' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-60 cursor-pointer"
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{lang === 'id' ? 'Simpan Handle' : 'Save Handle'}</span>
                  </button>
                </div>
              </form>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  onOpenMyInbox(account.username);
                  onClose();
                }}
                className="flex-1 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                {lang === 'id' ? `Buka /@${account.username}` : `Open /@${account.username}`}
              </button>
              <button
                type="button"
                onClick={() => {
                  onLogoutAuth0();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs sm:text-sm font-medium text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LogOut className="w-4 h-4" />
                <span>{t.signOutBtn}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] space-y-1.5">
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {lang === 'id'
                  ? 'Autentikasi Terverifikasi Ekosistem VZ'
                  : 'Verified VZ Ecosystem Authentication'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {lang === 'id'
                  ? 'Masuk dengan akun SSO resmi di accounts.vz.gay untuk mengamankan kotak masuk /@username, brankas link privat, serta kepemilikan custom trigger (!word / word!).'
                  : 'Sign in with your official accounts.vz.gay SSO account to secure your /@username inbox, private link vault, and custom trigger (!word / word!) ownership.'}
              </p>
            </div>

            {(loadingTimedOut || authError || error) && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60 space-y-2">
                <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {error
                      ? formatAuthError(error)
                      : authError
                        ? formatAuthError(authError)
                        : lang === 'id'
                          ? 'Verifikasi sesi accounts.vz.gay terlalu lama. Pastikan https://menfess.vz.gay terdaftar di Allowed Web Origins Auth0, atau reset sesi lokal lalu masuk lagi.'
                          : 'Session verification with accounts.vz.gay took too long. Ensure https://menfess.vz.gay is listed in Auth0 Allowed Web Origins, or reset local session and sign in again.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onResetSession}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 underline underline-offset-2 hover:opacity-80 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Reset Sesi Lokal' : 'Reset Local Session'}</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={redirecting !== null}
                onClick={() => void handleLogin()}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
              >
                {redirecting === 'login' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                <span>{lang === 'id' ? 'Masuk VZ SSO' : 'Sign In with SSO'}</span>
              </button>

              <button
                type="button"
                disabled={redirecting !== null}
                onClick={() => void handleSignup()}
                className="inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-slate-900 dark:text-white bg-slate-100 hover:bg-slate-200 dark:bg-[#1B202C] dark:hover:bg-[#232939] border border-slate-200 dark:border-[#2C3344] rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
              >
                {redirecting === 'signup' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>{lang === 'id' ? 'Daftar Akun' : 'Create Account'}</span>
              </button>
            </div>
          </div>
        )}

        <div className="pt-4 border-t border-slate-200 dark:border-[#232732] flex items-center justify-between gap-2 text-xs">
          <a
            href="https://myaccount.vz.gay"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-medium text-blue-600 dark:text-blue-400 hover:underline"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{t.officialBtn}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
          <span className="font-mono text-slate-400">accounts.vz.gay</span>
        </div>
      </div>
    </div>
  );
}
