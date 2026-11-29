import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  FileWarning,
  Loader2,
  Lock,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { legalTabToPath, type LegalTab } from '../hooks/useMenfessRouter';
import type { AbusePrefill, Language } from '../types/menfess';

interface LegalPageProps {
  lang: Language;
  activeTab: LegalTab;
  onNavigate: (to: string) => void;
  prefill?: AbusePrefill | null;
}

interface SubmittedTicket {
  id: string;
  category: string;
  targetUrl: string;
  reporterEmail: string;
  submittedAt: string;
}

interface TurnstileRenderOptions {
  sitekey: string;
  action?: string;
  theme?: 'light' | 'dark' | 'auto';
  language?: string;
  callback?: (token: string) => void;
  'expired-callback'?: () => void;
  'error-callback'?: () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TICKET_HISTORY_KEY = 'vz_legal_abuse_tickets';
const TURNSTILE_SCRIPT_ID = 'cf-turnstile-api-script';
const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function getSupportApiBaseUrl(): string {
  const raw = import.meta.env.VITE_SUPPORT_API_URL;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim().replace(/\/+$/, '');
  }
  return 'https://support.vz.gay';
}

const DEFAULT_TURNSTILE_SITE_KEY = '0x4AAAAAAGWaOorjmzmCqhEP';

function getTurnstileSiteKey(): string {
  const raw = import.meta.env.VITE_SUPPORT_TURNSTILE_SITE_KEY;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  return DEFAULT_TURNSTILE_SITE_KEY;
}

function normalizeAndValidateTargetUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      Boolean(parsed.username) ||
      Boolean(parsed.password)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildConciseSubject(category: string, validatedUrl: string): string {
  const tag = category.trim().toUpperCase() || 'ABUSE';
  let targetSummary = validatedUrl;
  try {
    const parsed = new URL(validatedUrl);
    const cleanPath = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    targetSummary = `${parsed.host}${cleanPath}${parsed.hash || ''}`;
  } catch {
    // Fallback to raw URL string
  }
  const prefix = `[${tag}] VZ Menfess Report — `;
  const maxTargetLen = Math.max(20, 190 - prefix.length);
  const clippedTarget =
    targetSummary.length > maxTargetLen
      ? `${targetSummary.slice(0, maxTargetLen - 3)}...`
      : targetSummary;
  return `${prefix}${clippedTarget}`.slice(0, 200);
}

