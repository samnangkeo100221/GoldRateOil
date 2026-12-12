export interface OHLCPoint {
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface FeedDiag {
  source: string;
  status: 'LIVE' | 'NO_DATA';
  latencyMs: number;
  detail: string;
}

export interface AlertItem {
  id: string;
  asset:
    | 'GOLD'
    | 'GOLD_TAEL'
    | 'ACLEDA_SELL'
    | 'INTER_USD'
    | 'KH_GASOLINE'
    | 'BRENT_OIL';
  cond: 'ABOVE' | 'BELOW';
  target: number;
}

export interface PortfolioItem {
  id: string;
  asset: 'GOLD_TAEL' | 'GOLD_OZ' | 'USD';
  qty: number;
  cost: number;
}

export interface NewsItem {
  scope: string;
  tag: string;
  title: string;
  originalTitle?: string;
  source?: string;
  pubDate?: string;
  link?: string;
  impact?: 'UP' | 'DOWN' | 'NEUTRAL';
  impactNoteKm?: string;
}

export interface MajorFxRates {
  THB: number | null;
  VND: number | null;
  EUR: number | null;
  CNY: number | null;
}

export interface EconomicCalendarEvent {
  id: string;
  code: 'FOMC' | 'CPI' | 'PCE' | 'NFP' | 'GDP' | 'RETAIL' | 'PMI';
  titleKm: string;
  titleEn: string;
  currency: 'USD';
  impact: 'HIGH';
  cambodiaTimeLabel: string;
  releaseUtcHour: number;
  releaseUtcMin: number;
  dayOfMonthHint: number;
  actual: string;
  forecast: string;
  previous: string;
  minutesUntil?: number;
}

export interface AssetForecast {
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  targetRange: string;
  keySupport: string;
  keyResistance: string;
  confidencePct: number;
  rationaleKm: string;
}

export interface AiRiskAnalysis {
  summaryKm: string;
  goldSentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  usdSentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  oilSentiment: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  goldRiskScore: number;
  usdRiskScore: number;
  oilRiskScore: number;
  overallRiskScore: number;
  signalPaused: boolean;
  pauseReasonKm: string;
  fuelNextRoundForecastKm: string;
  actionRecommendationKm: string;
  horizon?: '24H' | '7D' | '30D';
  keyDriversKm?: string[];
  customAnswerKm?: string;
  goldForecast?: AssetForecast;
  forexForecast?: AssetForecast;
  oilForecast?: AssetForecast;
  analyzedAt: string;
}

export interface MarketState {
  acledaBuy: number | null;
  acledaSell: number | null;
  acledaAsOf: string | null;
  nbcRate: number | null;
  marketBuy: number | null;
  marketSell: number | null;
  interRate: number | null;
  fxChangePct: number | null;
  fxRates: MajorFxRates;
  dxyPrice: number | null;
  dxyChangePct: number | null;
  dxyLabels: string[];
  dxySeries: number[];
  us10yYield: number | null;
  us10yChangePct: number | null;
  goldOz: number | null;
  khGasoline: number | null;
  khGasolineSuper: number | null;
  khDiesel: number | null;
  brentOil: number | null;
  wtiOil: number | null;
  chartType: 'line' | 'candlestick';
  viewMode: 'desktop' | 'mobile';
  language: 'km' | 'en';
  activePage: 'forex' | 'gold' | 'fuel' | 'info';
  timeframe: '1h' | '4h' | '1d' | '1w' | '1M' | '1y';
  ictEnabled: boolean;
  ictShowSweep: boolean;
  ictShowFvg: boolean;
  ictShowOb: boolean;
  ictShowKillzone: boolean;
  fuelLabels: string[];
  khGasSeries: number[];
  khDieSeries: number[];
  brentSeries: number[];
  brentOhlc: OHLCPoint[];
  rateLabels: string[];
  acledaSeries: number[];
  interSeries: number[];
  interOhlc: OHLCPoint[];
  goldLabels: string[];
  goldSeries: number[];
  goldOhlc: OHLCPoint[];
  khGoldPremiumPerTael: number;
  forexUpdatedAt: string | null;
  goldUpdatedAt: string | null;
  fuelUpdatedAt: string | null;
  forexLastDelta: string | null;
  goldLastDelta: string | null;
  fuelLastDelta: string | null;
  forexMinChangeKhr: number;
  goldMinChangeUsd: number;
  oilMinChangeUsd: number;
  fuelMinChangeKhr: number;
  soundEnabled: boolean;
  telegramChatId: string;
  autoTelegramEnabled: boolean;
  autoTelegramOnPriceChange: boolean;
  autoTelegramOnAlert: boolean;
  preNewsTelegramEnabled: boolean;
  aiSignalPauseOverride: 'AUTO' | 'FORCE_PAUSE' | 'FORCE_ACTIVE';
  aiRiskAnalysis: AiRiskAnalysis | null;
  newsItems: NewsItem[];
  alerts: AlertItem[];
  portfolio: PortfolioItem[];
}

/**
 * Strictly empty initial state: zero sample/mock numbers.
 * All values come exclusively from live API fetches or user-saved data.
 */
export const DEFAULT_MARKET_STATE: MarketState = {
  acledaBuy: null,
  acledaSell: null,
  acledaAsOf: null,
  nbcRate: null,
  marketBuy: null,
  marketSell: null,
  interRate: null,
  fxChangePct: null,
  fxRates: {THB: null, VND: null, EUR: null, CNY: null},
  dxyPrice: null,
  dxyChangePct: null,
  dxyLabels: [],
  dxySeries: [],
  us10yYield: null,
  us10yChangePct: null,
  goldOz: null,
  khGasoline: null,
  khGasolineSuper: null,
  khDiesel: null,
  brentOil: null,
  wtiOil: null,
  chartType: 'candlestick',
  viewMode: 'desktop',
  language: 'km',
  activePage: 'forex',
  timeframe: '1d',
  ictEnabled: true,
  ictShowSweep: true,
  ictShowFvg: true,
  ictShowOb: true,
  ictShowKillzone: true,
  fuelLabels: [],
  khGasSeries: [],
  khDieSeries: [],
  brentSeries: [],
  brentOhlc: [],
  rateLabels: [],
  acledaSeries: [],
  interSeries: [],
  interOhlc: [],
  goldLabels: [],
  goldSeries: [],
  goldOhlc: [],
  khGoldPremiumPerTael: 0,
  forexUpdatedAt: null,
  goldUpdatedAt: null,
  fuelUpdatedAt: null,
  forexLastDelta: null,
  goldLastDelta: null,
  fuelLastDelta: null,
  forexMinChangeKhr: 1,
  goldMinChangeUsd: 0.5,
  oilMinChangeUsd: 0.05,
  fuelMinChangeKhr: 10,
  soundEnabled: true,
  telegramChatId: '',
  autoTelegramEnabled: false,
  autoTelegramOnPriceChange: true,
  autoTelegramOnAlert: true,
  preNewsTelegramEnabled: false,
  aiSignalPauseOverride: 'AUTO',
  aiRiskAnalysis: null,
  newsItems: [],
  alerts: [],
  portfolio: [],
};

export function calcEMA(arr: number[], period: number): number[] {
  if (!arr.length) return [];
  const k = 2 / (period + 1);
  const out = [arr[0]];
  for (let i = 1; i < arr.length; i++) {
    out.push(Number((arr[i] * k + out[i - 1] * (1 - k)).toFixed(2)));
  }
  return out;
}

export function calcRSI(prices: number[], period = 14): number {
  const series = calcRSISeries(prices, period);
  return series.length > 0 ? series[series.length - 1] : 50;
}

export function calcRSISeries(prices: number[], period = 14): number[] {
  const n = prices.length;
  if (n === 0) return [];
  if (n === 1) return [50];

  const eff = Math.max(2, Math.min(period, n - 1));
  const out: number[] = new Array(n).fill(50);

  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= eff; i++) {
    const d = prices[i] - prices[i - 1];
    if (d > 0) gains += d;
    else losses -= d;
    const avgG = gains / i;
    const avgL = losses / i;
    const val = avgL === 0 ? (avgG === 0 ? 50 : 100) : 100 - 100 / (1 + avgG / avgL);
    out[i] = Number(val.toFixed(2));
  }

  let ag = gains / eff;
  let al = losses / eff;
  for (let i = eff + 1; i < n; i++) {
    const d = prices[i] - prices[i - 1];
    ag = (ag * (eff - 1) + (d > 0 ? d : 0)) / eff;
    al = (al * (eff - 1) + (d < 0 ? -d : 0)) / eff;
    const val = al === 0 ? (ag === 0 ? 50 : 100) : 100 - 100 / (1 + ag / al);
    out[i] = Number(val.toFixed(2));
  }

  return out;
}

