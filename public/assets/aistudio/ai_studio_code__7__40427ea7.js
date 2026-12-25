/**
 * =====================================================================
 *  GoldRateOil -> Google Apps Script -> Telegram (V10.2)
 *  ទាញទិន្នន័យពីកម្មវិធី Vercel (?dryRun=1) រួចផ្ញើ Telegram តាមលក្ខខណ្ឌ
 *  រក្សាទុកតម្លៃចាស់ក្នុង PropertiesService មិនបាត់បង់ 24/7
 * =====================================================================
 */

const CONFIG = {
  APP_URL: 'https://goldrateoil.vercel.app', // កុំដាក់ / នៅចុងក្រោយ
  TIMEZONE: 'Asia/Phnom_Penh',
  NEWS_CACHE_MS: 10 * 60 * 1000, // Cache ព័ត៌មាន 10 នាទី
  REQUEST_TIMEOUT_NOTE: 'dryRun=1 ការពារកុំឱ្យ Vercel ផ្ញើសារជាន់គ្នា',

  // លក្ខខណ្ឌប្រែប្រួល (≥)
  THRESHOLDS: {
    ACLEDA_MIN_KHR: 1,   // ACLEDA ទិញ ឬ លក់ ≥ 1៛
    FOREX_MIN_KHR: 5,    // Forex USD/KHR អន្តរជាតិ ≥ 5៛
    GOLD_MIN_USD: 50,    // មាស XAU/USD អន្តរជាតិ ≥ $50/oz
    MOC_FUEL_MIN_KHR: 1, // សាំង EA92, EA95, ម៉ាស៊ូត (MoC) ≥ 1៛
    OIL_MIN_USD: 1,      // ប្រេងអន្តរជាតិ Brent ឬ WTI ≥ $1/bbl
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
 * ចុច Run មុខងារនេះ 1 ដង ដើម្បីតេស្តផ្ញើសារ V10.2 ទៅ Telegram ភ្លាមៗ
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
 * ពិនិត្យទិន្នន័យដែលទាញបានពីកម្មវិធីក្នុង Logger ដោយមិនផ្ញើ Telegram
 */
function debugReadAppData() {
  const state = loadState_();
  const data = fetchAppSnapshot_(state.lastKnown);
  Logger.log(JSON.stringify(data, null, 2));
}

/* =====================================================================
 * CORE LOGIC
 * ===================================================================== */

function runCheck_(forceSend) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    Logger.log('⏳ មានដំណើរការផ្សេងកំពុងរត់ — រំលងជុំនេះ');
    return;
  }

  try {
    const state = loadState_();
    const isFirstRun = !state.lastAlerted;
    const snap = fetchAppSnapshot_(state.lastKnown);

    if (!snap) {
      Logger.log('⚠️ មិនអាចទាញទិន្នន័យពីកម្មវិធីបានទេនៅជុំនេះ');
      return;
    }

    // រក្សាទុក lastKnown សម្រាប់ជំនួសពេលមាន field ណាមួយ null នៅជុំក្រោយ
    state.lastKnown = mergeKnown_(state.lastKnown, snap);

    // ពិនិត្យលក្ខខណ្ឌធៀបនឹង lastAlerted (ការពារករណីប្រែប្រួលតូចៗបូកសរុប)
    const triggered = isFirstRun
      ? { forex: [], gold: [], fuel: [], isBaseline: true }
      : detectTriggers_(snap, state.lastAlerted);

    const hasTrigger =
      isFirstRun ||
      forceSend ||
      triggered.forex.length > 0 ||
      triggered.gold.length > 0 ||
      triggered.fuel.length > 0;

    if (!hasTrigger) {
      saveState_(state);
      Logger.log('ℹ️ គ្មានលក្ខខណ្ឌណាមួយប្រែប្រួលដល់កម្រិតទេ');
      return;
    }

    const newsItems = getCachedMarketNews_();
    const message = buildV102Message_(snap, state.lastAlerted, triggered, newsItems, {
      isFirstRun,
      forceSend,
    });

    const sent = sendTelegram_(message);
    if (sent) {
      // អាប់ដេត baseline តែលើប្រភេទទ្រព្យដែលបានផ្ញើសារ (ឬទាំងអស់បើជុំដំបូង/តេស្ត)
      state.lastAlerted = state.lastAlerted ? { ...state.lastAlerted } : { ...snap };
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
          'khDiesel',
          'khSource',
          'khAsOf',
          'mocAnnouncementUrl',
        ]);
      }
      state.lastSentAt = formatIctNow_();
      saveState_(state);
      Logger.log('✅ បានផ្ញើ Telegram ជោគជ័យ');
    } else {
      saveState_(state);
    }
  } finally {
    lock.releaseLock();
  }
}

