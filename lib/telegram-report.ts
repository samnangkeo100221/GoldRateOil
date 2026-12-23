import {
  calcRSI,
  detectFVG,
  forecastSeries,
  OHLCPoint,
} from '@/lib/indicators';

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
  triggerNote?: string | null;
  urgency?: 'NORMAL' | 'HIGH' | 'EXTREME';
  volatilityBadge?: string | null;
  nowMs?: number;
}

export interface TelegramPriceFluctuationInput {
  asset: 'forex' | 'gold' | 'fuel';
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

function mdQuoteLines(lines: string[]): string[] {
  return lines.map((line) => `>${line}`);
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
  };
}

/**
 * Clean Unicode-card plain text version (used for fallback delivery & plain-text copy).
 */
export function buildTelegramReportV10(input: TelegramReportInput): string {
  const m = resolveReportMetrics(input);

  const acledaStr =
    input.acledaBuy !== null && input.acledaSell !== null
      ? `ទិញ ${fmtIntComma(input.acledaBuy)} | លក់ ${fmtIntComma(input.acledaSell)} KHR${m.acledaDeltaBadge ? `  ${m.acledaDeltaBadge}` : ''}`
      : 'មិនទាន់មានទិន្នន័យ';

  const marketStr =
    input.marketBuy !== null && input.marketSell !== null
      ? `ទិញ ${fmtIntComma(input.marketBuy)} | លក់ ${fmtIntComma(input.marketSell)} KHR`
      : 'មិនទាន់មានទិន្នន័យ';

  const interStr =
    input.interRate !== null
      ? `${fmtMoney(input.interRate, 2)} KHR${m.gap !== null ? ` (គម្លាត: ${m.gap >= 0 ? '+' : ''}${m.gap.toFixed(2)}៛)` : ''}${m.interTrendBadge ? `  ${m.interTrendBadge}` : ''}`
      : 'មិនទាន់មានទិន្នន័យ';

  const brentStr =
    input.brentOil !== null
      ? `$${fmtMoney(input.brentOil, 2)}${m.brentTrendBadge ? ` (${m.brentTrendBadge})` : ''}`
      : '--';
  const wtiStr =
    input.wtiOil !== null
      ? `$${fmtMoney(input.wtiOil, 2)}${m.wtiTrendBadge ? ` (${m.wtiTrendBadge})` : ''}`
      : '--';

  const khGasStr =
    input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)} ៛/L` : '--';
  const khDieStr =
    input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)} ៛/L` : '--';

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

  lines.push(
    '',
    '┏━━ 💵 អត្រាប្តូរប្រាក់ USD/KHR',
    `┃ 🏦 ACLEDA BANK : ${acledaStr}`,
    `┃ 🏪 ផ្សារក្រៅផ្លូវការ : ${marketStr}`,
    `┃ 🌍 Forex អន្តរជាតិ : ${interStr}`,
    `┃ 🔮 ព្យាករណ៍ : ${m.fxStats.forecastLabel} (${m.fxStats.forecastConf}%)`,
    `┃ 📶 RSI : ${buildRsiBar(m.fxStats.rsi)}`,
    `┃ 🧠 ICT : ${m.fxStats.ictLine}`,
    `┗━━ 📢 ណែនាំ : ${m.fxAction}`,
    '',
    '┏━━ 🥇 តម្លៃមាស & ICT XAU/USD',
    `┃ 💰 អន្តរជាតិ : ${input.goldOz !== null ? `$${fmtMoney(input.goldOz, 2)} / oz` : '--'}${m.goldTrendBadge ? `  ${m.goldTrendBadge}` : ''}`,
    `┃ 🏆 តម្លៃខ្មែរ : ${m.taelPrice !== null ? `$${fmtMoney(m.taelPrice, 2)} / តម្លឹង` : '--'} | ${m.chiPrice !== null ? `$${fmtMoney(m.chiPrice, 2)} / ជី` : '--'}`,
    `┃ 🔮 ព្យាករណ៍ : ${m.goldStats.forecastLabel} (${m.goldStats.forecastConf}%)`,
    `┃ 📶 RSI : ${buildRsiBar(m.goldStats.rsi)}`,
    `┃ 🧠 ICT : ${m.goldStats.ictLine}`,
    `┗━━ 👉 ផែនការ : ${m.goldPlanLabel}${m.goldStats.next !== null ? ` (ប៉ាន់ស្មាន: $${m.goldStats.next.toFixed(2)})` : ''}`,
    '',
    '┏━━ ⛽ តម្លៃសាំង & ម៉ាស៊ូត',
    `┃ 🇰🇭 កម្ពុជា : សាំង ${khGasStr} | ម៉ាស៊ូត ${khDieStr}`,
    `┃ 🛢️ អន្តរជាតិ : Brent ${brentStr} | WTI ${wtiStr}`,
    `┗━━ 🔮 ព្យាករណ៍ : ${getOilForecastLabel(input.brentChangePct)}`,
    ''
  );

  if (m.orderedNews.length > 0) {
    lines.push('📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ');
    for (const item of m.orderedNews) {
      const flag = item.region === 'CAMBODIA' ? '🇰🇭' : '🌍';
      lines.push(`• ${flag} ${item.title.trim()}`);
    }
    lines.push('');
  } else {
    lines.push('📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ: មិនទាន់មានព័ត៌មានថ្មី', '');
  }

  lines.push(PLAIN_DIVIDER, `⏰ ${m.timestamp}`);

  return lines.join('\n');
}