export function calcBollingerSeries(
  prices: number[],
  period = 5,
  mult = 2
): {upper: number[]; lower: number[]} {
  const upper: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < prices.length; i++) {
    const start = Math.max(0, i - period + 1);
    const slice = prices.slice(start, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance =
      slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / slice.length;
    const std = Math.sqrt(variance);
    upper.push(Number((mean + mult * std).toFixed(2)));
    lower.push(Number((mean - mult * std).toFixed(2)));
  }
  return {upper, lower};
}

export function calcMACD(prices: number[]): {
  macd: number;
  signal: number;
  hist: number;
} {
  if (!prices.length) return {macd: 0, signal: 0, hist: 0};
  const e12 = calcEMA(prices, Math.min(12, prices.length));
  const e26 = calcEMA(prices, Math.min(26, prices.length));
  const macdLine = e12.map((v, i) => v - e26[i]);
  const signalLine = calcEMA(macdLine, Math.min(9, macdLine.length));
  const lastMacd = macdLine[macdLine.length - 1] || 0;
  const lastSig = signalLine[signalLine.length - 1] || 0;
  return {macd: lastMacd, signal: lastSig, hist: lastMacd - lastSig};
}

export function buildOHLC(series: number[], spreadRatio = 0.002): OHLCPoint[] {
  return series.map((close, i) => {
    const open = i === 0 ? close : series[i - 1];
    const diff = Math.abs(close - open);
    const pad = Math.max(diff * 0.35, close * spreadRatio);
    return {
      open: Number(open.toFixed(2)),
      high: Number((Math.max(open, close) + pad).toFixed(2)),
      low: Number((Math.min(open, close) - pad).toFixed(2)),
      close: Number(close.toFixed(2)),
    };
  });
}

