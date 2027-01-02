export interface AlertThresholdConfig {
  acledaStepKhr: number;
  acledaBuyStepKhr?: number;
  acledaSellStepKhr?: number;
  forexStepKhr: number;
  goldStepUsd: number;
  khFuelStepKhr: number;
  mocCycleDays?: number;
  oilStepUsd: number;
  oilBrentStepUsd?: number;
  oilWtiStepUsd?: number;
  goldExtremeStepUsd: number;
  oilExtremeStepUsd: number;
  oilExtremePct: number;
}

export const DEFAULT_ALERT_THRESHOLDS: AlertThresholdConfig = {
  acledaStepKhr: 1,      // អត្រាអេស៊ីលីដា ទិញ/លក់ កើនឬចុះ >= 1៛
  acledaBuyStepKhr: 1,   // ACLEDA ទិញ >= 1៛
  acledaSellStepKhr: 1,  // ACLEDA លក់ >= 1៛
  forexStepKhr: 10,      // អត្រា Forex (USD/KHR) កើនឬចុះ >= 10៛
  goldStepUsd: 50,       // តម្លៃមាស Forex (XAU/USD) កើនឬចុះ >= $50/oz
  khFuelStepKhr: 1,      // ប្រេង MoC កម្ពុជា ប្រែប្រួលក្នុងជុំ 10 ថ្ងៃម្ដង (>= 1៛)
  mocCycleDays: 10,      // ជុំសេចក្ដីប្រកាស MoC 10 ថ្ងៃម្ដង
  oilStepUsd: 5,         // ប្រេងអន្តរជាតិ (Brent / WTI) កើនឬចុះ >= $5/bbl
  oilBrentStepUsd: 5,    // Brent >= $5/bbl
  oilWtiStepUsd: 5,      // WTI >= $5/bbl
  goldExtremeStepUsd: 100,
  oilExtremeStepUsd: 10,
  oilExtremePct: 0,      // បិទ % override ជាលំនាំដើម ដើម្បីប្រើតែ ±$5/bbl
};

export interface MarketPriceSnapshot {
  acledaBuy?: number | null;
  acledaSell?: number | null;
  interRate?: number | null;
  goldOz?: number | null;
  khGasoline?: number | null;
  khGasolineSuper?: number | null;
  khDiesel?: number | null;
  mocAnnouncementUrl?: string | null;
  mocEffectivePeriod?: string | null;
  brentOil?: number | null;
  wtiOil?: number | null;
}

export interface ThresholdTrigger {
  asset: 'acleda' | 'forex' | 'gold' | 'kh_fuel' | 'global_oil';
  labelKm: string;
  prev: number;
  curr: number;
  delta: number;
  unit: string;
}

export interface ThresholdEvaluationResult {
  shouldSend: boolean;
  triggers: ThresholdTrigger[];
  nextBaseline: Required<{
    [K in keyof MarketPriceSnapshot]: MarketPriceSnapshot[K] | null;
  }>;
}

function meetsDelta(
  curr: number | null | undefined,
  prev: number | null | undefined,
  minStep: number,
  decimals = 4
): boolean {
  if (typeof curr !== 'number' || !Number.isFinite(curr)) return false;
  if (typeof prev !== 'number' || !Number.isFinite(prev)) return false;
  const absDelta = Number(Math.abs(curr - prev).toFixed(decimals));
  return absDelta >= minStep;
}

export function evaluateAlertThresholds(
  prev: MarketPriceSnapshot,
  curr: MarketPriceSnapshot,
  cfg: Partial<AlertThresholdConfig> = {}
): ThresholdEvaluationResult {
  const rules: AlertThresholdConfig = {
    ...DEFAULT_ALERT_THRESHOLDS,
    ...cfg,
  };

  const acledaBuyStep = rules.acledaBuyStepKhr ?? rules.acledaStepKhr;
  const acledaSellStep = rules.acledaSellStepKhr ?? rules.acledaStepKhr;
  const brentStep = rules.oilBrentStepUsd ?? rules.oilStepUsd;
  const wtiStep = rules.oilWtiStepUsd ?? rules.oilStepUsd;

  const triggers: ThresholdTrigger[] = [];
  const nextBaseline: ThresholdEvaluationResult['nextBaseline'] = {
    acledaBuy: prev.acledaBuy ?? null,
    acledaSell: prev.acledaSell ?? null,
    interRate: prev.interRate ?? null,
    goldOz: prev.goldOz ?? null,
    khGasoline: prev.khGasoline ?? null,
    khGasolineSuper: prev.khGasolineSuper ?? null,
    khDiesel: prev.khDiesel ?? null,
    mocAnnouncementUrl: prev.mocAnnouncementUrl ?? null,
    mocEffectivePeriod: prev.mocEffectivePeriod ?? null,
    brentOil: prev.brentOil ?? null,
    wtiOil: prev.wtiOil ?? null,
  };

  const checkField = (
    key: Exclude<keyof MarketPriceSnapshot, 'mocAnnouncementUrl' | 'mocEffectivePeriod'>,
    asset: ThresholdTrigger['asset'],
    labelKm: string,
    minStep: number,
    unit: string,
    decimals = 2,
    allowed = true
  ) => {
    const c = curr[key];
    const p = prev[key];
    if (typeof c !== 'number' || !Number.isFinite(c)) return;
    if (typeof p !== 'number' || !Number.isFinite(p)) {
      nextBaseline[key] = c;
      return;
    }
    if (!allowed) return;
    if (meetsDelta(c, p, minStep, 4)) {
      triggers.push({
        asset,
        labelKm,
        prev: p,
        curr: c,
        delta: Number((c - p).toFixed(decimals)),
        unit,
      });
      nextBaseline[key] = c;
    }
  };

  // MoC 10-day cycle check: when announcement URL or effective period is tracked,
  // only allow Cambodia fuel alerts when a NEW 10-day MoC cycle is published.
  const hasMocUrlPair = Boolean(curr.mocAnnouncementUrl && prev.mocAnnouncementUrl);
  const hasMocPeriodPair = Boolean(curr.mocEffectivePeriod && prev.mocEffectivePeriod);
  const sameMocUrl = hasMocUrlPair && curr.mocAnnouncementUrl === prev.mocAnnouncementUrl;
  const sameMocPeriod =
    hasMocPeriodPair &&
    String(curr.mocEffectivePeriod).trim() === String(prev.mocEffectivePeriod).trim();
  const isNewMocCycle =
    (hasMocUrlPair && curr.mocAnnouncementUrl !== prev.mocAnnouncementUrl) ||
    (hasMocPeriodPair &&
      String(curr.mocEffectivePeriod).trim() !== String(prev.mocEffectivePeriod).trim());
  const allowKhFuelAlert =
    hasMocUrlPair || hasMocPeriodPair
      ? !sameMocUrl && !sameMocPeriod && isNewMocCycle
      : true;

  checkField('acledaBuy', 'acleda', 'ACLEDA ទិញ', acledaBuyStep, '៛', 0);
  checkField('acledaSell', 'acleda', 'ACLEDA លក់', acledaSellStep, '៛', 0);
  checkField('interRate', 'forex', 'Forex USD/KHR', rules.forexStepKhr, '៛', 2);
  checkField('goldOz', 'gold', 'មាស Forex (XAU/USD)', rules.goldStepUsd, '$', 2);
  checkField(
    'khGasoline',
    'kh_fuel',
    'សាំងកម្ពុជា EA92 (MoC)',
    rules.khFuelStepKhr,
    '៛',
    0,
    allowKhFuelAlert
  );
  checkField(
    'khGasolineSuper',
    'kh_fuel',
    'សាំងស៊ុបពែរ EA95 (MoC)',
    rules.khFuelStepKhr,
    '៛',
    0,
    allowKhFuelAlert
  );
  checkField(
    'khDiesel',
    'kh_fuel',
    'ម៉ាស៊ូតកម្ពុជា (MoC)',
    rules.khFuelStepKhr,
    '៛',
    0,
    allowKhFuelAlert
  );
  if (curr.mocAnnouncementUrl && (allowKhFuelAlert || !prev.mocAnnouncementUrl)) {
    nextBaseline.mocAnnouncementUrl = curr.mocAnnouncementUrl;
  }
  if (curr.mocEffectivePeriod && (allowKhFuelAlert || !prev.mocEffectivePeriod)) {
    nextBaseline.mocEffectivePeriod = curr.mocEffectivePeriod;
  }
  checkField('brentOil', 'global_oil', 'ប្រេង Brent', brentStep, '$', 2);
  checkField('wtiOil', 'global_oil', 'ប្រេង WTI', wtiStep, '$', 2);

  return {
    shouldSend: triggers.length > 0,
    triggers,
    nextBaseline,
  };
}

