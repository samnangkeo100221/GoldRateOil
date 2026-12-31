const KHMER_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];

const FOREIGN_TERM_REPLACEMENTS: Array<[RegExp, string]> = [
  // Common Thai financial words occasionally leaked by lighter LLMs
  [/สินทรัพย์ปลอดภัย/g, 'ទ្រព្យសកម្មសុវត្ថិភាព'],
  [/สินทรัพย์/g, 'ទ្រព្យសកម្ម'],
  [/ความปลอดภัย/g, 'សុវត្ថិភាព'],
  [/ความเสี่ยง/g, 'ហានិភ័យ'],
  [/ตลาด/g, 'ទីផ្សារ'],
  [/ราคา/g, 'តម្លៃ'],
  [/ทองคำ/g, 'មាស'],
  [/น้ำมัน/g, 'ប្រេង'],
  [/ดอลลาร์/g, 'ដុល្លារ'],
  [/อัตราแลกเปลี่ยน/g, 'អត្រាប្តូរប្រាក់'],
  [/แนวโน้ม/g, 'និន្នាការ'],
  [/แนวรับ/g, 'តំបន់ទ្រ (Support)'],
  [/แนวต้าน/g, 'តំបន់ទប់ (Resistance)'],
  [/เป้าหมาย/g, 'គោលដៅ'],
  [/เงินเฟ้อ/g, 'អតិផរណា'],
  [/ดอกเบี้ย/g, 'អត្រាការប្រាក់'],
  [/ข่าว/g, 'ព័ត៌មាន'],
  [/คำแนะนำ/g, 'អនុសាសន៍'],
  [/สำคัญ/g, 'សំខាន់'],
  [/แข็งค่า/g, 'ឡើងថ្លៃ'],
  [/อ่อนค่า/g, 'ចុះថ្លៃ'],
  [/เพิ่มขึ้น/g, 'កើនឡើង'],
  [/ลดลง/g, 'ថយចុះ'],
  [/ความผันผวน/g, 'ការប្រែប្រួលខ្លាំង'],
  [/และ/g, ' និង '],
  [/ของ/g, ' នៃ '],
  [/ใน/g, ' ក្នុង '],
  [/ที่/g, ' ដែល '],
  // Common CJK leaks (e.g. "区" seen in live output)
  [/区间|區間/g, 'ចន្លោះតម្លៃ'],
  [/区域|區域|区|區/g, 'តំបន់'],
  [/支撑|支撐/g, 'តំបន់ទ្រ (Support)'],
  [/阻力/g, 'តំបន់ទប់ (Resistance)'],
  [/风险|風險/g, 'ហានិភ័យ'],
  [/黄金|黃金/g, 'មាស'],
  [/石油|原油/g, 'ប្រេងឆៅ'],
  [/美元/g, 'ដុល្លារ'],
  [/资产|資產/g, 'ទ្រព្យសកម្ម'],
  [/安全|避险|避險/g, 'សុវត្ថិភាព'],
  [/趋势|趨勢/g, 'និន្នាការ'],
  [/市场|市場/g, 'ទីផ្សារ'],
  [/价格|價格/g, 'តម្លៃ'],
  [/投资者|投資者/g, 'វិនិយោគិន'],
  [/保持|维持|維持/g, 'រក្សា'],
  [/建议|建議/g, 'អនុសាសន៍'],
  [/关注|關注/g, 'តាមដាន'],
  [/波动|波動/g, 'ប្រែប្រួល'],
];

// Detects Thai, Lao, CJK (Chinese/Japanese/Korean), Myanmar, Cyrillic, Arabic/Hebrew
const FOREIGN_SCRIPT_REGEX =
  /[\u0E00-\u0E7F\u0E80-\u0EFF\u1000-\u109F\u3000-\u303F\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\u0400-\u04FF\u0590-\u06FF]/g;

