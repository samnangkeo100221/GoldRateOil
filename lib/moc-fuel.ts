import fs from 'node:fs';
import path from 'node:path';
import {GoogleGenAI} from '@google/genai';
import {
  canCallGemini,
  isQuotaExceededError,
  recordGeminiCall,
  recordGeminiQuotaError,
} from '@/lib/gemini-quota';

export interface MocFuelEntry {
  cacheVersion: number;
  announcementUrl: string;
  imageUrl: string;
  effectivePeriod: string | null;
  publishedDate: string | null;
  gasolineEa92: number;
  gasolineEa92Usd: number | null;
  gasolineEa95: number | null;
  ea95Verified: boolean;
  diesel: number;
  dieselUsd: number | null;
  exchangeRateKhr: number | null;
  verifiedByUsdFormula: boolean;
  ocrModelUsed?: string;
  source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)';
  fetchedAt: number;
  synthetic: false;
}

interface MocDiskCache {
  cacheVersion: number;
  entry: MocFuelEntry | null;
  lastCheckedAt: number;
  lastFailedUrl: string | null;
  lastFailedAt: number;
}

// Bump cacheVersion whenever OCR parsing / cross-validation rules change
// so stale misread entries (e.g. Khmer ៩ misread as ៥ -> 3500 instead of 3900) auto-refresh.
export const MOC_CACHE_VERSION = 5;

const MOC_CACHE_FILE = path.join('/tmp', 'goldrateoil-moc-fuel-cache-v5.json');
const MOC_RECHECK_INTERVAL_MS = 10 * 60 * 1000;
const MOC_FAILURE_BACKOFF_MS = 5 * 60 * 1000;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const KHMER_DIGITS: Record<string, string> = {
  '០': '0',
  '១': '1',
  '២': '2',
  '៣': '3',
  '៤': '4',
  '៥': '5',
  '៦': '6',
  '៧': '7',
  '៨': '8',
  '៩': '9',
};

function parseKhmerOrLatinNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw !== 'string') return null;
  const converted = raw
    .trim()
    .replace(/[០-៩]/g, (ch) => KHMER_DIGITS[ch] ?? ch)
    .replace(/,/g, '.')
    .replace(/\s+/g, '');
  // If string looks like Cambodian thousands separator "3900" or "3.900"
  const digitsOnly = converted.replace(/[^\d.]/g, '');
  if (!digitsOnly) return null;
  if (/^\d{1,2}\.\d{3}$/.test(digitsOnly)) {
    const n = Number(digitsOnly.replace('.', ''));
    return Number.isFinite(n) ? n : null;
  }
  const n = Number(digitsOnly);
  return Number.isFinite(n) ? n : null;
}

function parseKhrInteger(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw >= 2000 && raw <= 13000 ? Math.round(raw) : null;
  }
  if (typeof raw !== 'string') return null;
  const latin = raw.replace(/[០-៩]/g, (ch) => KHMER_DIGITS[ch] ?? ch);
  const digits = latin.replace(/[^\d]/g, '');
  if (!digits) return null;
  const n = Number(digits);
  return Number.isFinite(n) && n >= 2000 && n <= 13000 ? Math.round(n) : null;
}

/**
 * Reconciles OCR integer price against verbatim Khmer digits AND Row 8 USD/L × MoC FX rate.
 * Fixes Khmer OCR confusion like `៣ ៩០០` (3900) misread as `3500` because `0.96 × 4078 = 3915 ≈ 3900`!
 */
