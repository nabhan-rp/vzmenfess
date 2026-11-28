import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, LogOut, ShieldCheck, UserCheck, X } from 'lucide-react';
import { MENFESS_COPY } from '../data/menfessI18n';
import { sanitizeHandleInput } from '../lib/moderation';
import type { Language, VzSsoAccount } from '../types/menfess';

interface SsoModalProps {
  open: boolean;
  lang: Language;
  account: VzSsoAccount;
  onClose: () => void;
  onSignIn: (username: string, displayName?: string) => void;
  onSignOut: () => void;
  onOpenMyInbox: (username: string) => void;
}

export function SsoModal({
  open,
  lang,
  account,
  onClose,
  onSignIn,
  onSignOut,
  onOpenMyInbox,
}: SsoModalProps) {
  const [username, setUsername] = useState(account.username || '');
  const [displayName, setDisplayName] = useState(account.displayName || '');
  const [error, setError] = useState('');
  const t = MENFESS_COPY[lang].sso;

  useEffect(() => {
    if (!open) return;
    setUsername(account.username || '');
    setDisplayName(account.displayName || '');
    setError('');

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, account.username, account.displayName, onClose]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = sanitizeHandleInput(username);
    if (clean.length < 2) {
      setError(
        lang === 'id'
          ? 'Username minimal 2 karakter (huruf, angka, titik, garis bawah, atau tanda hubung).'
          : 'Username must be at least 2 characters (letters, numbers, dot, underscore, or dash).'
      );
      return;
    }
    onSignIn(clean, displayName);
    onClose();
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
        className="w-full max-w-md rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] shadow-2xl p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="font-mono text-xs text-blue-600 dark:text-blue-400">
              accounts.vz.gay · SSO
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

        {account.isAuthenticated ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="font-mono">@{account.username}</span>
                {account.displayName && account.displayName !== account.username && (
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    · {account.displayName}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {t.activeHint}
              </p>
            </div>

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
                  onSignOut();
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
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              {t.localHeading}
            </div>

            <div>
              <label
                htmlFor="vz-sso-username"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                {t.usernameLabel}
              </label>
              <div className="mt-1 flex items-center rounded-lg bg-white dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] focus-within:border-blue-600">
                <span className="pl-3 font-mono text-sm text-slate-400">@</span>
                <input
                  id="vz-sso-username"
                  type="text"
                  required
                  maxLength={32}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t.usernamePlaceholder}
                  className="w-full px-2 py-2.5 bg-transparent text-sm font-mono text-slate-900 dark:text-white focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="vz-sso-displayname"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                {t.displayNameLabel}
              </label>
              <input
                id="vz-sso-displayname"
                type="text"
                maxLength={48}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={t.displayNamePlaceholder}
                className="mt-1 w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>

            {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer"
            >
              {t.activateBtn}
            </button>
          </form>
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
