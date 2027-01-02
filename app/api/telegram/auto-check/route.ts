import {NextRequest, NextResponse} from 'next/server';
import {OHLCPoint} from '@/lib/indicators';
import {
  fetchVerifiedMocFuelPrices,
  getLastVerifiedMocFuelEntry,
  MOC_CACHE_VERSION,
} from '@/lib/moc-fuel';
import {getGeminiQuotaStatus} from '@/lib/gemini-quota';
import {
  buildAssetAnalysisSnapshot,
  buildTelegramReportV10,
  buildTelegramReportV10Markdown,
  getTrendEmoji,
  TelegramAssetKey,
  TelegramNewsEntry,
} from '@/lib/telegram-report';
import {
  detectHybridSpecialEvents,
  loadHybridAiState,
  runHybridDeepAiIfNeeded,
  saveHybridAiState,
  toHybridAiDisplaySnapshot,
} from '@/lib/hybrid-ai-state';
import {translateHeadlinesToKhmer} from '@/lib/translate-khmer';
import {
  hasKhmerLetters,
  isMarketRelevantNews,
  summarizeKhmerNewsBullet,
} from '@/lib/khmer-text';
import {verifyOwnerRequest} from '@/lib/server-auth';
import {
  AutoCheckState,
  CHAT_ID_PATTERN,
  getTelegramPublicStatus,
  getTelegramStore,
  recordAutoCheckMeta,
  recordTelegramSendResult,
  resolveTelegramCredentials,
  savePersistedAutoCheckState,
} from '@/lib/telegram-config';

