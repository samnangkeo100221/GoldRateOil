import fs from 'node:fs';
import path from 'node:path';

export type GeminiFeature = 'moc_ocr' | 'ai_analysis' | 'macro_news' | 'translate';

interface QuotaPersistedState {
  dayKey: string;
  dayCount: number;
  byFeature: Record<GeminiFeature, number>;
  recentTimestamps: number[];
  globalCooldownUntil: number;
  featureCooldownUntil: Partial<Record<GeminiFeature, number>>;
  lastQuotaError: string | null;
  lastQuotaErrorAt: string | null;
}

export interface QuotaCheckResult {
  allowed: boolean;
  reason?: 'DAILY_LIMIT' | 'MINUTE_LIMIT' | 'COOLDOWN_GLOBAL' | 'COOLDOWN_FEATURE' | 'NO_API_KEY';
  retryAfterSec?: number;
  remainingDay: number;
  remainingMinute: number;
}

export interface GeminiQuotaStatus {
  dayKey: string;
  usedToday: number;
  maxPerDay: number;
  remainingDay: number;
  usedLastMinute: number;
  maxPerMinute: number;
  remainingMinute: number;
  byFeature: Record<GeminiFeature, number>;
  globalCooldownActive: boolean;
  globalCooldownSec: number;
  lastQuotaError: string | null;
  lastQuotaErrorAt: string | null;
}

const QUOTA_FILE = path.join('/tmp', 'goldrateoil-gemini-quota.json');
const ONE_MINUTE_MS = 60 * 1000;
const DEFAULT_MAX_RPM = 10;
const DEFAULT_MAX_RPD = 250;
const GLOBAL_429_COOLDOWN_MS = 2 * 60 * 1000;
const FEATURE_429_COOLDOWN_MS = 5 * 60 * 1000;

function getIctDayKey(nowMs = Date.now()): string {
  const ict = new Date(nowMs + 7 * 3600 * 1000);
  const y = ict.getUTCFullYear();
  const m = String(ict.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ict.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function emptyState(dayKey: string): QuotaPersistedState {
  return {
    dayKey,
    dayCount: 0,
    byFeature: {
      moc_ocr: 0,
      ai_analysis: 0,
      macro_news: 0,
      translate: 0,
    },
    recentTimestamps: [],
    globalCooldownUntil: 0,
    featureCooldownUntil: {},
    lastQuotaError: null,
    lastQuotaErrorAt: null,
  };
}

function getLimits(): {maxRpm: number; maxRpd: number} {
  const envRpm = Number(process.env.GEMINI_MAX_RPM);
  const envRpd = Number(process.env.GEMINI_MAX_RPD);
  return {
    maxRpm:
      Number.isFinite(envRpm) && envRpm >= 1 && envRpm <= 1000
        ? Math.floor(envRpm)
        : DEFAULT_MAX_RPM,
    maxRpd:
      Number.isFinite(envRpd) && envRpd >= 5 && envRpd <= 50000
        ? Math.floor(envRpd)
        : DEFAULT_MAX_RPD,
  };
}

const globalForQuota = globalThis as typeof globalThis & {
  __goldRateOilGeminiQuota?: QuotaPersistedState;
};

function readStateFromDisk(): QuotaPersistedState | null {
  try {
    if (!fs.existsSync(QUOTA_FILE)) return null;
    const raw = fs.readFileSync(QUOTA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<QuotaPersistedState>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.dayKey !== 'string') {
      return null;
    }
    return {
      dayKey: parsed.dayKey,
      dayCount: Number(parsed.dayCount) || 0,
      byFeature: {
        moc_ocr: Number(parsed.byFeature?.moc_ocr) || 0,
        ai_analysis: Number(parsed.byFeature?.ai_analysis) || 0,
        macro_news: Number(parsed.byFeature?.macro_news) || 0,
        translate: Number(parsed.byFeature?.translate) || 0,
      },
      recentTimestamps: Array.isArray(parsed.recentTimestamps)
        ? parsed.recentTimestamps.filter((t): t is number => typeof t === 'number' && Number.isFinite(t))
        : [],
      globalCooldownUntil: Number(parsed.globalCooldownUntil) || 0,
      featureCooldownUntil:
        parsed.featureCooldownUntil && typeof parsed.featureCooldownUntil === 'object'
          ? parsed.featureCooldownUntil
          : {},
      lastQuotaError: typeof parsed.lastQuotaError === 'string' ? parsed.lastQuotaError : null,
      lastQuotaErrorAt: typeof parsed.lastQuotaErrorAt === 'string' ? parsed.lastQuotaErrorAt : null,
    };
  } catch {
    return null;
  }
}

function persistState(state: QuotaPersistedState): void {
  try {
    fs.writeFileSync(QUOTA_FILE, JSON.stringify(state), 'utf8');
  } catch {
    // ignore read-only fs
  }
}

function loadState(nowMs = Date.now()): QuotaPersistedState {
  const today = getIctDayKey(nowMs);
  if (!globalForQuota.__goldRateOilGeminiQuota) {
    globalForQuota.__goldRateOilGeminiQuota = readStateFromDisk() || emptyState(today);
  }
  const st = globalForQuota.__goldRateOilGeminiQuota;
  if (st.dayKey !== today) {
    const fresh = emptyState(today);
    globalForQuota.__goldRateOilGeminiQuota = fresh;
    persistState(fresh);
    return fresh;
  }
  st.recentTimestamps = st.recentTimestamps.filter((ts) => nowMs - ts < ONE_MINUTE_MS);
  return st;
}

export function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /RESOURCE_EXHAUSTED|429|quota|rate.?limit/i.test(msg);
}

export function canCallGemini(feature: GeminiFeature): QuotaCheckResult {
  const nowMs = Date.now();
  const {maxRpm, maxRpd} = getLimits();
  const st = loadState(nowMs);
  const remainingDay = Math.max(0, maxRpd - st.dayCount);
  const remainingMinute = Math.max(0, maxRpm - st.recentTimestamps.length);

  const apiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    ''
  ).trim();
  if (!apiKey) {
    return {
      allowed: false,
      reason: 'NO_API_KEY',
      remainingDay,
      remainingMinute,
    };
  }

  if (st.globalCooldownUntil > nowMs) {
    return {
      allowed: false,
      reason: 'COOLDOWN_GLOBAL',
      retryAfterSec: Math.ceil((st.globalCooldownUntil - nowMs) / 1000),
      remainingDay,
      remainingMinute,
    };
  }

  const featCooldown = st.featureCooldownUntil[feature] || 0;
  if (featCooldown > nowMs) {
    return {
      allowed: false,
      reason: 'COOLDOWN_FEATURE',
      retryAfterSec: Math.ceil((featCooldown - nowMs) / 1000),
      remainingDay,
      remainingMinute,
    };
  }

  // Reserve a small emergency buffer for MoC OCR & manual user analysis
  if (feature === 'translate' && remainingDay <= 25) {
    return {
      allowed: false,
      reason: 'DAILY_LIMIT',
      remainingDay,
      remainingMinute,
    };
  }

  if (st.dayCount >= maxRpd) {
    return {
      allowed: false,
      reason: 'DAILY_LIMIT',
      remainingDay: 0,
      remainingMinute,
    };
  }

  if (st.recentTimestamps.length >= maxRpm) {
    const oldest = st.recentTimestamps[0] || nowMs;
    return {
      allowed: false,
      reason: 'MINUTE_LIMIT',
      retryAfterSec: Math.max(1, Math.ceil((ONE_MINUTE_MS - (nowMs - oldest)) / 1000)),
      remainingDay,
      remainingMinute: 0,
    };
  }

  return {
    allowed: true,
    remainingDay,
    remainingMinute,
  };
}

