'use client';

import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  Calculator,
  CalendarClock,
  CheckCircle2,
  Droplets,
  Flame,
  Globe,
  Loader2,
  PauseCircle,
  PlayCircle,
  Send,
  ShieldAlert,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  EconomicCalendarEvent,
  MarketState,
  calcEMA,
  calcRSI,
  isCambodiaHolidayOrWeekend,
} from '@/lib/indicators';
import MarketChart, {ChartLineSeries} from '@/components/MarketChart';

function sentimentBadge(s: 'BULLISH' | 'BEARISH' | 'NEUTRAL') {
  if (s === 'BULLISH') {
    return {
      label: 'ឡើង (Bullish)',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    };
  }
  if (s === 'BEARISH') {
    return {
      label: 'ចុះ (Bearish)',
      cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    };
  }
  return {
    label: 'ថេរ (Neutral)',
    cls: 'bg-slate-700/50 text-slate-300 border-slate-600/60',
  };
}

function riskBarColor(score: number) {
  if (score >= 7) return 'bg-rose-500';
  if (score >= 4) return 'bg-amber-400';
  return 'bg-emerald-500';
}

/* ============================================================================
 * 1. Cross-Page AI Risk Filter & Signal Pause Banner (Gold, Forex, Fuel)
 * ============================================================================ */
interface AiRiskBannerProps {
  page: 'gold' | 'forex' | 'fuel';
  state: MarketState;
  effectiveSignalPaused: boolean;
  pauseReasonKm: string;
  upcomingEvent: EconomicCalendarEvent | null;
  aiLoading: boolean;
  onRunAiAnalysis: () => void;
  onChangeOverride: (mode: 'AUTO' | 'FORCE_PAUSE' | 'FORCE_ACTIVE') => void;
  onOpenRiskCenter: () => void;
}

