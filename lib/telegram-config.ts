import fs from 'node:fs';
import path from 'node:path';

export const BOT_TOKEN_PATTERN = /^[0-9]{6,15}:[A-Za-z0-9_-]{15,}$/;
export const CHAT_ID_PATTERN = /^(@[a-zA-Z0-9_]{4,64}|-?[0-9]{5,20})$/;

const STATE_CACHE_PATH = path.join('/tmp', 'goldrateoil-auto-state.json');

function readPersistedAutoCheckState(): AutoCheckState {
  try {
    if (!fs.existsSync(STATE_CACHE_PATH)) return {};
    const raw = fs.readFileSync(STATE_CACHE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as AutoCheckState;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePersistedAutoCheckState(state: AutoCheckState): void {
  try {
    fs.writeFileSync(STATE_CACHE_PATH, JSON.stringify(state), 'utf8');
  } catch {
    // Ignore read-only filesystem errors
  }
}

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
  acledaAsOf?: string;
  goldShopQuotes?: Array<{shopName: string; summary: string; url?: string}>;
  updatedAt?: string;
}

export interface TelegramPublicStatus {
  configured: boolean;
  tokenSource: 'env' | 'runtime' | 'none';
  chatIdConfigured: boolean;
  defaultChatId: string;
  chatIdSource: 'env' | 'runtime' | 'none';
  botUsername: string | null;
  serverAutoEnabled: boolean;
  checkIntervalSec: number;
  lastCheckedAt: string | null;
  lastSentAt: string | null;
  lastError: string | null;
  lastTriggeredTopics: string[];
  totalSentCount: number;
  envPersistent: boolean;
  schedulerRunning: boolean;
  acledaStepKhr: number;
  forexStepKhr: number;
  khFuelStepKhr: number;
  goldStepUsd: number;
  goldExtremeStepUsd: number;
  oilStepUsd: number;
  oilExtremeStepUsd: number;
  oilExtremePct: number;
}

interface TelegramRuntimeStore {
  botToken: string;
  chatId: string;
  botUsername: string | null;
  serverAutoEnabled: boolean;
  checkIntervalSec: number;
  lastCheckedAt: string | null;
  lastSentAt: string | null;
  lastError: string | null;
  lastTriggeredTopics: string[];
  totalSentCount: number;
  lastMocCheckedAt: number;
  autoCheckState: AutoCheckState;
  schedulerStarted: boolean;
  schedulerTimer: ReturnType<typeof setInterval> | null;
  checkInFlight: boolean;
  schedulerRunner: (() => Promise<void>) | null;
  acledaStepKhr: number;
  forexStepKhr: number;
  khFuelStepKhr: number;
  goldStepUsd: number;
  goldExtremeStepUsd: number;
  oilStepUsd: number;
  oilExtremeStepUsd: number;
  oilExtremePct: number;
  lastExtremeGoldAt: number;
  lastExtremeOilAt: number;
}

const globalForTg = globalThis as typeof globalThis & {
  __khMarketTelegramStore?: TelegramRuntimeStore;
};

export function getTelegramStore(): TelegramRuntimeStore {
  if (!globalForTg.__khMarketTelegramStore) {
    globalForTg.__khMarketTelegramStore = {
      botToken: '',
      chatId: '',
      botUsername: null,
      serverAutoEnabled: true,
      checkIntervalSec: 60,
      lastCheckedAt: null,
      lastSentAt: null,
      lastError: null,
      lastTriggeredTopics: [],
      totalSentCount: 0,
      lastMocCheckedAt: 0,
      autoCheckState: readPersistedAutoCheckState(),
      schedulerStarted: false,
      schedulerTimer: null,
      checkInFlight: false,
      schedulerRunner: null,
      acledaStepKhr: 1,
      forexStepKhr: 5,
      khFuelStepKhr: 1,
      goldStepUsd: 50,
      goldExtremeStepUsd: 100,
      oilStepUsd: 1,
      oilExtremeStepUsd: 3,
      oilExtremePct: 3,
      lastExtremeGoldAt: 0,
      lastExtremeOilAt: 0,
    };
  }
  return globalForTg.__khMarketTelegramStore;
}

export function resolveTelegramCredentials(): {
  botToken: string;
  tokenSource: 'env' | 'runtime' | 'none';
  chatId: string;
  chatIdSource: 'env' | 'runtime' | 'none';
} {
  const store = getTelegramStore();
  const envToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const envChat = (process.env.TELEGRAM_CHAT_ID || '').trim();

  const botToken = envToken || store.botToken.trim();
  const tokenSource: 'env' | 'runtime' | 'none' = envToken
    ? 'env'
    : store.botToken.trim()
      ? 'runtime'
      : 'none';

  const chatId = envChat || store.chatId.trim();
  const chatIdSource: 'env' | 'runtime' | 'none' = envChat
    ? 'env'
    : store.chatId.trim()
      ? 'runtime'
      : 'none';

  return {botToken, tokenSource, chatId, chatIdSource};
}

export function getTelegramPublicStatus(): TelegramPublicStatus {
  const store = getTelegramStore();
  const creds = resolveTelegramCredentials();
  return {
    configured: Boolean(creds.botToken),
    tokenSource: creds.tokenSource,
    chatIdConfigured: Boolean(creds.chatId),
    defaultChatId: creds.chatId,
    chatIdSource: creds.chatIdSource,
    botUsername: store.botUsername,
    serverAutoEnabled: store.serverAutoEnabled,
    checkIntervalSec: store.checkIntervalSec,
    lastCheckedAt: store.lastCheckedAt,
    lastSentAt: store.lastSentAt,
    lastError: store.lastError,
    lastTriggeredTopics: store.lastTriggeredTopics,
    totalSentCount: store.totalSentCount,
    envPersistent: creds.tokenSource === 'env' && creds.chatIdSource === 'env',
    schedulerRunning: Boolean(store.schedulerTimer && store.serverAutoEnabled),
    acledaStepKhr: store.acledaStepKhr,
    forexStepKhr: store.forexStepKhr,
    khFuelStepKhr: store.khFuelStepKhr,
    goldStepUsd: store.goldStepUsd,
    goldExtremeStepUsd: store.goldExtremeStepUsd,
    oilStepUsd: store.oilStepUsd,
    oilExtremeStepUsd: store.oilExtremeStepUsd,
    oilExtremePct: store.oilExtremePct,
  };
}

export function setTelegramRuntimeConfig(params: {
  botToken?: string;
  chatId?: string;
  botUsername?: string | null;
  serverAutoEnabled?: boolean;
  clearRuntimeToken?: boolean;
  acledaStepKhr?: number;
  forexStepKhr?: number;
  khFuelStepKhr?: number;
  goldStepUsd?: number;
  goldExtremeStepUsd?: number;
  oilStepUsd?: number;
  oilExtremeStepUsd?: number;
  oilExtremePct?: number;
}): void {
  const store = getTelegramStore();
  if (params.clearRuntimeToken) {
    store.botToken = '';
    if (!process.env.TELEGRAM_BOT_TOKEN) {
      store.botUsername = null;
    }
  } else if (typeof params.botToken === 'string' && params.botToken.trim()) {
    store.botToken = params.botToken.trim();
  }

  if (typeof params.chatId === 'string') {
    store.chatId = params.chatId.trim();
  }

  if (params.botUsername !== undefined) {
    store.botUsername = params.botUsername;
  }

  if (typeof params.acledaStepKhr === 'number' && Number.isFinite(params.acledaStepKhr)) {
    store.acledaStepKhr = Math.max(1, Math.min(500, params.acledaStepKhr));
  }
  if (typeof params.forexStepKhr === 'number' && Number.isFinite(params.forexStepKhr)) {
    store.forexStepKhr = Math.max(1, Math.min(500, params.forexStepKhr));
  }
  if (typeof params.khFuelStepKhr === 'number' && Number.isFinite(params.khFuelStepKhr)) {
    store.khFuelStepKhr = Math.max(1, Math.min(5000, params.khFuelStepKhr));
  }
  if (typeof params.goldStepUsd === 'number' && Number.isFinite(params.goldStepUsd)) {
    store.goldStepUsd = Math.max(5, Math.min(500, params.goldStepUsd));
  }
  if (typeof params.goldExtremeStepUsd === 'number' && Number.isFinite(params.goldExtremeStepUsd)) {
    store.goldExtremeStepUsd = Math.max(10, Math.min(1000, params.goldExtremeStepUsd));
  }
  if (typeof params.oilStepUsd === 'number' && Number.isFinite(params.oilStepUsd)) {
    store.oilStepUsd = Math.max(0.2, Math.min(20, params.oilStepUsd));
  }
  if (typeof params.oilExtremeStepUsd === 'number' && Number.isFinite(params.oilExtremeStepUsd)) {
    store.oilExtremeStepUsd = Math.max(0.5, Math.min(50, params.oilExtremeStepUsd));
  }
  if (typeof params.oilExtremePct === 'number' && Number.isFinite(params.oilExtremePct)) {
    store.oilExtremePct = Math.max(1, Math.min(20, params.oilExtremePct));
  }

  if (typeof params.serverAutoEnabled === 'boolean') {
    store.serverAutoEnabled = params.serverAutoEnabled;
    if (!params.serverAutoEnabled) {
      stopTelegramBackgroundScheduler();
    } else if (store.schedulerRunner) {
      startTelegramBackgroundScheduler(store.schedulerRunner);
    }
  }
}

export function recordTelegramSendResult(ok: boolean, error?: string | null, sentCount = 1) {
  const store = getTelegramStore();
  const now = new Date().toISOString();
  if (ok) {
    store.lastSentAt = now;
    store.lastError = null;
    store.totalSentCount += sentCount;
  } else if (error) {
    store.lastError = error;
  }
}

export function recordAutoCheckMeta(params: {
  checkedAt: string;
  topics: string[];
  error?: string | null;
}) {
  const store = getTelegramStore();
  store.lastCheckedAt = params.checkedAt;
  store.lastTriggeredTopics = params.topics;
  if (params.error !== undefined) {
    store.lastError = params.error;
  }
}

export function startTelegramBackgroundScheduler(runner: () => Promise<void>): void {
  const store = getTelegramStore();
  store.schedulerRunner = runner;

  if (!store.serverAutoEnabled) return;
  if (store.schedulerTimer) return;

  // Guard against running timers during Next.js static build phase
  if (process.env.NEXT_PHASE === 'phase-production-build') return;

  store.schedulerStarted = true;
  store.schedulerTimer = setInterval(() => {
    const s = getTelegramStore();
    if (!s.serverAutoEnabled || s.checkInFlight) return;
    const creds = resolveTelegramCredentials();
    if (!creds.botToken || !creds.chatId) return;

    s.checkInFlight = true;
    void runner()
      .catch((err: unknown) => {
        s.lastError =
          err instanceof Error ? err.message : 'Background auto-check failed';
      })
      .finally(() => {
        s.checkInFlight = false;
      });
  }, store.checkIntervalSec * 1000);

  if (typeof store.schedulerTimer.unref === 'function') {
    store.schedulerTimer.unref();
  }
}

export function stopTelegramBackgroundScheduler(): void {
  const store = getTelegramStore();
  if (store.schedulerTimer) {
    clearInterval(store.schedulerTimer);
    store.schedulerTimer = null;
  }
  store.schedulerStarted = false;
}