export const PURE_KHMER_SYSTEM_RULE = `You are a senior institutional financial analyst for Cambodia and global markets (XAU/USD, USD/KHR ACLEDA/NBC, Brent/WTI & Cambodia MoC fuel).
STRICT LANGUAGE & QUALITY RULES:
1. Write ALL Khmer text fields in 100% PURE, NATURAL, EASY-TO-UNDERSTAND KHMER (ភាសាខ្មែរសុទ្ធ ១០០%).
2. STRICTLY FORBIDDEN: NEVER output ANY Thai (ภาษาไทย), Lao, Chinese (中文), Japanese, Korean, Myanmar, Cyrillic, or Arabic characters anywhere in the output.
3. For numbers, prices, percentages, and counts, ALWAYS use standard Arabic digits (0-9), e.g. 4,081 / 4,096, $3,561.23, -2.54%, 6/10 — do NOT mix Khmer digits with Arabic digits.
4. Only standard short English market abbreviations are allowed when helpful: USD/KHR, XAU/USD, Brent, WTI, ACLEDA, NBC, MoC, EA92, EA95, RSI, ICT, FVG, MSS, Liquidity Sweep, Break-even, SL, TP, Lot, DXY, US10Y, Fed, CPI, NFP, OPEC, BULLISH, BEARISH, NEUTRAL.
5. Ground EVERY directional claim strictly in the live numbers provided. If a percentage change is negative (e.g., brentChangePct = -2.54%), NEVER say it is rising ("ងើបឡើង") unless clearly distinguishing short-term bounce vs daily drop. Never invent prices far from live inputs.
6. Write CLEAR, DETAILED, WELL-STRUCTURED explanations that general readers can easily understand: explain WHAT is happening right now, WHY it is moving, exact key price zones (Support/Resistance), and practical next steps / risk management.`;

export function convertKhmerDigitsToAscii(input: string): string {
  if (!input) return '';
  return input.replace(/[០-៩]/g, (ch) => {
    const idx = KHMER_DIGITS.indexOf(ch);
    return idx >= 0 ? String(idx) : ch;
  });
}

export function hasForeignScriptLeak(input: unknown): boolean {
  const s = String(input ?? '');
  if (!s) return false;
  FOREIGN_SCRIPT_REGEX.lastIndex = 0;
  return FOREIGN_SCRIPT_REGEX.test(s);
}

export function sanitizePureKhmer(raw: unknown): string {
  let s = String(raw ?? '').trim();
  if (!s) return '';

  // Normalize Khmer digits to uniform Arabic digits for crisp financial readability
  s = convertKhmerDigitsToAscii(s);

  // Replace known leaked Thai/Chinese financial words with proper Khmer first
  for (const [pattern, replacement] of FOREIGN_TERM_REPLACEMENTS) {
    s = s.replace(pattern, replacement);
  }

  // Strip any remaining non-Khmer foreign scripts
  s = s.replace(FOREIGN_SCRIPT_REGEX, '');

  // Clean up duplicate spaces & punctuation artifacts
  s = s
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([។៕៖,])/g, '$1')
    .replace(/([។៕])\s*[។៕]+/g, '$1')
    .replace(/\(\s*\)/g, '')
    .trim();

  return s;
}

export function clipAtSentence(raw: unknown, maxLen: number): string {
  const s = sanitizePureKhmer(raw);
  if (!s || s.length <= maxLen) return s;

  const slice = s.slice(0, maxLen);
  const lastKhan = slice.lastIndexOf('។');
  if (lastKhan >= Math.floor(maxLen * 0.45)) {
    return slice.slice(0, lastKhan + 1).trim();
  }
  const lastNewline = slice.lastIndexOf('\n');
  if (lastNewline >= Math.floor(maxLen * 0.5)) {
    return slice.slice(0, lastNewline).trim();
  }
  const lastSpace = slice.lastIndexOf(' ');
  if (lastSpace >= Math.floor(maxLen * 0.55)) {
    return `${slice.slice(0, lastSpace).trim()}…`;
  }
  return `${slice.trim()}…`;
}

export function hasKhmerLetters(raw: unknown): boolean {
  const s = String(raw ?? '').trim();
  if (!s) return false;
  const kh = (s.match(/[\u1780-\u17FF]/g) || []).length;
  const lat = (s.match(/[A-Za-z]/g) || []).length;
  return kh >= 5 && kh >= lat * 0.45;
}