function reconcilePriceKhr(params: {
  ocrKhr: number | null;
  khmerText: string | undefined;
  usdPerLiter: number | null;
  fxRate: number | null;
}): {value: number | null; verifiedByUsdFormula: boolean} {
  const fromKhmer = parseKhrInteger(params.khmerText);
  const ocrVal =
    typeof params.ocrKhr === 'number' &&
    Number.isFinite(params.ocrKhr) &&
    params.ocrKhr >= 2000 &&
    params.ocrKhr <= 13000
      ? Math.round(params.ocrKhr)
      : null;

  const hasFormula =
    typeof params.usdPerLiter === 'number' &&
    params.usdPerLiter >= 0.3 &&
    params.usdPerLiter <= 3.5 &&
    typeof params.fxRate === 'number' &&
    params.fxRate >= 3500 &&
    params.fxRate <= 5000;

  if (!hasFormula) {
    return {
      value: fromKhmer ?? ocrVal,
      verifiedByUsdFormula: false,
    };
  }

  const expectedRaw = params.usdPerLiter! * params.fxRate!;
  const expectedRounded50 = Math.round(expectedRaw / 50) * 50;

  const ocrOk = ocrVal !== null && Math.abs(ocrVal - expectedRaw) <= 150;
  const khmerOk = fromKhmer !== null && Math.abs(fromKhmer - expectedRaw) <= 150;

  if (khmerOk && ocrOk) {
    return {
      value: fromKhmer === ocrVal ? fromKhmer! : Math.abs(fromKhmer! - expectedRaw) <= Math.abs(ocrVal! - expectedRaw) ? fromKhmer! : ocrVal!,
      verifiedByUsdFormula: true,
    };
  }
  if (khmerOk) {
    return {value: fromKhmer!, verifiedByUsdFormula: true};
  }
  if (ocrOk) {
    return {value: ocrVal!, verifiedByUsdFormula: true};
  }
  // Both OCR integers deviated > 150៛ from (Row 8 USD × MoC FX rate) -> trust rounded formula
  if (expectedRounded50 >= 2000 && expectedRounded50 <= 13000) {
    return {value: expectedRounded50, verifiedByUsdFormula: true};
  }
  return {value: fromKhmer ?? ocrVal, verifiedByUsdFormula: false};
}

const globalForMoc = globalThis as typeof globalThis & {
  __mocFuelCacheStateV2?: MocDiskCache;
  __mocFuelInFlightV2?: Promise<MocFuelEntry | null> | null;
};

function readDiskCache(): MocDiskCache {
  try {
    if (!fs.existsSync(MOC_CACHE_FILE)) {
      return {
        cacheVersion: MOC_CACHE_VERSION,
        entry: null,
        lastCheckedAt: 0,
        lastFailedUrl: null,
        lastFailedAt: 0,
      };
    }
    const raw = fs.readFileSync(MOC_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<MocDiskCache>;
    if (parsed.cacheVersion !== MOC_CACHE_VERSION) {
      return {
        cacheVersion: MOC_CACHE_VERSION,
        entry: null,
        lastCheckedAt: 0,
        lastFailedUrl: null,
        lastFailedAt: 0,
      };
    }
    const entry =
      parsed.entry &&
      parsed.entry.cacheVersion === MOC_CACHE_VERSION &&
      typeof parsed.entry.announcementUrl === 'string' &&
      typeof parsed.entry.gasolineEa92 === 'number' &&
      typeof parsed.entry.diesel === 'number'
        ? {
            ...parsed.entry,
            gasolineEa95:
              typeof parsed.entry.gasolineEa95 === 'number' &&
              parsed.entry.gasolineEa95 > parsed.entry.gasolineEa92
                ? parsed.entry.gasolineEa95
                : null,
            ea95Verified: Boolean(
              parsed.entry.ea95Verified &&
                typeof parsed.entry.gasolineEa95 === 'number' &&
                parsed.entry.gasolineEa95 > parsed.entry.gasolineEa92
            ),
            source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)' as const,
            synthetic: false as const,
          }
        : null;
    return {
      cacheVersion: MOC_CACHE_VERSION,
      entry,
      lastCheckedAt: Number(parsed.lastCheckedAt) || 0,
      lastFailedUrl: typeof parsed.lastFailedUrl === 'string' ? parsed.lastFailedUrl : null,
      lastFailedAt: Number(parsed.lastFailedAt) || 0,
    };
  } catch {
    return {
      cacheVersion: MOC_CACHE_VERSION,
      entry: null,
      lastCheckedAt: 0,
      lastFailedUrl: null,
      lastFailedAt: 0,
    };
  }
}

