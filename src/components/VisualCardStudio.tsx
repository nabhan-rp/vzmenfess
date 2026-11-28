import { useEffect, useRef, useState } from 'react';
import { Check, Code2, Copy, Download, RotateCcw } from 'lucide-react';
import { getModeLabel, MENFESS_COPY } from '../data/menfessI18n';
import { isValidHttpUrl } from '../lib/moderation';
import type { InteractionMode, Language, VisualCardDraft } from '../types/menfess';

interface VisualCardStudioProps {
  lang: Language;
  initialDraft: VisualCardDraft | null;
}

type CardRatio = 'square' | 'portrait' | 'story';
type CardThemeId = 'vz_light' | 'vz_dark' | 'vz_cobalt' | 'vz_paper';

const RATIO_SPECS: Record<
  CardRatio,
  {
    width: number;
    height: number;
    shortRatio: string;
    labelId: string;
    labelEn: string;
    frameClass: string;
  }
> = {
  square: {
    width: 1080,
    height: 1080,
    shortRatio: '1:1',
    labelId: '1:1 Persegi',
    labelEn: '1:1 Square',
    frameClass: 'w-full max-w-[440px] aspect-square',
  },
  portrait: {
    width: 1080,
    height: 1350,
    shortRatio: '4:5',
    labelId: '4:5 Potret',
    labelEn: '4:5 Portrait',
    frameClass: 'w-full max-w-[360px] aspect-[4/5]',
  },
  story: {
    width: 1080,
    height: 1920,
    shortRatio: '9:16',
    labelId: '9:16 Story',
    labelEn: '9:16 Story',
    frameClass: 'w-full max-w-[270px] aspect-[9/16]',
  },
};

const CARD_THEMES: Record<
  CardThemeId,
  {
    nameId: string;
    nameEn: string;
    bg: string;
    cardBg: string;
    border: string;
    titleColor: string;
    bodyColor: string;
    mutedColor: string;
    accentColor: string;
    replyBg: string;
  }
> = {
  vz_light: {
    nameId: 'VZ Light Slate',
    nameEn: 'VZ Light Slate',
    bg: '#FAFAFA',
    cardBg: '#FFFFFF',
    border: '#E2E8F0',
    titleColor: '#0F172A',
    bodyColor: '#1E293B',
    mutedColor: '#64748B',
    accentColor: '#2563EB',
    replyBg: '#F8FAFC',
  },
  vz_dark: {
    nameId: 'VZ Midnight Obsidian',
    nameEn: 'VZ Midnight Obsidian',
    bg: '#0B0D11',
    cardBg: '#13161C',
    border: '#232732',
    titleColor: '#F8FAFC',
    bodyColor: '#E2E8F0',
    mutedColor: '#94A3B8',
    accentColor: '#3B82F6',
    replyBg: '#0E1117',
  },
  vz_cobalt: {
    nameId: 'VZ Cobalt Blue',
    nameEn: 'VZ Cobalt Blue',
    bg: '#0F172A',
    cardBg: '#1D4ED8',
    border: '#3B82F6',
    titleColor: '#FFFFFF',
    bodyColor: '#F8FAFC',
    mutedColor: '#DBEAFE',
    accentColor: '#93C5FD',
    replyBg: '#1E40AF',
  },
  vz_paper: {
    nameId: 'Kertas Editorial',
    nameEn: 'Editorial Paper',
    bg: '#F4F4F5',
    cardBg: '#FFFFFF',
    border: '#D4D4D8',
    titleColor: '#18181B',
    bodyColor: '#27272A',
    mutedColor: '#71717A',
    accentColor: '#1D4ED8',
    replyBg: '#FAFAFA',
  },
};

