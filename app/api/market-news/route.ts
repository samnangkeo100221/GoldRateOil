import {NextResponse} from 'next/server';
import {translateHeadlinesToKhmer} from '@/lib/translate-khmer';
import {getGeminiQuotaStatus} from '@/lib/gemini-quota';

const MARKET_NEWS_CACHE_TTL_MS = 10 * 60 * 1000;
const globalForMarketNews = globalThis as typeof globalThis & {
  __marketNewsCache?: {ts: number; items: EconomicHeadlineItem[]; updatedAt: string};
  __marketNewsInFlight?: Promise<EconomicHeadlineItem[]> | null;
};

export interface EconomicHeadlineItem {
  id: string;
  asset: 'forex' | 'gold' | 'fuel';
  scope: string;
  tag: 'អត្រាប្តូរប្រាក់' | 'មាស XAU' | 'ប្រេងឥន្ធនៈ';
  title: string;
  originalTitle: string;
  source: string;
  pubDate: string;
  link: string;
  impact: 'UP' | 'DOWN' | 'NEUTRAL';
  impactNoteKm: string;
}

const RSS_FEEDS: Array<{
  asset: 'forex' | 'gold' | 'fuel';
  scope: string;
  tag: 'អត្រាប្តូរប្រាក់' | 'មាស XAU' | 'ប្រេងឥន្ធនៈ';
  url: string;
}> = [
  {
    asset: 'forex',
    scope: 'អត្រាប្តូរប្រាក់ & ធនាគារកណ្តាល (USD/KHR & Fed)',
    tag: 'អត្រាប្តូរប្រាក់',
    url: 'https://news.google.com/rss/search?q=(US+dollar+exchange+rate+OR+Federal+Reserve+interest+rate+OR+Cambodia+riel+NBC)&hl=en-US&gl=US&ceid=US:en',
  },
  {
    asset: 'gold',
    scope: 'ទីផ្សារមាសអន្តរជាតិ (Spot Gold XAU/USD)',
    tag: 'មាស XAU',
    url: 'https://news.google.com/rss/search?q=(gold+price+XAU+OR+spot+gold+bullion+market+forecast)&hl=en-US&gl=US&ceid=US:en',
  },
  {
    asset: 'fuel',
    scope: 'ទីផ្សារប្រេងឥន្ធនៈពិភពលោក (Brent, WTI & OPEC+)',
    tag: 'ប្រេងឥន្ធនៈ',
    url: 'https://news.google.com/rss/search?q=(Brent+crude+oil+price+OR+WTI+crude+oil+OR+OPEC+production)&hl=en-US&gl=US&ceid=US:en',
  },
];