function getCache(): MocDiskCache {
  if (
    !globalForMoc.__mocFuelCacheStateV2 ||
    globalForMoc.__mocFuelCacheStateV2.cacheVersion !== MOC_CACHE_VERSION
  ) {
    globalForMoc.__mocFuelCacheStateV2 = readDiskCache();
  }
  return globalForMoc.__mocFuelCacheStateV2;
}

function persistCache(cache: MocDiskCache): void {
  cache.cacheVersion = MOC_CACHE_VERSION;
  globalForMoc.__mocFuelCacheStateV2 = cache;
  try {
    fs.writeFileSync(MOC_CACHE_FILE, JSON.stringify(cache), 'utf8');
  } catch {
    // ignore read-only fs
  }
}

export function getLastVerifiedMocFuelEntry(): MocFuelEntry | null {
  return getCache().entry;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 7000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/html, image/*, */*',
      },
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches Cambodia's official 10-day retail fuel price announcement from moc.gov.kh.
 * - Single shared cache (v2) + in-flight dedupe across /api/market-data and /api/telegram/auto-check.
 * - Cross-validates OCR digits against Row 8 USD/L × MoC FX rate to prevent Khmer `៩` vs `៥` misreads.
 * - Never fabricates EA95 (+550): returns null when EA95 is not explicitly printed.
 */
