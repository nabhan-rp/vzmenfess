# Changelog — VZ Menfess (`menfess.vz.gay`)

> **Status Rilis:** **Fase Alpha (`0.1.0-alpha.x`)**
> Layanan masih berada dalam tahap pengembangan dan pengujian aktif. Skema basis data, antarmuka, serta rute fitur dapat terus disempurnakan sebelum memasuki tahap Beta dan rilis stabil `1.0.0`.
>
> **Ekosistem:** `vz.gay` · PT Galeri Langkah Bahagia Yuwana (`galbay`)

Format catatan perubahan ini mengikuti konvensi [Keep a Changelog](https://keepachangelog.com/id/1.1.0/) dengan penomoran pra-rilis [Semantic Versioning](https://semver.org/).

---

## [0.1.0-alpha.9] — 2026-11-29

### Diperbaiki & Diubah
- **Auth0 VZ SSO Anti-Hang & Anti-`Invalid state`:** Menambahkan direktif `worker-src 'self' blob:` dan `child-src 'self' blob:` pada `Content-Security-Policy` Cloudflare Worker agar Web Worker Auth0 tidak diblokir, beralih ke `cacheLocation="localstorage"` + Refresh Token dengan batas waktu 10 detik tanpa *silent iframe fallback*, menyelaraskan `redirect_uri` dan `logoutParams.returnTo` ke `https://menfess.vz.gay/`, membersihkan parameter OAuth (`?code`/`?state`/`?error`) secara otomatis, memisahkan sinkronisasi `/api/profile` non-blocking, serta menambahkan *watchdog* 8 detik + tombol **Reset Sesi Lokal** di `SsoModal`.
- **Anti-Cache HTML & Aktivasi Instan PWA Service Worker:** Menerapkan `Cache-Control: no-cache, must-revalidate` untuk dokumen HTML SPA di Worker, mengaktifkan `skipWaiting: true` dan `clientsClaim: true` di Workbox, memastikan `accounts.vz.gay` selalu `NetworkOnly`, serta pembaruan otomatis aman saat Service Worker baru aktif tanpa mengganggu callback OAuth.

---

## [0.1.0-alpha.8] — 2026-11-29

### Keamanan & Autentikasi
- **Integrasi Resmi Auth0 VZ SSO (`accounts.vz.gay`):** Mengintegrasikan `@auth0/auth0-react` (`Auth0Provider` + `useAuth0`) untuk alur Login, Daftar (`screen_hint: "signup"`), dan Logout resmi, dilengkapi verifikasi tanda tangan JWT **RS256 JWKS** di sisi Cloudflare Worker (`/functions/api/_auth.ts`) serta tabel D1 `sso_profiles` (`/api/profile`) untuk pemetaan `@handle` unik yang terikat pada `sub` Auth0.
- **Penghapusan Jalur Pemalsuan Identitas & IDOR:** Menghapus kepercayaan terhadap parameter `?viewer=`, body `actorHandle`/`ownerHandle`, dan header `X-VZ-Owner-Handle`; menyaring pesan `hidden` dan `scheduled` secara ketat di sisi server (`/api/inbox`, `/api/menfess`, `/api/private-links`), serta menegakkan izin kepemilikan berbasis Auth0 pada seluruh mutasi akun.
- **Rate Limiting Cloudflare KV, Lockout Brute-Force & PBKDF2 PIN:** Mengaktifkan pembatasan laju permintaan berbasis `MENFESS_KV` di seluruh endpoint tulis dan verifikasi PIN/Manage Key (lockout otomatis 15 menit setelah 5x salah), meningkatkan hashing PIN ke **PBKDF2-SHA256** (100.000 iterasi + salt acak 16-byte + pepper server), serta menghapus kebocoran `itemCount` saat tautan terkunci.
- **Hardening HTTP, CSRF, CSP & Validasi Input:** Menambahkan pengecekan CSRF *Same-Origin* (`Origin` & `Sec-Fetch-Site`), batas ukuran payload 32 KiB, header `Strict-Transport-Security`, `X-Frame-Options: DENY`, `Content-Security-Policy`, validasi URL gambar **HTTPS publik** (anti-SSRF/host lokal), serta pembersihan `innerHTML` di `LegalPage.tsx`.

### Diperbaiki
- **7 Bug Fungsional & Skalabilitas:** Menghubungkan tombol **Terbitkan Sekarang** menfess terjadwal ke D1 (`publish_now`), meneruskan teks pertanyaan Q&A saat *cross-post* ke Linimasa, mengganti query ruang obrolan & balasan agar tidak terpotong di 150/400/500 data lama, memvalidasi keberadaan ruang/induk balasan & kuota 25 trigger kustom per akun, mereset state PIN saat berganti slug tautan privat, mengambil teks kutipan `replyTo` secara otoritatif dari D1, serta menegakkan `slow_mode_seconds` dan deduplikasi like/reaksi di server.

---

## [0.1.0-alpha.7] — 2026-11-28

### Ditambahkan
- **PWA Multi-OS & Multi-Browser:** Web App Manifest lengkap (`VZ Menfess`, *shortcuts*, `display_override`), Service Worker *auto-update* yang aman untuk `/api/*`, paket ikon PNG standar (`192×192`, `512×512`), ikon *maskable* Android, `apple-touch-icon` PNG `180×180` iOS Safari, indikator **Mode Offline**, serta tombol **Pasang App** di `UtilityBar` dan Drawer Mobile lengkap dengan modal panduan instalasi lintas browser (iOS Safari, macOS Safari, Firefox, Chromium).
- **Navigasi Mobile `MobileBottomNav` & Ergonomi Sentuh:** Bottom Tab Bar khusus mobile untuk 5 modul inti (*Linimasa*, *Privat*, *Inbox*, *Chat*, *Kartu*) dengan `env(safe-area-inset-bottom)`, target sentuh $\ge 44\text{px}$, pencegahan *auto-zoom* input iOS Safari, tinggi viewport dinamis (`100dvh`) pada Drawer dan Ruang Chat, serta sinkronisasi dinamis `<meta name="theme-color">` sesuai tema Terang/Gelap.

### Diubah & Diperbaiki
- **Optimasi SEO Per Rute & Perlindungan Link Privat:** Pembaruan dinamis `<title>`, deskripsi, `canonical`, `hreflang` (`id`/`en`/`x-default`), OpenGraph/Twitter Card memakai `https://menfess.vz.gay/og-banner.jpg`, pengayaan JSON-LD (`WebApplication` + `BreadcrumbList`), pembaruan `sitemap.xml` & `robots.txt`, serta penerapan `noindex, nofollow` otomatis di klien dan header HTTP `X-Robots-Tag` Worker untuk seluruh tautan privat (`/q/*`, `/m/*`, `/c/*`, `/k/*`, `/s/*`).

---

## [0.1.0-alpha.6] — 2026-11-28

### Ditambahkan
- **Indikator `Alpha Version` di `UtilityBar`:** Tombol status pra-rilis dengan ikon dan nomor versi aktif (`v0.1.0-alpha.6`) yang tampil rapi di desktop maupun mobile tanpa mengganggu bilah navigasi utama.
- **Modal Status Pengembangan Alpha (`AlphaStatusModal`):** Menampilkan ringkasan versi terkini, catatan fase Alpha, sorotan pembaruan terbaru, fokus menuju Beta, tombol menuju halaman Changelog lengkap, serta pintasan lapor bug.
- **Halaman `ChangelogPage` (`/changelog`) & Tautan Footer:** Halaman kronologi lengkap sejak `0.1.0-alpha.1` dilengkapi filter kategori perubahan (*Semua*, *Fitur Baru*, *Perbaikan*, *Infrastruktur & Keamanan*), pencarian real-time, dukungan dwibahasa (`ID`/`EN`), serta tautan akses **Changelog (Alpha)** di bagian footer.

---

## [0.1.0-alpha.5] — 2026-11-28

### Ditambahkan
- **Kata Trigger Kustom (`!kata` / `kata!`) Khusus VZ SSO:**
  - Pengguna yang masuk melalui **VZ SSO** dapat mengklaim kata trigger kustom dengan sistem **reservasi unik** layaknya `@username` (panjang **3–63 karakter**, huruf kecil, angka, tanda hubung `-`, atau garis bawah `_`).
  - **Posisi Tanda Seru Kosmetik:** Pemilik bebas memilih tampilan awalan (`!kata`) atau akhiran (`kata!`) dan mengubahnya kapan saja; pengecekan ketersediaan dihitung dari kata dasarnya sehingga `!galbay` dan `galbay!` dianggap satu reservasi yang sama.
  - **Cek Ketersediaan Otomatis:** Pengecekan real-time di modal **Manajer Trigger Kustom** (*Tersedia*, *Sudah dipakai*, *Tag bawaan sistem*, atau *Format tidak valid*), dilengkapi proteksi moderasi keselamatan komunitas.
  - **Izin Pemakaian Tag:** Pemilik dapat mengatur siapa yang boleh memakai trigger: **Hanya Saya (Privat)**, **Berbagi ke `@username`** (daftar anggota lingkaran), atau **Publik** (tampil di daftar tag semua pengunjung seperti tag bawaan).
- **Audiens Postingan & Lingkaran *Close Friends*:**
  - Penulis ber-SSO kini dapat memilih jangkauan pembaca per postingan di Linimasa: **Semua Orang**, **Sesama Pemakai Trigger** (membentuk grup *close friends* berbasis trigger kustom), **Orang Tertentu (`@username`)**, atau **Hanya Saya**.
  - Filter topik di Linimasa otomatis memuat trigger publik serta trigger privat/shared yang berhak diakses pengguna.
  - Integrasi trigger kustom di komposer **Linimasa Publik** dan **Papan Menfess Privat (`/m/$slug`)** tanpa membocorkan identitas SSO pembuat tautan privat.
- **API & Skema Basis Data:**
  - Endpoint baru `/api/triggers` (`GET`, `POST`, `PATCH`, `DELETE`) dan tabel `custom_triggers` di Cloudflare D1.
  - Penambahan kolom audiens (`audience_scope`, `audience_handles_json`, `author_sso_handle`) pada `menfess_posts` dengan *fallback* aman agar database lama tetap berjalan sebelum migrasi dijalankan.
  - Skrip migrasi inkremental `cloudflare/migration_custom_triggers.sql` untuk database produksi yang sudah aktif.

---

## [0.1.0-alpha.4] — 2026-11-28

### Diperbaiki
- **Halaman Link Privat (`/q/$slug`, `/m/$slug`, `/c/$slug`, `/k/$slug`) Layar Kosong:**
  - Memindahkan seluruh pemanggilan *hook* pemrosesan data (`useMemo`) ke atas kondisi *early return* (`loading` / *not found*) sehingga menghilangkan galat render React #310 saat tautan privat dibuka.
- **Tautan Profil Inbox Pribadi (`/@vzteam`, `/@galbay`) Berubah ke `/%40` & Kembali ke Linimasa:**
  - Memperbarui perutean Cloudflare Worker agar rute halaman SPA (termasuk `/@username` dan username bertitik seperti `/@john.doe`) langsung menyajikan `index.html` tanpa pengalihan pengkodean aset statis (`@` tetap utuh di bilah alamat seperti Threads/TikTok).
  - Menambahkan dekode aman `%40` dan normalisasi otomatis alamat `/%40username` kembali ke `/@username` pada router klien, serta menyelaraskan target penerima di komposer Inbox Q&A.
- **Pratinjau Rasio Aspek Studio Kartu Visual (`1:1`, `4:5`, `9:16`):**
  - Mengganti wadah kanvas pratinjau agar menerapkan bingkai rasio aspek CSS eksplisit (`aspect-square`, `aspect-[4/5]`, `aspect-[9/16]`) dengan latar panggung kontras sehingga perubahan bentuk kartu terlihat langsung dan tetap mengekspor PNG 1080p presisi (`1080×1080`, `1080×1350`, `1080×1920`).

### Ditambahkan
- **Pengaman Error Boundary Tingkat Aplikasi:** Tampilan pemulihan ramah pengguna (*Coba Lagi* / *Kembali ke Linimasa*) agar kesalahan tak terduga tidak lagi menghasilkan layar kosong.

---

## [0.1.0-alpha.3] — 2026-11-28

### Diubah
- **Migrasi Infrastruktur ke Cloudflare Workers dengan Static Assets (`vzmenfess`):**
  - Migrasi dari arsitektur Cloudflare Pages ke **Cloudflare Workers + Static Assets** (`wrangler.toml`, `worker/index.ts`) agar kompatibel penuh dengan Cloudflare Workers Builds (`npx wrangler deploy`) sambil tetap memakai binding D1 (`vz_menfess_db`) dan KV (`MENFESS_KV`).
  - Penyatuan seluruh endpoint dinamis (`/api/menfess`, `/api/inbox`, `/api/rooms`, `/api/private-links`) ke satu Worker terpadu dengan header keamanan (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`).

### Keamanan
- **Pembatasan Domain Ketat (`menfess.vz.gay/*`):**
  - Menonaktifkan subdomain bawaan `*.workers.dev` dan URL pratinjau publik (`workers_dev = false`, `preview_urls = false`).
  - Menambahkan penjaga *host* di tingkat Worker yang menolak permintaan di luar `menfess.vz.gay` (kecuali `localhost`/`127.0.0.1` untuk pengembangan lokal) dengan respons `404`.

---

## [0.1.0-alpha.2] — 2026-11-28

### Ditambahkan
- **Tautan Privat yang Dapat Dibagikan 1 per 1 (Hub `/s`):**
  - Setiap jenis fitur memiliki huruf awalan rute tersendiri sebelum `$slug`:
    - `/q/$slug` — **Kotak Pesan & Q&A Privat**
    - `/m/$slug` — **Papan & Linimasa Menfess Privat** (tampilan 2 kolom & linimasa berutas)
    - `/c/$slug` — **Ruang Obrolan Anonim Privat** (alias acak sementara, kutip balasan, *slow-mode*, reaksi emoji)
    - `/k/$slug` — **Kartu Prompt Visual Privat** (kumpulkan jawaban singkat dan ekspor jadi kartu PNG 1080p)
  - Kompatibilitas balik rute `/s/$slug` yang otomatis menormalisasi alamat ke awalan huruf kanoniknya.
- **Anonimitas Mutlak Pembuat Link:**
  - Identitas akun **VZ SSO** pembuat tidak pernah ditampilkan pada halaman tautan yang dibagikan maupun dikirim dalam respons publik API; kepemilikan disimpan melalui hash satu arah (`SHA-256`) dan **Kode Pengelola Rahasia** + sinkronisasi brankas tersembunyi untuk pengguna SSO.
- **Kontrol Keamanan & Pengelolaan Tautan Privat:**
  - Pembuatan slug acak otomatis atau slug kustom opsional.
  - Setelan berbagi & visibilitas yang dapat dikonfigurasi per tautan (**Hanya Pemilik**, **Terjawab / Disetujui Tampil**, atau **Semua Pemegang Link**).
  - Pengaturan masa aktif (**Aktif Selamanya**, 24 jam, 7 hari, 30 hari), **PIN Akses Opsional (4–12 karakter)**, serta tombol **Tutup / Buka Kembali Link** manual kapan saja.
- **Persistensi D1 Link Privat:** Penambahan tabel `private_links` dan `private_link_items` beserta endpoint `/api/private-links` dan fallback brankas peramban lokal.

---

## [0.1.0-alpha.1] — 2026-11-28

### Ditambahkan
- **Rilis Alpha Perdana VZ Menfess (`menfess.vz.gay`):**
  - **Linimasa & Papan Menfess Publik:** Tampilan ganda (*Linimasa Publik* & *Papan Menfess* 2 kolom), 6 tag pemicu bawaan (`fess!`, `tanya!`, `curhat!`, `apresiasi!`, `kampus!`, `karya!`), lampiran gambar dengan proteksi URL & fallback anti-gambar-rusak, balasan berutas bertingkat, penjadwalan tayang (*scheduled drop*), pencarian, dan filter.
  - **Inbox Q&A (Acak & Pribadi per `@username`):** Mendukung penuh **4 mode privasi** (`Anonim → Anonim`, `Anonim → User`, `User → Anonim`, `User → User`), halaman kotak Q&A pribadi `/@username`, penerbitan jawaban silang ke Linimasa, serta pengelolaan kata blokir pribadi via VZ SSO opsional.
  - **Ruang Obrolan Anonim Tematik (`/rooms`):** Antarmuka kanal bergaya komunitas (6 kanal bawaan: `#lobi-anonim`, `#curhat-malam`, `#tanya-apa-aja`, `#diskusi-vz`, `#musik-dan-film`, `#random-santuy`), pembuatan kanal tematik baru, alias anonim acak yang bisa diubah, kutip balasan, reaksi emoji cepat, *slow-mode*, dan pencarian dalam kanal.
  - **Studio Kartu Visual (`/cards`):** Editor kartu siap bagikan dengan ekspor PNG resolusi tinggi 1080p dalam rasio `1:1`, `4:5`, dan `9:16`, 4 tema warna (`VZ Light Slate`, `VZ Midnight Obsidian`, `VZ Cobalt Blue`, `Kertas Editorial`), serta salin teks & kode sematan HTML aman.
  - **Integrasi Ekosistem `vz.gay` & Keselamatan Komunitas:**
    - Kirim pesan tanpa wajib login, dengan **VZ SSO opsional** untuk klaim `@username` dan kelola Inbox.
    - Filter moderasi keselamatan TLD `.gay`, deteksi PII/doxxing otomatis dengan tombol sensor satu klik, serta formulir lapor penyalahgunaan terintegrasi ke `support.vz.gay`.
    - Integrasi tautan cepat ke `links.vz.gay`, `profile.vz.gay`, switcher ekosistem `vz.gay`, halaman hukum (`/legal/terms`, `/legal/privacy`, `/legal/abuse`), dukungan dwibahasa (**ID / EN**), dan tema **Sistem / Terang / Gelap**.
  - **Penyimpanan Hibrida:** Cloudflare D1 (`vz_menfess_db`) + KV (`MENFESS_KV`) dengan *fallback* `localStorage` dan sinkronisasi lintas tab (`BroadcastChannel`).

---

## Catatan Fase Alpha & Hal yang Masih Dikembangkan
- Autentikasi **VZ SSO** saat ini berjalan pada mode integrasi sesi alpha; penghubungan penuh dengan token OAuth/OIDC produksi ekosistem `vz.gay` dijadwalkan menuju fase **Beta**.
- Pengujian lapangan tambahan untuk modul **Ruang Obrolan Tematik (`/rooms`)** serta migrasi tabel D1 terbaru (`custom_triggers` & kolom audiens) pada lingkungan produksi `menfess.vz.gay`.
