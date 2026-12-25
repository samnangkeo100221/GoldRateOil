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

interface MacroFeedCache {
  key: string;
  fetchedAt: number;
  payload: MacroNewsResponse;
}

export interface MacroNewsResponse {
  ok: boolean;
  region: 'all' | 'cambodia' | 'global';
  query: string | null;
  grounded: boolean;
  summaryText: string;
  tickerItems: MacroTickerItem[];
  sources: GroundedSource[];
  updatedAt: string;
  error?: string;
}

const CACHE_TTL_MS = 20 * 60 * 1000;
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
  ];
  let score = 0;
  for (const w of up) if (lower.includes(w)) score += 1;
  for (const w of down) if (lower.includes(w)) score -= 1;
  return score > 0 ? 'UP' : score < 0 ? 'DOWN' : 'NEUTRAL';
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

export async function GET(req: NextRequest) {
  const {searchParams} = new URL(req.url);
  const rawRegion = (searchParams.get('region') || 'all').toLowerCase();
  const region: 'all' | 'cambodia' | 'global' =
    rawRegion === 'cambodia' || rawRegion === 'global' ? rawRegion : 'all';
  const rawQuery = (searchParams.get('q') || '').trim().slice(0, 180);
  const forceRefresh = searchParams.get('refresh') === '1';

  const cacheKey = `${region}::${rawQuery.toLowerCase()}`;
  const cached = feedCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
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
  let summaryText = '';
  let sources: GroundedSource[] = [];
  let tickerItems: MacroTickerItem[] = [];

  if (apiKey && quota.allowed) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
      });

      const prompt = rawQuery
        ? `Search the web for the latest verified macroeconomic and financial market news about: "${rawQuery}". Focus on impacts for Cambodia (USD/KHR, NBC, retail fuel, economy) and global markets (Gold XAU/USD, Fed, DXY, Brent/WTI oil) as relevant. Write a concise, factual summary in Khmer (keeping key symbols like USD/KHR, XAU/USD, CPI, Fed, Brent in English). On separate lines starting with "- ", list 3 to 5 crisp breaking headline bullets.`
        : region === 'cambodia'
          ? `Search the web for the latest verified macroeconomic and financial news in Cambodia (National Bank of Cambodia NBC exchange rate USD/KHR, Ministry of Commerce retail fuel prices, inflation, GDP, trade). Provide 1 short summary paragraph in Khmer followed by 5 crisp headline bullets starting with "- [KH] ".`
          : region === 'global'
            ? `Search the web for the latest verified global macroeconomic and financial market news (Federal Reserve rates, US CPI/NFP, USD/DXY, Gold XAU/USD, Brent/WTI crude oil, OPEC+). Provide 1 short summary paragraph in Khmer followed by 5 crisp headline bullets starting with "- [GLOBAL] ".`
            : `Search the web for today's latest verified macroeconomic and financial news covering both Cambodia (NBC, USD/KHR, Ministry of Commerce fuel prices, economy) and global markets (Fed, US CPI, DXY, Gold XAU/USD, Brent/WTI oil, OPEC+). Provide 1 short summary paragraph in Khmer, then 3 crisp Cambodia headline bullets starting with "- [KH] " and 4 crisp global headline bullets starting with "- [GLOBAL] ".`;

      recordGeminiCall('macro_news');
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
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
        const lines = rawOutput
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);

        const summaryLines: string[] = [];
        let idx = 0;

        for (const line of lines) {
          if (/^[-*•]\s+/.test(line)) {
            const clean = line.replace(/^[-*•]\s+/, '').trim();
            const isKh =
              /^\[KH\]/i.test(clean) ||
              /cambodia|កម្ពុជា|nbc|moc|riel|រៀល/i.test(clean);
            const isGlobal = /^\[GLOBAL\]/i.test(clean);
            const titleText = clean
              .replace(/^\[(KH|GLOBAL)\]\s*/i, '')
              .replace(/\*\*/g, '')
              .trim();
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
            summaryLines.push(line.replace(/\*\*/g, ''));
          }
        }
        summaryText = summaryLines.join('\n').trim();
      }
    } catch (err) {
      if (isQuotaExceededError(err)) {
        recordGeminiQuotaError('macro_news', err);
      }
      // Fall back gracefully to verified live RSS headlines below
    }
  }

  // Always supplement with live RSS headlines if tickerItems is empty (e.g., no key or parsing fallback)
  if (tickerItems.length === 0) {
    tickerItems = await fetchRssFallback(region);
    if (!summaryText && tickerItems.length > 0) {
      summaryText = rawQuery
        ? `មិនអាចទាក់ទង Search Grounding បានបណ្ដោះអាសន្នទេ — កំពុងបង្ហាញព័ត៌មានចុងក្រោយពី RSS សម្រាប់ «${rawQuery}»។`
        : 'កំពុងបង្ហាញព័ត៌មានម៉ាក្រូសេដ្ឋកិច្ចកម្ពុជា និងពិភពលោកផ្ទាល់ពី Google News RSS។';
    }
  }

  // Merge RSS links into sources list only if grounded sources were empty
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
    summaryText,
    tickerItems,
    sources,
    updatedAt: new Date().toISOString(),
  };

  feedCache.set(cacheKey, {
    key: cacheKey,
    fetchedAt: Date.now(),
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
