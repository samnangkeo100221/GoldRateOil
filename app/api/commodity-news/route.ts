import {NextRequest, NextResponse} from 'next/server';
import {GoogleGenAI} from '@google/genai';
import {translateHeadlinesToKhmer} from '@/lib/translate-khmer';
import {sanitizePureKhmer} from '@/lib/khmer-text';
import {
  canCallGemini,
  getGeminiQuotaStatus,
  isQuotaExceededError,
  recordGeminiCall,
  recordGeminiQuotaError,
} from '@/lib/gemini-quota';

export type CommodityCategory =
  | 'fuel'
  | 'rice'
  | 'fertilizer'
  | 'agriculture'
  | 'macro_fx_gold';

export type OfficialSourceType =
  | 'OFFICIAL_GOV'
  | 'GLOBAL_INSTITUTION'
  | 'VERIFIED_WIRE';

export interface CommodityNewsItem {
  id: string;
  region: 'CAMBODIA' | 'GLOBAL';
  category: CommodityCategory;
  categoryLabelKm: string;
  titleKm: string;
  originalTitle: string;
  source: string;
  sourceDomain: string;
  sourceType: OfficialSourceType;
  sourceTypeLabelKm: string;
  pubDate: string;
  publishedAtMs: number;
  link: string;
  impact: 'UP' | 'DOWN' | 'NEUTRAL';
  impactNoteKm: string;
}

export interface CommodityNewsSummary {
  executiveSummaryKm: string;
  highlightsKm: string[];
  modelUsed: string;
}

export interface CommodityNewsResponse {
  ok: boolean;
  updatedAt: string;
  totalCount: number;
  aiGenerated: boolean;
  aiError?: string | null;
  aiSummary: CommodityNewsSummary | null;
  trackedSources: Array<{name: string; domain: string; type: OfficialSourceType}>;
  items: CommodityNewsItem[];
}

const CACHE_TTL_AI_MS = 15 * 60 * 1000;
const CACHE_TTL_PLAIN_MS = 5 * 60 * 1000;
const globalForCommodityNews = globalThis as typeof globalThis & {
  __commodityNewsCache?: {
    ts: number;
    ttlMs: number;
    payload: CommodityNewsResponse;
  };
  __commodityNewsInFlight?: Promise<CommodityNewsResponse> | null;
};

interface TrustedSourceRule {
  domain: string;
  name: string;
  type: OfficialSourceType;
}