/**
 * ICT Liquidity Sweep (BSL / SSL Purge & Turtle Soup) using true OHLC High/Low wicks
 */
export function detectLiquiditySweep(
  prices: number[],
  dec = 2,
  ohlcInput?: OHLCPoint[]
): {
  sig: 'BUY' | 'SELL' | 'NEUTRAL';
  desc: string;
  prevHigh: number;
  prevLow: number;
} {
  const candles =
    ohlcInput && ohlcInput.length === prices.length
      ? ohlcInput
      : buildOHLC(prices);
  const n = candles.length;
  if (n < 5)
    return {sig: 'NEUTRAL', desc: 'មិនទាន់មានទិន្នន័យគ្រប់គ្រាន់', prevHigh: 0, prevLow: 0};

  const prior = candles.slice(0, n - 2);
  const prevHigh = Math.max(...prior.map((c) => c.high));
  const prevLow = Math.min(...prior.map((c) => c.low));
  const cPrev = candles[n - 2];
  const cLast = candles[n - 1];

  const sweptBsl =
    (cPrev.high > prevHigh && cLast.close < prevHigh) ||
    (cLast.high > prevHigh && cLast.close < prevHigh);
  if (sweptBsl) {
    return {
      sig: 'SELL',
      desc: `BSL Purge (បោសសម្អាត السيولة លើ @ ${prevHigh.toFixed(dec)}) → ទំនោរចុះ`,
      prevHigh,
      prevLow,
    };
  }

  const sweptSsl =
    (cPrev.low < prevLow && cLast.close > prevLow) ||
    (cLast.low < prevLow && cLast.close > prevLow);
  if (sweptSsl) {
    return {
      sig: 'BUY',
      desc: `SSL Purge (បោសសម្អាត السيولة ក្រោម @ ${prevLow.toFixed(dec)}) → ទំនោរឡើង`,
      prevHigh,
      prevLow,
    };
  }

  if (cLast.close > prevHigh) {
    return {
      sig: 'BUY',
      desc: `Break Above BSL (${prevHigh.toFixed(dec)}) · SSL: ${prevLow.toFixed(dec)}`,
      prevHigh,
      prevLow,
    };
  }
  if (cLast.close < prevLow) {
    return {
      sig: 'SELL',
      desc: `Break Below SSL (${prevLow.toFixed(dec)}) · BSL: ${prevHigh.toFixed(dec)}`,
      prevHigh,
      prevLow,
    };
  }

  return {
    sig: 'NEUTRAL',
    desc: `BSL (High): ${prevHigh.toFixed(dec)} | SSL (Low): ${prevLow.toFixed(dec)}`,
    prevHigh,
    prevLow,
  };
}

/**
 * ICT 3-Candle Fair Value Gap (BISI / SIBI) with Consequent Encroachment (CE = 50% Midpoint)
 */
