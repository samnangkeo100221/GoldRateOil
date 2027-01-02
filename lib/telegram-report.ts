import {
  calcRSI,
  detectFVG,
  forecastSeries,
  OHLCPoint,
} from '@/lib/indicators';
import type {HybridAiDisplaySnapshot} from '@/lib/hybrid-ai-state';
import {
  hasKhmerLetters,
  isMarketRelevantNews,
  sanitizePureKhmer,
  summarizeKhmerNewsBullet,
} from '@/lib/khmer-text';

export type TelegramAssetKey = 'forex' | 'gold' | 'fuel';

export interface TelegramNewsEntry {
  region: 'CAMBODIA' | 'GLOBAL';
  title: string;
}

export interface TelegramReportInput {
  acledaBuy: number | null;
  acledaSell: number | null;
  acledaSellDelta?: number | null;
  marketBuy: number | null;
  marketSell: number | null;
  interRate: number | null;
  interDelta?: number | null;
  interChangePct?: number | null;
  goldOz: number | null;
  goldDelta?: number | null;
  goldChangePct?: number | null;
  khGoldPremiumPerTael?: number;
  khGasoline: number | null;
  khDiesel: number | null;
  brentOil: number | null;
  brentDelta?: number | null;
  brentChangePct?: number | null;
  wtiOil: number | null;
  wtiDelta?: number | null;
  interSeries?: number[];
  interOhlc?: OHLCPoint[];
  goldSeries?: number[];
  goldOhlc?: OHLCPoint[];
  newsItems?: TelegramNewsEntry[];
  /**
   * Assets that updated on this alert cycle.
   * - If 1 or 2 assets are listed, they render first in full detailed card(s)
   *   and the remaining unchanged assets render below inside one compact summary card.
   * - If omitted, empty, or containing all 3 assets, all 3 detailed cards render.
   */
  updatedAssets?: TelegramAssetKey[];
  triggerNote?: string | null;
  urgency?: 'NORMAL' | 'HIGH' | 'EXTREME';
  volatilityBadge?: string | null;
  nowMs?: number;
  // Per-section metadata (date, time & verified source)
  acledaAsOf?: string | null;
  interRateSource?: string | null;
  interRateUpdatedAt?: string | null;
  goldSource?: string | null;
  goldUpdatedAt?: string | null;
  khGasolineSuper?: number | null;
  ea95Verified?: boolean;
  khFuelAsOf?: string | null;
  khFuelSource?: string | null;
  mocAnnouncementUrl?: string | null;
  oilGlobalSource?: string | null;
  oilGlobalUpdatedAt?: string | null;
  // Optional Hybrid Deep AI snapshot (FX<=10/d, Gold<=20/d, Fuel<=1/d)
  hybridAi?: HybridAiDisplaySnapshot | null;
  aiFreshlyUpdated?: boolean;
  specialReasons?: string[];
}

export interface TelegramPriceFluctuationInput {
  asset: TelegramAssetKey;
  title: string;
  deltaSummary: string;
  primaryDelta: number | null;
  pctChange?: number | null;
  urgency?: 'NORMAL' | 'HIGH' | 'EXTREME';
  metrics: Array<{label: string; value: string}>;
  timestamp: string;
}

export interface TelegramTargetAlertInput {
  assetLabel: string;
  currentValue: string;
  conditionLabel: string;
  targetValue: string;
  direction: 'ABOVE' | 'BELOW';
  timestamp: string;
}

export type TelegramParseMode = 'MarkdownV2' | 'HTML' | 'PLAIN';

const ALL_ASSETS: TelegramAssetKey[] = ['forex', 'gold', 'fuel'];
const PLAIN_DIVIDER = '━━━━━━━━━━━━━━━━━━━━━━━━';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Escapes all reserved Telegram MarkdownV2 characters outside code/pre blocks.
 */
export function escapeMdV2(value: string): string {
  return String(value).replace(/([_*\[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
}

/**
 * Escapes characters reserved inside Telegram MarkdownV2 inline code / pre blocks.
 */
export function escapeMdV2Code(value: string): string {
  return String(value).replace(/([`\\])/g, '\\$1');
}

function mdBold(text: string): string {
  return `*${escapeMdV2(text)}*`;
}

function mdItalic(text: string): string {
  return `_${escapeMdV2(text)}_`;
}

function mdCode(text: string): string {
  return `\`${escapeMdV2Code(text)}\``;
}

export function formatIctReportTimestamp(nowMs = Date.now()): string {
  const d = new Date(nowMs + 7 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}  ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())} ICT`;
}

function formatIctShortDisplay(nowMs = Date.now()): string {
  const d = new Date(nowMs + 7 * 3600 * 1000);
  let h = d.getUTCHours();
  const ap = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${pad2(d.getUTCDate())}-${pad2(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}, ${h}:${pad2(d.getUTCMinutes())}${ap}`;
}

function formatAcledaDisplay(raw: string | null | undefined, fallback: string): string {
  if (!raw || !raw.trim()) return fallback;
  const s = raw.trim();
  const months: Record<string, string> = {
    january: '01', february: '02', march: '03', april: '04',
    may: '05', june: '06', july: '07', august: '08',
    september: '09', october: '10', november: '11', december: '12',
  };
  const m = s.match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})\s+(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (m && months[m[1].toLowerCase()]) {
    return `${pad2(Number(m[2]))}-${months[m[1].toLowerCase()]}-${m[3]}, ${m[4]}:${m[5]}${m[6].toLowerCase()}`;
  }
  return s;
}

function formatMocPeriodDisplay(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return '';
  const khMap: Record<string, string> = {
    '០': '0', '១': '1', '២': '2', '៣': '3', '៤': '4',
    '៥': '5', '៦': '6', '៧': '7', '៨': '8', '៩': '9',
  };
  const s = raw.trim().replace(/[០-៩]/g, (c) => khMap[c] ?? c);
  const khMonths: Record<string, string> = {
    'មករា': '01', 'កុម្ភៈ': '02', 'មីនា': '03', 'មេសា': '04',
    'ឧសភា': '05', 'មិថុនា': '06', 'កក្កដា': '07', 'សីហា': '08',
    'កញ្ញា': '09', 'តុលា': '10', 'វិច្ឆិកា': '11', 'ធ្នូ': '12',
  };
  const re = /ថ្ងៃទី\s*(\d{1,2})\s*ខែ\s*([^\s\d]+)\s*ឆ្នាំ\s*(\d{4})/g;
  const dates: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(s)) !== null) {
    const mm = khMonths[match[2]];
    if (mm) dates.push(`${pad2(Number(match[1]))}-${mm}-${match[3]}`);
  }
  if (dates.length >= 2) return `${dates[0]} ដល់ ${dates[1]}`;
  if (dates.length === 1) return dates[0];
  return s;
}

function shortGoldSourceLabel(raw: string | null | undefined): string {
  if (!raw) return 'gold-api.com XAU (Forex)';
  if (raw.includes('gold-api.com')) return 'gold-api.com XAU (Forex)';
  if (raw.includes('Binance')) return 'Binance PAXGUSDT';
  if (raw.includes('Yahoo')) return 'Yahoo Finance GC=F';
  return raw;
}

export function getIctSessionLabel(nowMs = Date.now()): string {
  const d = new Date(nowMs + 7 * 3600 * 1000);
  const khHour = d.getUTCHours();
  if (khHour === 15 || khHour === 22) return 'Silver Bullet';
  if (khHour >= 14 && khHour < 17) return 'London Range';
  if (khHour >= 19 && khHour < 22) return 'NY Killzone';
  if (khHour >= 7 && khHour < 14) return 'Asian Range';
  return 'Inter-Session';
}

export function getTrendEmoji(
  delta: number | null | undefined,
  pct?: number | null
): string {
  const hasPct = typeof pct === 'number' && Number.isFinite(pct);
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta);

  if (hasPct) {
    if (pct >= 2.0) return '🚀📈';
    if (pct >= 0.4) return '🟢📈';
    if (pct > 0.01) return '↗️';
    if (pct <= -2.0) return '💥📉';
    if (pct <= -0.4) return '🔴📉';
    if (pct < -0.01) return '↘️';
    return '➖';
  }

  if (hasDelta) {
    if (delta > 0) return '🟢📈';
    if (delta < 0) return '🔴📉';
    return '➖';
  }

  return '⚖️';
}

export function getMomentumLabel(
  delta: number | null | undefined,
  pct?: number | null
): string {
  const hasPct = typeof pct === 'number' && Number.isFinite(pct);
  if (hasPct) {
    if (pct >= 2.0) return 'ហក់ឡើងខ្លាំង';
    if (pct >= 0.4) return 'ឡើងច្បាស់';
    if (pct > 0.01) return 'ឡើងស្រាល';
    if (pct <= -2.0) return 'ធ្លាក់ចុះខ្លាំង';
    if (pct <= -0.4) return 'ចុះច្បាស់';
    if (pct < -0.01) return 'ចុះស្រាល';
    return 'ស្ថិរភាព';
  }
  if (typeof delta === 'number' && Number.isFinite(delta)) {
    if (delta > 0) return 'កើនឡើង';
    if (delta < 0) return 'ថយចុះ';
  }
  return 'ស្ថិរភាព';
}

export function buildRsiBar(rsi: number | null): string {
  if (rsi === null || !Number.isFinite(rsi)) return '░░░░░ --';
  const clamped = Math.max(0, Math.min(100, rsi));
  const filled = Math.round((clamped / 100) * 5);
  const bar = '▓'.repeat(filled) + '░'.repeat(5 - filled);
  const zone = clamped >= 70 ? '🔥OB' : clamped <= 30 ? '🧊OS' : '⚖️';
  return `${bar} ${clamped.toFixed(1)}% ${zone}`;
}

function fmtMoney(n: number | null | undefined, decimals = 2): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '--';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtIntComma(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '--';
  return Math.round(n).toLocaleString('en-US');
}

function deriveSeriesChange(
  current: number | null,
  series: number[] | undefined
): {delta: number | null; pct: number | null} {
  if (current === null || !Array.isArray(series)) {
    return {delta: null, pct: null};
  }
  const valid = series.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (valid.length < 2) return {delta: null, pct: null};
  const base = valid[0];
  const delta = Number((current - base).toFixed(2));
  const pct = base > 0 ? Number((((current - base) / base) * 100).toFixed(2)) : null;
  return {delta, pct};
}

function fmtDeltaBadge(
  delta: number | null | undefined,
  pct: number | null | undefined,
  decimals: number,
  prefix = '',
  suffix = ''
): string {
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta) && delta !== 0;
  const hasPct = typeof pct === 'number' && Number.isFinite(pct) && pct !== 0;
  if (!hasDelta && !hasPct) return '';
  const emoji = getTrendEmoji(delta, pct);
  const parts: string[] = [];
  if (hasDelta) {
    parts.push(`${delta > 0 ? '+' : '-'}${prefix}${Math.abs(delta).toFixed(decimals)}${suffix}`);
  }
  if (hasPct) {
    parts.push(`${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`);
  }
  return `${emoji} ${parts.join(' · ')}`;
}

