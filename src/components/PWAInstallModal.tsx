import { useEffect } from 'react';
import {
  Download,
  MonitorSmartphone,
  MoreVertical,
  PlusSquare,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import type { PwaPlatformKind } from '../hooks/usePWAInstall';
import type { Language } from '../types/menfess';

interface PWAInstallModalProps {
  open: boolean;
  lang: Language;
  platform: PwaPlatformKind;
  canNativeInstall: boolean;
  onClose: () => void;
  onTriggerNativeInstall: () => Promise<void>;
}

export function PWAInstallModal({
  open,
  lang,
  platform,
  canNativeInstall,
  onClose,
  onTriggerNativeInstall,
}: PWAInstallModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isId = lang === 'id';

  const platformHeading = (() => {
    if (platform === 'ios-safari') {
      return isId ? 'Pasang di iPhone / iPad (Safari)' : 'Install on iPhone / iPad (Safari)';
    }
    if (platform === 'macos-safari') {
      return isId ? 'Pasang di macOS Safari' : 'Install on macOS Safari';
    }
    if (platform === 'firefox-android') {
      return isId ? 'Pasang di Firefox Android' : 'Install on Firefox Android';
    }
    if (platform === 'firefox-desktop') {
      return isId ? 'Akses Cepat di Firefox Desktop' : 'Quick Access on Firefox Desktop';
    }
    return isId
      ? 'Pasang Aplikasi VZ Menfess (PWA)'
      : 'Install VZ Menfess App (PWA)';
  })();

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={platformHeading}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/55 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-xl bg-white dark:bg-[#13161C] border-t sm:border border-slate-200 dark:border-[#262B38] shadow-2xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5 max-h-[88dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile bottom-sheet drag indicator */}
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto -mt-2 mb-1"
        />

        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400">
              <MonitorSmartphone className="w-3.5 h-3.5 shrink-0" />
              <span>PWA · Multi-OS &amp; Multi-Browser</span>
            </div>
            <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white text-balance">
              {platformHeading}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={isId ? 'Tutup' : 'Close'}
            className="inline-flex items-center justify-center w-11 h-11 sm:w-9 sm:h-9 rounded-lg border border-slate-200 dark:border-[#262B38] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {isId
            ? 'Pasang menfess.vz.gay ke layar utama untuk peluncuran instan layar penuh, navigasi lebih mulus, dan akses cache saat jaringan terputus.'
            : 'Add menfess.vz.gay to your home screen or dock for instant full-screen launch, smoother navigation, and offline-ready shell caching.'}
        </p>

        {/* Native 1-tap button if Chromium prompt is available */}
        {canNativeInstall && (
          <button
            type="button"
            onClick={async () => {
              await onTriggerNativeInstall();
              onClose();
            }}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{isId ? 'Pasang Aplikasi Sekarang' : 'Install App Now'}</span>
          </button>
        )}

        {/* Platform-Specific Instructions */}
        <div className="pt-4 border-t border-slate-200 dark:border-[#232732] space-y-3">
          {platform === 'ios-safari' ? (
            <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  01.
                </span>
                <span className="leading-relaxed">
                  {isId ? (
                    <>
                      Buka halaman ini di <strong>Safari</strong> lalu ketuk ikon{' '}
                      <span className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 align-middle">
                        <Share className="w-3.5 h-3.5" /> Bagikan (Share)
                      </span>{' '}
                      di bilah bawah layar.
                    </>
                  ) : (
                    <>
                      Open this page in <strong>Safari</strong> and tap the{' '}
                      <span className="inline-flex items-center gap-1 font-semibold text-blue-600 dark:text-blue-400 align-middle">
                        <Share className="w-3.5 h-3.5" /> Share
                      </span>{' '}
                      button in the bottom toolbar.
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  02.
                </span>
                <span className="leading-relaxed">
                  {isId ? (
                    <>
                      Gulir ke bawah lalu pilih{' '}
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white align-middle">
                        <PlusSquare className="w-3.5 h-3.5" /> Tambah ke Layar Utama
                      </span>
                      .
                    </>
                  ) : (
                    <>
                      Scroll down and select{' '}
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white align-middle">
                        <PlusSquare className="w-3.5 h-3.5" /> Add to Home Screen
                      </span>
                      .
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  03.
                </span>
                <span className="leading-relaxed">
                  {isId
                    ? 'Ketuk Tambah (Add) di pojok kanan atas untuk menyimpan ikon VZ Menfess.'
                    : 'Tap Add in the top-right corner to place the VZ Menfess icon on your Home Screen.'}
                </span>
              </li>
            </ol>
          ) : platform === 'macos-safari' ? (
            <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  01.
                </span>
                <span>
                  {isId ? (
                    <>
                      Klik menu <strong>File</strong> pada bilah atas macOS Safari (atau klik ikon{' '}
                      <strong>Bagikan</strong> di bilah alamat).
                    </>
                  ) : (
                    <>
                      Click <strong>File</strong> in the macOS Safari menu bar (or click the{' '}
                      <strong>Share</strong> icon in the address bar).
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  02.
                </span>
                <span>
                  {isId ? (
                    <>
                      Pilih <strong>Tambahkan ke Dock (Add to Dock)</strong> lalu konfirmasi{' '}
                      <strong>Tambahkan</strong>.
                    </>
                  ) : (
                    <>
                      Choose <strong>Add to Dock</strong> and confirm <strong>Add</strong>.
                    </>
                  )}
                </span>
              </li>
            </ol>
          ) : platform === 'firefox-android' ? (
            <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  01.
                </span>
                <span>
                  {isId ? (
                    <>
                      Ketuk tombol menu{' '}
                      <MoreVertical className="inline w-3.5 h-3.5 align-text-bottom" /> di pojok
                      bilah alamat Firefox Android.
                    </>
                  ) : (
                    <>
                      Tap the{' '}
                      <MoreVertical className="inline w-3.5 h-3.5 align-text-bottom" /> menu
                      button on Firefox Android.
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  02.
                </span>
                <span>
                  {isId ? (
                    <>
                      Pilih <strong>Pasang (Install)</strong> atau{' '}
                      <strong>Tambahkan ke layar beranda</strong>.
                    </>
                  ) : (
                    <>
                      Tap <strong>Install</strong> or <strong>Add to Home screen</strong>.
                    </>
                  )}
                </span>
              </li>
            </ol>
          ) : (
            <ol className="space-y-3 text-sm text-slate-700 dark:text-slate-200">
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  01.
                </span>
                <span>
                  {isId ? (
                    <>
                      Di <strong>Chrome, Edge, Brave, atau Samsung Internet</strong>, klik ikon{' '}
                      <strong>Pasang Aplikasi</strong> di sisi kanan bilah alamat atau buka menu{' '}
                      <MoreVertical className="inline w-3.5 h-3.5 align-text-bottom" />.
                    </>
                  ) : (
                    <>
                      In <strong>Chrome, Edge, Brave, or Samsung Internet</strong>, click the{' '}
                      <strong>Install App</strong> icon in the address bar or open the{' '}
                      <MoreVertical className="inline w-3.5 h-3.5 align-text-bottom" /> browser
                      menu.
                    </>
                  )}
                </span>
              </li>
              <li className="flex items-start gap-3">
                <span className="font-mono text-xs tabular-nums text-slate-400 mt-0.5 shrink-0">
                  02.
                </span>
                <span>
                  {isId ? (
                    <>
                      Pilih <strong>Pasang VZ Menfess</strong> atau{' '}
                      <strong>Tambahkan ke Layar Utama</strong>.
                    </>
                  ) : (
                    <>
                      Choose <strong>Install VZ Menfess</strong> or{' '}
                      <strong>Add to Home screen</strong>.
                    </>
                  )}
                </span>
              </li>
            </ol>
          )}
        </div>

        <div className="pt-3 border-t border-slate-200 dark:border-[#232732] flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
            <span>Android · iOS · Windows · macOS · Linux</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 hover:bg-slate-200 dark:bg-[#191D26] dark:hover:bg-[#222836] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            {isId ? 'Mengerti' : 'Got it'}
          </button>
        </div>
      </div>
    </div>
  );
}
