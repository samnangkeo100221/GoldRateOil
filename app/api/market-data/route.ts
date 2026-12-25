import {NextRequest, NextResponse} from 'next/server';
import {GoogleGenAI, Type} from '@google/genai';
import {getTelegramPublicStatus} from '@/lib/telegram-config';

interface MocFuelCacheEntry {
  announcementUrl: string;
  effectivePeriod: string | null;
  gasolineEa92: number;
  gasolineEa95: number;
  diesel: number;
  fetchedAt: number;
}

let mocFuelCache: MocFuelCacheEntry | null = null;
let mocLastCheckedAt = 0;

export interface OHLCPoint {
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface FeedDiagnostics {
  source: string;
  status: 'LIVE' | 'NO_DATA';
  latencyMs: number;
  detail: string;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'application/json, text/html, */*',
        ...(options.headers || {}),
      },
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

function formatTimeLabel(unixSec: number, tf: string): string {
  const d = new Date(unixSec * 1000);
  if (tf === '1h' || tf === '4h') {
    return `${String(d.getDate()).padStart(2, '0')}/${String(
      d.getMonth() + 1
    ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:00`;
  }
  if (tf === '1M' || tf === '1y') {
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  }
  return `${String(d.getDate()).padStart(2, '0')}/${String(
    d.getMonth() + 1
  ).padStart(2, '0')}`;
}

function parseYahooChart(
  chartJson: unknown,
  tf: string,
  minValidPrice = 1,
  maxCandles = 22
): {
  regularMarketPrice: number | null;
  labels: string[];
  ohlc: OHLCPoint[];
  closes: number[];
} {
  const res = (
    chartJson as {
      chart?: {
        result?: Array<{
          meta?: {regularMarketPrice?: number};
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
            }>;
          };
        }>;
      };
    }
  )?.chart?.result?.[0];

  const rawReg = res?.meta?.regularMarketPrice;
  const regularMarketPrice =
    typeof rawReg === 'number' && rawReg >= minValidPrice
      ? Number(rawReg.toFixed(2))
      : null;

  const timestamps = res?.timestamp || [];
  const q = res?.indicators?.quote?.[0];
  const opens = q?.open || [];
  const highs = q?.high || [];
  const lows = q?.low || [];
  const closes = q?.close || [];

  const rawCandles: Array<{ts: number; c: OHLCPoint}> = [];
  for (let i = 0; i < timestamps.length; i++) {
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      c >= minValidPrice &&
      o >= minValidPrice
    ) {
      rawCandles.push({
        ts: timestamps[i],
        c: {
          open: Number(o.toFixed(2)),
          high: Number(Math.max(h, o, c).toFixed(2)),
          low: Number(Math.min(l, o, c).toFixed(2)),
          close: Number(c.toFixed(2)),
        },
      });
    }
  }

  // If 4h requested from 60m Yahoo data, aggregate every 4 hourly candles into 1 4h OHLC candle
  let processed = rawCandles;
  if (tf === '4h' && rawCandles.length >= 8) {
    const grouped: Array<{ts: number; c: OHLCPoint}> = [];
    for (let i = 0; i < rawCandles.length; i += 4) {
      const chunk = rawCandles.slice(i, i + 4);
      if (!chunk.length) continue;
      grouped.push({
        ts: chunk[chunk.length - 1].ts,
        c: {
          open: chunk[0].c.open,
          high: Math.max(...chunk.map((x) => x.c.high)),
          low: Math.min(...chunk.map((x) => x.c.low)),
          close: chunk[chunk.length - 1].c.close,
        },
      });
    }
    processed = grouped;
  }

  const sliced = processed.slice(-maxCandles);
  return {
    regularMarketPrice,
    labels: sliced.map((x) => formatTimeLabel(x.ts, tf)),
    ohlc: sliced.map((x) => x.c),
    closes: sliced.map((x) => x.c.close),
  };
}

