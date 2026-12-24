import {GoogleGenAI, Type} from '@google/genai';
import {escapeMdV2} from '@/lib/telegram-report';

const globalForTranslation = globalThis as typeof globalThis & {
  __khTranslationCache?: Map<string, string>;
};

const MAX_CACHE_ENTRIES = 500;

function getCache(): Map<string, string> {
  if (!globalForTranslation.__khTranslationCache) {
    globalForTranslation.__khTranslationCache = new Map<string, string>();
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
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || texts.length === 0) return null;
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
    const aiResp = await withTimeout(
      ai.models.generateContent({
        model: 'gemini-helium',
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
      return parsed.map((item, idx) =>
        typeof item === 'string' && item.trim().length > 2
          ? item.trim()
          : texts[idx]
      );
    }
  } catch {
    // fall through to MyMemory
  }
  return null;
}

/**
 * Translates a single financial headline into natural Khmer using:
 * 1) in-memory cache, 2) Gemini (when GEMINI_API_KEY is configured),
 * 3) MyMemory free API (no key required), 4) Google Translate gtx fallback.
 */
export async function translateHeadlineToKhmer(text: string): Promise<string> {
  const clean = text.trim();
  if (!clean || isAlreadyKhmer(clean)) return clean;

  const cached = getCache().get(clean);
  if (cached) return cached;

  const gem = await translateBatchViaGemini([clean]);
  if (gem?.[0] && isAlreadyKhmer(gem[0])) {
    setCached(clean, gem[0]);
    return gem[0];
  }

  const mm = await translateViaMyMemory(clean);
  if (mm) {
    setCached(clean, mm);
    return mm;
  }

  const gtx = await translateViaGoogleGtx(clean);
  if (gtx) {
    setCached(clean, gtx);
    return gtx;
  }

  return clean;
}

/**
 * Batch-translates an array of headlines into Khmer, preserving order and using cache.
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

  // Tier 1: Gemini batch (when API key is present)
  const gemResult = await translateBatchViaGemini(pendingTexts);
  const stillPending: Array<{idx: number; text: string}> = [];

  for (let k = 0; k < pendingIndices.length; k++) {
    const origIdx = pendingIndices[k];
    const origText = pendingTexts[k];
    const candidate = gemResult?.[k];
    if (candidate && isAlreadyKhmer(candidate)) {
      output[origIdx] = candidate;
      setCached(origText, candidate);
    } else {
      stillPending.push({idx: origIdx, text: origText});
    }
  }

  // Tier 2 & 3: Parallel MyMemory -> Google GTX fallback (zero API key required)
  if (stillPending.length > 0) {
    await Promise.all(
      stillPending.map(async ({idx, text}) => {
        const mm = await translateViaMyMemory(text);
        if (mm) {
          output[idx] = mm;
          setCached(text, mm);
          return;
        }
        const gtx = await translateViaGoogleGtx(text);
        if (gtx) {
          output[idx] = gtx;
          setCached(text, gtx);
        }
      })
    );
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