function computeSeriesForecast(
  prices: number[] | undefined,
  ohlc: OHLCPoint[] | undefined,
  decimals: number,
  sessionName: string
) {
  const validPrices = Array.isArray(prices)
    ? prices.filter((v) => typeof v === 'number' && Number.isFinite(v))
    : [];

  const rsi =
    validPrices.length >= 2
      ? calcRSI(validPrices, Math.min(14, Math.max(2, validPrices.length - 1)))
      : null;
  const fc = validPrices.length >= 3 ? forecastSeries(validPrices) : null;
  const fvg =
    validPrices.length >= 4 ? detectFVG(validPrices, decimals, ohlc) : null;

  let forecastLabel = '⚖️ ដើរទន្ទឹម';
  let forecastConf = 50;
  let trend: 'UP' | 'DOWN' | 'FLAT' = 'FLAT';

  if (fc && fc.conf > 0) {
    forecastConf = fc.conf;
    trend = fc.trend;
    if (fc.trend === 'UP') {
      forecastLabel = '🟢📈 ព្យាករណ៍ឡើង';
    } else if (fc.trend === 'DOWN') {
      forecastLabel = '🔴📉 ព្យាករណ៍ចុះ';
    } else {
      forecastLabel = '⚖️ ដើរទន្ទឹម';
    }
  } else if (rsi !== null) {
    if (rsi >= 60) {
      forecastLabel = '🟢📈 ព្យាករណ៍ឡើង';
      forecastConf = 60;
      trend = 'UP';
    } else if (rsi <= 40) {
      forecastLabel = '🔴📉 ព្យាករណ៍ចុះ';
      forecastConf = 60;
      trend = 'DOWN';
    }
  }

  let ictLine = `NEUTRAL — គ្មាន FVG (${sessionName})`;
  let ictSig: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  if (fvg && fvg.fvgLow !== null && fvg.fvgHigh !== null) {
    const lowStr = fvg.fvgLow.toFixed(decimals);
    const highStr = fvg.fvgHigh.toFixed(decimals);
    if (fvg.sig === 'BUY') {
      ictSig = 'BUY';
      ictLine = `🟢 BUY · Bullish FVG [${lowStr}–${highStr}] (${sessionName})`;
    } else if (fvg.sig === 'SELL') {
      ictSig = 'SELL';
      ictLine = `🔴 SELL · Bearish FVG [${lowStr}–${highStr}] (${sessionName})`;
    }
  }

  return {
    rsi,
    next: fc?.next ?? null,
    forecastLabel,
    forecastConf,
    trend,
    ictSig,
    ictLine,
  };
}

function getOilForecastLabel(brentChangePct: number | null | undefined): string {
  if (typeof brentChangePct !== 'number' || !Number.isFinite(brentChangePct)) {
    return '⚖️ តម្លៃប្រេងមានស្ថិរភាព';
  }
  if (brentChangePct >= 2.0) {
    return '🚀📈 តម្លៃប្រេងហក់ឡើងខ្លាំង';
  }
  if (brentChangePct >= 0.8) {
    return '🟢📈 តម្លៃប្រេងមានទំនោរឡើង';
  }
  if (brentChangePct <= -2.0) {
    return '💥📉 តម្លៃប្រេងធ្លាក់ចុះខ្លាំង';
  }
  if (brentChangePct <= -0.8) {
    return '🔴📉 តម្លៃប្រេងមានទំនោរចុះ';
  }
  return '⚖️ តម្លៃប្រេងមានស្ថិរភាព';
}

export function partitionReportAssets(updatedAssets?: TelegramAssetKey[]): {
  isPartialUpdate: boolean;
  detailedAssets: TelegramAssetKey[];
  summaryAssets: TelegramAssetKey[];
} {
  const uniqueUpdated = Array.isArray(updatedAssets)
    ? ALL_ASSETS.filter((a) => updatedAssets.includes(a))
    : [];
  const isPartialUpdate =
    uniqueUpdated.length > 0 && uniqueUpdated.length < ALL_ASSETS.length;

  if (!isPartialUpdate) {
    return {
      isPartialUpdate: false,
      detailedAssets: [...ALL_ASSETS],
      summaryAssets: [],
    };
  }

  return {
    isPartialUpdate: true,
    detailedAssets: uniqueUpdated,
    summaryAssets: ALL_ASSETS.filter((a) => !uniqueUpdated.includes(a)),
  };
}

function resolveReportMetrics(input: TelegramReportInput) {
  const nowMs = input.nowMs ?? Date.now();
  const sessionName = getIctSessionLabel(nowMs);
  const timestamp = formatIctReportTimestamp(nowMs);

  const fxSeriesChange = deriveSeriesChange(input.interRate, input.interSeries);
  const interDelta = input.interDelta ?? fxSeriesChange.delta;
  const interPct = input.interChangePct ?? fxSeriesChange.pct;
  const interTrendBadge = fmtDeltaBadge(interDelta, interPct, 2, '', ' ៛');

  const acledaDeltaBadge =
    typeof input.acledaSellDelta === 'number' && input.acledaSellDelta !== 0
      ? fmtDeltaBadge(input.acledaSellDelta, null, 0, '', '៛')
      : '';

  const gap =
    input.interRate !== null && input.acledaSell !== null
      ? input.interRate - input.acledaSell
      : null;

  const fxStats = computeSeriesForecast(
    input.interSeries,
    input.interOhlc,
    0,
    sessionName
  );
  let fxAction = '⚖️ រង់ចាំមើលសិន';
  if (fxStats.ictSig === 'BUY' && fxStats.trend === 'UP') {
    fxAction = '🟢📈 ឱកាសទិញ USD';
  } else if (fxStats.ictSig === 'SELL' && fxStats.trend === 'DOWN') {
    fxAction = '🔴📉 ឱកាសលក់ USD';
  }

  const premium = input.khGoldPremiumPerTael ?? 0;
  const taelPrice =
    input.goldOz !== null ? (input.goldOz / 31.1035) * 37.5 + premium : null;
  const chiPrice = taelPrice !== null ? taelPrice / 10 : null;

  const goldSeriesChange = deriveSeriesChange(input.goldOz, input.goldSeries);
  const goldDelta = input.goldDelta ?? goldSeriesChange.delta;
  const goldPct = input.goldChangePct ?? goldSeriesChange.pct;
  const goldTrendBadge = fmtDeltaBadge(goldDelta, goldPct, 2, '$', '');

  const goldStats = computeSeriesForecast(
    input.goldSeries,
    input.goldOhlc,
    2,
    sessionName
  );
  const goldPlanLabel =
    goldStats.ictSig === 'BUY' && goldStats.trend === 'UP'
      ? '🟢📈 ផែនការទិញ'
      : goldStats.ictSig === 'SELL' && goldStats.trend === 'DOWN'
        ? '🔴📉 ផែនការលក់'
        : '⚖️ ដើរទន្ទឹម';

  const brentTrendBadge = fmtDeltaBadge(
    input.brentDelta ?? null,
    input.brentChangePct ?? null,
    2,
    '$',
    ''
  );
  const wtiTrendBadge = fmtDeltaBadge(input.wtiDelta ?? null, null, 2, '$', '');

  const filterKeyKhmerNews = (region: 'CAMBODIA' | 'GLOBAL'): TelegramNewsEntry[] => {
    const seen = new Set<string>();
    const out: TelegramNewsEntry[] = [];
    for (const n of input.newsItems || []) {
      if (n.region !== region || !n.title.trim()) continue;
      if (!hasKhmerLetters(n.title) || !isMarketRelevantNews(n.title)) continue;
      const summary = summarizeKhmerNewsBullet(n.title, 115);
      if (!summary || !hasKhmerLetters(summary)) continue;
      const key = summary.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({region, title: summary});
      if (out.length >= 2) break;
    }
    return out;
  };
  const khNews = filterKeyKhmerNews('CAMBODIA');
  const globalNews = filterKeyKhmerNews('GLOBAL');
  const orderedNews = [...khNews, ...globalNews];

  const partition = partitionReportAssets(input.updatedAssets);

  return {
    sessionName,
    timestamp,
    interDelta,
    interPct,
    interTrendBadge,
    acledaDeltaBadge,
    gap,
    fxStats,
    fxAction,
    taelPrice,
    chiPrice,
    goldDelta,
    goldPct,
    goldTrendBadge,
    goldStats,
    goldPlanLabel,
    brentTrendBadge,
    wtiTrendBadge,
    orderedNews,
    ...partition,
  };
}

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME';

