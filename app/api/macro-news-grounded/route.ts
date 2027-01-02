import {NextRequest, NextResponse} from 'next/server';
import {GoogleGenAI} from '@google/genai';
import {
  canCallGemini,
  getGeminiQuotaStatus,
  isQuotaExceededError,
  recordGeminiCall,
  recordGeminiQuotaError,
} from '@/lib/gemini-quota';

export interface GroundedSource {
  url: string;
  title?: string;
}

export interface MacroTickerItem {
  id: string;
  region: 'CAMBODIA' | 'GLOBAL';
  tag: string;
  title: string;
  impact: 'UP' | 'DOWN' | 'NEUTRAL';
  sourceTitle: string;
  sourceUrl: string;
  pubDate?: string;
}

export type MarketBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

export interface AssetNewsImpact {
  bias: MarketBias;
  noteKm: string;
}

export interface AiEconomicSummary {
  executiveSummaryKm: string;
  keyTakeawaysKm: string[];
  marketImpacts: {
    gold: AssetNewsImpact;
    fx: AssetNewsImpact;
    fuel: AssetNewsImpact;
  };
  modelUsed: string;
}

type AiErrorCode = 'NO_API_KEY' | 'QUOTA_EXCEEDED' | 'AUTH_ERROR' | 'UNAVAILABLE';

interface MacroFeedCache {
  key: string;
  fetchedAt: number;
  ttlMs: number;
  payload: MacroNewsResponse;
}

export interface MacroNewsResponse {
  ok: boolean;
  region: 'all' | 'cambodia' | 'global';
  query: string | null;
  grounded: boolean;
  aiGenerated: boolean;
  aiErrorCode?: AiErrorCode | null;
  aiError?: string | null;
  summaryText: string;
  aiSummary: AiEconomicSummary | null;
  tickerItems: MacroTickerItem[];
  sources: GroundedSource[];
  updatedAt: string;
  error?: string;
}

const AI_CACHE_TTL_MS = 20 * 60 * 1000;
const FALLBACK_CACHE_TTL_MS = 2 * 60 * 1000;
const feedCache = new Map<string, MacroFeedCache>();
const inFlightRequests = new Map<string, Promise<MacroNewsResponse>>();

const RSS_SOURCES: Array<{
  region: 'CAMBODIA' | 'GLOBAL';
  tag: string;
  url: string;
}> = [
  {
    region: 'CAMBODIA',
    tag: 'កម្ពុជា',
    url: 'https://news.google.com/rss/search?q=(Cambodia+economy+OR+National+Bank+of+Cambodia+OR+Cambodia+fuel+price+OR+USD+KHR+riel)&hl=en-US&gl=US&ceid=US:en',
  },
  {
    region: 'GLOBAL',
    tag: 'ម៉ាក្រូសេដ្ឋកិច្ច',
    url: 'https://news.google.com/rss/search?q=(Federal+Reserve+OR+US+CPI+inflation+OR+DXY+dollar+OR+gold+price+XAU+OR+Brent+crude+oil+OPEC)&hl=en-US&gl=US&ceid=US:en',
  },
];