const LEGAL_COPY = {
  id: {
    kicker: 'Pusat Kepatuhan & Tata Kelola · menfess.vz.gay',
    title: 'Legal, Privasi & Pelaporan Abuse / DMCA',
    subtitle:
      'Ketentuan penggunaan VZ Menfess, kebijakan privasi pengirim anonim & VZ SSO, serta formulir pelaporan langsung ke support.vz.gay.',
    tabs: {
      terms: 'Syarat & Ketentuan',
      privacy: 'Kebijakan Privasi',
      abuse: 'Lapor Abuse / DMCA',
    },
    termsSections: [
      {
        heading: '1. Ruang Lingkup Layanan VZ Menfess & Naungan Ekosistem',
        body: 'VZ Menfess (menfess.vz.gay) mencakup Papan Menfess Publik, Linimasa Kronologis, Inbox Q&A (4 mode acak dan kotak pribadi /@username), Ruang Obrolan Tematik, dan Studio Kartu Visual di bawah naungan resmi PT Galeri Langkah Bahagia Yuwana (galbay) bersama ekosistem vz.gay.',
      },
      {
        heading: '2. Kepatuhan TLD .gay & Perlindungan Seluruh Makhluk Hidup',
        body: 'Seluruh kiriman anonim, jawaban Q&A, maupun obrolan ruang wajib mematuhi kebijakan registri TLD .gay dan perluasan prinsip non-kekerasan vz.gay untuk melindungi seluruh makhluk hidup (manusia, hewan, serta flora dan fauna). Dilarang keras mengirim ujaran kebencian (anti-LGBTQ+ / SARA), doxxing, perundungan, konten eksploitasi anak (CSAM), kekejaman hewan, narkotika ilegal, senjata api, phishing, atau spam otomatis.',
      },
      {
        heading: '3. Moderasi Keselamatan & Penghapusan Konten',
        body: 'Sistem menerapkan filter moderasi otomatis, batas slow-mode pada kanal obrolan, serta kontrol kata blokir untuk pemilik Inbox pribadi. Tim Trust & Safety berhak menghapus konten atau membatasi akses secara sepihak apabila melanggar hukum maupun ketentuan ekosistem.',
      },
    ],
    privacySections: [
      {
        heading: '1. Privasi Pengirim Anonim (Kirim Tanpa Login)',
        body: 'Pengunjung dapat mengirim menfess, pertanyaan Q&A, dan pesan chat anonim tanpa membuat akun. Pada backend Cloudflare Pages Functions + D1, mitigasi spam menggunakan hash satu arah (SHA-256) bergilir sehingga alamat IP mentah pengirim tidak pernah ditampilkan atau disimpan dalam bentuk terbaca.',
      },
      {
        heading: '2. Sesi VZ SSO Opsional & Kotak Pribadi /@username',
        body: 'Autentikasi VZ SSO (accounts.vz.gay / myaccount.vz.gay) bersifat opsional dan hanya diperlukan bila Anda ingin mengklaim @username, mengelola Inbox Q&A pribadi, mengatur kata blokir khusus, atau menghubungkan tautan ke links.vz.gay dan profile.vz.gay.',
      },
      {
        heading: '3. Penyimpanan Hybrid D1 & Mode Lokal',
        body: 'Saat terhubung ke Cloudflare D1 produksi, kiriman publik disimpan di database edge. Saat berjalan dalam mode fallback lokal, data dan preferensi tema/bahasa disimpan secara lokal di browser Anda.',
      },
    ],
    abuse: {
      heading: 'Formulir Laporan Abuse, Doxxing & DMCA ke VZ Support',
      intro:
        'Laporkan kiriman menfess, pesan Q&A, pesan ruang obrolan, atau tautan yang melanggar aturan keselamatan TLD .gay. Tiket dikirim langsung ke Worker support.vz.gay.',
      categories: [
        { value: 'tld_violation', label: 'Ujaran Kebencian / Perundungan / Pelanggaran TLD .gay' },
        { value: 'spam', label: 'Doxxing / Spam / Penyalahgunaan Menfess atau Chat' },
        { value: 'animal_eco', label: 'Kekerasan terhadap Hewan & Eksploitasi Satwa / Ekologi' },
        { value: 'illegal', label: 'Konten Ilegal / CSAM / Kekerasan (Prioritas Darurat)' },
        { value: 'phishing', label: 'Phishing, Penipuan atau Tautan Berbahaya' },
        { value: 'dmca', label: 'Pelanggaran Hak Cipta / DMCA Takedown' },
      ],
      categoryLabel: 'Jenis Pelanggaran',
      targetUrlLabel: 'URL Kiriman / Kanal Terlapor',
      targetUrlPlaceholder: 'contoh: https://menfess.vz.gay/timeline#mf_... atau /rooms/lobi-anonim',
      reporterNameLabel: 'Nama Pelapor / Pemegang Hak',
      reporterNamePlaceholder: 'Nama lengkap atau perwakilan organisasi',
      reporterEmailLabel: 'Email Kontak Pelapor',
      reporterEmailPlaceholder: 'nama@domain.com',
      detailsLabel: 'Rincian Bukti & Kronologi',
      detailsPlaceholder:
        'Jelaskan lokasi kiriman/pesan terlapor dan alasan pelanggaran secara ringkas...',
      goodFaithLabel:
        'Saya menyatakan dengan itikad baik bahwa informasi dalam laporan ini akurat dan konten terlapor melanggar ketentuan layanan menfess.vz.gay / vz.gay.',
      turnstileLabel: 'Verifikasi Keamanan Cloudflare Turnstile',
      turnstileMissingKeyTitle: 'Kunci Situs Turnstile Belum Dikonfigurasi',
      turnstileMissingKeyDesc:
        'Variabel VITE_SUPPORT_TURNSTILE_SITE_KEY belum diatur pada environment ini. Anda tetap dapat mengirim laporan melalui email abuse@vz.gay.',
      turnstileRequiredError:
        'Selesaikan verifikasi manusia Cloudflare Turnstile terlebih dahulu sebelum mengirim laporan.',
      turnstileLoadError:
        'Widget Cloudflare Turnstile gagal dimuat. Muat ulang tantangan atau gunakan jalur email abuse@vz.gay.',
      refreshTurnstile: 'Muat Ulang Verifikasi',
      submitBtn: 'Kirim Laporan & Buat Nomor Tiket',
      submittingBtn: 'Mengirim Laporan ke VZ Support...',
      validationRequired:
        'Lengkapi URL terlapor (wajib diawali https:// atau http://), nama (maks 120 karakter), email valid, rincian bukti, dan centang pernyataan itikad baik.',
      error400: 'Permintaan ditolak (HTTP 400): Periksa kembali format URL terlapor dan data formulir.',
      error403:
        'Verifikasi keamanan atau izin Origin ditolak (HTTP 403): Ulangi verifikasi Turnstile atau gunakan jalur email abuse@vz.gay.',
      error413: 'Ukuran laporan melebihi batas 16 KiB (HTTP 413). Mohon ringkas rincian laporan.',
      error405_415: 'Kesalahan format protokol API (HTTP 405/415).',
      error503: 'Layanan tiket VZ Support sedang pemeliharaan (HTTP 503). Gunakan email abuse@vz.gay.',
      errorNetwork:
        'Tidak dapat terhubung ke server tiket VZ Support saat ini. Isian Anda tetap tersimpan—coba lagi atau kirim via email abuse@vz.gay.',
      ticketSuccessTitle: 'Laporan Tercatat — Nomor Referensi Resmi Dibuat',
      ticketSuccessDesc:
        'Tiket Anda tersimpan di database VZ Support. Simpan nomor referensi di bawah untuk tindak lanjut tim Trust & Safety.',
      copyTicket: 'Salin ID Tiket',
      copied: 'Tersalin',
      escalateMail: 'Kirim via Email (abuse@vz.gay)',
      escalateSupport: 'Buka Portal support.vz.gay',
      recentHistoryTitle: 'Riwayat Tiket Terverifikasi di Browser Ini',
    },
  },
  en: {
    kicker: 'Compliance & Governance Center · menfess.vz.gay',
    title: 'Legal, Privacy & Abuse / DMCA Reporting',
    subtitle:
      'VZ Menfess Terms of Service, anonymous sender & VZ SSO Privacy Policy, and direct Abuse/DMCA intake to support.vz.gay.',
    tabs: {
      terms: 'Terms of Service',
      privacy: 'Privacy Policy',
      abuse: 'Abuse / DMCA Report',
    },
    termsSections: [
      {
        heading: '1. Scope of VZ Menfess & Corporate Umbrella',
        body: 'VZ Menfess (menfess.vz.gay) covers the Public Menfess Board, Chronological Timeline, 4-Mode & Personal /@username Q&A Inbox, Thematic Chat Rooms, and Visual Card Studio operated under PT Galeri Langkah Bahagia Yuwana (galbay) within the vz.gay ecosystem.',
      },
      {
        heading: '2. .gay TLD Compliance & Protection for All Living Beings',
        body: 'All anonymous posts, Q&A answers, and chat room messages must comply with .gay registry policies and vz.gay expanded non-violence standards protecting all living beings (humans, animals, and protected wildlife). Hate speech, harassment, doxxing, CSAM, animal cruelty, illegal drugs, weapons, phishing, and automated spam are strictly forbidden.',
      },
      {
        heading: '3. Automated Safety Filters & Content Removal',
        body: 'The platform enforces real-time safety moderation, chat channel slow-mode limits, and personal inbox blocked-word filters. Trust & Safety may remove violating content immediately upon review.',
      },
    ],
    privacySections: [
      {
        heading: '1. Anonymous Sender Privacy (No Login Required)',
        body: 'Visitors can publish menfess posts, send Q&A questions, and join thematic chat rooms without signing in. On the Cloudflare Pages Functions + D1 backend, anti-spam protection uses a rotating one-way SHA-256 hash so raw sender IP addresses are never exposed or stored in plaintext.',
      },
      {
        heading: '2. Optional VZ SSO & Personal /@username Boxes',
        body: 'VZ SSO sign-in (accounts.vz.gay / myaccount.vz.gay) is optional and only needed to claim a @username, manage your personal Q&A inbox, set custom muted words, or link with links.vz.gay and profile.vz.gay.',
      },
      {
        heading: '3. Hybrid Cloudflare D1 & Local Storage Mode',
        body: 'When bound to production Cloudflare D1, public posts and rooms persist in the edge database. In local fallback mode, entries and theme/language preferences stay locally in your browser.',
      },
    ],
    abuse: {
      heading: 'Abuse, Doxxing & DMCA Intake to VZ Support',
      intro:
        'Report any menfess post, Q&A entry, chat room message, or link violating .gay TLD safety standards. Reports submit directly to the support.vz.gay Worker.',
      categories: [
        { value: 'tld_violation', label: 'Hate Speech / Harassment / .gay TLD Policy Violation' },
        { value: 'spam', label: 'Doxxing / Spam / Menfess or Chat Abuse' },
        { value: 'animal_eco', label: 'Animal Cruelty & Wildlife / Ecological Harm' },
        { value: 'illegal', label: 'Illegal Content / CSAM / Violence (Urgent)' },
        { value: 'phishing', label: 'Phishing, Fraud or Malicious Links' },
        { value: 'dmca', label: 'Copyright Infringement / DMCA Takedown' },
      ],
      categoryLabel: 'Violation Category',
      targetUrlLabel: 'Reported Post / Channel URL',
      targetUrlPlaceholder: 'e.g. https://menfess.vz.gay/timeline#mf_... or /rooms/lobi-anonim',
      reporterNameLabel: 'Reporter / Rights Holder Name',
      reporterNamePlaceholder: 'Full name or organization representative',
      reporterEmailLabel: 'Reporter Contact Email',
      reporterEmailPlaceholder: 'name@domain.com',
      detailsLabel: 'Evidence & Description',
      detailsPlaceholder:
        'Describe the offending message, context, or policy violation details...',
      goodFaithLabel:
        'I state in good faith that this report is accurate and that the reported material violates menfess.vz.gay / vz.gay Terms of Service.',
      turnstileLabel: 'Cloudflare Turnstile Human Verification',
      turnstileMissingKeyTitle: 'Turnstile Site Key Not Configured',
      turnstileMissingKeyDesc:
        'VITE_SUPPORT_TURNSTILE_SITE_KEY is unset in this environment. You can still escalate via abuse@vz.gay below.',
      turnstileRequiredError:
        'Please complete the Cloudflare Turnstile verification challenge before submitting.',
      turnstileLoadError:
        'The Cloudflare Turnstile widget failed to load. Please refresh or use abuse@vz.gay.',
      refreshTurnstile: 'Refresh Verification',
      submitBtn: 'Submit Report & Generate Ticket ID',
      submittingBtn: 'Submitting Report to VZ Support...',
      validationRequired:
        'Please enter a valid target URL (https:// or http://), reporter name, valid email, details, and check the good-faith statement.',
      error400: 'Invalid report data (HTTP 400): Please verify the target URL and form fields.',
      error403:
        'Turnstile or Origin check failed (HTTP 403): Please complete the refreshed verification or email abuse@vz.gay.',
      error413: 'Payload exceeds the 16 KiB Worker limit (HTTP 413). Please shorten details.',
      error405_415: 'Protocol or content-type mismatch (HTTP 405/415).',
      error503: 'VZ Support ticket service is unavailable (HTTP 503). Please use abuse@vz.gay.',
      errorNetwork:
        'Could not reach VZ Support API right now. Your input is preserved—retry or send via abuse@vz.gay.',
      ticketSuccessTitle: 'Report Recorded — Official Ticket Reference Created',
      ticketSuccessDesc:
        'Your report has been saved to VZ Support. Keep the reference ID below for Trust & Safety follow-up.',
      copyTicket: 'Copy Ticket ID',
      copied: 'Copied',
      escalateMail: 'Send via Email (abuse@vz.gay)',
      escalateSupport: 'Open support.vz.gay Portal',
      recentHistoryTitle: 'Verified Tickets Submitted in This Browser',
    },
  },
} as const;