export type {AutoCheckState};

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const FOREX_MIN_CHANGE_KHR = 1;
const KH_FUEL_MIN_CHANGE_KHR = 1;
const EXTREME_PCT_COOLDOWN_MS = 30 * 60 * 1000;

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
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/html, */*',
        ...(options.headers || {}),
      },
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

function isAssetMarketOpen(asset: 'forex' | 'gold' | 'fuel', nowMs: number): boolean {
  const ict = new Date(nowMs + 7 * 3600 * 1000);
  const day = ict.getUTCDay();
  const hour = ict.getUTCHours();
  const secOfWeek =
    day * 86400 + hour * 3600 + ict.getUTCMinutes() * 60 + ict.getUTCSeconds();
  const weekCloseSec = 6 * 86400 + 4 * 3600; // Sat 04:00 ICT

  if (asset === 'forex') {
    const weekOpenSec = 1 * 86400 + 4 * 3600; // Mon 04:00 ICT
    const closed = secOfWeek < weekOpenSec || secOfWeek >= weekCloseSec;
    const rollover = !closed && day >= 2 && day <= 5 && hour === 4;
    return !closed && !rollover;
  }

  // Gold & Fuel: Mon 05:00 ICT -> Sat 04:00 ICT, break Tue–Fri 04:00–05:00 ICT
  const weekOpenSec = 1 * 86400 + 5 * 3600;
  const closed = secOfWeek < weekOpenSec || secOfWeek >= weekCloseSec;
  const dailyBreak = !closed && day >= 2 && day <= 5 && hour === 4;
  return !closed && !dailyBreak;
}

function formatIctNow(): string {
  const d = new Date(Date.now() + 7 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} ICT`;
}

function fmtNum(n: number | null | undefined, decimals = 0): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '--';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtDelta(
  prev: number | undefined,
  curr: number,
  decimals: number,
  unit: string
): string {
  if (typeof prev !== 'number') return `${fmtNum(curr, decimals)} ${unit}`;
  const diff = curr - prev;
  const pct = prev > 0 ? (diff / prev) * 100 : null;
  const sign = diff > 0 ? '+' : '';
  const icon = getTrendEmoji(diff, pct);
  const pre = unit === '$' ? '$' : '';
  const suf = unit === '$' ? '' : ` ${unit}`;
  return `${icon} ${pre}${fmtNum(prev, decimals)}${suf} → ${pre}${fmtNum(curr, decimals)}${suf} (${sign}${diff.toFixed(decimals)}${unit})`;
}

function isDiff(curr: number, prev: number | undefined, minDelta: number): boolean {
  if (typeof prev !== 'number' || !Number.isFinite(prev)) return false;
  return Number(Math.abs(curr - prev).toFixed(4)) >= minDelta;
}

interface YahooChartJson {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
      };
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

function parseYahooSeries(j: YahooChartJson): {
  price: number | null;
  changePct: number | null;
  series: number[];
  ohlc: OHLCPoint[];
} {
  const res = j?.chart?.result?.[0];
  const meta = res?.meta;
  const q = res?.indicators?.quote?.[0];
  const series: number[] = [];
  const ohlc: OHLCPoint[] = [];

  if (q && Array.isArray(q.close)) {
    for (let i = 0; i < q.close.length; i++) {
      const c = q.close[i];
      const o = q.open?.[i] ?? c;
      const h = q.high?.[i] ?? c;
      const l = q.low?.[i] ?? c;
      if (
        typeof c === 'number' &&
        Number.isFinite(c) &&
        c > 0 &&
        typeof o === 'number' &&
        typeof h === 'number' &&
        typeof l === 'number'
      ) {
        series.push(Number(c.toFixed(2)));
        ohlc.push({
          open: Number(o.toFixed(2)),
          high: Number(h.toFixed(2)),
          low: Number(l.toFixed(2)),
          close: Number(c.toFixed(2)),
        });
      }
    }
  }

  const price =
    typeof meta?.regularMarketPrice === 'number' &&
    Number.isFinite(meta.regularMarketPrice)
      ? Number(meta.regularMarketPrice.toFixed(2))
      : series.length > 0
        ? series[series.length - 1]
        : null;

  const base =
    typeof meta?.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
      ? meta.chartPreviousClose
      : typeof meta?.previousClose === 'number' && meta.previousClose > 0
        ? meta.previousClose
        : series.length >= 2
          ? series[0]
          : null;

  const changePct =
    price !== null && base !== null && base > 0
      ? Number((((price - base) / base) * 100).toFixed(2))
      : null;

  return {price, changePct, series: series.slice(-40), ohlc: ohlc.slice(-40)};
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function extractRssHeadlines(
  xml: string,
  region: 'CAMBODIA' | 'GLOBAL',
  max = 2
): TelegramNewsEntry[] {
  const out: TelegramNewsEntry[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const titleMatch = m[1].match(/<title>([\s\S]*?)<\/title>/i);
    if (!titleMatch) continue;
    const title = decodeXmlEntities(titleMatch[1])
      .replace(/\s+-\s+[^-]{2,45}$/, '')
      .trim();
    if (title.length < 10) continue;
    out.push({region, title});
    if (out.length >= max) break;
  }
  return out;
}

let cachedReportNews: {ts: number; items: TelegramNewsEntry[]} = {
  ts: 0,
  items: [],
};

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

async function fetchLiveNewsForReport(): Promise<TelegramNewsEntry[]> {
  if (
    Date.now() - cachedReportNews.ts < 5 * 60 * 1000 &&
    cachedReportNews.items.length > 0
  ) {
    return cachedReportNews.items;
  }
  const khUrl =
    'https://news.google.com/rss/search?q=Cambodia+NBC+OR+riel+OR+fuel+OR+Ministry+of+Commerce+OR+inflation&hl=en-US&gl=US&ceid=US:en';
  const glUrl =
    'https://news.google.com/rss/search?q=XAU+USD+gold+OR+Brent+oil+OR+OPEC+OR+Federal+Reserve+OR+CPI+OR+NFP&hl=en-US&gl=US&ceid=US:en';

  const [khRes, glRes] = await Promise.allSettled([
    fetchWithTimeout(khUrl, {}, 3500),
    fetchWithTimeout(glUrl, {}, 3500),
  ]);

  // Pull a wider pool, then filter to ONLY high-impact market headlines BEFORE translating
  const rawKh: TelegramNewsEntry[] = [];
  const rawGl: TelegramNewsEntry[] = [];
  if (khRes.status === 'fulfilled' && khRes.value.ok) {
    rawKh.push(
      ...extractRssHeadlines(await khRes.value.text(), 'CAMBODIA', 8).filter((n) =>
        isMarketRelevantNews(n.title)
      )
    );
  }
  if (glRes.status === 'fulfilled' && glRes.value.ok) {
    rawGl.push(
      ...extractRssHeadlines(await glRes.value.text(), 'GLOBAL', 8).filter((n) =>
        isMarketRelevantNews(n.title)
      )
    );
  }

  const candidates = [...rawKh.slice(0, 4), ...rawGl.slice(0, 4)];
  let finalItems: TelegramNewsEntry[] = [];

  if (candidates.length > 0) {
    let translatedTitles = candidates.map((x) => x.title);
    try {
      translatedTitles = await translateHeadlinesToKhmer(
        candidates.map((x) => x.title)
      );
    } catch {
      // keep raw titles; untranslated English items will be skipped below
    }

    const seen = new Set<string>();
    const keptKh: TelegramNewsEntry[] = [];
    const keptGl: TelegramNewsEntry[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const rawKm = translatedTitles[i];
      if (typeof rawKm !== 'string' || !hasKhmerLetters(rawKm)) continue;
      if (!isMarketRelevantNews(candidates[i].title) && !isMarketRelevantNews(rawKm)) {
        continue;
      }
      const summary = summarizeKhmerNewsBullet(rawKm, 115);
      if (!summary || !hasKhmerLetters(summary)) continue;
      const dedupeKey = summary.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      if (candidates[i].region === 'CAMBODIA' && keptKh.length < 2) {
        keptKh.push({region: 'CAMBODIA', title: summary});
      } else if (candidates[i].region === 'GLOBAL' && keptGl.length < 2) {
        keptGl.push({region: 'GLOBAL', title: summary});
      }
    }

    finalItems = [...keptKh, ...keptGl];
  }

  if (finalItems.length > 0) {
    cachedReportNews = {ts: Date.now(), items: finalItems};
  }
  return finalItems;
}

async function fetchForexLive(includeGlobal: boolean) {
  const out: {
    acledaBuy: number | null;
    acledaSell: number | null;
    acledaAsOf: string | null;
    nbcRate: number | null;
    interRate: number | null;
    interRateSource: string | null;
    interSeries: number[];
    interOhlc: OHLCPoint[];
  } = {
    acledaBuy: null,
    acledaSell: null,
    acledaAsOf: null,
    nbcRate: null,
    interRate: null,
    interRateSource: null,
    interSeries: [],
    interOhlc: [],
  };

  const tasks = [
    fetchWithTimeout('https://www.acledabank.com.kh/kh/eng/ps_cmforeignexchange', {headers: {'Accept-Language': 'en-US,en;q=0.9,km;q=0.8'}}, 8500),
    fetchWithTimeout('https://www.nbc.gov.kh/english/economic_research/exchange_rate.php', {}, 6500),
    ...(includeGlobal
      ? [
          fetchWithTimeout('https://query1.finance.yahoo.com/v8/finance/chart/KHR=X?interval=1h&range=5d'),
          fetchWithTimeout('https://open.er-api.com/v6/latest/USD'),
        ]
      : []),
  ];

  const [acRes, nbcRes, yfRes, erRes] = await Promise.allSettled(tasks);

  const parseAcledaHtml = (html: string) => {
    const t1 = html.indexOf('tab-content-1');
    const scope = t1 !== -1 ? html.slice(t1, t1 + 1600) : html;
    const m =
      scope.match(
        /USD\s*\/\s*KHR<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)\s*KHR<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)\s*KHR/i
      ) ||
      html.match(
        /USD\.png[^<]*<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)[^<]*<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)/i
      ) ||
      scope.match(
        /USD\.png[^>]*>[\s\S]{0,120}?([34][,\s]?[0-9]{3})[\s\S]{0,200}?([34][,\s]?[0-9]{3})/i
      );
    if (m) {
      const b = Number(m[1].replace(/[,\s]/g, ''));
      const s = Number(m[2].replace(/[,\s]/g, ''));
      if (b > 3000 && s >= b && s < 6000) {
        out.acledaBuy = b;
        out.acledaSell = s;
      }
    }
    const dm = html.match(/The Exchange Rate as of\s*([^<]+)/i);
    if (dm) out.acledaAsOf = dm[1].replace(/&nbsp;/g, ' ').trim();
  };

  if (acRes?.status === 'fulfilled' && acRes.value.ok) {
    try {
      parseAcledaHtml(await acRes.value.text());
    } catch {
      // ignore
    }
  }

  if (out.acledaBuy === null || out.acledaSell === null) {
    try {
      const retryResp = await fetchWithTimeout(
        'https://www.acledabank.com.kh/kh/khm/ps_cmforeignexchange',
        {headers: {'Accept-Language': 'km,en;q=0.8'}},
        9000
      );
      if (retryResp.ok) {
        parseAcledaHtml(await retryResp.text());
      }
    } catch {
      // fallback to previous cached ACLEDA rate below
    }
  }

  if (nbcRes?.status === 'fulfilled' && nbcRes.value.ok) {
    try {
      const html = await nbcRes.value.text();
      const m =
        html.match(/Official\s+Exchange\s+Rate[^0-9]*([0-9,]{4,6})/i) ||
        html.match(/1\s*USD\s*=\s*([0-9,]{4,6})\s*KHR/i);
      if (m) {
        const val = Number(m[1].replace(/,/g, ''));
        if (val >= 3500 && val <= 5000) out.nbcRate = Math.round(val);
      }
    } catch {
      // ignore
    }
  }

  if (yfRes?.status === 'fulfilled' && yfRes.value.ok) {
    try {
      const parsed = parseYahooSeries((await yfRes.value.json()) as YahooChartJson);
      if (parsed.price !== null && parsed.price > 3500) {
        out.interRate = parsed.price;
        out.interRateSource = 'Yahoo Finance KHR=X';
      }
      out.interSeries = parsed.series.filter((v) => v > 3500);
      out.interOhlc = parsed.ohlc.filter((c) => c.close > 3500);
    } catch {
      // ignore
    }
  }

  // Backup only: use open.er-api.com (daily update) ONLY when Yahoo KHR=X is unavailable
  if (out.interRate === null && erRes?.status === 'fulfilled' && erRes.value.ok) {
    try {
      const j = (await erRes.value.json()) as {rates?: {KHR?: number}};
      const khr = j?.rates?.KHR;
      if (typeof khr === 'number' && khr > 3500) {
        out.interRate = Number(khr.toFixed(2));
        out.interRateSource = 'open.er-api.com (backup)';
      }
    } catch {
      // ignore
    }
  }

  // Keep nbcRate null if NBC official page did not return a verified figure (never fabricate from Forex)
  return out;
}

async function fetchGoldLive(): Promise<{
  goldOz: number | null;
  goldSeries: number[];
  goldOhlc: OHLCPoint[];
}> {
  const [spotRes, binRes, yfRes] = await Promise.allSettled([
    fetchWithTimeout('https://api.gold-api.com/price/XAU', {}, 4500),
    fetchWithTimeout(
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=1h&limit=36',
      {},
      4500
    ),
    fetchWithTimeout(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1h&range=5d',
      {},
      5500
    ),
  ]);

  let goldOz: number | null = null;
  let goldSeries: number[] = [];
  let goldOhlc: OHLCPoint[] = [];

  if (spotRes.status === 'fulfilled' && spotRes.value.ok) {
    try {
      const j = (await spotRes.value.json()) as {price?: number};
      if (typeof j.price === 'number' && j.price > 1000) {
        goldOz = Number(j.price.toFixed(2));
      }
    } catch {
      // ignore
    }
  }

  if (binRes.status === 'fulfilled' && binRes.value.ok) {
    try {
      const k = (await binRes.value.json()) as Array<string[]>;
      if (Array.isArray(k) && k.length > 0) {
        const parsedOhlc = k
          .map((row) => ({
            open: Number(Number(row[1]).toFixed(2)),
            high: Number(Number(row[2]).toFixed(2)),
            low: Number(Number(row[3]).toFixed(2)),
            close: Number(Number(row[4]).toFixed(2)),
          }))
          .filter((c) => c.close > 1000);
        if (parsedOhlc.length > 0) {
          goldOhlc = parsedOhlc;
          goldSeries = parsedOhlc.map((c) => c.close);
          if (goldOz === null) {
            goldOz = parsedOhlc[parsedOhlc.length - 1].close;
          }
        }
      }
    } catch {
      // ignore
    }
  }

  if (yfRes.status === 'fulfilled' && yfRes.value.ok) {
    try {
      const parsed = parseYahooSeries((await yfRes.value.json()) as YahooChartJson);
      if (goldOz === null && parsed.price !== null && parsed.price > 1000) {
        goldOz = parsed.price;
      }
      if (goldSeries.length < 4 && parsed.series.length > 0) {
        goldSeries = parsed.series.filter((v) => v > 1000);
        goldOhlc = parsed.ohlc.filter((c) => c.close > 1000);
      }
    } catch {
      // ignore
    }
  }

  return {goldOz, goldSeries, goldOhlc};
}

async function fetchMocFuel(prevState: AutoCheckState) {
  const verified = await fetchVerifiedMocFuelPrices({
    seedCacheVersion: prevState.mocCacheVersion ?? null,
    seedAnnouncementUrl: prevState.mocAnnouncementUrl,
    seedEffectivePeriod: prevState.mocEffectivePeriod,
    seedEa92: prevState.khEa92,
    seedEa95: prevState.khEa95,
    seedDiesel: prevState.khDiesel,
  });
  if (!verified) return null;
  return {
    ea92: verified.gasolineEa92,
    ea95: verified.gasolineEa95,
    ea95Verified: verified.ea95Verified,
    verifiedByUsdFormula: verified.verifiedByUsdFormula,
    diesel: verified.diesel,
    announcementUrl: verified.announcementUrl,
    cacheVersion: verified.cacheVersion,
    asOf: verified.effectivePeriod,
    source: verified.source,
  };
}

function parseGppKhr(html: string): {price: number | null; asOf: string | null} {
  let price: number | null = null;
  const re = /Current price<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)\s*<\/td>/gi;
  for (const m of html.matchAll(re)) {
    const val = Number(m[1].replace(/,/g, ''));
    if (val >= 1500 && val <= 15000) {
      price = Math.round(val);
      break;
    }
  }
  if (price === null) {
    const sm = html.match(/KHR\s*([0-9,]+(?:\.[0-9]+)?)\s*per\s*liter\s*or\s*USD/i);
    if (sm) {
      const val = Number(sm[1].replace(/,/g, ''));
      if (val >= 1500 && val <= 15000) price = Math.round(val);
    }
  }
  const dm = html.match(/(?:updated on|latest update from)\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{4})/i);
  return {price, asOf: dm ? dm[1].trim() : null};
}

async function fetchFuelLive(includeGlobal: boolean, prevState: AutoCheckState) {
  const out: {
    brent: number | null;
    brentChangePct: number | null;
    wti: number | null;
    khEa92: number | null;
    khEa95: number | null;
    ea95Verified: boolean;
    verifiedByUsdFormula: boolean;
    cacheVersion: number | null;
    khDiesel: number | null;
    khSource: string | null;
    khAsOf: string | null;
    mocAnnouncementUrl: string | null;
  } = {
    brent: null,
    brentChangePct: null,
    wti: null,
    khEa92: null,
    khEa95: null,
    ea95Verified: false,
    verifiedByUsdFormula: false,
    cacheVersion: null,
    khDiesel: null,
    khSource: null,
    khAsOf: null,
    mocAnnouncementUrl: null,
  };

  const [bRes, wRes, mocRes] = await Promise.allSettled([
    includeGlobal
      ? fetchWithTimeout('https://query1.finance.yahoo.com/v8/finance/chart/BZ=F?interval=1h&range=5d')
      : Promise.resolve(null),
    includeGlobal
      ? fetchWithTimeout('https://query1.finance.yahoo.com/v8/finance/chart/CL=F?interval=1d&range=5d')
      : Promise.resolve(null),
    fetchMocFuel(prevState),
  ]);

  if (bRes.status === 'fulfilled' && bRes.value && bRes.value.ok) {
    try {
      const parsed = parseYahooSeries((await bRes.value.json()) as YahooChartJson);
      if (parsed.price !== null && parsed.price > 20) {
        out.brent = parsed.price;
        out.brentChangePct = parsed.changePct;
      }
    } catch {
      // ignore
    }
  }

  if (wRes.status === 'fulfilled' && wRes.value && wRes.value.ok) {
    try {
      const parsed = parseYahooSeries((await wRes.value.json()) as YahooChartJson);
      if (parsed.price !== null && parsed.price > 20) out.wti = parsed.price;
    } catch {
      // ignore
    }
  }

  const mocFallback =
    mocRes.status === 'fulfilled' && mocRes.value
      ? null
      : getLastVerifiedMocFuelEntry();
  if (mocRes.status === 'fulfilled' && mocRes.value) {
    out.khEa92 = mocRes.value.ea92;
    out.khEa95 = mocRes.value.ea95;
    out.ea95Verified = mocRes.value.ea95Verified;
    out.verifiedByUsdFormula = mocRes.value.verifiedByUsdFormula;
    out.cacheVersion = mocRes.value.cacheVersion;
    out.khDiesel = mocRes.value.diesel;
    out.khSource = mocRes.value.source;
    out.khAsOf = mocRes.value.asOf;
    out.mocAnnouncementUrl = mocRes.value.announcementUrl;
  } else if (mocFallback) {
    out.khEa92 = mocFallback.gasolineEa92;
    out.khEa95 = mocFallback.gasolineEa95;
    out.ea95Verified = mocFallback.ea95Verified;
    out.verifiedByUsdFormula = mocFallback.verifiedByUsdFormula;
    out.cacheVersion = mocFallback.cacheVersion;
    out.khDiesel = mocFallback.diesel;
    out.khSource = 'ក្រសួងពាណិជ្ជកម្ម (MOC · រក្សាទុកចុងក្រោយ)';
    out.khAsOf = mocFallback.effectivePeriod;
    out.mocAnnouncementUrl = mocFallback.announcementUrl || null;
  } else if (
    prevState.mocCacheVersion === MOC_CACHE_VERSION &&
    typeof prevState.khEa92 === 'number' &&
    prevState.khEa92 >= 2000 &&
    typeof prevState.khDiesel === 'number' &&
    prevState.khDiesel >= 2000
  ) {
    out.khEa92 = prevState.khEa92;
    out.khEa95 =
      typeof prevState.khEa95 === 'number' && prevState.khEa95 > prevState.khEa92
        ? prevState.khEa95
        : null;
    out.ea95Verified = Boolean(out.khEa95);
    out.verifiedByUsdFormula = false;
    out.cacheVersion = prevState.mocCacheVersion ?? MOC_CACHE_VERSION;
    out.khDiesel = prevState.khDiesel;
    out.khSource = 'ក្រសួងពាណិជ្ជកម្ម (MOC · រក្សាទុកចុងក្រោយ)';
    out.khAsOf = prevState.mocEffectivePeriod || null;
    out.mocAnnouncementUrl = prevState.mocAnnouncementUrl || null;
  } else {
    const [gResp, dResp] = await Promise.allSettled([
      fetchWithTimeout('https://www.globalpetrolprices.com/Cambodia/gasoline_prices/', {}, 8000),
      fetchWithTimeout('https://www.globalpetrolprices.com/Cambodia/diesel_prices/', {}, 8000),
    ]);
    if (gResp.status === 'fulfilled' && gResp.value.ok) {
      const p = parseGppKhr(await gResp.value.text());
      if (p.price !== null) {
        out.khEa92 = p.price;
        out.khEa95 = null; // Never fabricate EA95 (+550)
        out.ea95Verified = false;
        out.khSource = 'GlobalPetrolPrices';
        out.khAsOf = p.asOf;
      }
    }
    if (dResp.status === 'fulfilled' && dResp.value.ok) {
      const p = parseGppKhr(await dResp.value.text());
      if (p.price !== null) {
        out.khDiesel = p.price;
        if (!out.khSource) out.khSource = 'GlobalPetrolPrices';
        if (!out.khAsOf) out.khAsOf = p.asOf;
      }
    }
  }

  return out;
}

async function sendTelegramText(
  botToken: string,
  chatId: string,
  markdownText: string,
  plainFallback: string
) {
  const sendReq = async (text: string, useMarkdown: boolean) => {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    };
    if (useMarkdown) {
      payload.parse_mode = 'MarkdownV2';
    }
    const resp = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      }
    );
    const json = (await resp.json()) as {ok?: boolean; description?: string};
    return {ok: Boolean(resp.ok && json?.ok), error: json?.description};
  };

  const first = await sendReq(markdownText, true);
  if (
    !first.ok &&
    typeof first.error === 'string' &&
    /can't parse entities/i.test(first.error)
  ) {
    return sendReq(plainFallback, false);
  }
  return first;
}

async function isAuthorized(
  req: NextRequest,
  requiresPrivilegedAccess: boolean
): Promise<{ok: boolean; isOwner: boolean}> {
  const authHeader = req.headers.get('authorization') || '';

  if (authHeader.startsWith('Bearer ')) {
    const owner = await verifyOwnerRequest(req);
    if (owner.ok) {
      return {ok: true, isOwner: true};
    }
  }

  if (requiresPrivilegedAccess) {
    return {ok: false, isOwner: false};
  }

  // Allow non-privileged market read (dryRun=1) and Google Apps Script auto-check pings
  return {ok: true, isOwner: false};
}

interface PriceTargetInput {
  id?: string;
  asset: 'gold_oz' | 'acleda_buy' | 'acleda_sell' | 'inter_khr' | 'brent' | 'ea92' | 'diesel';
  op: 'gte' | 'lte';
  value: number;
  label?: string;
}

function evaluatePriceTargets(
  targets: PriceTargetInput[] | undefined,
  values: {
    goldOz: number | null;
    acledaBuy: number | null;
    acledaSell: number | null;
    interRate: number | null;
    brent: number | null;
    khEa92: number | null;
    khDiesel: number | null;
  }
): Array<{id: string; asset: string; label: string; current: number; target: number; op: 'gte' | 'lte'}> {
  if (!Array.isArray(targets) || targets.length === 0) return [];
  const hits: Array<{id: string; asset: string; label: string; current: number; target: number; op: 'gte' | 'lte'}> = [];
  const map: Record<PriceTargetInput['asset'], {val: number | null; name: string}> = {
    gold_oz: {val: values.goldOz, name: 'មាសអន្តរជាតិ (XAU/USD)'},
    acleda_buy: {val: values.acledaBuy, name: 'ACLEDA ទិញ USD/KHR'},
    acleda_sell: {val: values.acledaSell, name: 'ACLEDA លក់ USD/KHR'},
    inter_khr: {val: values.interRate, name: 'Forex USD/KHR'},
    brent: {val: values.brent, name: 'ប្រេង Brent'},
    ea92: {val: values.khEa92, name: 'សាំង EA92 កម្ពុជា'},
    diesel: {val: values.khDiesel, name: 'ម៉ាស៊ូតកម្ពុជា'},
  };
  for (const t of targets.slice(0, 20)) {
    if (!t || !(t.asset in map) || (t.op !== 'gte' && t.op !== 'lte')) continue;
    const targetNum = Number(t.value);
    const cur = map[t.asset].val;
    if (!Number.isFinite(targetNum) || typeof cur !== 'number' || !Number.isFinite(cur)) continue;
    const hit = t.op === 'gte' ? cur >= targetNum : cur <= targetNum;
    if (hit) {
      hits.push({
        id: String(t.id || `${t.asset}-${t.op}-${targetNum}`),
        asset: t.asset,
        label: (t.label && String(t.label).trim().slice(0, 80)) || map[t.asset].name,
        current: cur,
        target: targetNum,
        op: t.op,
      });
    }
  }
  return hits;
}

async function runAutoCheckCore(options: {
  prevState?: AutoCheckState;
  chatId?: string;
  dryRun?: boolean;
  includePreview?: boolean;
  force?: boolean;
  targets?: PriceTargetInput[];
}) {
  const store = getTelegramStore();
  const dryRun = Boolean(options.dryRun);
  const includePreview = Boolean(options.includePreview);
  const force = Boolean(options.force);

  const creds = resolveTelegramCredentials();
  const botToken = creds.botToken;
  const reqChatId =
    typeof options.chatId === 'string' ? options.chatId.trim() : '';
  const chatId =
    reqChatId && CHAT_ID_PATTERN.test(reqChatId) ? reqChatId : creds.chatId;

  if (!dryRun && (!botToken || !chatId)) {
    const errMsg =
      'សូមកំណត់ Telegram Bot Token និង Chat ID ក្នុងផ្ទាំង «កំណត់ Telegram Bot ងាយស្រួល» ឬក្នុង Settings > Secrets ជាមុន។';
    recordAutoCheckMeta({
      checkedAt: formatIctNow(),
      topics: [],
      error: errMsg,
    });
    return {
      status: 400,
      payload: {
        ok: false,
        needsSecret: true,
        error: errMsg,
        status: getTelegramPublicStatus(),
      },
    };
  }

  const prev: AutoCheckState =
    options.prevState && typeof options.prevState === 'object'
      ? {...options.prevState}
      : {...store.autoCheckState};
  const next: AutoCheckState = {...prev};
  const nowMs = Date.now();
  const isFirst = !prev.initialized;

  const fxOpen = isAssetMarketOpen('forex', nowMs);
  const goldOpen = isAssetMarketOpen('gold', nowMs);
  const fuelOpen = isAssetMarketOpen('fuel', nowMs);

  const [fx, goldData, oil] = await Promise.all([
    fetchForexLive(isFirst || force || fxOpen),
    isFirst || force || goldOpen
      ? fetchGoldLive()
      : Promise.resolve({
          goldOz: null,
          goldSeries: [] as number[],
          goldOhlc: [] as OHLCPoint[],
        }),
    fetchFuelLive(isFirst || force || fuelOpen, prev),
  ]);
  const goldOz = goldData.goldOz;

  const allMarketsClosed = !fxOpen && !goldOpen && !fuelOpen;
  const messages: Array<{
    topic: 'summary' | 'forex' | 'gold' | 'gold_extreme' | 'fuel' | 'fuel_extreme';
    triggerNote?: string;
    urgency?: 'NORMAL' | 'HIGH' | 'EXTREME';
    volatilityBadge?: string | null;
  }> = [];

  if (isFirst || force) {
    if (fx.acledaBuy !== null) next.acledaBuy = fx.acledaBuy;
    if (fx.acledaSell !== null) next.acledaSell = fx.acledaSell;
    if (fx.nbcRate !== null) next.nbcRate = fx.nbcRate;
    if (fx.interRate !== null) next.interRate = fx.interRate;
    if (goldOz !== null) next.goldAnchorOz = goldOz;
    if (oil.brent !== null) next.brent = oil.brent;
    if (oil.wti !== null) next.wti = oil.wti;
    if (oil.khEa92 !== null) next.khEa92 = oil.khEa92;
    if (oil.khEa95 !== null) next.khEa95 = oil.khEa95;
    if (oil.khDiesel !== null) next.khDiesel = oil.khDiesel;
    if (oil.mocAnnouncementUrl) next.mocAnnouncementUrl = oil.mocAnnouncementUrl;
    if (oil.khAsOf) next.mocEffectivePeriod = oil.khAsOf;
    if (oil.cacheVersion) next.mocCacheVersion = oil.cacheVersion;
    next.initialized = true;
    next.updatedAt = formatIctNow();

    // Never spam initial baseline summary during weekend close unless manually forced.
    if (force || !allMarketsClosed) {
      messages.push({topic: 'summary', urgency: 'NORMAL'});
    }
  } else {
    // 1. FOREX: only check while global Forex market is open (prevents weekend/rollover spam)
    const acledaStep = store.acledaStepKhr || FOREX_MIN_CHANGE_KHR;
    const forexStep = store.forexStepKhr || 5;
    const fxChangedLabels: string[] = [];
    if (fxOpen) {
      if (fx.acledaBuy !== null) {
        if (typeof prev.acledaBuy !== 'number') {
          next.acledaBuy = fx.acledaBuy;
        } else if (isDiff(fx.acledaBuy, prev.acledaBuy, acledaStep)) {
          fxChangedLabels.push(`ACLEDA ទិញ: ${fmtDelta(prev.acledaBuy, fx.acledaBuy, 0, '៛')}`);
          next.acledaBuy = fx.acledaBuy;
        }
      }
      if (fx.acledaSell !== null) {
        if (typeof prev.acledaSell !== 'number') {
          next.acledaSell = fx.acledaSell;
        } else if (isDiff(fx.acledaSell, prev.acledaSell, acledaStep)) {
          fxChangedLabels.push(`ACLEDA លក់: ${fmtDelta(prev.acledaSell, fx.acledaSell, 0, '៛')}`);
          next.acledaSell = fx.acledaSell;
        }
      }
      if (fx.nbcRate !== null) {
        if (typeof prev.nbcRate !== 'number') {
          next.nbcRate = fx.nbcRate;
        } else if (isDiff(fx.nbcRate, prev.nbcRate, acledaStep)) {
          fxChangedLabels.push(`NBC: ${fmtDelta(prev.nbcRate, fx.nbcRate, 0, '៛')}`);
          next.nbcRate = fx.nbcRate;
        }
      }
      if (fx.interRate !== null) {
        if (typeof prev.interRate !== 'number') {
          next.interRate = fx.interRate;
        } else if (isDiff(fx.interRate, prev.interRate, forexStep)) {
          fxChangedLabels.push(`Forex អន្តរជាតិ: ${fmtDelta(prev.interRate, fx.interRate, 2, '៛')}`);
          next.interRate = fx.interRate;
        }
      }
      if (fxChangedLabels.length > 0) {
        messages.push({
          topic: 'forex',
          urgency: 'NORMAL',
          triggerNote: `[💵 អត្រា] ${fxChangedLabels.join(' · ')}`,
        });
      }
    }

    // 2. GOLD: only check while global Gold market is open (prevents weekend/daily-break spam)
    const goldStep = store.goldStepUsd;
    const goldExtreme = store.goldExtremeStepUsd;
    if (goldOpen && goldOz !== null) {
      if (typeof prev.goldAnchorOz !== 'number') {
        next.goldAnchorOz = goldOz;
      } else {
        const delta = Number((goldOz - prev.goldAnchorOz).toFixed(2));
        const absDelta = Math.abs(delta);
        const pct = prev.goldAnchorOz > 0 ? (delta / prev.goldAnchorOz) * 100 : 0;
        if (absDelta >= goldExtreme) {
          messages.push({
            topic: 'gold_extreme',
            urgency: 'EXTREME',
            volatilityBadge: `មាស XAU/USD ${delta > 0 ? '📈 ហក់ឡើងខ្លាំង' : '📉 ធ្លាក់ចុះខ្លាំង'} $${absDelta.toFixed(2)}/oz (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`,
            triggerNote: `[🥇 មាស] ប្រែប្រួលខ្លាំងលើស ±$${goldExtreme}/oz៖ $${fmtNum(prev.goldAnchorOz, 2)} → $${fmtNum(goldOz, 2)}`,
          });
          next.goldAnchorOz = goldOz;
          store.lastExtremeGoldAt = nowMs;
        } else if (absDelta >= goldStep) {
          messages.push({
            topic: 'gold',
            urgency: 'HIGH',
            triggerNote: `[🥇 មាស] ${delta > 0 ? 'ឡើង' : 'ចុះ'} $${absDelta.toFixed(2)}/oz (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) | $${fmtNum(prev.goldAnchorOz, 2)} → $${fmtNum(goldOz, 2)}`,
          });
          next.goldAnchorOz = goldOz;
        }
      }
    }

    // 3. OIL / FUEL: gate global Brent/WTI & daily % change strictly on fuelOpen
    const oilStep = store.oilStepUsd;
    const oilExtreme = store.oilExtremeStepUsd;
    const oilExtremePct = store.oilExtremePct;
    const oilDiffs: string[] = [];
    let isOilExtreme = false;
    let oilBadge: string | null = null;

    if (fuelOpen) {
      if (oil.brent !== null && typeof prev.brent === 'number') {
        const bDiff = Number((oil.brent - prev.brent).toFixed(2));
        const bPct = prev.brent > 0 ? (bDiff / prev.brent) * 100 : 0;
        if (Math.abs(bDiff) >= oilExtreme) {
          isOilExtreme = true;
          oilBadge = `ប្រេង Brent ${bDiff > 0 ? '📈 ហក់ឡើងខ្លាំង' : '📉 ធ្លាក់ចុះខ្លាំង'} $${Math.abs(bDiff).toFixed(2)}/bbl (${bPct >= 0 ? '+' : ''}${bPct.toFixed(2)}%)`;
          oilDiffs.push(`Brent: ${fmtDelta(prev.brent, oil.brent, 2, '$')}`);
          next.brent = oil.brent;
        } else if (Math.abs(bDiff) >= oilStep) {
          oilDiffs.push(`Brent: ${fmtDelta(prev.brent, oil.brent, 2, '$')}`);
          next.brent = oil.brent;
        }
      } else if (oil.brent !== null) {
        next.brent = oil.brent;
      }

      if (oil.wti !== null && typeof prev.wti === 'number') {
        const wDiff = Number((oil.wti - prev.wti).toFixed(2));
        const wPct = prev.wti > 0 ? (wDiff / prev.wti) * 100 : 0;
        if (Math.abs(wDiff) >= oilExtreme) {
          isOilExtreme = true;
          oilBadge =
            oilBadge ||
            `ប្រេង WTI ${wDiff > 0 ? '📈 ហក់ឡើងខ្លាំង' : '📉 ធ្លាក់ចុះខ្លាំង'} $${Math.abs(wDiff).toFixed(2)}/bbl (${wPct >= 0 ? '+' : ''}${wPct.toFixed(2)}%)`;
          oilDiffs.push(`WTI: ${fmtDelta(prev.wti, oil.wti, 2, '$')}`);
          next.wti = oil.wti;
        } else if (Math.abs(wDiff) >= oilStep) {
          oilDiffs.push(`WTI: ${fmtDelta(prev.wti, oil.wti, 2, '$')}`);
          next.wti = oil.wti;
        }
      } else if (oil.wti !== null) {
        next.wti = oil.wti;
      }

      // Daily Brent % surge/drop alert ONLY while market is open (prevents weekend 30-min loop!)
      if (
        !isOilExtreme &&
        oilExtremePct > 0 &&
        typeof oil.brentChangePct === 'number' &&
        Math.abs(oil.brentChangePct) >= oilExtremePct &&
        nowMs - store.lastExtremeOilAt >= EXTREME_PCT_COOLDOWN_MS
      ) {
        isOilExtreme = true;
        oilBadge = `ប្រេង Brent ប្រចាំថ្ងៃ ${oil.brentChangePct > 0 ? '📈 ហក់ឡើងខ្លាំង' : '📉 ធ្លាក់ចុះខ្លាំង'} ${oil.brentChangePct >= 0 ? '+' : ''}${oil.brentChangePct.toFixed(2)}%`;
        oilDiffs.push(
          `Brent % ថ្ងៃនេះ: ${oil.brentChangePct >= 0 ? '+' : ''}${oil.brentChangePct.toFixed(2)}%`
        );
        store.lastExtremeOilAt = nowMs;
      }
    }

    const khFuelStep = store.khFuelStepKhr || KH_FUEL_MIN_CHANGE_KHR;
    const sameMocAnnouncement = Boolean(
      oil.mocAnnouncementUrl &&
        prev.mocAnnouncementUrl &&
        oil.mocAnnouncementUrl === prev.mocAnnouncementUrl
    );
    const isCacheVersionUpgrade =
      sameMocAnnouncement &&
      typeof oil.cacheVersion === 'number' &&
      oil.cacheVersion > (prev.mocCacheVersion ?? 0);
    const isGppFallback = Boolean(
      oil.khSource && /globalpetrolprices/i.test(oil.khSource)
    );
    // Only alert on Cambodia MoC retail fuel changes when MoC publishes a genuinely NEW
    // verified announcement URL (prevents OCR bounce and weekend fallback spam).
    const isVerifiedNewMocCycle = Boolean(
      oil.mocAnnouncementUrl &&
        prev.mocAnnouncementUrl &&
        oil.mocAnnouncementUrl !== prev.mocAnnouncementUrl
    );
    const canAlertKhFuel =
      !sameMocAnnouncement &&
      !isCacheVersionUpgrade &&
      !isGppFallback &&
      isVerifiedNewMocCycle;

    if (oil.khEa92 !== null) {
      if (typeof prev.khEa92 !== 'number' || isCacheVersionUpgrade) {
        next.khEa92 = oil.khEa92;
      } else if (canAlertKhFuel && isDiff(oil.khEa92, prev.khEa92, khFuelStep)) {
        oilDiffs.push(`សាំង EA92: ${fmtDelta(prev.khEa92, oil.khEa92, 0, '៛')}`);
        next.khEa92 = oil.khEa92;
      } else if (sameMocAnnouncement) {
        next.khEa92 = prev.khEa92;
      }
    }
    if (oil.khEa95 !== null) {
      if (typeof prev.khEa95 !== 'number' || isCacheVersionUpgrade) {
        next.khEa95 = oil.khEa95;
      } else if (canAlertKhFuel && isDiff(oil.khEa95, prev.khEa95, khFuelStep)) {
        oilDiffs.push(`សាំង EA95: ${fmtDelta(prev.khEa95, oil.khEa95, 0, '៛')}`);
        next.khEa95 = oil.khEa95;
      } else if (sameMocAnnouncement) {
        next.khEa95 = prev.khEa95;
      }
    }
    if (oil.khDiesel !== null) {
      if (typeof prev.khDiesel !== 'number' || isCacheVersionUpgrade) {
        next.khDiesel = oil.khDiesel;
      } else if (canAlertKhFuel && isDiff(oil.khDiesel, prev.khDiesel, khFuelStep)) {
        oilDiffs.push(`ម៉ាស៊ូត: ${fmtDelta(prev.khDiesel, oil.khDiesel, 0, '៛')}`);
        next.khDiesel = oil.khDiesel;
      } else if (sameMocAnnouncement) {
        next.khDiesel = prev.khDiesel;
      }
    }
    if (oil.mocAnnouncementUrl) next.mocAnnouncementUrl = oil.mocAnnouncementUrl;
    if (oil.khAsOf) next.mocEffectivePeriod = oil.khAsOf;
    if (oil.cacheVersion) next.mocCacheVersion = oil.cacheVersion;

    if (oilDiffs.length > 0) {
      if (isOilExtreme) {
        store.lastExtremeOilAt = nowMs;
      }
      messages.push({
        topic: isOilExtreme ? 'fuel_extreme' : 'fuel',
        urgency: isOilExtreme ? 'EXTREME' : 'HIGH',
        volatilityBadge: oilBadge,
        triggerNote: `[⛽ ប្រេង] ${oilDiffs.join(' | ')}`,
      });
    }

    next.updatedAt = formatIctNow();
  }

  const acledaSellDelta =
    fx.acledaSell !== null && typeof prev.acledaSell === 'number'
      ? Number((fx.acledaSell - prev.acledaSell).toFixed(0))
      : null;
  const interDelta =
    fx.interRate !== null && typeof prev.interRate === 'number'
      ? Number((fx.interRate - prev.interRate).toFixed(2))
      : null;
  const goldDelta =
    goldOz !== null && typeof prev.goldAnchorOz === 'number'
      ? Number((goldOz - prev.goldAnchorOz).toFixed(2))
      : null;
  const goldChangePct =
    goldDelta !== null && typeof prev.goldAnchorOz === 'number' && prev.goldAnchorOz > 0
      ? Number(((goldDelta / prev.goldAnchorOz) * 100).toFixed(2))
      : null;
  const brentDelta =
    oil.brent !== null && typeof prev.brent === 'number'
      ? Number((oil.brent - prev.brent).toFixed(2))
      : null;
  const wtiDelta =
    oil.wti !== null && typeof prev.wti === 'number'
      ? Number((oil.wti - prev.wti).toFixed(2))
      : null;

  const analysisSnap = buildAssetAnalysisSnapshot({
    acledaBuy: fx.acledaBuy ?? next.acledaBuy ?? prev.acledaBuy ?? null,
    acledaSell: fx.acledaSell ?? next.acledaSell ?? prev.acledaSell ?? null,
    acledaSellDelta,
    interRate: fx.interRate ?? next.interRate ?? prev.interRate ?? null,
    interSeries: fx.interSeries,
    interOhlc: fx.interOhlc,
    goldOz: goldOz ?? next.goldAnchorOz ?? prev.goldAnchorOz ?? null,
    goldDelta,
    goldChangePct,
    goldSeries: goldData.goldSeries,
    goldOhlc: goldData.goldOhlc,
    brentChangePct: oil.brentChangePct,
    khGasoline: oil.khEa92 ?? next.khEa92 ?? prev.khEa92 ?? null,
    khDiesel: oil.khDiesel ?? next.khDiesel ?? prev.khDiesel ?? null,
    khFuelAsOf: oil.khAsOf ?? next.mocEffectivePeriod ?? prev.mocEffectivePeriod ?? null,
    nowMs,
  });

  const hybridState = loadHybridAiState(nowMs);
  const isNewMocAnnouncement = Boolean(
    oil.mocAnnouncementUrl &&
      prev.mocAnnouncementUrl &&
      oil.mocAnnouncementUrl !== prev.mocAnnouncementUrl
  );

  let newsItemsForReport: TelegramNewsEntry[] = [];
  if (messages.length > 0 || !dryRun) {
    // Only fetch news on live runs or when a message is being previewed
    if (messages.length > 0) {
      newsItemsForReport = await fetchLiveNewsForReport();
    }
  }

  const specialEvents = detectHybridSpecialEvents({
    session: analysisSnap.session,
    newsItems: newsItemsForReport,
    goldDelta,
    goldChangePct,
    brentChangePct: oil.brentChangePct,
    isNewMocAnnouncement,
    aiState: hybridState,
    nowMs,
  });

  if (analysisSnap.session && hybridState.lastSession !== analysisSnap.session) {
    const prevSession = hybridState.lastSession;
    hybridState.lastSession = analysisSnap.session;
    if (!dryRun) {
      saveHybridAiState(hybridState);
      if (
        prevSession &&
        messages.length === 0 &&
        specialEvents.isSpecial &&
        (!allMarketsClosed || isNewMocAnnouncement)
      ) {
        messages.push({
          topic: 'summary',
          urgency: 'HIGH',
          triggerNote: `⚡ ${specialEvents.reasons.join(' · ')}`,
        });
        newsItemsForReport = await fetchLiveNewsForReport();
      }
    }
  }

  let aiFreshlyUpdated = false;
  if (!dryRun && messages.length > 0) {
    const fxTriggered = messages.some((m) => m.topic === 'forex');
    const goldTriggered = messages.some(
      (m) => m.topic === 'gold' || m.topic === 'gold_extreme'
    );
    const ictSummary = [
      `Session: ${analysisSnap.session}`,
      `FX ICT: ${analysisSnap.forex.ictLine} | RSI ${analysisSnap.forex.rsi ?? '--'}`,
      `Gold ICT: ${analysisSnap.gold.ictLine} | RSI ${analysisSnap.gold.rsi ?? '--'}`,
    ].join(' || ');
    const aiRes = await runHybridDeepAiIfNeeded({
      isFirstRun: isFirst,
      force,
      fxTriggered,
      goldTriggered,
      isNewMocAnnouncement,
      special: specialEvents,
      aiState: hybridState,
      market: {
        session: analysisSnap.session,
        goldOz: goldOz ?? next.goldAnchorOz ?? prev.goldAnchorOz ?? null,
        goldDelta,
        goldChangePct,
        acledaBuy: fx.acledaBuy ?? next.acledaBuy ?? prev.acledaBuy ?? null,
        acledaSell: fx.acledaSell ?? next.acledaSell ?? prev.acledaSell ?? null,
        acledaAsOf: fx.acledaAsOf ?? null,
        nbcRate: fx.nbcRate ?? next.nbcRate ?? prev.nbcRate ?? null,
        interRate: fx.interRate ?? next.interRate ?? prev.interRate ?? null,
        brentOil: oil.brent ?? next.brent ?? prev.brent ?? null,
        brentChangePct: oil.brentChangePct,
        wtiOil: oil.wti ?? next.wti ?? prev.wti ?? null,
        khGasoline: oil.khEa92 ?? next.khEa92 ?? prev.khEa92 ?? null,
        khDiesel: oil.khDiesel ?? next.khDiesel ?? prev.khDiesel ?? null,
        khFuelAsOf: oil.khAsOf ?? next.mocEffectivePeriod ?? prev.mocEffectivePeriod ?? null,
        ictSummary,
        headlines: newsItemsForReport.slice(0, 6).map((n) => n.title),
      },
      nowMs,
    });
    aiFreshlyUpdated = aiRes.updated;
  }

  let formattedMessages: Array<{
    topic: string;
    text: string;
    markdown: string;
  }> = [];
  const updatedAssetsOut: TelegramAssetKey[] = [];
  const ASSET_SHORT_LABELS: Record<TelegramAssetKey, string> = {
    forex: '💵 អត្រា',
    gold: '🥇 មាស',
    fuel: '⛽ ប្រេង',
  };

  if (messages.length > 0 || (dryRun && includePreview)) {
    const isPreviewFallback = messages.length === 0;
    const isSummaryOnly =
      isPreviewFallback ||
      (messages.length === 1 && messages[0].topic === 'summary');

    if (!isSummaryOnly) {
      for (const m of messages) {
        if (m.topic === 'forex' && !updatedAssetsOut.includes('forex')) {
          updatedAssetsOut.push('forex');
        } else if (
          (m.topic === 'gold' || m.topic === 'gold_extreme') &&
          !updatedAssetsOut.includes('gold')
        ) {
          updatedAssetsOut.push('gold');
        } else if (
          (m.topic === 'fuel' || m.topic === 'fuel_extreme') &&
          !updatedAssetsOut.includes('fuel')
        ) {
          updatedAssetsOut.push('fuel');
        }
      }
    }

    if (isPreviewFallback && newsItemsForReport.length === 0) {
      newsItemsForReport = await fetchLiveNewsForReport();
    }

    const urgencyRank = {NORMAL: 0, HIGH: 1, EXTREME: 2};
    const combinedUrgency = messages.reduce<'NORMAL' | 'HIGH' | 'EXTREME'>(
      (best, curr) => {
        const u = curr.urgency || 'NORMAL';
        return urgencyRank[u] > urgencyRank[best] ? u : best;
      },
      'NORMAL'
    );
    const combinedBadges = messages
      .map((m) => m.volatilityBadge)
      .filter((b): b is string => Boolean(b && b.trim()));
    const combinedNotes = messages
      .map((m) => m.triggerNote)
      .filter((n): n is string => Boolean(n && n.trim()));

    const reportInput = {
      acledaBuy: fx.acledaBuy ?? next.acledaBuy ?? prev.acledaBuy ?? null,
      acledaSell: fx.acledaSell ?? next.acledaSell ?? prev.acledaSell ?? null,
      acledaAsOf: fx.acledaAsOf ?? null,
      acledaSellDelta,
      marketBuy: null,
      marketSell: null,
      interRate: fx.interRate ?? next.interRate ?? prev.interRate ?? null,
      interRateSource: fx.interRateSource ?? null,
      interDelta,
      goldOz: goldOz ?? next.goldAnchorOz ?? prev.goldAnchorOz ?? null,
      goldSource: 'gold-api.com XAU (Forex)',
      goldDelta,
      goldChangePct,
      khGasoline: oil.khEa92 ?? next.khEa92 ?? prev.khEa92 ?? null,
      khGasolineSuper: oil.ea95Verified ? (oil.khEa95 ?? null) : null,
      ea95Verified: Boolean(oil.ea95Verified),
      khDiesel: oil.khDiesel ?? next.khDiesel ?? prev.khDiesel ?? null,
      khFuelAsOf: oil.khAsOf ?? next.mocEffectivePeriod ?? prev.mocEffectivePeriod ?? null,
      khFuelSource: oil.khSource ?? 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
      mocAnnouncementUrl: oil.mocAnnouncementUrl ?? next.mocAnnouncementUrl ?? prev.mocAnnouncementUrl ?? null,
      brentOil: oil.brent ?? next.brent ?? prev.brent ?? null,
      brentDelta,
      brentChangePct: oil.brentChangePct,
      wtiOil: oil.wti ?? next.wti ?? prev.wti ?? null,
      wtiDelta,
      oilGlobalSource: 'Yahoo Finance BZ=F / CL=F',
      interSeries: fx.interSeries,
      interOhlc: fx.interOhlc,
      goldSeries: goldData.goldSeries,
      goldOhlc: goldData.goldOhlc,
      newsItems: newsItemsForReport,
      updatedAssets: isSummaryOnly ? undefined : updatedAssetsOut,
      triggerNote: combinedNotes.length > 0 ? combinedNotes.join(' | ') : undefined,
      urgency: combinedUrgency,
      volatilityBadge:
        combinedBadges.length > 0 ? combinedBadges.join(' · ') : null,
      hybridAi: toHybridAiDisplaySnapshot(hybridState),
      aiFreshlyUpdated,
      specialReasons: specialEvents.reasons,
      nowMs,
    };

    const topicLabel = isPreviewFallback
      ? 'preview'
      : isSummaryOnly
        ? 'summary'
        : messages.map((m) => m.topic).join('+');

    formattedMessages = [
      {
        topic: topicLabel,
        text: buildTelegramReportV10(reportInput),
        markdown: buildTelegramReportV10Markdown(reportInput),
      },
    ];
  }

  // Gate price-target alerts by asset market-open status to avoid weekend spam
  const eligibleTargets = (Array.isArray(options.targets) ? options.targets : []).filter((t) => {
    if (force) return true;
    if (t.asset === 'gold_oz') return goldOpen;
    if (t.asset === 'brent') return fuelOpen;
    if (t.asset === 'ea92' || t.asset === 'diesel') return isNewMocAnnouncement;
    return fxOpen;
  });
  const targetHits = evaluatePriceTargets(eligibleTargets, {
    goldOz,
    acledaBuy: fx.acledaBuy,
    acledaSell: fx.acledaSell,
    interRate: fx.interRate,
    brent: oil.brent,
    khEa92: oil.khEa92,
    khDiesel: oil.khDiesel,
  });
  if (targetHits.length > 0) {
    const alertLines = targetHits.map((h) => {
      const arrow = h.op === 'gte' ? '≥' : '≤';
      const unit = h.asset === 'gold_oz' || h.asset === 'brent' ? '$' : '៛';
      const fmtVal = (v: number) =>
        unit === '$'
          ? `$${v.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`
          : `${Math.round(v).toLocaleString('en-US')}៛`;
      return `• ${h.label}: <b>${fmtVal(h.current)}</b> (${arrow} គោលដៅ ${fmtVal(h.target)})`;
    });
    const plain = `🎯 ដំណឹងតម្លៃដល់គោលដៅ!\n${targetHits
      .map((h) => {
        const arrow = h.op === 'gte' ? '>=' : '<=';
        const unit = h.asset === 'gold_oz' || h.asset === 'brent' ? '$' : '៛';
        return `• ${h.label}: ${h.current}${unit} (${arrow} ${h.target}${unit})`;
      })
      .join('\n')}`;
    formattedMessages.push({
      topic: 'TARGET_ALERT',
      markdown: `🎯 *ដំណឹងតម្លៃដល់គោលដៅ\\!*\n${alertLines
        .map((l) => l.replace(/<[^>]+>/g, '').replace(/([_*[\]()~`>#+\-=|{}.!])/g, '\\$1'))
        .join('\n')}`,
      text: plain,
    });
  }

  const triggeredCountReal = messages.length + targetHits.length;
  const updatedAssetsLabelsKm = updatedAssetsOut.map((k) => ASSET_SHORT_LABELS[k]);
  const skippedReason =
    triggeredCountReal === 0 && allMarketsClosed && !force
      ? 'WEEKEND_CLOSED'
      : null;

  const sentResults: Array<{topic: string; ok: boolean; error?: string}> = [];
  if (!dryRun && formattedMessages.length > 0) {
    for (const msg of formattedMessages) {
      const r = await sendTelegramText(botToken, chatId, msg.markdown, msg.text);
      sentResults.push({topic: msg.topic, ok: r.ok, error: r.error});
    }
    const okCount = sentResults.filter((s) => s.ok).length;
    if (okCount > 0) {
      store.autoCheckState = next;
      savePersistedAutoCheckState(next);
      recordTelegramSendResult(true, null, okCount);
    } else {
      recordTelegramSendResult(false, sentResults[0]?.error || 'Telegram send failed', 0);
    }
  } else if (!dryRun && formattedMessages.length === 0) {
    store.autoCheckState = next;
    savePersistedAutoCheckState(next);
  }

  const checkedAt = formatIctNow();
  const triggeredTopics = formattedMessages.map((m) => m.topic);
  if (!dryRun) {
    recordAutoCheckMeta({
      checkedAt,
      topics: triggeredTopics,
      error: sentResults.find((s) => !s.ok)?.error ?? null,
    });
  }

  return {
    status: 200,
    payload: {
      ok: true,
      triggeredTargets: targetHits,
      dryRun,
      marketsOpen: {forex: fxOpen, gold: goldOpen, fuel: fuelOpen},
      weekendClosed: allMarketsClosed,
      skippedReason,
      updatedAssets: updatedAssetsOut,
      updatedAssetsLabelsKm,
      checkedAt,
      current: {
        forex: {
          acledaBuy: fx.acledaBuy,
          acledaSell: fx.acledaSell,
          acledaAsOf: fx.acledaAsOf,
          nbcRate: fx.nbcRate,
          interRate: fx.interRate,
        },
        goldOz,
        fuel: oil,
      },
      analysis: analysisSnap,
      specialEvents: specialEvents.reasons,
      hybridAiQuota: {
        dayKey: hybridState.dayKey,
        fx: `${hybridState.fxCount}/10`,
        gold: `${hybridState.goldCount}/20`,
        fuel: `${hybridState.fuelCount}/1`,
      },
      verification: {
        syntheticDataUsed: false,
        verifiedAt: checkedAt,
        fields: {
          acleda: fx.acledaBuy !== null && fx.acledaSell !== null,
          nbc: fx.nbcRate !== null,
          interRate: fx.interRate !== null,
          goldOz: goldOz !== null,
          brent: oil.brent !== null,
          wti: oil.wti !== null,
          khEa92: oil.khEa92 !== null,
          khEa95: oil.ea95Verified && oil.khEa95 !== null,
          khDiesel: oil.khDiesel !== null,
        },
        sources: {
          acleda: 'https://www.acledabank.com.kh/kh/eng/ps_cmforeignexchange',
          nbc: 'https://www.nbc.gov.kh/english/economic_research/exchange_rate.php',
          interRate: fx.interRateSource || 'UNAVAILABLE',
          gold: 'gold-api.com XAU / Binance PAXGUSDT / Yahoo Finance GC=F',
          brentWti: 'Yahoo Finance BZ=F / CL=F',
          khFuel: oil.khSource || 'UNAVAILABLE',
          mocAnnouncementUrl: oil.mocAnnouncementUrl,
        },
      },
      geminiQuota: getGeminiQuotaStatus(),
      triggeredCount: triggeredCountReal,
      triggeredTopics: triggeredCountReal > 0 ? triggeredTopics : [],
      ...(dryRun ? {previewTexts: formattedMessages} : {}),
      sentResults,
      state: next,
      serverStatus: getTelegramPublicStatus(),
    },
  };
}

// Telegram sending is managed externally by Google Apps Script ONLY (no in-process duplicate scheduler).

async function handleAutoCheck(
  req: NextRequest,
  body: {
    prevState?: AutoCheckState;
    chatId?: string;
    dryRun?: boolean;
    includePreview?: boolean;
    force?: boolean;
    targets?: PriceTargetInput[];
  }
) {
  const sp = new URL(req.url).searchParams;
  const dryRun = body.dryRun ?? sp.get('dryRun') === '1';
  const includePreview = body.includePreview ?? sp.get('includePreview') === '1';
  const force = body.force ?? sp.get('force') === '1';
  const customChatId =
    typeof body.chatId === 'string' && body.chatId.trim()
      ? body.chatId.trim()
      : undefined;

  const authCheck = await isAuthorized(req, Boolean(force || customChatId));
  if (!authCheck.ok) {
    return NextResponse.json(
      {
        ok: false,
        error: 'សូមចូលគណនី Google (Owner) ដើម្បីប្រើប្រាស់មុខងារនេះ។',
      },
      {status: 401}
    );
  }

  const result = await runAutoCheckCore({
    prevState: body.prevState,
    chatId: customChatId,
    dryRun,
    includePreview,
    force,
    targets: body.targets,
  });

  return NextResponse.json(result.payload, {status: result.status});
}

export async function GET(req: NextRequest) {
  return handleAutoCheck(req, {});
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      prevState?: AutoCheckState;
      chatId?: string;
      dryRun?: boolean;
      includePreview?: boolean;
      force?: boolean;
      targets?: PriceTargetInput[];
    };
    return handleAutoCheck(req, body || {});
  } catch {
    return handleAutoCheck(req, {});
  }
}
