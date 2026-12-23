import {NextRequest, NextResponse} from 'next/server';
import {GoogleGenAI, Type} from '@google/genai';

export interface AutoCheckState {
  initialized?: boolean;
  acledaBuy?: number;
  acledaSell?: number;
  nbcRate?: number;
  interRate?: number;
  goldAnchorOz?: number;
  brent?: number;
  wti?: number;
  khEa92?: number;
  khEa95?: number;
  khDiesel?: number;
  mocAnnouncementUrl?: string;
  mocEffectivePeriod?: string;
  updatedAt?: string;
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const GOLD_STEP_USD = 50;
const FOREX_MIN_CHANGE_KHR = 1;
const OIL_MIN_CHANGE_USD = 1;
const KH_FUEL_MIN_CHANGE_KHR = 1;
const MOC_CHECK_INTERVAL_MS = 15 * 60 * 1000;

let memoryState: AutoCheckState = {};
let lastMocCheckedAt = 0;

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
  const sign = diff > 0 ? '+' : '';
  const icon = diff > 0 ? '🟢' : '🔴';
  const pre = unit === '$' ? '$' : '';
  const suf = unit === '$' ? '' : ` ${unit}`;
  return `${icon} ${pre}${fmtNum(prev, decimals)}${suf} → ${pre}${fmtNum(curr, decimals)}${suf} (${sign}${diff.toFixed(decimals)}${unit})`;
}

function isDiff(curr: number, prev: number | undefined, minDelta: number): boolean {
  if (typeof prev !== 'number' || !Number.isFinite(prev)) return true;
  return Number(Math.abs(curr - prev).toFixed(4)) > minDelta;
}

async function fetchForexLive(includeGlobal: boolean) {
  const out: {
    acledaBuy: number | null;
    acledaSell: number | null;
    acledaAsOf: string | null;
    nbcRate: number | null;
    interRate: number | null;
  } = {
    acledaBuy: null,
    acledaSell: null,
    acledaAsOf: null,
    nbcRate: null,
    interRate: null,
  };

  const tasks = [
    fetchWithTimeout('https://www.acledabank.com.kh/kh/eng/ps_cmforeignexchange'),
    fetchWithTimeout('https://www.nbc.gov.kh/english/economic_research/exchange_rate.php'),
    ...(includeGlobal
      ? [
          fetchWithTimeout('https://query1.finance.yahoo.com/v8/finance/chart/KHR=X?interval=1d&range=5d'),
          fetchWithTimeout('https://open.er-api.com/v6/latest/USD'),
        ]
      : []),
  ];

  const [acRes, nbcRes, yfRes, erRes] = await Promise.allSettled(tasks);

  if (acRes?.status === 'fulfilled' && acRes.value.ok) {
    try {
      const html = await acRes.value.text();
      const t1 = html.indexOf('tab-content-1');
      const scope = t1 !== -1 ? html.slice(t1, t1 + 1200) : html;
      const m =
        scope.match(
          /USD\s*\/\s*KHR<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)\s*KHR<\/td>\s*<td[^>]*>\s*([0-9,]+(?:\.[0-9]+)?)\s*KHR/i
        ) ||
        html.match(
          /USD\.png[^<]*<\/td>\s*<td>\s*([0-9,]+(?:\.[0-9]+)?)\s*[^<]*<\/td>\s*<td>\s*([0-9,]+(?:\.[0-9]+)?)/i
        );
      if (m) {
        const b = Number(m[1].replace(/,/g, ''));
        const s = Number(m[2].replace(/,/g, ''));
        if (b > 3000 && s >= b) {
          out.acledaBuy = b;
          out.acledaSell = s;
        }
      }
      const dm = html.match(/The Exchange Rate as of\s*([^<]+)/i);
      if (dm) out.acledaAsOf = dm[1].replace(/&nbsp;/g, ' ').trim();
    } catch {
      // ignore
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
      const j = (await yfRes.value.json()) as {
        chart?: {result?: Array<{meta?: {regularMarketPrice?: number}}>};
      };
      const p = j?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof p === 'number' && p > 3500) out.interRate = Number(p.toFixed(2));
    } catch {
      // ignore
    }
  }

  if (erRes?.status === 'fulfilled' && erRes.value.ok) {
    try {
      const j = (await erRes.value.json()) as {rates?: {KHR?: number}};
      const khr = j?.rates?.KHR;
      if (typeof khr === 'number' && khr > 3500) {
        out.interRate = Number(khr.toFixed(2));
      }
    } catch {
      // ignore
    }
  }

  if (out.nbcRate === null && out.interRate !== null) {
    out.nbcRate = Math.round(out.interRate);
  }
  return out;
}