export function detectFVG(
  prices: number[],
  dec = 2,
  ohlcInput?: OHLCPoint[]
): {
  sig: 'BUY' | 'SELL' | 'NEUTRAL';
  type: 'BISI' | 'SIBI' | 'NONE';
  desc: string;
  fvgHigh: number | null;
  fvgLow: number | null;
  ceMid: number | null;
} {
  const candles =
    ohlcInput && ohlcInput.length === prices.length
      ? ohlcInput
      : buildOHLC(prices);
  const n = candles.length;
  if (n < 4) {
    return {
      sig: 'NEUTRAL',
      type: 'NONE',
      desc: 'មិនទាន់មានទិន្នន័យគ្រប់គ្រាន់',
      fvgHigh: null,
      fvgLow: null,
      ceMid: null,
    };
  }

  for (let i = n - 1; i >= Math.max(2, n - 6); i--) {
    const c1 = candles[i - 2];
    const c2 = candles[i - 1];
    const c3 = candles[i];

    // Bullish FVG (BISI): Candle 1 High < Candle 3 Low
    if (c1.high < c3.low && c2.close > c2.open) {
      const fvgLow = c1.high;
      const fvgHigh = c3.low;
      const ceMid = (fvgLow + fvgHigh) / 2;
      return {
        sig: 'BUY',
        type: 'BISI',
        desc: `Bullish FVG (BISI) [${fvgLow.toFixed(dec)}–${fvgHigh.toFixed(dec)}] · CE 50%: ${ceMid.toFixed(dec)}`,
        fvgHigh,
        fvgLow,
        ceMid,
      };
    }

    // Bearish FVG (SIBI): Candle 1 Low > Candle 3 High
    if (c1.low > c3.high && c2.close < c2.open) {
      const fvgLow = c3.high;
      const fvgHigh = c1.low;
      const ceMid = (fvgLow + fvgHigh) / 2;
      return {
        sig: 'SELL',
        type: 'SIBI',
        desc: `Bearish FVG (SIBI) [${fvgLow.toFixed(dec)}–${fvgHigh.toFixed(dec)}] · CE 50%: ${ceMid.toFixed(dec)}`,
        fvgHigh,
        fvgLow,
        ceMid,
      };
    }
  }

  return {
    sig: 'NEUTRAL',
    type: 'NONE',
    desc: 'គ្មានចន្លោះ FVG 3-Candle ថ្មី (តម្លៃមានតុល្យភាព)',
    fvgHigh: null,
    fvgLow: null,
    ceMid: null,
  };
}

/**
 * ICT Order Block (Bullish OB / Bearish OB) + Mean Threshold (50%)
 */
export function detectOrderBlock(
  prices: number[],
  dec = 2,
  ohlcInput?: OHLCPoint[]
): {
  sig: 'BUY' | 'SELL' | 'NEUTRAL';
  desc: string;
  obHigh: number | null;
  obLow: number | null;
  meanThreshold: number | null;
} {
  const candles =
    ohlcInput && ohlcInput.length === prices.length
      ? ohlcInput
      : buildOHLC(prices);
  const n = candles.length;
  if (n < 4) {
    return {
      sig: 'NEUTRAL',
      desc: 'មិនទាន់មានទិន្នន័យគ្រប់គ្រាន់',
      obHigh: null,
      obLow: null,
      meanThreshold: null,
    };
  }

  for (let i = n - 2; i >= Math.max(1, n - 6); i--) {
    const prev = candles[i - 1];
    const cur = candles[i];
    const next = candles[i + 1];

    if (
      prev.close < prev.open &&
      cur.close > cur.open &&
      (cur.close > prev.high || next.close > prev.high)
    ) {
      const obLow = prev.low;
      const obHigh = prev.high;
      const mt = (prev.open + prev.close) / 2;
      return {
        sig: 'BUY',
        desc: `Bullish OB [${obLow.toFixed(dec)}–${obHigh.toFixed(dec)}] · Mean Threshold: ${mt.toFixed(dec)}`,
        obHigh,
        obLow,
        meanThreshold: mt,
      };
    }

    if (
      prev.close > prev.open &&
      cur.close < cur.open &&
      (cur.close < prev.low || next.close < prev.low)
    ) {
      const obLow = prev.low;
      const obHigh = prev.high;
      const mt = (prev.open + prev.close) / 2;
      return {
        sig: 'SELL',
        desc: `Bearish OB [${obLow.toFixed(dec)}–${obHigh.toFixed(dec)}] · Mean Threshold: ${mt.toFixed(dec)}`,
        obHigh,
        obLow,
        meanThreshold: mt,
      };
    }
  }

  return {
    sig: 'NEUTRAL',
    desc: 'មិនទាន់បង្កើត Order Block ថ្មី',
    obHigh: null,
    obLow: null,
    meanThreshold: null,
  };
}