export function LegalPage({ lang, activeTab, onNavigate, prefill }: LegalPageProps) {
  const t = LEGAL_COPY[lang];
  const turnstileSiteKey = getTurnstileSiteKey();
  const supportApiBaseUrl = getSupportApiBaseUrl();

  const [category, setCategory] = useState(prefill?.category || 'tld_violation');
  const [targetUrl, setTargetUrl] = useState(prefill?.targetUrl || '');
  const [reporterName, setReporterName] = useState('');
  const [reporterEmail, setReporterEmail] = useState('');
  const [details, setDetails] = useState(prefill?.details || '');
  const [goodFaith, setGoodFaith] = useState(false);

  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileError, setTurnstileError] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [latestTicket, setLatestTicket] = useState<SubmittedTicket | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.targetUrl) setTargetUrl(prefill.targetUrl);
    if (prefill.category) setCategory(prefill.category);
    if (prefill.details) setDetails(prefill.details);
  }, [prefill]);

  const [history, setHistory] = useState<SubmittedTicket[]>(() => {
    try {
      const raw = localStorage.getItem(TICKET_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });

  const resetTurnstileWidget = useCallback(() => {
    setTurnstileToken('');
    setTurnstileError(false);
    if (window.turnstile && turnstileWidgetIdRef.current) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current);
      } catch {
        // Ignore reset error
      }
    }
  }, []);

  const renderTurnstileWidget = useCallback(() => {
    if (!turnstileSiteKey || !turnstileContainerRef.current || !window.turnstile) return;

    if (turnstileWidgetIdRef.current) {
      try {
        window.turnstile.remove(turnstileWidgetIdRef.current);
      } catch {
        // Ignore remove error
      }
      turnstileWidgetIdRef.current = null;
    }

    turnstileContainerRef.current.replaceChildren();
    const isDark = document.documentElement.classList.contains('dark');

    try {
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileContainerRef.current, {
        sitekey: turnstileSiteKey,
        action: 'abuse_report',
        theme: isDark ? 'dark' : 'light',
        language: lang,
        callback: (token: string) => {
          setTurnstileToken(token);
          setTurnstileError(false);
        },
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => {
          setTurnstileToken('');
          setTurnstileError(true);
        },
      });
    } catch {
      setTurnstileError(true);
    }
  }, [lang, turnstileSiteKey]);

  useEffect(() => {
    setFormError('');
  }, [activeTab]);

  useEffect(() => {
    if (activeTab !== 'abuse' || !turnstileSiteKey) return;

    setTurnstileToken('');
    setTurnstileError(false);

    if (window.turnstile) {
      renderTurnstileWidget();
      return () => {
        if (window.turnstile && turnstileWidgetIdRef.current) {
          try {
            window.turnstile.remove(turnstileWidgetIdRef.current);
          } catch {
            // Ignore cleanup
          }
          turnstileWidgetIdRef.current = null;
        }
      };
    }

    let script = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    const handleLoad = () => renderTurnstileWidget();
    const handleError = () => setTurnstileError(true);

    if (!script) {
      script = document.createElement('script');
      script.id = TURNSTILE_SCRIPT_ID;
      script.src = TURNSTILE_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    script.addEventListener('load', handleLoad);
    script.addEventListener('error', handleError);

    return () => {
      script?.removeEventListener('load', handleLoad);
      script?.removeEventListener('error', handleError);
      if (window.turnstile && turnstileWidgetIdRef.current) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Ignore cleanup
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [activeTab, turnstileSiteKey, renderTurnstileWidget]);

  const handleSubmitAbuse = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const trimmedName = reporterName.trim();
    const trimmedEmail = reporterEmail.trim();
    const trimmedDetails = details.trim();
    const validatedTargetUrl = normalizeAndValidateTargetUrl(targetUrl);

    if (
      !validatedTargetUrl ||
      !trimmedName ||
      trimmedName.length > 120 ||
      !emailPattern.test(trimmedEmail) ||
      trimmedEmail.length > 254 ||
      !trimmedDetails ||
      trimmedDetails.length > 10000 ||
      !goodFaith
    ) {
      setFormError(t.abuse.validationRequired);
      return;
    }

    if (!turnstileSiteKey) {
      setFormError(t.abuse.turnstileMissingKeyDesc);
      return;
    }

    if (!turnstileToken) {
      setFormError(t.abuse.turnstileRequiredError);
      return;
    }

    setFormError('');
    setLatestTicket(null);
    setIsSubmitting(true);

    const subject = buildConciseSubject(category, validatedTargetUrl);
    const requestBodyJson = JSON.stringify({
      customerName: trimmedName,
      reporterEmail: trimmedEmail,
      subject,
      body: trimmedDetails,
      category,
      targetUrl: validatedTargetUrl,
      turnstileToken,
    });

    if (new TextEncoder().encode(requestBodyJson).byteLength > 16 * 1024) {
      setIsSubmitting(false);
      setFormError(t.abuse.error413);
      return;
    }

    try {
      const response = await fetch(`${supportApiBaseUrl}/api/public/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBodyJson,
      });

      let data: { ok?: boolean; ticket?: { id?: number; reference?: string } } | null = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      const serverReference =
        typeof data?.ticket?.reference === 'string' ? data.ticket.reference.trim() : '';

      if (response.status === 201 && data?.ok === true && serverReference.length > 0) {
        const ticket: SubmittedTicket = {
          id: serverReference,
          category,
          targetUrl: validatedTargetUrl,
          reporterEmail: trimmedEmail,
          submittedAt: new Date().toISOString().slice(0, 10),
        };
        const nextHistory = [ticket, ...history].slice(0, 5);
        setHistory(nextHistory);
        setLatestTicket(ticket);
        try {
          localStorage.setItem(TICKET_HISTORY_KEY, JSON.stringify(nextHistory));
        } catch {
          // Ignore storage error
        }
        setTargetUrl('');
        setDetails('');
        setGoodFaith(false);
        resetTurnstileWidget();
        return;
      }

      resetTurnstileWidget();
      if (response.status === 400) setFormError(t.abuse.error400);
      else if (response.status === 403) setFormError(t.abuse.error403);
      else if (response.status === 413) setFormError(t.abuse.error413);
      else if (response.status === 405 || response.status === 415) setFormError(t.abuse.error405_415);
      else if (response.status === 503) setFormError(t.abuse.error503);
      else setFormError(t.abuse.errorNetwork);
    } catch {
      resetTurnstileWidget();
      setFormError(t.abuse.errorNetwork);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyTicket = async (id: string) => {
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const tabItems: { id: LegalTab; label: string; icon: typeof Scale }[] = [
    { id: 'terms', label: t.tabs.terms, icon: Scale },
    { id: 'privacy', label: t.tabs.privacy, icon: Lock },
    { id: 'abuse', label: t.tabs.abuse, icon: FileWarning },
  ];

  const draftMailtoSubject = `[VZ Menfess] ${category.toUpperCase()} Report${
    targetUrl.trim() ? `: ${targetUrl.trim()}` : ''
  }`;
  const draftMailtoBody = [
    `Category: ${category}`,
    `Target URL: ${targetUrl.trim() || '-'}`,
    `Reporter Name: ${reporterName.trim() || '-'}`,
    `Reporter Email: ${reporterEmail.trim() || '-'}`,
    '',
    'Evidence & Details:',
    details.trim() || '-',
  ].join('\n');

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-12">
      <div className="max-w-3xl">
        <p className="font-mono text-xs text-blue-600 dark:text-blue-400">{t.kicker}</p>
        <h1 className="mt-1.5 font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          {t.title}
        </h1>
        <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          {t.subtitle}
        </p>
      </div>

      <div
        role="tablist"
        aria-label={t.title}
        className="mt-7 inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#151922] border border-slate-200/80 dark:border-[#232732]"
      >
        {tabItems.map((tab) => {
          const active = activeTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onNavigate(legalTabToPath(tab.id))}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        {activeTab === 'terms' && (
          <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] divide-y divide-slate-200/80 dark:divide-[#232732]">
            {t.termsSections.map((sec) => (
              <div key={sec.heading} className="p-6 sm:p-7">
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                  {sec.heading}
                </h2>
                <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                  {sec.body}
                </p>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'privacy' && (
          <div className="rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] divide-y divide-slate-200/80 dark:divide-[#232732]">
            {t.privacySections.map((sec) => (
              <div key={sec.heading} className="p-6 sm:p-7">
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900 dark:text-white">
                  {sec.heading}
                </h2>
                <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                  {sec.body}
                </p>
              </div>
            ))}
          </div>
        )}

        {activeTab === 'abuse' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 p-6 sm:p-7 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732]">
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {t.abuse.heading}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {t.abuse.intro}
              </p>

              {latestTicket && (
                <div className="mt-5 p-4 sm:p-5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900/60 space-y-3">
                  <div className="flex items-start gap-2.5 text-emerald-900 dark:text-emerald-300">
                    <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                    <div>
                      <h3 className="font-display text-sm font-semibold">
                        {t.abuse.ticketSuccessTitle}
                      </h3>
                      <p className="mt-1 text-xs sm:text-sm leading-relaxed">
                        {t.abuse.ticketSuccessDesc}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-white dark:bg-[#0E1117] border border-emerald-200/80 dark:border-emerald-900/50">
                    <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                      {latestTicket.id}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyTicket(latestTicket.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>
                        {copiedId === latestTicket.id ? t.abuse.copied : t.abuse.copyTicket}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmitAbuse} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="abuse-category"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {t.abuse.categoryLabel}
                  </label>
                  <select
                    id="abuse-category"
                    value={category}
                    disabled={isSubmitting}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1.5 w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  >
                    {t.abuse.categories.map((cat) => (
                      <option key={cat.value} value={cat.value}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="abuse-target-url"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {t.abuse.targetUrlLabel}
                  </label>
                  <input
                    id="abuse-target-url"
                    type="url"
                    required
                    maxLength={2048}
                    disabled={isSubmitting}
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    placeholder={t.abuse.targetUrlPlaceholder}
                    className="mt-1.5 w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="abuse-reporter-name"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      {t.abuse.reporterNameLabel}
                    </label>
                    <input
                      id="abuse-reporter-name"
                      type="text"
                      required
                      maxLength={120}
                      disabled={isSubmitting}
                      value={reporterName}
                      onChange={(e) => setReporterName(e.target.value)}
                      placeholder={t.abuse.reporterNamePlaceholder}
                      className="mt-1.5 w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="abuse-reporter-email"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      {t.abuse.reporterEmailLabel}
                    </label>
                    <input
                      id="abuse-reporter-email"
                      type="email"
                      required
                      maxLength={254}
                      disabled={isSubmitting}
                      value={reporterEmail}
                      onChange={(e) => setReporterEmail(e.target.value)}
                      placeholder={t.abuse.reporterEmailPlaceholder}
                      className="mt-1.5 w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="abuse-details"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {t.abuse.detailsLabel}
                  </label>
                  <textarea
                    id="abuse-details"
                    rows={4}
                    required
                    maxLength={10000}
                    disabled={isSubmitting}
                    value={details}
                    onChange={(e) => setDetails(e.target.value)}
                    placeholder={t.abuse.detailsPlaceholder}
                    className="mt-1.5 w-full px-3.5 py-2.5 text-sm rounded-lg bg-white dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={isSubmitting}
                    checked={goodFaith}
                    onChange={(e) => setGoodFaith(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-600 shrink-0"
                  />
                  <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {t.abuse.goodFaithLabel}
                  </span>
                </label>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0E1117] border border-slate-200 dark:border-[#232732] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>{t.abuse.turnstileLabel}</span>
                    </span>
                    {turnstileSiteKey && (
                      <button
                        type="button"
                        onClick={resetTurnstileWidget}
                        disabled={isSubmitting}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-blue-600 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t.abuse.refreshTurnstile}</span>
                      </button>
                    )}
                  </div>

                  {turnstileSiteKey ? (
                    <div>
                      <div ref={turnstileContainerRef} className="min-h-[65px]" />
                      {turnstileError && (
                        <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">
                          {t.abuse.turnstileLoadError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-amber-800 dark:text-amber-300">
                      {t.abuse.turnstileMissingKeyDesc}
                    </p>
                  )}
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="p-4 rounded-xl bg-rose-50/80 dark:bg-rose-950/25 border border-rose-200 dark:border-rose-900/60 space-y-3"
                  >
                    <div className="flex items-start gap-2.5 text-rose-800 dark:text-rose-300">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <p className="text-xs sm:text-sm font-medium leading-relaxed">{formError}</p>
                    </div>
                    <div className="pl-6">
                      <a
                        href={`mailto:abuse@vz.gay?subject=${encodeURIComponent(draftMailtoSubject)}&body=${encodeURIComponent(draftMailtoBody)}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-[#181D27] border border-rose-200 dark:border-rose-900/60 rounded-lg"
                      >
                        <span>{t.abuse.escalateMail}</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting || !turnstileSiteKey}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{t.abuse.submittingBtn}</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" />
                      <span>{t.abuse.submitBtn}</span>
                    </>
                  )}
                </button>
              </form>
            </div>

            <div className="lg:col-span-4 space-y-4">
              <div className="p-5 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] space-y-3">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  {lang === 'id' ? 'Jalur Trust & Safety Terpusat' : 'Centralized Trust & Safety'}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {lang === 'id'
                    ? 'Seluruh laporan dari menfess.vz.gay (Linimasa, Inbox Q&A, maupun Ruang Chat) langsung tercatat pada portal dukungan resmi support.vz.gay.'
                    : 'All reports from menfess.vz.gay (Timeline, Q&A Inbox, and Chat Rooms) are routed directly into the official support.vz.gay helpdesk.'}
                </p>
                <div className="pt-2 border-t border-slate-100 dark:border-[#1E232D] space-y-2 text-xs font-mono">
                  <a
                    href="mailto:abuse@vz.gay"
                    className="flex items-center justify-between text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <span>abuse@vz.gay</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                  <a
                    href={supportApiBaseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <span>support.vz.gay</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              {history.length > 0 && (
                <div className="p-5 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] space-y-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    {t.abuse.recentHistoryTitle}
                  </h3>
                  <div className="divide-y divide-slate-100 dark:divide-[#1E232D]">
                    {history.map((item) => (
                      <div key={item.id} className="py-2.5 first:pt-0 last:pb-0 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <a
                            href={`${supportApiBaseUrl}/?ref=${encodeURIComponent(item.id)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono font-semibold text-blue-600 dark:text-blue-400 hover:underline tabular-nums"
                          >
                            <span>{item.id}</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </a>
                          <span className="font-mono text-slate-400 tabular-nums">
                            {item.submittedAt}
                          </span>
                        </div>
                        <p className="mt-0.5 text-slate-500 dark:text-slate-400 truncate">
                          {item.targetUrl}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
