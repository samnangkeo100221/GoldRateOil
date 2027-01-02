import {NextRequest, NextResponse} from 'next/server';

export type ForexGoldTimeframe = 'M5' | 'M15' | 'H1' | 'H4' | 'D1' | 'W1';

export interface GoldCandle {
  ts: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LiveForexQuote {
  bid: number | null;
  ask: number | null;
  mid: number | null;
  spread: number | null;
  source: string;
  updatedAt: string;
}

const VALID_TFS: ReadonlyArray<ForexGoldTimeframe> = ['M5', 'M15', 'H1', 'H4', 'D1', 'W1'];

const BINANCE_INTERVAL_MAP: Record<ForexGoldTimeframe, string> = {
  M5: '5m',
  M15: '15m',
  H1: '1h',
  H4: '4h',
  D1: '1d',
  W1: '1w',
};

const YAHOO_CFG_MAP: Record<
  Exclude<ForexGoldTimeframe, 'M5'>,
  {interval: string; range: string; aggregate4h?: boolean}
> = {
  M15: {interval: '15m', range: '1mo'},
  H1: {interval: '1h', range: '1mo'},
  H4: {interval: '1h', range: '3mo', aggregate4h: true},
  D1: {interval: '1d', range: '1y'},
  W1: {interval: '1wk', range: '2y'},
};

async function fetchWithTimeout(url: string, timeoutMs = 6500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveForexQuote(): Promise<LiveForexQuote> {
  const nowIso = new Date().toISOString();
  try {
    const resp = await fetchWithTimeout(
      'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD',
      5000
    );
    if (resp.ok) {
      const json = (await resp.json()) as Array<{
        spreadProfilePrices?: Array<{bid?: number; ask?: number}>;
      }>;
      const prices = json?.[0]?.spreadProfilePrices?.[0];
      if (
        typeof prices?.bid === 'number' &&
        typeof prices?.ask === 'number' &&
        prices.bid > 1000 &&
        prices.ask > 1000
      ) {
        const bid = Number(prices.bid.toFixed(2));
        const ask = Number(prices.ask.toFixed(2));
        const mid = Number(((bid + ask) / 2).toFixed(2));
        const spread = Number((ask - bid).toFixed(2));
        return {
          bid,
          ask,
          mid,
          spread,
          source: 'Swissquote Forex XAU/USD (Live)',
          updatedAt: nowIso,
        };
      }
    }
  } catch {
    // try gold-api fallback
  }

  try {
    const resp = await fetchWithTimeout('https://api.gold-api.com/price/XAU', 5000);
    if (resp.ok) {
      const json = (await resp.json()) as {price?: number; updatedAt?: string};
      if (typeof json?.price === 'number' && json.price > 1000) {
        const p = Number(json.price.toFixed(2));
        return {
          bid: p,
          ask: p,
          mid: p,
          spread: null,
          source: 'gold-api.com XAU/USD',
          updatedAt: json.updatedAt || nowIso,
        };
      }
    }
  } catch {
    // unavailable
  }

  return {
    bid: null,
    ask: null,
    mid: null,
    spread: null,
    source: 'UNAVAILABLE',
    updatedAt: nowIso,
  };
}

function aggregateCandles(candles: GoldCandle[], bucketSeconds: number): GoldCandle[] {
  const buckets = new Map<number, GoldCandle>();
  for (const c of candles) {
    const key = Math.floor(c.ts / bucketSeconds) * bucketSeconds;
    const prev = buckets.get(key);
    if (!prev) {
      buckets.set(key, {
        ts: key,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
      prev.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.ts - b.ts);
}

async function fetchYahooCandles(
  tf: Exclude<ForexGoldTimeframe, 'M5'>
): Promise<{candles: GoldCandle[]; source: string}> {
  const cfg = YAHOO_CFG_MAP[tf];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${cfg.interval}&range=${cfg.range}`;
  const resp = await fetchWithTimeout(url, 7000);
  if (!resp.ok) return {candles: [], source: 'UNAVAILABLE'};
  const json = (await resp.json()) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
    };
  };
  const r = json?.chart?.result?.[0];
  const tsArr = r?.timestamp || [];
  const q = r?.indicators?.quote?.[0];
  const opens = q?.open || [];
  const highs = q?.high || [];
  const lows = q?.low || [];
  const closes = q?.close || [];
  const vols = q?.volume || [];

  const out: GoldCandle[] = [];
  for (let i = 0; i < tsArr.length; i++) {
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      o > 1000 &&
      h > 1000 &&
      l > 1000 &&
      c > 1000
    ) {
      out.push({
        ts: tsArr[i],
        open: Number(o.toFixed(2)),
        high: Number(h.toFixed(2)),
        low: Number(l.toFixed(2)),
        close: Number(c.toFixed(2)),
        volume: typeof vols[i] === 'number' && vols[i]! > 0 ? Math.round(vols[i]!) : 0,
      });
    }
  }

  const finalCandles = cfg.aggregate4h ? aggregateCandles(out, 4 * 3600) : out;
  return {
    candles: finalCandles.slice(-240),
    source: 'Yahoo Finance COMEX Gold (GC=F)',
  };
}

async function fetchBinanceCandles(
  tf: ForexGoldTimeframe
): Promise<{candles: GoldCandle[]; source: string}> {
  const interval = BINANCE_INTERVAL_MAP[tf];
  const url = `https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=${interval}&limit=240`;
  const resp = await fetchWithTimeout(url, 6500);
  if (!resp.ok) return {candles: [], source: 'UNAVAILABLE'};
  const rows = (await resp.json()) as Array<Array<string | number>>;
  if (!Array.isArray(rows)) return {candles: [], source: 'UNAVAILABLE'};

  const candles: GoldCandle[] = [];
  for (const row of rows) {
    const ts = Math.floor(Number(row[0]) / 1000);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if (
      Number.isFinite(ts) &&
      open > 1000 &&
      high > 1000 &&
      low > 1000 &&
      close > 1000
    ) {
      candles.push({
        ts,
        open: Number(open.toFixed(2)),
        high: Number(high.toFixed(2)),
        low: Number(low.toFixed(2)),
        close: Number(close.toFixed(2)),
        volume: Number.isFinite(volume) && volume > 0 ? Number(volume.toFixed(2)) : 0,
      });
    }
  }
  return {candles, source: 'Binance PAXG/USDT (24/7 Gold Spot Proxy)'};
}

export async function GET(req: NextRequest) {
  const rawTf = (new URL(req.url).searchParams.get('tf') || 'H1').toUpperCase();
  const tf: ForexGoldTimeframe = VALID_TFS.includes(rawTf as ForexGoldTimeframe)
    ? (rawTf as ForexGoldTimeframe)
    : 'H1';

  const [quoteRes, candleRes] = await Promise.allSettled([
    fetchLiveForexQuote(),
    tf === 'M5' ? fetchBinanceCandles(tf) : fetchYahooCandles(tf),
  ]);

  const quote: LiveForexQuote =
    quoteRes.status === 'fulfilled'
      ? quoteRes.value
      : {
          bid: null,
          ask: null,
          mid: null,
          spread: null,
          source: 'UNAVAILABLE',
          updatedAt: new Date().toISOString(),
        };

  let candles = candleRes.status === 'fulfilled' ? candleRes.value.candles : [];
  let candleSource = candleRes.status === 'fulfilled' ? candleRes.value.source : 'UNAVAILABLE';

  // Fallback to Binance 24/7 candles if Yahoo returned empty for any timeframe
  if (candles.length === 0) {
    try {
      const fallback = await fetchBinanceCandles(tf);
      candles = fallback.candles;
      candleSource = fallback.source;
    } catch {
      // keep empty
    }
  }

  return NextResponse.json({
    ok: candles.length > 0 || quote.mid !== null,
    tf,
    timeframes: VALID_TFS,
    quote,
    candleSource,
    count: candles.length,
    candles,
    fetchedAt: new Date().toISOString(),
  });
}
