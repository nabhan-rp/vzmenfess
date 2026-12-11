import { useEffect, useState, type MouseEvent } from 'react';
import {
  ArrowUpRight,
  ChevronRight,
  Download,
  Globe,
  LayoutGrid,
  Menu,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import { MENFESS_COPY, VZ_ECOSYSTEM_LINKS } from '../data/menfessI18n';
import type { ParsedMenfessRoute } from '../hooks/useMenfessRouter';
import type { ThemePreference } from '../hooks/useTheme';
import type { Language, VzSsoAccount } from '../types/menfess';

interface MenfessTopBarProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  theme: ThemePreference;
  onChangeTheme: (theme: ThemePreference) => void;
  route: ParsedMenfessRoute;
  onNavigate: (to: string) => void;
  account: VzSsoAccount;
  onOpenSsoModal: () => void;
  showInstallAction: boolean;
  onInstallApp: () => void;
}

export function MenfessTopBar({
  lang,
  onChangeLang,
  theme,
  onChangeTheme,
  route,
  onNavigate,
  account,
  onOpenSsoModal,
  showInstallAction,
  onInstallApp,
}: MenfessTopBarProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const t = MENFESS_COPY[lang];

  useEffect(() => {
    setDrawerOpen(false);
  }, [route.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen]);

  const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    setDrawerOpen(false);
    onNavigate(path);
  };

  const navItems: {
    views: ParsedMenfessRoute['view'][];
    path: string;
    label: string;
  }[] = [
    { views: ['timeline'], path: '/', label: t.nav.timeline },
    { views: ['private_hub', 'private_link'], path: '/s', label: t.nav.privateLinks },
    { views: ['inbox'], path: '/inbox', label: t.nav.inbox },
    { views: ['rooms'], path: '/rooms', label: t.nav.rooms },
    { views: ['cards'], path: '/cards', label: t.nav.cards },
  ];

  const mobileNavItems = [
    ...navItems,
    { views: ['changelog'] as ParsedMenfessRoute['view'][], path: '/changelog', label: t.nav.changelog },
    { views: ['legal'] as ParsedMenfessRoute['view'][], path: '/legal/abuse', label: t.nav.legal },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 pt-[env(safe-area-inset-top)] border-b border-slate-200/80 dark:border-[#232732] bg-[#FAFAFA]/95 dark:bg-[#0B0D11]/95 backdrop-blur-md">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-[52px] md:h-14 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, '/')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm"
          >
            menfess.vz.gay
          </a>

          {/* Zone 2: 5 Concise Single-Line Text Nav Links */}
          <nav
            aria-label="Primary Navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            {navItems.map((item) => {
              const isActive = item.views.includes(route.view);
              return (
                <a
                  key={item.path}
                  href={item.path}
                  onClick={(e) => handleLinkClick(e, item.path)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`transition-colors duration-150 whitespace-nowrap shrink-0 underline-offset-8 ${
                    isActive
                      ? 'text-blue-600 dark:text-blue-400 underline font-semibold'
                      : 'hover:text-slate-900 dark:hover:text-white hover:underline'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: Account Controls + Direct Profile Link to myaccount.vz.gay (+ Mobile Menu) */}
          <div className="flex items-center gap-2 shrink-0">
            {account.isAuthenticated && (
              <a
                href="https://myaccount.vz.gay"
                target="_blank"
                rel="noopener noreferrer"
                title={
                  lang === 'id'
                    ? 'Profil Akun VZ di myaccount.vz.gay'
                    : 'VZ Account Profile at myaccount.vz.gay'
                }
                aria-label={
                  lang === 'id'
                    ? 'Buka Profil Akun VZ di myaccount.vz.gay'
                    : 'Open VZ Account Profile at myaccount.vz.gay'
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-[#141821] hover:bg-slate-100 dark:hover:bg-[#1D222F] border border-slate-200 dark:border-[#252A36] rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="hidden sm:inline">{lang === 'id' ? 'Profil' : 'Profile'}</span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-60 shrink-0" />
              </a>
            )}

            <button
              type="button"
              onClick={onOpenSsoModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0D11]"
            >
              {account.isAuthenticated ? (
                <>
                  <UserCheck className="w-3.5 h-3.5" />
                  <span className="font-mono max-w-[120px] truncate">@{account.username}</span>
                </>
              ) : (
                <span>{t.nav.signIn}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen((prev) => !prev)}
              aria-expanded={drawerOpen}
              aria-controls="menfess-mobile-drawer"
              aria-label={
                drawerOpen
                  ? lang === 'id'
                    ? 'Tutup menu navigasi'
                    : 'Close navigation menu'
                  : lang === 'id'
                    ? 'Buka menu navigasi'
                    : 'Open navigation menu'
              }
              className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-slate-200 dark:border-[#252A36] bg-white dark:bg-[#141821] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1D222F] transition-colors cursor-pointer shrink-0"
            >
              {drawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {drawerOpen && (
        <div
          id="menfess-mobile-drawer"
          role="dialog"
          aria-modal="true"
          aria-label={lang === 'id' ? 'Menu Navigasi Mobile' : 'Mobile Navigation Menu'}
          className="fixed inset-0 z-50 md:hidden flex justify-end bg-black/55 backdrop-blur-xs"
          onClick={() => setDrawerOpen(false)}
        >
          <div
            className="w-full max-w-[340px] h-[100dvh] overflow-y-auto bg-white dark:bg-[#101319] border-l border-slate-200 dark:border-[#232732] shadow-2xl flex flex-col justify-between p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#232732]">
                <div>
                  <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                    menfess.vz.gay
                  </span>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{t.kicker}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  aria-label={lang === 'id' ? 'Tutup menu' : 'Close menu'}
                  className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-[#252A36] text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-2.5">
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>{lang === 'id' ? 'Modul VZ Menfess' : 'VZ Menfess Modules'}</span>
                </div>
                <nav className="space-y-1">
                  {mobileNavItems.map((item) => {
                    const isActive = item.views.includes(route.view);
                    return (
                      <a
                        key={item.path}
                        href={item.path}
                        onClick={(e) => handleLinkClick(e, item.path)}
                        className={`flex items-center justify-between min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                          isActive
                            ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#181C26]'
                        }`}
                      >
                        <span>{item.label}</span>
                        <ChevronRight className="w-4 h-4 opacity-60" />
                      </a>
                    );
                  })}
                </nav>
              </div>

              {/* Ecosystem Switcher inside Mobile Drawer */}
              <div className="pt-4 border-t border-slate-200 dark:border-[#232732]">
                <div className="text-xs font-semibold text-slate-400 dark:text-slate-500 mb-2.5">
                  {t.controls.ecosystem}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {VZ_ECOSYSTEM_LINKS.slice(0, 8).map((svc) => (
                    <a
                      key={svc.domain}
                      href={svc.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-1 px-2.5 py-2 rounded-lg bg-slate-100 dark:bg-[#171B24] text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                    >
                      <span className="truncate">{svc.name}</span>
                      <ArrowUpRight className="w-3 h-3 shrink-0 opacity-60" />
                    </a>
                  ))}
                </div>
              </div>

              {/* Language & Theme */}
              <div className="pt-4 border-t border-slate-200 dark:border-[#232732] space-y-4">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-400 dark:text-slate-500 mb-2">
                    <Globe className="w-3.5 h-3.5" />
                    <span>{lang === 'id' ? 'Bahasa' : 'Language'}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#171B24] border border-slate-200/80 dark:border-[#242A38]">
                    <button
                      type="button"
                      onClick={() => onChangeLang('id')}
                      aria-pressed={lang === 'id'}
                      className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        lang === 'id'
                          ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Indonesia (ID)
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLang('en')}
                      aria-pressed={lang === 'en'}
                      className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                        lang === 'en'
                          ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      English (EN)
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-slate-400 dark:text-slate-500 mb-2">
                    {lang === 'id' ? 'Tema Tampilan' : 'Display Theme'}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#171B24] border border-slate-200/80 dark:border-[#242A38]">
                    <button
                      type="button"
                      onClick={() => onChangeTheme('system')}
                      aria-pressed={theme === 'system'}
                      className={`inline-flex items-center justify-center gap-1 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                        theme === 'system'
                          ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>{t.controls.themeSystem}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTheme('light')}
                      aria-pressed={theme === 'light'}
                      className={`inline-flex items-center justify-center gap-1 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                        theme === 'light'
                          ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Sun className="w-3.5 h-3.5" />
                      <span>{t.controls.themeLight}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeTheme('dark')}
                      aria-pressed={theme === 'dark'}
                      className={`inline-flex items-center justify-center gap-1 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                        theme === 'dark'
                          ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Moon className="w-3.5 h-3.5" />
                      <span>{t.controls.themeDark}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-200 dark:border-[#232732] space-y-2.5">
              {showInstallAction && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onInstallApp();
                  }}
                  className="w-full min-h-[44px] py-2.5 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-500/15 hover:bg-blue-100 dark:hover:bg-blue-500/25 border border-blue-200 dark:border-blue-500/35 rounded-xl transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'id' ? 'Pasang Aplikasi (PWA)' : 'Install App (PWA)'}
                  </span>
                </button>
              )}

              <a
                href="https://myaccount.vz.gay"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setDrawerOpen(false)}
                className="w-full min-h-[44px] py-2.5 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-slate-900 dark:text-white bg-slate-100 dark:bg-[#1A202D] hover:bg-slate-200 dark:hover:bg-[#232A3A] border border-slate-200 dark:border-[#2B3345] rounded-xl transition-colors"
              >
                <UserCheck className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>
                  {lang === 'id' ? 'Profil Akun VZ (myaccount.vz.gay)' : 'VZ Account Profile (myaccount.vz.gay)'}
                </span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </a>

              <a
                href="https://vz.gay"
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setDrawerOpen(false)}
                className="w-full min-h-[44px] py-2.5 px-4 inline-flex items-center justify-center gap-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-xl transition-colors"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{t.controls.openMainPortal}</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
