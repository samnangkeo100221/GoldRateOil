import {
  calcRSI,
  detectFVG,
  forecastSeries,
  OHLCPoint,
} from '@/lib/indicators';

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
  goldShopQuotes?: Array<{shopName: string; summary: string; url?: string}>;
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

  const khNews = (input.newsItems || [])
    .filter((n) => n.region === 'CAMBODIA' && n.title.trim())
    .slice(0, 2);
  const globalNews = (input.newsItems || [])
    .filter((n) => n.region === 'GLOBAL' && n.title.trim())
    .slice(0, 2);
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

  const buildDetailedPlainCard = (asset: TelegramAssetKey): string[] => {
    if (asset === 'forex') {
      const fxLines = [
        `┏━━ 💵 អត្រាប្តូរប្រាក់ USD/KHR${updatedTag}`,
        `┃ 🏦 ACLEDA BANK : ${acledaStr}`,
      ];
      if (hasMarketRate) {
        fxLines.push(`┃ 🏪 ផ្សារក្រៅផ្លូវការ : ${marketStr}`);
      }
      fxLines.push(
        `┃ 🌍 Forex អន្តរជាតិ : ${interStr}`,
        `┃ 🔮 ព្យាករណ៍ : ${m.fxStats.forecastLabel} (${m.fxStats.forecastConf}%)`,
        `┃ 📶 RSI : ${buildRsiBar(m.fxStats.rsi)}`,
        `┃ 🧠 ICT : ${m.fxStats.ictLine}`,
        `┗━━ 📢 ណែនាំ : ${m.fxAction}`
      );
      return fxLines;
    }
    if (asset === 'gold') {
      const goldLines = [
        `┏━━ 🥇 តម្លៃមាស & ICT XAU/USD${updatedTag}`,
        `┃ 💰 អន្តរជាតិ : ${input.goldOz !== null ? `$${fmtMoney(input.goldOz, 2)} / oz` : '--'}${m.goldTrendBadge ? `  ${m.goldTrendBadge}` : ''}`,
        `┃ 🏆 តម្លៃខ្មែរ : ${m.taelPrice !== null ? `$${fmtMoney(m.taelPrice, 2)} / តម្លឹង` : '--'} | ${m.chiPrice !== null ? `$${fmtMoney(m.chiPrice, 2)} / ជី` : '--'}`,
      ];
      if (Array.isArray(input.goldShopQuotes) && input.goldShopQuotes.length > 0) {
        for (const q of input.goldShopQuotes.slice(0, 2)) {
          if (q.summary && q.summary.trim()) {
            goldLines.push(`┃ 🏪 ${q.shopName} : ${q.summary.trim()}`);
          }
        }
      }
      goldLines.push(
        `┃ 🔮 ព្យាករណ៍ : ${m.goldStats.forecastLabel} (${m.goldStats.forecastConf}%)`,
        `┃ 📶 RSI : ${buildRsiBar(m.goldStats.rsi)}`,
        `┃ 🧠 ICT : ${m.goldStats.ictLine}`,
        `┗━━ 👉 ផែនការ : ${m.goldPlanLabel}${m.goldStats.next !== null ? ` (ប៉ាន់ស្មាន: $${m.goldStats.next.toFixed(2)})` : ''}`
      );
      return goldLines;
    }
    return [
      `┏━━ ⛽ តម្លៃសាំង & ម៉ាស៊ូត${updatedTag}`,
      `┃ 🇰🇭 កម្ពុជា : សាំង ${khGasStr} | ម៉ាស៊ូត ${khDieStr}`,
      `┃ 🏢 ស្ថានីយ : TotalEnergies · Caltex · Tela (MoC)`,
      `┃ 🛢️ អន្តរជាតិ : Brent ${brentStr} | WTI ${wtiStr}`,
      `┗━━ 🔮 ព្យាករណ៍ : ${getOilForecastLabel(input.brentChangePct)}`,
    ];
  };

  const buildSummaryPlainLine = (asset: TelegramAssetKey): string => {
    if (asset === 'forex') {
      const ac =
        input.acledaBuy !== null && input.acledaSell !== null
          ? `${fmtIntComma(input.acledaBuy)}/${fmtIntComma(input.acledaSell)}`
          : '--';
      const inter =
        input.interRate !== null ? `${fmtMoney(input.interRate, 2)}៛` : '--';
      return `💵 USD/KHR : ACLEDA ${ac} | Forex ${inter} (${m.fxAction})`;
    }
    if (asset === 'gold') {
      const oz = input.goldOz !== null ? `$${fmtMoney(input.goldOz, 2)}/oz` : '--';
      const tael = m.taelPrice !== null ? `$${fmtMoney(m.taelPrice, 2)}/តម្លឹង` : '--';
      return `🥇 មាស : ${oz} | ${tael} (${m.goldPlanLabel})`;
    }
    const g = input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)}៛` : '--';
    const d = input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)}៛` : '--';
    const b =
      input.brentOil !== null
        ? `$${fmtMoney(input.brentOil, 2)}${typeof input.brentChangePct === 'number' && Number.isFinite(input.brentChangePct) ? ` (${input.brentChangePct >= 0 ? '+' : ''}${input.brentChangePct.toFixed(2)}%)` : ''}`
        : '--';
    return `⛽ ប្រេង : សាំង ${g} | ម៉ាស៊ូត ${d} | Brent ${b}`;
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

  lines.push(`📊 របាយការណ៍សេដ្ឋកិច្ច & ICT V10.2  ·  ${m.sessionName}`);
  if (input.triggerNote && input.triggerNote.trim()) {
    lines.push(`🔔 ${input.triggerNote.trim()}`);
  }

  // 1. Detailed card(s) — updated assets appear FIRST at the very top
  for (const asset of m.detailedAssets) {
    lines.push('', ...buildDetailedPlainCard(asset));
  }

  // 2. Single compact summary card for any non-updated asset(s)
  if (m.summaryAssets.length > 0) {
    lines.push('', '┏━━ 📋 ទិន្នន័យផ្សេងទៀត (មិនទាន់អាប់ដេត)');
    m.summaryAssets.forEach((asset, idx) => {
      const isLast = idx === m.summaryAssets.length - 1;
      lines.push(`${isLast ? '┗━━' : '┃'} ${buildSummaryPlainLine(asset)}`);
    });
  }

  lines.push('');
  if (m.orderedNews.length > 0) {
    lines.push('📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ');
    for (const item of m.orderedNews) {
      const flag = item.region === 'CAMBODIA' ? '🇰🇭' : '🌍';
      lines.push(`• ${flag} ${item.title.trim()}`);
    }
    lines.push('');
  } else {
    lines.push('📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ : មិនទាន់មានព័ត៌មានថ្មី', '');
  }

  lines.push(PLAIN_DIVIDER, `⏰ ${m.timestamp}`);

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

  const buildDetailedMdCard = (asset: TelegramAssetKey): string[] => {
    if (asset === 'forex') {
      const fxLines = [
        `┏━━ 💵 ${mdBold('អត្រាប្តូរប្រាក់ USD/KHR')}${updatedTag}`,
        `┃ 🏦 ${mdBold('ACLEDA BANK')} : ${acledaStr}`,
      ];
      if (hasMarketRate) {
        fxLines.push(`┃ 🏪 ${mdBold('ផ្សារក្រៅផ្លូវការ')} : ${marketStr}`);
      }
      fxLines.push(
        `┃ 🌍 ${mdBold('Forex អន្តរជាតិ')} : ${interStr}`,
        `┃ 🔮 ព្យាករណ៍ : ${mdBold(m.fxStats.forecastLabel)} \\(${escapeMdV2(`${m.fxStats.forecastConf}%`)}\\)`,
        `┃ 📶 RSI : ${mdCode(buildRsiBar(m.fxStats.rsi))}`,
        `┃ 🧠 ICT : ${escapeMdV2(m.fxStats.ictLine)}`,
        `┗━━ 📢 ណែនាំ : ${mdBold(m.fxAction)}`
      );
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
      ];
      if (Array.isArray(input.goldShopQuotes) && input.goldShopQuotes.length > 0) {
        for (const q of input.goldShopQuotes.slice(0, 2)) {
          if (q.summary && q.summary.trim()) {
            goldLines.push(`┃ 🏪 ${mdBold(q.shopName)} : ${escapeMdV2(q.summary.trim())}`);
          }
        }
      }
      goldLines.push(
        `┃ 🔮 ព្យាករណ៍ : ${mdBold(m.goldStats.forecastLabel)} \\(${escapeMdV2(`${m.goldStats.forecastConf}%`)}\\)`,
        `┃ 📶 RSI : ${mdCode(buildRsiBar(m.goldStats.rsi))}`,
        `┃ 🧠 ICT : ${escapeMdV2(m.goldStats.ictLine)}`,
        `┗━━ 👉 ផែនការ : ${mdBold(m.goldPlanLabel)}${goldNext}`
      );
      return goldLines;
    }
    return [
      `┏━━ ⛽ ${mdBold('តម្លៃសាំង & ម៉ាស៊ូត')}${updatedTag}`,
      `┃ 🇰🇭 កម្ពុជា : សាំង ${mdCode(khGasStr)} \\| ម៉ាស៊ូត ${mdCode(khDieStr)}`,
      `┃ 🏢 ស្ថានីយ : ${escapeMdV2('TotalEnergies · Caltex · Tela (MoC)')}`,
      `┃ 🛢️ អន្តរជាតិ : Brent ${brentStr} \\| WTI ${wtiStr}`,
      `┗━━ 🔮 ព្យាករណ៍ : ${mdBold(getOilForecastLabel(input.brentChangePct))}`,
    ];
  };

  const buildSummaryMdLine = (asset: TelegramAssetKey): string => {
    if (asset === 'forex') {
      const ac =
        input.acledaBuy !== null && input.acledaSell !== null
          ? `${fmtIntComma(input.acledaBuy)}/${fmtIntComma(input.acledaSell)}`
          : '--';
      const inter =
        input.interRate !== null ? `${fmtMoney(input.interRate, 2)}៛` : '--';
      return `💵 ${mdBold('USD/KHR')} : ACLEDA ${mdCode(ac)} \\| Forex ${mdCode(inter)} \\(${escapeMdV2(m.fxAction)}\\)`;
    }
    if (asset === 'gold') {
      const oz = input.goldOz !== null ? `$${fmtMoney(input.goldOz, 2)}/oz` : '--';
      const tael = m.taelPrice !== null ? `$${fmtMoney(m.taelPrice, 2)}/តម្លឹង` : '--';
      return `🥇 ${mdBold('មាស')} : ${mdCode(oz)} \\| ${mdCode(tael)} \\(${escapeMdV2(m.goldPlanLabel)}\\)`;
    }
    const g = input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)}៛` : '--';
    const d = input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)}៛` : '--';
    const bPct =
      typeof input.brentChangePct === 'number' && Number.isFinite(input.brentChangePct)
        ? ` (${input.brentChangePct >= 0 ? '+' : ''}${input.brentChangePct.toFixed(2)}%)`
        : '';
    const b =
      input.brentOil !== null ? `$${fmtMoney(input.brentOil, 2)}${bPct}` : '--';
    return `⛽ ${mdBold('ប្រេង')} : សាំង ${mdCode(g)} \\| ម៉ាស៊ូត ${mdCode(d)} \\| Brent ${mdCode(b)}`;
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
    `📊 ${mdBold('របាយការណ៍សេដ្ឋកិច្ច & ICT V10.2')}  ·  ${mdCode(m.sessionName)}`
  );
  if (input.triggerNote && input.triggerNote.trim()) {
    lines.push(`🔔 ${escapeMdV2(input.triggerNote.trim())}`);
  }

  // 1. Updated asset(s) first as full detailed card(s)
  for (const asset of m.detailedAssets) {
    lines.push('', ...buildDetailedMdCard(asset));
  }

  // 2. Remaining non-updated asset(s) in one compact summary card below
  if (m.summaryAssets.length > 0) {
    lines.push('', `┏━━ 📋 ${mdBold('ទិន្នន័យផ្សេងទៀត (មិនទាន់អាប់ដេត)')}`);
    m.summaryAssets.forEach((asset, idx) => {
      const isLast = idx === m.summaryAssets.length - 1;
      lines.push(`${isLast ? '┗━━' : '┃'} ${buildSummaryMdLine(asset)}`);
    });
  }

  lines.push('');
  if (m.orderedNews.length > 0) {
    lines.push(`📰 ${mdBold('ព័ត៌មានជះឥទ្ធិពលទីផ្សារ')}`);
    for (const item of m.orderedNews) {
      const flag = item.region === 'CAMBODIA' ? '🇰🇭' : '🌍';
      lines.push(`• ${flag} ${escapeMdV2(item.title.trim())}`);
    }
    lines.push('');
  } else {
    lines.push(
      `📰 ${mdBold('ព័ត៌មានជះឥទ្ធិពលទីផ្សារ')} : ${mdItalic('មិនទាន់មានព័ត៌មានថ្មី')}`,
      ''
    );
  }

  lines.push(escapeMdV2(PLAIN_DIVIDER), `⏰ ${mdItalic(m.timestamp)}`);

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