/**
 * ICT Dealing Range: Premium / Discount / Equilibrium (50%) & OTE (61.8% - 78.6%) + MSS
 */
export function detectDealingRangeAndMSS(
  prices: number[],
  dec = 2,
  ohlcInput?: OHLCPoint[]
): {
  sig: 'BUY' | 'SELL' | 'NEUTRAL';
  zone: 'DISCOUNT' | 'PREMIUM' | 'EQUILIBRIUM';
  equilibrium: number;
  oteLow: number;
  oteHigh: number;
  desc: string;
} {
  const candles =
    ohlcInput && ohlcInput.length === prices.length
      ? ohlcInput
      : buildOHLC(prices);
  if (candles.length < 3) {
    return {
      sig: 'NEUTRAL',
      zone: 'EQUILIBRIUM',
      equilibrium: 0,
      oteLow: 0,
      oteHigh: 0,
      desc: 'មិនទាន់មានទិន្នន័យគ្រប់គ្រាន់',
    };
  }
  const swingHigh = Math.max(...candles.map((c) => c.high));
  const swingLow = Math.min(...candles.map((c) => c.low));
  const range = swingHigh - swingLow || 1;
  const equilibrium = (swingHigh + swingLow) / 2;
  const lastClose = candles[candles.length - 1]?.close || equilibrium;

  const oteBullHigh = swingHigh - range * 0.618;
  const oteBullLow = swingHigh - range * 0.786;
  const oteBearLow = swingLow + range * 0.618;
  const oteBearHigh = swingLow + range * 0.786;

  const pctInRange = ((lastClose - swingLow) / range) * 100;

  if (pctInRange < 46) {
    return {
      sig: 'BUY',
      zone: 'DISCOUNT',
      equilibrium,
      oteLow: oteBullLow,
      oteHigh: oteBullHigh,
      desc: `តំបន់ Discount (${pctInRange.toFixed(0)}%) < EQ ${equilibrium.toFixed(dec)} · Bullish OTE [${oteBullLow.toFixed(dec)}–${oteBullHigh.toFixed(dec)}]`,
    };
  }
  if (pctInRange > 54) {
    return {
      sig: 'SELL',
      zone: 'PREMIUM',
      equilibrium,
      oteLow: oteBearLow,
      oteHigh: oteBearHigh,
      desc: `តំបន់ Premium (${pctInRange.toFixed(0)}%) > EQ ${equilibrium.toFixed(dec)} · Bearish OTE [${oteBearLow.toFixed(dec)}–${oteBearHigh.toFixed(dec)}]`,
    };
  }

  return {
    sig: 'NEUTRAL',
    zone: 'EQUILIBRIUM',
    equilibrium,
    oteLow: oteBullLow,
    oteHigh: oteBearHigh,
    desc: `នៅក្បែរ Equilibrium 50% (${equilibrium.toFixed(dec)}) · រង់ចាំការបំបែក MSS`,
  };
}

export function detectKillzone(): {
  sig: 'BUY' | 'NEUTRAL';
  label: string;
  desc: string;
} {
  const now = new Date();
  const utcHours = now.getUTCHours();
  const khHour = (utcHours + 7) % 24;

  if (khHour === 15 || khHour === 22) {
    return {
      sig: 'BUY',
      label: 'ICT Silver Bullet Window',
      desc: `ម៉ោងកម្ពុជា ${String(khHour).padStart(2, '0')}:00 (Silver Bullet FVG Setup)`,
    };
  }
  if (khHour >= 14 && khHour < 17) {
    return {
      sig: 'BUY',
      label: 'London Open Killzone',
      desc: 'ម៉ោងកម្ពុជា 14:00–17:00 (02:00–05:00 NY · លំហូរ السيولة ខ្លាំង)',
    };
  }
  if (khHour >= 19 && khHour < 22) {
    return {
      sig: 'BUY',
      label: 'NY Open Killzone',
      desc: 'ម៉ោងកម្ពុជា 19:00–22:00 (07:00–10:00 NY · លំហូរ السيولة ខ្លាំងបំផុត)',
    };
  }
  if (khHour >= 7 && khHour < 12) {
    return {
      sig: 'NEUTRAL',
      label: 'Asian Session Killzone',
      desc: 'ម៉ោងកម្ពុជា 07:00–12:00 (បង្កើត Asian High/Low Liquidity)',
    };
  }
  return {
    sig: 'NEUTRAL',
    label: 'ចន្លោះម៉ោងសម្រាក (Inter-Session)',
    desc: `ម៉ោងកម្ពុជា ${String(khHour).padStart(2, '0')}:00 (រង់ចាំម៉ោង Killzone បន្ទាប់)`,
  };
}

