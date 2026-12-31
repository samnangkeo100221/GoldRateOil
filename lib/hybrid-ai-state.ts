import fs from 'node:fs';
import path from 'node:path';
import {GoogleGenAI} from '@google/genai';
import {
  canCallGemini,
  isQuotaExceededError,
  recordGeminiCall,
  recordGeminiQuotaError,
} from '@/lib/gemini-quota';
import {
  PURE_KHMER_SYSTEM_RULE,
  clipAtSentence,
  convertKhmerDigitsToAscii,
  sanitizePureKhmer,
} from '@/lib/khmer-text';
import type {TelegramNewsEntry} from '@/lib/telegram-report';

export const HYBRID_AI_LIMITS = {
  FOREX_MAX_PER_DAY: 10,
  GOLD_MAX_PER_DAY: 20,
  FUEL_MAX_PER_DAY: 1,
  FOREX_COOLDOWN_MS: 60 * 60 * 1000,
  GOLD_COOLDOWN_MS: 45 * 60 * 1000,
  FUEL_COOLDOWN_MS: 20 * 60 * 60 * 1000,
  SPECIAL_GLOBAL_COOLDOWN_MS: 10 * 60 * 1000,
} as const;

export interface HybridAiAssetForecast {
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  targetRange: string;
  keySupport: string;
  keyResistance: string;
  confidencePct: number;
  riskScore: number;
  rationaleKm: string;
  at: string;
}

export interface HybridAiState {
  dayKey: string;
  fxCount: number;
  goldCount: number;
  fuelCount: number;
  lastFxAt: number;
  lastGoldAt: number;
  lastFuelAt: number;
  lastSpecialCallAt: number;
  lastSession: string;
  lastSpecialNewsHash: string;
  summaryKm: string;
  actionKm: string;
  signalPaused: boolean;
  pauseReasonKm: string;
  overallRiskScore: number | null;
  fx: HybridAiAssetForecast | null;
  gold: HybridAiAssetForecast | null;
  fuel: HybridAiAssetForecast | null;
  fuelNextRoundKm: string;
}

export interface HybridSpecialEvents {
  reasons: string[];
  affected: {forex: boolean; gold: boolean; fuel: boolean};
  newsHash: string;
  isSpecial: boolean;
}

export interface HybridAiDisplaySnapshot {
  fxCount: number;
  goldCount: number;
  fuelCount: number;
  fxLimit: number;
  goldLimit: number;
  fuelLimit: number;
  summaryKm: string;
  actionKm: string;
  signalPaused: boolean;
  pauseReasonKm: string;
  overallRiskScore: number | null;
  fx: HybridAiAssetForecast | null;
  gold: HybridAiAssetForecast | null;
  fuel: HybridAiAssetForecast | null;
  fuelNextRoundKm: string;
}

const HYBRID_AI_FILE = path.join('/tmp', 'goldrateoil-hybrid-ai-state.json');

const SPECIAL_EVENT_REGEX =
  /\b(fed|fomc|powell|cpi|pce|nfp|non-?farm|payroll|interest\s*rate|rate\s*cut|rate\s*hike|inflation|ecb|boj|treasury|yield|tariff|war|missile|strike|sanction|opec|recession|gdp)\b|អត្រាការប្រាក់|ធនាគារកណ្តាល|អតិផរណា|សង្គ្រាម|ប្រជុំ\s*fed|ពន្ធគយ|ដំឡើងការប្រាក់|បញ្ចុះការប្រាក់/i;

const globalForHybrid = globalThis as typeof globalThis & {
  __goldRateOilHybridAiState?: HybridAiState;
};