/**
 * Generates the complete V10.5 Google Apps Script preserving ALL V10.2 safeguards
 * (LockService, dryRun=1?includePreview=1, lastKnown vs lastAlerted, copyFields_,
 * khEa95 fallback, 10-min cached news, Script Properties credentials, original function names)
 * while outputting the exact V10.5 Telegram format and enforcing the updated thresholds.
 */
export function buildV105AppsScript(
  cfg: Partial<AlertThresholdConfig> = {},
  appCheckUrl = ''
): string {
  const r = {...DEFAULT_ALERT_THRESHOLDS, ...cfg};
  const acledaBuy = r.acledaBuyStepKhr ?? r.acledaStepKhr;
  const acledaSell = r.acledaSellStepKhr ?? r.acledaStepKhr;
  const brentMin = r.oilBrentStepUsd ?? r.oilStepUsd;
  const wtiMin = r.oilWtiStepUsd ?? r.oilStepUsd;
  const mocDays = r.mocCycleDays ?? 10;

  let baseOrigin = 'https://goldrateoil.vercel.app';
  if (appCheckUrl && appCheckUrl.trim()) {
    const cleaned = appCheckUrl
      .trim()
      .replace(/\/api\/telegram\/auto-check.*$/i, '')
      .replace(/\/+$/, '');
    if (/^https?:\/\//i.test(cleaned)) {
      baseOrigin = cleaned;
    }
  }

  return `/**
 * =====================================================================
 *  GoldRateOil -> Google Apps Script -> Telegram (V10.5 Weekend-Safe)
 *  ទាញទិន្នន័យ & របាយការណ៍ V10.5 ផ្ទាល់ពីកម្មវិធី (?dryRun=1&includePreview=1)
 *  - បិទការផ្ញើស្វ័យប្រវត្តិនៅចុងសប្ដាហ៍ (សៅរ៍ 04:00 -> ច័ន្ទ 04:00 ICT)
 *    លើកលែងតែមានសេចក្ដីប្រកាសប្រេង MoC ជុំ ${mocDays} ថ្ងៃថ្មីពិតប្រាកដ
 *  - បង្ហាញច្បាស់នៅជួរលើបំផុតថា មួយណាបានអាប់ដេត (💵 អត្រា / 🥇 មាស / ⛽ ប្រេង)
 *    និងមួយណា មិនប្តូរ ព្រមទាំងតម្លៃ ចាស់ -> ថ្មី (Δ)
 * ---------------------------------------------------------------------
 *  លក្ខខណ្ឌផ្ញើសារ Telegram (V10.5):
 *   1. ACLEDA ទិញ / លក់       : កើន ឬ ចុះ >= ${acledaBuy}៛ / >= ${acledaSell}៛
 *   2. Forex USD/KHR អន្តរជាតិ : កើន ឬ ចុះ >= ${r.forexStepKhr}៛
 *   3. មាស Forex (XAU/USD)     : កើន ឬ ចុះ >= $${r.goldStepUsd}/oz
 *   4. ប្រេង MoC កម្ពុជា         : ប្រែប្រួលក្នុងជុំ ${mocDays} ថ្ងៃម្ដង (URL/កាលបរិច្ឆេទ MoC ថ្មី)
 *   5. ប្រេងអន្តរជាតិ Brent/WTI  : កើន ឬ ចុះ >= $${brentMin} / >= $${wtiMin}
 * ---------------------------------------------------------------------
 *  ការដំឡើង:
 *   1. កំណត់ TELEGRAM_BOT_TOKEN និង TELEGRAM_CHAT_ID ក្នុង
 *      Project Settings -> Script Properties
 *   2. Run testSendNow() 1 ដង ដើម្បីតេស្តផ្ញើរបាយការណ៍ V10.5 ទៅ Telegram
 *   3. Run setupTriggerEvery1Min() 1 ដង ដើម្បីរត់ស្វ័យប្រវត្តិ 24/7
 * =====================================================================
 */

const CONFIG = {
  APP_URL: '${baseOrigin}', // កុំដាក់ / នៅចុងក្រោយ
  TIMEZONE: 'Asia/Phnom_Penh',
  NEWS_CACHE_MS: 10 * 60 * 1000, // Cache ព័ត៌មាន 10 នាទី
  REQUEST_TIMEOUT_NOTE: 'dryRun=1&includePreview=1 ការពារកុំឱ្យ Server ផ្ញើសារជាន់គ្នា',

  // លក្ខខណ្ឌប្រែប្រួល (≥)
  THRESHOLDS: {
    ACLEDA_BUY_MIN_KHR: ${acledaBuy},   // ACLEDA ទិញ កើន ឬ ចុះ ≥ ${acledaBuy}៛
    ACLEDA_SELL_MIN_KHR: ${acledaSell},  // ACLEDA លក់ កើន ឬ ចុះ ≥ ${acledaSell}៛
    FOREX_MIN_KHR: ${r.forexStepKhr},       // Forex USD/KHR កើន ឬ ចុះ ≥ ${r.forexStepKhr}៛
    GOLD_MIN_USD: ${r.goldStepUsd},        // មាស XAU/USD កើន ឬ ចុះ ≥ $${r.goldStepUsd}/oz
    MOC_FUEL_MIN_KHR: ${r.khFuelStepKhr},     // ប្រេង MoC (EA92/EA95/ម៉ាស៊ូត) ≥ ${r.khFuelStepKhr}៛ ក្នុងជុំ ${mocDays} ថ្ងៃថ្មី
    MOC_CYCLE_DAYS: ${mocDays},      // ជុំសេចក្ដីប្រកាស MoC 10 ថ្ងៃម្ដង
    OIL_BRENT_MIN_USD: ${brentMin},    // ប្រេងអន្តរជាតិ Brent កើន ឬ ចុះ ≥ $${brentMin}/bbl
    OIL_WTI_MIN_USD: ${wtiMin},      // ប្រេងអន្តរជាតិ WTI កើន ឬ ចុះ ≥ $${wtiMin}/bbl
  },

  KEYS: {
    BOT_TOKEN: 'TELEGRAM_BOT_TOKEN',
    CHAT_ID: 'TELEGRAM_CHAT_ID',
    STATE: 'GRO_LAST_STATE_V1',
    NEWS_CACHE: 'GRO_NEWS_CACHE_V1',
  },
};

/**
 * មុខងារសំខាន់សម្រាប់ Trigger រៀងរាល់ 1 នាទី
 */
function checkFromAppAndSend() {
  return runCheck_(false);
}

/**
 * ចុច Run មុខងារនេះ 1 ដង ដើម្បីតេស្តផ្ញើសារ V10.5 ទៅ Telegram ភ្លាមៗ (ទោះចុងសប្ដាហ៍ក៏ដោយ)
 */
function testSendNow() {
  return runCheck_(true);
}

/**
 * ចុច Run មុខងារនេះ 1 ដង ដើម្បីបង្កើត Trigger ស្វ័យប្រវត្តិរៀងរាល់ 1 នាទី
 */
function setupTriggerEvery1Min() {
  const fnName = 'checkFromAppAndSend';
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (trigger.getHandlerFunction() === fnName) {
      ScriptApp.deleteTrigger(trigger);
    }
  });
  ScriptApp.newTrigger(fnName).timeBased().everyMinutes(1).create();
  Logger.log('✅ បានបង្កើត Trigger រៀងរាល់ 1 នាទី សម្រាប់ ' + fnName);
}

/**
 * សម្អាតតម្លៃចាស់ដែលបានរក្សាទុក (ប្រើតែពេលចង់កំណត់ចំណុចចាប់ផ្តើមថ្មី)
 */
function resetSavedState() {
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty(CONFIG.KEYS.STATE);
  props.deleteProperty(CONFIG.KEYS.NEWS_CACHE);
  Logger.log('✅ បានលុប State និង News Cache ចាស់រួចរាល់');
}

/**
 * ពិនិត្យទិន្នន័យ + ម៉ោងទីផ្សារបើក/បិទ ក្នុង Logger ដោយមិនផ្ញើ Telegram
 */
function debugReadAppData() {
  const marketStatus = getMarketStatusKh_(new Date());
  const state = loadState_();
  const res = fetchAppSnapshot_(state.lastKnown);
  Logger.log('Market Status (ICT): ' + JSON.stringify(marketStatus));
  Logger.log(JSON.stringify(res ? res.snap : null, null, 2));
}

/* =====================================================================
 * MARKET HOURS GUARD (ICT / Asia/Phnom_Penh)
 * - Forex       : ច័ន្ទ 04:00 -> សៅរ៍ 04:00 (សម្រាកប្រចាំថ្ងៃ អង្គារ-សុក្រ 04:00-05:00)
 * - Gold & Oil  : ច័ន្ទ 05:00 -> សៅរ៍ 04:00 (សម្រាកប្រចាំថ្ងៃ អង្គារ-សុក្រ 04:00-05:00)
 * - Weekend     : សៅរ៍ 04:00 -> ច័ន្ទ 04:00 (WEEKEND CLOSED)
 * ===================================================================== */

function getMarketStatusKh_(nowDate) {
  const d = nowDate || new Date();
  const isoDay = Number(Utilities.formatDate(d, CONFIG.TIMEZONE, 'u')); // 1=Mon ... 6=Sat, 7=Sun
  const day = isoDay === 7 ? 0 : isoDay; // 0=Sun ... 6=Sat
  const hour = Number(Utilities.formatDate(d, CONFIG.TIMEZONE, 'H'));
  const minute = Number(Utilities.formatDate(d, CONFIG.TIMEZONE, 'm'));
  const secOfWeek = day * 86400 + hour * 3600 + minute * 60;
  const weekCloseSec = 6 * 86400 + 4 * 3600; // Sat 04:00 ICT

  const fxClosed = secOfWeek < (1 * 86400 + 4 * 3600) || secOfWeek >= weekCloseSec;
  const fxRollover = !fxClosed && day >= 2 && day <= 5 && hour === 4;

  const comClosed = secOfWeek < (1 * 86400 + 5 * 3600) || secOfWeek >= weekCloseSec;
  const comBreak = !comClosed && day >= 2 && day <= 5 && hour === 4;

  const forexOpen = !fxClosed && !fxRollover;
  const goldOpen = !comClosed && !comBreak;
  const fuelOpen = !comClosed && !comBreak;

  return {
    forex: forexOpen,
    gold: goldOpen,
    fuel: fuelOpen,
    weekendClosed: !forexOpen && !goldOpen && !fuelOpen,
  };
}

/* =====================================================================
 * CORE LOGIC (V10.5 + Weekend Guard + LockService + Per-Asset Banner)
 * ===================================================================== */

function runCheck_(forceSend) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    Logger.log('⏳ មានដំណើរការផ្សេងកំពុងរត់ — រំលងជុំនេះ');
    return;
  }

  try {
    const marketStatus = getMarketStatusKh_(new Date());
    const state = loadState_();
    const isFirstRun = !state.lastAlerted;
    const result = fetchAppSnapshot_(state.lastKnown);

    if (!result || !result.snap) {
      Logger.log('⚠️ មិនអាចទាញទិន្នន័យពីកម្មវិធីបានទេនៅជុំនេះ');
      return;
    }

    const snap = result.snap;
    const serverWeekendClosed = Boolean(result.weekendClosed);
    const effectiveMarket = {
      forex: Boolean(marketStatus.forex && !serverWeekendClosed),
      gold: Boolean(marketStatus.gold && !serverWeekendClosed),
      fuel: Boolean(marketStatus.fuel && !serverWeekendClosed),
      weekendClosed: Boolean(marketStatus.weekendClosed || serverWeekendClosed),
    };

    // រក្សាទុក lastKnown សម្រាប់ជំនួសពេលមាន field ណាមួយ null នៅជុំក្រោយ
    state.lastKnown = mergeKnown_(state.lastKnown, snap);

    // ពិនិត្យលក្ខខណ្ឌធៀបនឹង lastAlerted (ការពារករណីប្រែប្រួលតូចៗបូកសរុប + បិទចុងសប្ដាហ៍)
    const triggered = isFirstRun
      ? { forex: [], gold: [], fuel: [], isBaseline: true, mocChanged: false }
      : detectTriggers_(snap, state.lastAlerted, effectiveMarket);

    // បើជាជុំដំបូងនៅចុងសប្ដាហ៍ -> រក្សា baseline ស្ងាត់ៗ កុំផ្ញើសាររំខាន
    if (isFirstRun && !forceSend && effectiveMarket.weekendClosed) {
      state.lastAlerted = Object.assign({}, snap);
      state.lastSentAt = state.lastSentAt || '';
      saveState_(state);
      Logger.log('🔴 ទីផ្សារបិទចុងសប្ដាហ៍ (WEEKEND CLOSED) — បានរក្សា Baseline ស្ងាត់ៗដោយមិនផ្ញើ Telegram');
      return;
    }

    const hasAssetTrigger =
      triggered.forex.length > 0 ||
      triggered.gold.length > 0 ||
      triggered.fuel.length > 0;

    // ការពារជាន់ 2: ចុងសប្ដាហ៍មិនផ្ញើដាច់ខាត លើកលែងតែ forceSend ឬមានសេចក្ដីប្រកាសប្រេង MoC ជុំថ្មី
    if (!forceSend && !isFirstRun && effectiveMarket.weekendClosed && !triggered.mocChanged) {
      saveState_(state);
      Logger.log('🔴 ទីផ្សារបិទចុងសប្ដាហ៍ (WEEKEND CLOSED) — រំលងការផ្ញើ Telegram');
      return;
    }

    const hasTrigger = isFirstRun || forceSend || hasAssetTrigger;
    if (!hasTrigger) {
      saveState_(state);
      Logger.log('ℹ️ គ្មានលក្ខខណ្ឌណាមួយប្រែប្រួលដល់កម្រិតទេ');
      return;
    }

    const bannerInfo = buildUpdateBannerInfo_(triggered, {
      isFirstRun: isFirstRun,
      forceSend: forceSend,
      weekendClosed: effectiveMarket.weekendClosed,
    });

    let sent = false;

    // 1) ប្រើរបាយការណ៍ V10.5 ផ្ទាល់ពី Server (មាន Math, RSI, ICT, AI, News, AI Quota)
    if (result.previewMarkdown || result.previewPlain) {
      const mdText = injectUpdateBanner_(result.previewMarkdown, bannerInfo, true);
      const plainText = injectUpdateBanner_(result.previewPlain, bannerInfo, false);
      sent = sendTelegramV105_(mdText, plainText);
    } else {
      // 2) Fallback: បង្កើតទម្រង់កាត V10.5 ក្នុង Apps Script ផ្ទាល់
      const newsItems = getCachedMarketNews_();
      const message = buildV105Message_(
        snap,
        state.lastAlerted,
        triggered,
        newsItems,
        result.analysis,
        result.hybridAiQuota,
        bannerInfo,
        { isFirstRun: isFirstRun, forceSend: forceSend }
      );
      sent = sendTelegramPlain_(message);
    }

    if (sent) {
      // អាប់ដេត baseline តែលើប្រភេទទ្រព្យដែលបានផ្ញើសារ (ឬទាំងអស់បើជុំដំបូង/តេស្ត)
      state.lastAlerted = state.lastAlerted ? Object.assign({}, state.lastAlerted) : Object.assign({}, snap);
      if (isFirstRun || forceSend || triggered.forex.length > 0) {
        copyFields_(state.lastAlerted, snap, ['acledaBuy', 'acledaSell', 'nbcRate', 'interRate', 'acledaAsOf']);
      }
      if (isFirstRun || forceSend || triggered.gold.length > 0) {
        copyFields_(state.lastAlerted, snap, ['goldOz']);
      }
      if (isFirstRun || forceSend || triggered.fuel.length > 0) {
        copyFields_(state.lastAlerted, snap, [
          'brent',
          'brentChangePct',
          'wti',
          'khEa92',
          'khEa95',
          'ea95Verified',
          'khDiesel',
          'khSource',
          'khAsOf',
          'mocAnnouncementUrl',
        ]);
      } else {
        // បើមិនទាន់មាន MoC baseline ដំបូង រក្សាទុកស្ងាត់ៗដើម្បីដឹងជុំ 10 ថ្ងៃបន្ទាប់
        if (!state.lastAlerted.mocAnnouncementUrl && snap.mocAnnouncementUrl) {
          state.lastAlerted.mocAnnouncementUrl = snap.mocAnnouncementUrl;
        }
        if (!state.lastAlerted.khAsOf && snap.khAsOf) {
          state.lastAlerted.khAsOf = snap.khAsOf;
        }
      }
      state.lastSentAt = formatIctNow_();
      saveState_(state);
      Logger.log('✅ បានផ្ញើ Telegram V10.5 ជោគជ័យ | អាប់ដេត: ' + bannerInfo.updatedShort);
    } else {
      saveState_(state);
    }
  } finally {
    lock.releaseLock();
  }
}

/* =====================================================================
 * UPDATE BANNER BUILDER (បង្ហាញច្បាស់ 💵 អត្រា / 🥇 មាស / ⛽ ប្រេង)
 * ===================================================================== */

function buildUpdateBannerInfo_(triggered, opts) {
  const updatedNames = [];
  const unchangedNames = [];
  const detailItems = [];

  if (triggered.forex && triggered.forex.length > 0) {
    updatedNames.push('💵 អត្រា');
    detailItems.push('💵 អត្រា៖ ' + triggered.forex.join(' · '));
  } else {
    unchangedNames.push('💵 អត្រា');
  }

  if (triggered.gold && triggered.gold.length > 0) {
    updatedNames.push('🥇 មាស');
    detailItems.push('🥇 មាស៖ ' + triggered.gold.join(' · '));
  } else {
    unchangedNames.push('🥇 មាស');
  }

  if (triggered.fuel && triggered.fuel.length > 0) {
    updatedNames.push('⛽ ប្រេង');
    detailItems.push('⛽ ប្រេង៖ ' + triggered.fuel.join(' · '));
  } else {
    unchangedNames.push('⛽ ប្រេង');
  }

  const lines = [];
  if (opts.isFirstRun) {
    lines.push('📌 របាយការណ៍ដំបូង (កំណត់ចំណុចចាប់ផ្តើម) : 💵 អត្រា · 🥇 មាស · ⛽ ប្រេង');
  } else if (updatedNames.length > 0) {
    lines.push('✅ អាប់ដេតថ្មី : ' + updatedNames.join(' · '));
    if (unchangedNames.length > 0) {
      lines.push('⏭ មិនប្តូរ : ' + unchangedNames.join(' · '));
    }
    detailItems.forEach((item) => lines.push('🔔 ' + item));
  } else if (opts.forceSend) {
    lines.push(
      '🧪 របាយការណ៍តេស្តដោយដៃ' + (opts.weekendClosed ? ' (ទីផ្សារបិទចុងសប្ដាហ៍)' : '')
    );
    lines.push('📌 បង្ហាញពេញលេញ : 💵 អត្រា · 🥇 មាស · ⛽ ប្រេង');
  }

  return {
    lines: lines,
    updatedShort: updatedNames.length > 0 ? updatedNames.join(', ') : 'ពេញលេញ/តេស្ត',
  };
}

/* =====================================================================
 * FETCH FROM APP
 * ===================================================================== */

function fetchAppSnapshot_(fallback) {
  const fb = fallback || {};
  const url = CONFIG.APP_URL + '/api/telegram/auto-check?dryRun=1&includePreview=1';
  const json = fetchJson_(url);
  if (!json || !json.ok || !json.current) {
    return null;
  }

  const fx = json.current.forex || {};
  const fl = json.current.fuel || {};

  let khEa92 = pickNum_(fl.khEa92, fb.khEa92);
  let khEa95 = fl.ea95Verified ? toNum_(fl.khEa95) : pickNum_(fl.khEa95, fb.khEa95);
  let ea95Verified = Boolean(fl.ea95Verified);
  let khDiesel = pickNum_(fl.khDiesel, fb.khDiesel);
  let brent = pickNum_(fl.brent, fb.brent);
  let wti = pickNum_(fl.wti, fb.wti);

  // ការពារករណី EA95 ស្មើ EA92 ឬខ្វះ -> ទៅឆែក /api/market-data?asset=fuel&tf=1h
  if (khEa95 === null || (khEa92 !== null && khEa95 === khEa92)) {
    const fuelExtra = fetchJson_(CONFIG.APP_URL + '/api/market-data?asset=fuel&tf=1h');
    if (fuelExtra) {
      const super95 = toNum_(fuelExtra.khGasolineSuper);
      if (super95 !== null && (khEa92 === null || super95 > khEa92)) {
        khEa95 = super95;
        ea95Verified = true;
      } else if (fb.khEa95 !== undefined && fb.khEa95 !== null && fb.khEa95 > (khEa92 || 0)) {
        khEa95 = fb.khEa95;
      }
      if (khEa92 === null) khEa92 = toNum_(fuelExtra.khGasoline);
      if (khDiesel === null) khDiesel = toNum_(fuelExtra.khDiesel);
      if (brent === null) brent = toNum_(fuelExtra.brentOil);
      if (wti === null) wti = toNum_(fuelExtra.wtiOil);
    }
  }

  const previewFirst =
    Array.isArray(json.previewTexts) && json.previewTexts.length > 0
      ? json.previewTexts[0]
      : null;

  return {
    snap: {
      acledaBuy: pickNum_(fx.acledaBuy, fb.acledaBuy),
      acledaSell: pickNum_(fx.acledaSell, fb.acledaSell),
      acledaAsOf: fx.acledaAsOf || fb.acledaAsOf || '',
      nbcRate: pickNum_(fx.nbcRate, fb.nbcRate),
      interRate: pickNum_(fx.interRate, fb.interRate),
      goldOz: pickNum_(json.current.goldOz, fb.goldOz),
      brent: brent,
      brentChangePct: pickNum_(fl.brentChangePct, fb.brentChangePct),
      wti: wti,
      khEa92: khEa92,
      khEa95: khEa95,
      ea95Verified: ea95Verified,
      khDiesel: khDiesel,
      khSource: fl.khSource || fb.khSource || 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
      khAsOf: fl.khAsOf || fb.khAsOf || '',
      mocAnnouncementUrl: fl.mocAnnouncementUrl || fb.mocAnnouncementUrl || '',
      fetchedAt: formatIctNow_(),
    },
    weekendClosed: Boolean(json.weekendClosed),
    marketsOpen: json.marketsOpen || null,
    analysis: json.analysis || null,
    hybridAiQuota: json.hybridAiQuota || null,
    previewMarkdown: previewFirst && previewFirst.markdown ? String(previewFirst.markdown) : '',
    previewPlain: previewFirst && previewFirst.text ? String(previewFirst.text) : '',
  };
}

function getCachedMarketNews_() {
  const props = PropertiesService.getScriptProperties();
  const now = Date.now();
  try {
    const raw = props.getProperty(CONFIG.KEYS.NEWS_CACHE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items) && now - (parsed.ts || 0) < CONFIG.NEWS_CACHE_MS) {
        return parsed.items;
      }
    }
  } catch (e) {
    // មិនអីទេ បន្តទាញថ្មី
  }

  const newsJson = fetchJson_(CONFIG.APP_URL + '/api/market-news');
  if (newsJson && newsJson.ok && Array.isArray(newsJson.items)) {
    const items = newsJson.items
      .filter((x) => x && x.title)
      .slice(0, 4)
      .map((x) => ({ title: String(x.title).trim(), tag: String(x.tag || '').trim() }));
    if (items.length > 0) {
      props.setProperty(CONFIG.KEYS.NEWS_CACHE, JSON.stringify({ ts: now, items: items }));
      return items;
    }
  }
  return [];
}

function fetchJson_(url) {
  try {
    const res = UrlFetchApp.fetch(url, {
      method: 'get',
      muteHttpExceptions: true,
      followRedirects: true,
      headers: { Accept: 'application/json' },
    });
    const code = res.getResponseCode();
    if (code < 200 || code >= 300) {
      Logger.log('HTTP ' + code + ' from ' + url);
      return null;
    }
    return JSON.parse(res.getContentText('UTF-8'));
  } catch (e) {
    Logger.log('Fetch error ' + url + ': ' + e.message);
    return null;
  }
}

/* =====================================================================
 * TRIGGER DETECTION (V10.5 RULES + WEEKEND GUARD + MoC 10-DAY CYCLE)
 * ===================================================================== */

function detectTriggers_(curr, prev, marketStatus) {
  const th = CONFIG.THRESHOLDS;
  const ms = marketStatus || { forex: true, gold: true, fuel: true, weekendClosed: false };
  const out = { forex: [], gold: [], fuel: [], isBaseline: false, mocChanged: false };

  // 1) ACLEDA ទិញ / លក់ ≥ 1៛, Forex USD/KHR ≥ 10៛ (តែពេលទីផ្សារបើកប៉ុណ្ណោះ)
  if (ms.forex) {
    if (movedAtLeast_(curr.acledaBuy, prev.acledaBuy, th.ACLEDA_BUY_MIN_KHR)) {
      out.forex.push('ACLEDA ទិញ ' + fmtPrevCurr_(prev.acledaBuy, curr.acledaBuy, '៛', 0));
    }
    if (movedAtLeast_(curr.acledaSell, prev.acledaSell, th.ACLEDA_SELL_MIN_KHR)) {
      out.forex.push('ACLEDA លក់ ' + fmtPrevCurr_(prev.acledaSell, curr.acledaSell, '៛', 0));
    }
    if (movedAtLeast_(curr.interRate, prev.interRate, th.FOREX_MIN_KHR)) {
      out.forex.push('Forex ' + fmtPrevCurr_(prev.interRate, curr.interRate, '៛', 2));
    }
  }

  // 2) មាស Forex XAU/USD ≥ $50/oz (តែពេលទីផ្សារបើកប៉ុណ្ណោះ)
  if (ms.gold && movedAtLeast_(curr.goldOz, prev.goldOz, th.GOLD_MIN_USD)) {
    out.gold.push('XAU/USD ' + fmtPrevCurr_(prev.goldOz, curr.goldOz, '$', 2, true));
  }

  // 3) ប្រេង MoC កម្ពុជា — ពិនិត្យតែពេលមានសេចក្ដីប្រកាសជុំ 10 ថ្ងៃថ្មីពិតប្រាកដ (មិនយក GlobalPetrolPrices fallback)
  const isGppFallback = /globalpetrolprices/i.test(String(curr.khSource || ''));
  const hasUrlPair = Boolean(curr.mocAnnouncementUrl && prev.mocAnnouncementUrl);
  const sameUrl = hasUrlPair && curr.mocAnnouncementUrl === prev.mocAnnouncementUrl;
  const hasPeriodPair = Boolean(curr.khAsOf && prev.khAsOf);
  const samePeriod = hasPeriodPair && String(curr.khAsOf).trim() === String(prev.khAsOf).trim();
  const isNewMocCycle =
    !isGppFallback &&
    ((hasUrlPair && !sameUrl) || (!hasUrlPair && hasPeriodPair && !samePeriod));

  if (isNewMocCycle) {
    if (movedAtLeast_(curr.khEa92, prev.khEa92, th.MOC_FUEL_MIN_KHR)) {
      out.fuel.push('សាំង EA92 MoC ' + fmtPrevCurr_(prev.khEa92, curr.khEa92, '៛', 0));
      out.mocChanged = true;
    }
    if (movedAtLeast_(curr.khEa95, prev.khEa95, th.MOC_FUEL_MIN_KHR)) {
      out.fuel.push('សាំង EA95 MoC ' + fmtPrevCurr_(prev.khEa95, curr.khEa95, '៛', 0));
      out.mocChanged = true;
    }
    if (movedAtLeast_(curr.khDiesel, prev.khDiesel, th.MOC_FUEL_MIN_KHR)) {
      out.fuel.push('ម៉ាស៊ូត MoC ' + fmtPrevCurr_(prev.khDiesel, curr.khDiesel, '៛', 0));
      out.mocChanged = true;
    }
  }

  // 4) ប្រេងអន្តរជាតិ Brent / WTI — កើន ឬ ចុះ ≥ $5/bbl (តែពេលទីផ្សារបើកប៉ុណ្ណោះ)
  if (ms.fuel) {
    if (movedAtLeast_(curr.brent, prev.brent, th.OIL_BRENT_MIN_USD)) {
      out.fuel.push('Brent ' + fmtPrevCurr_(prev.brent, curr.brent, '$', 2, true));
    }
    if (movedAtLeast_(curr.wti, prev.wti, th.OIL_WTI_MIN_USD)) {
      out.fuel.push('WTI ' + fmtPrevCurr_(prev.wti, curr.wti, '$', 2, true));
    }
  }

  return out;
}

function movedAtLeast_(curr, prev, minDelta) {
  if (!isNum_(curr) || !isNum_(prev)) return false;
  return Number(Math.abs(curr - prev).toFixed(4)) >= minDelta;
}

function fmtPrevCurr_(prev, curr, unit, decimals, prefixUnit) {
  const fmtV = (v) => {
    const s = Number(v).toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    return prefixUnit ? unit + s : s + unit;
  };
  const diff = curr - prev;
  const sign = diff > 0 ? '+' : '-';
  const absStr = Math.abs(diff).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  const dStr = sign + (prefixUnit ? unit + absStr : absStr + unit);
  return fmtV(prev) + ' → ' + fmtV(curr) + ' (' + dStr + ')';
}

/* =====================================================================
 * TELEGRAM V10.5 FALLBACK BOX-CARD FORMATTER
 * ===================================================================== */

function buildV105Message_(curr, prev, triggered, newsItems, analysis, aiQuota, bannerInfo, opts) {
  const p = prev || {};
  const an = analysis || {};
  const lines = [];
  const sessionLabel = an.session || 'ICT';

  lines.push('📊 របាយការណ៍សេដ្ឋកិច្ច & ICT V10.5  ·  ' + sessionLabel);
  if (bannerInfo && Array.isArray(bannerInfo.lines) && bannerInfo.lines.length > 0) {
    bannerInfo.lines.forEach((l) => lines.push(l));
  }
  lines.push('');

  const hasAny =
    (triggered.forex && triggered.forex.length > 0) ||
    (triggered.gold && triggered.gold.length > 0) ||
    (triggered.fuel && triggered.fuel.length > 0);
  const showAllDetailed = opts.isFirstRun || (opts.forceSend && !hasAny);
  const forexUpdated = showAllDetailed || (triggered.forex && triggered.forex.length > 0);
  const goldUpdated = showAllDetailed || (triggered.gold && triggered.gold.length > 0);
  const fuelUpdated = showAllDetailed || (triggered.fuel && triggered.fuel.length > 0);

  if (forexUpdated) lines.push(buildForexCardV105_(curr, p, an.forex, !showAllDetailed));
  if (goldUpdated) lines.push(buildGoldCardV105_(curr, p, an.gold, !showAllDetailed));
  if (fuelUpdated) lines.push(buildFuelCardV105_(curr, p, an.fuel, !showAllDetailed));

  const summaryLines = [];
  if (!forexUpdated) {
    summaryLines.push(
      '┃ 💵 USD/KHR : ACLEDA ' + fmtInt_(curr.acledaBuy) + '/' + fmtInt_(curr.acledaSell) +
      ' | Forex ' + fmtRate_(curr.interRate) + '៛'
    );
  }
  if (!goldUpdated) {
    const tael = isNum_(curr.goldOz) ? curr.goldOz * (37.5 / 31.1034768) : null;
    summaryLines.push(
      '┃ 🥇 មាស : ' + fmtUsd_(curr.goldOz) + '/oz | ' + fmtUsd_(tael) + '/តម្លឹង'
    );
  }
  if (!fuelUpdated) {
    summaryLines.push(
      '┃ ⛽ ប្រេង MoC : EA92 ' + fmtKhr_(curr.khEa92) +
      ' | ម៉ាស៊ូត ' + fmtKhr_(curr.khDiesel) +
      ' | Brent ' + fmtUsd_(curr.brent)
    );
  }
  if (summaryLines.length > 0) {
    lines.push('┏━━ 📋 ទិន្នន័យផ្សេងទៀត (មិនទាន់អាប់ដេត)');
    lines.push(summaryLines.join('\\n'));
    lines.push('┗━━━━━━━━━━━━━━━━━━━━');
    lines.push('');
  }

  if (newsItems && newsItems.length > 0) {
    lines.push('📰 ព័ត៌មានសំខាន់ៗជះឥទ្ធិពលទីផ្សារ (សង្ខេបខ្លី)');
    newsItems.forEach((n) => {
      lines.push('• ' + (n.tag ? '[' + n.tag + '] ' : '') + n.title);
    });
    lines.push('');
  }

  if (aiQuota) {
    lines.push(
      '🤖 AI ថ្ងៃនេះ : FX ' + (aiQuota.fx || '0/10') +
      ' · មាស ' + (aiQuota.gold || '0/20') +
      ' · ប្រេង ' + (aiQuota.fuel || '0/1')
    );
  }
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('📨 ផ្ញើសារនៅ : ' + formatIctNow_() + ' ICT');

  return lines.join('\\n').trim();
}

function buildForexCardV105_(curr, prev, fxAn, isNew) {
  const tag = isNew ? '  ✨ [អាប់ដេតថ្មី]' : '';
  const gap = isNum_(curr.interRate) && isNum_(curr.acledaSell)
    ? curr.interRate - curr.acledaSell
    : null;
  const gapStr = gap !== null ? ' (គម្លាត: ' + (gap >= 0 ? '+' : '') + gap.toFixed(2) + '៛)' : '';
  const out = [
    '┏━━ 💵 អត្រាប្តូរប្រាក់ USD/KHR' + tag,
    '┃ 🏦 ACLEDA BANK : ទិញ ' + fmtInt_(curr.acledaBuy) + ' | លក់ ' + fmtInt_(curr.acledaSell) + ' KHR' + fmtDelta_(curr.acledaSell, prev.acledaSell, '៛', 0),
    '┃    🕒 ' + (curr.acledaAsOf || formatIctNow_()) + ' · ធនាគារ ACLEDA',
    '┃ 🌍 Forex អន្តរជាតិ : ' + fmtRate_(curr.interRate) + ' KHR' + gapStr + fmtDelta_(curr.interRate, prev.interRate, '៛', 2),
  ];
  if (fxAn) {
    if (fxAn.acledaNote) out.push('┃ 🏦 វិភាគ ACLEDA : ' + fxAn.acledaNote);
    if (fxAn.forecastLabel) out.push('┃ 🔮 Math ព្យាករណ៍ : ' + fxAn.forecastLabel + ' (' + (fxAn.forecastConf || 50) + '%)');
    if (fxAn.riskLabel) out.push('┃ ⚠️ Math ហានិភ័យ : ' + fxAn.riskLabel + (fxAn.riskNote ? ' — ' + fxAn.riskNote : ''));
    if (fxAn.rsiBar) out.push('┃ 📶 RSI : ' + fxAn.rsiBar);
    if (fxAn.ictLine) out.push('┃ 🧠 ICT : ' + fxAn.ictLine);
    out.push('┗━━ 📢 ណែនាំ : ' + (fxAn.action || '⚖️ រង់ចាំមើលសិន'));
  } else {
    out.push('┗━━━━━━━━━━━━━━━━━━━━');
  }
  out.push('');
  return out.join('\\n');
}

function buildGoldCardV105_(curr, prev, gAn, isNew) {
  const tag = isNew ? '  ✨ [អាប់ដេតថ្មី]' : '';
  const ozToTael = 37.5 / 31.1034768;
  const ozToChi = 3.75 / 31.1034768;
  const tael = isNum_(curr.goldOz) ? curr.goldOz * ozToTael : null;
  const chi = isNum_(curr.goldOz) ? curr.goldOz * ozToChi : null;
  const out = [
    '┏━━ 🥇 តម្លៃមាស & ICT XAU/USD' + tag,
    '┃ 💰 អន្តរជាតិ : ' + fmtUsd_(curr.goldOz) + ' / oz' + fmtDelta_(curr.goldOz, prev.goldOz, '$', 2, true),
    '┃ 🏆 តម្លៃខ្មែរ : ' + fmtUsd_(tael) + ' / តម្លឹង | ' + fmtUsd_(chi) + ' / ជី',
    '┃    🕒 ' + formatIctNow_() + ' · gold-api.com XAU (Forex)',
  ];
  if (gAn) {
    if (gAn.forecastLabel) out.push('┃ 🔮 Math ព្យាករណ៍ : ' + gAn.forecastLabel + ' (' + (gAn.forecastConf || 50) + '%)');
    if (gAn.riskLabel) out.push('┃ ⚠️ Math ហានិភ័យ : ' + gAn.riskLabel + (gAn.riskNote ? ' — ' + gAn.riskNote : ''));
    if (gAn.rsiBar) out.push('┃ 📶 RSI : ' + gAn.rsiBar);
    if (gAn.ictLine) out.push('┃ 🧠 ICT : ' + gAn.ictLine);
    out.push('┗━━ 👉 ផែនការ : ' + (gAn.planLabel || '⚖️ ដើរទន្ទឹម'));
  } else {
    out.push('┗━━━━━━━━━━━━━━━━━━━━');
  }
  out.push('');
  return out.join('\\n');
}

function buildFuelCardV105_(curr, prev, fAn, isNew) {
  const tag = isNew ? '  ✨ [អាប់ដេតថ្មី]' : '';
  const brentPct = isNum_(curr.brentChangePct)
    ? ' (' + (curr.brentChangePct >= 0 ? '+' : '') + curr.brentChangePct.toFixed(2) + '%)'
    : '';
  const ea95Text = curr.ea95Verified && isNum_(curr.khEa95)
    ? fmtInt_(curr.khEa95) + ' ៛/L'
    : 'មិនមានក្នុងសេចក្តីប្រកាស MoC';
  const out = [
    '┏━━ ⛽ តម្លៃសាំង & ម៉ាស៊ូត' + tag,
    '┃ 🏢 ស្ថានីយ : TotalEnergies · Caltex · Tela (ពិដាន MoC)',
    '┃ 🟢 សាំង EA92 : ' + fmtInt_(curr.khEa92) + ' ៛/L' + fmtDelta_(curr.khEa92, prev.khEa92, '៛', 0),
    '┃ 🔵 សាំង EA95 : ' + ea95Text,
    '┃ 🟡 ម៉ាស៊ូត : ' + fmtInt_(curr.khDiesel) + ' ៛/L' + fmtDelta_(curr.khDiesel, prev.khDiesel, '៛', 0),
    '┃    🕒 ប្រេងអាប់ដេតចុងក្រោយ : ' + (curr.khAsOf || '--') + ' · ' + (curr.khSource || 'ក្រសួងពាណិជ្ជកម្ម (MOC)'),
    '┃ 🛢️ អន្តរជាតិ : Brent ' + fmtUsd_(curr.brent) + brentPct + fmtDelta_(curr.brent, prev.brent, '$', 2, true) + ' | WTI ' + fmtUsd_(curr.wti) + fmtDelta_(curr.wti, prev.wti, '$', 2, true),
  ];
  if (fAn) {
    if (fAn.domesticNote) out.push('┃ 🇰🇭 វិភាគក្នុងស្រុក : ' + fAn.domesticNote);
    if (fAn.forecastLabel) out.push('┃ 🔮 Math ព្យាករណ៍ : ' + fAn.forecastLabel);
    if (fAn.riskLabel) out.push('┃ ⚠️ Math ហានិភ័យ : ' + fAn.riskLabel + (fAn.riskNote ? ' — ' + fAn.riskNote : ''));
  }
  out.push(curr.mocAnnouncementUrl ? '┗━━ 🔗 ' + curr.mocAnnouncementUrl : '┗━━━━━━━━━━━━━━━━━━━━');
  out.push('');
  return out.join('\\n');
}

/* =====================================================================
 * TELEGRAM SENDER & STORAGE HELPERS
 * ===================================================================== */

function escapeMdV2_(s) {
  return String(s).replace(/([_*\\[\\]()~\`>#+\\-=|{}.!\\\\])/g, '\\\\$1');
}

function injectUpdateBanner_(reportText, bannerInfo, isMarkdown) {
  if (!reportText) return '';
  const lines = bannerInfo && Array.isArray(bannerInfo.lines) ? bannerInfo.lines : [];
  if (lines.length === 0) return reportText;

  // ដកបន្ទាត់ "📌 របាយការណ៍ពេញលេញ" ចេញបើ Apps Script ដឹងច្បាស់ថាមានតែទ្រព្យខ្លះអាប់ដេត
  const cleanReport = reportText
    .replace(/^📌.*របាយការណ៍ពេញលេញ.*\\n?/gm, '')
    .replace(/^✅.*អាប់ដេត.*\\n?/gm, '')
    .replace(/^⏭.*មិនប្តូរ.*\\n?/gm, '');

  const formattedLines = lines.map((l) => (isMarkdown ? escapeMdV2_(l) : l)).join('\\n');
  const idx = cleanReport.indexOf('\\n');
  if (idx === -1) return cleanReport + '\\n' + formattedLines;
  return cleanReport.slice(0, idx) + '\\n' + formattedLines + cleanReport.slice(idx);
}

function sendTelegramV105_(markdownText, plainText) {
  if (markdownText) {
    const ok = sendTelegramRaw_(markdownText, 'MarkdownV2');
    if (ok) return true;
  }
  return sendTelegramPlain_(plainText || markdownText);
}

function sendTelegramPlain_(text) {
  return sendTelegramRaw_(text, '');
}

function sendTelegramRaw_(text, parseMode) {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty(CONFIG.KEYS.BOT_TOKEN) || '').trim();
  const chatId = (props.getProperty(CONFIG.KEYS.CHAT_ID) || '').trim();

  if (!token || !chatId) {
    Logger.log('❌ សូមកំណត់ TELEGRAM_BOT_TOKEN និង TELEGRAM_CHAT_ID ក្នុង Project Settings -> Script Properties');
    return false;
  }

  const payload = {
    chat_id: chatId,
    text: text,
    disable_web_page_preview: true,
  };
  if (parseMode) payload.parse_mode = parseMode;

  try {
    const res = UrlFetchApp.fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      payload: JSON.stringify(payload),
    });
    const code = res.getResponseCode();
    if (code >= 200 && code < 300) return true;
    Logger.log('❌ Telegram API Error ' + code + ': ' + res.getContentText());
    return false;
  } catch (e) {
    Logger.log('❌ Telegram Send Exception: ' + e.message);
    return false;
  }
}

function loadState_() {
  try {
    const raw = PropertiesService.getScriptProperties().getProperty(CONFIG.KEYS.STATE);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    // ប្រើ state ថ្មី
  }
  return { lastKnown: {}, lastAlerted: null, lastSentAt: '' };
}

function saveState_(state) {
  PropertiesService.getScriptProperties().setProperty(CONFIG.KEYS.STATE, JSON.stringify(state));
}

function mergeKnown_(prev, curr) {
  const out = Object.assign({}, prev || {});
  Object.keys(curr).forEach((k) => {
    const v = curr[k];
    if (v !== null && v !== undefined && v !== '') {
      out[k] = v;
    }
  });
  return out;
}

function copyFields_(target, source, keys) {
  keys.forEach((k) => {
    if (source[k] !== null && source[k] !== undefined && source[k] !== '') {
      target[k] = source[k];
    }
  });
}

function toNum_(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function pickNum_(primary, fallback) {
  const a = toNum_(primary);
  if (a !== null) return a;
  return toNum_(fallback);
}

function isNum_(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function fmtInt_(v) {
  if (!isNum_(v)) return '--';
  return Math.round(v).toLocaleString('en-US');
}

function fmtKhr_(v) {
  if (!isNum_(v)) return '--';
  return Math.round(v).toLocaleString('en-US') + '៛';
}

function fmtRate_(v) {
  if (!isNum_(v)) return '--';
  return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtUsd_(v) {
  if (!isNum_(v)) return '--';
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDelta_(curr, prev, unit, decimals, prefixUnit) {
  if (!isNum_(curr) || !isNum_(prev)) return '';
  const diff = curr - prev;
  if (Math.abs(diff) < Math.pow(10, -decimals) / 2) return '';
  const arrow = diff > 0 ? '▲' : '▼';
  const sign = diff > 0 ? '+' : '-';
  const absStr = Math.abs(diff).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return ' (' + arrow + ' ' + sign + (prefixUnit ? unit + absStr : absStr + unit) + ')';
}

function formatIctNow_() {
  return Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd  HH:mm:ss');
}`;
}