function parseAcledaHtml(html: string): {
  buy: number | null;
  sell: number | null;
  asOf: string | null;
} {
  const t1 = html.indexOf('tab-content-1');
  const scope = t1 !== -1 ? html.slice(t1, t1 + 1200) : html;
  const m =
    scope.match(
      /USD\s*\/\s*KHR<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)\s*KHR<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)\s*KHR/i
    ) ||
    html.match(
      /USD\.png[^<]*<\/td>\s*<td>\s*([0-9,]+(?:\.[0-9]+)?)\s*[^<]*<\/td>\s*<td>\s*([0-9,]+(?:\.[0-9]+)?)/i
    );
  const dateM = html.match(/The Exchange Rate as of\s*([^<]+)/i);
  const asOf = dateM
    ? dateM[1].replace(/&nbsp;/g, ' ').trim()
    : null;
  if (m) {
    const b = Number(m[1].replace(/,/g, ''));
    const s = Number(m[2].replace(/,/g, ''));
    if (b > 3000 && s >= b) {
      return {buy: b, sell: s, asOf};
    }
  }
  return {buy: null, sell: null, asOf: null};
}

/**
 * Fetches Cambodia's official 10-day retail fuel price announcement directly from
 * the Ministry of Commerce (moc.gov.kh), which updates on the 1st, 11th, and 21st
 * of every month (unlike GlobalPetrolPrices which lags up to 7 days).
 * Parsed results are cached per announcement URL so Gemini vision runs only once per cycle.
 */