/* =====================================================================
 * FETCH FROM APP
 * ===================================================================== */

function fetchAppSnapshot_(fallback) {
  const fb = fallback || {};
  const url = CONFIG.APP_URL + '/api/telegram/auto-check?dryRun=1';
  const json = fetchJson_(url);
  if (!json || !json.ok || !json.current) {
    return null;
  }

  const fx = json.current.forex || {};
  const fl = json.current.fuel || {};

  let khEa92 = pickNum_(fl.khEa92, fb.khEa92);
  let khEa95 = pickNum_(fl.khEa95, fb.khEa95);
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
      } else if (fb.khEa95 !== undefined && fb.khEa95 !== null && fb.khEa95 > (khEa92 || 0)) {
        khEa95 = fb.khEa95;
      }
      if (khEa92 === null) khEa92 = toNum_(fuelExtra.khGasoline);
      if (khDiesel === null) khDiesel = toNum_(fuelExtra.khDiesel);
      if (brent === null) brent = toNum_(fuelExtra.brentOil);
      if (wti === null) wti = toNum_(fuelExtra.wtiOil);
    }
  }

  return {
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
    khDiesel: khDiesel,
    khSource: fl.khSource || fb.khSource || 'ក្រសួងពាណិជ្ជកម្ម (MOC)',
    khAsOf: fl.khAsOf || fb.khAsOf || '',
    mocAnnouncementUrl: fl.mocAnnouncementUrl || fb.mocAnnouncementUrl || '',
    fetchedAt: formatIctNow_(),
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
 * TRIGGER DETECTION
 * ===================================================================== */

function detectTriggers_(curr, prev) {
  const th = CONFIG.THRESHOLDS;
  const out = { forex: [], gold: [], fuel: [], isBaseline: false };

  if (movedAtLeast_(curr.acledaBuy, prev.acledaBuy, th.ACLEDA_MIN_KHR)) {
    out.forex.push('ACLEDA ទិញ (≥' + th.ACLEDA_MIN_KHR + '៛)');
  }
  if (movedAtLeast_(curr.acledaSell, prev.acledaSell, th.ACLEDA_MIN_KHR)) {
    out.forex.push('ACLEDA លក់ (≥' + th.ACLEDA_MIN_KHR + '៛)');
  }
  if (movedAtLeast_(curr.interRate, prev.interRate, th.FOREX_MIN_KHR)) {
    out.forex.push('Forex USD/KHR (≥' + th.FOREX_MIN_KHR + '៛)');
  }

  if (movedAtLeast_(curr.goldOz, prev.goldOz, th.GOLD_MIN_USD)) {
    out.gold.push('មាសអន្តរជាតិ XAU/USD (≥$' + th.GOLD_MIN_USD + '/oz)');
  }

  if (movedAtLeast_(curr.khEa92, prev.khEa92, th.MOC_FUEL_MIN_KHR)) {
    out.fuel.push('សាំង EA92 MoC (≥' + th.MOC_FUEL_MIN_KHR + '៛)');
  }
  if (movedAtLeast_(curr.khEa95, prev.khEa95, th.MOC_FUEL_MIN_KHR)) {
    out.fuel.push('សាំង EA95 MoC (≥' + th.MOC_FUEL_MIN_KHR + '៛)');
  }
  if (movedAtLeast_(curr.khDiesel, prev.khDiesel, th.MOC_FUEL_MIN_KHR)) {
    out.fuel.push('ម៉ាស៊ូត MoC (≥' + th.MOC_FUEL_MIN_KHR + '៛)');
  }
  if (movedAtLeast_(curr.brent, prev.brent, th.OIL_MIN_USD)) {
    out.fuel.push('Brent (≥$' + th.OIL_MIN_USD + '/bbl)');
  }
  if (movedAtLeast_(curr.wti, prev.wti, th.OIL_MIN_USD)) {
    out.fuel.push('WTI (≥$' + th.OIL_MIN_USD + '/bbl)');
  }

  return out;
}

function movedAtLeast_(curr, prev, minDelta) {
  if (!isNum_(curr) || !isNum_(prev)) return false;
  return Math.abs(curr - prev) >= minDelta;
}

/* =====================================================================
 * TELEGRAM V10.2 BOX-CARD FORMATTER
 * ===================================================================== */

function buildV102Message_(curr, prev, triggered, newsItems, opts) {
  const p = prev || {};
  const lines = [];

  const triggerLabels = []
    .concat(triggered.forex || [])
    .concat(triggered.gold || [])
    .concat(triggered.fuel || []);

  if (opts.isFirstRun) {
    lines.push('🔔 របាយការណ៍ទីផ្សារដំបូង (កំណត់ចំណុចចាប់ផ្តើម)');
  } else if (opts.forceSend && triggerLabels.length === 0) {
    lines.push('🔔 របាយការណ៍តេស្តទីផ្សារ (V10.2)');
  } else {
    lines.push('🔔 ដាស់តឿនប្រែប្រួល : ' + triggerLabels.join(' · '));
  }
  lines.push('');

  const showAllDetailed = opts.isFirstRun || (opts.forceSend && triggerLabels.length === 0);
  const forexUpdated = showAllDetailed || triggered.forex.length > 0;
  const goldUpdated = showAllDetailed || triggered.gold.length > 0;
  const fuelUpdated = showAllDetailed || triggered.fuel.length > 0;

  // 1) កាតលម្អិតសម្រាប់ទ្រព្យដែលទើបអាប់ដេត
  if (forexUpdated) lines.push(buildForexCard_(curr, p, !showAllDetailed));
  if (goldUpdated) lines.push(buildGoldCard_(curr, p, !showAllDetailed));
  if (fuelUpdated) lines.push(buildFuelCard_(curr, p, !showAllDetailed));

  // 2) កាតសង្ខេបសម្រាប់ទ្រព្យផ្សេងទៀតដែលមិនទាន់អាប់ដេត
  const summaryLines = [];
  if (!forexUpdated) {
    summaryLines.push(
      '┃ 💱 ACLEDA : ' + fmtKhr_(curr.acledaBuy) + ' / ' + fmtKhr_(curr.acledaSell) +
      ' · Forex ' + fmtRate_(curr.interRate) + '៛'
    );
  }
  if (!goldUpdated) {
    const chi = isNum_(curr.goldOz) ? curr.goldOz * (3.75 / 31.1034768) : null;
    summaryLines.push(
      '┃ 🥇 មាស : ' + fmtUsd_(curr.goldOz) + '/oz' +
      (isNum_(chi) ? ' · ~' + fmtUsd_(chi) + '/ជី' : '')
    );
  }
  if (!fuelUpdated) {
    summaryLines.push(
      '┃ ⛽ ប្រេង MoC : EA92 ' + fmtKhr_(curr.khEa92) +
      ' · EA95 ' + fmtKhr_(curr.khEa95) +
      ' · ម៉ាស៊ូត ' + fmtKhr_(curr.khDiesel)
    );
    summaryLines.push(
      '┃ 🌍 Brent ' + fmtUsd_(curr.brent) + ' · WTI ' + fmtUsd_(curr.wti)
    );
  }

  if (summaryLines.length > 0) {
    lines.push('┏━━ 📋 ទិន្នន័យផ្សេងទៀត (មិនទាន់អាប់ដេត)');
    lines.push(summaryLines.join('\n'));
    lines.push('┗━━━━━━━━━━━━━━━━━━━━');
    lines.push('');
  }

  // 3) ព័ត៌មានជះឥទ្ធិពលទីផ្សារ
  if (newsItems && newsItems.length > 0) {
    lines.push('📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ');
    newsItems.forEach((n) => {
      lines.push('• ' + (n.tag ? '[' + n.tag + '] ' : '') + n.title);
    });
    lines.push('');
  }

  // 4) ពេលវេលា ICT
  lines.push('⏰ ' + formatIctNow_() + ' ICT');

  return lines.join('\n').trim();
}

function buildForexCard_(curr, prev, isNew) {
  const tag = isNew ? ' ✨ [អាប់ដេតថ្មី]' : '';
  const out = [
    '┏━━ 💱 អត្រាប្តូរប្រាក់ USD/KHR' + tag,
    '┃ 🏦 ACLEDA ទិញ  : ' + fmtKhr_(curr.acledaBuy) + fmtDelta_(curr.acledaBuy, prev.acledaBuy, '៛', 0),
    '┃ 🏦 ACLEDA លក់  : ' + fmtKhr_(curr.acledaSell) + fmtDelta_(curr.acledaSell, prev.acledaSell, '៛', 0),
    '┃ 🌐 Forex អន្តរជាតិ : ' + fmtRate_(curr.interRate) + '៛' + fmtDelta_(curr.interRate, prev.interRate, '៛', 2),
  ];
  if (isNum_(curr.nbcRate)) {
    out.push('┃ 🏛 NBC ផ្លូវការ  : ' + fmtKhr_(curr.nbcRate));
  }
  out.push('┗━━━━━━━━━━━━━━━━━━━━');
  out.push('');
  return out.join('\n');
}

function buildGoldCard_(curr, prev, isNew) {
  const tag = isNew ? ' ✨ [អាប់ដេតថ្មី]' : '';
  const ozToTael = 37.5 / 31.1034768;
  const ozToChi = 3.75 / 31.1034768;
  const tael = isNum_(curr.goldOz) ? curr.goldOz * ozToTael : null;
  const chi = isNum_(curr.goldOz) ? curr.goldOz * ozToChi : null;
  const out = [
    '┏━━ 🥇 តម្លៃមាសអន្តរជាតិ (XAU/USD)' + tag,
    '┃ 💰 1 អោន (oz) : ' + fmtUsd_(curr.goldOz) + fmtDelta_(curr.goldOz, prev.goldOz, '$', 2, true),
    '┃ ⚖️ ~1 ដំឡឹង   : ' + fmtUsd_(tael),
    '┃ ⚖️ ~1 ជី      : ' + fmtUsd_(chi),
    '┗━━━━━━━━━━━━━━━━━━━━',
    '',
  ];
  return out.join('\n');
}

function buildFuelCard_(curr, prev, isNew) {
  const tag = isNew ? ' ✨ [អាប់ដេតថ្មី]' : '';
  const brentPct = isNum_(curr.brentChangePct)
    ? ' (' + (curr.brentChangePct >= 0 ? '+' : '') + curr.brentChangePct.toFixed(2) + '%)'
    : '';
  const out = [
    '┏━━ ⛽ តម្លៃប្រេងឥន្ធនៈ' + tag,
    '┃ 🏢 ស្ថានីយ : TotalEnergies · Caltex · Tela (MoC)',
    '┃ 🟢 សាំង EA92 : ' + fmtKhr_(curr.khEa92) + fmtDelta_(curr.khEa92, prev.khEa92, '៛', 0),
    '┃ 🔵 សាំង EA95 : ' + fmtKhr_(curr.khEa95) + fmtDelta_(curr.khEa95, prev.khEa95, '៛', 0),
    '┃ 🟡 ម៉ាស៊ូត    : ' + fmtKhr_(curr.khDiesel) + fmtDelta_(curr.khDiesel, prev.khDiesel, '៛', 0),
    '┃ 🌍 Brent     : ' + fmtUsd_(curr.brent) + '/bbl' + brentPct + fmtDelta_(curr.brent, prev.brent, '$', 2, true),
    '┃ 🌍 WTI       : ' + fmtUsd_(curr.wti) + '/bbl' + fmtDelta_(curr.wti, prev.wti, '$', 2, true),
  ];
  if (curr.khAsOf) {
    out.push('┃ 📅 ' + curr.khAsOf);
  }
  out.push('┗━━━━━━━━━━━━━━━━━━━━');
  out.push('');
  return out.join('\n');
}

/* =====================================================================
 * TELEGRAM SENDER & STORAGE HELPERS
 * ===================================================================== */

function sendTelegram_(text) {
  const props = PropertiesService.getScriptProperties();
  const token = (props.getProperty(CONFIG.KEYS.BOT_TOKEN) || '').trim();
  const chatId = (props.getProperty(CONFIG.KEYS.CHAT_ID) || '').trim();

  if (!token || !chatId) {
    Logger.log('❌ សូមកំណត់ TELEGRAM_BOT_TOKEN និង TELEGRAM_CHAT_ID ក្នុង Project Settings -> Script Properties');
    return false;
  }

  const url = 'https://api.telegram.org/bot' + token + '/sendMessage';
  try {
    const res = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      muteHttpExceptions: true,
      payload: JSON.stringify({
        chat_id: chatId,
        text: text,
        disable_web_page_preview: true,
      }),
    });
    const code = res.getResponseCode();
    if (code >= 200 && code < 300) {
      return true;
    }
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
}