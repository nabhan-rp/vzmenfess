import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  Download,
  FlaskConical,
  LayoutGrid,
  Monitor,
  Moon,
  Sun,
} from 'lucide-react';
import { ALPHA_STATUS } from '../data/changelogData';
import { MENFESS_COPY, VZ_ECOSYSTEM_LINKS } from '../data/menfessI18n';
import type { ThemePreference } from '../hooks/useTheme';
import type { Language } from '../types/menfess';

interface UtilityBarProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  theme: ThemePreference;
  onChangeTheme: (theme: ThemePreference) => void;
  onOpenAlphaModal: () => void;
  showInstallAction: boolean;
  onInstallApp: () => void;
}

export function UtilityBar({
  lang,
  onChangeLang,
  theme,
  onChangeTheme,
  onOpenAlphaModal,
  showInstallAction,
  onInstallApp,
}: UtilityBarProps) {
  const [ecosystemOpen, setEcosystemOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const t = MENFESS_COPY[lang];

  useEffect(() => {
    if (!ecosystemOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setEcosystemOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEcosystemOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [ecosystemOpen]);

  return (
    <div className="border-b border-slate-200 dark:border-[#232732] bg-white dark:bg-[#101319]">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
        {/* Left: Ecosystem Kicker & Interactive Ecosystem Switcher */}
        <div className="flex items-center gap-3 min-w-0">
          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setEcosystemOpen((prev) => !prev)}
              aria-expanded={ecosystemOpen}
              aria-haspopup="true"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-slate-100 dark:bg-[#191D26] border border-slate-200/80 dark:border-[#262B38] text-slate-700 dark:text-slate-200 hover:border-blue-500/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LayoutGrid className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>{t.controls.ecosystem}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-150 ${
                  ecosystemOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {ecosystemOpen && (
              <div className="absolute left-0 mt-2 w-[310px] sm:w-[440px] z-50 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] shadow-xl p-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-[#232732]">
                  <div>
                    <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                      {t.controls.ecosystem}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {t.controls.ecosystemSubtitle}
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[340px] overflow-y-auto">
                  {VZ_ECOSYSTEM_LINKS.map((item) => (
                    <a
                      key={item.domain}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setEcosystemOpen(false)}
                      className="group flex items-start justify-between gap-2 p-2.5 rounded-lg hover:bg-slate-50 dark:hover:bg-[#1A1F2B] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate">
                          {item.name}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {item.domain}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {item.role[lang]}
                        </div>
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 shrink-0 mt-0.5" />
                    </a>
                  ))}
                </div>

                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-[#232732] flex items-center justify-between text-xs">
                  <a
                    href="https://vz.gay"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <span>{t.controls.openMainPortal}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href="https://myaccount.vz.gay"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    myaccount.vz.gay
                  </a>
                </div>
              </div>
            )}
          </div>

          <p className="hidden xl:block text-xs text-slate-500 dark:text-slate-400 truncate">
            {t.kicker}
          </p>
        </div>

        {/* Right: PWA Install + Alpha Version Indicator (Desktop & Mobile) + Desktop Language & Theme Controls */}
        <div className="flex items-center gap-2 shrink-0">
          {showInstallAction && (
            <button
              type="button"
              onClick={onInstallApp}
              aria-label={
                lang === 'id'
                  ? 'Pasang aplikasi VZ Menfess (PWA)'
                  : 'Install VZ Menfess app (PWA)'
              }
              className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-blue-50 dark:bg-blue-500/15 border border-blue-200 dark:border-blue-500/35 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span className="sm:hidden">{lang === 'id' ? 'Pasang' : 'Install'}</span>
              <span className="hidden sm:inline">
                {lang === 'id' ? 'Pasang App' : 'Install App'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAlphaModal}
            aria-label={
              lang === 'id'
                ? `Alpha Version ${ALPHA_STATUS.version} — Lihat status pengembangan dan changelog`
                : `Alpha Version ${ALPHA_STATUS.version} — View development status and changelog`
            }
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 dark:bg-amber-950/35 border border-amber-300/80 dark:border-amber-700/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100/80 dark:hover:bg-amber-950/55 hover:border-amber-400 dark:hover:border-amber-500/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FlaskConical className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            <span className="sm:hidden">Alpha</span>
            <span className="hidden sm:inline">Alpha Version</span>
            <span
              aria-hidden="true"
              className="hidden lg:inline text-amber-500/70 dark:text-amber-500/60"
            >
              ·
            </span>
            <span className="hidden lg:inline font-mono text-[11px] font-medium tabular-nums text-amber-700 dark:text-amber-300/90">
              v{ALPHA_STATUS.version}
            </span>
          </button>

          <div className="hidden md:flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Language"
            className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#191D26] border border-slate-200/80 dark:border-[#262B38]"
          >
            <button
              type="button"
              onClick={() => onChangeLang('id')}
              aria-pressed={lang === 'id'}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                lang === 'id'
                  ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.controls.langId}
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('en')}
              aria-pressed={lang === 'en'}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                lang === 'en'
                  ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.controls.langEn}
            </button>
          </div>

          <div
            role="group"
            aria-label="Theme"
            className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#191D26] border border-slate-200/80 dark:border-[#262B38]"
          >
            <button
              type="button"
              onClick={() => onChangeTheme('system')}
              aria-pressed={theme === 'system'}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                theme === 'system'
                  ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{t.controls.themeSystem}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTheme('light')}
              aria-pressed={theme === 'light'}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                theme === 'light'
                  ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>{t.controls.themeLight}</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTheme('dark')}
              aria-pressed={theme === 'dark'}
              className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                theme === 'dark'
                  ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>{t.controls.themeDark}</span>
            </button>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
}
