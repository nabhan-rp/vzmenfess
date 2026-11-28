import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import type { Language } from '../types/menfess';

interface OfflineNoticeProps {
  lang: Language;
}

export function OfflineNotice({ lang }: OfflineNoticeProps) {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed left-3 right-3 sm:left-4 sm:right-auto bottom-[calc(4.25rem+env(safe-area-inset-bottom))] md:bottom-4 z-40 inline-flex items-center gap-2 rounded-lg bg-amber-600 dark:bg-amber-700 text-white px-3.5 py-2 text-xs font-medium shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>
        {lang === 'id'
          ? 'Mode Offline — Menampilkan data tersimpan lokal.'
          : 'Offline Mode — Showing cached local data.'}
      </span>
    </div>
  );
}
