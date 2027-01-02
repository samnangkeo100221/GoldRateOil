import {NextRequest, NextResponse} from 'next/server';

export type HistoryRange = '1w' | '1m' | '3m' | '6m' | '1y' | '5y';

export interface HistoryPoint {
  ts: number;
  dateKey: string;
  label: string;
  goldOz: number | null;
  usdKhr: number | null;
  dxy: number | null;
  brent: number | null;
  wti: number | null;
}

const RANGE_MAP: Record<
  HistoryRange,
  {yfRange: string; yfInterval: string; showTime: boolean}
> = {
  '1w': {yfRange: '7d', yfInterval: '1h', showTime: true},
  '1m': {yfRange: '1mo', yfInterval: '1d', showTime: false},
  '3m': {yfRange: '3mo', yfInterval: '1d', showTime: false},
  '6m': {yfRange: '6mo', yfInterval: '1d', showTime: false},
  '1y': {yfRange: '1y', yfInterval: '1wk', showTime: false},
  '5y': {yfRange: '5y', yfInterval: '1mo', showTime: false},
};

function makeDateKey(unixSec: number, showTime: boolean): string {
  const d = new Date(unixSec * 1000 + 7 * 3600 * 1000); // ICT (UTC+7)
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  if (showTime) {
    const hh = String(d.getUTCHours()).padStart(2, '0');
    return `${y}-${m}-${day} ${hh}:00`;
  }
  return `${y}-${m}-${day}`;
}

function makeLabel(unixSec: number, range: HistoryRange): string {
  const d = new Date(unixSec * 1000 + 7 * 3600 * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yy = String(d.getUTCFullYear()).slice(-2);
  if (range === '1w') {
    const hh = String(d.getUTCHours()).padStart(2, '0');
    return `${dd}/${mm} ${hh}:00`;
  }
  if (range === '5y') {
    return `${mm}/20${yy}`;
  }
  if (range === '1y' || range === '6m') {
    return `${dd}/${mm}/${yy}`;
  }
  return `${dd}/${mm}`;
}

async function fetchYahooSeries(
  symbol: string,
  yfRange: string,
  yfInterval: string,
  minValid: number
): Promise<Array<{ts: number; close: number}>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      symbol
    )}?interval=${yfInterval}&range=${yfRange}`;
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
      cache: 'no-store',
    });
    if (!resp.ok) return [];
    const json = (await resp.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: number[];
          indicators?: {
            quote?: Array<{close?: Array<number | null>}>;
          };
        }>;
      };
    };
    const res = json?.chart?.result?.[0];
    const tsArr = res?.timestamp || [];
    const closes = res?.indicators?.quote?.[0]?.close || [];
    const out: Array<{ts: number; close: number}> = [];
    for (let i = 0; i < tsArr.length; i++) {
      const c = closes[i];
      if (typeof c === 'number' && Number.isFinite(c) && c >= minValid) {
        out.push({ts: tsArr[i], close: Number(c.toFixed(2))});
      }
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(req: NextRequest) {
  const {searchParams} = new URL(req.url);
  const rawRange = (searchParams.get('range') || '3m').toLowerCase();
  const range: HistoryRange =
    rawRange in RANGE_MAP ? (rawRange as HistoryRange) : '3m';
  const cfg = RANGE_MAP[range];

  const [goldRes, fxRes, dxyRes, brentRes, wtiRes] = await Promise.allSettled([
    fetchYahooSeries('GC=F', cfg.yfRange, cfg.yfInterval, 1000),
    fetchYahooSeries('KHR=X', cfg.yfRange, cfg.yfInterval, 3500),
    fetchYahooSeries('DX-Y.NYB', cfg.yfRange, cfg.yfInterval, 70),
    fetchYahooSeries('BZ=F', cfg.yfRange, cfg.yfInterval, 20),
    fetchYahooSeries('CL=F', cfg.yfRange, cfg.yfInterval, 20),
  ]);

  const goldArr = goldRes.status === 'fulfilled' ? goldRes.value : [];
  const fxArr = fxRes.status === 'fulfilled' ? fxRes.value : [];
  const dxyArr = dxyRes.status === 'fulfilled' ? dxyRes.value : [];
  const brentArr = brentRes.status === 'fulfilled' ? brentRes.value : [];
  const wtiArr = wtiRes.status === 'fulfilled' ? wtiRes.value : [];

  const merged = new Map<string, HistoryPoint>();

  const ensure = (ts: number): HistoryPoint => {
    const key = makeDateKey(ts, cfg.showTime);
    let existing = merged.get(key);
    if (!existing) {
      existing = {
        ts,
        dateKey: key,
        label: makeLabel(ts, range),
        goldOz: null,
        usdKhr: null,
        dxy: null,
        brent: null,
        wti: null,
      };
      merged.set(key, existing);
    }
    return existing;
  };

  for (const pt of goldArr) {
    ensure(pt.ts).goldOz = pt.close;
  }
  for (const pt of fxArr) {
    ensure(pt.ts).usdKhr = pt.close;
  }
  for (const pt of dxyArr) {
    ensure(pt.ts).dxy = pt.close;
  }
  for (const pt of brentArr) {
    ensure(pt.ts).brent = pt.close;
  }
  for (const pt of wtiArr) {
    ensure(pt.ts).wti = pt.close;
  }

  const points = Array.from(merged.values()).sort((a, b) =>
    a.dateKey.localeCompare(b.dateKey)
  );

  // Forward-fill gaps only between real adjacent timestamps for clean dual-axis alignment
  let lastGold: number | null = null;
  let lastFx: number | null = null;
  let lastDxy: number | null = null;
  let lastBrent: number | null = null;
  let lastWti: number | null = null;
  for (const p of points) {
    if (p.goldOz !== null) lastGold = p.goldOz;
    else if (lastGold !== null) p.goldOz = lastGold;

    if (p.usdKhr !== null) lastFx = p.usdKhr;
    else if (lastFx !== null) p.usdKhr = lastFx;

    if (p.dxy !== null) lastDxy = p.dxy;
    else if (lastDxy !== null) p.dxy = lastDxy;

    if (p.brent !== null) lastBrent = p.brent;
    else if (lastBrent !== null) p.brent = lastBrent;

    if (p.wti !== null) lastWti = p.wti;
    else if (lastWti !== null) p.wti = lastWti;
  }

  return NextResponse.json({
    ok: true,
    range,
    sources: {
      gold: goldArr.length > 0 ? 'Yahoo Finance COMEX Gold (GC=F)' : 'NO_DATA',
      usdKhr: fxArr.length > 0 ? 'Yahoo Finance USD/KHR (KHR=X)' : 'NO_DATA',
      dxy: dxyArr.length > 0 ? 'Yahoo Finance DXY (DX-Y.NYB)' : 'NO_DATA',
      brent: brentArr.length > 0 ? 'Yahoo Finance Brent (BZ=F)' : 'NO_DATA',
      wti: wtiArr.length > 0 ? 'Yahoo Finance WTI (CL=F)' : 'NO_DATA',
    },
    counts: {
      total: points.length,
      gold: goldArr.length,
      usdKhr: fxArr.length,
      dxy: dxyArr.length,
      brent: brentArr.length,
      wti: wtiArr.length,
    },
    fetchedAt: new Date().toISOString(),
    points,
  });
}