const TRUSTED_SOURCES: TrustedSourceRule[] = [
  // Cambodia official ministries, central bank, rice federation & national press
  {domain: 'moc.gov.kh', name: 'ក្រសួងពាណិជ្ជកម្ម (MoC)', type: 'OFFICIAL_GOV'},
  {domain: 'nbc.gov.kh', name: 'ធនាគារជាតិនៃកម្ពុជា (NBC)', type: 'OFFICIAL_GOV'},
  {domain: 'maff.gov.kh', name: 'ក្រសួងកសិកម្ម (MAFF)', type: 'OFFICIAL_GOV'},
  {domain: 'economy.gov.kh', name: 'ក្រសួងសេដ្ឋកិច្ច (MEF)', type: 'OFFICIAL_GOV'},
  {domain: 'mef.gov.kh', name: 'ក្រសួងសេដ្ឋកិច្ច (MEF)', type: 'OFFICIAL_GOV'},
  {domain: 'akp.gov.kh', name: 'ទីភ្នាក់ងារសារព័ត៌មានកម្ពុជា (AKP)', type: 'OFFICIAL_GOV'},
  {domain: 'crf.org.kh', name: 'សហព័ន្ធស្រូវអង្ករកម្ពុជា (CRF)', type: 'OFFICIAL_GOV'},
  {domain: 'gov.kh', name: 'ស្ថាប័នរដ្ឋកម្ពុជា', type: 'OFFICIAL_GOV'},
  {domain: 'phnompenhpost.com', name: 'Phnom Penh Post', type: 'VERIFIED_WIRE'},
  {domain: 'khmertimeskh.com', name: 'Khmer Times', type: 'VERIFIED_WIRE'},
  {domain: 'kiripost.com', name: 'Kiripost', type: 'VERIFIED_WIRE'},
  {domain: 'cambodianess.com', name: 'Cambodianess', type: 'VERIFIED_WIRE'},
  {domain: 'voacambodia.com', name: 'VOA Cambodia', type: 'VERIFIED_WIRE'},
  {domain: 'rfa.org', name: 'Radio Free Asia', type: 'VERIFIED_WIRE'},
  {domain: 'freshnewsasia.com', name: 'Fresh News', type: 'VERIFIED_WIRE'},
  {domain: 'cambodiadaily.com', name: 'Cambodia Daily', type: 'VERIFIED_WIRE'},

  // International official institutions
  {domain: 'fao.org', name: 'FAO (អង្គការស្បៀង និងកសិកម្ម)', type: 'GLOBAL_INSTITUTION'},
  {domain: 'worldbank.org', name: 'World Bank', type: 'GLOBAL_INSTITUTION'},
  {domain: 'imf.org', name: 'IMF', type: 'GLOBAL_INSTITUTION'},
  {domain: 'adb.org', name: 'ADB (ធនាគារអភិវឌ្ឍន៍អាស៊ី)', type: 'GLOBAL_INSTITUTION'},
  {domain: 'opec.org', name: 'OPEC', type: 'GLOBAL_INSTITUTION'},
  {domain: 'iea.org', name: 'IEA', type: 'GLOBAL_INSTITUTION'},
  {domain: 'eia.gov', name: 'U.S. EIA', type: 'GLOBAL_INSTITUTION'},
  {domain: 'usda.gov', name: 'USDA', type: 'GLOBAL_INSTITUTION'},
  {domain: 'federalreserve.gov', name: 'Federal Reserve', type: 'GLOBAL_INSTITUTION'},
  {domain: 'wto.org', name: 'WTO', type: 'GLOBAL_INSTITUTION'},
  {domain: 'unctad.org', name: 'UNCTAD', type: 'GLOBAL_INSTITUTION'},

  // Tier-1 verified financial & commodity news wires
  {domain: 'reuters.com', name: 'Reuters', type: 'VERIFIED_WIRE'},
  {domain: 'apnews.com', name: 'Associated Press', type: 'VERIFIED_WIRE'},
  {domain: 'bloomberg.com', name: 'Bloomberg', type: 'VERIFIED_WIRE'},
  {domain: 'ft.com', name: 'Financial Times', type: 'VERIFIED_WIRE'},
  {domain: 'cnbc.com', name: 'CNBC', type: 'VERIFIED_WIRE'},
  {domain: 'wsj.com', name: 'Wall Street Journal', type: 'VERIFIED_WIRE'},
  {domain: 'bbc.com', name: 'BBC News', type: 'VERIFIED_WIRE'},
  {domain: 'bbc.co.uk', name: 'BBC News', type: 'VERIFIED_WIRE'},
  {domain: 'asia.nikkei.com', name: 'Nikkei Asia', type: 'VERIFIED_WIRE'},
  {domain: 'nikkei.com', name: 'Nikkei Asia', type: 'VERIFIED_WIRE'},
  {domain: 'channelnewsasia.com', name: 'CNA', type: 'VERIFIED_WIRE'},
  {domain: 'bangkokpost.com', name: 'Bangkok Post', type: 'VERIFIED_WIRE'},
  {domain: 'vnexpress.net', name: 'VnExpress', type: 'VERIFIED_WIRE'},
  {domain: 'theguardian.com', name: 'The Guardian', type: 'VERIFIED_WIRE'},
  {domain: 'spglobal.com', name: 'S&P Global Commodity', type: 'VERIFIED_WIRE'},
  {domain: 'argusmedia.com', name: 'Argus Media', type: 'VERIFIED_WIRE'},
  {domain: 'oilprice.com', name: 'OilPrice', type: 'VERIFIED_WIRE'},
  {domain: 'kitco.com', name: 'Kitco News', type: 'VERIFIED_WIRE'},
  {domain: 'tradingeconomics.com', name: 'Trading Economics', type: 'VERIFIED_WIRE'},
  {domain: 'investing.com', name: 'Investing.com', type: 'VERIFIED_WIRE'},
  {domain: 'agricensus.com', name: 'Fastmarkets Agricensus', type: 'VERIFIED_WIRE'},
  {domain: 'world-grain.com', name: 'World Grain', type: 'VERIFIED_WIRE'},
  {domain: 'agfundernews.com', name: 'AgFunderNews', type: 'VERIFIED_WIRE'},
  {domain: 'dtnpf.com', name: 'DTN Progressive Farmer', type: 'VERIFIED_WIRE'},
  {domain: 'agweb.com', name: 'AgWeb', type: 'VERIFIED_WIRE'},
  {domain: 'marketwatch.com', name: 'MarketWatch', type: 'VERIFIED_WIRE'},
  {domain: 'aljazeera.com', name: 'Al Jazeera', type: 'VERIFIED_WIRE'},
  {domain: 'economist.com', name: 'The Economist', type: 'VERIFIED_WIRE'},
  {domain: 'scmp.com', name: 'South China Morning Post', type: 'VERIFIED_WIRE'},
];

