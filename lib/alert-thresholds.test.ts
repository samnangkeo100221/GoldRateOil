import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ALERT_THRESHOLDS,
  buildStandaloneAppsScript,
  evaluateAlertThresholds,
} from './alert-thresholds';

test('DEFAULT_ALERT_THRESHOLDS matches requested V10.5 rules exactly', () => {
  assert.equal(DEFAULT_ALERT_THRESHOLDS.acledaStepKhr, 1);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.acledaBuyStepKhr, 1);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.acledaSellStepKhr, 1);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.forexStepKhr, 10);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.goldStepUsd, 50);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.khFuelStepKhr, 1);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.mocCycleDays, 10);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.oilStepUsd, 5);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.oilBrentStepUsd, 5);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.oilWtiStepUsd, 5);
  assert.equal(DEFAULT_ALERT_THRESHOLDS.oilExtremePct, 0);
});

test('evaluateAlertThresholds triggers on exact boundary hits (>=)', () => {
  const prev = {
    acledaBuy: 4000,
    acledaSell: 4010,
    interRate: 4005,
    goldOz: 2600,
    khGasoline: 4100,
    khDiesel: 3900,
    brentOil: 75,
    wtiOil: 70,
  };

  // Exact boundary hits for all 5 rules
  const curr = {
    acledaBuy: 4001,   // +1៛ -> TRIGGER
    acledaSell: 4010,  // 0៛  -> NO
    interRate: 4015,   // +10៛ -> TRIGGER
    goldOz: 2650,      // +$50 -> TRIGGER
    khGasoline: 4101,  // +1៛ -> TRIGGER
    khDiesel: 3900,    // 0៛  -> NO
    brentOil: 80,      // +$5 -> TRIGGER
    wtiOil: 65,        // -$5 -> TRIGGER
  };

  const res = evaluateAlertThresholds(prev, curr);
  assert.equal(res.shouldSend, true);
  assert.equal(res.triggers.length, 6);
  assert.equal(res.nextBaseline.acledaBuy, 4001);
  assert.equal(res.nextBaseline.interRate, 4015);
  assert.equal(res.nextBaseline.goldOz, 2650);
  assert.equal(res.nextBaseline.khGasoline, 4101);
  assert.equal(res.nextBaseline.brentOil, 80);
  assert.equal(res.nextBaseline.wtiOil, 65);
});

test('evaluateAlertThresholds ignores sub-threshold movements', () => {
  const prev = {
    acledaBuy: 4000,
    acledaSell: 4010,
    interRate: 4005,
    goldOz: 2600,
    khGasoline: 4100,
    khDiesel: 3900,
    brentOil: 75,
    wtiOil: 70,
  };
  const curr = {
    acledaBuy: 4000,    // 0៛
    acledaSell: 4010,   // 0៛
    interRate: 4014.9,  // +9.9៛ (< 10)
    goldOz: 2649.99,    // +$49.99 (< 50)
    khGasoline: 4100,   // 0៛
    khDiesel: 3900,     // 0៛
    brentOil: 79.99,    // +$4.99 (< 5)
    wtiOil: 65.01,      // -$4.99 (< 5)
  };

  const res = evaluateAlertThresholds(prev, curr);
  assert.equal(res.shouldSend, false);
  assert.equal(res.triggers.length, 0);
  assert.equal(res.nextBaseline.interRate, 4005);
  assert.equal(res.nextBaseline.goldOz, 2600);
});

test('evaluateAlertThresholds enforces MoC 10-day cycle rule', () => {
  const prev = {
    khGasoline: 4050,
    khDiesel: 4250,
    mocAnnouncementUrl: 'https://moc.gov.kh/kh/news/4929',
    mocEffectivePeriod: '01-01-2027 ដល់ 11-01-2027',
  };

  // Same 10-day announcement: price bounce must NOT trigger
  const sameCycle = evaluateAlertThresholds(prev, {
    khGasoline: 4100,
    khDiesel: 4250,
    mocAnnouncementUrl: 'https://moc.gov.kh/kh/news/4929',
    mocEffectivePeriod: '01-01-2027 ដល់ 11-01-2027',
  });
  assert.equal(sameCycle.shouldSend, false);
  assert.equal(sameCycle.triggers.length, 0);

  // New 10-day announcement: price change MUST trigger
  const newCycle = evaluateAlertThresholds(prev, {
    khGasoline: 4100,
    khDiesel: 4250,
    mocAnnouncementUrl: 'https://moc.gov.kh/kh/news/4999',
    mocEffectivePeriod: '11-01-2027 ដល់ 21-01-2027',
  });
  assert.equal(newCycle.shouldSend, true);
  assert.equal(newCycle.triggers.length, 1);
  assert.equal(newCycle.nextBaseline.mocAnnouncementUrl, 'https://moc.gov.kh/kh/news/4999');
});

test('buildStandaloneAppsScript generates V10.5 preserving all V10.2 safeguards', () => {
  const code = buildStandaloneAppsScript(
    DEFAULT_ALERT_THRESHOLDS,
    'https://goldrateoil.vercel.app/api/telegram/auto-check'
  );
  assert.match(code, /V10\.5/);
  assert.match(code, /ACLEDA_BUY_MIN_KHR:\s*1,/);
  assert.match(code, /ACLEDA_SELL_MIN_KHR:\s*1,/);
  assert.match(code, /FOREX_MIN_KHR:\s*10,/);
  assert.match(code, /GOLD_MIN_USD:\s*50,/);
  assert.match(code, /MOC_CYCLE_DAYS:\s*10,/);
  assert.match(code, /OIL_BRENT_MIN_USD:\s*5,/);
  assert.match(code, /OIL_WTI_MIN_USD:\s*5,/);
  assert.match(code, /dryRun=1&includePreview=1/);
  assert.match(code, /LockService\.getScriptLock\(\)/);
  assert.match(code, /function checkFromAppAndSend\(\)/);
  assert.match(code, /function testSendNow\(\)/);
  assert.match(code, /function setupTriggerEvery1Min\(\)/);
  assert.match(code, /function resetSavedState\(\)/);
  assert.match(code, /function debugReadAppData\(\)/);
  assert.match(code, /mergeKnown_\(/);
  assert.match(code, /copyFields_\(/);
  assert.match(code, /getCachedMarketNews_\(\)/);
});
