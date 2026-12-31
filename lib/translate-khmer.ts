import fs from 'node:fs';
import path from 'node:path';
import {GoogleGenAI, Type} from '@google/genai';
import {escapeMdV2} from '@/lib/telegram-report';
import {
  canCallGemini,
  isQuotaExceededError,
  recordGeminiCall,
  recordGeminiQuotaError,
} from '@/lib/gemini-quota';
import {sanitizePureKhmer} from '@/lib/khmer-text';

const TRANSLATE_CACHE_FILE = path.join('/tmp', 'goldrateoil-translate-cache.json');

const globalForTranslation = globalThis as typeof globalThis & {
  __khTranslationCache?: Map<string, string>;
};

const MAX_CACHE_ENTRIES = 500;

function getCache(): Map<string, string> {
  if (!globalForTranslation.__khTranslationCache) {
    const map = new Map<string, string>();
    try {
      if (fs.existsSync(TRANSLATE_CACHE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(TRANSLATE_CACHE_FILE, 'utf8')) as Record<string, string>;
        if (parsed && typeof parsed === 'object') {
          for (const [k, v] of Object.entries(parsed).slice(-MAX_CACHE_ENTRIES)) {
            if (typeof v === 'string' && v.trim()) map.set(k, v);
          }
        }
      }
    } catch {
      // ignore disk read errors
    }
    globalForTranslation.__khTranslationCache = map;
  }
  return globalForTranslation.__khTranslationCache;
}

function setCached(key: string, value: string): void {
  const cache = getCache();
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (typeof firstKey === 'string') cache.delete(firstKey);
  }
  cache.set(key, value);
  try {
    fs.writeFileSync(
      TRANSLATE_CACHE_FILE,
      JSON.stringify(Object.fromEntries(cache.entries())),
      'utf8'
    );
  } catch {
    // ignore read-only fs
  }
}

/**
 * Returns true if the text already appears to be written in Khmer script.
 */
export function isAlreadyKhmer(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  const khmerChars = (trimmed.match(/[\u1780-\u17FF]/g) || []).length;
  const latinChars = (trimmed.match(/[A-Za-z]/g) || []).length;
  if (khmerChars >= 6 && khmerChars >= latinChars * 0.4) return true;
  if (khmerChars > 0 && latinChars === 0) return true;
  return false;
}