function decodeXml(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function classifyImpact(text: string): 'UP' | 'DOWN' | 'NEUTRAL' {
  const lower = text.toLowerCase();
  const up = [
    'surge',
    'rally',
    'rise',
    'gain',
    'soar',
    'jump',
    'climb',
    'boost',
    'record',
    'growth',
    'bullish',
    'higher',
    'hike',
    'ឡើង',
    'កើន',
    'ហក់',
  ];
  const down = [
    'drop',
    'fall',
    'slide',
    'dip',
    'plunge',
    'decline',
    'slump',
    'cut',
    'ease',
    'lower',
    'weak',
    'bearish',
    'slow',
    'ចុះ',
    'ធ្លាក់',
    'ថយ',
  ];
  let score = 0;
  for (const w of up) if (lower.includes(w)) score += 1;
  for (const w of down) if (lower.includes(w)) score -= 1;
  return score > 0 ? 'UP' : score < 0 ? 'DOWN' : 'NEUTRAL';
}

function normalizeBias(raw: string | undefined): MarketBias {
  const v = (raw || '').toUpperCase().trim();
  if (v === 'BULLISH' || v === 'UP') return 'BULLISH';
  if (v === 'BEARISH' || v === 'DOWN') return 'BEARISH';
  return 'NEUTRAL';
}

function detectAiErrorCode(err: unknown): {code: AiErrorCode; messageKm: string} {
  const msg = err instanceof Error ? err.message : String(err || '');
  if (isQuotaExceededError(err) || /\b429\b|resource_exhausted|quota/i.test(msg)) {
    return {
      code: 'QUOTA_EXCEEDED',
      messageKm:
        'កូតា Gemini AI ពេញបណ្ដោះអាសន្ន (429) — កំពុងបង្ហាញព័ត៌មានសេដ្ឋកិច្ចផ្ទាល់ពី Google News RSS។ សូមសាកល្បងម្ដងទៀតបន្តិចទៀត ឬពិនិត្យផែនការ API ក្នុង Settings > Secrets។',
    };
  }
  if (/\b401\b|\b403\b|permission_denied|api_key_invalid|invalid api key/i.test(msg)) {
    return {
      code: 'AUTH_ERROR',
      messageKm:
        'សូមពិនិត្យ API Key ក្នុង Settings > Secrets — កំពុងបង្ហាញព័ត៌មានផ្ទាល់ពី Google News RSS បណ្ដោះអាសន្ន។',
    };
  }
  return {
    code: 'UNAVAILABLE',
    messageKm:
      'សេវាសង្ខេប AI មិនអាចទាក់ទងបានបណ្ដោះអាសន្ន — កំពុងបង្ហាញព័ត៌មានសេដ្ឋកិច្ចផ្ទាល់ពី Google News RSS។',
  };
}

async function fetchRssFallback(
  region: 'all' | 'cambodia' | 'global'
): Promise<MacroTickerItem[]> {
  const targets = RSS_SOURCES.filter((s) =>
    region === 'all' ? true : s.region.toLowerCase() === region
  );
  const out: MacroTickerItem[] = [];

  await Promise.allSettled(
    targets.map(async (src) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5500);
      try {
        const resp = await fetch(src.url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; CambodiaMarketTracker/1.0)',
          },
          cache: 'no-store',
        });
        if (!resp.ok) return;
        const xml = await resp.text();
        const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
        let match: RegExpExecArray | null;
        let count = 0;
        while ((match = itemRegex.exec(xml)) !== null && count < 5) {
          const block = match[1];
          const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
          const sourceM = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
          const linkM = block.match(/<link>([\s\S]*?)<\/link>/i);
          const dateM = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
          const rawTitle = titleM ? decodeXml(titleM[1]) : '';
          if (!rawTitle) continue;
          const parts = rawTitle.split(' - ');
          const cleanTitle =
            parts.length > 1 ? parts.slice(0, -1).join(' - ').trim() : rawTitle;
          const sourceTitle = sourceM
            ? decodeXml(sourceM[1])
            : parts.length > 1
              ? parts[parts.length - 1].trim()
              : 'News Wire';
          let pubDate = '';
          if (dateM) {
            const d = new Date(decodeXml(dateM[1]));
            if (!isNaN(d.getTime())) {
              pubDate = d.toLocaleString('en-GB', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              });
            }
          }
          out.push({
            id: `${src.region.toLowerCase()}-${count}-${Date.now()}`,
            region: src.region,
            tag: src.tag,
            title: cleanTitle,
            impact: classifyImpact(cleanTitle),
            sourceTitle,
            sourceUrl: linkM ? decodeXml(linkM[1]) : '',
            pubDate,
          });
          count++;
        }
      } catch {
        // ignore feed error
      } finally {
        clearTimeout(timer);
      }
    })
  );

  return out;
}

function extractGroundedCitations(interaction: {
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      annotations?: Array<{
        type?: string;
        url?: string;
        title?: string;
      }>;
    }>;
  }>;
}): GroundedSource[] {
  const byUrl = new Map<string, GroundedSource>();
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && !byUrl.has(ann.url)) {
              byUrl.set(ann.url, {
                url: ann.url,
                title: ann.title || undefined,
              });
            }
          }
        }
      }
    }
  }
  return Array.from(byUrl.values()).slice(0, 12);
}

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'Source';
  }
}

