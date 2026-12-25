import {GoogleGenAI, Type} from '@google/genai';

export interface PublicGoldChannelQuote {
  id: string;
  shopName: string;
  channelHandle: string;
  channelUrl: string;
  postUrl: string | null;
  postText: string | null;
  postedAt: string | null;
  imageUrl: string | null;
  parsedSummary: string | null;
  buyPerTaelUsd: number | null;
  sellPerTaelUsd: number | null;
  buyPerChiUsd: number | null;
  sellPerChiUsd: number | null;
  parsedWithAi: boolean;
}

interface ChannelDefinition {
  id: string;
  shopName: string;
  handle: string;
}

// Verified active public Phnom Penh gold-shop Telegram channels (daily rate posters)
export const PUBLIC_GOLD_CHANNELS: ChannelDefinition[] = [
  {
    id: 'hakkunthea',
    shopName: 'ហាក់គន្ធា',
    handle: 'hakkuntheajewelry',
  },
  {
    id: 'hangmeas',
    shopName: 'ហង្សមាស',
    handle: 'hangmeas2121',
  },
];

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const CACHE_TTL_MS = 10 * 60 * 1000;

interface ParsedImageCacheEntry {
  summary: string | null;
  buyPerTaelUsd: number | null;
  sellPerTaelUsd: number | null;
  buyPerChiUsd: number | null;
  sellPerChiUsd: number | null;
}

const globalForChannels = globalThis as typeof globalThis & {
  __khPublicGoldChannelsCache?: {
    ts: number;
    items: PublicGoldChannelQuote[];
  };
  __khPublicGoldImageCache?: Map<string, ParsedImageCacheEntry>;
};

function getImageCache(): Map<string, ParsedImageCacheEntry> {
  if (!globalForChannels.__khPublicGoldImageCache) {
    globalForChannels.__khPublicGoldImageCache = new Map();
  }
  return globalForChannels.__khPublicGoldImageCache;
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#33;/g, '!')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractInlinePriceSummary(text: string | null): ParsedImageCacheEntry | null {
  if (!text) return null;
  // Look for realistic USD gold numbers in plain text posts (e.g. $4,350 or 435$ per chi)
  const chiMatch = text.match(/(?:ជី|chi)[^0-9]{0,15}\$?\s*([3-7][0-9]{2}(?:\.[0-9]{1,2})?)/i);
  const taelMatch = text.match(/(?:តម្លឹង|tael)[^0-9]{0,15}\$?\s*([3-7],?[0-9]{3}(?:\.[0-9]{1,2})?)/i);
  if (!chiMatch && !taelMatch) return null;
  const chi = chiMatch ? Number(chiMatch[1].replace(/,/g, '')) : null;
  const tael = taelMatch ? Number(taelMatch[1].replace(/,/g, '')) : null;
  const parts: string[] = [];
  if (tael) parts.push(`$${tael.toLocaleString('en-US')}/តម្លឹង`);
  if (chi) parts.push(`$${chi.toLocaleString('en-US')}/ជី`);
  return {
    summary: parts.length > 0 ? parts.join(' | ') : null,
    buyPerTaelUsd: tael,
    sellPerTaelUsd: null,
    buyPerChiUsd: chi,
    sellPerChiUsd: null,
  };
}

async function parseGoldPosterWithGemini(
  imageUrl: string,
  shopName: string
): Promise<ParsedImageCacheEntry | null> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;

  const cache = getImageCache();
  if (cache.has(imageUrl)) {
    return cache.get(imageUrl) || null;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    let imgResp: Response;
    try {
      imgResp = await fetch(imageUrl, {
        signal: controller.signal,
        headers: {'User-Agent': USER_AGENT},
        cache: 'no-store',
      });
    } finally {
      clearTimeout(timer);
    }

    if (!imgResp.ok) return null;
    const arr = await imgResp.arrayBuffer();
    if (arr.byteLength < 1000 || arr.byteLength > 4 * 1024 * 1024) return null;
    const base64 = Buffer.from(arr).toString('base64');
    const mimeType = imgResp.headers.get('content-type')?.split(';')[0] || 'image/jpeg';

    const ai = new GoogleGenAI({apiKey});
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {inlineData: {mimeType, data: base64}},
            {
              text:
                `Extract today's 24K / 9999 / មាសទឹក១០ gold price in USD from this Cambodia gold shop poster (${shopName}). ` +
                'Return null for any field not clearly printed. Do not guess. ' +
                'If the price is per ជី (chi, ~3.75g), set buyPerChiUsd / sellPerChiUsd. ' +
                'If the price is per តម្លឹង (tael, ~37.5g), set buyPerTaelUsd / sellPerTaelUsd. ' +
                'Set summary to a very short Khmer string like "ទិញ $435 | លក់ $440 /ជី" or null if unreadable.',
            },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            buyPerTaelUsd: {type: Type.NUMBER, nullable: true},
            sellPerTaelUsd: {type: Type.NUMBER, nullable: true},
            buyPerChiUsd: {type: Type.NUMBER, nullable: true},
            sellPerChiUsd: {type: Type.NUMBER, nullable: true},
            summary: {type: Type.STRING, nullable: true},
          },
        },
      },
    });

    const raw = response.text || '';
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ParsedImageCacheEntry>;

    const sanitize = (v: unknown, min: number, max: number): number | null => {
      if (typeof v !== 'number' || !Number.isFinite(v)) return null;
      return v >= min && v <= max ? Number(v.toFixed(2)) : null;
    };

    const entry: ParsedImageCacheEntry = {
      buyPerTaelUsd: sanitize(parsed.buyPerTaelUsd, 1500, 12000),
      sellPerTaelUsd: sanitize(parsed.sellPerTaelUsd, 1500, 12000),
      buyPerChiUsd: sanitize(parsed.buyPerChiUsd, 150, 1200),
      sellPerChiUsd: sanitize(parsed.sellPerChiUsd, 150, 1200),
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim().slice(0, 80)
          : null,
    };

    if (!entry.summary) {
      const parts: string[] = [];
      if (entry.buyPerTaelUsd || entry.sellPerTaelUsd) {
        parts.push(
          `ទិញ ${entry.buyPerTaelUsd ? `$${entry.buyPerTaelUsd}` : '--'} | លក់ ${entry.sellPerTaelUsd ? `$${entry.sellPerTaelUsd}` : '--'} /តម្លឹង`
        );
      } else if (entry.buyPerChiUsd || entry.sellPerChiUsd) {
        parts.push(
          `ទិញ ${entry.buyPerChiUsd ? `$${entry.buyPerChiUsd}` : '--'} | លក់ ${entry.sellPerChiUsd ? `$${entry.sellPerChiUsd}` : '--'} /ជី`
        );
      }
      entry.summary = parts.length > 0 ? parts.join(' ') : null;
    }

    if (cache.size > 40) {
      const firstKey = cache.keys().next().value;
      if (firstKey) cache.delete(firstKey);
    }
    cache.set(imageUrl, entry);
    return entry;
  } catch {
    return null;
  }
}