async function fetchCambodiaMocFuelPrices(): Promise<MocFuelCacheEntry | null> {
  const now = Date.now();
  // Re-check moc.gov.kh homepage at most once every 15 minutes when we already have a cached price
  if (mocFuelCache && now - mocLastCheckedAt < 15 * 60 * 1000) {
    return mocFuelCache;
  }

  try {
    const homeResp = await fetchWithTimeout('https://moc.gov.kh/', {}, 5500);
    if (!homeResp.ok) return mocFuelCache;
    const homeHtml = await homeResp.text();
    const unesc = homeHtml.replace(/\\"/g, '"');

    // Locate latest retail fuel price announcement in publicAnnouncementList
    const announceRegex =
      /\{[^{}]*"name":"([^"]*(?:ថ្លៃលក់រាយប្រេងឥន្ធនៈ|ប្រេងឥន្ធនៈនៅតាមស្ថានីយ)[^"]*)"[^{}]*"link":"(https:\/\/moc\.gov\.kh\/[^"]+)"[^{}]*"published_date":"([^"]*)"[^{}]*\}/i;
    const m = unesc.match(announceRegex);
    if (!m) return mocFuelCache;

    const announcementTitle = m[1];
    const announcementUrl = m[2];
    const publishedDate = m[3] || null;
    mocLastCheckedAt = now;

    // Cache hit: same official 10-day announcement already parsed
    if (mocFuelCache && mocFuelCache.announcementUrl === announcementUrl) {
      return mocFuelCache;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return mocFuelCache;

    // Fetch announcement page to get the official MOC notice image URL
    const artResp = await fetchWithTimeout(announcementUrl, {}, 6000);
    if (!artResp.ok) return mocFuelCache;
    const artHtml = await artResp.text();
    const artUnesc = artHtml.replace(/\\"/g, '"');
    const imgMatch = artUnesc.match(
      /"url":"(https:\/\/s2\.moc\.gov\.kh\/mocspace\/[^"]+\.(?:jpg|jpeg|png|webp))"/i
    );
    if (!imgMatch) return mocFuelCache;

    const imgUrl = imgMatch[1];
    const imgResp = await fetchWithTimeout(imgUrl, {}, 8000);
    if (!imgResp.ok) return mocFuelCache;
    const contentType = imgResp.headers.get('content-type') || 'image/jpeg';
    const mimeType = contentType.includes('png')
      ? 'image/png'
      : contentType.includes('webp')
        ? 'image/webp'
        : 'image/jpeg';
    const imgBase64 = Buffer.from(await imgResp.arrayBuffer()).toString(
      'base64'
    );

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });

    const aiResp = await ai.models.generateContent({
      model: 'gemini-3.5-flash-lite',
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType,
                data: imgBase64,
              },
            },
            {
              text: `Read this official Cambodia Ministry of Commerce (ក្រសួងពាណិជ្ជកម្ម) retail fuel price announcement image ("${announcementTitle}").
Extract the FINAL official retail station ceiling prices in Cambodian Riel (KHR) per liter (តម្លៃលក់រាយប្រេងឥន្ធនៈនៅតាមស្ថានីយ / ត្រូវលក់):
1. gasolineEa92Khr: Regular Gasoline EA92 (សាំងធម្មតា EA92) integer price in KHR/liter.
2. dieselKhr: Diesel (ប្រេងម៉ាស៊ូត / DO) integer price in KHR/liter.
3. gasolineEa95Khr: Super Gasoline EA95 (សាំងស៊ុបពែរ) integer price in KHR/liter if explicitly shown, otherwise 0.
4. effectivePeriod: Short effective period string (e.g. "11–21 Dec 2026").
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
          required: ['gasolineEa92Khr', 'dieselKhr', 'effectivePeriod'],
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
      const g95 =
        Number.isFinite(g95Raw) && g95Raw >= g92 && g95Raw <= 13000
          ? Math.round(g95Raw)
          : Math.round(g92) + 550;
      mocFuelCache = {
        announcementUrl,
        effectivePeriod: parsed.effectivePeriod?.trim() || publishedDate,
        gasolineEa92: Math.round(g92),
        gasolineEa95: g95,
        diesel: Math.round(die),
        fetchedAt: now,
      };
      return mocFuelCache;
    }
  } catch {
    // Fall back to cache or GlobalPetrolPrices
  }
  return mocFuelCache;
}

export async function GET(req: NextRequest) {
  const {searchParams} = new URL(req.url);
  const rawTf = searchParams.get('tf') || '1d';
  const tf = ['1h', '4h', '1d', '1w', '1M', '1y'].includes(rawTf) ? rawTf : '1d';

  const rawScope = searchParams.get('scope') || 'all';
  const scope: 'all' | 'forex' | 'gold' | 'fuel' =
    rawScope === 'forex' || rawScope === 'gold' || rawScope === 'fuel'
      ? rawScope
      : 'all';

  const wantForex = scope === 'all' || scope === 'forex';
  const wantGold = scope === 'all' || scope === 'gold';
  const wantFuel = scope === 'all' || scope === 'fuel';

  const diagnostics: Record<string, FeedDiagnostics> = {};
  const yfInterval =
    tf === '1h'
      ? '60m'
      : tf === '4h'
        ? '60m'
        : tf === '1w' || tf === '1y'
          ? '1wk'
          : tf === '1M'
            ? '1mo'
            : '1d';
  const yfRange =
    tf === '1h'
      ? '5d'
      : tf === '4h'
        ? '10d'
        : tf === '1w'
          ? '6mo'
          : tf === '1y'
            ? '1y'
            : tf === '1M'
              ? '2y'
              : '1mo';

  // 1 & 2. Independent FOREX + ACLEDA + NBC + DXY + US10Y section
  let interRate: number | null = null;
  let fxChangePct: number | null = null;
  let rateLabels: string[] = [];
  let interSeries: number[] = [];
  let interOhlc: OHLCPoint[] = [];
  let acledaBuy: number | null = null;
  let acledaSell: number | null = null;
  let acledaAsOf: string | null = null;
  let acledaSeries: number[] = [];
  let nbcRate: number | null = null;
  let fxRates: {
    THB: number | null;
    VND: number | null;
    EUR: number | null;
    CNY: number | null;
  } = {THB: null, VND: null, EUR: null, CNY: null};
  let dxyPrice: number | null = null;
  let dxyChangePct: number | null = null;
  let dxyLabels: string[] = [];
  let dxySeries: number[] = [];
  let us10yYield: number | null = null;
  let us10yChangePct: number | null = null;

  if (wantForex) {
    const t0Forex = Date.now();
    const t0Acleda = Date.now();

    const [erResp, yfFxResp, acResp, dxyResp, tnxResp, nbcResp] =
      await Promise.allSettled([
        fetchWithTimeout('https://open.er-api.com/v6/latest/USD'),
        fetchWithTimeout(
          `https://query1.finance.yahoo.com/v8/finance/chart/KHR=X?interval=${yfInterval}&range=${yfRange}`
        ),
        fetchWithTimeout(
          'https://www.acledabank.com.kh/kh/eng/ps_cmforeignexchange',
          {},
          6000
        ),
        fetchWithTimeout(
          `https://query1.finance.yahoo.com/v8/finance/chart/DX-Y.NYB?interval=${yfInterval}&range=${yfRange}`,
          {},
          5500
        ),
        fetchWithTimeout(
          'https://query1.finance.yahoo.com/v8/finance/chart/%5ETNX?interval=1d&range=5d',
          {},
          5000
        ),
        fetchWithTimeout(
          'https://www.nbc.gov.kh/english/economic_research/exchange_rate.php',
          {},
          5000
        ),
      ]);

    try {
      if (yfFxResp.status === 'fulfilled' && yfFxResp.value.ok) {
        const yfJson = await yfFxResp.value.json();
        const parsed = parseYahooChart(yfJson, tf, 3500, tf === '1y' ? 36 : 20);
        if (parsed.regularMarketPrice) {
          interRate = parsed.regularMarketPrice;
        }
        if (parsed.ohlc.length > 0) {
          rateLabels = parsed.labels;
          interOhlc = parsed.ohlc;
          interSeries = parsed.closes;
        }
      }

      if (erResp.status === 'fulfilled' && erResp.value.ok) {
        const erJson = await erResp.value.json();
        const r = erJson?.rates || {};
        fxRates = {
          THB: typeof r.THB === 'number' ? Number(r.THB.toFixed(3)) : null,
          VND: typeof r.VND === 'number' ? Number(r.VND.toFixed(0)) : null,
          EUR: typeof r.EUR === 'number' ? Number(r.EUR.toFixed(4)) : null,
          CNY: typeof r.CNY === 'number' ? Number(r.CNY.toFixed(4)) : null,
        };
        if (r.KHR && Number(r.KHR) > 3500) {
          interRate = Number(Number(r.KHR).toFixed(2));
          if (interOhlc.length > 0) {
            const last = {...interOhlc[interOhlc.length - 1], close: interRate};
            if (interRate > last.high) last.high = interRate;
            if (interRate < last.low) last.low = interRate;
            interOhlc[interOhlc.length - 1] = last;
            interSeries[interSeries.length - 1] = interRate;
          }
        }
      }

      if (interSeries.length >= 2) {
        const first = interSeries[0];
        const last = interSeries[interSeries.length - 1];
        if (first > 0) {
          fxChangePct = Number((((last - first) / first) * 100).toFixed(2));
        }
      }
    } catch {
      // leave null if failed
    }

    try {
      if (dxyResp.status === 'fulfilled' && dxyResp.value.ok) {
        const dxyJson = await dxyResp.value.json();
        const parsedDxy = parseYahooChart(
          dxyJson,
          tf,
          70,
          tf === '1y' ? 36 : 22
        );
        if (parsedDxy.regularMarketPrice) {
          dxyPrice = parsedDxy.regularMarketPrice;
        } else if (parsedDxy.closes.length > 0) {
          dxyPrice = parsedDxy.closes[parsedDxy.closes.length - 1];
        }
        if (parsedDxy.closes.length > 0) {
          dxyLabels = parsedDxy.labels;
          dxySeries = parsedDxy.closes;
          const prevClose =
            parsedDxy.closes.length >= 2
              ? parsedDxy.closes[parsedDxy.closes.length - 2]
              : parsedDxy.closes[0];
          if (prevClose > 0 && dxyPrice !== null) {
            dxyChangePct = Number(
              (((dxyPrice - prevClose) / prevClose) * 100).toFixed(2)
            );
          }
        }
      }
    } catch {
      // leave null if failed
    }

    try {
      if (tnxResp.status === 'fulfilled' && tnxResp.value.ok) {
        const tnxJson = await tnxResp.value.json();
        const meta = tnxJson?.chart?.result?.[0]?.meta;
        const p = meta?.regularMarketPrice;
        const prev = meta?.chartPreviousClose;
        if (typeof p === 'number' && p > 0) {
          us10yYield = Number(p.toFixed(2));
          if (typeof prev === 'number' && prev > 0) {
            us10yChangePct = Number((((p - prev) / prev) * 100).toFixed(2));
          }
        }
      }
    } catch {
      // leave null if failed
    }

    try {
      if (nbcResp.status === 'fulfilled' && nbcResp.value.ok) {
        const nbcHtml = await nbcResp.value.text();
        const m =
          nbcHtml.match(/Official\s+Exchange\s+Rate[^0-9]*([0-9,]{4,6})/i) ||
          nbcHtml.match(/1\s*USD\s*=\s*([0-9,]{4,6})\s*KHR/i);
        if (m) {
          const val = Number(m[1].replace(/,/g, ''));
          if (val >= 3500 && val <= 5000) {
            nbcRate = Math.round(val);
          }
        }
      }
    } catch {
      // fallback below
    }
    if (nbcRate === null && interRate !== null) {
      nbcRate = Math.round(interRate);
    }

    diagnostics.forex = {
      source: 'Yahoo Finance (KHR=X, DXY, US10Y) & ExchangeRate-API',
      status: interRate !== null ? 'LIVE' : 'NO_DATA',
      latencyMs: Date.now() - t0Forex,
      detail:
        interRate !== null
          ? `1 USD = ${interRate.toFixed(2)} KHR · DXY ${dxyPrice !== null ? dxyPrice.toFixed(2) : '--'} (${interOhlc.length} ទៀន OHLC)`
          : 'មិនអាចទាញទិន្នន័យបាន',
    };

    try {
      if (acResp.status === 'fulfilled' && acResp.value.ok) {
        const html = await acResp.value.text();
        const parsed = parseAcledaHtml(html);
        acledaBuy = parsed.buy;
        acledaSell = parsed.sell;
        acledaAsOf = parsed.asOf;
      }
    } catch {
      // leave null if failed
    }

    if (acledaSell !== null && rateLabels.length > 0) {
      acledaSeries = rateLabels.map(() => acledaSell as number);
    }

    diagnostics.acleda = {
      source: 'ACLEDA Bank Cambodia & NBC Official Rate',
      status: acledaBuy !== null && acledaSell !== null ? 'LIVE' : 'NO_DATA',
      latencyMs: Date.now() - t0Acleda,
      detail:
        acledaBuy !== null && acledaSell !== null
          ? `ទិញ ${acledaBuy.toLocaleString()} ៛ / លក់ ${acledaSell.toLocaleString()} ៛${nbcRate ? ` · NBC ${nbcRate.toLocaleString()} ៛` : ''}`
          : 'មិនអាចទាញទិន្នន័យពី ACLEDA បាន',
    };
  }

  // 3. Independent GOLD XAU/USD section
  let goldOz: number | null = null;
  let goldLabels: string[] = [];
  let goldOhlc: OHLCPoint[] = [];
  let goldSeries: number[] = [];
  let goldSourceUsed = 'COMEX Gold (GC=F) / Spot XAU';

  if (wantGold) {
    const t0Gold = Date.now();
    try {
      const tfMap: Record<string, [string, number]> = {
        '1h': ['1h', 22],
        '4h': ['4h', 22],
        '1d': ['1d', 22],
        '1w': ['1w', 22],
        '1M': ['1M', 16],
        '1y': ['1w', 52],
      };
      const [bInt, bLim] = tfMap[tf] || ['1d', 22];

      const [binanceResp, yfGoldResp, spotGoldResp] = await Promise.allSettled([
        fetchWithTimeout(
          `https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${bInt}&limit=${bLim}`,
          {},
          4500
        ),
        fetchWithTimeout(
          `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${yfInterval}&range=${yfRange}`,
          {},
          5500
        ),
        fetchWithTimeout('https://api.gold-api.com/price/XAU', {}, 4500),
      ]);

      // Check Binance PAXGUSDT first for high-precision intraday/daily OHLC
      if (binanceResp.status === 'fulfilled' && binanceResp.value.ok) {
        const klines = await binanceResp.value.json();
        if (Array.isArray(klines) && klines.length >= 5) {
          goldLabels = klines.map((k: [number]) =>
            formatTimeLabel(Math.floor(k[0] / 1000), tf)
          );
          goldOhlc = klines.map(
            (k: [number, string, string, string, string]) => ({
              open: Number(Number(k[1]).toFixed(2)),
              high: Number(Number(k[2]).toFixed(2)),
              low: Number(Number(k[3]).toFixed(2)),
              close: Number(Number(k[4]).toFixed(2)),
            })
          );
          goldSeries = goldOhlc.map((c) => c.close);
          goldOz = goldSeries[goldSeries.length - 1];
          goldSourceUsed = 'Binance PAXG/USD OHLC';
        }
      }

      // If Binance wasn't available, use Yahoo Finance COMEX Gold (GC=F) OHLC
      if (
        goldOhlc.length === 0 &&
        yfGoldResp.status === 'fulfilled' &&
        yfGoldResp.value.ok
      ) {
        const yfJson = await yfGoldResp.value.json();
        const parsed = parseYahooChart(yfJson, tf, 1000, 22);
        if (parsed.regularMarketPrice) {
          goldOz = parsed.regularMarketPrice;
        }
        if (parsed.ohlc.length > 0) {
          goldLabels = parsed.labels;
          goldOhlc = parsed.ohlc;
          goldSeries = parsed.closes;
          goldSourceUsed = 'Yahoo Finance COMEX Gold (GC=F)';
        }
      }

      // Overlay latest spot price if gold-api responded
      if (spotGoldResp.status === 'fulfilled' && spotGoldResp.value.ok) {
        const gJson = await spotGoldResp.value.json();
        if (gJson && Number(gJson.price) > 1000) {
          goldOz = Number(Number(gJson.price).toFixed(2));
          if (goldOhlc.length > 0) {
            const last = {...goldOhlc[goldOhlc.length - 1], close: goldOz};
            if (goldOz > last.high) last.high = goldOz;
            if (goldOz < last.low) last.low = goldOz;
            goldOhlc[goldOhlc.length - 1] = last;
            goldSeries[goldSeries.length - 1] = goldOz;
          }
        }
      }
    } catch {
      // leave null if failed
    }

    diagnostics.gold = {
      source: goldSourceUsed,
      status: goldOz !== null ? 'LIVE' : 'NO_DATA',
      latencyMs: Date.now() - t0Gold,
      detail:
        goldOz !== null
          ? `$${goldOz.toFixed(2)} / oz (${goldOhlc.length} ទៀន OHLC)`
          : 'មិនអាចទាញទិន្នន័យមាសបាន',
    };
  }

  // 4. Independent FUEL / CRUDE OIL section
  let brentOil: number | null = null;
  let wtiOil: number | null = null;
  let brentSeries: number[] = [];
  let brentOhlc: OHLCPoint[] = [];
  let fuelLabels: string[] = [];
  let khGasoline: number | null = null;
  let khGasolineSuper: number | null = null;
  let khDiesel: number | null = null;
  let khFuelAsOf: string | null = null;
  let khFuelSource: string | null = null;

  if (wantFuel) {
    const t0Oil = Date.now();

    const parseGlobalPetrolPricesKhr = (
      html: string
    ): {priceKhr: number | null; updatedDate: string | null} => {
      let priceKhr: number | null = null;
      let usdPerLiter: number | null = null;

      // Strategy 1: Scan ALL "Current price" table rows (the 1st table is USD/Liter, the 2nd table is KHR/Liter)
      const rowRegex =
        /Current price<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)\s*<\/td>/gi;
      for (const match of html.matchAll(rowRegex)) {
        const val = Number(match[1].replace(/,/g, ''));
        if (val >= 1500 && val <= 15000) {
          priceKhr = Math.round(val);
          break;
        } else if (val >= 0.4 && val <= 4.0 && usdPerLiter === null) {
          usdPerLiter = val;
        }
      }

      // Strategy 2: Fallback to the narrative summary ("KHR 5,000.00 per liter or USD 1.23")
      if (priceKhr === null) {
        const summaryMatch = html.match(
          /KHR\s*([0-9,]+(?:\.[0-9]+)?)\s*per\s*liter\s*or\s*USD/i
        );
        if (summaryMatch) {
          const val = Number(summaryMatch[1].replace(/,/g, ''));
          if (val >= 1500 && val <= 15000) {
            priceKhr = Math.round(val);
          }
        }
      }

      // Strategy 3: If only USD/Liter was parsed and live interRate exists, convert directly
      if (priceKhr === null && usdPerLiter !== null && interRate !== null) {
        priceKhr = Math.round((usdPerLiter * interRate) / 50) * 50;
      }

      const dateMatch = html.match(
        /(?:updated on|latest update from)\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i
      );
      const updatedDate = dateMatch ? dateMatch[1].trim() : null;

      return {priceKhr, updatedDate};
    };

    try {
      const [brentResp, wtiResp, mocFuelResult, khGasResp, khDieResp] =
        await Promise.allSettled([
          fetchWithTimeout(
            `https://query1.finance.yahoo.com/v8/finance/chart/BZ=F?interval=${yfInterval}&range=${yfRange}`
          ),
          fetchWithTimeout(
            'https://query1.finance.yahoo.com/v8/finance/chart/CL=F?interval=1d&range=5d'
          ),
          fetchCambodiaMocFuelPrices(),
          fetchWithTimeout(
            'https://www.globalpetrolprices.com/Cambodia/gasoline_prices/',
            {},
            9000
          ),
          fetchWithTimeout(
            'https://www.globalpetrolprices.com/Cambodia/diesel_prices/',
            {},
            9000
          ),
        ]);

      if (brentResp.status === 'fulfilled' && brentResp.value.ok) {
        const bJson = await brentResp.value.json();
        const parsed = parseYahooChart(bJson, tf, 20, 22);
        if (parsed.regularMarketPrice) {
          brentOil = parsed.regularMarketPrice;
        }
        if (parsed.ohlc.length > 0) {
          fuelLabels = parsed.labels;
          brentOhlc = parsed.ohlc;
          brentSeries = parsed.closes;
        }
      }

      if (wtiResp.status === 'fulfilled' && wtiResp.value.ok) {
        const wJson = await wtiResp.value.json();
        const wPrice = wJson?.chart?.result?.[0]?.meta?.regularMarketPrice;
        if (typeof wPrice === 'number' && wPrice > 20) {
          wtiOil = Number(wPrice.toFixed(2));
        }
      }

      // Priority 1: Official Ministry of Commerce Cambodia (moc.gov.kh) 10-day retail announcement
      if (mocFuelResult.status === 'fulfilled' && mocFuelResult.value) {
        const moc = mocFuelResult.value;
        khGasoline = moc.gasolineEa92;
        khGasolineSuper = moc.gasolineEa95;
        khDiesel = moc.diesel;
        khFuelAsOf = moc.effectivePeriod;
        khFuelSource = 'ក្រសួងពាណិជ្ជកម្ម (MOC)';
      }

      // Fallback 2: GlobalPetrolPrices if MOC was unavailable
      if (
        khGasoline === null &&
        khGasResp.status === 'fulfilled' &&
        khGasResp.value.ok
      ) {
        const gasHtml = await khGasResp.value.text();
        const parsedGas = parseGlobalPetrolPricesKhr(gasHtml);
        if (parsedGas.priceKhr !== null) {
          khGasoline = parsedGas.priceKhr;
          khGasolineSuper = khGasoline + 550;
          khFuelSource = 'GlobalPetrolPrices';
        }
        if (!khFuelAsOf && parsedGas.updatedDate) {
          khFuelAsOf = parsedGas.updatedDate;
        }
      }

      if (
        khDiesel === null &&
        khDieResp.status === 'fulfilled' &&
        khDieResp.value.ok
      ) {
        const dieHtml = await khDieResp.value.text();
        const parsedDie = parseGlobalPetrolPricesKhr(dieHtml);
        if (parsedDie.priceKhr !== null) {
          khDiesel = parsedDie.priceKhr;
          if (!khFuelSource) khFuelSource = 'GlobalPetrolPrices';
        }
        if (!khFuelAsOf && parsedDie.updatedDate) {
          khFuelAsOf = parsedDie.updatedDate;
        }
      }
    } catch {
      // leave null if failed
    }

    diagnostics.oil = {
      source: `Yahoo Finance (BZ=F / CL=F) & ${khFuelSource || 'MOC / GlobalPetrolPrices'}`,
      status:
        brentOil !== null || khGasoline !== null || khDiesel !== null
          ? 'LIVE'
          : 'NO_DATA',
      latencyMs: Date.now() - t0Oil,
      detail:
        [
          brentOil !== null ? `Brent $${brentOil.toFixed(2)}` : null,
          wtiOil !== null ? `WTI $${wtiOil.toFixed(2)}` : null,
          khGasoline !== null ? `សាំង ${khGasoline.toLocaleString()}៛` : null,
          khDiesel !== null ? `ម៉ាស៊ូត ${khDiesel.toLocaleString()}៛` : null,
          khFuelAsOf ? `(${khFuelAsOf})` : null,
        ]
          .filter(Boolean)
          .join(' · ') || 'មិនអាចទាញទិន្នន័យប្រេងបាន',
    };
  }

  const tgStatus = getTelegramPublicStatus();
  const payload: Record<string, unknown> = {
    ok: true,
    scope,
    timestamp: new Date().toISOString(),
    diagnostics,
    telegramConfigured: tgStatus.configured,
    defaultChatId: tgStatus.defaultChatId,
  };

  if (wantForex) {
    Object.assign(payload, {
      interRate,
      fxChangePct,
      fxRates,
      nbcRate,
      dxyPrice,
      dxyChangePct,
      dxyLabels,
      dxySeries,
      us10yYield,
      us10yChangePct,
      rateLabels,
      interSeries,
      interOhlc,
      acledaBuy,
      acledaSell,
      acledaAsOf,
      acledaSeries,
    });
  }

  if (wantGold) {
    Object.assign(payload, {
      goldOz,
      goldLabels,
      goldOhlc,
      goldSeries,
    });
  }

  if (wantFuel) {
    Object.assign(payload, {
      brentOil,
      wtiOil,
      brentSeries,
      brentOhlc,
      fuelLabels,
      khGasoline,
      khGasolineSuper,
      khDiesel,
      khFuelAsOf,
      khFuelSource,
    });
  }

  return NextResponse.json(payload);
}