function getIctDayKey(nowMs = Date.now()): string {
  const ict = new Date(nowMs + 7 * 3600 * 1000);
  const y = ict.getUTCFullYear();
  const m = String(ict.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ict.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatIctShortTime(nowMs = Date.now()): string {
  const ict = new Date(nowMs + 7 * 3600 * 1000);
  const dd = String(ict.getUTCDate()).padStart(2, '0');
  const mm = String(ict.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = ict.getUTCFullYear();
  let h = ict.getUTCHours();
  const min = String(ict.getUTCMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'pm' : 'am';
  h = h % 12 || 12;
  return `${dd}-${mm}-${yyyy}, ${h}:${min}${ap}`;
}

function emptyState(dayKey: string): HybridAiState {
  return {
    dayKey,
    fxCount: 0,
    goldCount: 0,
    fuelCount: 0,
    lastFxAt: 0,
    lastGoldAt: 0,
    lastFuelAt: 0,
    lastSpecialCallAt: 0,
    lastSession: '',
    lastSpecialNewsHash: '',
    summaryKm: '',
    actionKm: '',
    signalPaused: false,
    pauseReasonKm: '',
    overallRiskScore: null,
    fx: null,
    gold: null,
    fuel: null,
    fuelNextRoundKm: '',
  };
}

function clip(str: unknown, maxLen: number): string {
  const s = String(str ?? '').trim();
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

function simpleHash(str: string): string {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return String(h);
}

function normalizeBias(v: unknown): 'BULLISH' | 'BEARISH' | 'NEUTRAL' {
  return v === 'BULLISH' || v === 'BEARISH' || v === 'NEUTRAL' ? v : 'NEUTRAL';
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

export function loadHybridAiState(nowMs = Date.now()): HybridAiState {
  const today = getIctDayKey(nowMs);
  if (!globalForHybrid.__goldRateOilHybridAiState) {
    try {
      if (fs.existsSync(HYBRID_AI_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(HYBRID_AI_FILE, 'utf8')) as Partial<HybridAiState>;
        if (parsed && typeof parsed === 'object' && typeof parsed.dayKey === 'string') {
          globalForHybrid.__goldRateOilHybridAiState = {
            ...emptyState(parsed.dayKey),
            ...parsed,
          };
        }
      }
    } catch {
      // ignore corrupted file
    }
  }
  if (!globalForHybrid.__goldRateOilHybridAiState) {
    globalForHybrid.__goldRateOilHybridAiState = emptyState(today);
  }
  const st = globalForHybrid.__goldRateOilHybridAiState;
  if (st.dayKey !== today) {
    st.dayKey = today;
    st.fxCount = 0;
    st.goldCount = 0;
    st.fuelCount = 0;
    st.lastSpecialNewsHash = '';
    saveHybridAiState(st);
  }
  return st;
}

export function saveHybridAiState(st: HybridAiState): void {
  globalForHybrid.__goldRateOilHybridAiState = st;
  try {
    fs.writeFileSync(HYBRID_AI_FILE, JSON.stringify(st), 'utf8');
  } catch {
    // ignore read-only fs
  }
}

export function toHybridAiDisplaySnapshot(st: HybridAiState): HybridAiDisplaySnapshot {
  return {
    fxCount: st.fxCount,
    goldCount: st.goldCount,
    fuelCount: st.fuelCount,
    fxLimit: HYBRID_AI_LIMITS.FOREX_MAX_PER_DAY,
    goldLimit: HYBRID_AI_LIMITS.GOLD_MAX_PER_DAY,
    fuelLimit: HYBRID_AI_LIMITS.FUEL_MAX_PER_DAY,
    summaryKm: st.summaryKm,
    actionKm: st.actionKm,
    signalPaused: st.signalPaused,
    pauseReasonKm: st.pauseReasonKm,
    overallRiskScore: st.overallRiskScore,
    fx: st.fx,
    gold: st.gold,
    fuel: st.fuel,
    fuelNextRoundKm: st.fuelNextRoundKm,
  };
}

export function detectHybridSpecialEvents(params: {
  session: string;
  newsItems: TelegramNewsEntry[];
  goldDelta: number | null;
  goldChangePct: number | null;
  brentChangePct: number | null;
  isNewMocAnnouncement: boolean;
  aiState: HybridAiState;
  nowMs?: number;
}): HybridSpecialEvents {
  const nowMs = params.nowMs ?? Date.now();
  const reasons: string[] = [];
  const affected = {forex: false, gold: false, fuel: false};
  let newsHash = '';

  if (
    params.session &&
    params.aiState.lastSession &&
    params.session !== params.aiState.lastSession
  ) {
    reasons.push(`ប្តូរ Session: ${params.aiState.lastSession} → ${params.session}`);
    affected.forex = true;
    affected.gold = true;
  }

  const matchedTitles = (params.newsItems || [])
    .map((n) => n.title.trim())
    .filter((t) => t && SPECIAL_EVENT_REGEX.test(t));
  if (matchedTitles.length > 0) {
    newsHash = simpleHash(matchedTitles.join('|'));
    if (newsHash !== params.aiState.lastSpecialNewsHash) {
      reasons.push(`ព្រឹត្តិការណ៍សំខាន់ (${clip(matchedTitles[0], 48)})`);
      affected.forex = true;
      affected.gold = true;
      if (/opec|oil|brent|wti|war|missile|sanction|ប្រេង|សង្គ្រាម/i.test(matchedTitles.join(' '))) {
        affected.fuel = true;
      }
    }
  }

  if (params.goldDelta !== null && Math.abs(params.goldDelta) >= 50) {
    reasons.push('មាសប្រែប្រួលខ្លាំង (≥$50)');
    affected.gold = true;
  } else if (params.goldChangePct !== null && Math.abs(params.goldChangePct) >= 1.2) {
    affected.gold = true;
  }
  if (params.brentChangePct !== null && Math.abs(params.brentChangePct) >= 2.0) {
    affected.fuel = true;
  }
  if (params.isNewMocAnnouncement) {
    reasons.push('សេចក្តីប្រកាសប្រេង MoC ថ្មី');
    affected.fuel = true;
  }

  const throttled =
    nowMs - (params.aiState.lastSpecialCallAt || 0) <
    HYBRID_AI_LIMITS.SPECIAL_GLOBAL_COOLDOWN_MS;
  return {
    reasons,
    affected,
    newsHash,
    isSpecial: reasons.length > 0 && !throttled,
  };
}

function buildForecastJsonSchema() {
  return {
    type: 'object',
    properties: {
      bias: {type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL']},
      targetRange: {type: 'string'},
      keySupport: {type: 'string'},
      keyResistance: {type: 'string'},
      confidencePct: {type: 'integer'},
      rationaleKm: {type: 'string'},
    },
    required: [
      'bias',
      'targetRange',
      'keySupport',
      'keyResistance',
      'confidencePct',
      'rationaleKm',
    ],
  };
}

export async function runHybridDeepAiIfNeeded(params: {
  isFirstRun: boolean;
  force: boolean;
  fxTriggered: boolean;
  goldTriggered: boolean;
  isNewMocAnnouncement: boolean;
  special: HybridSpecialEvents;
  aiState: HybridAiState;
  market: {
    session: string;
    goldOz: number | null;
    goldDelta?: number | null;
    goldChangePct?: number | null;
    acledaBuy: number | null;
    acledaSell: number | null;
    acledaAsOf?: string | null;
    nbcRate: number | null;
    interRate: number | null;
    brentOil: number | null;
    brentChangePct?: number | null;
    wtiOil: number | null;
    khGasoline: number | null;
    khDiesel: number | null;
    khFuelAsOf?: string | null;
    ictSummary: string;
    headlines: string[];
  };
  nowMs?: number;
}): Promise<{updated: boolean; focusAsset: string; chargeAssets: Array<'FOREX' | 'GOLD' | 'FUEL'>}> {
  const nowMs = params.nowMs ?? Date.now();
  const st = params.aiState;
  const chargeAssets: Array<'FOREX' | 'GOLD' | 'FUEL'> = [];

  const fxEligible =
    params.force ||
    params.isFirstRun ||
    (params.special.isSpecial && params.special.affected.forex) ||
    params.fxTriggered;
  const goldEligible =
    params.force ||
    params.isFirstRun ||
    (params.special.isSpecial && params.special.affected.gold) ||
    params.goldTriggered;
  const fuelEligible =
    params.isFirstRun ||
    params.isNewMocAnnouncement ||
    (params.special.isSpecial && params.special.affected.fuel) ||
    (params.force && st.fuelCount < HYBRID_AI_LIMITS.FUEL_MAX_PER_DAY);

  const fxCooldownOk =
    params.special.isSpecial ||
    params.force ||
    params.isFirstRun ||
    nowMs - st.lastFxAt >= HYBRID_AI_LIMITS.FOREX_COOLDOWN_MS;
  const goldCooldownOk =
    params.special.isSpecial ||
    params.force ||
    params.isFirstRun ||
    nowMs - st.lastGoldAt >= HYBRID_AI_LIMITS.GOLD_COOLDOWN_MS;
  const fuelCooldownOk =
    params.isFirstRun ||
    params.isNewMocAnnouncement ||
    nowMs - st.lastFuelAt >= HYBRID_AI_LIMITS.FUEL_COOLDOWN_MS;

  if (fxEligible && fxCooldownOk && st.fxCount < HYBRID_AI_LIMITS.FOREX_MAX_PER_DAY) {
    chargeAssets.push('FOREX');
  }
  if (goldEligible && goldCooldownOk && st.goldCount < HYBRID_AI_LIMITS.GOLD_MAX_PER_DAY) {
    chargeAssets.push('GOLD');
  }
  if (fuelEligible && fuelCooldownOk && st.fuelCount < HYBRID_AI_LIMITS.FUEL_MAX_PER_DAY) {
    chargeAssets.push('FUEL');
  }

  if (chargeAssets.length === 0) {
    return {updated: false, focusAsset: 'NONE', chargeAssets: []};
  }

  const quota = canCallGemini('ai_analysis');
  if (!quota.allowed) {
    return {updated: false, focusAsset: 'NONE', chargeAssets: []};
  }

  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    return {updated: false, focusAsset: 'NONE', chargeAssets: []};
  }

  // Batch into ONE Gemini request ('ALL') when multiple assets need AI on the same minute.
  const focusAsset =
    chargeAssets.length > 1 ? 'ALL' : chargeAssets[0] === 'FUEL' ? 'OIL' : chargeAssets[0];

  const taelUsd =
    params.market.goldOz !== null
      ? Number(((params.market.goldOz / 31.1034768) * 37.5).toFixed(2))
      : null;

  const acledaSpread =
    params.market.acledaBuy !== null && params.market.acledaSell !== null
      ? Number((params.market.acledaSell - params.market.acledaBuy).toFixed(0))
      : null;
  const acledaVsForexGap =
    params.market.interRate !== null && params.market.acledaSell !== null
      ? Number((params.market.interRate - params.market.acledaSell).toFixed(2))
      : null;
  const dieselMinusGasoline =
    params.market.khGasoline !== null && params.market.khDiesel !== null
      ? Number((params.market.khDiesel - params.market.khGasoline).toFixed(0))
      : null;

  const prompt = `អ្នកជាអ្នកវិភាគហិរញ្ញវត្ថុជាន់ខ្ពស់សម្រាប់ទីផ្សារកម្ពុជា និងអន្តរជាតិ (XAU/USD, USD/KHR ACLEDA/NBC, Brent/WTI & ប្រេង MoC)។
វិភាគសម្រាប់រយៈពេល 24 ម៉ោងខាងមុខ (focusAsset: ${focusAsset}) ផ្អែកលើទិន្នន័យផ្ទាល់ខាងក្រោម (ហាមប្រឌិតតម្លៃខុសឆ្ងាយពីតម្លៃពិត)៖
${JSON.stringify(
    {
      ...params.market,
      acledaSpread,
      acledaVsForexGap,
      dieselMinusGasoline,
      taelUsd,
      specialEvents: params.special.reasons,
      headlines: params.market.headlines.slice(0, 6),
    },
    null,
    2
  )}

ច្បាប់តឹងរ៉ឹង៖
- សរសេរជាភាសាខ្មែរសុទ្ធ 100% ងាយយល់ ច្បាស់ៗ និងលម្អិត (ហាមដាច់ខាតកុំលាយភាសាថៃ ឡាវ ចិន ឬអក្សរបរទេសផ្សេងៗ)។
- ប្រើលេខអារ៉ាប់ (0-9) គ្រប់ទីកន្លែង (ឧ. 4,081 / 4,096, $3,561.23, -2.54%) កុំលាយលេខខ្មែរ។
- បើ brentChangePct ឬ goldChangePct ជាលេខអវិជ្ជមាន (-) ត្រូវពន្យល់ឱ្យត្រូវតាមការធ្លាក់ចុះពិត កុំសរសេរផ្ទុយថា "ងើបឡើង"។
- ឆ្លើយតបជា JSON៖
  • summaryKm (3–4 ប្រយោគលម្អិត ពន្យល់ស្ថានភាពទីផ្សារទាំង 3 យ៉ាងច្បាស់៖ មាស, អត្រា ACLEDA & Forex, និងប្រេងក្នុងស្រុក MoC + ពិភពលោក)
  • overallRiskScore / goldRiskScore / usdRiskScore / oilRiskScore (1–10)
  • signalPaused (true បើហានិភ័យ >= 7 ឬព័ត៌មានធំ), pauseReasonKm (ពន្យល់ច្បាស់ 1–2 ប្រយោគ)
  • fuelNextRoundForecastKm (ពន្យល់ច្បាស់ 2–3 ប្រយោគ ពីតម្លៃប្រេងក្នុងស្រុកកម្ពុជា EA92 & ម៉ាស៊ូត MoC បច្ចុប្បន្ន, គម្លាតម៉ាស៊ូត-សាំង, និងឥទ្ធិពល Brent/WTI + USD/KHR លើតម្លៃ MoC ជុំបន្ទាប់ ថ្ងៃទី 1/11/21)
  • actionRecommendationKm (អនុសាសន៍ជាក់ស្តែង ច្បាស់ៗ ងាយអនុវត្ត 2–3 ប្រយោគ៖ ទំហំ Lot, SL/Break-even, ចំណុចរង់ចាំ FVG និងការប្តូរប្រាក់ ACLEDA)
  • forexForecast.rationaleKm (ត្រូវតែវិភាគទាំងអត្រាធនាគារអេស៊ីលីដា ACLEDA ទិញ/លក់, គម្លាតទិញ-លក់ (Spread), គម្លាត ACLEDA ធៀប Forex អន្តរជាតិ និងការណែនាំសម្រាប់អ្នកចង់ប្តូរ USD↔KHR នៅធនាគារ!)
  • oilForecast.rationaleKm (ត្រូវតែវិភាគទាំងតម្លៃប្រេងក្នុងស្រុកកម្ពុជា EA92 & ម៉ាស៊ូត ពី MoC, គម្លាតម៉ាស៊ូត-សាំង, និងឥទ្ធិពល Brent/WTI % ប្រែប្រួលពិត!)
  • goldForecast.rationaleKm (ពន្យល់លម្អិត 2 ប្រយោគច្បាស់ៗពីមូលហេតុ និងកម្រិតតម្លៃសំខាន់)។`;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });
    recordGeminiCall('ai_analysis');
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction: PURE_KHMER_SYSTEM_RULE,
      generation_config: {
        thinking_level: 'minimal',
      },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            summaryKm: {type: 'string'},
            goldRiskScore: {type: 'integer'},
            usdRiskScore: {type: 'integer'},
            oilRiskScore: {type: 'integer'},
            overallRiskScore: {type: 'integer'},
            signalPaused: {type: 'boolean'},
            pauseReasonKm: {type: 'string'},
            fuelNextRoundForecastKm: {type: 'string'},
            actionRecommendationKm: {type: 'string'},
            goldForecast: buildForecastJsonSchema(),
            forexForecast: buildForecastJsonSchema(),
            oilForecast: buildForecastJsonSchema(),
          },
          required: [
            'summaryKm',
            'goldRiskScore',
            'usdRiskScore',
            'oilRiskScore',
            'overallRiskScore',
            'signalPaused',
            'pauseReasonKm',
            'fuelNextRoundForecastKm',
            'actionRecommendationKm',
            'goldForecast',
            'forexForecast',
            'oilForecast',
          ],
        },
      },
      store: false,
    });

    const rawText = (interaction.output_text ?? '').trim();
    if (!rawText) return {updated: false, focusAsset, chargeAssets};
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const at = formatIctShortTime(nowMs);

    const parseFc = (
      raw: unknown,
      riskRaw: unknown
    ): HybridAiAssetForecast | null => {
      if (!raw || typeof raw !== 'object') return null;
      const r = raw as Record<string, unknown>;
      return {
        bias: normalizeBias(r.bias),
        targetRange: convertKhmerDigitsToAscii(sanitizePureKhmer(r.targetRange || '--')) || '--',
        keySupport: convertKhmerDigitsToAscii(sanitizePureKhmer(r.keySupport || '--')) || '--',
        keyResistance: convertKhmerDigitsToAscii(sanitizePureKhmer(r.keyResistance || '--')) || '--',
        confidencePct: clampInt(r.confidencePct, 25, 95, 60),
        riskScore: clampInt(riskRaw, 1, 10, 5),
        rationaleKm: clipAtSentence(r.rationaleKm, 600),
        at,
      };
    };

    st.summaryKm = clipAtSentence(parsed.summaryKm, 1100);
    st.actionKm = clipAtSentence(parsed.actionRecommendationKm, 600);
    st.signalPaused = Boolean(parsed.signalPaused);
    st.pauseReasonKm = clipAtSentence(parsed.pauseReasonKm, 360);
    st.overallRiskScore = clampInt(parsed.overallRiskScore, 1, 10, 5);

    if (chargeAssets.includes('FOREX')) {
      st.fxCount += 1;
      st.lastFxAt = nowMs;
      st.fx = parseFc(parsed.forexForecast, parsed.usdRiskScore);
    }
    if (chargeAssets.includes('GOLD')) {
      st.goldCount += 1;
      st.lastGoldAt = nowMs;
      st.gold = parseFc(parsed.goldForecast, parsed.goldRiskScore);
    }
    if (chargeAssets.includes('FUEL')) {
      st.fuelCount += 1;
      st.lastFuelAt = nowMs;
      st.fuel = parseFc(parsed.oilForecast, parsed.oilRiskScore);
      st.fuelNextRoundKm = clipAtSentence(parsed.fuelNextRoundForecastKm, 600);
    }

    if (params.special.newsHash) {
      st.lastSpecialNewsHash = params.special.newsHash;
    }
    st.lastSpecialCallAt = nowMs;
    saveHybridAiState(st);
    return {updated: true, focusAsset, chargeAssets};
  } catch (err) {
    if (isQuotaExceededError(err)) {
      recordGeminiQuotaError('ai_analysis', err);
    }
    console.error(
      '[hybrid-ai] error:',
      (err instanceof Error ? err.message : String(err)).slice(0, 180)
    );
    return {updated: false, focusAsset, chargeAssets};
  }
}