function parseGroundedOutput(
  rawOutput: string,
  sources: GroundedSource[],
  region: 'all' | 'cambodia' | 'global'
): {
  summaryText: string;
  aiSummary: AiEconomicSummary | null;
  tickerItems: MacroTickerItem[];
} {
  const lines = rawOutput
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const summaryLines: string[] = [];
  const keyTakeawaysKm: string[] = [];
  const tickerItems: MacroTickerItem[] = [];
  const impacts: AiEconomicSummary['marketImpacts'] = {
    gold: {bias: 'NEUTRAL', noteKm: ''},
    fx: {bias: 'NEUTRAL', noteKm: ''},
    fuel: {bias: 'NEUTRAL', noteKm: ''},
  };

  let idx = 0;
  for (const rawLine of lines) {
    const clean = rawLine
      .replace(/^[-*•]\s+/, '')
      .replace(/\*\*/g, '')
      .trim();
    if (!clean) continue;

    const impGold = clean.match(/^\[IMPACT_GOLD:\s*(UP|DOWN|BULLISH|BEARISH|NEUTRAL)\]\s*(.*)$/i);
    if (impGold) {
      impacts.gold = {bias: normalizeBias(impGold[1]), noteKm: impGold[2].trim()};
      continue;
    }
    const impFx = clean.match(/^\[IMPACT_FX:\s*(UP|DOWN|BULLISH|BEARISH|NEUTRAL)\]\s*(.*)$/i);
    if (impFx) {
      impacts.fx = {bias: normalizeBias(impFx[1]), noteKm: impFx[2].trim()};
      continue;
    }
    const impFuel = clean.match(/^\[IMPACT_FUEL:\s*(UP|DOWN|BULLISH|BEARISH|NEUTRAL)\]\s*(.*)$/i);
    if (impFuel) {
      impacts.fuel = {bias: normalizeBias(impFuel[1]), noteKm: impFuel[2].trim()};
      continue;
    }
    const takeaway = clean.match(/^\[TAKEAWAY\]\s*(.*)$/i);
    if (takeaway && takeaway[1].trim()) {
      keyTakeawaysKm.push(takeaway[1].trim());
      continue;
    }

    if (/^[-*•]\s+/.test(rawLine) || /^\[(KH|GLOBAL)\]/i.test(clean)) {
      const isKh =
        /^\[KH\]/i.test(clean) ||
        /cambodia|កម្ពុជា|nbc|moc|riel|រៀល/i.test(clean);
      const isGlobal = /^\[GLOBAL\]/i.test(clean);
      const titleText = clean.replace(/^\[(KH|GLOBAL)\]\s*/i, '').trim();
      if (!titleText) continue;

      const src = sources[idx % Math.max(1, sources.length)];
      tickerItems.push({
        id: `grounded-${idx}-${Date.now()}`,
        region:
          region === 'cambodia'
            ? 'CAMBODIA'
            : region === 'global'
              ? 'GLOBAL'
              : isKh && !isGlobal
                ? 'CAMBODIA'
                : 'GLOBAL',
        tag: isKh && !isGlobal ? 'កម្ពុជា' : 'ពិភពលោក',
        title: titleText,
        impact: classifyImpact(titleText),
        sourceTitle: src?.title || (src?.url ? safeHostname(src.url) : 'Google Search'),
        sourceUrl: src?.url || '',
      });
      idx++;
    } else {
      summaryLines.push(clean);
    }
  }

  const executiveSummaryKm = summaryLines.join('\n').trim();
  const hasStructured =
    Boolean(executiveSummaryKm) ||
    keyTakeawaysKm.length > 0 ||
    Boolean(impacts.gold.noteKm || impacts.fx.noteKm || impacts.fuel.noteKm);

  return {
    summaryText: executiveSummaryKm,
    aiSummary: hasStructured
      ? {
          executiveSummaryKm,
          keyTakeawaysKm: keyTakeawaysKm.slice(0, 4),
          marketImpacts: impacts,
          modelUsed: 'gemini-helium',
        }
      : null,
    tickerItems,
  };
}