/**
 * Rich Telegram MarkdownV2 card version with native quote cards, monospace figures,
 * bold headers, and fluctuation trend emojis.
 */
export function buildTelegramReportV10Markdown(input: TelegramReportInput): string {
  const m = resolveReportMetrics(input);

  const acledaLine =
    input.acledaBuy !== null && input.acledaSell !== null
      ? `🏦 ${mdBold('ACLEDA')}: ទិញ ${mdCode(fmtIntComma(input.acledaBuy))} \\| លក់ ${mdCode(fmtIntComma(input.acledaSell))} ៛${m.acledaDeltaBadge ? `  ${escapeMdV2(m.acledaDeltaBadge)}` : ''}`
      : `🏦 ${mdBold('ACLEDA')}: ${mdItalic('មិនទាន់មានទិន្នន័យ')}`;

  const marketLine =
    input.marketBuy !== null && input.marketSell !== null
      ? `🏪 ${mdBold('ផ្សារក្រៅ')}: ទិញ ${mdCode(fmtIntComma(input.marketBuy))} \\| លក់ ${mdCode(fmtIntComma(input.marketSell))} ៛`
      : `🏪 ${mdBold('ផ្សារក្រៅ')}: ${mdItalic('មិនទាន់មានទិន្នន័យ')}`;

  const gapText =
    m.gap !== null ? ` (${m.gap >= 0 ? '+' : ''}${m.gap.toFixed(2)}៛)` : '';
  const interLine =
    input.interRate !== null
      ? `🌍 ${mdBold('Forex')}: ${mdCode(`${fmtMoney(input.interRate, 2)} KHR`)}${escapeMdV2(gapText)}${m.interTrendBadge ? `\n   ↳ ${escapeMdV2(m.interTrendBadge)}` : ''}`
      : `🌍 ${mdBold('Forex')}: ${mdItalic('មិនទាន់មានទិន្នន័យ')}`;

  const goldSpotLine =
    input.goldOz !== null
      ? `💰 ${mdBold('Spot')}: ${mdCode(`$${fmtMoney(input.goldOz, 2)} / oz`)}${m.goldTrendBadge ? `  ${escapeMdV2(m.goldTrendBadge)}` : ''}`
      : `💰 ${mdBold('Spot')}: ${mdCode('--')}`;

  const goldLocalLine =
    m.taelPrice !== null && m.chiPrice !== null
      ? `🏆 ${mdBold('កម្ពុជា')}: ${mdCode(`$${fmtMoney(m.taelPrice, 2)}`)} /តម្លឹង \\| ${mdCode(`$${fmtMoney(m.chiPrice, 2)}`)} /ជី`
      : `🏆 ${mdBold('កម្ពុជា')}: ${mdCode('--')}`;

  const brentLine =
    input.brentOil !== null
      ? `🛢️ ${mdBold('Brent')}: ${mdCode(`$${fmtMoney(input.brentOil, 2)}`)}${m.brentTrendBadge ? `  ${escapeMdV2(m.brentTrendBadge)}` : ''}`
      : `🛢️ ${mdBold('Brent')}: ${mdCode('--')}`;

  const wtiLine =
    input.wtiOil !== null
      ? `⛽ ${mdBold('WTI')}: ${mdCode(`$${fmtMoney(input.wtiOil, 2)}`)}${m.wtiTrendBadge ? `  ${escapeMdV2(m.wtiTrendBadge)}` : ''}`
      : `⛽ ${mdBold('WTI')}: ${mdCode('--')}`;

  const khGasStr =
    input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)} ៛/L` : '--';
  const khDieStr =
    input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)} ៛/L` : '--';

  const lines: string[] = [];

  if (input.urgency === 'EXTREME') {
    lines.push(
      `🚨🔥 ${mdBold('ប្រកាសអាសន្ន! ទីផ្សារប្រែប្រួលខ្លាំង')}`,
      ...mdQuoteLines([
        `⚡ ${mdBold(input.volatilityBadge || 'សូមប្រុងប្រយ័ត្នខ្ពស់ និងគ្រប់គ្រង Stop-Loss / Risk!')}`,
      ]),
      ''
    );
  } else if (input.urgency === 'HIGH') {
    lines.push(`⚠️ ${mdBold('ការជូនដំណឹងទីផ្សារប្រែប្រួល')}`, '');
  }

  lines.push(
    `📊 ${mdBold('របាយការណ៍សេដ្ឋកិច្ច & ICT V10.2')}  ${mdCode(m.sessionName)}`
  );

  if (input.triggerNote && input.triggerNote.trim()) {
    lines.push(...mdQuoteLines([`🔔 ${escapeMdV2(input.triggerNote.trim())}`]));
  }

  // Forex card
  lines.push(
    '',
    `💵 ${mdBold('អត្រាប្តូរប្រាក់ USD/KHR')}`,
    ...mdQuoteLines([
      acledaLine,
      marketLine,
      interLine,
      `🔮 ព្យាករណ៍: ${mdBold(m.fxStats.forecastLabel)} \\(${escapeMdV2(`${m.fxStats.forecastConf}%`)}\\)`,
      `📶 RSI: ${mdCode(buildRsiBar(m.fxStats.rsi))}`,
      `🧠 ICT: ${escapeMdV2(m.fxStats.ictLine)}`,
      `📢 ណែនាំ: ${mdBold(m.fxAction)}`,
    ])
  );

  // Gold card
  const goldNextStr =
    m.goldStats.next !== null
      ? ` \\(ប៉ាន់ស្មាន: ${mdCode(`$${m.goldStats.next.toFixed(2)}`)}\\)`
      : '';
  lines.push(
    '',
    `🥇 ${mdBold('តម្លៃមាស & ICT XAU/USD')}`,
    ...mdQuoteLines([
      goldSpotLine,
      goldLocalLine,
      `🔮 ព្យាករណ៍: ${mdBold(m.goldStats.forecastLabel)} \\(${escapeMdV2(`${m.goldStats.forecastConf}%`)}\\)`,
      `📶 RSI: ${mdCode(buildRsiBar(m.goldStats.rsi))}`,
      `🧠 ICT: ${escapeMdV2(m.goldStats.ictLine)}`,
      `👉 ផែនការ: ${mdBold(m.goldPlanLabel)}${goldNextStr}`,
    ])
  );

  // Fuel card
  lines.push(
    '',
    `⛽ ${mdBold('តម្លៃសាំង & ម៉ាស៊ូត')}`,
    ...mdQuoteLines([
      `🇰🇭 ${mdBold('កម្ពុជា')}: សាំង ${mdCode(khGasStr)} \\| ម៉ាស៊ូត ${mdCode(khDieStr)}`,
      brentLine,
      wtiLine,
      `🔮 ទំនោរ: ${mdBold(getOilForecastLabel(input.brentChangePct))}`,
    ])
  );

  // News card
  lines.push('', `📰 ${mdBold('ព័ត៌មានជះឥទ្ធិពលទីផ្សារ')}`);
  if (m.orderedNews.length > 0) {
    lines.push(
      ...mdQuoteLines(
        m.orderedNews.map((item) => {
          const flag = item.region === 'CAMBODIA' ? '🇰🇭' : '🌍';
          return `${flag} ${escapeMdV2(item.title.trim())}`;
        })
      )
    );
  } else {
    lines.push(...mdQuoteLines([mdItalic('មិនទាន់មានព័ត៌មានថ្មី')]));
  }

  lines.push('', `⏰ ${mdItalic(m.timestamp)}`);

  return lines.join('\n');
}