const NEWS_EXCLUDE_REGEX =
  /\b(counterfeit|fake\s+(?:money|banknote|currency|riel)|ai[- ]generated|scam|arrest(?:ed)?|murder|crime|accident|sport|football|soccer|concert|celebrity|movie|recipe|tourism|weather\s+forecast|lottery|horoscope|ecosystem\s+building|brand\s+story|award)\b|ក្លែងក្លាយ|ប៉ូលិស|ចាប់ខ្លួន|គ្រោះថ្នាក់ចរាចរណ៍|កីឡា|បាល់ទាត់|តារា|ភាពយន្ត|ទេសចរណ៍|អេកូឡូស៊ីហិរញ្ញវត្ថុ/i;

const NEWS_INCLUDE_REGEX =
  /\b(fed|fomc|powell|federal\s+reserve|interest\s+rate|rate\s+cut|rate\s+hike|inflation|cpi|pce|nfp|non-?farm|payroll|gdp|recession|tariff|sanction|war|missile|strike|opec|brent|wti|crude|oil|fuel|gasoline|diesel|gold|xau|silver|bullion|dxy|dollar|treasury|yield|bond|usd|khr|riel|nbc|national\s+bank|moc|ministry\s+of\s+commerce|acleda|central\s+bank|ecb|boj|de-?dollarization|exchange\s+rate|forex|macro|economy|economic|subsidy|energy|commodity|liquidity)\b|មាស|ប្រេង|សាំង|ម៉ាស៊ូត|ដុល្លារ|ប្រាក់រៀល|រៀល|អត្រាប្តូរប្រាក់|អត្រាការប្រាក់|ធនាគារជាតិ|ធនាគារកណ្តាល|ក្រសួងពាណិជ្ជកម្ម|អតិផរណា|សេដ្ឋកិច្ច|ពន្ធគយ|សង្គ្រាម|បម្រែបម្រួលតម្លៃ|ទុនបម្រុង|ទីផ្សារហិរញ្ញវត្ថុ/i;

export function isMarketRelevantNews(rawTitle: unknown): boolean {
  const t = String(rawTitle ?? '').trim();
  if (t.length < 12) return false;
  if (NEWS_EXCLUDE_REGEX.test(t)) return false;
  return NEWS_INCLUDE_REGEX.test(t);
}

const NEWS_PREFIX_STRIP_REGEX =
  /^(?:ការព្យាករណ៍តម្លៃមាស|តម្លៃមាសថ្ងៃនេះ|ការព្យាករណ៍តម្លៃប្រេង|តម្លៃប្រេងថ្ងៃនេះ|ព័ត៌មានទាន់ហេតុការណ៍|ជុំវិញពិភពលោក|សេដ្ឋកិច្ច|អត្រាប្តូរប្រាក់|មាស|ប្រេង|Gold\s+Price\s+(?:Forecast|Today)|Oil\s+Price\s+(?:Forecast|Today)|Breaking\s+News|Breaking)\s*[:៖-]\s*/i;

const NEWS_TAIL_NOISE_REGEX =
  /(?:[;?!]\s*(?:តើ[^។\n]*\??|what\s+next\??|can\s+it\s+last\??|here'?s\s+why.*))$|\s*[-|–—]\s*(?:Reuters|Bloomberg|FXStreet|Investing\.com|Kitco|CNBC|AP\s+News|Khmer\s+Times|Phnom\s+Penh\s+Post|CamboJA|Kiripost).*$/i;

export function summarizeKhmerNewsBullet(rawTitle: unknown, maxLen = 115): string {
  let s = sanitizePureKhmer(rawTitle);
  if (!s) return '';

  // Remove SEO/clickbait prefixes & trailing rhetorical questions / outlet suffixes
  s = s.replace(NEWS_PREFIX_STRIP_REGEX, '').trim();
  s = s.replace(NEWS_TAIL_NOISE_REGEX, '').trim();
  s = s.replace(/^["'«»“”]+|["'«»“”]+$/g, '').trim();
  s = s.replace(/[;:,]+$/g, '').trim();

  if (s.length <= maxLen) return s;
  return clipAtSentence(s, maxLen);
}

