export interface ModerationResult {
  allowed: boolean;
  severity: 'clean' | 'warning' | 'blocked';
  reasons: string[];
  doxxingDetected: boolean;
  matchedCustomWords: string[];
}

const BLOCKED_SAFETY_RULES: { pattern: RegExp; reasonId: string; reasonEn: string }[] = [
  {
    pattern: /\b(csam|cp\s*link|child\s*porn|pedofil|eksploitasi\s*anak)\b/i,
    reasonId: 'Pelanggaran nol toleransi: konten eksploitasi anak dilarang mutlak.',
    reasonEn: 'Zero-tolerance violation: child exploitation content is strictly forbidden.',
  },
  {
    pattern: /\b(bunuh\s*diri|ajak\s*bunuh|kill\s*yourself|kys\b)\b/i,
    reasonId: 'Ancaman kekerasan atau ajakan melukai diri melanggar kebijakan keselamatan.',
    reasonEn: 'Violence threats or self-harm incitement violate safety rules.',
  },
  {
    pattern: /\b(siksa\s*hewan|bantai\s*hewan|animal\s*cruelty|jual\s*satwa\s*dilindungi)\b/i,
    reasonId: 'Kekerasan terhadap hewan/satwa melanggar kebijakan perlindungan makhluk hidup vz.gay.',
    reasonEn: 'Animal cruelty violates the vz.gay all-living-beings protection policy.',
  },
  {
    pattern: /\b(narkoba\s*ready|jual\s*sabu|jual\s*ganja|senjata\s*api\s*ilegal)\b/i,
    reasonId: 'Promosi narkotika atau senjata ilegal dilarang berdasarkan kebijakan TLD .gay.',
    reasonEn: 'Illegal drugs or firearms promotion is prohibited under .gay TLD rules.',
  },
  {
    pattern: /\b(anjing\s*bangsat|babi\s*kau|faggot|tranny|nigger|kafir\s*laknat)\b/i,
    reasonId: 'Ujaran kebencian atau pelecehan berat terdeteksi oleh filter moderasi TLD .gay.',
    reasonEn: 'Hate speech or severe harassment detected by the .gay TLD moderation filter.',
  },
];

const MILD_PROFANITY_PATTERN = /\b(goblog|goblok|tolol|bangsat|bajingan|kontol|memek|fuck|bitch|shithead)\b/gi;

const PHONE_PATTERN = /(?:\+62|62|08)[0-9\-\s]{8,14}/g;
const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const NIK_PATTERN = /\b\d{16}\b/g;

export function evaluateModeration(
  text: string,
  lang: 'id' | 'en',
  customBlockedWords: string[] = []
): ModerationResult {
  const trimmed = text.trim();
  const reasons: string[] = [];
  const matchedCustomWords: string[] = [];

  if (!trimmed) {
    return {
      allowed: false,
      severity: 'clean',
      reasons: [],
      doxxingDetected: false,
      matchedCustomWords: [],
    };
  }

  for (const rule of BLOCKED_SAFETY_RULES) {
    if (rule.pattern.test(trimmed)) {
      reasons.push(lang === 'id' ? rule.reasonId : rule.reasonEn);
    }
  }

  const lower = trimmed.toLowerCase();
  for (const rawWord of customBlockedWords) {
    const word = rawWord.trim().toLowerCase();
    if (word.length >= 2 && lower.includes(word)) {
      matchedCustomWords.push(word);
    }
  }

  if (matchedCustomWords.length > 0) {
    reasons.push(
      lang === 'id'
        ? `Mengandung kata yang diblokir pemilik kotak masuk (${matchedCustomWords.join(', ')}).`
        : `Contains words muted by the inbox owner (${matchedCustomWords.join(', ')}).`
    );
  }

  if (reasons.length > 0) {
    return {
      allowed: false,
      severity: 'blocked',
      reasons,
      doxxingDetected: false,
      matchedCustomWords,
    };
  }

  const doxxingDetected =
    PHONE_PATTERN.test(trimmed) || EMAIL_PATTERN.test(trimmed) || NIK_PATTERN.test(trimmed);
  PHONE_PATTERN.lastIndex = 0;
  EMAIL_PATTERN.lastIndex = 0;
  NIK_PATTERN.lastIndex = 0;

  if (doxxingDetected) {
    reasons.push(
      lang === 'id'
        ? 'Terdeteksi nomor telepon, email, atau nomor identitas pribadi. Pertimbangkan menyensor demi privasi (anti-doxxing).'
        : 'Possible phone number, email, or personal ID detected. Consider redacting to prevent doxxing.'
    );
  }

  if (MILD_PROFANITY_PATTERN.test(trimmed)) {
    MILD_PROFANITY_PATTERN.lastIndex = 0;
    reasons.push(
      lang === 'id'
        ? 'Kata kasar ringan terdeteksi dan akan otomatis disamarkan saat dikirim.'
        : 'Mild profanity detected and will be automatically masked upon submission.'
    );
  }

  return {
    allowed: true,
    severity: reasons.length > 0 ? 'warning' : 'clean',
    reasons,
    doxxingDetected,
    matchedCustomWords: [],
  };
}

export function maskMildProfanity(text: string): string {
  return text.replace(MILD_PROFANITY_PATTERN, (match) => {
    if (match.length <= 2) return '**';
    return `${match[0]}${'*'.repeat(match.length - 2)}${match[match.length - 1]}`;
  });
}

export function redactPii(text: string): string {
  return text
    .replace(EMAIL_PATTERN, '[email disamarkan]')
    .replace(NIK_PATTERN, '[ID disamarkan]')
    .replace(PHONE_PATTERN, '[nomor disamarkan]');
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 1024) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (
      parsed.protocol !== 'https:' ||
      Boolean(parsed.username) ||
      Boolean(parsed.password) ||
      !host.includes('.') ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.startsWith('[') ||
      host.includes(':') ||
      /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
      /^(0x[0-9a-f]+|\d+)$/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function sanitizeHandleInput(raw: string): string {
  return raw
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 32);
}