function decodeXmlEntities(str: string): string {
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

function parseRssXmlItems(xml: string, maxItems = 4) {
  const items: Array<{
    title: string;
    source: string;
    pubDate: string;
    link: string;
  }> = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null && items.length < maxItems) {
    const block = match[1];
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const sourceMatch = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i);
    const pubDateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
    const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);

    const fullTitle = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    if (!fullTitle) continue;

    const parts = fullTitle.split(' - ');
    const cleanTitle =
      parts.length > 1 ? parts.slice(0, -1).join(' - ').trim() : fullTitle;
    const inferredSource =
      parts.length > 1 ? parts[parts.length - 1].trim() : 'Global Financial Wire';

    const source = sourceMatch
      ? decodeXmlEntities(sourceMatch[1])
      : inferredSource;
    const pubDateRaw = pubDateMatch ? decodeXmlEntities(pubDateMatch[1]) : '';
    let pubDateFormatted = '';
    if (pubDateRaw) {
      const parsed = new Date(pubDateRaw);
      if (!isNaN(parsed.getTime())) {
        pubDateFormatted = parsed.toLocaleString('en-GB', {
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    }
    const link = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';

    items.push({
      title: cleanTitle,
      source,
      pubDate: pubDateFormatted,
      link,
    });
  }
  return items;
}

function classifyHeadlineImpact(
  enTitle: string,
  asset: 'forex' | 'gold' | 'fuel'
): {impact: 'UP' | 'DOWN' | 'NEUTRAL'; impactNoteKm: string} {
  const lower = enTitle.toLowerCase();
  const upWords = [
    'surge',
    'surges',
    'rally',
    'rallies',
    'gain',
    'gains',
    'rise',
    'rises',
    'soar',
    'soars',
    'jump',
    'jumps',
    'high',
    'record',
    'bullish',
    'climb',
    'climbs',
    'boost',
    'cut output',
    'safe-haven',
    'safe haven',
    'upbeat',
  ];
  const downWords = [
    'drop',
    'drops',
    'fall',
    'falls',
    'slide',
    'slides',
    'dip',
    'dips',
    'plunge',
    'plunges',
    'tumble',
    'tumbles',
    'low',
    'bearish',
    'weak',
    'weaken',
    'decline',
    'declines',
    'slump',
    'ease',
    'eases',
    'pullback',
  ];

  let score = 0;
  for (const w of upWords) {
    if (lower.includes(w)) score += 1;
  }
  for (const w of downWords) {
    if (lower.includes(w)) score -= 1;
  }

  if (score > 0) {
    const note =
      asset === 'gold'
        ? 'ជំរុញតម្លៃមាសឱ្យមានសន្ទុះកើនឡើង (Bullish Gold)'
        : asset === 'fuel'
          ? 'ដាក់សម្ពាធឱ្យតម្លៃប្រេងឆៅកើនឡើង (Bullish Oil)'
          : 'ជំរុញតម្រូវការ និងកម្លាំងប្រាក់ដុល្លារ (Bullish USD)';
    return {impact: 'UP', impactNoteKm: note};
  }
  if (score < 0) {
    const note =
      asset === 'gold'
        ? 'ដាក់សម្ពាធឱ្យតម្លៃមាសថយចុះ ឬកែតម្រូវ (Bearish Gold)'
        : asset === 'fuel'
          ? 'ជួយឱ្យតម្លៃប្រេងឆៅ និងសាំងធូរថ្លៃ (Bearish Oil)'
          : 'ធ្វើឱ្យសន្ទស្សន៍ប្រាក់ដុល្លារថមថយកម្លាំង (Bearish USD)';
    return {impact: 'DOWN', impactNoteKm: note};
  }
  return {
    impact: 'NEUTRAL',
    impactNoteKm:
      asset === 'gold'
        ? 'ព្រឹត្តិការណ៍សេដ្ឋកិច្ចត្រូវតាមដានសម្រាប់ទីផ្សារមាស'
        : asset === 'fuel'
          ? 'ព្រឹត្តិការណ៍ផ្គត់ផ្គង់ថាមពលត្រូវតាមដាន'
          : 'ព្រឹត្តិការណ៍គោលនយោបាយរូបិយវត្ថុត្រូវតាមដាន',
  };
}

async function fetchAllMarketNews(): Promise<EconomicHeadlineItem[]> {
  const results: EconomicHeadlineItem[] = [];

  await Promise.all(
    RSS_FEEDS.map(async (feed) => {
      try {
        const resp = await fetch(feed.url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; CambodiaMarketTracker/1.0)',
          },
          cache: 'no-store',
        });
        if (!resp.ok) return;
        const xml = await resp.text();
        const rawItems = parseRssXmlItems(xml, 4);
        const translatedTitles = await translateHeadlinesToKhmer(
          rawItems.map((item) => item.title)
        );

        for (let i = 0; i < rawItems.length; i++) {
          const item = rawItems[i];
          const kmTitle = translatedTitles[i] || item.title;
          const {impact, impactNoteKm} = classifyHeadlineImpact(
            item.title,
            feed.asset
          );
          results.push({
            id: `${feed.asset}-${i}-${Date.now()}`,
            asset: feed.asset,
            scope: feed.scope,
            tag: feed.tag,
            title: kmTitle,
            originalTitle: item.title,
            source: item.source,
            pubDate: item.pubDate,
            link: item.link,
            impact,
            impactNoteKm,
          });
        }
      } catch {
        // ignore individual feed errors
      }
    })
  );

  return results;
}

export async function GET() {
  const now = Date.now();
  const cached = globalForMarketNews.__marketNewsCache;
  if (cached && cached.items.length > 0 && now - cached.ts < MARKET_NEWS_CACHE_TTL_MS) {
    return NextResponse.json({
      ok: true,
      cached: true,
      updatedAt: cached.updatedAt,
      count: cached.items.length,
      sources: RSS_FEEDS.map((f) => f.url),
      syntheticDataUsed: false,
      geminiQuota: getGeminiQuotaStatus(),
      items: cached.items,
    });
  }

  if (!globalForMarketNews.__marketNewsInFlight) {
    globalForMarketNews.__marketNewsInFlight = fetchAllMarketNews().finally(() => {
      globalForMarketNews.__marketNewsInFlight = null;
    });
  }

  const results = await globalForMarketNews.__marketNewsInFlight;
  const updatedAt = new Date().toISOString();
  if (results.length > 0) {
    globalForMarketNews.__marketNewsCache = {
      ts: Date.now(),
      items: results,
      updatedAt,
    };
  }

  return NextResponse.json({
    ok: true,
    cached: false,
    updatedAt,
    count: results.length,
    sources: RSS_FEEDS.map((f) => f.url),
    syntheticDataUsed: false,
    geminiQuota: getGeminiQuotaStatus(),
    items: results,
  });
}