function computeRiskAssessment(params: {
  rsi: number | null;
  absPct: number | null;
  extremePct: number;
  highPct: number;
  mediumPct: number;
  overboughtReason?: string;
}): {level: RiskLevel; label: string; note: string} {
  const rsi = typeof params.rsi === 'number' && Number.isFinite(params.rsi) ? params.rsi : null;
  const pct = typeof params.absPct === 'number' && Number.isFinite(params.absPct) ? Math.abs(params.absPct) : null;

  if ((pct !== null && pct >= params.extremePct) || (rsi !== null && (rsi >= 80 || rsi <= 20))) {
    return {
      level: 'EXTREME',
      label: '🔴 ខ្ពស់ខ្លាំង',
      note:
        rsi !== null && rsi >= 80
          ? 'RSI តំបន់ទិញជ្រុលខ្លាំង (OB) — ប្រយ័ត្នការធ្លាក់កែតម្រូវ'
          : rsi !== null && rsi <= 20
            ? 'RSI តំបន់លក់ជ្រុលខ្លាំង (OS) — ប្រយ័ត្នការស្ទុះងើបវិញ'
            : `ប្រែប្រួលខ្លាំង (${pct!.toFixed(2)}%)`,
    };
  }
  if ((pct !== null && pct >= params.highPct) || (rsi !== null && (rsi >= 70 || rsi <= 30))) {
    return {
      level: 'HIGH',
      label: '🟠 ខ្ពស់',
      note:
        rsi !== null && rsi >= 70
          ? 'RSI ជិត/លើសតំបន់ទិញជ្រុល (≥70)'
          : rsi !== null && rsi <= 30
            ? 'RSI ជិត/ក្រោមតំបន់លក់ជ្រុល (≤30)'
            : `ប្រែប្រួលធំ (${pct!.toFixed(2)}%)`,
    };
  }
  if ((pct !== null && pct >= params.mediumPct) || (rsi !== null && (rsi >= 62 || rsi <= 38))) {
    return {
      level: 'MEDIUM',
      label: '🟡 មធ្យម',
      note: params.overboughtReason || 'ទីផ្សារមានចលនាមធ្យម — គួររង់ចាំការបញ្ជាក់',
    };
  }
  return {
    level: 'LOW',
    label: '🟢 ទាប',
    note: 'ទីផ្សារមានស្ថិរភាព',
  };
}

/**
 * Structured real-time technical & risk analysis snapshot per asset
 * (pure math from live series — zero AI quota, zero synthetic values).
 */
export function buildAssetAnalysisSnapshot(input: {
  acledaBuy?: number | null;
  acledaSell: number | null;
  acledaSellDelta?: number | null;
  interRate: number | null;
  interSeries?: number[];
  interOhlc?: OHLCPoint[];
  goldOz: number | null;
  goldDelta?: number | null;
  goldChangePct?: number | null;
  goldSeries?: number[];
  goldOhlc?: OHLCPoint[];
  brentChangePct?: number | null;
  khGasoline?: number | null;
  khDiesel?: number | null;
  khFuelAsOf?: string | null;
  nowMs?: number;
}) {
  const nowMs = input.nowMs ?? Date.now();
  const session = getIctSessionLabel(nowMs);

  const fxChange = deriveSeriesChange(input.interRate, input.interSeries);
  const fxStats = computeSeriesForecast(input.interSeries, input.interOhlc, 0, session);
  const acBuy = typeof input.acledaBuy === 'number' && Number.isFinite(input.acledaBuy) ? input.acledaBuy : null;
  const acSell = typeof input.acledaSell === 'number' && Number.isFinite(input.acledaSell) ? input.acledaSell : null;
  const acledaSpread = acBuy !== null && acSell !== null ? Number((acSell - acBuy).toFixed(0)) : null;
  const fxGap =
    input.interRate !== null && acSell !== null
      ? Number((input.interRate - acSell).toFixed(2))
      : null;
  const acBuyVsInter =
    acBuy !== null && input.interRate !== null
      ? Number((acBuy - input.interRate).toFixed(2))
      : null;

  let acledaNote = 'មិនទាន់មានអត្រា ACLEDA ផ្ទាល់';
  if (acBuy !== null && acSell !== null) {
    const parts: string[] = [
      `ទិញ ${fmtIntComma(acBuy)} / លក់ ${fmtIntComma(acSell)}៛ (គម្លាតទិញ-លក់ ${acledaSpread}៛)`,
    ];
    if (typeof input.acledaSellDelta === 'number' && input.acledaSellDelta !== 0) {
      parts.push(
        `ប្រែប្រួល ${input.acledaSellDelta > 0 ? '+' : ''}${input.acledaSellDelta}៛`
      );
    }
    if (acBuyVsInter !== null) {
      if (acBuyVsInter >= 8) {
        parts.push(`ACLEDA ទិញខ្ពស់ជាង Forex +${acBuyVsInter.toFixed(1)}៛ (ចំណេញប្តូរ USD→KHR)`);
      } else if (fxGap !== null && fxGap <= -25) {
        parts.push(`ACLEDA លក់ខ្ពស់ជាង Forex ${Math.abs(fxGap).toFixed(1)}៛ (ថ្លៃបន្តិចបើទិញ USD)`);
      } else if (fxGap !== null) {
        parts.push(`ខុសពី Forex ${fxGap >= 0 ? '+' : ''}${fxGap.toFixed(1)}៛ (សមរម្យ)`);
      }
    }
    acledaNote = parts.join(' · ');
  }

  const fxAction =
    fxStats.ictSig === 'BUY' && fxStats.trend === 'UP'
      ? '🟢📈 ឱកាសទិញ USD'
      : fxStats.ictSig === 'SELL' && fxStats.trend === 'DOWN'
        ? '🔴📉 ឱកាសលក់ USD'
        : '⚖️ រង់ចាំមើលសិន';
  const fxRisk = computeRiskAssessment({
    rsi: fxStats.rsi,
    absPct: fxChange.pct,
    extremePct: 1.5,
    highPct: 0.8,
    mediumPct: 0.35,
  });

  const goldChange = deriveSeriesChange(input.goldOz, input.goldSeries);
  const goldPct = input.goldChangePct ?? goldChange.pct;
  const goldStats = computeSeriesForecast(input.goldSeries, input.goldOhlc, 2, session);
  const goldPlanLabel =
    goldStats.ictSig === 'BUY' && goldStats.trend === 'UP'
      ? '🟢📈 ផែនការទិញ'
      : goldStats.ictSig === 'SELL' && goldStats.trend === 'DOWN'
        ? '🔴📉 ផែនការលក់'
        : '⚖️ ដើរទន្ទឹម';
  const goldRisk = computeRiskAssessment({
    rsi: goldStats.rsi,
    absPct: goldPct,
    extremePct: 2.0,
    highPct: 1.0,
    mediumPct: 0.4,
  });

  const brentPct =
    typeof input.brentChangePct === 'number' && Number.isFinite(input.brentChangePct)
      ? input.brentChangePct
      : null;
  const khEa92 =
    typeof input.khGasoline === 'number' && Number.isFinite(input.khGasoline)
      ? input.khGasoline
      : null;
  const khDie =
    typeof input.khDiesel === 'number' && Number.isFinite(input.khDiesel)
      ? input.khDiesel
      : null;
  const dieselSpread =
    khEa92 !== null && khDie !== null ? Number((khDie - khEa92).toFixed(0)) : null;

  let domesticNote = 'មិនទាន់មានតម្លៃប្រេង MoC ផ្ទាល់';
  if (khEa92 !== null && khDie !== null) {
    const spreadTxt =
      dieselSpread !== null && dieselSpread !== 0
        ? dieselSpread > 0
          ? `ម៉ាស៊ូតថ្លៃជាងសាំង +${fmtIntComma(dieselSpread)}៛/L`
          : `សាំងថ្លៃជាងម៉ាស៊ូត +${fmtIntComma(Math.abs(dieselSpread))}៛/L`
        : 'សាំង និងម៉ាស៊ូតស្មើគ្នា';
    const outlook =
      brentPct !== null
        ? brentPct <= -1.5
          ? 'Brent ធ្លាក់ចុះ → ជុំបន្ទាប់ MoC (1/11/21) អាចចុះស្រាល ឬរក្សាថេរ'
          : brentPct >= 1.5
            ? 'Brent កើនឡើង → ជុំបន្ទាប់ MoC (1/11/21) មានសម្ពាធឡើងថ្លៃ'
            : 'Brent មានស្ថិរភាព → ជុំបន្ទាប់ MoC ទំនងរក្សាថេរ'
        : 'តាមដាន Brent និងអត្រា USD/KHR មុនថ្ងៃប្រកាស MoC';
    const fxImpact =
      acSell !== null ? ` · USD/KHR ${fmtIntComma(acSell)}៛` : '';
    domesticNote = `EA92 ${fmtIntComma(khEa92)}៛ · ម៉ាស៊ូត ${fmtIntComma(khDie)}៛ (${spreadTxt}${fxImpact}) — ${outlook}`;
  }

  const fuelRisk = computeRiskAssessment({
    rsi: null,
    absPct: brentPct,
    extremePct: 3.0,
    highPct: 1.5,
    mediumPct: 0.6,
    overboughtReason: 'ប្រេងពិភពលោកប្រែប្រួល — តាមដានសេចក្តីប្រកាស MoC ជុំបន្ទាប់',
  });

  return {
    session,
    forex: {
      acledaBuy: acBuy,
      acledaSell: acSell,
      acledaSpread,
      acledaNote,
      gap: fxGap,
      changePct: fxChange.pct,
      rsi: fxStats.rsi !== null ? Number(fxStats.rsi.toFixed(1)) : null,
      rsiBar: buildRsiBar(fxStats.rsi),
      forecastLabel: fxStats.forecastLabel,
      forecastConf: fxStats.forecastConf,
      trend: fxStats.trend,
      targetRate: fxStats.next !== null ? Number(fxStats.next.toFixed(2)) : null,
      ictSig: fxStats.ictSig,
      ictLine: fxStats.ictLine,
      action: fxAction,
      riskLevel: fxRisk.level,
      riskLabel: fxRisk.label,
      riskNote: fxRisk.note,
    },
    gold: {
      changePct: goldPct !== null ? Number(goldPct.toFixed(2)) : null,
      delta: input.goldDelta ?? goldChange.delta,
      rsi: goldStats.rsi !== null ? Number(goldStats.rsi.toFixed(1)) : null,
      rsiBar: buildRsiBar(goldStats.rsi),
      forecastLabel: goldStats.forecastLabel,
      forecastConf: goldStats.forecastConf,
      trend: goldStats.trend,
      targetPrice: goldStats.next !== null ? Number(goldStats.next.toFixed(2)) : null,
      ictSig: goldStats.ictSig,
      ictLine: goldStats.ictLine,
      planLabel: goldPlanLabel,
      riskLevel: goldRisk.level,
      riskLabel: goldRisk.label,
      riskNote: goldRisk.note,
    },
    fuel: {
      khGasoline: khEa92,
      khDiesel: khDie,
      dieselSpread,
      domesticNote,
      brentChangePct: brentPct !== null ? Number(brentPct.toFixed(2)) : null,
      forecastLabel: getOilForecastLabel(brentPct),
      riskLevel: fuelRisk.level,
      riskLabel: fuelRisk.label,
      riskNote:
        fuelRisk.level === 'EXTREME' || fuelRisk.level === 'HIGH'
          ? 'ប្រេងពិភពលោកប្រែប្រួលខ្លាំង — អាចប៉ះពាល់តម្លៃ MoC ជុំបន្ទាប់'
          : fuelRisk.note,
    },
  };
}