export async function fetchVerifiedMocFuelPrices(options?: {
  seedCacheVersion?: number | null;
  seedAnnouncementUrl?: string | null;
  seedEffectivePeriod?: string | null;
  seedEa92?: number | null;
  seedEa95?: number | null;
  seedDiesel?: number | null;
}): Promise<MocFuelEntry | null> {
  const cache = getCache();
  const now = Date.now();

  if (cache.entry && now - cache.lastCheckedAt < MOC_RECHECK_INTERVAL_MS) {
    return cache.entry;
  }

  if (globalForMoc.__mocFuelInFlightV2) {
    return globalForMoc.__mocFuelInFlightV2;
  }

  const task = (async (): Promise<MocFuelEntry | null> => {
    let currentAnnouncementUrl: string | null = null;
    try {
      let homeHtml = '';
      for (const homeUrl of ['https://moc.gov.kh/kh', 'https://moc.gov.kh/']) {
        try {
          const resp = await fetchWithTimeout(homeUrl, 6000);
          if (resp.ok) {
            homeHtml = await resp.text();
            break;
          }
        } catch {
          // try next URL
        }
      }
      if (!homeHtml) {
        if (cache.entry) return cache.entry;
        if (
          options?.seedCacheVersion === MOC_CACHE_VERSION &&
          typeof options.seedEa92 === 'number' &&
          options.seedEa92 >= 2000 &&
          typeof options.seedDiesel === 'number' &&
          options.seedDiesel >= 2000
        ) {
          const seedEa95Valid =
            typeof options.seedEa95 === 'number' &&
            options.seedEa95 > options.seedEa92 &&
            options.seedEa95 <= 13000;
          return {
            cacheVersion: MOC_CACHE_VERSION,
            announcementUrl: options.seedAnnouncementUrl || '',
            imageUrl: '',
            effectivePeriod: options.seedEffectivePeriod || null,
            publishedDate: null,
            gasolineEa92: Math.round(options.seedEa92),
            gasolineEa92Usd: null,
            gasolineEa95: seedEa95Valid ? Math.round(options.seedEa95!) : null,
            ea95Verified: seedEa95Valid,
            diesel: Math.round(options.seedDiesel),
            dieselUsd: null,
            exchangeRateKhr: null,
            verifiedByUsdFormula: false,
            source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
            fetchedAt: now,
            synthetic: false,
          };
        }
        return null;
      }

      const unesc = homeHtml.replace(/\\"/g, '"');
      const announceRegex =
        /\{[^{}]*"name":"([^"]*(?:ថ្លៃលក់រាយប្រេងឥន្ធនៈ|ប្រេងឥន្ធនៈនៅតាមស្ថានីយ)[^"]*)"[^{}]*"link":"(https:\\?\/\\?\/moc\.gov\.kh\\?\/[^"]+)"[^{}]*"published_date":"([^"]*)"[^{}]*\}/i;
      const m = unesc.match(announceRegex);
      if (!m) return cache.entry;

      const announcementTitle = m[1];
      const announcementUrl = m[2].replace(/\\\//g, '/');
      currentAnnouncementUrl = announcementUrl;
      const publishedDate = m[3] || null;
      cache.lastCheckedAt = now;

      // Exact v2 cache hit for the active 10-day announcement
      if (
        cache.entry &&
        cache.entry.cacheVersion === MOC_CACHE_VERSION &&
        cache.entry.announcementUrl === announcementUrl
      ) {
        persistCache(cache);
        return cache.entry;
      }

      // Only accept caller seed if it came from the SAME validated v2 parser
      if (
        options?.seedCacheVersion === MOC_CACHE_VERSION &&
        options?.seedAnnouncementUrl === announcementUrl &&
        typeof options.seedEa92 === 'number' &&
        options.seedEa92 >= 2000 &&
        typeof options.seedDiesel === 'number' &&
        options.seedDiesel >= 2000
      ) {
        const seedEa95Valid =
          typeof options.seedEa95 === 'number' &&
          options.seedEa95 > options.seedEa92 &&
          options.seedEa95 <= 13000;
        const seeded: MocFuelEntry = {
          cacheVersion: MOC_CACHE_VERSION,
          announcementUrl,
          imageUrl: '',
          effectivePeriod: options.seedEffectivePeriod || publishedDate,
          publishedDate,
          gasolineEa92: Math.round(options.seedEa92),
          gasolineEa92Usd: null,
          gasolineEa95: seedEa95Valid ? Math.round(options.seedEa95!) : null,
          ea95Verified: seedEa95Valid,
          diesel: Math.round(options.seedDiesel),
          dieselUsd: null,
          exchangeRateKhr: null,
          verifiedByUsdFormula: false,
          source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
          fetchedAt: now,
          synthetic: false,
        };
        cache.entry = seeded;
        persistCache(cache);
        return seeded;
      }

      if (
        cache.lastFailedUrl === announcementUrl &&
        now - cache.lastFailedAt < MOC_FAILURE_BACKOFF_MS
      ) {
        persistCache(cache);
        return cache.entry;
      }

      const quota = canCallGemini('moc_ocr');
      if (!quota.allowed) {
        persistCache(cache);
        return cache.entry;
      }

      const apiKey = (
        process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
        ''
      ).trim();
      if (!apiKey) {
        persistCache(cache);
        return cache.entry;
      }

      const artResp = await fetchWithTimeout(announcementUrl, 6500);
      if (!artResp.ok) {
        persistCache(cache);
        return cache.entry;
      }
      const artUnesc = (await artResp.text()).replace(/\\"/g, '"');
      const imgMatch = artUnesc.match(
        /"url":"(https:\/\/s2\.moc\.gov\.kh\/mocspace\/[^"]+\.(?:jpg|jpeg|png|webp))"/i
      );
      if (!imgMatch) {
        persistCache(cache);
        return cache.entry;
      }

      const imageUrl = imgMatch[1];
      const imgResp = await fetchWithTimeout(imageUrl, 8500);
      if (!imgResp.ok) {
        persistCache(cache);
        return cache.entry;
      }
      const contentType = imgResp.headers.get('content-type') || 'image/jpeg';
      const mimeType = contentType.includes('png')
        ? 'image/png'
        : contentType.includes('webp')
          ? 'image/webp'
          : 'image/jpeg';
      const imgBase64 = Buffer.from(await imgResp.arrayBuffer()).toString('base64');

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
      });

      const withOcrTimeout = <T,>(promise: Promise<T>, ms = 75000): Promise<T> =>
        new Promise<T>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`OCR timeout after ${ms}ms`)), ms);
          promise.then(
            (v) => {
              clearTimeout(timer);
              resolve(v);
            },
            (e) => {
              clearTimeout(timer);
              reject(e);
            }
          );
        });

      // MoC OCR runs only ~3 times/month (once per 10-day announcement).
      // Use gemini-helium via Interactions API (thinking_level: "low", NO temperature) because
      // gemini-3.5-flash-lite systematically misreads Khmer ៩ as ៥ (e.g. 3900 -> 3500).
      // Do NOT fall back to flash-lite: returning the previous verified entry (or null) is safer
      // than publishing misread fuel prices to users or Telegram.
      const ocrModelUsed = 'gemini-helium';
      recordGeminiCall('moc_ocr');
      const interaction = await withOcrTimeout(
        ai.interactions.create({
          model: ocrModelUsed,
          input: [
            {
              type: 'image',
              mime_type: mimeType,
              data: imgBase64,
            },
            {
              type: 'text',
              text: `Read this official Cambodia Ministry of Commerce (ក្រសួងពាណិជ្ជកម្ម) retail fuel price announcement image ("${announcementTitle}").
BE EXTREMELY CAREFUL WITH KHMER DIGITS:
- ០=0, ១=1, ២=2, ៣=3, ៤=4, ៥=5, ៦=6, ៧=7, ៨=8, ៩=9
- Notice the difference between ៥ (5) and ៩ (9), and between ៦ (6) and ៨ (8)!

Read BOTH the prose sentence right above the table ("គឺត្រូវលក់ ... រៀល/លីត្រ សម្រាប់ប្រេងសាំងធម្មតា (Gasoline 92) និង ... រៀល/លីត្រ សម្រាប់ប្រេងម៉ាស៊ូត (Gasoil 10ppm)") AND Table Row 8 (USD/L), Table Row 9 (KHR/L), and the bottom official exchange rate footnote.

Extract ALL of the following EXACTLY as printed (do NOT guess missing values):
1. gasolineEa92KhmerText: Verbatim Khmer digits from Row 9 for Gasoline 92.
2. gasolineEa92Khr: Exact integer KHR/liter from Row 9 / prose sentence for Gasoline 92 (EA92).
3. gasolineEa92Usd: Exact USD/liter decimal from Row 8 for Gasoline 92.
4. dieselKhmerText: Verbatim Khmer digits from Row 9 for Gasoil 10ppm / Diesel.
5. dieselKhr: Exact integer KHR/liter from Row 9 / prose sentence for Gasoil 10ppm / Diesel.
6. dieselUsd: Exact USD/liter decimal from Row 8 for Gasoil 10ppm / Diesel.
7. exchangeRateKhr: Official exchange rate printed in the bottom footnote, or 0 if not shown.
8. ea95ExplicitlyLabeled: true ONLY if a separate row/column explicitly labeled "EA95", "Gasoline 95", "Super", or "ស៊ុបពែរ" exists in the announcement. FALSE if the announcement only lists Regular Gasoline 92 and Gasoil/Diesel! Do NOT read the pre-subsidy footnote ("មុនការបញ្ចុះអាករបន្ថែម") as EA95!
9. gasolineEa95Khr: Exact integer KHR/liter ONLY if ea95ExplicitlyLabeled is true; otherwise MUST be 0.
10. effectivePeriod: Exact effective period printed on the image.
Return strict JSON only.`,
            },
          ],
          generation_config: {
            thinking_level: 'low',
          },
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                gasolineEa92KhmerText: {type: 'string'},
                gasolineEa92Khr: {type: 'integer'},
                gasolineEa92Usd: {type: 'number'},
                dieselKhmerText: {type: 'string'},
                dieselKhr: {type: 'integer'},
                dieselUsd: {type: 'number'},
                exchangeRateKhr: {type: 'integer'},
                ea95ExplicitlyLabeled: {type: 'boolean'},
                gasolineEa95Khr: {type: 'integer'},
                effectivePeriod: {type: 'string'},
              },
              required: [
                'gasolineEa92KhmerText',
                'gasolineEa92Khr',
                'gasolineEa92Usd',
                'dieselKhmerText',
                'dieselKhr',
                'dieselUsd',
                'exchangeRateKhr',
                'ea95ExplicitlyLabeled',
                'gasolineEa95Khr',
                'effectivePeriod',
              ],
            },
          },
          store: false,
        }),
        75000
      );

      const aiText = interaction.output_text?.trim() || '';
      if (!aiText) {
        throw new Error('MoC OCR returned empty response');
      }

      const parsed = JSON.parse(aiText) as {
        gasolineEa92KhmerText?: string;
        gasolineEa92Khr?: number;
        gasolineEa92Usd?: number;
        dieselKhmerText?: string;
        dieselKhr?: number;
        dieselUsd?: number;
        exchangeRateKhr?: number;
        ea95ExplicitlyLabeled?: boolean;
        gasolineEa95Khr?: number;
        effectivePeriod?: string;
      };

      const g92Usd = parseKhmerOrLatinNumber(parsed.gasolineEa92Usd);
      const dieUsd = parseKhmerOrLatinNumber(parsed.dieselUsd);
      const fxRate = parseKhrInteger(parsed.exchangeRateKhr);

      const g92Check = reconcilePriceKhr({
        ocrKhr: parsed.gasolineEa92Khr ?? null,
        khmerText: parsed.gasolineEa92KhmerText,
        usdPerLiter: g92Usd,
        fxRate,
      });
      const dieCheck = reconcilePriceKhr({
        ocrKhr: parsed.dieselKhr ?? null,
        khmerText: parsed.dieselKhmerText,
        usdPerLiter: dieUsd,
        fxRate,
      });

      const g92 = g92Check.value;
      const die = dieCheck.value;
      const g95Raw = Number(parsed.gasolineEa95Khr);

      if (
        g92 !== null &&
        g92 >= 2000 &&
        g92 <= 12000 &&
        die !== null &&
        die >= 2000 &&
        die <= 12000
      ) {
        const ea95Valid =
          parsed.ea95ExplicitlyLabeled === true &&
          Number.isFinite(g95Raw) &&
          g95Raw > g92 &&
          g95Raw <= 13000;
        const entry: MocFuelEntry = {
          cacheVersion: MOC_CACHE_VERSION,
          announcementUrl,
          imageUrl,
          effectivePeriod: parsed.effectivePeriod?.trim() || publishedDate,
          publishedDate,
          gasolineEa92: g92,
          gasolineEa92Usd: g92Usd,
          gasolineEa95: ea95Valid ? Math.round(g95Raw) : null,
          ea95Verified: ea95Valid,
          diesel: die,
          dieselUsd: dieUsd,
          exchangeRateKhr: fxRate,
          verifiedByUsdFormula:
            g92Check.verifiedByUsdFormula && dieCheck.verifiedByUsdFormula,
          ocrModelUsed,
          source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
          fetchedAt: now,
          synthetic: false,
        };
        cache.entry = entry;
        cache.lastFailedUrl = null;
        cache.lastFailedAt = 0;
        persistCache(cache);
        return entry;
      }

      cache.lastFailedUrl = announcementUrl;
      cache.lastFailedAt = now;
      persistCache(cache);
      return cache.entry;
    } catch (err) {
      if (isQuotaExceededError(err)) {
        recordGeminiQuotaError('moc_ocr', err);
      }
      const errMsg = err instanceof Error ? err.message : String(err || 'unknown');
      console.error('[moc-fuel] OCR error:', errMsg.slice(0, 200));
      cache.lastFailedUrl = currentAnnouncementUrl;
      cache.lastFailedAt = now;
      persistCache(cache);
      return cache.entry;
    } finally {
      globalForMoc.__mocFuelInFlightV2 = null;
    }
  })();

  globalForMoc.__mocFuelInFlightV2 = task;
  return task;
}