async function fetchGoldLive(): Promise<number | null> {
  const [spotRes, binRes, yfRes] = await Promise.allSettled([
    fetchWithTimeout('https://api.gold-api.com/price/XAU', {}, 4500),
    fetchWithTimeout(
      'https://api.binance.com/api/v3/klines?symbol=PAXGUSDT&interval=1h&limit=2',
      {},
      4500
    ),
    fetchWithTimeout(
      'https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=1d&range=5d',
      {},
      5500
    ),
  ]);

  if (spotRes.status === 'fulfilled' && spotRes.value.ok) {
    try {
      const j = (await spotRes.value.json()) as {price?: number};
      if (typeof j.price === 'number' && j.price > 1000) {
        return Number(j.price.toFixed(2));
      }
    } catch {
      // ignore
    }
  }

  if (binRes.status === 'fulfilled' && binRes.value.ok) {
    try {
      const k = (await binRes.value.json()) as Array<string[]>;
      if (Array.isArray(k) && k.length > 0) {
        const last = Number(k[k.length - 1][4]);
        if (last > 1000) return Number(last.toFixed(2));
      }
    } catch {
      // ignore
    }
  }

  if (yfRes.status === 'fulfilled' && yfRes.value.ok) {
    try {
      const j = (await yfRes.value.json()) as {
        chart?: {result?: Array<{meta?: {regularMarketPrice?: number}}>};
      };
      const p = j?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof p === 'number' && p > 1000) return Number(p.toFixed(2));
    } catch {
      // ignore
    }
  }

  return null;
}