/**
 * Exact box-card plain text format:
 * - Updated asset(s) appear at the TOP as full detailed card(s)
 * - Remaining unchanged asset(s) appear BELOW inside one compact summary card
 * - Full reports show all 3 detailed cards
 */
export function buildTelegramReportV10(input: TelegramReportInput): string {
  const m = resolveReportMetrics(input);

  const acledaStr =
    input.acledaBuy !== null && input.acledaSell !== null
      ? `ទិញ ${fmtIntComma(input.acledaBuy)} | លក់ ${fmtIntComma(input.acledaSell)} KHR${m.acledaDeltaBadge ? `  ${m.acledaDeltaBadge}` : ''}`
      : '--';
  const hasMarketRate = input.marketBuy !== null && input.marketSell !== null;
  const marketStr = hasMarketRate
    ? `ទិញ ${fmtIntComma(input.marketBuy)} | លក់ ${fmtIntComma(input.marketSell)} KHR`
    : '';
  const interStr =
    input.interRate !== null
      ? `${fmtMoney(input.interRate, 2)} KHR${m.gap !== null ? ` (គម្លាត: ${m.gap >= 0 ? '+' : ''}${m.gap.toFixed(2)}៛)` : ''}${m.interTrendBadge ? `  ${m.interTrendBadge}` : ''}`
      : '--';

  const khGasStr =
    input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)} ៛/L` : '--';
  const khDieStr =
    input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)} ៛/L` : '--';
  const brentPctShort =
    typeof input.brentChangePct === 'number' && Number.isFinite(input.brentChangePct)
      ? ` (${getTrendEmoji(null, input.brentChangePct)} ${input.brentChangePct >= 0 ? '+' : ''}${input.brentChangePct.toFixed(2)}%)`
      : '';
  const brentStr =
    input.brentOil !== null ? `$${fmtMoney(input.brentOil, 2)}${brentPctShort}` : '--';
  const wtiStr =
    input.wtiOil !== null
      ? `$${fmtMoney(input.wtiOil, 2)}${m.wtiTrendBadge ? ` (${m.wtiTrendBadge})` : ''}`
      : '--';

  const updatedTag = m.isPartialUpdate ? '  ✨ [អាប់ដេតថ្មី]' : '';
  const shortNow = formatIctShortDisplay(input.nowMs);
  const acledaTimeStr = formatAcledaDisplay(input.acledaAsOf, shortNow);
  const interTimeStr = input.interRateUpdatedAt || shortNow;
  const interSrcStr = input.interRateSource || 'Yahoo Finance KHR=X';
  const goldTimeStr = input.goldUpdatedAt || shortNow;
  const goldSrcStr = shortGoldSourceLabel(input.goldSource);
  const mocTimeStr = formatMocPeriodDisplay(input.khFuelAsOf);
  const mocSrcStr = input.khFuelSource || 'ក្រសួងពាណិជ្ជកម្ម (MOC)';
  const oilGlobalTimeStr = input.oilGlobalUpdatedAt || shortNow;
  const oilGlobalSrcStr = input.oilGlobalSource || 'Yahoo Finance BZ=F / CL=F';
  const riskSnap = buildAssetAnalysisSnapshot({
    acledaBuy: input.acledaBuy,
    acledaSell: input.acledaSell,
    acledaSellDelta: input.acledaSellDelta,
    interRate: input.interRate,
    interSeries: input.interSeries,
    interOhlc: input.interOhlc,
    goldOz: input.goldOz,
    goldDelta: m.goldDelta,
    goldChangePct: m.goldPct,
    goldSeries: input.goldSeries,
    goldOhlc: input.goldOhlc,
    brentChangePct: input.brentChangePct,
    khGasoline: input.khGasoline,
    khDiesel: input.khDiesel,
    khFuelAsOf: input.khFuelAsOf,
    nowMs: input.nowMs,
  });
  const hy = input.hybridAi || null;
  const ea95Text =
    input.ea95Verified && typeof input.khGasolineSuper === 'number'
      ? `${fmtIntComma(input.khGasolineSuper)} ៛/L`
      : 'មិនមានក្នុងសេចក្តីប្រកាស MoC';

  const buildDetailedPlainCard = (asset: TelegramAssetKey): string[] => {
    if (asset === 'forex') {
      const fxLines = [
        `┏━━ 💵 អត្រាប្តូរប្រាក់ USD/KHR${updatedTag}`,
        `┃ 🏦 ACLEDA BANK : ${acledaStr}`,
        `┃    🕒 ${acledaTimeStr} · ធនាគារ ACLEDA`,
      ];
      if (hasMarketRate) {
        fxLines.push(`┃ 🏪 ផ្សារក្រៅផ្លូវការ : ${marketStr}`);
      }
      fxLines.push(
        `┃ 🌍 Forex អន្តរជាតិ : ${interStr}`,
        `┃    🕒 ${interTimeStr} · ${interSrcStr}`,
        `┃ 🏦 វិភាគ ACLEDA : ${riskSnap.forex.acledaNote}`,
        `┃ 🔮 Math ព្យាករណ៍ : ${m.fxStats.forecastLabel} (${m.fxStats.forecastConf}%)`,
        `┃ ⚠️ Math ហានិភ័យ : ${riskSnap.forex.riskLabel} — ${riskSnap.forex.riskNote}`,
        `┃ 📶 RSI : ${buildRsiBar(m.fxStats.rsi)}`,
        `┃ 🧠 ICT : ${m.fxStats.ictLine}`
      );
      if (hy?.fx && !input.aiFreshlyUpdated) {
        fxLines.push(
          `┃ 🤖 AI (${hy.fx.at}) : ${hy.fx.bias} · គោលដៅ ${sanitizePureKhmer(hy.fx.targetRange)} · Risk ${hy.fx.riskScore}/10`
        );
        if (hy.fx.rationaleKm) fxLines.push(`┃    ↳ ${sanitizePureKhmer(hy.fx.rationaleKm)}`);
      }
      fxLines.push(`┗━━ 📢 ណែនាំ : ${m.fxAction}`);
      return fxLines;
    }
    if (asset === 'gold') {
      const goldLines = [
        `┏━━ 🥇 តម្លៃមាស & ICT XAU/USD${updatedTag}`,
        `┃ 💰 អន្តរជាតិ : ${input.goldOz !== null ? `$${fmtMoney(input.goldOz, 2)} / oz` : '--'}${m.goldTrendBadge ? `  ${m.goldTrendBadge}` : ''}`,
        `┃ 🏆 តម្លៃខ្មែរ : ${m.taelPrice !== null ? `$${fmtMoney(m.taelPrice, 2)} / តម្លឹង` : '--'} | ${m.chiPrice !== null ? `$${fmtMoney(m.chiPrice, 2)} / ជី` : '--'}`,
        `┃    🕒 មាសអាប់ដេតចុងក្រោយ : ${goldTimeStr} · ${goldSrcStr}`,
        `┃ 🔮 Math ព្យាករណ៍ : ${m.goldStats.forecastLabel} (${m.goldStats.forecastConf}%)`,
        `┃ ⚠️ Math ហានិភ័យ : ${riskSnap.gold.riskLabel} — ${riskSnap.gold.riskNote}`,
        `┃ 📶 RSI : ${buildRsiBar(m.goldStats.rsi)}`,
        `┃ 🧠 ICT : ${m.goldStats.ictLine}`,
      ];
      if (hy?.gold && !input.aiFreshlyUpdated) {
        goldLines.push(
          `┃ 🤖 AI (${hy.gold.at}) : ${hy.gold.bias} · គោលដៅ ${sanitizePureKhmer(hy.gold.targetRange)} · Risk ${hy.gold.riskScore}/10`
        );
        if (hy.gold.rationaleKm) goldLines.push(`┃    ↳ ${sanitizePureKhmer(hy.gold.rationaleKm)}`);
      }
      goldLines.push(
        `┗━━ 👉 ផែនការ : ${m.goldPlanLabel}${m.goldStats.next !== null ? ` (ប៉ាន់ស្មាន: $${m.goldStats.next.toFixed(2)})` : ''}`
      );
      return goldLines;
    }
    const fuelLines = [
      `┏━━ ⛽ តម្លៃសាំង & ម៉ាស៊ូត${updatedTag}`,
      `┃ 🏢 ស្ថានីយ : TotalEnergies · Caltex · Tela (ពិដាន MoC)`,
      `┃ 🟢 សាំង EA92 : ${khGasStr}`,
      `┃ 🔵 សាំង EA95 : ${ea95Text}`,
      `┃ 🟡 ម៉ាស៊ូត : ${khDieStr}`,
      `┃    🕒 ប្រេងអាប់ដេតចុងក្រោយ : ${mocTimeStr || 'មិនទាន់មានកាលបរិច្ឆេទ'} · ${mocSrcStr}`,
      `┃ 🛢️ អន្តរជាតិ : Brent ${brentStr} | WTI ${wtiStr}`,
      `┃    🕒 ប្រេងពិភពលោកអាប់ដេត : ${oilGlobalTimeStr} · ${oilGlobalSrcStr}`,
      `┃ 🇰🇭 វិភាគក្នុងស្រុក : ${riskSnap.fuel.domesticNote}`,
      `┃ 🔮 Math ព្យាករណ៍ : ${getOilForecastLabel(input.brentChangePct)}`,
      `┃ ⚠️ Math ហានិភ័យ : ${riskSnap.fuel.riskLabel} — ${riskSnap.fuel.riskNote}`,
    ];
    if (hy?.fuel && !input.aiFreshlyUpdated) {
      fuelLines.push(
        `┃ 🤖 AI (${hy.fuel.at}) : ${hy.fuel.bias} · ${sanitizePureKhmer(hy.fuel.targetRange)} · Risk ${hy.fuel.riskScore}/10`
      );
      if (hy.fuelNextRoundKm) fuelLines.push(`┃    ↳ ${sanitizePureKhmer(hy.fuelNextRoundKm)}`);
    }
    if (input.mocAnnouncementUrl) {
      fuelLines.push(`┗━━ 🔗 ${input.mocAnnouncementUrl}`);
    } else {
      fuelLines.push(`┗━━━━━━━━━━━━━━━━━━━━`);
    }
    return fuelLines;
  };

  const buildSummaryPlainLine = (asset: TelegramAssetKey): string[] => {
    if (asset === 'forex') {
      const ac =
        input.acledaBuy !== null && input.acledaSell !== null
          ? `${fmtIntComma(input.acledaBuy)}/${fmtIntComma(input.acledaSell)}`
          : '--';
      const inter =
        input.interRate !== null ? `${fmtMoney(input.interRate, 2)}៛` : '--';
      return [
        `💵 USD/KHR : ACLEDA ${ac} | Forex ${inter} (${riskSnap.forex.riskLabel})`,
        `   🕒 ${interTimeStr} · ${interSrcStr}`,
      ];
    }
    if (asset === 'gold') {
      const oz = input.goldOz !== null ? `$${fmtMoney(input.goldOz, 2)}/oz` : '--';
      const tael = m.taelPrice !== null ? `$${fmtMoney(m.taelPrice, 2)}/តម្លឹង` : '--';
      return [
        `🥇 មាស : ${oz} | ${tael} (${m.goldPlanLabel} · ${riskSnap.gold.riskLabel})`,
        `   🕒 ${goldTimeStr} · ${goldSrcStr}`,
      ];
    }
    const g = input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)}៛` : '--';
    const d = input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)}៛` : '--';
    const b =
      input.brentOil !== null
        ? `$${fmtMoney(input.brentOil, 2)}${typeof input.brentChangePct === 'number' && Number.isFinite(input.brentChangePct) ? ` (${input.brentChangePct >= 0 ? '+' : ''}${input.brentChangePct.toFixed(2)}%)` : ''}`
        : '--';
    return [
      `⛽ ប្រេង MoC : EA92 ${g} | ម៉ាស៊ូត ${d} | Brent ${b}`,
      `   🕒 ${mocTimeStr || '--'} · ${mocSrcStr}`,
    ];
  };

  const lines: string[] = [];
  if (input.urgency === 'EXTREME') {
    lines.push(
      '🚨🔥 ប្រកាសអាសន្ន! ទីផ្សារប្រែប្រួលខ្លាំង',
      `⚡ ${input.volatilityBadge || 'សូមប្រុងប្រយ័ត្នខ្ពស់ និងគ្រប់គ្រង Stop-Loss / Risk!'}`,
      PLAIN_DIVIDER
    );
  } else if (input.urgency === 'HIGH') {
    lines.push('⚠️ ការជូនដំណឹងទីផ្សារប្រែប្រួល', PLAIN_DIVIDER);
  }

  lines.push(`📊 របាយការណ៍សេដ្ឋកិច្ច & ICT V10.5  ·  ${m.sessionName}`);
  const assetShortKm: Record<TelegramAssetKey, string> = {
    forex: '💵 អត្រា',
    gold: '🥇 មាស',
    fuel: '⛽ ប្រេង',
  };
  if (m.detailedAssets.length > 0 && m.summaryAssets.length > 0) {
    lines.push(
      `✅ អាប់ដេត : ${m.detailedAssets.map((a) => assetShortKm[a]).join(' · ')}`,
      `⏭ មិនប្តូរ : ${m.summaryAssets.map((a) => assetShortKm[a]).join(' · ')}`
    );
  } else {
    lines.push('📌 របាយការណ៍ពេញលេញ : 💵 អត្រា · 🥇 មាស · ⛽ ប្រេង');
  }
  if (input.triggerNote && input.triggerNote.trim()) {
    lines.push(`🔔 ${input.triggerNote.trim()}`);
  }
  if (input.specialReasons && input.specialReasons.length > 0) {
    lines.push(`⚡ ${input.specialReasons.join(' · ')}`);
  }
  if (hy?.signalPaused && hy.pauseReasonKm) {
    lines.push(`🛑 AI Risk Filter : ${sanitizePureKhmer(hy.pauseReasonKm)}`);
  }

  // 1. Detailed card(s) — updated assets appear FIRST at the very top
  for (const asset of m.detailedAssets) {
    lines.push('', ...buildDetailedPlainCard(asset));
  }

  // 2. Single compact summary card for any non-updated asset(s)
  if (m.summaryAssets.length > 0) {
    lines.push('', '┏━━ 📋 ទិន្នន័យផ្សេងទៀត (មិនទាន់អាប់ដេត)');
    m.summaryAssets.forEach((asset, idx) => {
      const subLines = buildSummaryPlainLine(asset);
      const isLastAsset = idx === m.summaryAssets.length - 1;
      subLines.forEach((sl, sIdx) => {
        const isVeryLast = isLastAsset && sIdx === subLines.length - 1;
        lines.push(`${isVeryLast ? '┗━━' : '┃'} ${sl}`);
      });
    });
  }

  if (input.aiFreshlyUpdated && hy) {
    const pushAiSection = (
      label: string,
      fc: NonNullable<typeof hy.gold> | null | undefined,
      extraKm?: string
    ) => {
      if (!fc) return;
      const range = sanitizePureKhmer(fc.targetRange);
      const sup = sanitizePureKhmer(fc.keySupport);
      const res = sanitizePureKhmer(fc.keyResistance);
      const rat = sanitizePureKhmer(fc.rationaleKm);
      lines.push(`┃ ${label} : ${fc.bias} · គោលដៅ ${range} · Risk ${fc.riskScore}/10`);
      if (sup && sup !== '--' && res && res !== '--') {
        lines.push(`┃    📍 Support ${sup} | Resistance ${res}`);
      }
      if (rat) lines.push(`┃    ↳ ${rat}`);
      if (extraKm) {
        const cleanExtra = sanitizePureKhmer(extraKm);
        if (cleanExtra && cleanExtra !== rat) {
          lines.push(`┃    ↳ ជុំបន្ទាប់ MoC : ${cleanExtra}`);
        }
      }
    };

    const hasPerAssetAi = Boolean(hy.gold || hy.fx || hy.fuel);
    if (hasPerAssetAi) {
      lines.push(
        '',
        `┏━━ 🤖 វិភាគស៊ីជម្រៅ AI — ដាច់ដោយឡែក${hy.overallRiskScore !== null ? ` (ហានិភ័យរួម ${hy.overallRiskScore}/10)` : ''}`
      );
      pushAiSection('🥇 មាស (XAU/USD)', hy.gold);
      pushAiSection('💵 អត្រា (USD/KHR)', hy.fx);
      pushAiSection('⛽ ប្រេង (Brent/WTI & MoC)', hy.fuel, hy.fuelNextRoundKm);
      lines.push(
        hy.actionKm
          ? `┗━━ 🎯 អនុសាសន៍រួម AI : ${sanitizePureKhmer(hy.actionKm)}`
          : '┗━━━━━━━━━━━━━━━━━━━━'
      );
    } else if (hy.summaryKm) {
      lines.push(
        '',
        `┏━━ 🤖 វិភាគស៊ីជម្រៅ AI (Gemini${hy.overallRiskScore !== null ? ` · ហានិភ័យរួម ${hy.overallRiskScore}/10` : ''})`,
        `┃ ${sanitizePureKhmer(hy.summaryKm)}`,
        hy.actionKm
          ? `┗━━ 🎯 អនុសាសន៍រួម AI : ${sanitizePureKhmer(hy.actionKm)}`
          : '┗━━━━━━━━━━━━━━━━━━━━'
      );
    }
  }

  lines.push('');
  if (m.orderedNews.length > 0) {
    lines.push('📰 ព័ត៌មានសំខាន់ៗជះឥទ្ធិពលទីផ្សារ (សង្ខេបខ្លី)');
    for (const item of m.orderedNews) {
      const flag = item.region === 'CAMBODIA' ? '🇰🇭' : '🌍';
      lines.push(`• ${flag} ${item.title.trim()}`);
    }
    lines.push('');
  } else {
    lines.push('📰 ព័ត៌មានសំខាន់ៗជះឥទ្ធិពលទីផ្សារ : មិនមានព័ត៌មានធំថ្មីទេ', '');
  }

  if (hy) {
    lines.push(
      `🤖 AI ថ្ងៃនេះ : FX ${hy.fxCount}/${hy.fxLimit} · មាស ${hy.goldCount}/${hy.goldLimit} · ប្រេង ${hy.fuelCount}/${hy.fuelLimit}`
    );
  }
  lines.push(PLAIN_DIVIDER, `📨 ផ្ញើសារនៅ : ${m.timestamp}`);

  return lines.join('\n');
}

