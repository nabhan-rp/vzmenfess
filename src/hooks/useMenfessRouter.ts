import { useCallback, useEffect, useState } from 'react';
import type { PrivatePrefix } from '../types/menfess';

export type MenfessView =
  | 'timeline'
  | 'private_hub'
  | 'private_link'
  | 'inbox'
  | 'rooms'
  | 'cards'
  | 'changelog'
  | 'legal';
export type LegalTab = 'terms' | 'privacy' | 'abuse';

export interface ParsedMenfessRoute {
  view: MenfessView;
  inboxUsername: string | null;
  roomSlug: string | null;
  privateSlug: string | null;
  privatePrefix: PrivatePrefix | null;
  legalTab: LegalTab;
  pathname: string;
}

export function legalTabToPath(tab: LegalTab): string {
  return `/legal/${tab}`;
}

function cleanSlugSegment(raw: string): string {
  return raw
    .split('/')[0]
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 36);
}

function safeDecodePathname(rawPathname: string): string {
  try {
    return decodeURIComponent(rawPathname);
  } catch {
    // Fallback: decode %40 specifically even if other malformed sequences exist
    return rawPathname.replace(/%40/gi, '@');
  }
}

export function parseMenfessPathname(rawPathname: string): ParsedMenfessRoute {
  const decoded = safeDecodePathname(rawPathname);
  const trimmed = decoded.replace(/\/+$/, '') || '/';
  const lower = trimmed.toLowerCase();

  if (lower === '/' || lower === '/timeline' || lower === '/board') {
    return {
      view: 'timeline',
      inboxUsername: null,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'terms',
      pathname: lower === '/' ? '/' : '/timeline',
    };
  }

  // Private Links Hub (/s or /private)
  if (lower === '/s' || lower === '/private') {
    return {
      view: 'private_hub',
      inboxUsername: null,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'terms',
      pathname: '/s',
    };
  }

  // Distinct single-letter private link prefixes: /q/$slug, /m/$slug, /c/$slug, /k/$slug
  const typedMatch = /^\/([qmck])\/([^/]+)$/.exec(lower);
  if (typedMatch) {
    const prefix = typedMatch[1] as PrivatePrefix;
    const slug = cleanSlugSegment(typedMatch[2]);
    if (slug.length >= 3) {
      return {
        view: 'private_link',
        inboxUsername: null,
        roomSlug: null,
        privateSlug: slug,
        privatePrefix: prefix,
        legalTab: 'terms',
        pathname: `/${prefix}/${slug}`,
      };
    }
  }

  // Backward-compatible /s/$slug alias -> resolves slug and displays canonical typed prefix
  if (lower.startsWith('/s/')) {
    const slug = cleanSlugSegment(lower.slice(3));
    if (slug.length >= 3) {
      return {
        view: 'private_link',
        inboxUsername: null,
        roomSlug: null,
        privateSlug: slug,
        privatePrefix: null,
        legalTab: 'terms',
        pathname: `/s/${slug}`,
      };
    }
  }

  if (lower.startsWith('/@')) {
    const handle = lower
      .slice(2)
      .split('/')[0]
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 32);
    return {
      view: 'inbox',
      inboxUsername: handle || null,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'terms',
      pathname: handle ? `/@${handle}` : '/inbox',
    };
  }

  if (lower === '/inbox' || lower.startsWith('/inbox/')) {
    const rest = lower.slice('/inbox'.length).replace(/^\/+/, '');
    const handle = rest
      ? rest
          .replace(/^@+/, '')
          .split('/')[0]
          .replace(/[^a-z0-9._-]/g, '')
          .slice(0, 32)
      : null;
    return {
      view: 'inbox',
      inboxUsername: handle,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'terms',
      pathname: handle ? `/@${handle}` : '/inbox',
    };
  }

  if (lower === '/rooms' || lower.startsWith('/rooms/')) {
    const slug = lower.startsWith('/rooms/')
      ? lower
          .slice('/rooms/'.length)
          .split('/')[0]
          .replace(/[^a-z0-9-]/g, '')
          .slice(0, 32)
      : null;
    return {
      view: 'rooms',
      inboxUsername: null,
      roomSlug: slug || null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'terms',
      pathname: slug ? `/rooms/${slug}` : '/rooms',
    };
  }

  if (lower === '/cards' || lower === '/studio') {
    return {
      view: 'cards',
      inboxUsername: null,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'terms',
      pathname: '/cards',
    };
  }

  if (lower === '/changelog' || lower === '/updates' || lower === '/releases') {
    return {
      view: 'changelog',
      inboxUsername: null,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'terms',
      pathname: '/changelog',
    };
  }

  if (lower === '/legal' || lower === '/legal/terms' || lower === '/terms') {
    return {
      view: 'legal',
      inboxUsername: null,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'terms',
      pathname: '/legal/terms',
    };
  }

  if (lower === '/legal/privacy' || lower === '/privacy') {
    return {
      view: 'legal',
      inboxUsername: null,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'privacy',
      pathname: '/legal/privacy',
    };
  }

  if (lower === '/legal/abuse' || lower === '/legal/dmca' || lower === '/abuse') {
    return {
      view: 'legal',
      inboxUsername: null,
      roomSlug: null,
      privateSlug: null,
      privatePrefix: null,
      legalTab: 'abuse',
      pathname: '/legal/abuse',
    };
  }

  return {
    view: 'timeline',
    inboxUsername: null,
    roomSlug: null,
    privateSlug: null,
    privatePrefix: null,
    legalTab: 'terms',
    pathname: '/',
  };
}

export function useMenfessRouter() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    if (typeof window === 'undefined') return;
    const target = to.startsWith('/') ? to : `/${to}`;
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
      setPathname(target);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const replacePath = useCallback((to: string) => {
    if (typeof window === 'undefined') return;
    const target = to.startsWith('/') ? to : `/${to}`;
    if (window.location.pathname !== target) {
      window.history.replaceState({}, '', target);
      setPathname(target);
    }
  }, []);

  const route = parseMenfessPathname(pathname);

  // If browser arrived with percent-encoded /%40username, normalize address bar back to literal /@username
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (
      route.view === 'inbox' &&
      route.inboxUsername &&
      window.location.pathname.toLowerCase().startsWith('/%40')
    ) {
      window.history.replaceState({}, '', route.pathname);
      setPathname(route.pathname);
    }
  }, [route.view, route.inboxUsername, route.pathname]);

  return { route, navigate, replacePath };
}