async function fetchMocFuel(prevState: AutoCheckState) {
  const now = Date.now();
  if (
    prevState.mocAnnouncementUrl &&
    typeof prevState.khEa92 === 'number' &&
    typeof prevState.khDiesel === 'number' &&
    now - lastMocCheckedAt < MOC_CHECK_INTERVAL_MS
  ) {
    return {
      ea92: prevState.khEa92,
      ea95: prevState.khEa95 ?? prevState.khEa92 + 550,
      diesel: prevState.khDiesel,
      announcementUrl: prevState.mocAnnouncementUrl,
      asOf: prevState.mocEffectivePeriod || null,
      source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
    };
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  try {
    const homeResp = await fetchWithTimeout('https://moc.gov.kh/kh', {}, 5500);
    if (!homeResp.ok) return null;
    const unesc = (await homeResp.text()).replace(/\\"/g, '"');
    const m = unesc.match(
      /\{[^{}]*"name":"([^"]*(?:ថ្លៃលក់រាយប្រេងឥន្ធនៈ|ប្រេងឥន្ធនៈនៅតាមស្ថានីយ)[^"]*)"[^{}]*"link":"(https:\/\/moc\.gov\.kh\/[^"]+)"[^{}]*"published_date":"([^"]*)"[^{}]*\}/i
    );
    if (!m) return null;
    lastMocCheckedAt = now;

    const title = m[1];
    const url = m[2];
    const pubDate = m[3] || '';

    if (
      prevState.mocAnnouncementUrl === url &&
      typeof prevState.khEa92 === 'number' &&
      typeof prevState.khDiesel === 'number'
    ) {
      return {
        ea92: prevState.khEa92,
        ea95: prevState.khEa95 ?? prevState.khEa92 + 550,
        diesel: prevState.khDiesel,
        announcementUrl: url,
        asOf: prevState.mocEffectivePeriod || pubDate || null,
        source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
      };
    }

    const artResp = await fetchWithTimeout(url, {}, 6000);
    if (!artResp.ok) return null;
    const imgM = (await artResp.text())
      .replace(/\\"/g, '"')
      .match(/"url":"(https:\/\/s2\.moc\.gov\.kh\/mocspace\/[^"]+\.(?:jpg|jpeg|png|webp))"/i);
    if (!imgM) return null;

    const imgResp = await fetchWithTimeout(imgM[1], {}, 8000);
    if (!imgResp.ok) return null;
    const ct = imgResp.headers.get('content-type') || 'image/jpeg';
    const mimeType = ct.includes('png')
      ? 'image/png'
      : ct.includes('webp')
        ? 'image/webp'
        : 'image/jpeg';
    const b64 = Buffer.from(await imgResp.arrayBuffer()).toString('base64');

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
    const aiResp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [
            {inlineData: {mimeType, data: b64}},
            {
              text: `Read this Cambodia Ministry of Commerce fuel price announcement ("${title}"). Extract final station ceiling prices in KHR/liter as JSON.`,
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
      return {
        ea92: Math.round(g92),
        ea95:
          Number.isFinite(g95Raw) && g95Raw >= g92 && g95Raw <= 13000
            ? Math.round(g95Raw)
            : Math.round(g92) + 550,
        diesel: Math.round(die),
        announcementUrl: url,
        asOf: parsed.effectivePeriod?.trim() || pubDate || null,
        source: 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
      };
    }
  } catch {
    // ignore
  }
  return null;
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
    wti: number | null;
    khEa92: number | null;
    khEa95: number | null;
    khDiesel: number | null;
    khSource: string | null;
    khAsOf: string | null;
    mocAnnouncementUrl: string | null;
  } = {
    brent: null,
    wti: null,
    khEa92: null,
    khEa95: null,
    khDiesel: null,
    khSource: null,
    khAsOf: null,
    mocAnnouncementUrl: null,
  };

  const [bRes, wRes, mocRes] = await Promise.allSettled([
    includeGlobal
      ? fetchWithTimeout('https://query1.finance.yahoo.com/v8/finance/chart/BZ=F?interval=1d&range=5d')
      : Promise.resolve(null),
    includeGlobal
      ? fetchWithTimeout('https://query1.finance.yahoo.com/v8/finance/chart/CL=F?interval=1d&range=5d')
      : Promise.resolve(null),
    fetchMocFuel(prevState),
  ]);

  if (bRes.status === 'fulfilled' && bRes.value && bRes.value.ok) {
    try {
      const j = (await bRes.value.json()) as {
        chart?: {result?: Array<{meta?: {regularMarketPrice?: number}}>};
      };
      const p = j?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof p === 'number' && p > 20) out.brent = Number(p.toFixed(2));
    } catch {
      // ignore
    }
  }

  if (wRes.status === 'fulfilled' && wRes.value && wRes.value.ok) {
    try {
      const j = (await wRes.value.json()) as {
        chart?: {result?: Array<{meta?: {regularMarketPrice?: number}}>};
      };
      const p = j?.chart?.result?.[0]?.meta?.regularMarketPrice;
      if (typeof p === 'number' && p > 20) out.wti = Number(p.toFixed(2));
    } catch {
      // ignore
    }
  }

  if (mocRes.status === 'fulfilled' && mocRes.value) {
    out.khEa92 = mocRes.value.ea92;
    out.khEa95 = mocRes.value.ea95;
    out.khDiesel = mocRes.value.diesel;
    out.khSource = mocRes.value.source;
    out.khAsOf = mocRes.value.asOf;
    out.mocAnnouncementUrl = mocRes.value.announcementUrl;
  } else {
    const [gResp, dResp] = await Promise.allSettled([
      fetchWithTimeout('https://www.globalpetrolprices.com/Cambodia/gasoline_prices/', {}, 8000),
      fetchWithTimeout('https://www.globalpetrolprices.com/Cambodia/diesel_prices/', {}, 8000),
    ]);
    if (gResp.status === 'fulfilled' && gResp.value.ok) {
      const p = parseGppKhr(await gResp.value.text());
      if (p.price !== null) {
        out.khEa92 = p.price;
        out.khEa95 = p.price + 550;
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

async function sendTelegramText(botToken: string, chatId: string, text: string) {
  const resp = await fetch(
    `https://api.telegram.org/bot${botToken}/sendMessage`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    }
  );
  const json = (await resp.json()) as {ok?: boolean; description?: string};
  return {ok: Boolean(resp.ok && json?.ok), error: json?.description};
}

function authorize(req: NextRequest): boolean {
  const secret = (process.env.CRON_SECRET || '').trim();
  if (!secret) return true; // allow when user hasn't set CRON_SECRET yet
  const authHeader = req.headers.get('authorization') || '';
  const urlSecret = new URL(req.url).searchParams.get('secret') || '';
  return authHeader === `Bearer ${secret}` || urlSecret === secret;
}

async function handleAutoCheck(
  req: NextRequest,
  body: {prevState?: AutoCheckState; chatId?: string; dryRun?: boolean; force?: boolean}
) {
  if (!authorize(req)) {
    return NextResponse.json({ok: false, error: 'Unauthorized'}, {status: 401});
  }

  const sp = new URL(req.url).searchParams;
  const dryRun = body.dryRun ?? sp.get('dryRun') === '1';
  const force = body.force ?? sp.get('force') === '1';

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const reqChatId = typeof body.chatId === 'string' ? body.chatId.trim() : '';
  const chatId =
    reqChatId && /^(@[a-zA-Z0-9_]{4,64}|-?[0-9]{5,20})$/.test(reqChatId)
      ? reqChatId
      : (process.env.TELEGRAM_CHAT_ID || '').trim();

  if (!dryRun && (!botToken || !chatId)) {
    return NextResponse.json(
      {
        ok: false,
        needsSecret: true,
        error:
          'សូមកំណត់ TELEGRAM_BOT_TOKEN និង TELEGRAM_CHAT_ID នៅក្នុង Settings > Secrets ជាមុន។',
      },
      {status: 400}
    );
  }

  const prev: AutoCheckState =
    body.prevState && typeof body.prevState === 'object'
      ? {...body.prevState}
      : {...memoryState};
  const next: AutoCheckState = {...prev};
  const nowMs = Date.now();
  const isFirst = !prev.initialized;

  const fxOpen = isAssetMarketOpen('forex', nowMs);
  const goldOpen = isAssetMarketOpen('gold', nowMs);
  const fuelOpen = isAssetMarketOpen('fuel', nowMs);

  const [fx, goldOz, oil] = await Promise.all([
    fetchForexLive(isFirst || force || fxOpen),
    isFirst || force || goldOpen ? fetchGoldLive() : Promise.resolve(null),
    fetchFuelLive(isFirst || force || fuelOpen, prev),
  ]);

  const messages: Array<{topic: 'summary' | 'forex' | 'gold' | 'fuel'; text: string}> = [];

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
    next.initialized = true;
    next.updatedAt = formatIctNow();

    const tael = goldOz !== null ? (goldOz / 31.1035) * 37.5 : null;
    messages.push({
      topic: 'summary',
      text: [
        force ? `📊 សង្ខេបទីផ្សារផ្ទាល់ (Server Auto-Check)` : `✅ បានភ្ជាប់ Server Auto-Check 24/7`,
        `🕒 ${next.updatedAt}`,
        ``,
        `💱 អត្រាប្តូរប្រាក់ (ប្រែប្រួល > ${FOREX_MIN_CHANGE_KHR}៛):`,
        `• ACLEDA: ${fx.acledaBuy !== null ? `${fmtNum(fx.acledaBuy)} / ${fmtNum(fx.acledaSell)} ៛` : '--'}`,
        `• NBC: ${fmtNum(fx.nbcRate)} ៛ | អន្តរជាតិ: ${fmtNum(fx.interRate, 2)} ៛`,
        ``,
        `🏆 មាស (ប្រែប្រួល > $${GOLD_STEP_USD}/oz):`,
        `• XAU/USD: ${goldOz !== null ? `$${fmtNum(goldOz, 2)}/oz` : '--'}${tael !== null ? ` (~$${fmtNum(tael, 2)}/តម្លឹង)` : ''}`,
        ``,
        `⛽ ប្រេង (ប្រែប្រួល > $${OIL_MIN_CHANGE_USD} / > ${KH_FUEL_MIN_CHANGE_KHR}៛):`,
        `• Brent: ${oil.brent !== null ? `$${fmtNum(oil.brent, 2)}` : '--'} | WTI: ${oil.wti !== null ? `$${fmtNum(oil.wti, 2)}` : '--'}`,
        `• កម្ពុជា: EA92 ${fmtNum(oil.khEa92)}៛ | EA95 ${fmtNum(oil.khEa95)}៛ | ម៉ាស៊ូត ${fmtNum(oil.khDiesel)}៛`,
        oil.khSource ? `• ប្រភព: ${oil.khSource}${oil.khAsOf ? ` (${oil.khAsOf})` : ''}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    });
  } else {
    // 1. FOREX: Every real change
    const fxDiffs: string[] = [];
    if (fx.acledaBuy !== null && isDiff(fx.acledaBuy, prev.acledaBuy, FOREX_MIN_CHANGE_KHR)) {
      fxDiffs.push(`• ACLEDA ទិញ: ${fmtDelta(prev.acledaBuy, fx.acledaBuy, 0, '៛')}`);
      next.acledaBuy = fx.acledaBuy;
    }
    if (fx.acledaSell !== null && isDiff(fx.acledaSell, prev.acledaSell, FOREX_MIN_CHANGE_KHR)) {
      fxDiffs.push(`• ACLEDA លក់: ${fmtDelta(prev.acledaSell, fx.acledaSell, 0, '៛')}`);
      next.acledaSell = fx.acledaSell;
    }
    if (fx.nbcRate !== null && isDiff(fx.nbcRate, prev.nbcRate, FOREX_MIN_CHANGE_KHR)) {
      fxDiffs.push(`• NBC: ${fmtDelta(prev.nbcRate, fx.nbcRate, 0, '៛')}`);
      next.nbcRate = fx.nbcRate;
    }
    if (fx.interRate !== null && isDiff(fx.interRate, prev.interRate, FOREX_MIN_CHANGE_KHR)) {
      fxDiffs.push(`• អន្តរជាតិ (USD/KHR): ${fmtDelta(prev.interRate, fx.interRate, 2, '៛')}`);
      next.interRate = fx.interRate;
    }
    if (fxDiffs.length > 0) {
      messages.push({
        topic: 'forex',
        text: [`💱 អត្រាប្តូរប្រាក់ប្រែប្រួល (USD/KHR)`, `🕒 ${formatIctNow()}`, ``, ...fxDiffs].join(
          '\n'
        ),
      });
    }

    // 2. GOLD: Strictly > $50/oz move from anchor
    if (goldOz !== null) {
      if (typeof prev.goldAnchorOz !== 'number') {
        next.goldAnchorOz = goldOz;
      } else {
        const delta = Number((goldOz - prev.goldAnchorOz).toFixed(2));
        if (Math.abs(delta) > GOLD_STEP_USD) {
          const tael = (goldOz / 31.1035) * 37.5;
          messages.push({
            topic: 'gold',
            text: [
              `🏆 មាសប្រែប្រួល ${delta > 0 ? '📈 ឡើង' : '📉 ចុះ'} $${Math.abs(delta).toFixed(2)}/oz (> $${GOLD_STEP_USD})`,
              `🕒 ${formatIctNow()}`,
              ``,
              `• XAU/USD: $${fmtNum(prev.goldAnchorOz, 2)} → $${fmtNum(goldOz, 2)} (${delta > 0 ? '+' : ''}${delta.toFixed(2)}$)`,
              `• តម្លឹងខ្មែរ: $${fmtNum(tael, 2)} / តម្លឹង | $${fmtNum(tael / 10, 2)} / ជី`,
            ].join('\n'),
          });
          next.goldAnchorOz = goldOz;
        }
      }
    }

    // 3. OIL / FUEL: Every real change
    const oilDiffs: string[] = [];
    if (oil.brent !== null && isDiff(oil.brent, prev.brent, OIL_MIN_CHANGE_USD)) {
      oilDiffs.push(`• Brent (BZ=F): ${fmtDelta(prev.brent, oil.brent, 2, '$')}`);
      next.brent = oil.brent;
    }
    if (oil.wti !== null && isDiff(oil.wti, prev.wti, OIL_MIN_CHANGE_USD)) {
      oilDiffs.push(`• WTI (CL=F): ${fmtDelta(prev.wti, oil.wti, 2, '$')}`);
      next.wti = oil.wti;
    }
    if (oil.khEa92 !== null && isDiff(oil.khEa92, prev.khEa92, KH_FUEL_MIN_CHANGE_KHR)) {
      oilDiffs.push(`• សាំង EA92: ${fmtDelta(prev.khEa92, oil.khEa92, 0, '៛')}`);
      next.khEa92 = oil.khEa92;
    }
    if (oil.khEa95 !== null && isDiff(oil.khEa95, prev.khEa95, KH_FUEL_MIN_CHANGE_KHR)) {
      oilDiffs.push(`• សាំង EA95: ${fmtDelta(prev.khEa95, oil.khEa95, 0, '៛')}`);
      next.khEa95 = oil.khEa95;
    }
    if (oil.khDiesel !== null && isDiff(oil.khDiesel, prev.khDiesel, KH_FUEL_MIN_CHANGE_KHR)) {
      oilDiffs.push(`• ម៉ាស៊ូត (Diesel): ${fmtDelta(prev.khDiesel, oil.khDiesel, 0, '៛')}`);
      next.khDiesel = oil.khDiesel;
    }
    if (oil.mocAnnouncementUrl) next.mocAnnouncementUrl = oil.mocAnnouncementUrl;
    if (oil.khAsOf) next.mocEffectivePeriod = oil.khAsOf;

    if (oilDiffs.length > 0) {
      messages.push({
        topic: 'fuel',
        text: [
          `⛽ តម្លៃប្រេងប្រែប្រួល`,
          `🕒 ${formatIctNow()}`,
          ``,
          ...oilDiffs,
          oil.khSource ? `\nប្រភពកម្ពុជា: ${oil.khSource}${oil.khAsOf ? ` (${oil.khAsOf})` : ''}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
      });
    }

    next.updatedAt = formatIctNow();
  }

  const sentResults: Array<{topic: string; ok: boolean; error?: string}> = [];
  if (!dryRun && messages.length > 0) {
    for (const msg of messages) {
      const r = await sendTelegramText(botToken, chatId, msg.text);
      sentResults.push({topic: msg.topic, ok: r.ok, error: r.error});
    }
    // Only commit state updates if sends didn't completely fail
    if (sentResults.some((s) => s.ok)) {
      memoryState = next;
    }
  } else if (!dryRun && messages.length === 0) {
    memoryState = next;
  }

  return NextResponse.json({
    ok: true,
    dryRun,
    marketsOpen: {forex: fxOpen, gold: goldOpen, fuel: fuelOpen},
    checkedAt: formatIctNow(),
    current: {
      forex: fx,
      goldOz,
      fuel: oil,
    },
    triggeredCount: messages.length,
    triggeredTopics: messages.map((m) => m.topic),
    sentResults,
    state: next,
  });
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
      force?: boolean;
    };
    return handleAutoCheck(req, body || {});
  } catch {
    return handleAutoCheck(req, {});
  }
}
