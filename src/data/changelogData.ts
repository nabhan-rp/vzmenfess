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
  version: '0.1.0-alpha.10',
  phaseLabel: {
    id: 'Fase Alpha',
    en: 'Alpha Phase',
  },
  stageSummary: {
    id: 'Pengembangan & pengujian aktif sebelum menuju tahap Beta.',
    en: 'Active development and testing prior to the Beta milestone.',
  },
  releaseDate: '2026-12-09',
  noticeTitle: {
    id: 'Tentang Rilis Alpha VZ Menfess',
    en: 'About the VZ Menfess Alpha Release',
  },
  noticeBody: {
    id: 'menfess.vz.gay saat ini berada di fase Alpha. Fitur inti dapat langsung dicoba, sementara integrasi Akun VZ (accounts.vz.gay), ringkasan dasbor myaccount.vz.gay, dan antarmuka terus disempurnakan dari masukan pengguna.',
    en: 'menfess.vz.gay is currently in its Alpha phase. Core features are live for testing, while VZ Account (accounts.vz.gay) integration, myaccount.vz.gay summaries, and interfaces continue to evolve based on feedback.',
  },
  betaNotes: [
    {
      id: 'Masuk Akun VZ kini terhubung langsung ke accounts.vz.gay dengan menjaga seluruh riwayat menfess dan kotak Q&A pengguna lama tetap utuh.',
      en: 'VZ Account sign-in now connects directly to accounts.vz.gay while seamlessly keeping all legacy menfess posts and Q&A inbox history intact.',
    },
    {
      id: 'Ringkasan jumlah kiriman menfess & pesan Q&A Anda kini terhubung aman ke dasbor myaccount.vz.gay tanpa membuka identitas pengirim anonim.',
      en: 'Your menfess post and Q&A message counts now sync securely with myaccount.vz.gay while preserving full anonymity of all senders.',
    },
    {
      id: 'Penyempurnaan performa mobile, aksesibilitas, serta konsistensi moderasi sebelum memasuki rilis Beta.',
      en: 'Mobile performance tuning, accessibility audits, and moderation refinement ahead of the Beta release.',
    },
  ] as LocalizedText[],
};