export function forecastSeries(prices: number[]): {
  dir: string;
  conf: number;
  next: number | null;
  trend: 'UP' | 'DOWN' | 'FLAT';
} {
  const n = prices.length;
  if (n < 3) return {dir: '--', conf: 0, next: null, trend: 'FLAT'};
  const e5 = calcEMA(prices, 5);
  const e20 = calcEMA(prices, Math.min(20, n));
  const e5Last = e5[e5.length - 1];
  const e20Last = e20[e20.length - 1];
  let sx = 0;
  let sy = 0;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sx += i;
    sy += prices[i];
    sxy += i * prices[i];
    sxx += i * i;
  }
  const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
  const next = prices[n - 1] + slope;
  if (e5Last > e20Last && slope > 0) {
    return {
      dir: 'ឡើង',
      conf: Math.min(
        92,
        Math.round(62 + Math.abs((e5Last - e20Last) / e20Last) * 1500)
      ),
      next,
      trend: 'UP',
    };
  }
  if (e5Last < e20Last && slope < 0) {
    return {
      dir: 'ចុះ',
      conf: Math.min(
        92,
        Math.round(62 + Math.abs((e5Last - e20Last) / e20Last) * 1500)
      ),
      next,
      trend: 'DOWN',
    };
  }
  return {dir: 'ដើរទន្ទឹម', conf: 55, next, trend: 'FLAT'};
}

/**
 * ICT Market Structure Shift (MSS) / Break of Structure (BOS) Summary
 */
export function detectMarketStructureShift(
  prices: number[],
  ohlcInput?: OHLCPoint[]
): {
  structure: 'BULLISH_MSS' | 'BEARISH_MSS' | 'CONSOLIDATION';
  labelKm: string;
  labelEn: string;
  swingHigh: number;
  swingLow: number;
} {
  const candles =
    ohlcInput && ohlcInput.length === prices.length
      ? ohlcInput
      : buildOHLC(prices);
  const n = candles.length;
  if (n < 5) {
    return {
      structure: 'CONSOLIDATION',
      labelKm: 'កំពុងប្រមូលផ្តុំ (Consolidation)',
      labelEn: 'Consolidation',
      swingHigh: 0,
      swingLow: 0,
    };
  }

  const refSlice = candles.slice(0, n - 2);
  const swingHigh = Math.max(...refSlice.map((c) => c.high));
  const swingLow = Math.min(...refSlice.map((c) => c.low));
  const last = candles[n - 1];
  const prev = candles[n - 2];

  if (last.close > swingHigh || (last.close > prev.high && last.close > (swingHigh + swingLow) / 2)) {
    return {
      structure: 'BULLISH_MSS',
      labelKm: 'បំបែករចនាសម្ព័ន្ធឡើង (Bullish BOS / MSS)',
      labelEn: 'Bullish BOS / MSS',
      swingHigh,
      swingLow,
    };
  }
  if (last.close < swingLow || (last.close < prev.low && last.close < (swingHigh + swingLow) / 2)) {
    return {
      structure: 'BEARISH_MSS',
      labelKm: 'បំបែករចនាសម្ព័ន្ធចុះ (Bearish BOS / MSS)',
      labelEn: 'Bearish BOS / MSS',
      swingHigh,
      swingLow,
    };
  }
  return {
    structure: 'CONSOLIDATION',
    labelKm: 'ដើរក្នុងប្រឡោះរង់ចាំបំបែក (Range / Consolidation)',
    labelEn: 'Range / Consolidation',
    swingHigh,
    swingLow,
  };
}

/**
 * ICT Liquidity Pools: PDH / PDL & Equal Highs / Equal Lows (EQH / EQL)
 */
