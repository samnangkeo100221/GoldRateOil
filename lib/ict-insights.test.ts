import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIctInsightsReport } from './ict-insights';

test('buildIctInsightsReport handles insufficient data gracefully', () => {
  const report = buildIctInsightsReport({
    assetKey: 'gold',
    assetTitleKm: 'មាស XAU/USD',
    assetTitleEn: 'Gold XAU/USD',
    unitLabel: '$/oz',
    decimals: 2,
    prices: [2600, 2605],
  });
  assert.equal(report.hasData, false);
  assert.equal(report.overallBias, 'NEUTRAL');
  assert.equal(report.concepts.length, 0);
  assert.equal(report.indicators.length, 0);
});

test('buildIctInsightsReport produces bullish bias for strong uptrend series', () => {
  const prices = Array.from({ length: 30 }, (_, i) => 2600 + i * 3 + (i % 3 === 0 ? 1 : 0));
  const report = buildIctInsightsReport({
    assetKey: 'gold',
    assetTitleKm: 'មាស XAU/USD',
    assetTitleEn: 'Gold XAU/USD',
    unitLabel: '$/oz',
    decimals: 2,
    prices,
  });

  assert.equal(report.hasData, true);
  assert.equal(report.concepts.length, 6);
  assert.equal(report.indicators.length, 4);
  assert.equal(report.bullishCount + report.bearishCount + report.neutralCount, 10);
  assert.ok(report.bullishCount > report.bearishCount);
  assert.ok(report.pdh !== null && report.pdl !== null);
});

test('buildIctInsightsReport produces bearish bias for strong downtrend series', () => {
  const prices = Array.from({ length: 30 }, (_, i) => 85 - i * 0.5 - (i % 4 === 0 ? 0.2 : 0));
  const report = buildIctInsightsReport({
    assetKey: 'fuel',
    assetTitleKm: 'ប្រេង Brent',
    assetTitleEn: 'Brent Crude Oil',
    unitLabel: '$/bbl',
    decimals: 2,
    prices,
  });

  assert.equal(report.hasData, true);
  assert.equal(report.concepts.length, 6);
  assert.equal(report.indicators.length, 4);
  assert.ok(report.bearishCount > report.bullishCount);
});