export const CHANGELOG_RELEASES: ChangelogRelease[] = [
  {
    version: '0.1.0-alpha.10',
    date: '2026-12-09',
    phase: 'alpha',
    isLatest: true,
    title: {
      id: 'Migrasi Penuh ke Akun VZ (accounts.vz.gay) & Integrasi Dasbor myaccount.vz.gay',
      en: 'Full Migration to VZ Account (accounts.vz.gay) & myaccount.vz.gay Integration',
    },
    summary: {
      id: 'VZ Menfess kini menggunakan Akun VZ resmi di accounts.vz.gay secara penuh, menjaga kesinambungan riwayat kiriman & kotak Q&A pengguna lama, serta menghadirkan tautan profil langsung ke myaccount.vz.gay.',
      en: 'VZ Menfess now signs in directly via official VZ Accounts at accounts.vz.gay, preserves legacy post and Q&A inbox continuity, and links profile management straight to myaccount.vz.gay.',
    },
    entries: [
      {
        id: 'a10-vz-account',
        category: 'security',
        title: {
          id: 'Autentikasi Langsung Akun VZ (accounts.vz.gay)',
          en: 'Direct VZ Account Sign-In (accounts.vz.gay)',
        },
        detail: {
          id: 'Seluruh proses masuk dan pendaftaran beralih langsung ke Akun VZ resmi dengan perlindungan pertukaran kode modern dan pengikatan profil otomatis agar riwayat menfess, kotak Q&A, link privat, dan custom trigger pengguna lama tetap terhubung.',
          en: 'Sign-in and registration now connect directly to official VZ Accounts with modern code verification and automatic profile continuity so legacy posts, Q&A boxes, private links, and custom triggers stay linked.',
        },
      },
      {
        id: 'a10-myaccount',
        category: 'added',
        title: {
          id: 'Tombol Profil myaccount.vz.gay & Ringkasan Aktivitas Aman',
          en: 'myaccount.vz.gay Profile Button & Privacy-Safe Activity Summary',
        },
        detail: {
          id: 'Menambahkan pintasan Profil langsung ke https://myaccount.vz.gay di bilah atas, menu mobile, dan panel akun, serta menyediakan ringkasan jumlah kiriman menfess & pesan Q&A Anda secara privat ke myaccount.vz.gay.',
          en: 'Added direct Profile shortcuts to https://myaccount.vz.gay in the top bar, mobile drawer, and account modal, alongside a private read-only summary of your menfess posts and Q&A counts for myaccount.vz.gay.',
        },
      },
      {
        id: 'a10-privacy-ux',
        category: 'changed',
        title: {
          id: 'Penyederhanaan Antarmuka & Pembaruan Pengaturan @username Khusus Menfess',
          en: 'Cleaner Public Interface & Menfess-Scoped @username Controls',
        },
        detail: {
          id: 'Menyederhanakan tombol Alpha Version di bilah utilitas, memperketat privasi kotak masuk /@username agar hanya bisa dibaca pemilik sah, serta memastikan perubahan @handle di sini hanya berlaku di menfess.vz.gay.',
          en: 'Simplified the Alpha Version indicator in the utility bar, locked /@username personal inboxes strictly to their verified owners, and ensured @handle changes here apply exclusively to menfess.vz.gay.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.9',
    date: '2026-11-29',
    phase: 'alpha',
    isLatest: false,
    title: {
      id: 'Perbaikan Alur Masuk Akun & Pembaruan Instan Aplikasi PWA',
      en: 'Sign-In Flow Reliability & Instant PWA Refresh',
    },
    summary: {
      id: 'Menuntaskan kendala verifikasi sesi dan galat kedaluwarsa setelah kembali dari accounts.vz.gay serta mempercepat pembaruan otomatis aplikasi PWA.',
      en: 'Resolved session verification hangs and expired state errors after returning from accounts.vz.gay alongside faster automatic PWA updates.',
    },
    entries: [
      {
        id: 'a9-session-fix',
        category: 'fixed',
        title: {
          id: 'Pemulihan Sesi Masuk & Tombol Reset Sesi Lokal',
          en: 'Sign-In Recovery & Local Session Reset',
        },
        detail: {
          id: 'Menyelaraskan alamat kembali setelah masuk, membersihkan parameter kedaluwarsa dari bilah alamat secara otomatis, serta menambahkan batas tunggu 8 detik dan tombol Reset Sesi Lokal.',
          en: 'Aligned post-login return paths, automatically stripped stale query parameters from the address bar, and added an 8-second safeguard with a Local Session Reset button.',
        },
      },
      {
        id: 'a9-pwa-cache',
        category: 'changed',
        title: {
          id: 'Pembaruan Instan Bundel PWA Tanpa Memutus Proses Masuk',
          en: 'Instant PWA Updates Without Interrupting Sign-In',
        },
        detail: {
          id: 'Memastikan pengunjung selalu memperoleh pembaruan antarmuka terkini sambil mengecualikan proses masuk accounts.vz.gay dari cache luring.',
          en: 'Ensured returning visitors receive the latest interface right away while keeping accounts.vz.gay sign-in traffic completely uncached.',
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
      id: 'Penguatan Keamanan Menyeluruh & Perbaikan 7 Bug Inti',
      en: 'Comprehensive Security Hardening & 7 Core Bug Fixes',
    },
    summary: {
      id: 'Memperkuat verifikasi identitas terverifikasi, penguncian percobaan PIN berlebih, perlindungan pengiriman lintas asal, dan memperbaiki 7 kendala fungsional lintas modul.',
      en: 'Hardened verified account protection, added PIN brute-force lockout, strengthened cross-origin defenses, and resolved 7 cross-module functional issues.',
    },
    entries: [
      {
        id: 'a8-identity',
        category: 'security',
        title: {
          id: 'Verifikasi Identitas Terverifikasi & Pemetaan Handle Unik',
          en: 'Verified Identity Checks & Unique Handle Protection',
        },
        detail: {
          id: 'Mengganti sesi lokal dengan verifikasi identitas kriptografis penuh dan pemetaan @handle unik khusus VZ Menfess sehingga identitas pengguna tidak dapat dipalsukan.',
          en: 'Replaced local-only sessions with cryptographic identity verification and unique VZ Menfess @handle ownership so accounts cannot be impersonated.',
        },
      },
      {
        id: 'a8-lockout',
        category: 'security',
        title: {
          id: 'Pembatasan Laju Kirim, Enkripsi PIN & Perlindungan Privasi Pesan',
          en: 'Rate Limiting, Hardened PIN Protection & Message Privacy',
        },
        detail: {
          id: 'Menerapkan pembatasan laju untuk mencegah spam, penguncian otomatis setelah 5 kali salah PIN/Kode Pengelola, penyaringan pesan terjadwal/tersembunyi, serta validasi tautan HTTPS publik.',
          en: 'Added anti-spam rate limits, automatic lockout after 5 failed PIN/Management Key attempts, strict filtering of scheduled/hidden items, and public HTTPS-only link validation.',
        },
      },
      {
        id: 'a8-bugs',
        category: 'fixed',
        title: {
          id: 'Perbaikan 7 Bug Fungsional: Terbitkan Sekarang, Cross-Post Q&A & Slow-Mode',
          en: '7 Core Bug Fixes: Publish Now, Q&A Cross-Post & Slow-Mode',
        },
        detail: {
          id: 'Menghubungkan tombol "Terbitkan Sekarang" menfess terjadwal secara penuh, meneruskan teks pertanyaan saat cross-post jawaban Q&A, memperbaiki tampilan pesan lama di Ruang Chat, serta mencegah duplikasi reaksi.',
          en: 'Fully wired scheduled menfess "Publish Now", carried question context into cross-posted Q&A answers, fixed older message pagination in Chat Rooms, and prevented duplicate reactions.',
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
          id: 'Menambahkan Web App Manifest lengkap, ikon PNG 192px/512px, maskable Android, apple-touch-icon 180px iOS, indikator Mode Offline, serta tombol Install App di bilah utilitas & Drawer Mobile dengan panduan khusus iOS Safari, macOS Safari, dan Firefox.',
          en: 'Added a complete Web App Manifest, 192px/512px PNG icons, Android maskable icon, 180px iOS apple-touch-icon, Offline Mode notice, and Install App buttons with tailored iOS/macOS Safari and Firefox guides.',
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
          id: 'Menambahkan navigasi bawah ibu jari untuk 5 modul inti dengan safe-area inset iOS, target sentuh minimal 44px, pencegahan auto-zoom input iOS Safari, serta sinkronisasi warna status bar tema Terang/Gelap.',
          en: 'Added a 5-tab thumb-zone bottom bar with iOS safe-area insets, >=44px touch targets, iOS Safari input auto-zoom prevention, and live Light/Dark theme-color bar sync.',
        },
      },
      {
        id: 'a7-seo',
        category: 'changed',
        title: {
          id: 'SEO Per Rute, Kartu Sosial & Perlindungan Indeks Link Privat',
          en: 'Per-Route SEO, Social Cards & Private Link Noindex Protection',
        },
        detail: {
          id: 'Memperbarui judul, deskripsi, tautan kanonis, dan kartu sosial secara dinamis per halaman serta memastikan seluruh tautan privat (/q/, /m/, /c/, /k/, /s/) tidak diindeks mesin pencari.',
          en: 'Dynamically updates titles, descriptions, canonical URLs, and social cards per page while keeping all private links (/q/, /m/, /c/, /k/, /s/) excluded from search engines.',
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
          id: 'Indikator Alpha Version di Bilah Utilitas',
          en: 'Alpha Version Indicator in Utility Bar',
        },
        detail: {
          id: 'Tombol status Alpha ringkas yang selalu mudah diakses di desktop maupun mobile tanpa mengganggu navigasi utama.',
          en: 'Compact Alpha status trigger accessible across desktop and mobile without crowding the primary top navigation bar.',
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
          id: 'Halaman Changelog (/changelog) & Tautan Footer',
          en: 'Changelog Page (/changelog) & Footer Access Link',
        },
        detail: {
          id: 'Kronologi riwayat perubahan sejak 0.1.0-alpha.1 dilengkapi filter kategori, pencarian real-time, dan tautan akses di footer.',
          en: 'Full release chronology since 0.1.0-alpha.1 featuring category filter tabs, live search, and a footer link.',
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
      id: 'Pengguna Akun VZ kini dapat mereservasi kata trigger unik (3–63 karakter), mengatur izin pakai tag, dan membatasi audiens postingan layaknya grup teman dekat.',
      en: 'VZ Account users can now reserve unique trigger words (3–63 chars), manage tag usage permissions, and scope post readership like close-friends circles.',
    },
    entries: [
      {
        id: 'a5-reserve',
        category: 'added',
        title: {
          id: 'Reservasi Kata Trigger Kustom Unik',
          en: 'Unique Custom Trigger Word Reservations',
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
          id: 'Komposer Linimasa Publik dan tautan privat /m/$slug memuat trigger kustom yang berhak dipakai beserta filter topik otomatis tanpa membocorkan identitas pembuat link privat.',
          en: 'Both the Public Timeline and /m/$slug private boards support authorized custom triggers and automatic topic filtering while keeping private-link creators fully anonymous.',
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
      id: 'Menyelesaikan layar kosong pada tautan privat, memperbaiki encoding /%40 pada Inbox pribadi, memperbaiki rasio kanvas Studio Kartu, dan menambah layar pemulihan otomatis.',
      en: 'Resolved blank screens on private links, fixed /%40 encoding on personal inboxes, corrected Card Studio aspect-ratio previews, and added automatic error recovery.',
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
          id: 'Memperbaiki urutan pemuatan halaman sehingga tautan privat selalu terbuka mulus saat diakses langsung maupun di tab baru.',
          en: 'Fixed page lifecycle ordering so private links always load cleanly when opened directly or in new tabs.',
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
          id: 'Menormalisasi alamat /@username (termasuk username bertitik) secara otomatis agar langsung menampilkan halaman kirim pesan ke tujuan dengan rapi.',
          en: 'Automatically normalizes /@username paths (including dotted handles) so target messaging pages open seamlessly.',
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
          id: 'Menerapkan bingkai rasio aspek eksplisit dengan latar kontras agar perbedaan bentuk kartu langsung terlihat akurat sebelum ekspor PNG 1080p.',
          en: 'Applied explicit aspect-ratio framing with a contrasting backdrop so ratio switches visibly match the 1080p PNG export dimensions.',
        },
      },
    ],
  },
  {
    version: '0.1.0-alpha.3',
    date: '2026-11-28',
    phase: 'alpha',
    title: {
      id: 'Penguncian Domain Resmi menfess.vz.gay & Header Keamanan',
      en: 'Official menfess.vz.gay Domain Lock & Security Headers',
    },
    summary: {
      id: 'Mengunci akses layanan secara eksklusif pada domain resmi menfess.vz.gay dengan perlindungan keamanan modern.',
      en: 'Locked production access exclusively to the official menfess.vz.gay domain with modern security protections.',
    },
    entries: [
      {
        id: 'a3-domain-guard',
        category: 'security',
        title: {
          id: 'Pembatasan Akses Eksklusif menfess.vz.gay',
          en: 'Strict Domain Guard Locked to menfess.vz.gay',
        },
        detail: {
          id: 'Memastikan seluruh layanan hanya dapat diakses melalui domain resmi menfess.vz.gay dengan perlindungan keamanan browser standar.',
          en: 'Ensures the platform is served exclusively on the official menfess.vz.gay domain with hardened browser security headers.',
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
          id: 'Identitas akun pembuat tidak pernah tampil di halaman tautan publik. Kepemilikan diverifikasi lewat perlindungan satu arah, Kode Pengelola Rahasia, dan brankas tersinkron.',
          en: 'Creator identities never appear on shared pages. Ownership is verified through one-way protection, a Secret Management Key, and synced vault access.',
        },
      },
      {
        id: 'a2-controls',
        category: 'added',
        title: {
          id: 'Setelan Visibilitas, Masa Aktif & PIN Opsional',
          en: 'Visibility Controls, Expiry & Optional PIN',
        },
        detail: {
          id: 'Pilihan slug acak/kustom, 3 mode visibilitas (Hanya Pemilik, Terjawab/Disetujui Tampil, Semua Pemegang Link), masa aktif (selamanya/24j/7h/30h), PIN 4–12 karakter, serta tombol tutup manual.',
          en: 'Random or custom slugs, 3 visibility modes (Owner Only, Answered/Approved Public, All Link Holders), expiry presets, 4–12 char PIN protection, and manual close/reopen.',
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
          id: 'Kirim pertanyaan tanpa wajib login ke kolam acak atau halaman pribadi /@username, penerbitan jawaban silang ke Linimasa, serta filter kata blokir pribadi via Akun VZ opsional.',
          en: 'Send questions with zero login to the random pool or personal /@username boxes, cross-post answers to the Timeline, and manage personal muted words with an optional VZ Account.',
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
          id: 'Moderasi anti-kekerasan & sensor data pribadi otomatis, formulir pelaporan terhubung ke support.vz.gay, switcher ekosistem vz.gay, dwibahasa ID/EN, tema Sistem/Terang/Gelap, serta sinkronisasi cepat.',
          en: 'Anti-abuse moderation & one-click PII redaction, abuse reporting integrated with support.vz.gay, vz.gay ecosystem switcher, ID/EN bilingual UI, System/Light/Dark themes, and fast sync.',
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
    changed: { id: 'Pembaruan & Peningkatan', en: 'Updates & Improvements' },
    security: { id: 'Keamanan & Privasi', en: 'Security & Privacy' },
  };
  return labels[category][lang];
}