export function buildStandaloneAppsScript(
  cfg: Partial<AlertThresholdConfig> = {},
  appCheckUrl = ''
): string {
  return buildV105AppsScript(cfg, appCheckUrl);
}

/**
 * Generates the compact Apps Script pinger that delegates checking to the web app backend.
 */
export function buildAppPingerAppsScript(endpointUrl: string): string {
  const safeUrl = endpointUrl.trim() || '/api/telegram/auto-check';
  return `// Paste into script.google.com -> Run setupTrigger() once
const APP_CHECK_URL = '${safeUrl}';
const STATE_KEY = 'TG_AUTO_STATE_V2';
const TIMEZONE = 'Asia/Phnom_Penh';

function isWeekendClosedKh_() {
  const d = new Date();
  const isoDay = Number(Utilities.formatDate(d, TIMEZONE, 'u')); // 1=Mon..7=Sun
  const day = isoDay === 7 ? 0 : isoDay;
  const hour = Number(Utilities.formatDate(d, TIMEZONE, 'H'));
  const secOfWeek = day * 86400 + hour * 3600;
  return secOfWeek < (1 * 86400 + 4 * 3600) || secOfWeek >= (6 * 86400 + 4 * 3600);
}

function pingAppTelegram() {
  if (isWeekendClosedKh_()) {
    Logger.log('🔴 WEEKEND CLOSED — skip ping');
    return;
  }
  const props = PropertiesService.getScriptProperties();
  const prevRaw = props.getProperty(STATE_KEY);
  const payload = prevRaw ? { prevState: JSON.parse(prevRaw) } : {};
  const res = UrlFetchApp.fetch(APP_CHECK_URL, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() === 200) {
    const data = JSON.parse(res.getContentText());
    if (data && data.ok && data.state) {
      props.setProperty(STATE_KEY, JSON.stringify(data.state));
    }
    if (data && data.skippedReason === 'WEEKEND_CLOSED') {
      Logger.log('🔴 Server confirmed WEEKEND CLOSED');
    } else if (data && Array.isArray(data.updatedAssetsLabelsKm) && data.updatedAssetsLabelsKm.length > 0) {
      Logger.log('✅ អាប់ដេត: ' + data.updatedAssetsLabelsKm.join(' · '));
    }
  }
}

function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'pingAppTelegram') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('pingAppTelegram').timeBased().everyMinutes(1).create();
}`;
}
