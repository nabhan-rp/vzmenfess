import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Bug,
  CheckCircle2,
  FlaskConical,
  Layers,
  PlusCircle,
  Search,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  ALPHA_STATUS,
  CHANGELOG_RELEASES,
  getCategoryLabel,
  matchesChangelogFilter,
  type ChangelogCategory,
  type ChangelogFilter,
} from '../data/changelogData';
import type { AbusePrefill, Language } from '../types/menfess';

interface ChangelogPageProps {
  lang: Language;
  onNavigate: (to: string) => void;
  onReportBug: (prefill: AbusePrefill) => void;
}

export function ChangelogPage({
  lang,
  onNavigate,
  onReportBug,
}: ChangelogPageProps) {
  const [activeFilter, setActiveFilter] = useState<ChangelogFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const allEntriesCount = useMemo(
    () => CHANGELOG_RELEASES.reduce((sum, rel) => sum + rel.entries.length, 0),
    []
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<ChangelogFilter, number> = {
      all: 0,
      added: 0,
      fixed: 0,
      infra: 0,
    };
    for (const rel of CHANGELOG_RELEASES) {
      for (const entry of rel.entries) {
        counts.all += 1;
        if (entry.category === 'added') counts.added += 1;
        else if (entry.category === 'fixed') counts.fixed += 1;
        else counts.infra += 1;
      }
    }
    return counts;
  }, []);

  const filteredReleases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return CHANGELOG_RELEASES.map((release) => {
      const releaseMetaMatches =
        !q ||
        release.version.toLowerCase().includes(q) ||
        release.title[lang].toLowerCase().includes(q) ||
        release.summary[lang].toLowerCase().includes(q) ||
        release.date.toLowerCase().includes(q);

      const matchingEntries = release.entries.filter((entry) => {
        if (!matchesChangelogFilter(entry.category, activeFilter)) {
          return false;
        }
        if (!q || releaseMetaMatches) return true;
        return (
          entry.title[lang].toLowerCase().includes(q) ||
          entry.detail[lang].toLowerCase().includes(q) ||
          getCategoryLabel(entry.category, lang).toLowerCase().includes(q)
        );
      });

      return {
        ...release,
        entries: matchingEntries,
      };
    }).filter((release) => release.entries.length > 0);
  }, [activeFilter, searchQuery, lang]);

  const matchedEntryTotal = useMemo(
    () => filteredReleases.reduce((sum, rel) => sum + rel.entries.length, 0),
    [filteredReleases]
  );

  const filterTabs: { key: ChangelogFilter; label: string }[] = [
    { key: 'all', label: lang === 'id' ? 'Semua' : 'All' },
    { key: 'added', label: lang === 'id' ? 'Fitur Baru' : 'New Features' },
    { key: 'fixed', label: lang === 'id' ? 'Perbaikan' : 'Bug Fixes' },
    {
      key: 'infra',
      label:
        lang === 'id'
          ? 'Infrastruktur & Keamanan'
          : 'Infrastructure & Security',
    },
  ];

  const renderCategoryIcon = (category: ChangelogCategory) => {
    if (category === 'added') {
      return <PlusCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
    }
    if (category === 'fixed') {
      return <Wrench className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />;
    }
    if (category === 'security') {
      return <ShieldCheck className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />;
    }
    return <Layers className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300 shrink-0" />;
  };

  const renderCategoryTextColor = (category: ChangelogCategory) => {
    if (category === 'added') return 'text-emerald-700 dark:text-emerald-400';
    if (category === 'fixed') return 'text-blue-700 dark:text-blue-400';
    if (category === 'security') return 'text-amber-700 dark:text-amber-400';
    return 'text-slate-700 dark:text-slate-300';
  };

  const handleReportBugClick = () => {
    onReportBug({
      targetUrl: 'https://menfess.vz.gay/changelog',
      category: lang === 'id' ? 'Laporan Bug Fase Alpha' : 'Alpha Phase Bug Report',
      details:
        lang === 'id'
          ? `[Versi ${ALPHA_STATUS.version}] Kendala atau masukan fitur:\n\n`
          : `[Version ${ALPHA_STATUS.version}] Bug report or feature feedback:\n\n`,
    });
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
      {/* Top Back Navigation & Editorial Header */}
      <section className="space-y-5">
        <button
          type="button"
          onClick={() => onNavigate('/')}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{lang === 'id' ? 'Kembali ke Linimasa' : 'Back to Timeline'}</span>
        </button>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-6 border-b border-slate-200 dark:border-[#232732]">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-amber-700 dark:text-amber-400 font-medium">
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              <span>{ALPHA_STATUS.phaseLabel[lang]}</span>
              <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                v{ALPHA_STATUS.version}
              </span>
              <span aria-hidden="true" className="text-slate-400 dark:text-slate-600">
                ·
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400">
                menfess.vz.gay
              </span>
            </div>

            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              {lang === 'id'
                ? 'Riwayat Perubahan & Kronologi Fase Alpha'
                : 'Changelog & Alpha Phase Chronology'}
            </h1>

            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              {lang === 'id'
                ? 'Catatan lengkap evolusi sistem VZ Menfess sejak rilis Alpha perdana — mencakup fitur baru, perbaikan kendala produksi, migrasi Cloudflare Workers, hingga penguatan privasi.'
                : 'Complete chronological log of VZ Menfess since the first Alpha milestone — covering new features, production fixes, Cloudflare Workers migration, and privacy hardening.'}
            </p>
          </div>

          {/* Clean Tabular Summary Strip (Unboxed, Hairline Divided) */}
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-xs sm:text-sm shrink-0">
            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {lang === 'id' ? 'Versi Aktif' : 'Current Version'}
              </div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {ALPHA_STATUS.version}
              </div>
            </div>
            <div className="h-8 w-px bg-slate-200 dark:bg-[#232732]" aria-hidden="true" />
            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {lang === 'id' ? 'Total Rilis Alpha' : 'Alpha Releases'}
              </div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {CHANGELOG_RELEASES.length}
              </div>
            </div>
            <div className="h-8 w-px bg-slate-200 dark:bg-[#232732]" aria-hidden="true" />
            <div>
              <div className="text-slate-500 dark:text-slate-400">
                {lang === 'id' ? 'Catatan Perubahan' : 'Logged Changes'}
              </div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {allEntriesCount}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Filter & Search Toolbar */}
      <section className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={lang === 'id' ? 'Filter kategori perubahan' : 'Filter changelog category'}
          className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#151922] border border-slate-200/80 dark:border-[#232732] overflow-x-auto"
        >
          {filterTabs.map((tab) => {
            const isActive = activeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveFilter(tab.key)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'bg-white dark:bg-[#242A37] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
                  {categoryCounts[tab.key]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              lang === 'id'
                ? 'Cari versi, fitur, atau perbaikan...'
                : 'Search version, feature, or fix...'
            }
            aria-label={
              lang === 'id' ? 'Cari catatan perubahan' : 'Search changelog entries'
            }
            className="w-full pl-9 pr-9 py-2 text-xs sm:text-sm rounded-lg bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#262B38] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label={lang === 'id' ? 'Hapus pencarian' : 'Clear search'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </section>

      {/* Active filter status line */}
      {(activeFilter !== 'all' || searchQuery.trim()) && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            {lang === 'id' ? 'Menampilkan' : 'Showing'}{' '}
            <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
              {matchedEntryTotal}
            </strong>{' '}
            {lang === 'id' ? 'perubahan di' : 'changes across'}{' '}
            <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
              {filteredReleases.length}
            </strong>{' '}
            {lang === 'id' ? 'rilis' : 'releases'}
          </span>
          <button
            type="button"
            onClick={() => {
              setActiveFilter('all');
              setSearchQuery('');
            }}
            className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
          >
            {lang === 'id' ? 'Atur ulang filter' : 'Reset filters'}
          </button>
        </div>
      )}

      {/* Chronological Release List */}
      {filteredReleases.length === 0 ? (
        <section className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-10 text-center space-y-3">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-white">
            {lang === 'id'
              ? 'Tidak ada catatan perubahan yang cocok'
              : 'No matching changelog entries'}
          </p>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {lang === 'id'
              ? 'Coba ubah kata kunci pencarian atau pilih kategori Semua untuk melihat keseluruhan kronologi Alpha.'
              : 'Try adjusting your search query or switch back to All categories to browse the full Alpha chronology.'}
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                setActiveFilter('all');
                setSearchQuery('');
              }}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer"
            >
              {lang === 'id' ? 'Tampilkan Semua Perubahan' : 'Show All Changes'}
            </button>
          </div>
        </section>
      ) : (
        <section className="space-y-6">
          {filteredReleases.map((release) => (
            <article
              key={release.version}
              className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-7"
            >
              <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 lg:gap-10">
                {/* Left Rail: Version, Date & Summary */}
                <div className="space-y-2.5 lg:pr-6 lg:border-r lg:border-slate-100 lg:dark:border-[#20242F]">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                      v{release.version}
                    </span>
                    {release.isLatest && (
                      <>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span className="font-medium text-amber-700 dark:text-amber-400">
                          {lang === 'id' ? 'Terbaru' : 'Latest'}
                        </span>
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <time className="font-mono tabular-nums" dateTime={release.date}>
                      {release.date}
                    </time>
                    <span aria-hidden="true">·</span>
                    <span>{ALPHA_STATUS.phaseLabel[lang]}</span>
                  </div>

                  <h2 className="pt-1 font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-snug text-balance">
                    {release.title[lang]}
                  </h2>

                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {release.summary[lang]}
                  </p>
                </div>

                {/* Right Column: Structured Change Items */}
                <div className="divide-y divide-slate-100 dark:divide-[#20242F]">
                  {release.entries.map((entry, idx) => (
                    <div
                      key={entry.id}
                      className={idx === 0 ? 'pb-4' : 'py-4 last:pb-0'}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-medium">
                        {renderCategoryIcon(entry.category)}
                        <span className={renderCategoryTextColor(entry.category)}>
                          {getCategoryLabel(entry.category, lang)}
                        </span>
                      </div>
                      <h3 className="mt-1.5 font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                        {entry.title[lang]}
                      </h3>
                      <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-[70ch]">
                        {entry.detail[lang]}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Road to Beta & Feedback Callout (Single Elevation, Clean Hairline Border) */}
      <section className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'id'
                ? 'Catatan Fase Alpha · Menuju Beta'
                : 'Alpha Phase Notes · Road to Beta'}
            </span>
          </div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            {lang === 'id'
              ? 'Hal yang Sedang Disempurnakan Sebelum Tahap Beta'
              : 'What We Are Refining Ahead of Beta'}
          </h2>
          <ul className="space-y-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {ALPHA_STATUS.betaNotes.map((note, idx) => (
              <li key={idx} className="flex items-start gap-2.5">
                <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                  0{idx + 1}.
                </span>
                <span>{note[lang]}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-wrap lg:flex-col items-stretch gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleReportBugClick}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            <Bug className="w-4 h-4 shrink-0" />
            <span>
              {lang === 'id' ? 'Laporkan Bug / Masukan' : 'Report Bug / Feedback'}
            </span>
          </button>
          <a
            href="https://support.vz.gay"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200/80 dark:bg-[#191D26] dark:hover:bg-[#222836] border border-slate-200 dark:border-[#2A303E] rounded-lg transition-colors whitespace-nowrap"
          >
            <span>support.vz.gay</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </a>
        </div>
      </section>
    </div>
  );
}
