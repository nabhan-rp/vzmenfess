import type { Language } from '../types/menfess';

export type ChangelogCategory = 'added' | 'fixed' | 'changed' | 'security';
export type ChangelogFilter = 'all' | 'added' | 'fixed' | 'infra';

export interface LocalizedText {
  id: string;
  en: string;
}

export interface ChangelogEntry {
  id: string;
  category: ChangelogCategory;
  title: LocalizedText;
  detail: LocalizedText;
}

export interface ChangelogRelease {
  version: string;
  date: string;
  phase: 'alpha';
  isLatest?: boolean;
  title: LocalizedText;
  summary: LocalizedText;
  entries: ChangelogEntry[];
}

export const ALPHA_STATUS = {
  version: '0.1.0-alpha.9',
  phaseLabel: {
    id: 'Fase Alpha',
    en: 'Alpha Phase',
  },
  stageSummary: {
    id: 'Pengembangan & pengujian aktif sebelum menuju tahap Beta.',
    en: 'Active development and testing prior to the Beta milestone.',
  },
  releaseDate: '2026-11-29',
  noticeTitle: {
    id: 'Tentang Rilis Alpha VZ Menfess',
    en: 'About the VZ Menfess Alpha Release',
  },
  noticeBody: {
    id: 'menfess.vz.gay saat ini berada di fase Alpha. Fitur inti dapat langsung dicoba, sementara keamanan autentikasi VZ SSO (accounts.vz.gay), basis data D1, dan antarmuka terus disempurnakan dari masukan pengguna.',
    en: 'menfess.vz.gay is currently in its Alpha phase. Core features are live for testing, while VZ SSO (accounts.vz.gay) security, D1 database schemas, and interfaces continue to evolve based on feedback.',
  },
  betaNotes: [
    {
      id: 'Autentikasi VZ SSO kini terhubung resmi ke Auth0 (accounts.vz.gay) dengan verifikasi tanda tangan RS256 JWKS di sisi Cloudflare Worker.',
      en: 'VZ SSO authentication is now integrated with official Auth0 (accounts.vz.gay) and server-side RS256 JWKS verification in Cloudflare Workers.',
    },
    {
      id: 'Pengujian lanjutan Ruang Obrolan Tematik (/rooms), pembatasan laju Cloudflare KV, dan sinkronisasi migrasi tabel sso_profiles di D1 produksi.',
      en: 'Extended production validation for Thematic Chat Rooms (/rooms), Cloudflare KV rate limiting, and D1 sso_profiles migrations.',
    },
    {
      id: 'Penyempurnaan performa mobile, aksesibilitas, serta konsistensi moderasi sebelum memasuki rilis Beta.',
      en: 'Mobile performance tuning, accessibility audits, and moderation refinement ahead of the Beta release.',
    },
  ] as LocalizedText[],
};

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    version: '0.1.0-alpha.9',
    date: '2026-11-29',
    phase: 'alpha',
    isLatest: true,
    title: {
      id: 'Perbaikan Auth0 SSO Infinite Loop, CSP Web Worker & Pembaruan Instan PWA',
      en: 'Auth0 SSO Infinite Loop Fix, CSP Web Worker Support & Instant PWA Refresh',
    },
    summary: {
      id: 'Menuntaskan hang verifikasi sesi dan galat Invalid state setelah kembali dari accounts.vz.gay melalui izin CSP worker-src blob:, penyimpanan sesi localStorage + Refresh Token, penyelarasan URL callback, serta aktivasi cepat Service Worker.',
      en: 'Resolves session verification hangs and Invalid state errors after returning from accounts.vz.gay via CSP worker-src blob: support, localStorage + Refresh Token caching, canonical callback URL alignment, and instant Service Worker activation.',
    },
    entries: [
      {
        id: 'a9-auth0-fix',
        category: 'fixed',
        title: {
          id: 'Perbaikan Deadlock Web Worker Auth0 & Galat Invalid State',
          en: 'Auth0 Web Worker Deadlock & Invalid State Recovery Fix',
        },
        detail: {
          id: 'Menambahkan worker-src/child-src blob: pada CSP Cloudflare Worker agar pertukaran token Auth0 tidak pernah tertahan, beralih ke cacheLocation="localstorage" + Refresh Token tanpa iframe fallback 60 detik, menyelaraskan redirect_uri & logout returnTo ke https://menfess.vz.gay/, serta menambahkan watchdog 8 detik dan tombol Reset Sesi Lokal di modal SSO.',
          en: 'Added worker-src/child-src blob: to Cloudflare Worker CSP so Auth0 token exchange never deadlocks, switched to localStorage + Refresh Token without 60s iframe fallback, aligned redirect_uri & logout returnTo to https://menfess.vz.gay/, and added an 8s watchdog with Reset Local Session recovery in the SSO modal.',
        },
      },
      {
        id: 'a9-pwa-cache',
        category: 'changed',
        title: {
          id: 'Anti-Cache HTML SPA & Aktivasi Instan Service Worker PWA',
          en: 'SPA HTML Cache Revalidation & Instant PWA Service Worker Activation',
        },
        detail: {
          id: 'Menambahkan Cache-Control: no-cache, must-revalidate pada dokumen HTML SPA di Worker, mengaktifkan skipWaiting & clientsClaim di Workbox, mengecualikan accounts.vz.gay dari cache Service Worker (NetworkOnly), serta memuat ulang bundel baru secara aman tanpa memotong callback OAuth.',
          en: 'Enforced Cache-Control: no-cache, must-revalidate on Worker SPA HTML responses, enabled Workbox skipWaiting & clientsClaim, excluded accounts.vz.gay from SW caching (NetworkOnly), and added safe auto-refresh without interrupting active OAuth callbacks.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.8',
    date: '2026-11-29',
    phase: 'alpha',
    isLatest: false,
    title: {
      id: 'Integrasi Resmi Auth0 VZ SSO, Hardening Keamanan Menyeluruh & Perbaikan Bug Inti',
      en: 'Official Auth0 VZ SSO Integration, Comprehensive Security Hardening & Core Bug Fixes',
    },
    summary: {
      id: 'Mengaktifkan autentikasi Auth0 React SDK (accounts.vz.gay) beserta verifikasi JWT RS256 di server, penguncian brute-force PIN berbasis PBKDF2 + Cloudflare KV, proteksi CSRF/CSP, dan perbaikan 7 bug fungsional lintas modul.',
      en: 'Integrates official Auth0 React SDK (accounts.vz.gay) with server-side RS256 JWT verification, PBKDF2 + Cloudflare KV PIN lockout protection, CSRF/CSP hardening, and 7 cross-module functional bug fixes.',
    },
    entries: [
      {
        id: 'a8-auth0',
        category: 'security',
        title: {
          id: 'Integrasi Resmi Auth0 VZ SSO (accounts.vz.gay) & Verifikasi RS256 Server',
          en: 'Official Auth0 VZ SSO (accounts.vz.gay) & Server-Side RS256 Verification',
        },
        detail: {
          id: 'Mengganti sesi lokal dengan Auth0 React SDK resmi serta verifikasi kriptografis RS256 JWKS di Cloudflare Worker, tabel D1 sso_profiles untuk pemetaan handle unik (/api/profile), dan penghapusan header/parameter identitas yang dapat dipalsukan.',
          en: 'Replaced local sessions with the official Auth0 React SDK and Cloudflare Worker RS256 JWKS verification, added the D1 sso_profiles table for unique handle mapping (/api/profile), and removed spoofable identity headers and query parameters.',
        },
      },
      {
        id: 'a8-kv-crypto',
        category: 'security',
        title: {
          id: 'Rate Limiting Cloudflare KV, PBKDF2 PIN Hashing & Perlindungan IDOR/Privasi',
          en: 'Cloudflare KV Rate Limiting, PBKDF2 PIN Hashing & IDOR/Privacy Hardening',
        },
        detail: {
          id: 'Menerapkan pembatasan laju Cloudflare KV di seluruh endpoint tulis dan pengecekan PIN/Manage Key (lockout 5x salah), hashing PIN PBKDF2-SHA256 100k iterasi, penyaringan pesan tersembunyi/terjadwal di server, proteksi CSRF Same-Origin, header HSTS/CSP/X-Frame-Options: DENY, serta validasi URL HTTPS publik.',
          en: 'Added Cloudflare KV rate limiting across all write and PIN/Manage Key endpoints (5-attempt lockout), 100k-iteration PBKDF2-SHA256 PIN hashing, server-side hidden/scheduled message filtering, Same-Origin CSRF checks, HSTS/CSP/X-Frame-Options: DENY headers, and public HTTPS-only URL validation.',
        },
      },
      {
        id: 'a8-bugs',
        category: 'fixed',
        title: {
          id: 'Perbaikan 7 Bug Fungsional: Terbitkan Sekarang, Cross-Post Q&A, Paginasi & Slow-Mode',
          en: '7 Core Bug Fixes: Publish Now, Q&A Cross-Post, Pagination & Server-Side Slow-Mode',
        },
        detail: {
          id: 'Menghubungkan tombol "Terbitkan Sekarang" menfess terjadwal ke D1, meneruskan teks pertanyaan saat cross-post jawaban Q&A, memperbaiki pemotongan pesan ruang chat/balasan lama, validasi slug/parent reply, reset state PIN saat pindah link, dan penegakan slow-mode serta anti-duplikat reaksi di server.',
          en: 'Wired scheduled menfess "Publish Now" to D1, passed question text during Q&A cross-posting, fixed chat room & reply pagination cutoffs, enforced slug/parent validation, reset PIN state on slug change, and enforced slow-mode and reaction deduplication server-side.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.7',
    date: '2026-11-28',
    phase: 'alpha',
    isLatest: false,
    title: {
      id: 'Optimasi SEO Dinamis, PWA Multi-OS & Navigasi Mobile Ergonomis',
      en: 'Dynamic SEO Optimization, Multi-OS PWA & Ergonomic Mobile UX',
    },
    summary: {
      id: 'Menjadikan VZ Menfess siap dipasang sebagai aplikasi PWA di Android, iOS Safari, dan Desktop, memperkuat SEO per rute beserta proteksi noindex tautan privat, serta menambahkan Bottom Tab Bar mobile.',
      en: 'Makes VZ Menfess installable as a PWA across Android, iOS Safari, and Desktop, upgrades per-route SEO with automatic private-link noindex, and adds a thumb-friendly mobile Bottom Tab Bar.',
    },
    entries: [
      {
        id: 'a7-pwa',
        category: 'added',
        title: {
          id: 'PWA Multi-OS & Multi-Browser + Tombol Pasang App',
          en: 'Multi-OS & Multi-Browser PWA + In-App Install Prompt',
        },
        detail: {
          id: 'Menambahkan Web App Manifest lengkap, Service Worker caching aman (bypass /api/*), ikon PNG 192px/512px, maskable Android, apple-touch-icon 180px iOS, indikator Mode Offline, serta tombol Install App di UtilityBar & Drawer Mobile dengan panduan khusus iOS Safari, macOS Safari, dan Firefox.',
          en: 'Added a complete Web App Manifest, API-safe Service Worker caching, 192px/512px PNG icons, Android maskable icon, 180px iOS apple-touch-icon, Offline Mode notice, and Install App buttons in UtilityBar & Mobile Drawer with tailored iOS/macOS Safari and Firefox guides.',
        },
      },
      {
        id: 'a7-mobile',
        category: 'added',
        title: {
          id: 'Bottom Tab Bar Mobile & Ergonomi Sentuh Lintas Perangkat',
          en: 'Mobile Bottom Tab Bar & Cross-Device Touch Ergonomics',
        },
        detail: {
          id: 'Menambahkan navigasi bawah ibu jari untuk 5 modul inti dengan safe-area inset iOS, target sentuh minimal 44px, pencegahan auto-zoom input iOS Safari, tinggi viewport dinamis (dvh) di Ruang Chat & Drawer, serta sinkronisasi warna status bar tema Terang/Gelap.',
          en: 'Added a 5-tab thumb-zone bottom bar with iOS safe-area insets, >=44px touch targets, iOS Safari input auto-zoom prevention, dynamic dvh sizing in Chat Rooms & Drawer, and live Light/Dark theme-color bar sync.',
        },
      },
      {
        id: 'a7-seo',
        category: 'changed',
        title: {
          id: 'SEO Per Rute, OpenGraph Lokal, JSON-LD & Noindex Link Privat',
          en: 'Per-Route SEO, Local OpenGraph Banner, JSON-LD & Private Link Noindex',
        },
        detail: {
          id: 'Memperbarui title, deskripsi, canonical, hreflang ID/EN, BreadcrumbList JSON-LD, dan kartu sosial secara dinamis per rute, memperbaiki URL og-banner.jpg lokal, memperbarui sitemap.xml, serta menambahkan X-Robots-Tag noindex otomatis untuk /q/, /m/, /c/, /k/, dan /s/*.',
          en: 'Dynamically syncs per-route titles, descriptions, canonical URLs, ID/EN hreflang, BreadcrumbList JSON-LD, and social cards, points og-banner.jpg locally, updates sitemap.xml, and enforces automatic X-Robots-Tag noindex on /q/, /m/, /c/, /k/, and /s/*.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.6',
    date: '2026-11-28',
    phase: 'alpha',
    title: {
      id: 'Indikator Status Alpha & Halaman Changelog Interaktif',
      en: 'Alpha Status Indicator & Interactive Changelog Page',
    },
    summary: {
      id: 'Menghadirkan transparansi status pra-rilis langsung di antarmuka beserta kronologi perubahan lengkap sejak awal fase Alpha.',
      en: 'Brings pre-release transparency directly into the interface alongside a complete searchable chronology from the start of Alpha.',
    },
    entries: [
      {
        id: 'a6-indicator',
        category: 'added',
        title: {
          id: 'Indikator Alpha Version di UtilityBar',
          en: 'Alpha Version Indicator in UtilityBar',
        },
        detail: {
          id: 'Tombol status Alpha dengan ikon khusus yang selalu mudah diakses di desktop maupun mobile tanpa mengganggu navigasi utama.',
          en: 'Dedicated Alpha status trigger button accessible across desktop and mobile without crowding the primary top navigation bar.',
        },
      },
      {
        id: 'a6-modal',
        category: 'added',
        title: {
          id: 'Modal Status Pengembangan Alpha',
          en: 'Alpha Development Status Modal',
        },
        detail: {
          id: 'Menampilkan nomor versi terkini, catatan fase Alpha, sorotan rilis terbaru, pintasan ke halaman Changelog lengkap, serta akses cepat lapor bug.',
          en: 'Displays the active version, Alpha phase notes, latest release highlights, a direct link to the full Changelog, and quick bug reporting.',
        },
      },
      {
        id: 'a6-page',
        category: 'added',
        title: {
          id: 'Halaman ChangelogPage (/changelog) & Tautan Footer',
          en: 'ChangelogPage (/changelog) & Footer Access Link',
        },
        detail: {
          id: 'Kronologi riwayat perubahan sejak 0.1.0-alpha.1 dilengkapi filter kategori (Fitur Baru, Perbaikan, Infrastruktur & Keamanan), pencarian real-time, dan tautan akses di footer.',
          en: 'Full release chronology since 0.1.0-alpha.1 featuring category filter tabs (New Features, Fixes, Infrastructure & Security), live search, and a footer link.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.5',
    date: '2026-11-28',
    phase: 'alpha',
    title: {
      id: 'Kata Trigger Kustom (!kata / kata!) & Lingkaran Audiens',
      en: 'Custom Trigger Words (!word / word!) & Audience Circles',
    },
    summary: {
      id: 'Pengguna VZ SSO kini dapat mereservasi kata trigger unik (3–63 karakter), mengatur izin pakai tag, dan membatasi audiens postingan layaknya grup teman dekat.',
      en: 'VZ SSO users can now reserve unique trigger words (3–63 chars), manage tag usage permissions, and scope post readership like close-friends circles.',
    },
    entries: [
      {
        id: 'a5-reserve',
        category: 'added',
        title: {
          id: 'Reservasi Kata Trigger Kustom Unik Khusus VZ SSO',
          en: 'Unique Custom Trigger Word Reservations for VZ SSO',
        },
        detail: {
          id: 'Klaim kata dasar 3–63 karakter (huruf kecil, angka, -, _) dengan cek ketersediaan otomatis. Posisi tanda seru (!kata atau kata!) bersifat kosmetik dan bebas diubah tanpa memengaruhi reservasi unik.',
          en: 'Claim 3–63 character base words (lowercase, numbers, -, _) with live availability checks. Exclamation mark placement (!word or word!) is cosmetic and freely toggleable without splitting uniqueness.',
        },
      },
      {
        id: 'a5-permissions',
        category: 'added',
        title: {
          id: 'Izin Pemakaian Tag & Lingkaran Audiens Postingan',
          en: 'Tag Usage Scopes & Post Audience Circles',
        },
        detail: {
          id: 'Pemilik tag mengatur izin pakai (Hanya Saya, Berbagi ke @username, atau Publik), sementara penulis postingan dapat memilih pembaca: Semua Orang, Sesama Pemakai Trigger (close friends), Orang Tertentu, atau Hanya Saya.',
          en: 'Tag owners control who can post with a trigger (Only Me, Shared with @username, or Public), while post authors choose readers: Everyone, Trigger Circle (close friends), Specific Users, or Only Me.',
        },
      },
      {
        id: 'a5-private-board',
        category: 'added',
        title: {
          id: 'Aktif di Linimasa Publik & Papan Menfess Privat (/m/)',
          en: 'Supported on Public Timeline & Private Menfess Boards (/m/)',
        },
        detail: {
          id: 'Komposer Linimasa Publik dan tautan privat /m/$slug memuat trigger kustom yang berhak dipakai beserta filter topik otomatis tanpa membocorkan identitas SSO pembuat link privat.',
          en: 'Both the Public Timeline and /m/$slug private boards support authorized custom triggers and automatic topic filtering while keeping private-link creators fully anonymous.',
        },
      },
      {
        id: 'a5-api-d1',
        category: 'changed',
        title: {
          id: 'Endpoint /api/triggers & Migrasi Skema Cloudflare D1',
          en: '/api/triggers Endpoint & Cloudflare D1 Schema Migration',
        },
        detail: {
          id: 'Menambahkan tabel custom_triggers, kolom audiens pada menfess_posts, skrip migrasi inkremental, serta fallback aman apabila database produksi belum dimigrasi.',
          en: 'Added the custom_triggers table, audience columns on menfess_posts, an incremental migration script, and safe Worker fallbacks for unmigrated databases.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.4',
    date: '2026-11-28',
    phase: 'alpha',
    title: {
      id: 'Perbaikan Kritis Link Privat, Rute /@username & Pratinjau Kartu',
      en: 'Critical Fixes for Private Links, /@username Routing & Card Preview',
    },
    summary: {
      id: 'Menyelesaikan layar kosong pada tautan privat, memperbaiki encoding /%40 pada Inbox pribadi, memperbaiki rasio kanvas Studio Kartu, dan menambah Error Boundary.',
      en: 'Resolved blank screens on private links, fixed /%40 encoding on personal inboxes, corrected Card Studio aspect-ratio previews, and added an Error Boundary.',
    },
    entries: [
      {
        id: 'a4-private-blank',
        category: 'fixed',
        title: {
          id: 'Layar Kosong pada Tautan Privat (/q/, /m/, /c/, /k/)',
          en: 'Blank Screen on Private Links (/q/, /m/, /c/, /k/)',
        },
        detail: {
          id: 'Memindahkan seluruh hook useMemo di atas kondisi early return sehingga menghilangkan galat render React #310 saat tautan privat dibuka langsung atau di tab baru.',
          en: 'Moved all useMemo hooks above early loading/not-found returns, eliminating React Error #310 when opening private links directly or in new tabs.',
        },
      },
      {
        id: 'a4-at-route',
        category: 'fixed',
        title: {
          id: 'Rute Inbox /@username Berubah ke /%40 & Kembali ke Linimasa',
          en: '/@username Inbox Routes Turning into /%40 & Falling Back Home',
        },
        detail: {
          id: 'Worker kini menyajikan index.html langsung untuk rute SPA (termasuk /@handle dan username bertitik), router mendekode %40 serta menormalisasi URL kembali ke /@handle, dan komposer Inbox tersinkronisasi otomatis.',
          en: 'The Worker now serves index.html directly for SPA routes (including /@handle and dotted handles), the router decodes %40 and normalizes back to /@handle, and the Inbox composer syncs automatically.',
        },
      },
      {
        id: 'a4-card-ratio',
        category: 'fixed',
        title: {
          id: 'Pratinjau Rasio Aspek Studio Kartu Visual (1:1, 4:5, 9:16)',
          en: 'Visual Card Studio Aspect Ratio Preview (1:1, 4:5, 9:16)',
        },
        detail: {
          id: 'Menerapkan bingkai rasio aspek eksplisit dengan latar panggung kontras agar perbedaan bentuk kartu langsung terlihat akurat sebelum ekspor PNG 1080p.',
          en: 'Applied explicit CSS aspect-ratio framing with a contrasting stage backdrop so ratio switches visibly match the 1080p PNG export dimensions.',
        },
      },
      {
        id: 'a4-boundary',
        category: 'added',
        title: {
          id: 'Pengaman AppErrorBoundary Tingkat Aplikasi',
          en: 'Application-Level AppErrorBoundary Recovery',
        },
        detail: {
          id: 'Menampilkan layar pemulihan ramah pengguna (Coba Lagi / Kembali ke Linimasa) agar kesalahan tak terduga tidak pernah menghasilkan layar kosong.',
          en: 'Displays a user-friendly recovery screen (Retry / Back to Timeline) so unexpected runtime issues never produce a blank screen.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.3',
    date: '2026-11-28',
    phase: 'alpha',
    title: {
      id: 'Migrasi Cloudflare Workers + Static Assets & Penguncian Domain',
      en: 'Cloudflare Workers + Static Assets Migration & Strict Domain Lock',
    },
    summary: {
      id: 'Memigrasikan infrastruktur ke Cloudflare Workers terpadu dengan binding D1/KV dan mengunci akses produksi eksklusif pada menfess.vz.gay/*.',
      en: 'Migrated deployment to a unified Cloudflare Worker with Static Assets, D1/KV bindings, and strict production routing locked to menfess.vz.gay/*.',
    },
    entries: [
      {
        id: 'a3-worker',
        category: 'changed',
        title: {
          id: 'Migrasi ke Cloudflare Workers dengan Static Assets (vzmenfess)',
          en: 'Migration to Cloudflare Workers with Static Assets (vzmenfess)',
        },
        detail: {
          id: 'Menyatukan aset statis Vite dan seluruh endpoint API (/api/*) dalam satu Worker kompatibel penuh dengan Cloudflare Workers Builds (npx wrangler deploy) beserta binding D1 dan KV.',
          en: 'Unified Vite static assets and all /api/* endpoints inside a single Worker compatible with Cloudflare Workers Builds (npx wrangler deploy) with D1 and KV bindings.',
        },
      },
      {
        id: 'a3-domain-guard',
        category: 'security',
        title: {
          id: 'Pembatasan Akses Eksklusif menfess.vz.gay/*',
          en: 'Strict Domain Guard Locked to menfess.vz.gay/*',
        },
        detail: {
          id: 'Menonaktifkan subdomain bawaan *.workers.dev dan preview URL publik, serta menolak host selain menfess.vz.gay (kecuali loopback lokal) dengan respons 404 dan header keamanan standar.',
          en: 'Disabled default *.workers.dev and public preview URLs, rejecting non-menfess.vz.gay hosts (except local loopback) with 404 plus hardened security headers.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.2',
    date: '2026-11-28',
    phase: 'alpha',
    title: {
      id: 'Tautan Privat 1 per 1 (/q/, /m/, /c/, /k/) & Anonimitas Pembuat',
      en: 'Shareable Private Links (/q/, /m/, /c/, /k/) & Creator Anonymity',
    },
    summary: {
      id: 'Meluncurkan Hub Link Privat (/s) untuk membuat tautan khusus per fitur dengan kontrol visibilitas, PIN opsional, masa aktif, dan perlindungan identitas pembuat.',
      en: 'Launched the Private Links Hub (/s) for per-feature shareable links with visibility controls, optional PINs, expiry presets, and zero creator identity leaks.',
    },
    entries: [
      {
        id: 'a2-prefixes',
        category: 'added',
        title: {
          id: 'Empat Awalan Rute Privat Khusus per Fitur',
          en: 'Four Distinct Feature Prefixes for Private Links',
        },
        detail: {
          id: 'Mendukung /q/$slug (Kotak Q&A Privat), /m/$slug (Papan Menfess Privat), /c/$slug (Ruang Chat Privat), dan /k/$slug (Kartu Prompt Visual Privat) dengan kompatibilitas balik rute /s/$slug.',
          en: 'Supports /q/$slug (Private Q&A Box), /m/$slug (Private Menfess Board), /c/$slug (Private Chat Room), and /k/$slug (Private Visual Card Prompts) with backward-compatible /s/$slug normalization.',
        },
      },
      {
        id: 'a2-zero-leak',
        category: 'security',
        title: {
          id: 'Anonimitas Mutlak Pembuat Link & Kode Pengelola Rahasia',
          en: 'Zero Creator Identity Leak & Secret Management Key',
        },
        detail: {
          id: 'Identitas akun VZ SSO pembuat tidak pernah tampil di halaman tautan maupun respons publik API. Kepemilikan diverifikasi lewat hash SHA-256, Kode Pengelola Rahasia, dan brankas tersinkron.',
          en: 'Creator VZ SSO identities never appear on shared pages or public API payloads. Ownership is verified via SHA-256 hashes, a Secret Management Key, and synced vault access.',
        },
      },
      {
        id: 'a2-controls',
        category: 'added',
        title: {
          id: 'Setelan Visibilitas, Masa Aktif, PIN Opsional & Persistensi D1',
          en: 'Visibility Controls, Expiry, Optional PIN & D1 Persistence',
        },
        detail: {
          id: 'Pilihan slug acak/kustom, 3 mode visibilitas (Hanya Pemilik, Terjawab/Disetujui Tampil, Semua Pemegang Link), masa aktif (selamanya/24j/7h/30h), PIN 4–12 karakter, tombol tutup manual, dan tabel D1 khusus.',
          en: 'Random or custom slugs, 3 visibility modes (Owner Only, Answered/Approved Public, All Link Holders), expiry presets, 4–12 char PIN protection, manual close/reopen, and dedicated D1 tables.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.1',
    date: '2026-11-28',
    phase: 'alpha',
    title: {
      id: 'Rilis Alpha Perdana VZ Menfess (menfess.vz.gay)',
      en: 'Initial Alpha Release of VZ Menfess (menfess.vz.gay)',
    },
    summary: {
      id: 'Fondasi penuh platform pesan anonim, Inbox Q&A 4 mode privasi, Ruang Obrolan Tematik, Studio Kartu Visual 1080p, dan integrasi ekosistem vz.gay.',
      en: 'Core launch of the anonymous menfess platform, 4-mode Q&A Inbox, Thematic Chat Rooms, 1080p Visual Card Studio, and vz.gay ecosystem integration.',
    },
    entries: [
      {
        id: 'a1-timeline',
        category: 'added',
        title: {
          id: 'Linimasa Publik & Papan Menfess 2 Kolom',
          en: 'Public Timeline & 2-Column Menfess Board',
        },
        detail: {
          id: 'Dilengkapi 6 tag bawaan (fess!, tanya!, curhat!, apresiasi!, kampus!, karya!), 4 mode identitas, balasan berutas, penjadwalan tayang otomatis, lampiran gambar aman, dan pencarian/filter.',
          en: 'Includes 6 built-in triggers (fess!, tanya!, curhat!, apresiasi!, kampus!, karya!), 4 identity modes, threaded replies, scheduled drops, safe image URLs, and live filtering.',
        },
      },
      {
        id: 'a1-inbox',
        category: 'added',
        title: {
          id: 'Inbox Q&A (Kolam Acak 4 Mode & Kotak /@username)',
          en: 'Q&A Inbox (4-Mode Random Pool & /@username Personal Boxes)',
        },
        detail: {
          id: 'Kirim pertanyaan tanpa wajib login ke kolam acak atau halaman pribadi /@username, penerbitan jawaban silang ke Linimasa, serta filter kata blokir pribadi via VZ SSO opsional.',
          en: 'Send questions with zero login to the random pool or personal /@username boxes, cross-post answers to the Timeline, and manage personal muted words with optional VZ SSO.',
        },
      },
      {
        id: 'a1-rooms-cards',
        category: 'added',
        title: {
          id: 'Ruang Obrolan Anonim (/rooms) & Studio Kartu Visual (/cards)',
          en: 'Anonymous Chat Rooms (/rooms) & 1080p Visual Card Studio (/cards)',
        },
        detail: {
          id: '6 kanal tematik bawaan + buat kanal baru, alias anonim acak, kutip balasan, slow-mode, reaksi emoji, serta studio ekspor PNG 1080p dalam 3 rasio (1:1, 4:5, 9:16) dan 4 tema visual.',
          en: '6 default channels + custom room creation, rerollable anonymous aliases, quote replies, slow-mode, emoji reactions, plus a 1080p PNG card studio across 3 aspect ratios and 4 themes.',
        },
      },
      {
        id: 'a1-ecosystem',
        category: 'security',
        title: {
          id: 'Keselamatan TLD .gay, Sensor PII & Integrasi Ekosistem vz.gay',
          en: '.gay TLD Safety Moderation, PII Redaction & vz.gay Integration',
        },
        detail: {
          id: 'Moderasi anti-kekerasan & sensor data pribadi otomatis, formulir pelaporan terhubung ke support.vz.gay, switcher ekosistem vz.gay, dwibahasa ID/EN, tema Sistem/Terang/Gelap, serta penyimpanan hibrida D1 + KV + lokal.',
          en: 'Anti-abuse moderation & one-click PII redaction, abuse reporting integrated with support.vz.gay, vz.gay ecosystem switcher, ID/EN bilingual UI, System/Light/Dark themes, and hybrid D1 + KV + local storage.',
        },
      },
    ],
  },
];

export function matchesChangelogFilter(
  category: ChangelogCategory,
  filter: ChangelogFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'added') return category === 'added';
  if (filter === 'fixed') return category === 'fixed';
  return category === 'changed' || category === 'security';
}

export function getCategoryLabel(category: ChangelogCategory, lang: Language): string {
  const labels: Record<ChangelogCategory, LocalizedText> = {
    added: { id: 'Fitur Baru', en: 'Added' },
    fixed: { id: 'Perbaikan', en: 'Fixed' },
    changed: { id: 'Infrastruktur & Perubahan', en: 'Infrastructure & Changed' },
    security: { id: 'Keamanan & Privasi', en: 'Security & Privacy' },
  };
  return labels[category][lang];
}
