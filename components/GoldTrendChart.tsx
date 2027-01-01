'use client';

import React, {useCallback, useEffect, useId, useMemo, useState} from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import {
  Coins,
  Loader2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {motion} from 'motion/react';

export type GoldChartInterval = '1w' | '1m' | '3m';
export type GoldSeriesView = 'both' | 'oz' | 'tael' | 'chi';

interface HistoryApiPoint {
  ts: number;
  dateKey: string;
  label: string;
  goldOz: number | null;
  usdKhr: number | null;
  dxy: number | null;
}

interface HistoryApiResponse {
  ok: boolean;
  range: string;
  sources?: {gold?: string; usdKhr?: string};
  counts?: {total?: number; gold?: number};
  fetchedAt?: string;
  points: HistoryApiPoint[];
}

interface ChartDatum {
  dateKey: string;
  label: string;
  goldOz: number | null;
  goldTael: number | null;
  goldChi: number | null;
  usdKhr: number | null;
  taelKhr: number | null;
}

interface SeriesSummary {
  start: number;
  latest: number;
  high: number;
  low: number;
  avg: number;
  diff: number;
  pct: number;
}

const OZ_TO_TAEL = 37.5 / 31.1034768;

const INTERVAL_OPTIONS: Array<{
  id: GoldChartInterval;
  labelKm: string;
  subLabel: string;
}> = [
  {id: '1w', labelKm: 'ប្រចាំសប្តាហ៍', subLabel: '7 ថ្ងៃ'},
  {id: '1m', labelKm: 'ប្រចាំខែ', subLabel: '30 ថ្ងៃ'},
  {id: '3m', labelKm: '3 ខែ', subLabel: '90 ថ្ងៃ'},
];

const VIEW_OPTIONS: Array<{id: GoldSeriesView; label: string}> = [
  {id: 'both', label: 'អន្តរជាតិ & ក្នុងស្រុក'},
  {id: 'oz', label: 'អន្តរជាតិ ($/oz)'},
  {id: 'tael', label: 'តម្លឹង ($/តម្លឹង)'},
  {id: 'chi', label: 'ជី ($/ជី)'},
];

function fmtUsd(v: number, digits = 2): string {
  return `$${v.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function computeSummary(values: Array<number | null>): SeriesSummary | null {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return null;
  const start = valid[0];
  const latest = valid[valid.length - 1];
  const high = Math.max(...valid);
  const low = Math.min(...valid);
  const avg = valid.reduce((acc, cur) => acc + cur, 0) / valid.length;
  const diff = latest - start;
  const pct = start > 0 ? (diff / start) * 100 : 0;
  return {start, latest, high, low, avg, diff, pct};
}

function GoldTooltip({
  active,
  payload,
  view,
}: {
  active?: boolean;
  payload?: Array<{payload?: ChartDatum}>;
  view: GoldSeriesView;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0]?.payload;
  if (!d) return null;

  return (
    <div className="rounded-xl border border-slate-700/90 bg-[#0B1726]/95 px-3.5 py-2.5 text-xs text-slate-100 shadow-2xl backdrop-blur">
      <div className="mb-1.5 font-mono text-[11px] font-semibold text-slate-300 border-b border-white/10 pb-1">
        {d.dateKey} (ICT)
      </div>
      <div className="space-y-1">
        {(view === 'both' || view === 'oz') && d.goldOz !== null && (
          <div className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-1.5 text-amber-300">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              អន្តរជាតិ (oz)
            </span>
            <span className="font-mono font-bold tabular-nums">{fmtUsd(d.goldOz)}</span>
          </div>
        )}
        {(view === 'both' || view === 'tael') && d.goldTael !== null && (
          <div className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-1.5 text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              ក្នុងស្រុក (តម្លឹង)
            </span>
            <span className="font-mono font-bold tabular-nums">{fmtUsd(d.goldTael)}</span>
          </div>
        )}
        {view === 'chi' && d.goldChi !== null && (
          <div className="flex items-center justify-between gap-5">
            <span className="flex items-center gap-1.5 text-sky-300">
              <span className="h-2 w-2 rounded-full bg-sky-400" />
              ក្នុងស្រុក (ជី)
            </span>
            <span className="font-mono font-bold tabular-nums">{fmtUsd(d.goldChi)}</span>
          </div>
        )}
        {view !== 'chi' && d.goldChi !== null && (
          <div className="flex items-center justify-between gap-5 text-[11px] text-slate-400">
            <span>≈ 1 ជី</span>
            <span className="font-mono tabular-nums">{fmtUsd(d.goldChi)}</span>
          </div>
        )}
        {d.taelKhr !== null && (
          <div className="flex items-center justify-between gap-5 pt-1 border-t border-white/10 text-[11px] text-slate-300">
            <span>≈ តម្លឹងជាប្រាក់រៀល</span>
            <span className="font-mono tabular-nums">
              {Math.round(d.taelKhr).toLocaleString('en-US')} ៛
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export interface GoldTrendChartProps {
  defaultInterval?: GoldChartInterval;
  defaultView?: GoldSeriesView;
  goldPremiumPerTael?: number;
  usdKhrOverride?: number | null;
}

export default function GoldTrendChart({
  defaultInterval = '1w',
  defaultView = 'both',
  goldPremiumPerTael = 0,
  usdKhrOverride = null,
}: GoldTrendChartProps) {
  const gradId = useId().replace(/:/g, '');
  const [interval, setInterval] = useState<GoldChartInterval>(defaultInterval);
  const [view, setView] = useState<GoldSeriesView>(defaultView);
  const [premiumOverride, setPremiumOverride] = useState<number | null>(null);
  const premium = premiumOverride ?? goldPremiumPerTael;

  const [respData, setRespData] = useState<HistoryApiResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (target: GoldChartInterval) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/history?range=${target}`, {
        cache: 'no-store',
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as HistoryApiResponse;
      if (!json?.ok || !Array.isArray(json.points)) {
        throw new Error('ទិន្នន័យមិនត្រឹមត្រូវ');
      }
      setRespData(json);
    } catch {
      setError('មិនអាចទាញទិន្នន័យក្រាបមាសបានទេ សូមសាកល្បងម្ដងទៀត។');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/history?range=${interval}`, {cache: 'no-store'})
      .then(async (resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return (await resp.json()) as HistoryApiResponse;
      })
      .then((json) => {
        if (cancelled) return;
        if (!json?.ok || !Array.isArray(json.points)) {
          throw new Error('ទិន្នន័យមិនត្រឹមត្រូវ');
        }
        setRespData(json);
        setError(null);
      })
      .catch(() => {
        if (cancelled) return;
        setError('មិនអាចទាញទិន្នន័យក្រាបមាសបានទេ សូមសាកល្បងម្ដងទៀត។');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [interval]);

  const chartData = useMemo<ChartDatum[]>(() => {
    if (!respData?.points) return [];
    return respData.points
      .filter((p) => typeof p.goldOz === 'number' && Number.isFinite(p.goldOz))
      .map((p) => {
        const oz = p.goldOz as number;
        const tael = Number((oz * OZ_TO_TAEL + premium).toFixed(2));
        const chi = Number((tael / 10).toFixed(2));
        const fx =
          typeof usdKhrOverride === 'number' && usdKhrOverride > 0
            ? usdKhrOverride
            : p.usdKhr;
        const taelKhr = typeof fx === 'number' && fx > 0 ? tael * fx : null;
        return {
          dateKey: p.dateKey,
          label: p.label,
          goldOz: oz,
          goldTael: tael,
          goldChi: chi,
          usdKhr: p.usdKhr,
          taelKhr,
        };
      });
  }, [respData, premium, usdKhrOverride]);

  const activeSummary = useMemo<SeriesSummary | null>(() => {
    if (view === 'tael') return computeSummary(chartData.map((d) => d.goldTael));
    if (view === 'chi') return computeSummary(chartData.map((d) => d.goldChi));
    return computeSummary(chartData.map((d) => d.goldOz));
  }, [chartData, view]);

  const taelSummary = useMemo<SeriesSummary | null>(
    () => computeSummary(chartData.map((d) => d.goldTael)),
    [chartData]
  );

  const isUp = (activeSummary?.diff ?? 0) >= 0;
  const activeUnitLabel =
    view === 'tael' ? '$/តម្លឹង' : view === 'chi' ? '$/ជី' : '$/oz';

  return (
    <motion.section
      initial={{opacity: 0, y: 8}}
      animate={{opacity: 1, y: 0}}
      transition={{duration: 0.28}}
      className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Coins className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
              ក្រាបនិន្នាការតម្លៃមាសអន្តរជាតិ និងក្នុងស្រុក
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              ប្រៀបធៀប XAU/USD ($/oz) និងមាសខ្មែរ ($/តម្លឹង · $/ជី) · ទិន្នន័យផ្ទាល់{' '}
              {respData?.sources?.gold || 'Yahoo Finance GC=F'}
            </p>
          </div>
        </div>

        {/* Interval Switcher + Refresh */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            {INTERVAL_OPTIONS.map((opt) => {
              const active = interval === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    if (opt.id !== interval) {
                      setLoading(true);
                      setError(null);
                      setInterval(opt.id);
                    }
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-[#0D253F] text-white shadow-sm dark:bg-amber-500 dark:text-slate-950'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {opt.labelKm}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void loadData(interval)}
            disabled={loading}
            aria-label="ផ្ទុកក្រាបឡើងវិញ"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* View & Local Premium Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          {VIEW_OPTIONS.map((opt) => {
            const active = view === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setView(opt.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium border transition-colors ${
                  active
                    ? 'border-amber-500/60 bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>ថ្លៃឈ្នួល/គម្លាតក្នុងស្រុក:</span>
          <input
            type="number"
            min={-50}
            max={200}
            step={5}
            value={premium}
            onChange={(e) => {
              const v = Number(e.target.value);
              setPremiumOverride(Number.isFinite(v) ? v : 0);
            }}
            className="w-16 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 text-right font-mono text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-amber-500"
          />
          <span className="font-mono">$/តម្លឹង</span>
        </label>
      </div>

      {/* Period Summary Strip */}
      {activeSummary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              តម្លៃចុងក្រោយ ({activeUnitLabel})
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {fmtUsd(activeSummary.latest)}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              បម្រែបម្រួល ({INTERVAL_OPTIONS.find((o) => o.id === interval)?.subLabel})
            </div>
            <div
              className={`mt-0.5 flex items-center gap-1 font-mono text-sm font-bold tabular-nums ${
                isUp ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {isUp ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
              <span>
                {isUp ? '+' : ''}
                {activeSummary.pct.toFixed(2)}%
              </span>
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              ខ្ពស់ / ទាបបំផុត
            </div>
            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-slate-800 dark:text-slate-200">
              {fmtUsd(activeSummary.high, 0)} / {fmtUsd(activeSummary.low, 0)}
            </div>
          </div>
          <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 px-3 py-2">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
              មាសខ្មែរចុងក្រោយ (1 តម្លឹង)
            </div>
            <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-emerald-800 dark:text-emerald-300">
              {taelSummary ? fmtUsd(taelSummary.latest) : '--'}
            </div>
          </div>
        </div>
      )}

      {/* Chart Area */}
      <div className="relative h-72 sm:h-80 w-full">
        {loading && chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
            <span>កំពុងទាញទិន្នន័យនិន្នាការមាស...</span>
          </div>
        ) : error && chartData.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
            <button
              type="button"
              onClick={() => void loadData(interval)}
              className="rounded-lg bg-slate-900 dark:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white dark:text-slate-950"
            >
              សាកល្បងម្ដងទៀត
            </button>
          </div>
        ) : chartData.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-500 dark:text-slate-400">
            មិនទាន់មានទិន្នន័យប្រវត្តិមាសសម្រាប់ចន្លោះពេលនេះទេ។
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartData}
              margin={{top: 8, right: view === 'both' ? 12 : 8, left: 0, bottom: 0}}
            >
              <defs>
                <linearGradient id={`goldArea-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="#F59E0B" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.2} />
              <XAxis
                dataKey="label"
                tick={{fontSize: 11, fill: '#64748B'}}
                tickLine={false}
                axisLine={false}
                minTickGap={28}
              />
              <YAxis
                yAxisId="left"
                domain={['auto', 'auto']}
                tick={{fontSize: 11, fill: '#64748B'}}
                tickLine={false}
                axisLine={false}
                width={58}
                tickFormatter={(val: number) => `$${Math.round(val).toLocaleString('en-US')}`}
              />
              {view === 'both' && (
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={['auto', 'auto']}
                  tick={{fontSize: 11, fill: '#059669'}}
                  tickLine={false}
                  axisLine={false}
                  width={60}
                  tickFormatter={(val: number) => `$${Math.round(val).toLocaleString('en-US')}`}
                />
              )}
              <Tooltip content={<GoldTooltip view={view} />} />
              {activeSummary && (
                <ReferenceLine
                  yAxisId="left"
                  y={activeSummary.avg}
                  stroke="#94A3B8"
                  strokeDasharray="4 4"
                  strokeOpacity={0.65}
                />
              )}
              {(view === 'both' || view === 'oz') && (
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="goldOz"
                  name="អន្តរជាតិ ($/oz)"
                  stroke="#D97706"
                  strokeWidth={2.2}
                  fill={`url(#goldArea-${gradId})`}
                  dot={false}
                  activeDot={{r: 4, fill: '#F59E0B', stroke: '#fff', strokeWidth: 1.5}}
                  connectNulls
                />
              )}
              {view === 'both' && (
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="goldTael"
                  name="ក្នុងស្រុក ($/តម្លឹង)"
                  stroke="#059669"
                  strokeWidth={2}
                  strokeDasharray="5 3"
                  dot={false}
                  activeDot={{r: 4, fill: '#10B981', stroke: '#fff', strokeWidth: 1.5}}
                  connectNulls
                />
              )}
              {view === 'tael' && (
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="goldTael"
                  name="ក្នុងស្រុក ($/តម្លឹង)"
                  stroke="#059669"
                  strokeWidth={2.2}
                  fill={`url(#goldArea-${gradId})`}
                  dot={false}
                  activeDot={{r: 4, fill: '#10B981', stroke: '#fff', strokeWidth: 1.5}}
                  connectNulls
                />
              )}
              {view === 'chi' && (
                <Area
                  yAxisId="left"
                  type="monotone"
                  dataKey="goldChi"
                  name="ក្នុងស្រុក ($/ជី)"
                  stroke="#0284C7"
                  strokeWidth={2.2}
                  fill={`url(#goldArea-${gradId})`}
                  dot={false}
                  activeDot={{r: 4, fill: '#0EA5E9', stroke: '#fff', strokeWidth: 1.5}}
                  connectNulls
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Legend Footer */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          {(view === 'both' || view === 'oz') && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              មាសអន្តរជាតិ ($/oz)
            </span>
          )}
          {(view === 'both' || view === 'tael') && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
              មាសក្នុងស្រុក ($/តម្លឹង)
            </span>
          )}
          {view === 'chi' && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-500" />
              មាសក្នុងស្រុក ($/ជី)
            </span>
          )}
        </div>
        <span className="font-mono">
          រូបមន្តខ្មែរ៖ 1 តម្លឹង = 37.5g (≈ 1.2057 oz) · 1 តម្លឹង = 10 ជី
        </span>
      </div>
    </motion.section>
  );
}