/**
 * Compact rich MarkdownV2 alert card for live price fluctuations (Forex, Gold, Fuel).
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
    `${urgencyPrefix}${assetIcon} ${mdBold(input.title)}`,
    ...mdQuoteLines([
      `${trendEmoji} ការប្រែប្រួល: ${mdCode(input.deltaSummary)} \\(${escapeMdV2(momentum)}\\)`,
      ...input.metrics.map(
        (metric) => `• ${mdBold(metric.label)}: ${mdCode(metric.value)}`
      ),
    ]),
    `⏰ ${mdItalic(input.timestamp)}`,
  ];

  const plainLines = [
    `${urgencyPrefix}${assetIcon} ${input.title}`,
    `┃ ${trendEmoji} ការប្រែប្រួល: ${input.deltaSummary} (${momentum})`,
    ...input.metrics.map((metric) => `┃ • ${metric.label}: ${metric.value}`),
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
    ...mdQuoteLines([
      `${dirEmoji} ${mdBold(input.assetLabel)}`,
      `• តម្លៃបច្ចុប្បន្ន: ${mdCode(input.currentValue)}`,
      `• លក្ខខណ្ឌដាស់តឿន: ${escapeMdV2(condWord)} ${mdCode(`${input.conditionLabel} ${input.targetValue}`)}`,
    ]),
    `⏰ ${mdItalic(input.timestamp)}`,
  ];

  const plainLines = [
    `🚨 ជូនដំណឹងអាសន្នតម្លៃទីផ្សារ`,
    `┃ ${dirEmoji} ${input.assetLabel}`,
    `┃ • តម្លៃបច្ចុប្បន្ន: ${input.currentValue}`,
    `┃ • លក្ខខណ្ឌដាស់តឿន: ${condWord} ${input.conditionLabel} ${input.targetValue}`,
    `⏰ ${input.timestamp}`,
  ];

  return {
    markdown: markdownLines.join('\n'),
    plain: plainLines.join('\n'),
  };
}

/**
 * Formats an alert line for quick Telegram test messages with rich MarkdownV2 cards.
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
    `🚨 ${mdBold('សាកល្បងជូនដំណឹងអាសន្ន Telegram')}`,
    ...mdQuoteLines([
      `💵 ${mdBold('ACLEDA')}: ទិញ/លក់ ${mdCode(acledaVal)}`,
      `🥇 ${mdBold('មាស XAU/USD')}: ${mdCode(goldVal)}`,
      `⛽ ${mdBold('ប្រេងកម្ពុជា')}: ${mdCode(fuelVal)}`,
    ]),
    `✅ ${mdItalic('ការភ្ជាប់ Rich Markdown Card ដំណើរការល្អ')}`,
    `⏰ ${mdItalic(input.timestamp)}`,
  ];

  const plainLines = [
    '🚨 សាកល្បងជូនដំណឹងអាសន្ន Telegram',
    `┃ 💵 ACLEDA: ទិញ/លក់ ${acledaVal}`,
    `┃ 🥇 មាស XAU/USD: ${goldVal}`,
    `┃ ⛽ ប្រេងកម្ពុជា: ${fuelVal}`,
    '✅ ការភ្ជាប់ Rich Markdown Card ដំណើរការល្អ',
    `⏰ ${input.timestamp}`,
  ];

  return {
    markdown: markdownLines.join('\n'),
    plain: plainLines.join('\n'),
  };
}