export async function GET(req: NextRequest) {
  const {searchParams} = new URL(req.url);
  const rawRegion = (searchParams.get('region') || 'all').toLowerCase();
  const region: 'all' | 'cambodia' | 'global' =
    rawRegion === 'cambodia' || rawRegion === 'global' ? rawRegion : 'all';
  const rawQuery = (searchParams.get('q') || '').trim().slice(0, 180);
  const forceRefresh = searchParams.get('refresh') === '1';

  const cacheKey = `${region}::${rawQuery.toLowerCase()}`;
  const cached = feedCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < cached.ttlMs) {
    return NextResponse.json({
      ...cached.payload,
      cached: true,
      geminiQuota: getGeminiQuotaStatus(),
    });
  }

  const existingFlight = inFlightRequests.get(cacheKey);
  if (existingFlight) {
    const sharedPayload = await existingFlight;
    return NextResponse.json({
      ...sharedPayload,
      cached: true,
      geminiQuota: getGeminiQuotaStatus(),
    });
  }

  const task = (async (): Promise<MacroNewsResponse> => {
    const apiKey = (
      process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      ''
    ).trim();
    const quota = canCallGemini('macro_news');
    let grounded = false;
    let aiGenerated = false;
    let aiErrorCode: AiErrorCode | null = null;
    let aiError: string | null = null;
    let summaryText = '';
    let aiSummary: AiEconomicSummary | null = null;
    let sources: GroundedSource[] = [];
    let tickerItems: MacroTickerItem[] = [];

    if (!apiKey) {
      aiErrorCode = 'NO_API_KEY';
      aiError =
        'មិនទាន់មាន GEMINI_API_KEY ទេ — កំពុងបង្ហាញព័ត៌មានសេដ្ឋកិច្ចផ្ទាល់ពី Google News RSS។';
    } else if (!quota.allowed) {
      aiErrorCode = 'QUOTA_EXCEEDED';
      aiError = `កូតា Gemini AI កំពុងសម្រាកបណ្ដោះអាសន្ន (${quota.retryAfterSec ?? 60}s) — កំពុងបង្ហាញព័ត៌មានផ្ទាល់ពី Google News RSS។`;
    } else {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
        });

        const scopeDesc = rawQuery
          ? `about "${rawQuery}", focusing on impacts for Cambodia (USD/KHR, NBC, retail fuel) and global markets (Gold XAU/USD, Fed, DXY, Brent/WTI oil)`
          : region === 'cambodia'
            ? 'in Cambodia (National Bank of Cambodia NBC exchange rate USD/KHR, Ministry of Commerce retail fuel prices, inflation, GDP, trade)'
            : region === 'global'
              ? 'in global macroeconomics and financial markets (Federal Reserve rates, US CPI/NFP, USD/DXY, Gold XAU/USD, Brent/WTI crude oil, OPEC+)'
              : 'covering both Cambodia (NBC, USD/KHR, Ministry of Commerce fuel prices, economy) and global markets (Fed, US CPI, DXY, Gold XAU/USD, Brent/WTI oil, OPEC+)';

        const prompt = `Search the web for the latest verified macroeconomic and financial market news ${scopeDesc}.
Write strictly in clear, natural Khmer (keep ticker/acronym terms like USD/KHR, XAU/USD, NBC, MoC, Fed, CPI, DXY, Brent, WTI, OPEC+ in English, and use Latin digits 0-9). Never fabricate numbers.

Follow this exact output format (no markdown bold **, no extra intro):
First write 1 concise executive summary paragraph (2-3 sentences) in Khmer.
Then write these 3 exact impact lines:
[IMPACT_GOLD: BULLISH|BEARISH|NEUTRAL] 1 short sentence in Khmer explaining news impact on Gold XAU/USD
[IMPACT_FX: BULLISH|BEARISH|NEUTRAL] 1 short sentence in Khmer explaining news impact on USD/KHR & ACLEDA
[IMPACT_FUEL: BULLISH|BEARISH|NEUTRAL] 1 short sentence in Khmer explaining news impact on Brent/WTI & Cambodia fuel
Then write 3 key takeaway lines starting with:
[TAKEAWAY] 1 crisp insight in Khmer
Then write ${rawQuery ? '4' : '3 Cambodia + 4 global'} headline bullets starting with "- [KH] " or "- [GLOBAL] " in concise Khmer.`;

        recordGeminiCall('macro_news');
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          tools: [{type: 'google_search'}],
          store: false,
        });

        const rawOutput = (interaction.output_text || '').trim();
        sources = extractGroundedCitations(
          interaction as Parameters<typeof extractGroundedCitations>[0]
        );
        grounded = Boolean(rawOutput && sources.length > 0);

        if (rawOutput) {
          const parsed = parseGroundedOutput(rawOutput, sources, region);
          summaryText = parsed.summaryText;
          aiSummary = parsed.aiSummary;
          tickerItems = parsed.tickerItems;
          aiGenerated = Boolean(aiSummary);
        }
      } catch (err) {
        if (isQuotaExceededError(err)) {
          recordGeminiQuotaError('macro_news', err);
        }
        const mapped = detectAiErrorCode(err);
        aiErrorCode = mapped.code;
        aiError = mapped.messageKm;
      }
    }

    // Supplement with verified live RSS headlines if tickerItems is empty
    if (tickerItems.length === 0) {
      tickerItems = await fetchRssFallback(region);
    }

    // If grounded search returned no AI summary and we didn't hit a quota/auth block, summarize the live RSS headlines with gemini-helium JSON output
    if (
      !aiSummary &&
      tickerItems.length > 0 &&
      apiKey &&
      !aiErrorCode &&
      canCallGemini('macro_news').allowed
    ) {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
        });
        const headlinesBlock = tickerItems
          .slice(0, 10)
          .map((item, i) => `${i + 1}. [${item.region}] ${item.title} (${item.sourceTitle})`)
          .join('\n');

        recordGeminiCall('macro_news');
        const interaction = await ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are a concise macroeconomic analyst writing in pure natural Khmer (keep ticker/acronym terms like USD/KHR, XAU/USD, NBC, MoC, Fed, CPI, DXY, Brent, WTI in English, Latin digits 0-9). Summarize ONLY the provided live headlines without inventing facts or prices.',
          input: `Summarize these latest economic news headlines for a Cambodia market tracker dashboard:\n${headlinesBlock}`,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                executiveSummaryKm: {type: 'string'},
                keyTakeawaysKm: {type: 'array', items: {type: 'string'}},
                goldBias: {type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL']},
                goldNoteKm: {type: 'string'},
                fxBias: {type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL']},
                fxNoteKm: {type: 'string'},
                fuelBias: {type: 'string', enum: ['BULLISH', 'BEARISH', 'NEUTRAL']},
                fuelNoteKm: {type: 'string'},
              },
              required: [
                'executiveSummaryKm',
                'keyTakeawaysKm',
                'goldBias',
                'goldNoteKm',
                'fxBias',
                'fxNoteKm',
                'fuelBias',
                'fuelNoteKm',
              ],
            },
          },
          store: false,
        });

        const parsedJson = JSON.parse((interaction.output_text || '{}').trim()) as {
          executiveSummaryKm?: string;
          keyTakeawaysKm?: string[];
          goldBias?: string;
          goldNoteKm?: string;
          fxBias?: string;
          fxNoteKm?: string;
          fuelBias?: string;
          fuelNoteKm?: string;
        };

        if (parsedJson.executiveSummaryKm) {
          summaryText = parsedJson.executiveSummaryKm.trim();
          aiSummary = {
            executiveSummaryKm: summaryText,
            keyTakeawaysKm: Array.isArray(parsedJson.keyTakeawaysKm)
              ? parsedJson.keyTakeawaysKm.filter(Boolean).slice(0, 4)
              : [],
            marketImpacts: {
              gold: {bias: normalizeBias(parsedJson.goldBias), noteKm: parsedJson.goldNoteKm || ''},
              fx: {bias: normalizeBias(parsedJson.fxBias), noteKm: parsedJson.fxNoteKm || ''},
              fuel: {bias: normalizeBias(parsedJson.fuelBias), noteKm: parsedJson.fuelNoteKm || ''},
            },
            modelUsed: 'gemini-helium',
          };
          aiGenerated = true;
        }
      } catch (err) {
        if (isQuotaExceededError(err)) {
          recordGeminiQuotaError('macro_news', err);
        }
        const mapped = detectAiErrorCode(err);
        aiErrorCode = mapped.code;
        aiError = mapped.messageKm;
      }
    }

    // Merge RSS links into sources list if grounded sources were empty
    if (sources.length === 0 && tickerItems.length > 0) {
      const seen = new Set<string>();
      for (const t of tickerItems) {
        if (t.sourceUrl && !seen.has(t.sourceUrl)) {
          seen.add(t.sourceUrl);
          sources.push({url: t.sourceUrl, title: t.sourceTitle});
        }
      }
    }

    const payload: MacroNewsResponse = {
      ok: true,
      region,
      query: rawQuery || null,
      grounded,
      aiGenerated,
      aiErrorCode,
      aiError,
      summaryText,
      aiSummary,
      tickerItems,
      sources,
      updatedAt: new Date().toISOString(),
    };

    feedCache.set(cacheKey, {
      key: cacheKey,
      fetchedAt: Date.now(),
      ttlMs: aiGenerated ? AI_CACHE_TTL_MS : FALLBACK_CACHE_TTL_MS,
      payload,
    });

    return payload;
  })();

  inFlightRequests.set(cacheKey, task);
  try {
    const result = await task;
    return NextResponse.json({
      ...result,
      cached: false,
      syntheticDataUsed: false,
      geminiQuota: getGeminiQuotaStatus(),
    });
  } finally {
    inFlightRequests.delete(cacheKey);
  }
}