const SOURCE_TYPE_LABELS: Record<OfficialSourceType, string> = {
  OFFICIAL_GOV: 'ស្ថាប័នផ្លូវការកម្ពុជា',
  GLOBAL_INSTITUTION: 'ស្ថាប័នអន្តរជាតិ',
  VERIFIED_WIRE: 'ទីភ្នាក់ងារព័ត៌មានពិត',
};

const CATEGORY_LABELS: Record<CommodityCategory, string> = {
  fuel: 'ប្រេង & ថាមពល',
  rice: 'អង្ករ & ស្រូវ',
  fertilizer: 'ជីកសិកម្ម',
  agriculture: 'ផលិតផលកសិកម្ម',
  macro_fx_gold: 'មាស · USD/KHR · ម៉ាក្រូ',
};

const OFFICIAL_RSS_FEEDS: Array<{
  region: 'CAMBODIA' | 'GLOBAL';
  defaultCategory: CommodityCategory;
  url: string;
  maxItems: number;
}> = [
  // Cambodia Rice & Agriculture (official & national press)
  {
    region: 'CAMBODIA',
    defaultCategory: 'rice',
    url: 'https://news.google.com/rss/search?q=(Cambodia+rice+export+OR+paddy+price+OR+Cambodia+Rice+Federation)+(site:phnompenhpost.com+OR+site:khmertimeskh.com+OR+site:akp.gov.kh+OR+site:kiripost.com+OR+site:cambodianess.com+OR+site:reuters.com+OR+site:crf.org.kh)&hl=en-US&gl=US&ceid=US:en',
    maxItems: 5,
  },
  // Cambodia Agriculture (cashew, cassava, rubber, fertilizer, pepper, MAFF)
  {
    region: 'CAMBODIA',
    defaultCategory: 'agriculture',
    url: 'https://news.google.com/rss/search?q=(Cambodia+(cashew+OR+cassava+OR+rubber+OR+fertilizer+OR+agriculture+OR+pepper+OR+corn+OR+MAFF))+(site:phnompenhpost.com+OR+site:khmertimeskh.com+OR+site:akp.gov.kh+OR+site:kiripost.com+OR+site:cambodianess.com+OR+site:maff.gov.kh)&hl=en-US&gl=US&ceid=US:en',
    maxItems: 5,
  },
  // Cambodia Fuel, NBC, MoC, Inflation, USD/KHR
  {
    region: 'CAMBODIA',
    defaultCategory: 'fuel',
    url: 'https://news.google.com/rss/search?q=(Cambodia+(fuel+price+OR+gasoline+OR+diesel+OR+inflation+OR+NBC+OR+riel+OR+MoC))+(site:phnompenhpost.com+OR+site:khmertimeskh.com+OR+site:akp.gov.kh+OR+site:kiripost.com+OR+site:moc.gov.kh+OR+site:nbc.gov.kh+OR+site:worldbank.org+OR+site:adb.org+OR+site:imf.org)&hl=en-US&gl=US&ceid=US:en',
    maxItems: 5,
  },
  // Global Fuel & Energy (Brent, WTI, OPEC+, EIA, IEA)
  {
    region: 'GLOBAL',
    defaultCategory: 'fuel',
    url: 'https://news.google.com/rss/search?q=(Brent+crude+oil+OR+OPEC+production+OR+diesel+fuel+prices+OR+EIA+oil)+(site:reuters.com+OR+site:bloomberg.com+OR+site:apnews.com+OR+site:cnbc.com+OR+site:oilprice.com+OR+site:eia.gov+OR+site:iea.org+OR+site:opec.org)&hl=en-US&gl=US&ceid=US:en',
    maxItems: 5,
  },
  // Global Rice & Grain Prices (India/Vietnam/Thailand exports, USDA, FAO)
  {
    region: 'GLOBAL',
    defaultCategory: 'rice',
    url: 'https://news.google.com/rss/search?q=(global+rice+price+OR+rice+export+OR+Vietnam+rice+OR+Thailand+rice+OR+India+rice+export)+(site:reuters.com+OR+site:bloomberg.com+OR+site:fao.org+OR+site:usda.gov+OR+site:asia.nikkei.com+OR+site:bangkokpost.com+OR+site:vnexpress.net+OR+site:world-grain.com)&hl=en-US&gl=US&ceid=US:en',
    maxItems: 5,
  },
  // Global Fertilizer Prices (Urea, DAP, NPK, Potash)
  {
    region: 'GLOBAL',
    defaultCategory: 'fertilizer',
    url: 'https://news.google.com/rss/search?q=(fertilizer+price+OR+urea+price+OR+potash+OR+DAP+fertilizer+OR+NPK+fertilizer)+(site:reuters.com+OR+site:bloomberg.com+OR+site:worldbank.org+OR+site:fao.org+OR+site:spglobal.com+OR+site:argusmedia.com+OR+site:dtnpf.com+OR+site:tradingeconomics.com)&hl=en-US&gl=US&ceid=US:en',
    maxItems: 5,
  },
  // Global Agricultural Commodities & Food Inflation (FAO, palm oil, sugar, rubber, cashew, corn)
  {
    region: 'GLOBAL',
    defaultCategory: 'agriculture',
    url: 'https://news.google.com/rss/search?q=(FAO+food+price+index+OR+palm+oil+price+OR+rubber+price+OR+sugar+price+OR+corn+soybean+wheat+price)+(site:reuters.com+OR+site:fao.org+OR+site:usda.gov+OR+site:worldbank.org+OR+site:bloomberg.com+OR+site:tradingeconomics.com+OR+site:spglobal.com)&hl=en-US&gl=US&ceid=US:en',
    maxItems: 4,
  },
  // Global Gold, Fed & USD Macro Impact on Commodities
  {
    region: 'GLOBAL',
    defaultCategory: 'macro_fx_gold',
    url: 'https://news.google.com/rss/search?q=(gold+price+XAU+OR+Federal+Reserve+rate+OR+US+CPI+inflation+OR+commodity+prices)+(site:reuters.com+OR+site:apnews.com+OR+site:cnbc.com+OR+site:kitco.com+OR+site:imf.org+OR+site:worldbank.org+OR+site:federalreserve.gov)&hl=en-US&gl=US&ceid=US:en',
    maxItems: 4,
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

function matchTrustedSource(
  sourceUrl: string,
  sourceName: string
): TrustedSourceRule | null {
  const nameLower = sourceName.toLowerCase();
  let host = '';
  try {
    host = new URL(sourceUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    host = '';
  }

  for (const rule of TRUSTED_SOURCES) {
    if (host && (host === rule.domain || host.endsWith(`.${rule.domain}`))) {
      return rule;
    }
  }
  // Fallback match strictly by well-known exact publisher name from RSS <source>
  for (const rule of TRUSTED_SOURCES) {
    const cleanRuleName = rule.name.toLowerCase();
    const baseName = cleanRuleName.replace(/\s*\([^)]*\)/g, '').trim();
    if (
      baseName.length >= 3 &&
      (nameLower === baseName ||
        nameLower === rule.domain ||
        (baseName.length >= 6 && nameLower.includes(baseName)))
    ) {
      return rule;
    }
  }
  return null;
}

function classifyCategory(
  title: string,
  fallback: CommodityCategory
): CommodityCategory {
  const t = title.toLowerCase();
  if (/\b(urea|potash|dap\b|npk\b|fertilizer|fertiliser|ammonia|phosphate|nitrogen|ជីកសិកម្ម)\b/.test(t)) {
    return 'fertilizer';
  }
  if (/\b(rice|paddy|jasmine|basmati|អង្ករ|ស្រូវ)\b/.test(t)) {
    return 'rice';
  }
  if (/\b(brent|wti|crude|opec|gasoline|diesel|fuel|petrol|lpg|oil\s+price|refinery|ប្រេង|សាំង|ម៉ាស៊ូត)\b/.test(t)) {
    return 'fuel';
  }
  if (/\b(cashew|cassava|rubber|pepper|corn|maize|wheat|soybean|sugar|palm\s+oil|coffee|cocoa|food\s+price|fao|grain|livestock|pork|chicken|poultry|agricultur|crop|harvest|ស្វាយចន្ទី|ដំឡូងមី|កៅស៊ូ|ម្រេច)\b/.test(t)) {
    return 'agriculture';
  }
  if (/\b(gold|xau|bullion|federal\s+reserve|\bfed\b|interest\s+rate|cpi|inflation|usd|dollar|riel|khr|nbc|exchange\s+rate|tariff|imf|world\s+bank|adb)\b/.test(t)) {
    return 'macro_fx_gold';
  }
  return fallback;
}

function isCommodityRelevant(title: string): boolean {
  const t = title.toLowerCase();
  return /\b(oil|brent|wti|crude|fuel|gasoline|diesel|petrol|opec|lpg|energy|rice|paddy|grain|wheat|corn|maize|soybean|sugar|palm\s+oil|fertilizer|fertiliser|urea|potash|dap|npk|ammonia|phosphate|cashew|cassava|rubber|pepper|coffee|cocoa|food|crop|harvest|agricultur|maff|crf|moc|nbc|riel|khr|usd|dollar|gold|xau|bullion|inflation|cpi|fed|federal\s+reserve|rate|tariff|trade|export|import|price|supply|shipping|freight|port|imf|world\s+bank|adb|fao|economy|commodity|commodities)\b/.test(
    t
  );
}

function classifyImpact(
  enTitle: string,
  category: CommodityCategory
): {impact: 'UP' | 'DOWN' | 'NEUTRAL'; impactNoteKm: string} {
  const lower = enTitle.toLowerCase();
  const upWords = [
    'surge',
    'rally',
    'rise',
    'rises',
    'gain',
    'soar',
    'jump',
    'climb',
    'boost',
    'record',
    'high',
    'shortage',
    'ban',
    'restrict',
    'cut output',
    'disruption',
    'hike',
    'tight',
    'drought',
    'flood',
    'sanction',
    'tariff',
    'inflation',
  ];
  const downWords = [
    'drop',
    'fall',
    'falls',
    'slide',
    'dip',
    'plunge',
    'decline',
    'slump',
    'ease',
    'eases',
    'lower',
    'glut',
    'surplus',
    'bumper',
    'lift ban',
    'cheap',
    'retreat',
    'weak',
    'cut rate',
    'oversupply',
  ];

  let score = 0;
  for (const w of upWords) if (lower.includes(w)) score += 1;
  for (const w of downWords) if (lower.includes(w)) score -= 1;

  const targetName =
    category === 'fuel'
      ? 'តម្លៃប្រេង & ដឹកជញ្ជូន'
      : category === 'rice'
        ? 'តម្លៃអង្ករ & ស្រូវ'
        : category === 'fertilizer'
          ? 'តម្លៃជីកសិកម្ម'
          : category === 'agriculture'
            ? 'តម្លៃកសិផល & ម្ហូបអាហារ'
            : 'តម្លៃមាស · USD/KHR & ទំនិញទូទៅ';

  if (score > 0) {
    return {impact: 'UP', impactNoteKm: `អាចជំរុញ${targetName}ឱ្យកើនឡើង`};
  }
  if (score < 0) {
    return {impact: 'DOWN', impactNoteKm: `អាចជួយឱ្យ${targetName}ធូរថ្លៃ ឬចុះថ្លៃ`};
  }
  return {impact: 'NEUTRAL', impactNoteKm: `ព័ត៌មានផ្លូវការពាក់ព័ន្ធ${targetName} គួរតាមដាន`};
}

interface RawFetchedItem {
  region: 'CAMBODIA' | 'GLOBAL';
  category: CommodityCategory;
  title: string;
  sourceName: string;
  rule: TrustedSourceRule;
  pubDate: string;
  publishedAtMs: number;
  link: string;
}

async function fetchOfficialFeeds(): Promise<RawFetchedItem[]> {
  const seenTitles = new Set<string>();
  const rawList: RawFetchedItem[] = [];

  await Promise.allSettled(
    OFFICIAL_RSS_FEEDS.map(async (feed) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      try {
        const resp = await fetch(feed.url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; GoldRateOilOfficialNews/1.0)',
          },
          cache: 'no-store',
        });
        if (!resp.ok) return;
        const xml = await resp.text();
        const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
        let match: RegExpExecArray | null;
        let accepted = 0;

        while ((match = itemRegex.exec(xml)) !== null && accepted < feed.maxItems) {
          const block = match[1];
          const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
          const sourceM = block.match(/<source(?:\s+url="([^"]*)")?[^>]*>([\s\S]*?)<\/source>/i);
          const linkM = block.match(/<link>([\s\S]*?)<\/link>/i);
          const dateM = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);

          const fullTitle = titleM ? decodeXml(titleM[1]) : '';
          if (!fullTitle) continue;

          const parts = fullTitle.split(' - ');
          const cleanTitle =
            parts.length > 1 ? parts.slice(0, -1).join(' - ').trim() : fullTitle;
          if (!cleanTitle || cleanTitle.length < 18) continue;

          const normKey = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
          if (seenTitles.has(normKey)) continue;

          const sourceUrl = sourceM?.[1] ? decodeXml(sourceM[1]) : '';
          const sourceName = sourceM?.[2]
            ? decodeXml(sourceM[2])
            : parts.length > 1
              ? parts[parts.length - 1].trim()
              : '';

          // Strict official/verified source gate!
          const rule = matchTrustedSource(sourceUrl, sourceName);
          if (!rule) continue;

          // Strict commodity & price-driver relevance gate!
          if (!isCommodityRelevant(cleanTitle)) continue;

          seenTitles.add(normKey);

          let pubDate = '';
          let publishedAtMs = 0;
          if (dateM) {
            const d = new Date(decodeXml(dateM[1]));
            if (!Number.isNaN(d.getTime())) {
              publishedAtMs = d.getTime();
              pubDate = d.toLocaleString('en-GB', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              });
            }
          }

          const category = classifyCategory(cleanTitle, feed.defaultCategory);
          const isCambodiaTopic =
            feed.region === 'CAMBODIA' ||
            /\b(cambodia|phnom\s+penh|khmer|nbc|moc|maff|riel|khr)\b/i.test(cleanTitle);

          rawList.push({
            region: isCambodiaTopic ? 'CAMBODIA' : 'GLOBAL',
            category,
            title: cleanTitle,
            sourceName: sourceName || rule.name,
            rule,
            pubDate,
            publishedAtMs,
            link: linkM ? decodeXml(linkM[1]) : sourceUrl || `https://${rule.domain}`,
          });
          accepted++;
        }
      } catch {
        // skip individual failing feed without crashing response
      } finally {
        clearTimeout(timer);
      }
    })
  );

  rawList.sort((a, b) => b.publishedAtMs - a.publishedAtMs);
  return rawList.slice(0, 24);
}