export function recordGeminiCall(feature: GeminiFeature): void {
  const nowMs = Date.now();
  const st = loadState(nowMs);
  st.dayCount += 1;
  st.byFeature[feature] = (st.byFeature[feature] || 0) + 1;
  st.recentTimestamps.push(nowMs);
  persistState(st);
}

export function recordGeminiQuotaError(feature: GeminiFeature, err: unknown): void {
  const nowMs = Date.now();
  const st = loadState(nowMs);
  const msg = err instanceof Error ? err.message : String(err || 'Quota limit');
  st.globalCooldownUntil = Math.max(st.globalCooldownUntil, nowMs + GLOBAL_429_COOLDOWN_MS);
  st.featureCooldownUntil[feature] = nowMs + FEATURE_429_COOLDOWN_MS;
  st.lastQuotaError = msg.slice(0, 200);
  st.lastQuotaErrorAt = new Date(nowMs).toISOString();
  persistState(st);
}

export function getGeminiQuotaStatus(): GeminiQuotaStatus {
  const nowMs = Date.now();
  const {maxRpm, maxRpd} = getLimits();
  const st = loadState(nowMs);
  const globalCooldownSec =
    st.globalCooldownUntil > nowMs
      ? Math.ceil((st.globalCooldownUntil - nowMs) / 1000)
      : 0;
  return {
    dayKey: st.dayKey,
    usedToday: st.dayCount,
    maxPerDay: maxRpd,
    remainingDay: Math.max(0, maxRpd - st.dayCount),
    usedLastMinute: st.recentTimestamps.length,
    maxPerMinute: maxRpm,
    remainingMinute: Math.max(0, maxRpm - st.recentTimestamps.length),
    byFeature: {...st.byFeature},
    globalCooldownActive: globalCooldownSec > 0,
    globalCooldownSec,
    lastQuotaError: st.lastQuotaError,
    lastQuotaErrorAt: st.lastQuotaErrorAt,
  };
}