/**
 * Rich Telegram MarkdownV2 version matching the exact `┏━━ / ┃ / ┗━━` box-card layout
 * requested by the user (bold titles, monospace numbers, trend emojis, updated-first card).
 */
export function buildTelegramReportV10Markdown(input: TelegramReportInput): string {
  const m = resolveReportMetrics(input);

  const acledaStr =
    input.acledaBuy !== null && input.acledaSell !== null
      ? `ទិញ ${mdCode(fmtIntComma(input.acledaBuy))} \\| លក់ ${mdCode(fmtIntComma(input.acledaSell))} KHR${m.acledaDeltaBadge ? `  ${escapeMdV2(m.acledaDeltaBadge)}` : ''}`
      : mdCode('--');
  const hasMarketRate = input.marketBuy !== null && input.marketSell !== null;
  const marketStr = hasMarketRate
    ? `ទិញ ${mdCode(fmtIntComma(input.marketBuy))} \\| លក់ ${mdCode(fmtIntComma(input.marketSell))} KHR`
    : '';
  const gapText =
    m.gap !== null ? ` \\(គម្លាត: ${escapeMdV2(`${m.gap >= 0 ? '+' : ''}${m.gap.toFixed(2)}៛`)}\\)` : '';
  const interStr =
    input.interRate !== null
      ? `${mdCode(`${fmtMoney(input.interRate, 2)} KHR`)}${gapText}${m.interTrendBadge ? `  ${escapeMdV2(m.interTrendBadge)}` : ''}`
      : mdCode('--');

  const khGasStr =
    input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)} ៛/L` : '--';
  const khDieStr =
    input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)} ៛/L` : '--';
  const brentPctShort =
    typeof input.brentChangePct === 'number' && Number.isFinite(input.brentChangePct)
      ? ` \\(${escapeMdV2(`${getTrendEmoji(null, input.brentChangePct)} ${input.brentChangePct >= 0 ? '+' : ''}${input.brentChangePct.toFixed(2)}%`)}\\)`
      : '';
  const brentStr =
    input.brentOil !== null
      ? `${mdCode(`$${fmtMoney(input.brentOil, 2)}`)}${brentPctShort}`
      : mdCode('--');
  const wtiStr =
    input.wtiOil !== null
      ? `${mdCode(`$${fmtMoney(input.wtiOil, 2)}`)}${m.wtiTrendBadge ? ` \\(${escapeMdV2(m.wtiTrendBadge)}\\)` : ''}`
      : mdCode('--');

  const updatedTag = m.isPartialUpdate ? `  ✨ ${mdBold('[អាប់ដេតថ្មី]')}` : '';
  const shortNow = formatIctShortDisplay(input.nowMs);
  const acledaTimeStr = formatAcledaDisplay(input.acledaAsOf, shortNow);
  const interTimeStr = input.interRateUpdatedAt || shortNow;
  const interSrcStr = input.interRateSource || 'Yahoo Finance KHR=X';
  const goldTimeStr = input.goldUpdatedAt || shortNow;
  const goldSrcStr = shortGoldSourceLabel(input.goldSource);
  const mocTimeStr = formatMocPeriodDisplay(input.khFuelAsOf);
  const mocSrcStr = input.khFuelSource || 'ក្រសួងពាណិជ្ជកម្ម (MOC)';
  const oilGlobalTimeStr = input.oilGlobalUpdatedAt || shortNow;
  const oilGlobalSrcStr = input.oilGlobalSource || 'Yahoo Finance BZ=F / CL=F';
  const riskSnap = buildAssetAnalysisSnapshot({
    acledaBuy: input.acledaBuy,
    acledaSell: input.acledaSell,
    acledaSellDelta: input.acledaSellDelta,
    interRate: input.interRate,
    interSeries: input.interSeries,
    interOhlc: input.interOhlc,
    goldOz: input.goldOz,
    goldDelta: m.goldDelta,
    goldChangePct: m.goldPct,
    goldSeries: input.goldSeries,
    goldOhlc: input.goldOhlc,
    brentChangePct: input.brentChangePct,
    khGasoline: input.khGasoline,
    khDiesel: input.khDiesel,
    khFuelAsOf: input.khFuelAsOf,
    nowMs: input.nowMs,
  });
  const hy = input.hybridAi || null;
  const ea95Text =
    input.ea95Verified && typeof input.khGasolineSuper === 'number'
      ? mdCode(`${fmtIntComma(input.khGasolineSuper)} ៛/L`)
      : escapeMdV2('មិនមានក្នុងសេចក្តីប្រកាស MoC');

  const buildDetailedMdCard = (asset: TelegramAssetKey): string[] => {
    if (asset === 'forex') {
      const fxLines = [
        `┏━━ 💵 ${mdBold('អត្រាប្តូរប្រាក់ USD/KHR')}${updatedTag}`,
        `┃ 🏦 ${mdBold('ACLEDA BANK')} : ${acledaStr}`,
        `┃    🕒 ${escapeMdV2(`${acledaTimeStr} · ធនាគារ ACLEDA`)}`,
      ];
      if (hasMarketRate) {
        fxLines.push(`┃ 🏪 ${mdBold('ផ្សារក្រៅផ្លូវការ')} : ${marketStr}`);
      }
      fxLines.push(
        `┃ 🌍 ${mdBold('Forex អន្តរជាតិ')} : ${interStr}`,
        `┃    🕒 ${escapeMdV2(`${interTimeStr} · ${interSrcStr}`)}`,
        `┃ 🏦 ${mdBold('វិភាគ ACLEDA')} : ${escapeMdV2(riskSnap.forex.acledaNote)}`,
        `┃ 🔮 Math ព្យាករណ៍ : ${mdBold(m.fxStats.forecastLabel)} \\(${escapeMdV2(`${m.fxStats.forecastConf}%`)}\\)`,
        `┃ ⚠️ Math ហានិភ័យ : ${mdBold(riskSnap.forex.riskLabel)} — ${escapeMdV2(riskSnap.forex.riskNote)}`,
        `┃ 📶 RSI : ${mdCode(buildRsiBar(m.fxStats.rsi))}`,
        `┃ 🧠 ICT : ${escapeMdV2(m.fxStats.ictLine)}`
      );
      if (hy?.fx && !input.aiFreshlyUpdated) {
        fxLines.push(
          `┃ 🤖 AI \\(${escapeMdV2(hy.fx.at)}\\) : ${mdBold(hy.fx.bias)} · ${mdCode(sanitizePureKhmer(hy.fx.targetRange))} · Risk ${mdCode(`${hy.fx.riskScore}/10`)}`
        );
        if (hy.fx.rationaleKm) fxLines.push(`┃    ↳ ${escapeMdV2(sanitizePureKhmer(hy.fx.rationaleKm))}`);
      }
      fxLines.push(`┗━━ 📢 ណែនាំ : ${mdBold(m.fxAction)}`);
      return fxLines;
    }
    if (asset === 'gold') {
      const goldNext =
        m.goldStats.next !== null
          ? ` \\(ប៉ាន់ស្មាន: ${mdCode(`$${m.goldStats.next.toFixed(2)}`)}\\)`
          : '';
      const goldLines = [
        `┏━━ 🥇 ${mdBold('តម្លៃមាស & ICT XAU/USD')}${updatedTag}`,
        `┃ 💰 អន្តរជាតិ : ${input.goldOz !== null ? mdCode(`$${fmtMoney(input.goldOz, 2)} / oz`) : mdCode('--')}${m.goldTrendBadge ? `  ${escapeMdV2(m.goldTrendBadge)}` : ''}`,
        `┃ 🏆 តម្លៃខ្មែរ : ${m.taelPrice !== null ? mdCode(`$${fmtMoney(m.taelPrice, 2)} / តម្លឹង`) : mdCode('--')} \\| ${m.chiPrice !== null ? mdCode(`$${fmtMoney(m.chiPrice, 2)} / ជី`) : mdCode('--')}`,
        `┃    🕒 ${escapeMdV2(`មាសអាប់ដេតចុងក្រោយ : ${goldTimeStr} · ${goldSrcStr}`)}`,
        `┃ 🔮 Math ព្យាករណ៍ : ${mdBold(m.goldStats.forecastLabel)} \\(${escapeMdV2(`${m.goldStats.forecastConf}%`)}\\)`,
        `┃ ⚠️ Math ហានិភ័យ : ${mdBold(riskSnap.gold.riskLabel)} — ${escapeMdV2(riskSnap.gold.riskNote)}`,
        `┃ 📶 RSI : ${mdCode(buildRsiBar(m.goldStats.rsi))}`,
        `┃ 🧠 ICT : ${escapeMdV2(m.goldStats.ictLine)}`,
      ];
      if (hy?.gold && !input.aiFreshlyUpdated) {
        goldLines.push(
          `┃ 🤖 AI \\(${escapeMdV2(hy.gold.at)}\\) : ${mdBold(hy.gold.bias)} · ${mdCode(sanitizePureKhmer(hy.gold.targetRange))} · Risk ${mdCode(`${hy.gold.riskScore}/10`)}`
        );
        if (hy.gold.rationaleKm) goldLines.push(`┃    ↳ ${escapeMdV2(sanitizePureKhmer(hy.gold.rationaleKm))}`);
      }
      goldLines.push(`┗━━ 👉 ផែនការ : ${mdBold(m.goldPlanLabel)}${goldNext}`);
      return goldLines;
    }
    const fuelLines = [
      `┏━━ ⛽ ${mdBold('តម្លៃសាំង & ម៉ាស៊ូត')}${updatedTag}`,
      `┃ 🏢 ស្ថានីយ : ${escapeMdV2('TotalEnergies · Caltex · Tela (ពិដាន MoC)')}`,
      `┃ 🟢 សាំង EA92 : ${mdCode(khGasStr)}`,
      `┃ 🔵 សាំង EA95 : ${ea95Text}`,
      `┃ 🟡 ម៉ាស៊ូត : ${mdCode(khDieStr)}`,
      `┃    🕒 ${escapeMdV2(`ប្រេងអាប់ដេតចុងក្រោយ : ${mocTimeStr || 'មិនទាន់មានកាលបរិច្ឆេទ'} · ${mocSrcStr}`)}`,
      `┃ 🛢️ អន្តរជាតិ : Brent ${brentStr} \\| WTI ${wtiStr}`,
      `┃    🕒 ${escapeMdV2(`ប្រេងពិភពលោកអាប់ដេត : ${oilGlobalTimeStr} · ${oilGlobalSrcStr}`)}`,
      `┃ 🇰🇭 ${mdBold('វិភាគក្នុងស្រុក')} : ${escapeMdV2(riskSnap.fuel.domesticNote)}`,
      `┃ 🔮 Math ព្យាករណ៍ : ${mdBold(getOilForecastLabel(input.brentChangePct))}`,
      `┃ ⚠️ Math ហានិភ័យ : ${mdBold(riskSnap.fuel.riskLabel)} — ${escapeMdV2(riskSnap.fuel.riskNote)}`,
    ];
    if (hy?.fuel && !input.aiFreshlyUpdated) {
      fuelLines.push(
        `┃ 🤖 AI \\(${escapeMdV2(hy.fuel.at)}\\) : ${mdBold(hy.fuel.bias)} · ${mdCode(sanitizePureKhmer(hy.fuel.targetRange))} · Risk ${mdCode(`${hy.fuel.riskScore}/10`)}`
      );
      if (hy.fuelNextRoundKm) fuelLines.push(`┃    ↳ ${escapeMdV2(sanitizePureKhmer(hy.fuelNextRoundKm))}`);
    }
    fuelLines.push(
      input.mocAnnouncementUrl
        ? `┗━━ 🔗 ${escapeMdV2(input.mocAnnouncementUrl)}`
        : escapeMdV2('┗━━━━━━━━━━━━━━━━━━━━')
    );
    return fuelLines;
  };

  const buildSummaryMdLine = (asset: TelegramAssetKey): string[] => {
    if (asset === 'forex') {
      const ac =
        input.acledaBuy !== null && input.acledaSell !== null
          ? `${fmtIntComma(input.acledaBuy)}/${fmtIntComma(input.acledaSell)}`
          : '--';
      const inter =
        input.interRate !== null ? `${fmtMoney(input.interRate, 2)}៛` : '--';
      return [
        `💵 ${mdBold('USD/KHR')} : ACLEDA ${mdCode(ac)} \\| Forex ${mdCode(inter)} \\(${escapeMdV2(riskSnap.forex.riskLabel)}\\)`,
        `   🕒 ${escapeMdV2(`${interTimeStr} · ${interSrcStr}`)}`,
      ];
    }
    if (asset === 'gold') {
      const oz = input.goldOz !== null ? `$${fmtMoney(input.goldOz, 2)}/oz` : '--';
      const tael = m.taelPrice !== null ? `$${fmtMoney(m.taelPrice, 2)}/តម្លឹង` : '--';
      return [
        `🥇 ${mdBold('មាស')} : ${mdCode(oz)} \\| ${mdCode(tael)} \\(${escapeMdV2(`${m.goldPlanLabel} · ${riskSnap.gold.riskLabel}`)}\\)`,
        `   🕒 ${escapeMdV2(`${goldTimeStr} · ${goldSrcStr}`)}`,
      ];
    }
    const g = input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)}៛` : '--';
    const d = input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)}៛` : '--';
    const bPct =
      typeof input.brentChangePct === 'number' && Number.isFinite(input.brentChangePct)
        ? ` (${input.brentChangePct >= 0 ? '+' : ''}${input.brentChangePct.toFixed(2)}%)`
        : '';
    const b =
      input.brentOil !== null ? `$${fmtMoney(input.brentOil, 2)}${bPct}` : '--';
    return [
      `⛽ ${mdBold('ប្រេង MoC')} : EA92 ${mdCode(g)} \\| ម៉ាស៊ូត ${mdCode(d)} \\| Brent ${mdCode(b)}`,
      `   🕒 ${escapeMdV2(`${mocTimeStr || '--'} · ${mocSrcStr}`)}`,
    ];
  };

  const lines: string[] = [];
  if (input.urgency === 'EXTREME') {
    lines.push(
      `🚨🔥 ${mdBold('ប្រកាសអាសន្ន! ទីផ្សារប្រែប្រួលខ្លាំង')}`,
      `⚡ ${mdBold(input.volatilityBadge || 'សូមប្រុងប្រយ័ត្នខ្ពស់ និងគ្រប់គ្រង Stop-Loss / Risk!')}`,
      escapeMdV2(PLAIN_DIVIDER)
    );
  } else if (input.urgency === 'HIGH') {
    lines.push(
      `⚠️ ${mdBold('ការជូនដំណឹងទីផ្សារប្រែប្រួល')}`,
      escapeMdV2(PLAIN_DIVIDER)
    );
  }

  lines.push(
    `📊 ${mdBold('របាយការណ៍សេដ្ឋកិច្ច & ICT V10.5')}  ·  ${mdCode(m.sessionName)}`
  );
  const assetShortKmMd: Record<TelegramAssetKey, string> = {
    forex: '💵 អត្រា',
    gold: '🥇 មាស',
    fuel: '⛽ ប្រេង',
  };
  if (m.detailedAssets.length > 0 && m.summaryAssets.length > 0) {
    lines.push(
      `✅ ${mdBold('អាប់ដេត')} : ${mdBold(m.detailedAssets.map((a) => assetShortKmMd[a]).join(' · '))}`,
      `⏭ ${mdBold('មិនប្តូរ')} : ${escapeMdV2(m.summaryAssets.map((a) => assetShortKmMd[a]).join(' · '))}`
    );
  } else {
    lines.push(
      `📌 ${mdBold('របាយការណ៍ពេញលេញ')} : ${escapeMdV2('💵 អត្រា · 🥇 មាស · ⛽ ប្រេង')}`
    );
  }
  if (input.triggerNote && input.triggerNote.trim()) {
    lines.push(`🔔 ${escapeMdV2(input.triggerNote.trim())}`);
  }
  if (input.specialReasons && input.specialReasons.length > 0) {
    lines.push(`⚡ ${escapeMdV2(input.specialReasons.join(' · '))}`);
  }
  if (hy?.signalPaused && hy.pauseReasonKm) {
    lines.push(`🛑 ${mdBold('AI Risk Filter')} : ${escapeMdV2(sanitizePureKhmer(hy.pauseReasonKm))}`);
  }

  // 1. Updated asset(s) first as full detailed card(s)
  for (const asset of m.detailedAssets) {
    lines.push('', ...buildDetailedMdCard(asset));
  }

  // 2. Remaining non-updated asset(s) in one compact summary card below
  if (m.summaryAssets.length > 0) {
    lines.push('', `┏━━ 📋 ${mdBold('ទិន្នន័យផ្សេងទៀត (មិនទាន់អាប់ដេត)')}`);
    m.summaryAssets.forEach((asset, idx) => {
      const subLines = buildSummaryMdLine(asset);
      const isLastAsset = idx === m.summaryAssets.length - 1;
      subLines.forEach((sl, sIdx) => {
        const isVeryLast = isLastAsset && sIdx === subLines.length - 1;
        lines.push(`${isVeryLast ? '┗━━' : '┃'} ${sl}`);
      });
    });
  }

  if (input.aiFreshlyUpdated && hy) {
    const pushAiMdSection = (
      label: string,
      fc: NonNullable<typeof hy.gold> | null | undefined,
      extraKm?: string
    ) => {
      if (!fc) return;
      const range = sanitizePureKhmer(fc.targetRange);
      const sup = sanitizePureKhmer(fc.keySupport);
      const res = sanitizePureKhmer(fc.keyResistance);
      const rat = sanitizePureKhmer(fc.rationaleKm);
      lines.push(
        `┃ ${mdBold(label)} : ${mdBold(fc.bias)} · គោលដៅ ${mdCode(range)} · Risk ${mdCode(`${fc.riskScore}/10`)}`
      );
      if (sup && sup !== '--' && res && res !== '--') {
        lines.push(`┃    📍 Support ${mdCode(sup)} \\| Resistance ${mdCode(res)}`);
      }
      if (rat) lines.push(`┃    ↳ ${escapeMdV2(rat)}`);
      if (extraKm) {
        const cleanExtra = sanitizePureKhmer(extraKm);
        if (cleanExtra && cleanExtra !== rat) {
          lines.push(`┃    ↳ ${mdBold('ជុំបន្ទាប់ MoC')} : ${escapeMdV2(cleanExtra)}`);
        }
      }
    };

    const hasPerAssetAi = Boolean(hy.gold || hy.fx || hy.fuel);
    if (hasPerAssetAi) {
      lines.push(
        '',
        `┏━━ 🤖 ${mdBold(`វិភាគស៊ីជម្រៅ AI — ដាច់ដោយឡែក${hy.overallRiskScore !== null ? ` (ហានិភ័យរួម ${hy.overallRiskScore}/10)` : ''}`)}`
      );
      pushAiMdSection('🥇 មាស (XAU/USD)', hy.gold);
      pushAiMdSection('💵 អត្រា (USD/KHR)', hy.fx);
      pushAiMdSection('⛽ ប្រេង (Brent/WTI & MoC)', hy.fuel, hy.fuelNextRoundKm);
      lines.push(
        hy.actionKm
          ? `┗━━ 🎯 ${mdBold('អនុសាសន៍រួម AI')} : ${escapeMdV2(sanitizePureKhmer(hy.actionKm))}`
          : escapeMdV2('┗━━━━━━━━━━━━━━━━━━━━')
      );
    } else if (hy.summaryKm) {
      lines.push(
        '',
        `┏━━ 🤖 ${mdBold(`វិភាគស៊ីជម្រៅ AI (Gemini${hy.overallRiskScore !== null ? ` · ហានិភ័យរួម ${hy.overallRiskScore}/10` : ''})`)}`,
        `┃ ${escapeMdV2(sanitizePureKhmer(hy.summaryKm))}`,
        hy.actionKm
          ? `┗━━ 🎯 ${mdBold('អនុសាសន៍រួម AI')} : ${escapeMdV2(sanitizePureKhmer(hy.actionKm))}`
          : escapeMdV2('┗━━━━━━━━━━━━━━━━━━━━')
      );
    }
  }

  lines.push('');
  if (m.orderedNews.length > 0) {
    lines.push(`📰 ${mdBold('ព័ត៌មានសំខាន់ៗជះឥទ្ធិពលទីផ្សារ (សង្ខេបខ្លី)')}`);
    for (const item of m.orderedNews) {
      const flag = item.region === 'CAMBODIA' ? '🇰🇭' : '🌍';
      lines.push(`• ${flag} ${escapeMdV2(item.title.trim())}`);
    }
    lines.push('');
  } else {
    lines.push(
      `📰 ${mdBold('ព័ត៌មានសំខាន់ៗជះឥទ្ធិពលទីផ្សារ')} : ${mdItalic('មិនមានព័ត៌មានធំថ្មីទេ')}`,
      ''
    );
  }

  if (hy) {
    lines.push(
      `🤖 ${escapeMdV2(`AI ថ្ងៃនេះ : FX ${hy.fxCount}/${hy.fxLimit} · មាស ${hy.goldCount}/${hy.goldLimit} · ប្រេង ${hy.fuelCount}/${hy.fuelLimit}`)}`
    );
  }
  lines.push(escapeMdV2(PLAIN_DIVIDER), `📨 ${mdItalic(`ផ្ញើសារនៅ : ${m.timestamp}`)}`);

  return lines.join('\n');
}