async function generateAiCommoditySummaryKm(
  items: CommodityNewsItem[]
): Promise<{
  aiSummary: CommodityNewsSummary | null;
  aiError: string | null;
}> {
  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    ''
  ).trim();
  if (!apiKey || items.length === 0) {
    return {
      aiSummary: null,
      aiError: !apiKey
        ? 'មិនទាន់មាន GEMINI_API_KEY — ព័ត៌មានផ្លូវការត្រូវបានបកប្រែជាភាសាខ្មែររួចរាល់ ប៉ុន្តែសេចក្តីសង្ខេប AI មិនទាន់ដំណើរការ។'
        : null,
    };
  }

  const quota = canCallGemini('macro_news');
  if (!quota.allowed) {
    return {
      aiSummary: null,
      aiError: `កូតា Gemini AI កំពុងសម្រាកបណ្ដោះអាសន្ន (${quota.retryAfterSec ?? 60}s) — ព័ត៌មានផ្លូវការទាំងអស់ត្រូវបានបកប្រែជាភាសាខ្មែរខាងក្រោមរួចរាល់។`,
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
    });

    const lines = items
      .slice(0, 14)
      .map(
        (it, i) =>
          `${i + 1}. [${it.region}][${it.categoryLabelKm}] ${it.titleKm} (ប្រភព: ${it.source})`
      )
      .join('\n');

    recordGeminiCall('macro_news');
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are a Cambodian economic analyst writing strictly in clear natural Khmer (use Latin digits 0-9; keep symbols like USD/KHR, XAU/USD, Brent, WTI, OPEC+, FAO, MoC, NBC, MAFF in English). Summarize ONLY the provided verified official headlines without inventing numbers or facts.',
      input: `សង្ខេបព័ត៌មានសេដ្ឋកិច្ចផ្លូវការខាងក្រោម ដោយផ្តោតលើឥទ្ធិពលមកលើតម្លៃទំនិញប្រចាំថ្ងៃ (ប្រេង, អង្ករ/ស្រូវ, ជីកសិកម្ម, ផលិតផលកសិកម្ម, មាស & USD/KHR)៖\n${lines}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            executiveSummaryKm: {type: 'string'},
            highlightsKm: {type: 'array', items: {type: 'string'}},
          },
          required: ['executiveSummaryKm', 'highlightsKm'],
        },
      },
      store: false,
    });

    const parsed = JSON.parse((interaction.output_text || '{}').trim()) as {
      executiveSummaryKm?: string;
      highlightsKm?: string[];
    };

    if (!parsed.executiveSummaryKm) {
      return {aiSummary: null, aiError: null};
    }

    return {
      aiSummary: {
        executiveSummaryKm: sanitizePureKhmer(parsed.executiveSummaryKm.trim()),
        highlightsKm: Array.isArray(parsed.highlightsKm)
          ? parsed.highlightsKm
              .map((s) => sanitizePureKhmer(String(s || '').trim()))
              .filter(Boolean)
              .slice(0, 4)
          : [],
        modelUsed: 'gemini-helium',
      },
      aiError: null,
    };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      recordGeminiQuotaError('macro_news', err);
      return {
        aiSummary: null,
        aiError:
          'កូតា Gemini AI ពេញបណ្ដោះអាសន្ន (429) — ព័ត៌មានផ្លូវការទាំងអស់ត្រូវបានបកប្រែជាភាសាខ្មែរខាងក្រោមរួចរាល់។ សូមពិនិត្យផែនការ API ក្នុង Settings > Secrets ឬសាកល្បងម្ដងទៀតបន្តិចទៀត។',
      };
    }
    return {
      aiSummary: null,
      aiError:
        'មិនអាចបង្កើតសេចក្តីសង្ខេប AI បានបណ្ដោះអាសន្ន — កំពុងបង្ហាញព័ត៌មានផ្លូវការបកប្រែជាភាសាខ្មែរ។',
    };
  }
}

async function buildCommodityNewsPayload(): Promise<CommodityNewsResponse> {
  const rawItems = await fetchOfficialFeeds();
  const translated = await translateHeadlinesToKhmer(rawItems.map((r) => r.title));

  const items: CommodityNewsItem[] = rawItems.map((r, idx) => {
    const rawKm = translated[idx] || r.title;
    const titleKm = sanitizePureKhmer(rawKm) || rawKm;
    const {impact, impactNoteKm} = classifyImpact(r.title, r.category);
    return {
      id: `${r.region.toLowerCase()}-${r.category}-${idx}-${r.publishedAtMs || idx}`,
      region: r.region,
      category: r.category,
      categoryLabelKm: CATEGORY_LABELS[r.category],
      titleKm,
      originalTitle: r.title,
      source: r.sourceName,
      sourceDomain: r.rule.domain,
      sourceType: r.rule.type,
      sourceTypeLabelKm: SOURCE_TYPE_LABELS[r.rule.type],
      pubDate: r.pubDate,
      publishedAtMs: r.publishedAtMs,
      link: r.link,
      impact,
      impactNoteKm,
    };
  });

  const {aiSummary, aiError} = await generateAiCommoditySummaryKm(items);

  // Deduplicate tracked sources list for transparent UI display
  const seenDomains = new Set<string>();
  const trackedSources: CommodityNewsResponse['trackedSources'] = [];
  for (const it of items) {
    if (!seenDomains.has(it.sourceDomain)) {
      seenDomains.add(it.sourceDomain);
      trackedSources.push({
        name: it.source,
        domain: it.sourceDomain,
        type: it.sourceType,
      });
    }
  }

  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    totalCount: items.length,
    aiGenerated: Boolean(aiSummary),
    aiError,
    aiSummary,
    trackedSources: trackedSources.slice(0, 14),
    items,
  };
}

export async function GET(req: NextRequest) {
  const {searchParams} = new URL(req.url);
  const refresh = searchParams.get('refresh') === '1';
  const now = Date.now();
  const cached = globalForCommodityNews.__commodityNewsCache;

  if (!refresh && cached && now - cached.ts < cached.ttlMs) {
    return NextResponse.json({
      ...cached.payload,
      cached: true,
      geminiQuota: getGeminiQuotaStatus(),
    });
  }

  if (!globalForCommodityNews.__commodityNewsInFlight || refresh) {
    globalForCommodityNews.__commodityNewsInFlight = buildCommodityNewsPayload().finally(
      () => {
        globalForCommodityNews.__commodityNewsInFlight = null;
      }
    );
  }

  const payload = await globalForCommodityNews.__commodityNewsInFlight;
  if (payload.items.length > 0) {
    globalForCommodityNews.__commodityNewsCache = {
      ts: Date.now(),
      ttlMs: payload.aiGenerated ? CACHE_TTL_AI_MS : CACHE_TTL_PLAIN_MS,
      payload,
    };
  }

  return NextResponse.json({
    ...payload,
    cached: false,
    geminiQuota: getGeminiQuotaStatus(),
  });
}
