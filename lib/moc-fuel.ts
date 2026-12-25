import fs from 'node:fs';
import path from 'node:path';
import {GoogleGenAI, Type} from '@google/genai';
import {
  canCallGemini,
  isQuotaExceededError,
  recordGeminiCall,
  recordGeminiQuotaError,
} from '@/lib/gemini-quota';

export interface MocFuelEntry {
  announcementUrl: string;
  imageUrl: string;
  effectivePeriod: string | null;
  publishedDate: string | null;
  gasolineEa92: number;
  gasolineEa95: number | null;
  ea95Verified: boolean;
  diesel: number;
  source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)';
  fetchedAt: number;
  synthetic: false;
}

interface MocDiskCache {
  entry: MocFuelEntry | null;
  lastCheckedAt: number;
  lastFailedUrl: string | null;
  lastFailedAt: number;
}

const MOC_CACHE_FILE = path.join('/tmp', 'goldrateoil-moc-fuel-cache.json');
const MOC_RECHECK_INTERVAL_MS = 15 * 60 * 1000;
const MOC_FAILURE_BACKOFF_MS = 10 * 60 * 1000;

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const globalForMoc = globalThis as typeof globalThis & {
  __mocFuelCacheState?: MocDiskCache;
  __mocFuelInFlight?: Promise<MocFuelEntry | null> | null;
};

function readDiskCache(): MocDiskCache {
  try {
    if (!fs.existsSync(MOC_CACHE_FILE)) {
      return {entry: null, lastCheckedAt: 0, lastFailedUrl: null, lastFailedAt: 0};
    }
    const raw = fs.readFileSync(MOC_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<MocDiskCache>;
    const entry =
      parsed.entry &&
      typeof parsed.entry.announcementUrl === 'string' &&
      typeof parsed.entry.gasolineEa92 === 'number' &&
      typeof parsed.entry.diesel === 'number'
        ? {
            ...parsed.entry,
            gasolineEa95:
              typeof parsed.entry.gasolineEa95 === 'number' &&
              parsed.entry.gasolineEa95 >= parsed.entry.gasolineEa92
                ? parsed.entry.gasolineEa95
                : null,
            ea95Verified: Boolean(
              parsed.entry.ea95Verified &&
                typeof parsed.entry.gasolineEa95 === 'number'
            ),
            source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)' as const,
            synthetic: false as const,
          }
        : null;
    return {
      entry,
      lastCheckedAt: Number(parsed.lastCheckedAt) || 0,
      lastFailedUrl: typeof parsed.lastFailedUrl === 'string' ? parsed.lastFailedUrl : null,
      lastFailedAt: Number(parsed.lastFailedAt) || 0,
    };
  } catch {
    return {entry: null, lastCheckedAt: 0, lastFailedUrl: null, lastFailedAt: 0};
  }
}

function getCache(): MocDiskCache {
  if (!globalForMoc.__mocFuelCacheState) {
    globalForMoc.__mocFuelCacheState = readDiskCache();
  }
  return globalForMoc.__mocFuelCacheState;
}