async function scrapeSingleChannel(def: ChannelDefinition): Promise<PublicGoldChannelQuote> {
  const channelUrl = `https://t.me/s/${def.handle}`;
  const fallback: PublicGoldChannelQuote = {
    id: def.id,
    shopName: def.shopName,
    channelHandle: `@${def.handle}`,
    channelUrl,
    postUrl: null,
    postText: null,
    postedAt: null,
    imageUrl: null,
    parsedSummary: null,
    buyPerTaelUsd: null,
    sellPerTaelUsd: null,
    buyPerChiUsd: null,
    sellPerChiUsd: null,
    parsedWithAi: false,
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5500);
    let resp: Response;
    try {
      resp = await fetch(channelUrl, {
        signal: controller.signal,
        headers: {'User-Agent': USER_AGENT, Accept: 'text/html'},
        cache: 'no-store',
      });
    } finally {
      clearTimeout(timer);
    }
    if (!resp.ok) return fallback;

    const html = await resp.text();
    const blocks = html.split('class="tgme_widget_message_wrap').slice(1);
    if (blocks.length === 0) return fallback;

    // Pick the newest block that has either a poster image or a price/date text
    let chosen = blocks[blocks.length - 1];
    for (let i = blocks.length - 1; i >= Math.max(0, blocks.length - 5); i--) {
      if (
        blocks[i].includes('telesco.pe/file/') ||
        /ហាងឆេង|តម្លៃមាស|24K|9999/i.test(blocks[i])
      ) {
        chosen = blocks[i];
        break;
      }
    }

    const postHrefMatch = chosen.match(/data-post="([^"]+)"/);
    const postUrl = postHrefMatch ? `https://t.me/${postHrefMatch[1]}` : null;

    const textMatch = chosen.match(/class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    const postText = textMatch ? stripHtml(textMatch[1]).slice(0, 180) : null;

    const timeMatch = chosen.match(/datetime="([^"]+)"/);
    const postedAt = timeMatch ? timeMatch[1] : null;

    const imgMatch = chosen.match(/https:\/\/cdn[0-9]*\.telesco\.pe\/file\/[^"') ]+/);
    const imageUrl = imgMatch ? imgMatch[0] : null;

    let parsed = extractInlinePriceSummary(postText);
    let parsedWithAi = false;

    if (!parsed && imageUrl) {
      const aiParsed = await parseGoldPosterWithGemini(imageUrl, def.shopName);
      if (aiParsed && (aiParsed.summary || aiParsed.buyPerChiUsd || aiParsed.buyPerTaelUsd)) {
        parsed = aiParsed;
        parsedWithAi = true;
      }
    }

    return {
      ...fallback,
      postUrl,
      postText,
      postedAt,
      imageUrl,
      parsedSummary: parsed?.summary ?? null,
      buyPerTaelUsd: parsed?.buyPerTaelUsd ?? null,
      sellPerTaelUsd: parsed?.sellPerTaelUsd ?? null,
      buyPerChiUsd: parsed?.buyPerChiUsd ?? null,
      sellPerChiUsd: parsed?.sellPerChiUsd ?? null,
      parsedWithAi,
    };
  } catch {
    return fallback;
  }
}

export async function fetchPublicGoldChannels(force = false): Promise<PublicGoldChannelQuote[]> {
  const cached = globalForChannels.__khPublicGoldChannelsCache;
  if (!force && cached && Date.now() - cached.ts < CACHE_TTL_MS && cached.items.length > 0) {
    return cached.items;
  }

  const results = await Promise.all(PUBLIC_GOLD_CHANNELS.map((def) => scrapeSingleChannel(def)));
  const hasAnyLive = results.some((r) => r.postUrl || r.postedAt || r.parsedSummary);

  if (hasAnyLive) {
    globalForChannels.__khPublicGoldChannelsCache = {
      ts: Date.now(),
      items: results,
    };
    return results;
  }

  return cached?.items ?? results;
}