export function AiRiskBanner({
  page,
  state,
  effectiveSignalPaused,
  pauseReasonKm,
  upcomingEvent,
  aiLoading,
  onRunAiAnalysis,
  onChangeOverride,
  onOpenRiskCenter,
}: AiRiskBannerProps) {
  const ai = state.aiRiskAnalysis;
  const pageSentiment =
    page === 'gold'
      ? ai?.goldSentiment ?? 'NEUTRAL'
      : page === 'forex'
        ? ai?.usdSentiment ?? 'NEUTRAL'
        : ai?.oilSentiment ?? 'NEUTRAL';
  const pageScore =
    page === 'gold'
      ? ai?.goldRiskScore ?? null
      : page === 'forex'
        ? ai?.usdRiskScore ?? null
        : ai?.oilRiskScore ?? null;
  const pageNameKm =
    page === 'gold' ? 'មាស (XAU)' : page === 'forex' ? 'USD/DXY' : 'ប្រេង';
  const badge = sentimentBadge(pageSentiment);

  return (
    <div
      className={`rounded-2xl border p-3.5 sm:p-4 transition-colors ${
        effectiveSignalPaused
          ? 'bg-amber-950/35 border-amber-500/45'
          : 'bg-[#101828]/95 border-slate-800/90'
      }`}
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
              effectiveSignalPaused
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300'
            }`}
          >
            {effectiveSignalPaused ? (
              <PauseCircle className="h-5 w-5" />
            ) : (
              <ShieldAlert className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold tracking-wide text-slate-100">
                AI Risk Filter ឆ្លងទំព័រ
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                  effectiveSignalPaused
                    ? 'bg-amber-500/20 text-amber-200 border-amber-500/40'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                }`}
              >
                {effectiveSignalPaused
                  ? 'ផ្អាកសញ្ញា Entry (AI Pause)'
                  : 'សញ្ញាដំណើរការធម្មតា (Active)'}
              </span>
              {ai && (
                <span
                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                >
                  {pageNameKm}: {badge.label}
                </span>
              )}
              {pageScore !== null && (
                <span className="rounded-md border border-slate-700 bg-slate-900/90 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                  ហានិភ័យ៖ {pageScore}/10
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              {effectiveSignalPaused
                ? pauseReasonKm ||
                  'AI បានផ្អាកសញ្ញា Entry បណ្ដោះអាសន្នដើម្បីជៀសវាង Judas Swing — រង់ចាំ Liquidity Sweep + MSS + FVG។'
                : ai?.actionRecommendationKm ||
                  'ប្រព័ន្ធតភ្ជាប់ USD/KHR, DXY និងប្រតិទិនព័ត៌មានក្រហមអាមេរិកឆ្លងគ្រប់ទំព័រដោយស្វ័យប្រវត្តិ។'}
            </p>
            {upcomingEvent &&
              typeof upcomingEvent.minutesUntil === 'number' &&
              upcomingEvent.minutesUntil >= -15 &&
              upcomingEvent.minutesUntil <= 120 && (
                <p className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-rose-300">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  ព័ត៌មានក្រហម USD ជិតចេញ៖ {upcomingEvent.code} (
                  {upcomingEvent.minutesUntil > 0
                    ? `នៅសល់ ${upcomingEvent.minutesUntil} នាទី`
                    : 'ទើបចេញផ្សាយ'}
                  ) — {upcomingEvent.cambodiaTimeLabel}
                </p>
              )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-700/80 bg-[#0B1220] p-0.5 text-[11px]">
            {(
              [
                ['AUTO', 'Auto'],
                ['FORCE_PAUSE', 'Pause'],
                ['FORCE_ACTIVE', 'Active'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeOverride(mode)}
                className={`rounded-md px-2 py-1 font-semibold transition ${
                  state.aiSignalPauseOverride === mode
                    ? mode === 'FORCE_PAUSE'
                      ? 'bg-amber-500/25 text-amber-200'
                      : 'bg-sky-500/25 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onRunAiAnalysis}
            disabled={aiLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/20 px-2.5 py-1.5 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-60"
          >
            {aiLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            វិភាគ AI
          </button>

          <button
            type="button"
            onClick={onOpenRiskCenter}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/80 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
          >
            មជ្ឈមណ្ឌលហានិភ័យ
          </button>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. Forex Page Extension: ACLEDA vs NBC + Major FX Table, DXY Chart & Converter
 * ============================================================================ */
interface ForexDxyMultiConverterProps {
  state: MarketState;
  effectiveUsdKhr: number | null;
}

export function ForexDxyMultiConverterSection({
  state,
  effectiveUsdKhr,
}: ForexDxyMultiConverterProps) {
  const [convAmount, setConvAmount] = useState<string>('100');
  const [convFrom, setConvFrom] = useState<'USD' | 'KHR' | 'THB' | 'VND'>('USD');
  const [convTo, setConvTo] = useState<'USD' | 'KHR' | 'THB' | 'VND'>('KHR');
  const [rateSide, setRateSide] = useState<'BUY' | 'SELL'>('SELL');

  const dxyAnalytics = useMemo(() => {
    const s = state.dxySeries || [];
    if (!s.length) {
      return {
        ema20: [] as number[],
        ema50: [] as number[],
        rsi: 50,
        bias: 'NEUTRAL' as const,
      };
    }
    const ema20 = calcEMA(s, Math.min(20, s.length));
    const ema50 = calcEMA(s, Math.min(50, s.length));
    const rsi = calcRSI(s, 14);
    const last = s[s.length - 1];
    const e20 = ema20[ema20.length - 1] ?? last;
    const e50 = ema50[ema50.length - 1] ?? last;
    const bias =
      last > e20 && e20 >= e50
        ? ('BULLISH' as const)
        : last < e20 && e20 <= e50
          ? ('BEARISH' as const)
          : ('NEUTRAL' as const);
    return {ema20, ema50, rsi, bias};
  }, [state.dxySeries]);

  const dxyExtraLines: ChartLineSeries[] = useMemo(() => {
    const lines: ChartLineSeries[] = [];
    if (dxyAnalytics.ema20.length > 0) {
      lines.push({
        label: 'EMA 20',
        data: dxyAnalytics.ema20,
        color: '#38BDF8',
      });
    }
    if (dxyAnalytics.ema50.length > 0) {
      lines.push({
        label: 'EMA 50',
        data: dxyAnalytics.ema50,
        color: '#F59E0B',
        dashed: true,
      });
    }
    return lines;
  }, [dxyAnalytics.ema20, dxyAnalytics.ema50]);

  const usdKhrForSide =
    rateSide === 'BUY'
      ? state.acledaBuy ?? state.interRate ?? state.nbcRate
      : state.acledaSell ?? state.interRate ?? state.nbcRate;

  const convertedValue = useMemo(() => {
    const amt = parseFloat(convAmount);
    if (!isFinite(amt) || amt < 0 || !usdKhrForSide) return null;

    const perUsd: Record<'USD' | 'KHR' | 'THB' | 'VND', number | null> = {
      USD: 1,
      KHR: usdKhrForSide,
      THB: state.fxRates.THB,
      VND: state.fxRates.VND,
    };

    const fromRate = perUsd[convFrom];
    const toRate = perUsd[convTo];
    if (!fromRate || !toRate) return null;
    const inUsd = amt / fromRate;
    return inUsd * toRate;
  }, [
    convAmount,
    convFrom,
    convTo,
    usdKhrForSide,
    state.fxRates.THB,
    state.fxRates.VND,
  ]);

  const acledaSpread =
    state.acledaBuy !== null && state.acledaSell !== null
      ? state.acledaSell - state.acledaBuy
      : null;
  const nbcDiff =
    state.acledaSell !== null && state.nbcRate !== null
      ? state.acledaSell - state.nbcRate
      : null;

  const majorRows = [
    {
      pair: 'USD / KHR (ACLEDA)',
      buy:
        state.acledaBuy !== null ? `${state.acledaBuy.toLocaleString()} ៛` : '--',
      sell:
        state.acledaSell !== null
          ? `${state.acledaSell.toLocaleString()} ៛`
          : '--',
      spread: acledaSpread !== null ? `${acledaSpread.toLocaleString()} ៛` : '--',
      change: state.fxChangePct,
    },
    {
      pair: 'USD / KHR (NBC ផ្លូវការ)',
      buy: state.nbcRate !== null ? `${state.nbcRate.toLocaleString()} ៛` : '--',
      sell: state.nbcRate !== null ? `${state.nbcRate.toLocaleString()} ៛` : '--',
      spread:
        nbcDiff !== null
          ? `${nbcDiff >= 0 ? '+' : ''}${nbcDiff.toFixed(0)} ៛ (vs ACLEDA)`
          : '--',
      change: state.fxChangePct,
    },
    {
      pair: 'THB / KHR (បាតថៃ)',
      buy:
        effectiveUsdKhr && state.fxRates.THB
          ? `${(effectiveUsdKhr / state.fxRates.THB).toFixed(2)} ៛`
          : '--',
      sell:
        state.fxRates.THB !== null
          ? `1$ = ${state.fxRates.THB.toFixed(2)} ฿`
          : '--',
      spread: 'ទីផ្សារអន្តរជាតិ',
      change: null,
    },
    {
      pair: 'VND / KHR (ដុងវៀតណាម)',
      buy:
        effectiveUsdKhr && state.fxRates.VND
          ? `${((effectiveUsdKhr / state.fxRates.VND) * 1000).toFixed(2)} ៛ / 1k₫`
          : '--',
      sell:
        state.fxRates.VND !== null
          ? `1$ = ${Math.round(state.fxRates.VND).toLocaleString()} ₫`
          : '--',
      spread: 'ទីផ្សារអន្តរជាតិ',
      change: null,
    },
    {
      pair: 'EUR / KHR (អឺរ៉ូ)',
      buy:
        effectiveUsdKhr && state.fxRates.EUR
          ? `${Math.round(effectiveUsdKhr / state.fxRates.EUR).toLocaleString()} ៛`
          : '--',
      sell:
        state.fxRates.EUR !== null
          ? `1€ = ${(1 / state.fxRates.EUR).toFixed(4)} $`
          : '--',
      spread: 'ទីផ្សារអន្តរជាតិ',
      change: null,
    },
    {
      pair: 'CNY / KHR (យន់ចិន)',
      buy:
        effectiveUsdKhr && state.fxRates.CNY
          ? `${(effectiveUsdKhr / state.fxRates.CNY).toFixed(2)} ៛`
          : '--',
      sell:
        state.fxRates.CNY !== null
          ? `1$ = ${state.fxRates.CNY.toFixed(3)} ¥`
          : '--',
      spread: 'ទីផ្សារអន្តរជាតិ',
      change: null,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-[#101828] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-bold text-slate-100">
              តារាងប្រៀបធៀប ACLEDA vs NBC និងរូបិយប័ណ្ណសំខាន់ៗ (THB, VND, EUR, CNY)
            </h3>
          </div>
          <span className="text-[11px] text-slate-400">
            ប្រើជាអត្រាស្នូលសម្រាប់គណនាមាស និងប្រេងក្នុងស្រុក
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                <th className="py-2 pr-3 font-semibold">គូរូបិយប័ណ្ណ</th>
                <th className="py-2 px-3 font-semibold">អត្រាទិញ / ជាប្រាក់រៀល</th>
                <th className="py-2 px-3 font-semibold">អត្រាលក់ / អន្តរជាតិ</th>
                <th className="py-2 px-3 font-semibold">គម្លាត (Spread)</th>
                <th className="py-2 pl-3 text-right font-semibold">% ប្រែប្រួល</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {majorRows.map((row) => (
                <tr key={row.pair} className="hover:bg-slate-900/50">
                  <td className="py-2.5 pr-3 font-semibold text-slate-200">
                    {row.pair}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-emerald-300">
                    {row.buy}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-amber-300">
                    {row.sell}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300">{row.spread}</td>
                  <td className="py-2.5 pl-3 text-right font-mono">
                    {row.change === null ? (
                      <span className="text-slate-500">--</span>
                    ) : (
                      <span
                        className={
                          row.change > 0
                            ? 'text-emerald-400'
                            : row.change < 0
                              ? 'text-rose-400'
                              : 'text-slate-300'
                        }
                      >
                        {row.change > 0 ? '+' : ''}
                        {row.change.toFixed(2)}%
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-800 bg-[#101828] p-4 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                សន្ទស្សន៍ប្រាក់ដុល្លារអាមេរិក (DXY) — EMA 20 / EMA 50 & RSI(14)
              </h3>
              <p className="text-[11px] text-slate-400">
                កម្លាំងដុល្លារ (DXY) បញ្ច្រាសទិសជាមួយតម្លៃមាស (XAU/USD) និងប្រេងឆៅ
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg border border-sky-500/35 bg-sky-500/15 px-2.5 py-1 font-mono text-xs font-bold text-sky-200">
                DXY: {state.dxyPrice !== null ? state.dxyPrice.toFixed(2) : '--'}
                {state.dxyChangePct !== null && (
                  <span
                    className={`ml-1.5 ${
                      state.dxyChangePct >= 0 ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    ({state.dxyChangePct >= 0 ? '+' : ''}
                    {state.dxyChangePct.toFixed(2)}%)
                  </span>
                )}
              </span>
              <span className="rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-200">
                RSI(14): {dxyAnalytics.rsi.toFixed(1)}
              </span>
            </div>
          </div>

          <div className="h-[230px] w-full">
            {state.dxySeries.length > 0 ? (
              <MarketChart
                labels={state.dxyLabels}
                chartType="line"
                primaryLabel="DXY Index"
                primarySeries={state.dxySeries}
                primaryColor="#818CF8"
                extraLines={dxyExtraLines}
                decimals={2}
              />
            ) : (
              <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-800 text-xs text-slate-500">
                កំពុងទាញយកក្រាហ្វិក DXY ផ្ទាល់ពីទីផ្សារអន្តរជាតិ...
              </div>
            )}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-[#0B1220] px-3 py-2 text-[11px]">
            <span className="text-slate-300">
              ឥទ្ធិពលលើមាស & ប្រេង៖{' '}
              <strong
                className={
                  dxyAnalytics.bias === 'BULLISH'
                    ? 'text-rose-300'
                    : dxyAnalytics.bias === 'BEARISH'
                      ? 'text-emerald-300'
                      : 'text-slate-300'
                }
              >
                {dxyAnalytics.bias === 'BULLISH'
                  ? 'DXY ខ្លាំង ➔ សម្ពាធចុះលើមាស និងប្រេង'
                  : dxyAnalytics.bias === 'BEARISH'
                    ? 'DXY ខ្សោយ ➔ គាំទ្រមាស និងប្រេងឡើងថ្លៃ'
                    : 'DXY ដើរក្នុងប្រឡោះ ➔ តាមដាន US10Y & ព័ត៌មានក្រហម'}
              </strong>
            </span>
            <span className="font-mono text-slate-400">
              US10Y: {state.us10yYield !== null ? `${state.us10yYield.toFixed(2)}%` : '--'}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#101828] p-4 lg:col-span-5 flex flex-col justify-between">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-slate-100">
                  កម្មវិធីបម្លែងប្រាក់ពហុរូបិយប័ណ្ណ
                </h3>
              </div>
              <div className="inline-flex rounded-lg border border-slate-700 bg-[#0B1220] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRateSide('BUY')}
                  className={`rounded-md px-2 py-1 font-semibold ${
                    rateSide === 'BUY'
                      ? 'bg-emerald-500/25 text-emerald-200'
                      : 'text-slate-400'
                  }`}
                >
                  អត្រាទិញ (Buy)
                </button>
                <button
                  type="button"
                  onClick={() => setRateSide('SELL')}
                  className={`rounded-md px-2 py-1 font-semibold ${
                    rateSide === 'SELL'
                      ? 'bg-amber-500/25 text-amber-200'
                      : 'text-slate-400'
                  }`}
                >
                  អត្រាលក់ (Sell)
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  ចំនួនទឹកប្រាក់
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={convAmount}
                  onChange={(e) => setConvAmount(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    ពីរូបិយប័ណ្ណ
                  </label>
                  <select
                    value={convFrom}
                    onChange={(e) =>
                      setConvFrom(e.target.value as 'USD' | 'KHR' | 'THB' | 'VND')
                    }
                    className="w-full rounded-xl border border-slate-700 bg-[#0B1220] px-3 py-2 text-xs font-semibold text-slate-100 focus:border-sky-500 focus:outline-none"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="KHR">KHR (៛)</option>
                    <option value="THB">THB (฿)</option>
                    <option value="VND">VND (₫)</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setConvFrom(convTo);
                    setConvTo(convFrom);
                  }}
                  title="ប្ដូរទិស"
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700"
                >
                  <ArrowLeftRight className="h-4 w-4" />
                </button>

                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    ទៅជារូបិយប័ណ្ណ
                  </label>
                  <select
                    value={convTo}
                    onChange={(e) =>
                      setConvTo(e.target.value as 'USD' | 'KHR' | 'THB' | 'VND')
                    }
                    className="w-full rounded-xl border border-slate-700 bg-[#0B1220] px-3 py-2 text-xs font-semibold text-slate-100 focus:border-sky-500 focus:outline-none"
                  >
                    <option value="KHR">KHR (៛)</option>
                    <option value="USD">USD ($)</option>
                    <option value="THB">THB (฿)</option>
                    <option value="VND">VND (₫)</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                លទ្ធផលបម្លែង ({rateSide === 'BUY' ? 'អត្រាទិញ' : 'អត្រាលក់'})
              </span>
              <span className="font-mono">
                1$ = {usdKhrForSide ? `${usdKhrForSide.toLocaleString()} ៛` : '--'}
              </span>
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-300">
              {convertedValue !== null
                ? `${convertedValue.toLocaleString(undefined, {
                    maximumFractionDigits:
                      convTo === 'KHR' || convTo === 'VND' ? 0 : 2,
                  })} ${convTo}`
                : '--'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. Fuel Page Extension: Cambodia EA92 / EA95 / Diesel (KHR & USD/L) + AI Forecast
 * ============================================================================ */
interface FuelCambodiaAndAiForecastProps {
  state: MarketState;
  effectiveUsdKhr: number | null;
  aiLoading: boolean;
  onRunAiAnalysis: () => void;
}

export function FuelCambodiaAndAiForecastSection({
  state,
  effectiveUsdKhr,
  aiLoading,
  onRunAiAnalysis,
}: FuelCambodiaAndAiForecastProps) {
  const brentEmaTrend = useMemo(() => {
    const s = state.brentSeries || [];
    if (s.length < 3) return null;
    const e20 = calcEMA(s, Math.min(20, s.length));
    const e50 = calcEMA(s, Math.min(50, s.length));
    const last = s[s.length - 1];
    const diffPct = ((last - s[0]) / (s[0] || 1)) * 100;
    const bull = (e20[e20.length - 1] ?? last) >= (e50[e50.length - 1] ?? last);
    return {diffPct, bull};
  }, [state.brentSeries]);

  const toUsdPerLiter = (khr: number | null) =>
    khr !== null && effectiveUsdKhr && effectiveUsdKhr > 0
      ? `$${(khr / effectiveUsdKhr).toFixed(3)} / លីត្រ`
      : '--';

  const cards = [
    {
      title: 'សាំងធម្មតា (EA92 Regular)',
      khr: state.khGasoline,
      accent: 'text-amber-300 border-amber-500/30 bg-amber-950/20',
      icon: Flame,
    },
    {
      title: 'សាំងស៊ុបពែរ (EA95 Super)',
      khr: state.khGasolineSuper,
      accent: 'text-rose-300 border-rose-500/30 bg-rose-950/20',
      icon: Flame,
    },
    {
      title: 'ប្រេងម៉ាស៊ូត (Diesel)',
      khr: state.khDiesel,
      accent: 'text-sky-300 border-sky-500/30 bg-sky-950/20',
      icon: Droplets,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-[#101828] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-100">
            តម្លៃប្រេងលក់រាយកម្ពុជា (គិតទាំង រៀល/លីត្រ និង $/លីត្រ តាមអត្រា USD/KHR ផ្ទាល់)
          </h3>
          <span className="rounded-md border border-slate-700 bg-[#0B1220] px-2 py-0.5 font-mono text-[11px] text-slate-300">
            USD/KHR ស្នូល៖{' '}
            {effectiveUsdKhr ? `${effectiveUsdKhr.toLocaleString()} ៛` : '--'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {cards.map((c) => {
            const Icon = c.icon;
            return (
              <div key={c.title} className={`rounded-xl border p-3.5 ${c.accent}`}>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{c.title}</span>
                </div>
                <div className="mt-2 font-mono text-xl font-bold text-slate-100">
                  {c.khr !== null ? `${c.khr.toLocaleString()} ៛/លីត្រ` : '--'}
                </div>
                <div className="mt-0.5 font-mono text-xs text-slate-300">
                  ≈ {toUsdPerLiter(c.khr)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-indigo-500/35 bg-indigo-950/25 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-300" />
            <h3 className="text-sm font-bold text-indigo-100">
              AI ព្យាករណ៍និន្នាការតម្លៃប្រេងកម្ពុជាជុំបន្ទាប់ (ថ្ងៃទី ១ / ១១ / ២១)
            </h3>
          </div>
          <button
            type="button"
            onClick={onRunAiAnalysis}
            disabled={aiLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/40 bg-indigo-500/25 px-3 py-1.5 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/35 disabled:opacity-60"
          >
            {aiLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            ព្យាករណ៍ដោយ Gemini AI
          </button>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-slate-200">
          {state.aiRiskAnalysis?.fuelNextRoundForecastKm ? (
            state.aiRiskAnalysis.fuelNextRoundForecastKm
          ) : brentEmaTrend ? (
            <>
              ផ្អែកលើ Brent (
              {state.brentOil !== null ? `$${state.brentOil.toFixed(2)}` : '--'}) &
              WTI ({state.wtiOil !== null ? `$${state.wtiOil.toFixed(2)}` : '--'}) បម្រែបម្រួល{' '}
              <strong
                className={
                  brentEmaTrend.diffPct >= 0 ? 'text-rose-300' : 'text-emerald-300'
                }
              >
                {brentEmaTrend.diffPct >= 0 ? '+' : ''}
                {brentEmaTrend.diffPct.toFixed(2)}%
              </strong>{' '}
              រួមជាមួយអត្រា USD/KHR (
              {effectiveUsdKhr ? `${effectiveUsdKhr.toLocaleString()} ៛` : '--'}) ➔
              និន្នាការប្រេងជុំបន្ទាប់អាច{' '}
              <strong>
                {brentEmaTrend.bull
                  ? 'មានសម្ពាធឡើងថ្លៃបន្តិច (Bullish EMA)'
                  : 'មាននិន្នាការចុះ ឬថេរ (Bearish/Flat EMA)'}
              </strong>
              ។ ចុច «ព្យាករណ៍ដោយ Gemini AI» ដើម្បីទទួលការវិភាគស៊ីជម្រៅ។
            </>
          ) : (
            'សូមចុច «ព្យាករណ៍ដោយ Gemini AI» បន្ទាប់ពីទាញទិន្នន័យ Brent/WTI និង USD/KHR រួច។'
          )}
        </p>
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. Page 4 Unified Risk, Economic Calendar (UTC+7), Gemini AI & Position Sizing
 * ============================================================================ */
interface RiskAndNewsCenterPanelProps {
  state: MarketState;
  nowMs: number;
  calendarEvents: EconomicCalendarEvent[];
  onUpdateCalendarEvent: (
    id: string,
    field: 'actual' | 'forecast',
    value: string
  ) => void;
  aiLoading: boolean;
  aiError: string | null;
  onRunAiAnalysis: () => void;
  onTogglePreNewsTelegram: (enabled: boolean) => void;
  onSendPreNewsTest: () => void;
  effectiveUsdKhr: number | null;
  taelUsd: number | null;
}

export function RiskAndNewsCenterPanel({
  state,
  nowMs,
  calendarEvents,
  onUpdateCalendarEvent,
  aiLoading,
  aiError,
  onRunAiAnalysis,
  onTogglePreNewsTelegram,
  onSendPreNewsTest,
  effectiveUsdKhr,
  taelUsd,
}: RiskAndNewsCenterPanelProps) {
  const [capitalUsd, setCapitalUsd] = useState<string>('5000');
  const [riskPct, setRiskPct] = useState<string>('1');
  const [stopLossGoldUsd, setStopLossGoldUsd] = useState<string>('15');
  const [stopLossPips, setStopLossPips] = useState<string>('25');

  const holidayStatus = useMemo(() => isCambodiaHolidayOrWeekend(nowMs), [nowMs]);

  const riskCalc = useMemo(() => {
    const cap = parseFloat(capitalUsd);
    const rp = parseFloat(riskPct);
    const slGold = parseFloat(stopLossGoldUsd);
    const slPips = parseFloat(stopLossPips);

    if (!isFinite(cap) || cap <= 0 || !isFinite(rp) || rp <= 0) {
      return null;
    }
    const riskAmountUsd = (cap * rp) / 100;
    const forexLots =
      isFinite(slPips) && slPips > 0 ? riskAmountUsd / (slPips * 10) : 0;
    const goldLots =
      isFinite(slGold) && slGold > 0 ? riskAmountUsd / (slGold * 100) : 0;
    const maxBudgetGoldTael =
      taelUsd && taelUsd > 0 ? (cap * 0.25) / taelUsd : null;
    const riskImpliedTael =
      isFinite(slGold) && slGold > 0
        ? riskAmountUsd / (slGold * 1.20565)
        : null;
    const fxExchangeKhr =
      effectiveUsdKhr && effectiveUsdKhr > 0
        ? Math.round(riskAmountUsd * effectiveUsdKhr)
        : null;

    return {
      riskAmountUsd,
      forexLots,
      goldLots,
      riskImpliedTael,
      maxBudgetGoldTael,
      fxExchangeKhr,
    };
  }, [capitalUsd, riskPct, stopLossGoldUsd, stopLossPips, taelUsd, effectiveUsdKhr]);

  const ai = state.aiRiskAnalysis;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-indigo-500/35 bg-[#101828] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-indigo-500/40 bg-indigo-500/15 text-indigo-300">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                មជ្ឈមណ្ឌលវិភាគ Gemini AI & ពិន្ទុហានិភ័យ (1–10)
              </h3>
              <p className="text-[11px] text-slate-400">
                ប្រៀបធៀប Actual vs Forecast, DXY, US10Y និង ICT/SMC ដើម្បីគ្រប់គ្រងសញ្ញាគ្រប់ទំព័រ
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRunAiAnalysis}
            disabled={aiLoading}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-60"
          >
            {aiLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            វិភាគទីផ្សារដោយ Gemini AI
          </button>
        </div>

        {aiError && (
          <div className="mt-3 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
            {aiError}
          </div>
        )}

        {ai ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3 text-xs leading-relaxed text-slate-200">
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>សង្ខេបវិភាគម៉ាក្រូ (ជាភាសាខ្មែរ)</span>
                <span>
                  វិភាគនៅ៖ {new Date(ai.analyzedAt).toLocaleTimeString()}
                </span>
              </div>
              {ai.summaryKm}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(
                [
                  ['មាស (XAU/USD)', ai.goldSentiment, ai.goldRiskScore],
                  ['ដុល្លារ (USD/DXY)', ai.usdSentiment, ai.usdRiskScore],
                  ['ប្រេង (Brent/WTI)', ai.oilSentiment, ai.oilRiskScore],
                ] as const
              ).map(([title, sent, score]) => {
                const b = sentimentBadge(sent);
                return (
                  <div
                    key={title}
                    className="rounded-xl border border-slate-800 bg-[#0B1220] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-200">
                        {title}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${b.cls}`}
                      >
                        {b.label}
                      </span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>ពិន្ទុហានិភ័យ</span>
                      <span className="font-mono font-bold text-slate-100">
                        {score} / 10
                      </span>
                    </div>
                    <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${riskBarColor(score)}`}
                        style={{width: `${Math.min(100, score * 10)}%`}}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-amber-200">
                  {ai.signalPaused ? (
                    <PauseCircle className="h-4 w-4" />
                  ) : (
                    <PlayCircle className="h-4 w-4 text-emerald-300" />
                  )}
                  ស្ថានភាព AI Signal Pause៖{' '}
                  {ai.signalPaused ? 'កំពុងផ្អាក Entry' : 'អនុញ្ញាត Entry'}
                </div>
                <p className="mt-1 text-slate-300">{ai.pauseReasonKm}</p>
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-emerald-200">
                  <CheckCircle2 className="h-4 w-4" />
                  អនុសាសន៍គ្រប់គ្រងហានិភ័យ
                </div>
                <p className="mt-1 text-slate-300">{ai.actionRecommendationKm}</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-xl border border-dashed border-slate-700 bg-[#0B1220]/70 p-4 text-center text-xs text-slate-400">
            ចុចប៊ូតុង «វិភាគទីផ្សារដោយ Gemini AI» ខាងលើ ដើម្បីប្រៀបធៀប Actual vs Forecast និងទទួលបានពិន្ទុហានិភ័យ (1–10) សម្រាប់មាស ដុល្លារ និងប្រេង។
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-[#101828] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-rose-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-100">
                ប្រតិទិនព័ត៌មានក្រហម USD (ម៉ោងកម្ពុជា UTC+7) & US10Y Yield
              </h3>
              <p className="text-[11px] text-slate-400">
                បញ្ចូលតួលេខ Actual ពេលព័ត៌មានចេញ រួចចុច «វិភាគ AI» ដើម្បីគណនា Sentiment ភ្លាមៗ
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="rounded-lg border border-slate-700 bg-[#0B1220] px-2.5 py-1 font-mono text-xs">
              <span className="text-slate-400">US10Y: </span>
              <span className="font-bold text-sky-300">
                {state.us10yYield !== null ? `${state.us10yYield.toFixed(2)}%` : '--'}
              </span>
              {state.us10yChangePct !== null && (
                <span
                  className={`ml-1 text-[11px] ${
                    state.us10yChangePct >= 0 ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  ({state.us10yChangePct >= 0 ? '+' : ''}
                  {state.us10yChangePct.toFixed(2)}%)
                </span>
              )}
            </div>

            <span
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                holidayStatus.skip
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                  : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-200'
              }`}
            >
              {holidayStatus.reasonKm}
            </span>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/30 bg-sky-950/20 px-3 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-sky-100">
            <Bell className="h-4 w-4 text-sky-400 shrink-0" />
            <span>
              <strong>Pre-News Telegram Bot (មុន 30 នាទី & 15 នាទី)៖</strong>{' '}
              ផ្ញើសាររំលឹកបិទ Order ឬរំកិល SL មក Break-Even (រំលងថ្ងៃចុងសប្ដាហ៍ និងបុណ្យជាតិកម្ពុជាដោយស្វ័យប្រវត្តិ)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1220] px-2.5 py-1 text-[11px] font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={state.preNewsTelegramEnabled}
                onChange={(e) => onTogglePreNewsTelegram(e.target.checked)}
                className="accent-sky-500"
              />
              បើកជូនដំណឹងមុនព័ត៌មាន
            </label>
            <button
              type="button"
              onClick={onSendPreNewsTest}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/20 px-2.5 py-1 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/30"
            >
              <Send className="h-3 w-3" />
              សាកល្បងផ្ញើ
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400">
                <th className="py-2 pr-2 font-semibold">ព្រឹត្តិការណ៍ (USD ក្រហម)</th>
                <th className="py-2 px-2 font-semibold">ម៉ោងកម្ពុជា (UTC+7)</th>
                <th className="py-2 px-2 font-semibold">Previous</th>
                <th className="py-2 px-2 font-semibold">Forecast (ព្យាករណ៍)</th>
                <th className="py-2 pl-2 font-semibold">Actual (ជាក់ស្ដែង)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {calendarEvents.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-900/50">
                  <td className="py-2.5 pr-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-300 border border-rose-500/40">
                        {ev.code}
                      </span>
                      <span className="font-semibold text-slate-200">
                        {ev.titleKm}
                      </span>
                    </div>
                  </td>
                  <td className="py-2.5 px-2 font-mono text-[11px] text-amber-200">
                    {ev.cambodiaTimeLabel}
                  </td>
                  <td className="py-2.5 px-2 font-mono text-slate-400">
                    {ev.previous}
                  </td>
                  <td className="py-2.5 px-2">
                    <input
                      type="text"
                      value={ev.forecast}
                      onChange={(e) =>
                        onUpdateCalendarEvent(ev.id, 'forecast', e.target.value)
                      }
                      className="w-24 rounded-lg border border-slate-700 bg-[#0B1220] px-2 py-1 font-mono text-xs text-slate-200 focus:border-sky-500 focus:outline-none"
                    />
                  </td>
                  <td className="py-2.5 pl-2">
                    <input
                      type="text"
                      placeholder="បញ្ចូល..."
                      value={ev.actual}
                      onChange={(e) =>
                        onUpdateCalendarEvent(ev.id, 'actual', e.target.value)
                      }
                      className="w-24 rounded-lg border border-slate-700 bg-[#0B1220] px-2 py-1 font-mono text-xs text-emerald-300 placeholder:text-slate-600 focus:border-emerald-500 focus:outline-none"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-[#101828] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-100">
              កម្មវិធីគណនាហានិភ័យ និងទំហំជួញដូររួម (Risk 1%–2% Position Sizing)
            </h3>
          </div>
          <div className="flex items-center gap-1.5 text-[11px]">
            {['1', '1.5', '2'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setRiskPct(preset)}
                className={`rounded-md border px-2 py-0.5 font-mono font-bold ${
                  riskPct === preset
                    ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-[#0B1220] text-slate-400'
                }`}
              >
                {preset}%
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">
              ដើមទុនសរុប (USD $)
            </label>
            <input
              type="number"
              min="0"
              value={capitalUsd}
              onChange={(e) => setCapitalUsd(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">
              ហានិភ័យក្នុង ១ Order (%)
            </label>
            <input
              type="number"
              min="0.1"
              max="10"
              step="0.1"
              value={riskPct}
              onChange={(e) => setRiskPct(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">
              SL មាស (XAU $/oz)
            </label>
            <input
              type="number"
              min="1"
              step="0.5"
              value={stopLossGoldUsd}
              onChange={(e) => setStopLossGoldUsd(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-400">
              SL Forex (Pips)
            </label>
            <input
              type="number"
              min="1"
              value={stopLossPips}
              onChange={(e) => setStopLossPips(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-[#0B1220] px-3 py-2 font-mono text-sm text-slate-100"
            />
          </div>
        </div>

        {riskCalc && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-3">
              <div className="text-[11px] text-slate-400">
                ទំហំខាតអតិបរមា ({riskPct}%)
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-rose-300">
                ${riskCalc.riskAmountUsd.toFixed(2)}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {riskCalc.fxExchangeKhr !== null
                  ? `≈ ${riskCalc.fxExchangeKhr.toLocaleString()} ៛`
                  : '--'}
              </div>
            </div>

            <div className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-3">
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <TrendingUp className="h-3.5 w-3.5 text-sky-400" />
                Forex Standard Lot
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-sky-300">
                {riskCalc.forexLots.toFixed(2)} Lots
              </div>
              <div className="text-[11px] text-slate-400">
                SL {stopLossPips} pips ($10/pip)
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-3">
              <div className="flex items-center gap-1 text-[11px] text-slate-400">
                <TrendingDown className="h-3.5 w-3.5 text-amber-400" />
                XAU/USD Lot & មាសក្នុងស្រុក
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-amber-300">
                {riskCalc.goldLots.toFixed(2)} Lots
              </div>
              <div className="text-[11px] font-mono text-slate-300">
                {riskCalc.riskImpliedTael !== null
                  ? `≈ ${riskCalc.riskImpliedTael.toFixed(2)} តម្លឹង (${(
                      riskCalc.riskImpliedTael * 10
                    ).toFixed(1)} ជី)`
                  : '--'}
              </div>
            </div>

            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3">
              <div className="text-[11px] text-slate-400">
                កម្រិតទិញមាសរូបវន្តសុវត្ថិភាព (25% ដើមទុន)
              </div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-300">
                {riskCalc.maxBudgetGoldTael !== null
                  ? `${riskCalc.maxBudgetGoldTael.toFixed(2)} តម្លឹង`
                  : '--'}
              </div>
              <div className="text-[11px] font-mono text-slate-400">
                {riskCalc.maxBudgetGoldTael !== null
                  ? `≈ ${(riskCalc.maxBudgetGoldTael * 10).toFixed(1)} ជី`
                  : 'រង់ចាំតម្លៃមាសផ្ទាល់'}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