/**
 * Compact rich MarkdownV2 alert card for standalone alerts (if needed).
 */
export function buildTelegramPriceAlertCards(input: TelegramPriceFluctuationInput): {
  markdown: string;
  plain: string;
} {
  const iconMap = {
    forex: '💵',
    gold: '🥇',
    fuel: '⛽',
  };
  const assetIcon = iconMap[input.asset];
  const trendEmoji = getTrendEmoji(input.primaryDelta, input.pctChange);
  const momentum = getMomentumLabel(input.primaryDelta, input.pctChange);
  const urgencyPrefix =
    input.urgency === 'EXTREME'
      ? '🚨🔥 '
      : input.urgency === 'HIGH'
        ? '⚠️ '
        : '';

  const markdownLines = [
    `${urgencyPrefix}┏━━ ${assetIcon} ${mdBold(input.title)}`,
    `┃ ${trendEmoji} ការប្រែប្រួល : ${mdCode(input.deltaSummary)} \\(${escapeMdV2(momentum)}\\)`,
    ...input.metrics.map(
      (metric, idx) =>
        `${idx === input.metrics.length - 1 ? '┗━━' : '┃'} • ${mdBold(metric.label)} : ${mdCode(metric.value)}`
    ),
    escapeMdV2(PLAIN_DIVIDER),
    `⏰ ${mdItalic(input.timestamp)}`,
  ];

  const plainLines = [
    `${urgencyPrefix}┏━━ ${assetIcon} ${input.title}`,
    `┃ ${trendEmoji} ការប្រែប្រួល : ${input.deltaSummary} (${momentum})`,
    ...input.metrics.map(
      (metric, idx) =>
        `${idx === input.metrics.length - 1 ? '┗━━' : '┃'} • ${metric.label} : ${metric.value}`
    ),
    PLAIN_DIVIDER,
    `⏰ ${input.timestamp}`,
  ];

  return {
    markdown: markdownLines.join('\n'),
    plain: plainLines.join('\n'),
  };
}

