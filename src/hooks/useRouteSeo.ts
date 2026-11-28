import { useEffect } from 'react';
import { ALPHA_STATUS } from '../data/changelogData';
import type { ParsedMenfessRoute } from './useMenfessRouter';
import type { Language } from '../types/menfess';

const SITE_ORIGIN = 'https://menfess.vz.gay';
const OG_IMAGE_URL = `${SITE_ORIGIN}/og-banner.jpg`;

function setMetaTag(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setLinkTag(rel: string, href: string, hreflang?: string) {
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    if (hreflang) el.setAttribute('hreflang', hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function syncBreadcrumbJsonLd(
  canonicalUrl: string,
  crumbName: string | null,
  lang: Language
) {
  const scriptId = 'vz-breadcrumb-ld';
  let script = document.getElementById(scriptId) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = scriptId;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }

  const items: Array<{
    '@type': 'ListItem';
    position: number;
    name: string;
    item: string;
  }> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: lang === 'id' ? 'VZ Menfess — Beranda' : 'VZ Menfess — Home',
      item: `${SITE_ORIGIN}/`,
    },
  ];

  if (crumbName && canonicalUrl !== `${SITE_ORIGIN}/`) {
    items.push({
      '@type': 'ListItem',
      position: 2,
      name: crumbName,
      item: canonicalUrl,
    });
  }

  script.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items,
  });
}