const DEFAULT_SAMPLE: VisualCardDraft = {
  sourceType: 'menfess',
  mode: 'anon_to_user',
  fromLabel: 'Anonim',
  toLabel: '@vzteam',
  triggerTag: 'apresiasi!',
  message:
    'Terima kasih sudah menjaga ekosistem vz.gay tetap bersih, cepat, dan aman buat komunitas berbagi cerita.',
  replyText:
    'Terima kasih kembali! Tautan kotak Q&A Anda kini bisa langsung dipasang di links.vz.gay dan profile.vz.gay.',
  replyAuthor: '@vzteam',
  timestampLabel: 'Hari ini',
  shareUrl: 'https://menfess.vz.gay/',
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let currentLine = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${currentLine} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = words[i];
      }
    }
    lines.push(currentLine);
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function VisualCardStudio({ lang, initialDraft }: VisualCardStudioProps) {
  const t = MENFESS_COPY[lang].cards;
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [ratio, setRatio] = useState<CardRatio>('square');
  const [themeId, setThemeId] = useState<CardThemeId>('vz_dark');
  const [draft, setDraft] = useState<VisualCardDraft>(initialDraft || DEFAULT_SAMPLE);
  const [copiedState, setCopiedState] = useState<'text' | 'embed' | null>(null);

  useEffect(() => {
    if (initialDraft) {
      setDraft(initialDraft);
    }
  }, [initialDraft]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const spec = RATIO_SPECS[ratio];
    const theme = CARD_THEMES[themeId];
    canvas.width = spec.width;
    canvas.height = spec.height;

    // 1. Background canvas
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, spec.width, spec.height);

    // Subtle geometric hairline grid accent (restrained)
    ctx.strokeStyle = theme.border;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 1;
    for (let x = 90; x < spec.width; x += 180) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, spec.height);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 2. Main Elevated Card Frame
    const padX = ratio === 'story' ? 76 : 84;
    const padY = ratio === 'story' ? 190 : ratio === 'portrait' ? 112 : 84;
    const cardW = spec.width - padX * 2;
    const cardH = spec.height - padY * 2;

    drawRoundedRect(ctx, padX, padY, cardW, cardH, 32);
    ctx.fillStyle = theme.cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = theme.border;
    ctx.stroke();

    // Inner layout coordinates
    const innerX = padX + 64;
    const innerW = cardW - 128;
    let cursorY = padY + 76;

    // Header brand + trigger line
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = theme.titleColor;
    ctx.fillText('menfess.vz.gay', innerX, cursorY);

    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillStyle = theme.accentColor;
    const triggerDisplay = draft.triggerTag || 'fess!';
    const trigWidth = ctx.measureText(triggerDisplay).width;
    ctx.fillText(triggerDisplay, innerX + innerW - trigWidth, cursorY);

    cursorY += 44;

    // Clean unboxed metadata line
    ctx.font = '500 24px "JetBrains Mono", monospace';
    ctx.fillStyle = theme.mutedColor;
    const metaText = `${draft.fromLabel || 'Anonim'} → ${draft.toLabel || 'Publik'} · ${getModeLabel(draft.mode, lang)}`;
    ctx.fillText(metaText.slice(0, 56), innerX, cursorY);

    cursorY += 34;

    // Hairline divider
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(innerX, cursorY);
    ctx.lineTo(innerX + innerW, cursorY);
    ctx.stroke();

    cursorY += 68;

    // Main Message Typography
    const msgFontSize = draft.message.length > 220 ? 34 : 42;
    const msgLineHeight = Math.round(msgFontSize * 1.48);
    ctx.font = `600 ${msgFontSize}px "DM Sans", sans-serif`;
    ctx.fillStyle = theme.bodyColor;

    const maxMsgLines = draft.replyText.trim()
      ? ratio === 'story'
        ? 10
        : 6
      : ratio === 'story'
        ? 16
        : 10;
    const msgLines = wrapCanvasText(ctx, draft.message.trim() || '...', innerW).slice(
      0,
      maxMsgLines
    );
    for (const line of msgLines) {
      ctx.fillText(line, innerX, cursorY);
      cursorY += msgLineHeight;
    }

    // Optional Reply / Q&A Answer Block
    if (draft.replyText.trim()) {
      cursorY += 28;
      ctx.font = '500 28px "DM Sans", sans-serif';
      const replyLines = wrapCanvasText(ctx, draft.replyText.trim(), innerW - 64).slice(0, 6);
      const replyBoxH = 86 + replyLines.length * 42;
      const maxReplyY = padY + cardH - 120 - replyBoxH;
      const boxY = Math.min(cursorY, Math.max(cursorY, maxReplyY));

      if (boxY + replyBoxH < padY + cardH - 96) {
        drawRoundedRect(ctx, innerX, boxY, innerW, replyBoxH, 20);
        ctx.fillStyle = theme.replyBg;
        ctx.fill();
        ctx.strokeStyle = theme.border;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.font = '600 22px "JetBrains Mono", monospace';
        ctx.fillStyle = theme.accentColor;
        const replyHeader = `${draft.replyAuthor || '@vzteam'} · ${
          lang === 'id' ? 'Balasan' : 'Reply'
        }`;
        ctx.fillText(replyHeader, innerX + 32, boxY + 46);

        ctx.font = '500 28px "DM Sans", sans-serif';
        ctx.fillStyle = theme.bodyColor;
        let ry = boxY + 92;
        for (const rLine of replyLines) {
          ctx.fillText(rLine, innerX + 32, ry);
          ry += 42;
        }
      }
    }

    // Card Footer Attribution
    const footerY = padY + cardH - 54;
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(innerX, footerY - 36);
    ctx.lineTo(innerX + innerW, footerY - 36);
    ctx.stroke();

    ctx.font = '500 22px "JetBrains Mono", monospace';
    ctx.fillStyle = theme.mutedColor;
    ctx.fillText('vz.gay Ecosystem · PT Galeri Langkah Bahagia Yuwana', innerX, footerY);

    const stamp = draft.timestampLabel || 'menfess.vz.gay';
    const stampW = ctx.measureText(stamp).width;
    ctx.fillText(stamp, innerX + innerW - stampW, footerY);
  }, [draft, ratio, themeId, lang]);

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `vz-menfess-${ratio}-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleCopyText = async () => {
    const lines = [
      `[${draft.triggerTag}] ${draft.fromLabel} → ${draft.toLabel}`,
      '',
      draft.message,
      ...(draft.replyText.trim() ? ['', `Balasan (${draft.replyAuthor || 'Anonim'}): ${draft.replyText}`] : []),
      '',
      `Via ${draft.shareUrl || 'https://menfess.vz.gay/'}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(lines);
      setCopiedState('text');
      window.setTimeout(() => setCopiedState(null), 1600);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleCopyEmbed = async () => {
    const escapeHtml = (input: string) =>
      input
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const safeHref = isValidHttpUrl(draft.shareUrl || '')
      ? escapeHtml(draft.shareUrl)
      : 'https://menfess.vz.gay/';
    const html = `<blockquote style="border:1px solid #e2e8f0;border-radius:12px;padding:16px;font-family:sans-serif"><p><strong>${escapeHtml(draft.fromLabel)} → ${escapeHtml(draft.toLabel)}</strong> (${escapeHtml(draft.triggerTag)})</p><p>${escapeHtml(draft.message)}</p><a href="${safeHref}" target="_blank" rel="noopener noreferrer">Buka di menfess.vz.gay</a></blockquote>`;
    try {
      await navigator.clipboard.writeText(html);
      setCopiedState('embed');
      window.setTimeout(() => setCopiedState(null), 1600);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <section className="max-w-[1200px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-7">
      <div className="max-w-2xl">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          {t.title}
        </h1>
        <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          {t.subtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Controls Panel */}
        <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6 space-y-4">
          {/* Ratio Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
              {t.ratioLabel}
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#151922] border border-slate-200/80 dark:border-[#232732]">
              {(Object.keys(RATIO_SPECS) as CardRatio[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRatio(r)}
                  className={`py-2 px-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    ratio === r
                      ? 'bg-white dark:bg-[#232938] text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {lang === 'id' ? RATIO_SPECS[r].labelId : RATIO_SPECS[r].labelEn}
                </button>
              ))}
            </div>
          </div>

          {/* Theme Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
              {t.themeLabel}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(CARD_THEMES) as CardThemeId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setThemeId(id)}
                  className={`px-3 py-2 text-left text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    themeId === id
                      ? 'border-blue-600 dark:border-blue-500 bg-blue-50/70 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-[#242A37] bg-[#FAFAFA] dark:bg-[#0E1117] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {lang === 'id' ? CARD_THEMES[id].nameId : CARD_THEMES[id].nameEn}
                </button>
              ))}
            </div>
          </div>

          {/* Fields */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {t.fromLabel}
              </label>
              <input
                type="text"
                maxLength={32}
                value={draft.fromLabel}
                onChange={(e) => setDraft((prev) => ({ ...prev, fromLabel: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {t.toLabel}
              </label>
              <input
                type="text"
                maxLength={32}
                value={draft.toLabel}
                onChange={(e) => setDraft((prev) => ({ ...prev, toLabel: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {t.modeLabel}
              </label>
              <select
                value={draft.mode}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    mode: e.target.value as InteractionMode,
                  }))
                }
                className="w-full px-3 py-2 text-xs rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white"
              >
                <option value="anon_to_anon">{getModeLabel('anon_to_anon', lang)}</option>
                <option value="anon_to_user">{getModeLabel('anon_to_user', lang)}</option>
                <option value="user_to_anon">{getModeLabel('user_to_anon', lang)}</option>
                <option value="user_to_user">{getModeLabel('user_to_user', lang)}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {t.triggerLabel}
              </label>
              <input
                type="text"
                maxLength={24}
                value={draft.triggerTag}
                onChange={(e) => setDraft((prev) => ({ ...prev, triggerTag: e.target.value }))}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {t.messageLabel}
            </label>
            <textarea
              rows={4}
              maxLength={450}
              value={draft.message}
              onChange={(e) => setDraft((prev) => ({ ...prev, message: e.target.value }))}
              className="w-full px-3 py-2 text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-[#1E232D]">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {t.replyLabel}
              </label>
              <textarea
                rows={2}
                maxLength={320}
                value={draft.replyText}
                onChange={(e) => setDraft((prev) => ({ ...prev, replyText: e.target.value }))}
                className="w-full px-3 py-2 text-xs sm:text-sm rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
              />
            </div>

            {draft.replyText.trim().length > 0 && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {t.replyAuthorLabel}
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={draft.replyAuthor}
                  onChange={(e) => setDraft((prev) => ({ ...prev, replyAuthor: e.target.value }))}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-[#FAFAFA] dark:bg-[#0E1117] border border-slate-300 dark:border-[#2A303E] text-slate-900 dark:text-white focus:outline-none focus:border-blue-600"
                />
              </div>
            )}
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPng}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-500 dark:hover:bg-blue-600 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{t.downloadPng}</span>
            </button>

            <button
              type="button"
              onClick={() => setDraft(DEFAULT_SAMPLE)}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#191D26] hover:bg-slate-200 dark:hover:bg-[#232938] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.resetSample}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyText}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedState === 'text' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedState === 'text' ? (lang === 'id' ? 'Tersalin' : 'Copied') : t.copyText}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyEmbed}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-[#262B38] rounded-lg hover:border-blue-500/60 transition-colors cursor-pointer whitespace-nowrap"
            >
              {copiedState === 'embed' ? <Check className="w-3.5 h-3.5" /> : <Code2 className="w-3.5 h-3.5" />}
              <span>{copiedState === 'embed' ? (lang === 'id' ? 'Tersalin' : 'Copied') : t.copyEmbed}</span>
            </button>
          </div>
        </div>

        {/* Right: Live High-Res Canvas Preview */}
        <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#13161C] border border-slate-200 dark:border-[#232732] p-5 sm:p-6 flex flex-col items-center space-y-4">
          <div className="w-full flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{t.previewNote}</span>
            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {RATIO_SPECS[ratio].shortRatio} · {RATIO_SPECS[ratio].width}×{RATIO_SPECS[ratio].height}px
            </span>
          </div>

          <div className="w-full min-h-[420px] flex items-center justify-center bg-slate-200/75 dark:bg-[#07090D] border border-slate-200/90 dark:border-[#232732] rounded-xl p-5 sm:p-8">
            <div
              className={`${RATIO_SPECS[ratio].frameClass} rounded-xl overflow-hidden shadow-lg ring-1 ring-slate-300/90 dark:ring-[#323A4B] transition-all duration-200`}
            >
              <canvas
                ref={canvasRef}
                className="block w-full h-full"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