/**
 * Urgent rich MarkdownV2 card when a user-configured Price Alert target hits.
 */
export function buildTelegramTargetAlertCards(input: TelegramTargetAlertInput): {
  markdown: string;
  plain: string;
} {
  const dirEmoji = input.direction === 'ABOVE' ? '🚀📈' : '💥📉';
  const condWord = input.direction === 'ABOVE' ? 'លើស/ស្មើ' : 'ទាបជាង/ស្មើ';

  const markdownLines = [
    `🚨 ${mdBold('ជូនដំណឹងអាសន្នតម្លៃទីផ្សារ')}`,
    `┏━━ ${dirEmoji} ${mdBold(input.assetLabel)}`,
    `┃ • តម្លៃបច្ចុប្បន្ន : ${mdCode(input.currentValue)}`,
    `┗━━ • លក្ខខណ្ឌដាស់តឿន : ${escapeMdV2(condWord)} ${mdCode(`${input.conditionLabel} ${input.targetValue}`)}`,
    escapeMdV2(PLAIN_DIVIDER),
    `⏰ ${mdItalic(input.timestamp)}`,
  ];

  const plainLines = [
    '🚨 ជូនដំណឹងអាសន្នតម្លៃទីផ្សារ',
    `┏━━ ${dirEmoji} ${input.assetLabel}`,
    `┃ • តម្លៃបច្ចុប្បន្ន : ${input.currentValue}`,
    `┗━━ • លក្ខខណ្ឌដាស់តឿន : ${condWord} ${input.conditionLabel} ${input.targetValue}`,
    PLAIN_DIVIDER,
    `⏰ ${input.timestamp}`,
  ];

  return {
    markdown: markdownLines.join('\n'),
    plain: plainLines.join('\n'),
  };
}