export function useRouteSeo(route: ParsedMenfessRoute, lang: Language) {
  useEffect(() => {
    const isId = lang === 'id';
    const isPrivateLink = route.view === 'private_link';

    let title = isId
      ? 'VZ Menfess — Pesan Anonim, Q&A & Chat Komunitas'
      : 'VZ Menfess — Anonymous Menfess, Q&A & Chat Rooms';
    let description = isId
      ? 'Kirim menfess anonim tanpa login, kelola kotak Q&A @username, buat tautan privat aman, dan ngobrol di ruang tematik ekosistem vz.gay.'
      : 'Send anonymous menfess without login, run @username Q&A boxes, share private links safely, and chat in thematic rooms on vz.gay.';
    let crumbName: string | null = null;

    if (route.view === 'private_hub') {
      title = isId
        ? 'Link Privat (/q /m /c /k) — VZ Menfess'
        : 'Private Links (/q /m /c /k) — VZ Menfess';
      description = isId
        ? 'Buat tautan privat Q&A, papan menfess, ruang obrolan, atau kartu prompt visual dengan privasi penuh tanpa membocorkan identitas SSO.'
        : 'Create private Q&A boxes, menfess boards, anonymous chat rooms, or visual card prompts with zero creator SSO identity exposure.';
      crumbName = isId ? 'Link Privat' : 'Private Links';
    } else if (route.view === 'private_link' && route.privateSlug) {
      const prefix = route.privatePrefix ? `/${route.privatePrefix}/` : '/s/';
      title = isId
        ? `Tautan Privat ${prefix}${route.privateSlug} — VZ Menfess`
        : `Private Link ${prefix}${route.privateSlug} — VZ Menfess`;
      description = isId
        ? 'Halaman tautan privat VZ Menfess yang hanya dapat diakses melalui tautan langsung.'
        : 'Private VZ Menfess link accessible only to direct link holders.';
      crumbName = isId ? 'Tautan Privat' : 'Private Link';
    } else if (route.view === 'inbox') {
      if (route.inboxUsername) {
        title = isId
          ? `Kirim Pesan Anonim ke @${route.inboxUsername} — VZ Menfess`
          : `Send Anonymous Q&A to @${route.inboxUsername} — VZ Menfess`;
        description = isId
          ? `Kirim pertanyaan atau pesan rahasia ke kotak Q&A pribadi @${route.inboxUsername} di menfess.vz.gay tanpa perlu login.`
          : `Send anonymous questions or notes to @${route.inboxUsername}'s personal Q&A box on menfess.vz.gay with no login required.`;
        crumbName = `@${route.inboxUsername}`;
      } else {
        title = isId
          ? 'Inbox Q&A 4 Mode & Kotak @username — VZ Menfess'
          : '4-Mode Q&A Inbox & @username Boxes — VZ Menfess';
        description = isId
          ? 'Tanya jawab anonim maupun terbuka dalam 4 mode privasi, kirim ke kolam acak, atau buka kotak Q&A @username pribadi di menfess.vz.gay.'
          : 'Ask anonymous or identified questions across 4 privacy modes in the random pool or personal @username boxes on menfess.vz.gay.';
        crumbName = isId ? 'Inbox Q&A' : 'Q&A Inbox';
      }
    } else if (route.view === 'rooms') {
      if (route.roomSlug) {
        title = isId
          ? `Ruang #${route.roomSlug} — Obrolan Anonim VZ Menfess`
          : `#${route.roomSlug} — Anonymous Chat Room · VZ Menfess`;
        description = isId
          ? `Ikut obrolan anonim di kanal #${route.roomSlug} dengan alias acak sementara, kutip balasan, slow-mode, dan reaksi emoji.`
          : `Join anonymous discussions in #${route.roomSlug} with temporary random aliases, quote replies, slow-mode, and emoji reactions.`;
        crumbName = `#${route.roomSlug}`;
      } else {
        title = isId
          ? 'Ruang Obrolan Anonim Tematik — VZ Menfess'
          : 'Thematic Anonymous Chat Rooms — VZ Menfess';
        description = isId
          ? 'Bincang seru lintas topik di ruang obrolan anonim bergaya kanal komunitas dengan alias acak, reaksi emoji, dan filter keselamatan.'
          : 'Chat across community topic channels using temporary anonymous aliases, quote replies, emoji reactions, and safety filters.';
        crumbName = isId ? 'Ruang Chat' : 'Chat Rooms';
      }
    } else if (route.view === 'cards') {
      title = isId
        ? 'Studio Kartu Visual PNG 1080p — VZ Menfess'
        : '1080p Visual Card Studio — VZ Menfess';
      description = isId
        ? 'Ubah menfess atau jawaban Q&A menjadi kartu PNG 1080p rasio 1:1, 4:5, dan 9:16 yang siap dibagikan ke media sosial dan VZ Links.'
        : 'Turn menfess posts or Q&A answers into crisp 1080p PNG cards in 1:1, 4:5, and 9:16 ratios ready for social sharing.';
      crumbName = isId ? 'Kartu Visual' : 'Visual Cards';
    } else if (route.view === 'changelog') {
      title = isId
        ? `Changelog Alpha v${ALPHA_STATUS.version} — VZ Menfess`
        : `Alpha Changelog v${ALPHA_STATUS.version} — VZ Menfess`;
      description = isId
        ? 'Kronologi lengkap pembaruan, fitur baru, perbaikan bug, dan migrasi infrastruktur VZ Menfess sejak awal fase Alpha.'
        : 'Complete release chronology of VZ Menfess features, bug fixes, and infrastructure milestones since the first Alpha build.';
      crumbName = 'Changelog';
    } else if (route.view === 'legal') {
      const tabLabel =
        route.legalTab === 'privacy'
          ? isId
            ? 'Kebijakan Privasi'
            : 'Privacy Policy'
          : route.legalTab === 'abuse'
            ? isId
              ? 'Lapor Abuse & Bug'
              : 'Report Abuse & Bugs'
            : isId
              ? 'Syarat & Ketentuan'
              : 'Terms of Service';
      title = `${tabLabel} — VZ Menfess`;
      description = isId
        ? `${tabLabel} resmi menfess.vz.gay di bawah kebijakan keselamatan TLD .gay dan ekosistem vz.gay.`
        : `Official ${tabLabel} for menfess.vz.gay under .gay TLD safety standards and the vz.gay ecosystem.`;
      crumbName = tabLabel;
    }

    const canonicalPath =
      route.pathname === '/timeline'
        ? '/'
        : route.pathname === '/'
          ? '/'
          : route.pathname;
    const canonicalUrl = `${SITE_ORIGIN}${canonicalPath}`;

    document.documentElement.lang = isId ? 'id' : 'en';
    document.title = title;

    setMetaTag('name', 'description', description);
    setMetaTag(
      'name',
      'robots',
      isPrivateLink
        ? 'noindex, nofollow, noarchive'
        : 'index, follow, max-image-preview:large, max-snippet:-1'
    );

    setLinkTag('canonical', canonicalUrl);
    if (!isPrivateLink) {
      setLinkTag('alternate', canonicalUrl, 'id');
      setLinkTag('alternate', canonicalUrl, 'en');
      setLinkTag('alternate', canonicalUrl, 'x-default');
    }

    setMetaTag('property', 'og:title', title);
    setMetaTag('property', 'og:description', description);
    setMetaTag('property', 'og:url', canonicalUrl);
    setMetaTag('property', 'og:locale', isId ? 'id_ID' : 'en_US');
    setMetaTag('property', 'og:image', OG_IMAGE_URL);

    setMetaTag('name', 'twitter:title', title);
    setMetaTag('name', 'twitter:description', description);
    setMetaTag('name', 'twitter:url', canonicalUrl);
    setMetaTag('name', 'twitter:image', OG_IMAGE_URL);

    syncBreadcrumbJsonLd(canonicalUrl, isPrivateLink ? null : crumbName, lang);
  }, [
    route.view,
    route.pathname,
    route.inboxUsername,
    route.roomSlug,
    route.privateSlug,
    route.privatePrefix,
    route.legalTab,
    lang,
  ]);
}
