import { useEffect } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bug,
  FlaskConical,
  History,
  X,
} from 'lucide-react';
import { ALPHA_STATUS, CHANGELOG_RELEASES } from '../data/changelogData';
import type { AbusePrefill, Language } from '../types/menfess';

interface AlphaStatusModalProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onOpenChangelog: () => void;
  onReportBug: (prefill: AbusePrefill) => void;
}

export function AlphaStatusModal({
  open,
  lang,
  onClose,
  onOpenChangelog,
  onReportBug,
}: AlphaStatusModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const latestRelease = CHANGELOG_RELEASES[0];
  const previousFeatureRelease = CHANGELOG_RELEASES[1];
  const highlightEntries = [
    ...latestRelease.entries.slice(0, 2),
    ...(previousFeatureRelease ? previousFeatureRelease.entries.slice(0, 1) : []),
  ];

  const handleOpenBugForm = () => {
    onClose();
    onReportBug({
      targetUrl:
        typeof window !== 'undefined'
          ? window.location.href
          : 'https://menfess.vz.gay/',
      category: lang === 'id' ? 'Laporan Bug Fase Alpha' : 'Alpha Phase Bug Report',
      details:
        lang === 'id'
          ? `[Versi ${ALPHA_STATUS.version}] Jelaskan kendala atau saran perbaikan yang Anda temukan:\n\nLangkah reproduksi:\n1. `
          : `[Version ${ALPHA_STATUS.version}] Describe the bug or feedback you encountered:\n\nSteps to reproduce:\n1. `,
    });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ALPHA_STATUS.noticeTitle[lang]}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] shadow-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-400 font-medium">
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              <span>{ALPHA_STATUS.phaseLabel[lang]}</span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-amber-100/80 dark:bg-amber-950/60 border border-amber-300/70 dark:border-amber-700/50 font-mono font-semibold tabular-nums text-amber-800 dark:text-amber-300">
                v{ALPHA_STATUS.version}
              </span>
              <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {ALPHA_STATUS.releaseDate}
              </span>
            </div>
            <h2 className="mt-1.5 font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white text-balance">
              {ALPHA_STATUS.noticeTitle[lang]}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'id' ? 'Tutup' : 'Close'}
            className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 dark:border-[#262B38] text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status Description */}
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {ALPHA_STATUS.noticeBody[lang]}
        </p>

        {/* Latest Highlights */}
        <div className="pt-4 border-t border-slate-200 dark:border-[#232732] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              {lang === 'id' ? 'Pembaruan Terbaru di Alpha' : 'Latest Alpha Highlights'}
            </h3>
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {CHANGELOG_RELEASES.length}{' '}
              {lang === 'id' ? 'rilis tercatat' : 'releases logged'}
            </span>
          </div>

          <ul className="space-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            {highlightEntries.map((entry) => (
              <li key={entry.id} className="flex items-start gap-2.5 leading-relaxed">
                <span
                  aria-hidden="true"
                  className="mt-2 w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500 shrink-0"
                />
                <span>
                  <strong className="font-medium text-slate-900 dark:text-slate-100">
                    {entry.title[lang]}
                  </strong>{' '}
                  — {entry.detail[lang]}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Road to Beta Note */}
        <div className="pt-4 border-t border-slate-200 dark:border-[#232732] space-y-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            {lang === 'id' ? 'Fokus Pengembangan Menuju Beta' : 'Current Focus Toward Beta'}
          </h3>
          <ul className="space-y-1.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {ALPHA_STATUS.betaNotes.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                  0{idx + 1}.
                </span>
                <span>{note[lang]}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Actions */}
        <div className="pt-4 border-t border-slate-200 dark:border-[#232732] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenChangelog();
            }}
            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <History className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'id' ? 'Lihat Changelog Lengkap' : 'Open Full Changelog'}
            </span>
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={handleOpenBugForm}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200/80 dark:bg-[#191D26] dark:hover:bg-[#222836] border border-slate-200 dark:border-[#2A303E] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Bug className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{lang === 'id' ? 'Laporkan Bug' : 'Report Bug'}</span>
          </button>
        </div>

        {/* Footer link to support.vz.gay */}
        <div className="flex items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>
            {lang === 'id'
              ? 'Butuh bantuan langsung atau tiket dukungan?'
              : 'Need direct help or a support ticket?'}
          </span>
          <a
            href="https://support.vz.gay"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
          >
            <span>support.vz.gay</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}
