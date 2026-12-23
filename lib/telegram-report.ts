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
  marketBuy: number | null;
  marketSell: number | null;
  interRate: number | null;
  goldOz: number | null;
  khGoldPremiumPerTael?: number;
  khGasoline: number | null;
  khDiesel: number | null;
  brentOil: number | null;
  brentChangePct?: number | null;
  wtiOil: number | null;
  interSeries?: number[];
  interOhlc?: OHLCPoint[];
  goldSeries?: number[];
  goldOhlc?: OHLCPoint[];
  newsItems?: TelegramNewsEntry[];
  triggerNote?: string | null;
  nowMs?: number;
}

const DIVIDER = '--------------------';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatIctReportTimestamp(nowMs = Date.now()): string {
  const d = new Date(nowMs + 7 * 3600 * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}  ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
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

function fmtMoney(n: number | null | undefined, decimals = 2): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '--';
  return n.toFixed(decimals);
}

function fmtIntComma(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '--';
  return Math.round(n).toLocaleString('en-US');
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
      forecastLabel = '📈 ព្យាករណ៍ឡើង';
    } else if (fc.trend === 'DOWN') {
      forecastLabel = '📉 ព្យាករណ៍ចុះ';
    } else {
      forecastLabel = '⚖️ ដើរទន្ទឹម';
    }
  } else if (rsi !== null) {
    if (rsi >= 60) {
      forecastLabel = '📈 ព្យាករណ៍ឡើង';
      forecastConf = 60;
      trend = 'UP';
    } else if (rsi <= 40) {
      forecastLabel = '📉 ព្យាករណ៍ចុះ';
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
      ictLine = `BUY — Bullish FVG [${lowStr}–${highStr}] (${sessionName})`;
    } else if (fvg.sig === 'SELL') {
      ictSig = 'SELL';
      ictLine = `SELL — Bearish FVG [${lowStr}–${highStr}] (${sessionName})`;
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
  if (brentChangePct >= 0.8) {
    return '📈 តម្លៃប្រេងមានទំនោរឡើង';
  }
  if (brentChangePct <= -0.8) {
    return '📉 តម្លៃប្រេងមានទំនោរចុះ';
  }
  return '⚖️ តម្លៃប្រេងមានស្ថិរភាព';
}

export function buildTelegramReportV10(input: TelegramReportInput): string {
  const nowMs = input.nowMs ?? Date.now();
  const sessionName = getIctSessionLabel(nowMs);
  const timestamp = formatIctReportTimestamp(nowMs);

  // 1. USD/KHR Forex section
  const acledaStr =
    input.acledaBuy !== null && input.acledaSell !== null
      ? `ទិញ ${fmtIntComma(input.acledaBuy)} | លក់ ${fmtIntComma(input.acledaSell)} KHR`
      : 'មិនទាន់មានទិន្នន័យ';

  const marketStr =
    input.marketBuy !== null && input.marketSell !== null
      ? `ទិញ ${fmtIntComma(input.marketBuy)} | លក់ ${fmtIntComma(input.marketSell)} KHR`
      : 'មិនទាន់មានទិន្នន័យ';

  const gap =
    input.interRate !== null && input.acledaSell !== null
      ? input.interRate - input.acledaSell
      : null;

  const interStr =
    input.interRate !== null
      ? `${fmtMoney(input.interRate, 2)} KHR${gap !== null ? ` (គម្លាត: ${gap >= 0 ? '+' : ''}${gap.toFixed(2)} KHR)` : ''}`
      : 'មិនទាន់មានទិន្នន័យ';

  const fxStats = computeSeriesForecast(
    input.interSeries,
    input.interOhlc,
    0,
    sessionName
  );
  const fxRsiStr = fxStats.rsi !== null ? `${fxStats.rsi.toFixed(1)}%` : '--';

  let fxAction = '⚖️ រង់ចាំមើលសិន';
  if (fxStats.ictSig === 'BUY' && fxStats.trend === 'UP') {
    fxAction = '📈 ឱកាសទិញ USD';
  } else if (fxStats.ictSig === 'SELL' && fxStats.trend === 'DOWN') {
    fxAction = '📉 ឱកាសលក់ USD';
  }

  // 2. Gold XAU/USD section
  const premium = input.khGoldPremiumPerTael ?? 0;
  const taelPrice =
    input.goldOz !== null ? (input.goldOz / 31.1035) * 37.5 + premium : null;
  const chiPrice = taelPrice !== null ? taelPrice / 10 : null;

  const goldStats = computeSeriesForecast(
    input.goldSeries,
    input.goldOhlc,
    2,
    sessionName
  );
  const goldRsiStr =
    goldStats.rsi !== null ? `${goldStats.rsi.toFixed(1)}%` : '--';

  const goldPlanLabel =
    goldStats.ictSig === 'BUY' && goldStats.trend === 'UP'
      ? '📈 ផែនការទិញ'
      : goldStats.ictSig === 'SELL' && goldStats.trend === 'DOWN'
        ? '📉 ផែនការលក់'
        : '⚖️ ដើរទន្ទឹម';
  const goldNextEstimate =
    goldStats.next !== null
      ? ` (ប៉ាន់ស្មាន: $${goldStats.next.toFixed(2)})`
      : '';

  // 3. Fuel section
  const khGasStr =
    input.khGasoline !== null ? `${fmtIntComma(input.khGasoline)} ៛/L` : '--';
  const khDieStr =
    input.khDiesel !== null ? `${fmtIntComma(input.khDiesel)} ៛/L` : '--';

  const brentPctStr =
    typeof input.brentChangePct === 'number' &&
    Number.isFinite(input.brentChangePct)
      ? ` (${input.brentChangePct >= 0 ? '+' : ''}${input.brentChangePct.toFixed(2)}%)`
      : '';
  const brentStr =
    input.brentOil !== null ? `$${fmtMoney(input.brentOil, 2)}${brentPctStr}` : '--';
  const wtiStr =
    input.wtiOil !== null ? `$${fmtMoney(input.wtiOil, 2)}` : '--';

  // 4. Market-impacting news (real items only)
  const khNews = (input.newsItems || [])
    .filter((n) => n.region === 'CAMBODIA' && n.title.trim())
    .slice(0, 2);
  const globalNews = (input.newsItems || [])
    .filter((n) => n.region === 'GLOBAL' && n.title.trim())
    .slice(0, 2);
  const orderedNews = [...khNews, ...globalNews];

  const lines: string[] = ['📊 [របាយការណ៍សេដ្ឋកិច្ច & ICT V10.1]'];

  if (input.triggerNote && input.triggerNote.trim()) {
    lines.push(`🔔 ${input.triggerNote.trim()}`);
  }

  lines.push(
    '',
    '💵 [អត្រាប្តូរប្រាក់ USD/KHR]',
    `🏦 ACLEDA BANK : ${acledaStr}`,
    `🏪 ផ្សារក្រៅផ្លូវការ៖ ${marketStr}`,
    `🌍 Forex អន្តរជាតិ : ${interStr}`,
    `🔮 ព្យាករណ៍: ${fxStats.forecastLabel} (${fxStats.forecastConf}%) | RSI: ${fxRsiStr}`,
    `🧠 ICT: ${fxStats.ictLine}`,
    `📢 ណែនាំ: ${fxAction}`,
    DIVIDER,
    '',
    '🥇 [តម្លៃមាស & ICT XAU/USD]',
    `💰 អន្តរជាតិ: ${input.goldOz !== null ? `$${fmtMoney(input.goldOz, 2)} / oz` : '--'}`,
    `🏆 តម្លៃខ្មែរ: ${taelPrice !== null ? `$${fmtMoney(taelPrice, 2)} / តម្លឹង` : '--'} | ${chiPrice !== null ? `$${fmtMoney(chiPrice, 2)} / ជី` : '--'}`,
    `🔮 ព្យាករណ៍: ${goldStats.forecastLabel} (${goldStats.forecastConf}%) | RSI: ${goldRsiStr}`,
    `🧠 ICT: ${goldStats.ictLine}`,
    `👉 ផែនការ: ${goldPlanLabel}${goldNextEstimate}`,
    DIVIDER,
    '',
    '⛽ [តម្លៃសាំង & ម៉ាស៊ូត]',
    `🇰🇭 កម្ពុជា: សាំង ${khGasStr} | ម៉ាស៊ូត ${khDieStr}`,
    `🛢️ អន្តរជាតិ: Brent ${brentStr} | WTI ${wtiStr}`,
    `🔮 ព្យាករណ៍: ${getOilForecastLabel(input.brentChangePct)}`,
    DIVIDER
  );

  if (orderedNews.length > 0) {
    lines.push('', '📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ៖');
    for (const item of orderedNews) {
      const flag = item.region === 'CAMBODIA' ? '🇰🇭' : '🌍';
      lines.push(`${flag} ${item.title.trim()}`);
    }
    lines.push('');
  } else {
    lines.push('', '📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ៖ មិនទាន់មានព័ត៌មានថ្មី', '');
  }

  lines.push(`⏰ ម៉ោងរាយការណ៍៖ ${timestamp}`);

  return lines.join('\n');
}
