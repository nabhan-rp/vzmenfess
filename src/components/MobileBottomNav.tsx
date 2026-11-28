import type { MouseEvent } from 'react';
import {
  Inbox,
  Link2,
  MessageCircle,
  MessageSquareText,
  Sparkles,
} from 'lucide-react';
import type { ParsedMenfessRoute } from '../hooks/useMenfessRouter';
import type { Language } from '../types/menfess';

interface MobileBottomNavProps {
  lang: Language;
  route: ParsedMenfessRoute;
  onNavigate: (to: string) => void;
}

export function MobileBottomNav({
  lang,
  route,
  onNavigate,
}: MobileBottomNavProps) {
  const isId = lang === 'id';

  const items: {
    path: string;
    views: ParsedMenfessRoute['view'][];
    label: string;
    icon: typeof MessageSquareText;
  }[] = [
    {
      path: '/',
      views: ['timeline'],
      label: isId ? 'Linimasa' : 'Timeline',
      icon: MessageSquareText,
    },
    {
      path: '/s',
      views: ['private_hub', 'private_link'],
      label: isId ? 'Privat' : 'Private',
      icon: Link2,
    },
    {
      path: '/inbox',
      views: ['inbox'],
      label: 'Inbox',
      icon: Inbox,
    },
    {
      path: '/rooms',
      views: ['rooms'],
      label: isId ? 'Chat' : 'Rooms',
      icon: MessageCircle,
    },
    {
      path: '/cards',
      views: ['cards'],
      label: isId ? 'Kartu' : 'Cards',
      icon: Sparkles,
    },
  ];

  const handleClick = (e: MouseEvent<HTMLAnchorElement>, path: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(path);
  };

  return (
    <nav
      aria-label={isId ? 'Navigasi Bawah Mobile' : 'Mobile Bottom Navigation'}
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#101319]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#232732] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-14 max-w-lg mx-auto">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = item.views.includes(route.view);
          return (
            <a
              key={item.path}
              href={item.path}
              onClick={(e) => handleClick(e, item.path)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex flex-col items-center justify-center min-h-[44px] px-1 transition-colors select-none touch-manipulation ${
                isActive
                  ? 'text-blue-600 dark:text-blue-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400 active:text-slate-900 dark:active:text-white'
              }`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 inset-x-3 h-0.5 rounded-b-full bg-blue-600 dark:bg-blue-400"
                />
              )}
              <Icon className="w-5 h-5 shrink-0" strokeWidth={isActive ? 2.25 : 1.85} />
              <span className="mt-1 text-[11px] leading-none tracking-tight truncate max-w-full">
                {item.label}
              </span>
            </a>
          );
        })}
      </div>
    </nav>
  );
}