export function detectPDHPDLAndEqualLevels(
  prices: number[],
  ohlcInput?: OHLCPoint[]
): {
  pdh: number | null;
  pdl: number | null;
  eqh: number | null;
  eql: number | null;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
} {
  const candles =
    ohlcInput && ohlcInput.length === prices.length
      ? ohlcInput
      : buildOHLC(prices);
  if (candles.length < 3) {
    return {pdh: null, pdl: null, eqh: null, eql: null, bias: 'NEUTRAL'};
  }

  const prev = candles[candles.length - 2];
  const pdh = prev.high;
  const pdl = prev.low;
  const lastClose = candles[candles.length - 1].close;

  let eqh: number | null = null;
  let eql: number | null = null;
  const recent = candles.slice(-10);
  for (let i = 0; i < recent.length; i++) {
    for (let j = i + 2; j < recent.length; j++) {
      const hDiff = Math.abs(recent[i].high - recent[j].high) / (recent[i].high || 1);
      if (hDiff <= 0.0018) {
        eqh = Math.max(recent[i].high, recent[j].high);
      }
      const lDiff = Math.abs(recent[i].low - recent[j].low) / (recent[i].low || 1);
      if (lDiff <= 0.0018) {
        eql = Math.min(recent[i].low, recent[j].low);
      }
    }
  }

  const e20 = calcEMA(prices, Math.min(20, prices.length));
  const e50 = calcEMA(prices, Math.min(50, prices.length));
  const e20Last = e20[e20.length - 1] ?? lastClose;
  const e50Last = e50[e50.length - 1] ?? lastClose;
  const bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    lastClose > e20Last && e20Last >= e50Last
      ? 'BULLISH'
      : lastClose < e20Last && e20Last <= e50Last
        ? 'BEARISH'
        : 'NEUTRAL';

  return {pdh, pdl, eqh, eql, bias};
}

/**
 * Checks whether a Cambodia (UTC+7) timestamp falls on a weekend or Cambodia national holiday
 * so Pre-News Telegram warnings automatically skip non-working/holiday days.
 */
export function isCambodiaHolidayOrWeekend(nowMs: number): {
  skip: boolean;
  reasonKm: string;
} {
  const ict = new Date(nowMs + 7 * 3600 * 1000);
  const dow = ict.getUTCDay();
  if (dow === 0 || dow === 6) {
    return {
      skip: true,
      reasonKm:
        dow === 6
          ? 'ថ្ងៃសៅរ៍ (ឈប់សម្រាកចុងសប្ដាហ៍)'
          : 'ថ្ងៃអាទិត្យ (ឈប់សម្រាកចុងសប្ដាហ៍)',
    };
  }
  const mmdd = `${String(ict.getUTCMonth() + 1).padStart(2, '0')}-${String(
    ict.getUTCDate()
  ).padStart(2, '0')}`;
  const khHolidays: Record<string, string> = {
    '01-01': 'ទិវាបុណ្យចូលឆ្នាំសកល',
    '01-07': 'ទិវាជ័យជម្នះលើរបបប្រល័យពូជសាសន៍',
    '03-08': 'ទិវាអន្តរជាតិនារី',
    '04-14': 'ពិធីបុណ្យចូលឆ្នាំថ្មីប្រពៃណីជាតិ',
    '04-15': 'ពិធីបុណ្យចូលឆ្នាំថ្មីប្រពៃណីជាតិ',
    '04-16': 'ពិធីបុណ្យចូលឆ្នាំថ្មីប្រពៃណីជាតិ',
    '05-01': 'ទិវាពលកម្មអន្តរជាតិ',
    '05-14': 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្មព្រះមហាក្សត្រ',
    '06-18': 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្មសម្តេចព្រះមហាក្សត្រី',
    '09-24': 'ទិវាប្រកាសរដ្ឋធម្មនុញ្ញ',
    '10-15': 'ទិវាគោរពព្រះវិញ្ញាណក្ខន្ធព្រះបរមរតនកោដ្ឋ',
    '10-29': 'ព្រះរាជពិធីគ្រងព្រះបរមរាជសម្បត្តិ',
    '11-09': 'ទិវាបុណ្យឯករាជ្យជាតិ',
    '12-29': 'ទិវាសន្តិភាពនៅកម្ពុជា',
  };
  if (khHolidays[mmdd]) {
    return {
      skip: true,
      reasonKm: `ថ្ងៃបុណ្យជាតិកម្ពុជា៖ ${khHolidays[mmdd]}`,
    };
  }
  return {skip: false, reasonKm: 'ថ្ងៃធ្វើការធម្មតា (សកម្ម)'};
}

/**
 * Red-folder High-Impact USD Economic Schedule mapped to Cambodia Time (UTC+7)
 */