/**
 * Formats a quick Telegram test alert using the same box-card style.
 */
export function buildTelegramTestAlertCards(input: {
  acledaBuy: number | null;
  acledaSell: number | null;
  goldOz: number | null;
  khGasoline: number | null;
  khDiesel: number | null;
  timestamp: string;
}): {markdown: string; plain: string} {
  const acledaVal = `${input.acledaBuy ?? '--'} / ${input.acledaSell ?? '--'} ៛`;
  const goldVal = input.goldOz !== null ? `$${input.goldOz.toFixed(2)}/oz` : '--';
  const fuelVal = `សាំង ${input.khGasoline ?? '--'}៛ | ម៉ាស៊ូត ${input.khDiesel ?? '--'}៛`;

  const markdownLines = [
    `┏━━ 🚨 ${mdBold('សាកល្បងជូនដំណឹងអាសន្ន Telegram')}`,
    `┃ 💵 ${mdBold('ACLEDA')} : ទិញ/លក់ ${mdCode(acledaVal)}`,
    `┃ 🥇 ${mdBold('មាស XAU/USD')} : ${mdCode(goldVal)}`,
    `┗━━ ⛽ ${mdBold('ប្រេងកម្ពុជា')} : ${mdCode(fuelVal)}`,
    escapeMdV2(PLAIN_DIVIDER),
    `⏰ ${mdItalic(input.timestamp)}`,
  ];

  const plainLines = [
    '┏━━ 🚨 សាកល្បងជូនដំណឹងអាសន្ន Telegram',
    `┃ 💵 ACLEDA : ទិញ/លក់ ${acledaVal}`,
    `┃ 🥇 មាស XAU/USD : ${goldVal}`,
    `┗━━ ⛽ ប្រេងកម្ពុជា : ${fuelVal}`,
    PLAIN_DIVIDER,
    `⏰ ${input.timestamp}`,
  ];

  return {
    markdown: markdownLines.join('\n'),
    plain: plainLines.join('\n'),
  };
}
