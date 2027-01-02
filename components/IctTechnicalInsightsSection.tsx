'use client';

import React, {useMemo, useState} from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Compass,
  Minus,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {MarketState} from '@/lib/indicators';
import {
  IctInsightsReport,
  MarketBias,
  buildIctInsightsReport,
} from '@/lib/ict-insights';

interface IctTechnicalInsightsSectionProps {
  state: MarketState;
  defaultAsset?: 'gold' | 'forex' | 'fuel';
  allowAssetSwitch?: boolean;
  compact?: boolean;
}

function BiasIndicator({
  bias,
  label,
}: {
  bias: MarketBias;
  label: string;
}) {
  if (bias === 'BULLISH') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
        <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (bias === 'BEARISH') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap shrink-0">
        <TrendingDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap shrink-0">
      <Minus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export default function IctTechnicalInsightsSection({
  state,
  defaultAsset = 'gold',
  allowAssetSwitch = true,
  compact = false,
}: IctTechnicalInsightsSectionProps) {
  const [selectedAsset, setSelectedAsset] = useState<'gold' | 'forex' | 'fuel'>(
    defaultAsset
  );
  const [showGuides, setShowGuides] = useState<boolean>(!compact);
  const [expandedConceptId, setExpandedConceptId] = useState<string | null>(
    null
  );

  const activeAsset = allowAssetSwitch ? selectedAsset : defaultAsset;
  const isEn = state.language === 'en';
  const t = (km: string, en: string) => (isEn ? en : km);

  const report: IctInsightsReport = useMemo(() => {
    if (activeAsset === 'forex') {
      return buildIctInsightsReport({
        assetKey: 'forex',
        assetTitleKm: 'អត្រាប្តូរប្រាក់ USD/KHR',
        assetTitleEn: 'USD/KHR Forex',
        unitLabel: '៛',
        decimals: 2,
        prices: state.interSeries,
        ohlc: state.interOhlc,
      });
    }
    if (activeAsset === 'fuel') {
      return buildIctInsightsReport({
        assetKey: 'fuel',
        assetTitleKm: 'ប្រេងឆៅ Brent',
        assetTitleEn: 'Brent Crude Oil',
        unitLabel: '$/bbl',
        decimals: 2,
        prices: state.brentSeries,
        ohlc: state.brentOhlc,
      });
    }
    return buildIctInsightsReport({
      assetKey: 'gold',
      assetTitleKm: 'មាសអន្តរជាតិ XAU/USD',
      assetTitleEn: 'Gold XAU/USD',
      unitLabel: '$/oz',
      decimals: 2,
      prices: state.goldSeries,
      ohlc: state.goldOhlc,
    });
  }, [
    activeAsset,
    state.brentOhlc,
    state.brentSeries,
    state.goldOhlc,
    state.goldSeries,
    state.interOhlc,
    state.interSeries,
  ]);

  const totalReadings = Math.max(
    1,
    report.bullishCount + report.bearishCount + report.neutralCount
  );
  const bullPct = Math.round((report.bullishCount / totalReadings) * 100);
  const bearPct = Math.round((report.bearishCount / totalReadings) * 100);
  const neutralPct = Math.max(0, 100 - bullPct - bearPct);

  const overallLabel =
    report.overallBias === 'BULLISH'
      ? t('ទិសដៅឡើង (Bullish)', 'Bullish Bias')
      : report.overallBias === 'BEARISH'
        ? t('ទិសដៅចុះ (Bearish)', 'Bearish Bias')
        : t('ដើរក្នុងប្រឡោះ (Neutral)', 'Neutral / Range');

  const overallSurface =
    report.overallBias === 'BULLISH'
      ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/60 dark:bg-emerald-950/20'
      : report.overallBias === 'BEARISH'
        ? 'border-rose-200 dark:border-rose-800/70 bg-rose-50/60 dark:bg-rose-950/20'
        : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60';

  const fmt = (n: number | null | undefined) => {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '--';
    return n.toLocaleString('en-US', {
      minimumFractionDigits: report.decimals,
      maximumFractionDigits: report.decimals,
    });
  };

  return (
    <section
      aria-label={t(
        'ផ្នែកគោលគំនិត ICT និងការវិភាគបច្ចេកទេសទីផ្សារ',
        'ICT Trading Concepts and Technical Market Analysis'
      )}
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Compass
              className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0"
              aria-hidden="true"
            />
            <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 text-balance">
              {t(
                'គោលគំនិតជួញដូរ ICT និងការវិភាគបច្ចេកទេសទីផ្សារ',
                'ICT Trading Concepts & Technical Market Analysis'
              )}
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isEn ? report.assetTitleEn : report.assetTitleKm}
            <span className="mx-1.5" aria-hidden="true">
              ·
            </span>
            <span className="font-mono">{state.timeframe.toUpperCase()}</span>
            <span className="mx-1.5" aria-hidden="true">
              ·
            </span>
            <span>{report.killzoneLabel}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {allowAssetSwitch && (
            <div
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800"
              role="group"
              aria-label={t('ជ្រើសរើសទ្រព្យសកម្ម', 'Select asset')}
            >
              {(
                [
                  {id: 'gold', label: t('មាស XAU', 'Gold XAU')},
                  {id: 'forex', label: t('USD/KHR', 'USD/KHR')},
                  {id: 'fuel', label: t('ប្រេង Brent', 'Brent Oil')},
                ] as const
              ).map((item) => {
                const active = selectedAsset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedAsset(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            aria-expanded={showGuides}
            onClick={() => setShowGuides((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>
              {showGuides
                ? t('លាក់ការពន្យល់ ICT', 'Hide ICT Guide')
                : t('បង្ហាញការពន្យល់ ICT', 'Show ICT Guide')}
            </span>
          </button>
        </div>
      </div>

      {!report.hasData ? (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-6 text-center space-y-1.5">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {t(
              'មិនទាន់មានទិន្នន័យក្រាបគ្រប់គ្រាន់ដើម្បីវិភាគ ICT នៅឡើយទេ',
              'Waiting for live price series to calculate ICT insights'
            )}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t(
              'សូមចុចប៊ូតុងអាប់ដេត ឬរង់ចាំទិន្នន័យផ្ទាល់យ៉ាងហោចណាស់ ៥ ទៀន (OHLC) ដើម្បីគណនា MSS, Liquidity Sweep, FVG និង Order Block។',
              'Refresh the feed or wait until at least 5 live candles arrive to compute MSS, Liquidity Sweep, FVG, and Order Blocks.'
            )}
          </p>
        </div>
      ) : (
        <>
          {/* Overall Bias Summary Strip */}
          <div
            className={`rounded-lg border p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4 ${overallSurface}`}
          >
            <div className="space-y-1 min-w-0">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {t(
                  'សេចក្តីសន្និដ្ឋានរួម (ICT + Technicals)',
                  'Composite Reading (ICT + Technicals)'
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <BiasIndicator bias={report.overallBias} label={overallLabel} />
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  |
                </span>
                <span className="text-sm font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                  {fmt(report.currentPrice)} {report.unitLabel}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {t('EQ 50%:', 'EQ 50%:')}{' '}
                  {fmt(report.equilibrium)}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5 min-w-[240px] md:w-[300px]">
              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                  {t('ឡើង', 'Bullish')} {report.bullishCount}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  {t('ថេរ', 'Neutral')} {report.neutralCount}
                </span>
                <span className="text-rose-700 dark:text-rose-400 font-semibold">
                  {t('ចុះ', 'Bearish')} {report.bearishCount}
                </span>
              </div>
              <div
                className="h-2 w-full rounded-sm overflow-hidden flex bg-slate-200 dark:bg-slate-800"
                role="img"
                aria-label={`${report.bullishCount} bullish, ${report.neutralCount} neutral, ${report.bearishCount} bearish readings`}
              >
                {bullPct > 0 && (
                  <div
                    className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-150"
                    style={{width: `${bullPct}%`}}
                  />
                )}
                {neutralPct > 0 && (
                  <div
                    className="h-full bg-slate-400/60 dark:bg-slate-600 transition-all duration-150"
                    style={{width: `${neutralPct}%`}}
                  />
                )}
                {bearPct > 0 && (
                  <div
                    className="h-full bg-rose-600 dark:bg-rose-500 transition-all duration-150"
                    style={{width: `${bearPct}%`}}
                  />
                )}
              </div>
            </div>
          </div>

          {/* 6 Core ICT Concept Rows (clean hairline grid — no card-in-card borders) */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {t(
                'គោលគំនិត ICT សំខាន់ៗទាំង ៦ (Smart Money Structure)',
                'Core ICT Concepts (Smart Money Structure)'
              )}
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-b border-slate-200 dark:border-slate-800">
              {report.concepts.map((item) => {
                const isOpen = showGuides || expandedConceptId === item.id;
                return (
                  <div
                    key={item.id}
                    className="py-3.5 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30 px-2 -mx-2 rounded-md"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {isEn ? item.conceptEn : item.conceptKm}
                          </span>
                          <span
                            className="text-slate-300 dark:text-slate-700 hidden sm:inline"
                            aria-hidden="true"
                          >
                            ·
                          </span>
                          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                            {item.keyLevelLabel}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {isEn ? item.detailEn : item.detailKm}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <BiasIndicator
                          bias={item.bias}
                          label={isEn ? item.statusEn : item.statusKm}
                        />
                        {!showGuides && (
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={`${isOpen ? 'Hide' : 'Show'} guide for ${item.conceptEn}`}
                            onClick={() =>
                              setExpandedConceptId((prev) =>
                                prev === item.id ? null : item.id
                              )
                            }
                            className="p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            {isOpen ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {isOpen && (
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed max-w-4xl">
                        {isEn ? item.guideEn : item.guideKm}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Technical Indicator Readings Table */}
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {t(
                'សូចនាករវិភាគបច្ចេកទេស (Technical Indicators)',
                'Technical Indicator Readings'
              )}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4 font-medium">
                      {t('សូចនាករ', 'Indicator')}
                    </th>
                    <th className="py-2 px-4 font-medium text-right">
                      {t('តម្លៃបច្ចុប្បន្ន', 'Current Reading')}
                    </th>
                    <th className="py-2 pl-4 font-medium text-right">
                      {t('សញ្ញា', 'Bias')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {report.indicators.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {row.name}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {row.valueLabel}
                      </td>
                      <td className="py-2.5 pl-4 text-right">
                        <div className="inline-flex justify-end">
                          <BiasIndicator
                            bias={row.bias}
                            label={isEn ? row.signalEn : row.signalKm}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Liquidity Reference Row (PDH / PDL / EQH / EQL) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div className="space-y-0.5">
              <div className="text-slate-500 dark:text-slate-400">
                {t('កំពូលថ្ងៃមុន (PDH)', 'Previous High (PDH)')}
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {fmt(report.pdh)} {report.unitLabel}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-slate-500 dark:text-slate-400">
                {t('បាតថ្ងៃមុន (PDL)', 'Previous Low (PDL)')}
              </div>
              <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                {fmt(report.pdl)} {report.unitLabel}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-slate-500 dark:text-slate-400">
                {t('កំពូលស្មើ (EQH / BSL)', 'Equal Highs (BSL)')}
              </div>
              <div className="font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-400">
                {report.eqh !== null ? `${fmt(report.eqh)} ${report.unitLabel}` : '—'}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-slate-500 dark:text-slate-400">
                {t('បាតស្មើ (EQL / SSL)', 'Equal Lows (SSL)')}
              </div>
              <div className="font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                {report.eql !== null ? `${fmt(report.eql)} ${report.unitLabel}` : '—'}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