function unescapeMdV2(text: string): string {
  return text.replace(/\\([_*\[\]()~`>#+\-=|{}.!\\])/g, '$1');
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 5000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; CambodiaMarketTracker/1.0)',
      },
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .trim();
}

async function translateViaMyMemory(text: string): Promise<string | null> {
  try {
    const url =
      'https://api.mymemory.translated.net/get?langpair=en%7Ckm&q=' +
      encodeURIComponent(text.slice(0, 450));
    const resp = await fetchWithTimeout(url, 5000);
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      responseData?: {translatedText?: string};
      quotaFinished?: boolean;
      responseStatus?: number;
    };
    if (data?.quotaFinished) return null;
    const translated =
      typeof data?.responseData?.translatedText === 'string'
        ? decodeHtmlEntities(data.responseData.translatedText)
        : '';
    if (
      translated &&
      translated.length >= 2 &&
      !/MYMEMORY WARNING/i.test(translated) &&
      isAlreadyKhmer(translated)
    ) {
      return translated;
    }
  } catch {
    // ignore and try next tier
  }
  return null;
}

async function translateViaGoogleGtx(text: string): Promise<string | null> {
  try {
    const url =
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=km&dt=t&q=' +
      encodeURIComponent(text.slice(0, 450));
    const resp = await fetchWithTimeout(url, 4000);
    if (!resp.ok) return null;
    const ct = resp.headers.get('content-type') || '';
    if (!ct.includes('json')) return null;
    const data = await resp.json();
    if (Array.isArray(data) && Array.isArray(data[0])) {
      const joined = data[0]
        .map((part: [string]) => (Array.isArray(part) ? String(part[0] || '') : ''))
        .join('')
        .trim();
      if (joined && isAlreadyKhmer(joined)) {
        return joined;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function translateBatchViaGemini(
  texts: string[]
): Promise<string[] | null> {
  if (texts.length === 0) return null;
  const quota = canCallGemini('translate');
  if (!quota.allowed) return null;

  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) return null;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
    recordGeminiCall('translate');
    const aiResp = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: `Translate each financial news headline below into concise, natural Khmer (keep numbers/symbols like $140, USD, NBC, Fed, Brent, XAU). Return a JSON array of strings in the exact same order.\n${JSON.stringify(texts)}`,
        config: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {type: Type.STRING},
          },
        },
      }),
      5000
    );
    const parsed = JSON.parse(aiResp.text || '[]') as unknown;
    if (Array.isArray(parsed) && parsed.length === texts.length) {
      return parsed.map((item, idx) => {
        const cleaned = typeof item === 'string' ? sanitizePureKhmer(item) : '';
        return cleaned.length > 2 ? cleaned : texts[idx];
      });
    }
  } catch (err) {
    if (isQuotaExceededError(err)) {
      recordGeminiQuotaError('translate', err);
    }
  }
  return null;
}

/**
 * Translates a single financial headline into natural Khmer using zero-quota tiers FIRST:
 * 1) persistent cache (/tmp), 2) Google GTX free endpoint, 3) MyMemory free API,
 * 4) quota-guarded gemini-3.5-flash-lite fallback (only if free translators fail).
 */
export async function translateHeadlineToKhmer(text: string): Promise<string> {
  const clean = text.trim();
  if (!clean || isAlreadyKhmer(clean)) return clean;

  const cached = getCache().get(clean);
  if (cached) return cached;

  const gtx = await translateViaGoogleGtx(clean);
  if (gtx) {
    setCached(clean, gtx);
    return gtx;
  }

  const mm = await translateViaMyMemory(clean);
  if (mm) {
    setCached(clean, mm);
    return mm;
  }

  const gem = await translateBatchViaGemini([clean]);
  if (gem?.[0] && isAlreadyKhmer(gem[0])) {
    setCached(clean, gem[0]);
    return gem[0];
  }

  return clean;
}

/**
 * Batch-translates an array of headlines into Khmer using free endpoints FIRST
 * to preserve Gemini API quota for MoC OCR and user-triggered market analysis.
 */
export async function translateHeadlinesToKhmer(
  texts: string[]
): Promise<string[]> {
  if (!Array.isArray(texts) || texts.length === 0) return [];
  const cache = getCache();
  const output = texts.map((t) => t.trim());
  const pendingIndices: number[] = [];
  const pendingTexts: string[] = [];

  for (let i = 0; i < output.length; i++) {
    const t = output[i];
    if (!t || isAlreadyKhmer(t)) continue;
    const hit = cache.get(t);
    if (hit) {
      output[i] = hit;
    } else {
      pendingIndices.push(i);
      pendingTexts.push(t);
    }
  }

  if (pendingTexts.length === 0) return output;

  // Tier 1 & 2 (ZERO Gemini quota): Parallel Google GTX -> MyMemory
  const stillPending: Array<{idx: number; text: string}> = [];
  await Promise.all(
    pendingTexts.map(async (text, k) => {
      const origIdx = pendingIndices[k];
      const gtx = await translateViaGoogleGtx(text);
      if (gtx) {
        output[origIdx] = gtx;
        setCached(text, gtx);
        return;
      }
      const mm = await translateViaMyMemory(text);
      if (mm) {
        output[origIdx] = mm;
        setCached(text, mm);
        return;
      }
      stillPending.push({idx: origIdx, text});
    })
  );

  // Tier 3 (Quota-guarded fallback): gemini-3.5-flash-lite ONLY for headlines free APIs missed
  if (stillPending.length > 0) {
    const gemResult = await translateBatchViaGemini(
      stillPending.map((item) => item.text)
    );
    for (let k = 0; k < stillPending.length; k++) {
      const candidate = gemResult?.[k];
      if (candidate && isAlreadyKhmer(candidate)) {
        output[stillPending[k].idx] = candidate;
        setCached(stillPending[k].text, candidate);
      }
    }
  }

  return output;
}

/**
 * Ensures any English headlines inside a Telegram message's "📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ"
 * section are translated into Khmer before delivery (works for both MarkdownV2 and plain text).
 */
export async function ensureNewsSectionInKhmer(
  message: string,
  parseMode?: 'MarkdownV2' | 'HTML'
): Promise<string> {
  if (!message || !message.includes('ព័ត៌មានជះឥទ្ធិពលទីផ្សារ')) {
    return message;
  }

  const lines = message.split('\n');
  const headerIdx = lines.findIndex((line) =>
    line.includes('ព័ត៌មានជះឥទ្ធិពលទីផ្សារ')
  );
  if (headerIdx === -1) return message;

  const isMd = parseMode === 'MarkdownV2';
  const targets: Array<{
    lineIdx: number;
    prefix: string;
    rawHeadline: string;
  }> = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) break;
    if (line.includes('⏰') || line.startsWith('━━')) break;

    const match = line.match(/^(>\s*|•\s*|\*\s*)?((?:🇰🇭|🌍)\s*)(.+)$/);
    if (!match) continue;

    const prefix = `${match[1] || ''}${match[2]}`;
    const body = match[3].trim();
    const plainBody = isMd ? unescapeMdV2(body) : body;
    if (!isAlreadyKhmer(plainBody)) {
      targets.push({lineIdx: i, prefix, rawHeadline: plainBody});
    }
  }

  if (targets.length === 0) return message;

  const translated = await translateHeadlinesToKhmer(
    targets.map((t) => t.rawHeadline)
  );
  const updatedLines = [...lines];
  for (let k = 0; k < targets.length; k++) {
    const km = translated[k];
    if (km && km !== targets[k].rawHeadline) {
      updatedLines[targets[k].lineIdx] =
        `${targets[k].prefix}${isMd ? escapeMdV2(km) : km}`;
    }
  }

  return updatedLines.join('\n');
}
