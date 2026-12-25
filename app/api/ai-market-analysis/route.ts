import {NextRequest, NextResponse} from 'next/server';
import {GoogleGenAI, Type} from '@google/genai';
import {
  canCallGemini,
  getGeminiQuotaStatus,
  isQuotaExceededError,
  recordGeminiCall,
  recordGeminiQuotaError,
} from '@/lib/gemini-quota';

const ANALYSIS_CACHE_TTL_MS = 60 * 1000;
const analysisCache = new Map<string, {ts: number; analysis: Record<string, unknown>}>();

function getGeminiClient() {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildQuantitativeFallback(
  body: Record<string, unknown>,
  horizon: '24H' | '7D' | '30D'
) {
  const goldOz = typeof body?.goldOz === 'number' ? body.goldOz : null;
  const interRate = typeof body?.interRate === 'number' ? body.interRate : null;
  const acledaBuy = typeof body?.acledaBuy === 'number' ? body.acledaBuy : null;
  const acledaSell = typeof body?.acledaSell === 'number' ? body.acledaSell : null;
  const dxyChangePct =
    typeof body?.dxyChangePct === 'number' ? body.dxyChangePct : null;
  const brentOil = typeof body?.brentOil === 'number' ? body.brentOil : null;
  const khGasoline =
    typeof body?.khGasoline === 'number' ? body.khGasoline : null;
  const khDiesel = typeof body?.khDiesel === 'number' ? body.khDiesel : null;

  const usdSent: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    dxyChangePct !== null
      ? dxyChangePct > 0.25
        ? 'BULLISH'
        : dxyChangePct < -0.25
          ? 'BEARISH'
          : 'NEUTRAL'
      : 'NEUTRAL';
  const goldSent: 'BULLISH' | 'BEARISH' | 'NEUTRAL' =
    usdSent === 'BULLISH'
      ? 'BEARISH'
      : usdSent === 'BEARISH'
        ? 'BULLISH'
        : 'NEUTRAL';

  return {
    summaryKm: `⚠️ មិនអាចហៅ Gemini AI បានបណ្ដោះអាសន្ន (គ្មាន GEMINI_API_KEY ឬ Quota ពេញ) — ខាងក្រោមជាតម្លៃទីផ្សារផ្ទាល់ពិតប្រាកដតែប៉ុណ្ណោះ (គ្មានការទស្សន៍ទាយក្លែងក្លាយ)៖ មាស ${goldOz !== null ? `$${goldOz.toFixed(2)}/oz` : '--'} · USD/KHR ${interRate !== null ? `${interRate.toFixed(2)}៛` : '--'} · Brent ${brentOil !== null ? `$${brentOil.toFixed(2)}` : '--'}។`,
    goldSentiment: goldSent,
    usdSentiment: usdSent,
    oilSentiment: 'NEUTRAL' as const,
    goldRiskScore: 0,
    usdRiskScore: 0,
    oilRiskScore: 0,
    overallRiskScore: 0,
    signalPaused: false,
    pauseReasonKm:
      'សូមពិនិត្យ GEMINI_API_KEY និង Quota លើ Server ដើម្បីបើកការវិភាគ AI និង Risk Filter ផ្ទាល់។',
    fuelNextRoundForecastKm:
      khGasoline !== null && khDiesel !== null
        ? `តម្លៃផ្លូវការបច្ចុប្បន្ននៅកម្ពុជា៖ សាំង ${khGasoline.toLocaleString()}៛ · ម៉ាស៊ូត ${khDiesel.toLocaleString()}៛ — តាមដាន Brent ${brentOil !== null ? `$${brentOil.toFixed(2)}` : '--'} និងសេចក្ដីប្រកាស MoC ជុំបន្ទាប់ (ថ្ងៃទី ១/១១/២១)។`
        : 'តាមដាន Brent/WTI និងសេចក្ដីប្រកាស MOC ជុំបន្ទាប់ (ថ្ងៃទី ១/១១/២១)។',
    actionRecommendationKm:
      'រង់ចាំការបញ្ជាក់ពីតម្លៃផ្ទាល់ និងកំណត់ Stop-Loss មុនពេលចូលទីផ្សារ (មិនមានការព្យាករណ៍ AI ពេល Quota ពេញ)។',
    horizon,
    keyDriversKm: [
      `តម្លៃមាសអន្តរជាតិ (XAU/USD): ${goldOz !== null ? `$${goldOz.toFixed(2)}/oz` : '--'}`,
      `អត្រា ACLEDA: ${acledaBuy !== null && acledaSell !== null ? `${acledaBuy} / ${acledaSell} KHR` : '--'}`,
      `ប្រេង Brent: ${brentOil !== null ? `$${brentOil.toFixed(2)}/bbl` : '--'}`,
      'គ្មានតួលេខព្យាករណ៍ក្លែងក្លាយត្រូវបានបង្កើតទេ។',
    ],
    customAnswerKm:
      'មិនទាន់អាចឆ្លើយសំណួរ AI បានទេនៅពេលនេះ (ពិនិត្យ GEMINI_API_KEY ឬ Quota Limit)។',
    goldForecast: {
      bias: goldSent,
      targetRange: '--',
      keySupport: '--',
      keyResistance: '--',
      confidencePct: 0,
      rationaleKm: 'មិនមានការទស្សន៍ទាយ AI ទេ (ប្រើតែតម្លៃផ្ទាល់ពិតប្រាកដ)។',
    },
    forexForecast: {
      bias: usdSent,
      targetRange: '--',
      keySupport: '--',
      keyResistance: '--',
      confidencePct: 0,
      rationaleKm: 'មិនមានការទស្សន៍ទាយ AI ទេ (ប្រើតែតម្លៃផ្ទាល់ពិតប្រាកដ)។',
    },
    oilForecast: {
      bias: 'NEUTRAL' as const,
      targetRange: '--',
      keySupport: '--',
      keyResistance: '--',
      confidencePct: 0,
      rationaleKm: 'មិនមានការទស្សន៍ទាយ AI ទេ (ប្រើតែតម្លៃផ្ទាល់ពិតប្រាកដ)។',
    },
    analyzedAt: new Date().toISOString(),
  };
}

function normalizeSentiment(v: unknown): 'BULLISH' | 'BEARISH' | 'NEUTRAL' {
  return v === 'BULLISH' || v === 'BEARISH' || v === 'NEUTRAL' ? v : 'NEUTRAL';
}

function clampInt(v: unknown, min: number, max: number, fallback: number) {
  const n = Math.round(Number(v));
  if (!isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function buildForecastSchema() {
  return {
    type: Type.OBJECT,
    properties: {
      bias: {
        type: Type.STRING,
        enum: ['BULLISH', 'BEARISH', 'NEUTRAL'],
      },
      targetRange: {type: Type.STRING},
      keySupport: {type: Type.STRING},
      keyResistance: {type: Type.STRING},
      confidencePct: {type: Type.INTEGER},
      rationaleKm: {type: Type.STRING},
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

export async function POST(req: NextRequest) {
  let reqBody: Record<string, unknown> = {};
  let reqHorizon: '24H' | '7D' | '30D' = '7D';
  try {
    const body = (await req.json()) as Record<string, unknown>;
    reqBody = body || {};
    const rawHorizon = String(body?.horizon || '7D').toUpperCase();
    const horizon: '24H' | '7D' | '30D' =
      rawHorizon === '24H' || rawHorizon === '30D' ? rawHorizon : '7D';
    reqHorizon = horizon;

    const ai = getGeminiClient();
    if (!ai) {
      return NextResponse.json({
        ok: true,
        fallback: true,
        missingApiKey: true,
        warning:
          'មិនទាន់បានកំណត់ GEMINI_API_KEY លើ Server (AI Studio: Settings > Secrets · Vercel: Environment Variables) — បង្ហាញតែតម្លៃផ្ទាល់ពិតប្រាកដ។',
        geminiQuota: getGeminiQuotaStatus(),
        analysis: buildQuantitativeFallback(body, horizon),
      });
    }
    const focusAsset =
      typeof body?.focusAsset === 'string'
        ? body.focusAsset.slice(0, 20)
        : 'ALL';
    const customQuestion =
      typeof body?.customQuestion === 'string'
        ? body.customQuestion.trim().slice(0, 400)
        : '';

    const cacheKey = `${horizon}:${focusAsset}:${body?.goldOz ?? ''}:${body?.interRate ?? ''}:${body?.brentOil ?? ''}`;
    if (!customQuestion) {
      const hit = analysisCache.get(cacheKey);
      if (hit && Date.now() - hit.ts < ANALYSIS_CACHE_TTL_MS) {
        return NextResponse.json({
          ok: true,
          cached: true,
          geminiQuota: getGeminiQuotaStatus(),
          analysis: hit.analysis,
        });
      }
    }

    const quota = canCallGemini('ai_analysis');
    if (!quota.allowed) {
      const waitNote = quota.retryAfterSec
        ? ` (សូមរង់ចាំ ${quota.retryAfterSec} វិនាទី)`
        : '';
      const warnMsg = `បានផ្អាកការហៅ Gemini AI បណ្ដោះអាសន្នដើម្បីការពារ Quota (${quota.reason})${waitNote}។`;
      return NextResponse.json({
        ok: true,
        fallback: true,
        quotaLimited: true,
        warning: warnMsg,
        geminiQuota: getGeminiQuotaStatus(),
        analysis: {
          ...buildQuantitativeFallback(body, horizon),
          summaryKm: `⚠️ ${warnMsg}`,
        },
      });
    }

    const marketContext = {
      horizon,
      focusAsset,
      customQuestion,
      goldOz: body?.goldOz ?? null,
      taelUsd: body?.taelUsd ?? null,
      taelKhr: body?.taelKhr ?? null,
      acledaBuy: body?.acledaBuy ?? null,
      acledaSell: body?.acledaSell ?? null,
      nbcRate: body?.nbcRate ?? null,
      interRate: body?.interRate ?? null,
      dxyPrice: body?.dxyPrice ?? null,
      dxyChangePct: body?.dxyChangePct ?? null,
      us10yYield: body?.us10yYield ?? null,
      brentOil: body?.brentOil ?? null,
      wtiOil: body?.wtiOil ?? null,
      khGasoline: body?.khGasoline ?? null,
      khDiesel: body?.khDiesel ?? null,
      recentSeriesSummary:
        typeof body?.recentSeriesSummary === 'string'
          ? body.recentSeriesSummary.slice(0, 500)
          : '',
      ictSummary:
        typeof body?.ictSummary === 'string'
          ? body.ictSummary.slice(0, 600)
          : '',
      economicEvents: Array.isArray(body?.economicEvents)
        ? body.economicEvents.slice(0, 7)
        : [],
      headlines: Array.isArray(body?.headlines)
        ? body.headlines.slice(0, 8)
        : [],
    };

    const horizonLabelKm =
      horizon === '24H'
        ? '២៤ ម៉ោងខាងមុខ (Short-Term Intraday)'
        : horizon === '30D'
          ? '៣០ ថ្ងៃខាងមុខ (Monthly Macro)'
          : '៧ ថ្ងៃខាងមុខ (Weekly Swing)';

    const prompt = `អ្នកជាអ្នកវិភាគហិរញ្ញវត្ថុ និងព្យាករណ៍ទីផ្សារជាន់ខ្ពស់សម្រាប់ទីផ្សារកម្ពុជា និងអន្តរជាតិ (XAU/USD & មាសតម្លឹងកម្ពុជា, USD/KHR ACLEDA/NBC, DXY, US10Y, WTI/Brent & ប្រេងកម្ពុជា)។
សូមវិភាគ និងព្យាករណ៍សម្រាប់រយៈពេល៖ ${horizonLabelKm} ដោយផ្អែកលើទិន្នន័យផ្ទាល់ខាងក្រោម (កុំប្រឌិតតម្លៃខុសឆ្ងាយពីតម្លៃផ្ទាល់)៖

${JSON.stringify(marketContext, null, 2)}

${
  customQuestion
    ? `សំណួរពិសេសពីអ្នកប្រើប្រាស់៖ "${customQuestion}" — សូមឆ្លើយឱ្យចំសំណួរនៅក្នុង customAnswerKm ជាភាសាខ្មែរ។`
    : 'ប្រសិនបើគ្មានសំណួរពិសេស សូមសរសេរចំណុចសំខាន់គួរប្រយ័ត្នបំផុតថ្ងៃនេះនៅក្នុង customAnswerKm។'
}

តម្រូវការឆ្លើយតបជា JSON ត្រឹមត្រូវ ១០០% ជាភាសាខ្មែរ (ខ្លី ច្បាស់លាស់ និងអនុវត្តបានភ្លាម)៖
- summaryKm: សង្ខេបស្ថានភាពទីផ្សារ Actual vs Forecast និងឥទ្ធិពលម៉ាក្រូលើមាស ដុល្លារ និងប្រេង (២-៤ ប្រយោគ)។
- goldSentiment / usdSentiment / oilSentiment: ជ្រើសរើស BULLISH, BEARISH ឬ NEUTRAL។
- goldRiskScore / usdRiskScore / oilRiskScore / overallRiskScore: ពិន្ទុហានិភ័យចាប់ពី 1 ដល់ 10។
- signalPaused: true ប្រសិនបើមានព័ត៌មានក្រហមជិតចេញ/ទើបចេញ ឬហានិភ័យ >= 7 (Judas Swing / High Volatility) ដែលគួរផ្អាក Entry រហូតមានការបញ្ជាក់ Liquidity Sweep + MSS + FVG។
- pauseReasonKm: ហេតុផលខ្លីជាភាសាខ្មែរសម្រាប់ AI Risk Filter។
- fuelNextRoundForecastKm: ការព្យាករណ៍និន្នាការឡើង/ចុះនៃតម្លៃប្រេងកម្ពុជានៅជុំបន្ទាប់ (ថ្ងៃទី ១/១១/២១) ផ្អែកលើ WTI/Brent និង USD/KHR។
- actionRecommendationKm: អនុសាសន៍គ្រប់គ្រងហានិភ័យ (កាត់បន្ថយ Lot, រំកិល SL មក Break-even ឬរង់ចាំ FVG)។
- keyDriversKm: បញ្ជីកត្តាជំរុញទីផ្សារសំខាន់ៗ ៣–៤ ចំណុចខ្លីៗជាភាសាខ្មែរ។
- goldForecast / forexForecast / oilForecast: ព្យាករណ៍តម្លៃគោលដៅ (targetRange ប្រើខ្នាតត្រឹមត្រូវ ឧ. "$3,020 – $3,080 / oz", "4,010 – 4,045 ៛", "$72.5 – $76.0 / bbl"), keySupport, keyResistance, confidencePct (35–95), និង rationaleKm (១–២ ប្រយោគខ្លី)។
- customAnswerKm: ចម្លើយផ្ទាល់សម្រាប់សំណួរអ្នកប្រើប្រាស់ ឬចំណុចសង្កត់ធ្ងន់សម្រាប់ថ្ងៃនេះ។`;

    let response;
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        recordGeminiCall('ai_analysis');
        response = await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: prompt,
          config: {
            systemInstruction:
              'You are a senior institutional financial analyst and market forecaster for Cambodia and global markets. Respond strictly in valid JSON matching the schema with accurate Khmer financial terminology grounded strictly in the provided live market prices.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                summaryKm: {type: Type.STRING},
                goldSentiment: {
                  type: Type.STRING,
                  enum: ['BULLISH', 'BEARISH', 'NEUTRAL'],
                },
                usdSentiment: {
                  type: Type.STRING,
                  enum: ['BULLISH', 'BEARISH', 'NEUTRAL'],
                },
                oilSentiment: {
                  type: Type.STRING,
                  enum: ['BULLISH', 'BEARISH', 'NEUTRAL'],
                },
                goldRiskScore: {type: Type.INTEGER},
                usdRiskScore: {type: Type.INTEGER},
                oilRiskScore: {type: Type.INTEGER},
                overallRiskScore: {type: Type.INTEGER},
                signalPaused: {type: Type.BOOLEAN},
                pauseReasonKm: {type: Type.STRING},
                fuelNextRoundForecastKm: {type: Type.STRING},
                actionRecommendationKm: {type: Type.STRING},
                keyDriversKm: {
                  type: Type.ARRAY,
                  items: {type: Type.STRING},
                },
                customAnswerKm: {type: Type.STRING},
                goldForecast: buildForecastSchema(),
                forexForecast: buildForecastSchema(),
                oilForecast: buildForecastSchema(),
              },
              required: [
                'summaryKm',
                'goldSentiment',
                'usdSentiment',
                'oilSentiment',
                'goldRiskScore',
                'usdRiskScore',
                'oilRiskScore',
                'overallRiskScore',
                'signalPaused',
                'pauseReasonKm',
                'fuelNextRoundForecastKm',
                'actionRecommendationKm',
                'keyDriversKm',
                'customAnswerKm',
                'goldForecast',
                'forexForecast',
                'oilForecast',
              ],
            },
          },
        });
        break;
      } catch (err) {
        lastError = err;
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    }

    if (!response) {
      throw lastError ?? new Error('Gemini API request failed');
    }

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return NextResponse.json(
        {ok: false, error: 'Gemini API មិនបានបញ្ជូនលទ្ធផលត្រឡប់មកវិញទេ។'},
        {status: 502}
      );
    }

    const parsed = JSON.parse(rawText);
    const parseForecast = (raw: Record<string, unknown> | undefined) => ({
      bias: normalizeSentiment(raw?.bias),
      targetRange: String(raw?.targetRange || '--'),
      keySupport: String(raw?.keySupport || '--'),
      keyResistance: String(raw?.keyResistance || '--'),
      confidencePct: clampInt(raw?.confidencePct, 25, 95, 60),
      rationaleKm: String(raw?.rationaleKm || ''),
    });

    const analysisPayload = {
      summaryKm: String(parsed.summaryKm || ''),
      goldSentiment: normalizeSentiment(parsed.goldSentiment),
      usdSentiment: normalizeSentiment(parsed.usdSentiment),
      oilSentiment: normalizeSentiment(parsed.oilSentiment),
      goldRiskScore: clampInt(parsed.goldRiskScore, 1, 10, 5),
      usdRiskScore: clampInt(parsed.usdRiskScore, 1, 10, 5),
      oilRiskScore: clampInt(parsed.oilRiskScore, 1, 10, 5),
      overallRiskScore: clampInt(parsed.overallRiskScore, 1, 10, 5),
      signalPaused: Boolean(parsed.signalPaused),
      pauseReasonKm: String(parsed.pauseReasonKm || ''),
      fuelNextRoundForecastKm: String(parsed.fuelNextRoundForecastKm || ''),
      actionRecommendationKm: String(parsed.actionRecommendationKm || ''),
      horizon,
      keyDriversKm: Array.isArray(parsed.keyDriversKm)
        ? parsed.keyDriversKm.slice(0, 5).map((x: unknown) => String(x))
        : [],
      customAnswerKm: String(parsed.customAnswerKm || ''),
      goldForecast: parseForecast(parsed.goldForecast),
      forexForecast: parseForecast(parsed.forexForecast),
      oilForecast: parseForecast(parsed.oilForecast),
      analyzedAt: new Date().toISOString(),
    };

    if (!customQuestion) {
      analysisCache.set(cacheKey, {ts: Date.now(), analysis: analysisPayload});
    }

    return NextResponse.json({
      ok: true,
      cached: false,
      geminiQuota: getGeminiQuotaStatus(),
      analysis: analysisPayload,
    });
  } catch (err: unknown) {
    const rawMsg =
      err instanceof Error ? err.message : 'មានបញ្ហាក្នុងការវិភាគ Gemini AI';
    const isAuthErr = /API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(rawMsg);
    const isQuotaErr = isQuotaExceededError(err);
    if (isQuotaErr) {
      recordGeminiQuotaError('ai_analysis', err);
      const warnMsg =
        'Gemini API ឈានដល់កម្រិតកំណត់ (Quota Limit 429) — បានបើក Cooldown ការពារ Quota ហើយបង្ហាញតែតម្លៃទីផ្សារផ្ទាល់។';
      return NextResponse.json({
        ok: true,
        fallback: true,
        quotaLimited: true,
        warning: warnMsg,
        geminiQuota: getGeminiQuotaStatus(),
        analysis: {
          ...buildQuantitativeFallback(reqBody, reqHorizon),
          summaryKm: `⚠️ ${warnMsg}`,
        },
      });
    }
    const friendlyMsg = isAuthErr
      ? 'GEMINI_API_KEY មិនត្រឹមត្រូវ ឬគ្មានសិទ្ធិប្រើប្រាស់ — សូមពិនិត្យ Settings > Secrets ឬ Vercel Environment Variables។'
      : rawMsg;
    return NextResponse.json(
      {ok: false, error: friendlyMsg},
      {status: isAuthErr ? 403 : 500}
    );
  }
}