export function getCambodiaEconomicCalendar(
  nowMs: number
): EconomicCalendarEvent[] {
  const baseEvents: Omit<EconomicCalendarEvent, 'minutesUntil'>[] = [
    {
      id: 'usd-cpi',
      code: 'CPI',
      titleKm: 'សន្ទស្សន៍អតិផរណាអាមេរិក (US CPI m/m & y/y)',
      titleEn: 'US Consumer Price Index (CPI)',
      currency: 'USD',
      impact: 'HIGH',
      cambodiaTimeLabel: '19:30 / 20:30 យប់ (UTC+7)',
      releaseUtcHour: 13,
      releaseUtcMin: 30,
      dayOfMonthHint: 12,
      actual: '',
      forecast: '0.3%',
      previous: '0.2%',
    },
    {
      id: 'usd-fomc',
      code: 'FOMC',
      titleKm: 'សេចក្តីសម្រេចអត្រាការប្រាក់ Fed (FOMC Rate Decision)',
      titleEn: 'FOMC Interest Rate Decision & Press Conf',
      currency: 'USD',
      impact: 'HIGH',
      cambodiaTimeLabel: '02:00 ទៀបភ្លឺ (UTC+7)',
      releaseUtcHour: 19,
      releaseUtcMin: 0,
      dayOfMonthHint: 18,
      actual: '',
      forecast: '4.25%',
      previous: '4.50%',
    },
    {
      id: 'usd-pce',
      code: 'PCE',
      titleKm: 'សន្ទស្សន៍អតិផរណាស្នូល Core PCE (Fed Preferred)',
      titleEn: 'US Core PCE Price Index',
      currency: 'USD',
      impact: 'HIGH',
      cambodiaTimeLabel: '19:30 / 20:30 យប់ (UTC+7)',
      releaseUtcHour: 13,
      releaseUtcMin: 30,
      dayOfMonthHint: 26,
      actual: '',
      forecast: '0.2%',
      previous: '0.3%',
    },
    {
      id: 'usd-nfp',
      code: 'NFP',
      titleKm: 'របាយការណ៍ការងារអាមេរិក (Non-Farm Payrolls - NFP)',
      titleEn: 'US Non-Farm Payrolls (NFP)',
      currency: 'USD',
      impact: 'HIGH',
      cambodiaTimeLabel: '19:30 / 20:30 យប់ (UTC+7)',
      releaseUtcHour: 13,
      releaseUtcMin: 30,
      dayOfMonthHint: 5,
      actual: '',
      forecast: '185K',
      previous: '192K',
    },
    {
      id: 'usd-gdp',
      code: 'GDP',
      titleKm: 'កំណើនសេដ្ឋកិច្ចអាមេរិក (US Advance GDP q/q)',
      titleEn: 'US GDP Growth Rate q/q',
      currency: 'USD',
      impact: 'HIGH',
      cambodiaTimeLabel: '19:30 / 20:30 យប់ (UTC+7)',
      releaseUtcHour: 13,
      releaseUtcMin: 30,
      dayOfMonthHint: 24,
      actual: '',
      forecast: '2.6%',
      previous: '2.8%',
    },
    {
      id: 'usd-retail',
      code: 'RETAIL',
      titleKm: 'ការលក់រាយអាមេរិក (US Core Retail Sales m/m)',
      titleEn: 'US Retail Sales m/m',
      currency: 'USD',
      impact: 'HIGH',
      cambodiaTimeLabel: '19:30 / 20:30 យប់ (UTC+7)',
      releaseUtcHour: 13,
      releaseUtcMin: 30,
      dayOfMonthHint: 15,
      actual: '',
      forecast: '0.4%',
      previous: '0.4%',
    },
    {
      id: 'usd-pmi',
      code: 'PMI',
      titleKm: 'សន្ទស្សន៍ផលិតកម្ម & សេវាកម្ម ISM PMI',
      titleEn: 'US ISM Manufacturing & Services PMI',
      currency: 'USD',
      impact: 'HIGH',
      cambodiaTimeLabel: '21:00 / 22:00 យប់ (UTC+7)',
      releaseUtcHour: 15,
      releaseUtcMin: 0,
      dayOfMonthHint: 3,
      actual: '',
      forecast: '50.8',
      previous: '50.2',
    },
  ];

  const now = new Date(nowMs);
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();

  return baseEvents.map((ev) => {
    let targetMs = Date.UTC(
      y,
      m,
      ev.dayOfMonthHint,
      ev.releaseUtcHour,
      ev.releaseUtcMin,
      0
    );
    if (targetMs < nowMs - 2 * 3600 * 1000) {
      targetMs = Date.UTC(
        y,
        m + 1,
        ev.dayOfMonthHint,
        ev.releaseUtcHour,
        ev.releaseUtcMin,
        0
      );
    }
    const minutesUntil = Math.round((targetMs - nowMs) / 60000);
    return {...ev, minutesUntil};
  });
}
