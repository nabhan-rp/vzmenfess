import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';
import type { Language } from '../types/menfess';

interface AppErrorBoundaryProps {
  lang: Language;
  resetKey: string;
  onGoHome: () => void;
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('VZ Menfess view error:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: AppErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const { lang, onGoHome } = this.props;
    return (
      <section className="max-w-[760px] mx-auto px-4 sm:px-6 py-14">
        <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-8 text-center space-y-4">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {lang === 'id'
              ? 'Terjadi Kendala saat Memuat Halaman'
              : 'Something Went Wrong Loading This Page'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            {lang === 'id'
              ? 'Halaman gagal dirender sementara. Anda dapat mencoba muat ulang tampilan ini atau kembali ke Linimasa utama.'
              : 'This view encountered an unexpected rendering issue. You can retry loading it or return to the main Timeline.'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{lang === 'id' ? 'Coba Lagi' : 'Try Again'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                onGoHome();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#191D26] hover:bg-slate-200 dark:hover:bg-[#232938] rounded-lg cursor-pointer"
            >
              <Home className="w-4 h-4" />
              <span>{lang === 'id' ? 'Kembali ke Linimasa' : 'Back to Timeline'}</span>
            </button>
          </div>
        </div>
      </section>
    );
  }
}