function persistCache(cache: MocDiskCache): void {
  globalForMoc.__mocFuelCacheState = cache;
  try {
    fs.writeFileSync(MOC_CACHE_FILE, JSON.stringify(cache), 'utf8');
  } catch {
    // ignore read-only fs
  }
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 6000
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
 * - Single shared cache + in-flight dedupe across /api/market-data and /api/telegram/auto-check.
 * - Never fabricates EA95 (never adds +550): returns null when EA95 is not explicitly printed.
 * - Protected by lib/gemini-quota.ts so OCR runs only once per official announcement URL.
 */
export async function fetchVerifiedMocFuelPrices(options?: {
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

  if (globalForMoc.__mocFuelInFlight) {
    return globalForMoc.__mocFuelInFlight;
  }

  const task = (async (): Promise<MocFuelEntry | null> => {
    try {
      let homeHtml = '';
      for (const homeUrl of ['https://moc.gov.kh/kh', 'https://moc.gov.kh/']) {
        try {
          const resp = await fetchWithTimeout(homeUrl, 5500);
          if (resp.ok) {
            homeHtml = await resp.text();
            break;
          }
        } catch {
          // try next URL
        }
      }
      if (!homeHtml) return cache.entry;

      const unesc = homeHtml.replace(/\\"/g, '"');
      const announceRegex =
        /\{[^{}]*"name":"([^"]*(?:ថ្លៃលក់រាយប្រេងឥន្ធនៈ|ប្រេងឥន្ធនៈនៅតាមស្ថានីយ)[^"]*)"[^{}]*"link":"(https:\/\/moc\.gov\.kh\/[^"]+)"[^{}]*"published_date":"([^"]*)"[^{}]*\}/i;
      const m = unesc.match(announceRegex);
      if (!m) return cache.entry;

      const announcementTitle = m[1];
      const announcementUrl = m[2];
      const publishedDate = m[3] || null;
      cache.lastCheckedAt = now;

      // Exact cache hit for the active 10-day announcement
      if (cache.entry && cache.entry.announcementUrl === announcementUrl) {
        persistCache(cache);
        return cache.entry;
      }

      // Reuse verified caller seed if it matches the exact same official URL
      if (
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
          announcementUrl,
          imageUrl: '',
          effectivePeriod: options.seedEffectivePeriod || publishedDate,
          publishedDate,
          gasolineEa92: Math.round(options.seedEa92),
          gasolineEa95: seedEa95Valid ? Math.round(options.seedEa95!) : null,
          ea95Verified: seedEa95Valid,
          diesel: Math.round(options.seedDiesel),
          source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
          fetchedAt: now,
          synthetic: false,
        };
        cache.entry = seeded;
        persistCache(cache);
        return seeded;
      }

      // Avoid hammering failed OCR for the same announcement URL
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

      const artResp = await fetchWithTimeout(announcementUrl, 6000);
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
      const imgResp = await fetchWithTimeout(imageUrl, 8000);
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

      recordGeminiCall('moc_ocr');
      const aiResp = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [
          {
            role: 'user',
            parts: [
              {inlineData: {mimeType, data: imgBase64}},
              {
                text: `Read this official Cambodia Ministry of Commerce (ក្រសួងពាណិជ្ជកម្ម) retail fuel price announcement image ("${announcementTitle}").
Extract ONLY the FINAL official retail station ceiling prices in Cambodian Riel (KHR) per liter (តម្លៃលក់រាយប្រេងឥន្ធនៈនៅតាមស្ថានីយ / ត្រូវលក់).
Do NOT guess or estimate any missing number.
1. gasolineEa92Khr: Regular Gasoline EA92 (សាំងធម្មតា EA92) exact integer KHR/liter.
2. dieselKhr: Diesel (ប្រេងម៉ាស៊ូត / DO) exact integer KHR/liter.
3. gasolineEa95Khr: Super Gasoline EA95 (សាំងស៊ុបពែរ EA95) exact integer KHR/liter ONLY if explicitly printed in the image; otherwise return 0. Do NOT copy EA92 into EA95.
4. effectivePeriod: Exact effective period printed on the image (Khmer or English).
Return strict JSON only.`,
              },
            ],
          },
        ],
        config: {
          temperature: 0,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              gasolineEa92Khr: {type: Type.INTEGER},
              dieselKhr: {type: Type.INTEGER},
              gasolineEa95Khr: {type: Type.INTEGER},
              effectivePeriod: {type: Type.STRING},
            },
            required: ['gasolineEa92Khr', 'dieselKhr', 'gasolineEa95Khr', 'effectivePeriod'],
          },
        },
      });

      const parsed = JSON.parse(aiResp.text || '{}') as {
        gasolineEa92Khr?: number;
        dieselKhr?: number;
        gasolineEa95Khr?: number;
        effectivePeriod?: string;
      };

      const g92 = Number(parsed.gasolineEa92Khr);
      const die = Number(parsed.dieselKhr);
      const g95Raw = Number(parsed.gasolineEa95Khr);

      if (
        Number.isFinite(g92) &&
        g92 >= 2000 &&
        g92 <= 12000 &&
        Number.isFinite(die) &&
        die >= 2000 &&
        die <= 12000
      ) {
        const ea95Valid =
          Number.isFinite(g95Raw) && g95Raw > g92 && g95Raw <= 13000;
        const entry: MocFuelEntry = {
          announcementUrl,
          imageUrl,
          effectivePeriod: parsed.effectivePeriod?.trim() || publishedDate,
          publishedDate,
          gasolineEa92: Math.round(g92),
          gasolineEa95: ea95Valid ? Math.round(g95Raw) : null,
          ea95Verified: ea95Valid,
          diesel: Math.round(die),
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
      cache.lastFailedAt = now;
      persistCache(cache);
      return cache.entry;
    } finally {
      globalForMoc.__mocFuelInFlight = null;
    }
  })();

  globalForMoc.__mocFuelInFlight = task;
  return task;
}
