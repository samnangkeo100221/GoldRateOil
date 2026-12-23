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
  Brush,
} from 'recharts';
import {
  ArrowLeftRight,
  CalendarRange,
  Coins,
  Loader2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

type HistoryRange = '1w' | '1m' | '3m' | '6m' | '1y' | '5y';
type ChartMode = 'gold' | 'forex' | 'compare';

interface HistoryPoint {
  ts: number;
  dateKey: string;
  label: string;
  goldOz: number | null;
  usdKhr: number | null;
  dxy: number | null;
}

interface HistoryApiResponse {
  ok: boolean;
  range: HistoryRange;
  sources: {gold: string; usdKhr: string; dxy: string};
  counts: {total: number; gold: number; usdKhr: number; dxy: number};
  fetchedAt: string;
  points: HistoryPoint[];
}

interface HistoricalPriceChartProps {
  defaultMode?: ChartMode;
  goldPremiumPerTael?: number;
}

const RANGE_OPTIONS: Array<{id: HistoryRange; label: string}> = [
  {id: '1w', label: '1W'},
  {id: '1m', label: '1M'},
  {id: '3m', label: '3M'},
  {id: '6m', label: '6M'},
  {id: '1y', label: '1Y'},
  {id: '5y', label: '5Y'},
];

const OZ_TO_TAEL = 37.5 / 31.1035;

interface EnrichedDatum {
  dateKey: string;
  label: string;
  goldVal: number | null;
  goldOz: number | null;
  goldTael: number | null;
  usdKhr: number | null;
  dxy: number | null;
}

interface SeriesStats {
  start: number;
  latest: number;
  high: number;
  low: number;
  avg: number;
  diff: number;
  pct: number;
}

function computeStats(vals: Array<number | null>): SeriesStats | null {
  const valid = vals.filter((v): v is number => typeof v === 'number' && isFinite(v));
  if (valid.length === 0) return null;
  const start = valid[0];
  const latest = valid[valid.length - 1];
  const high = Math.max(...valid);
  const low = Math.min(...valid);
  const avg = valid.reduce((a, b) => a + b, 0) / valid.length;
  const diff = latest - start;
  const pct = start > 0 ? (diff / start) * 100 : 0;
  return {start, latest, high, low, avg, diff, pct};
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{payload?: EnrichedDatum}>;
  mode: ChartMode;
  goldUnit: 'oz' | 'tael';
  showDxy: boolean;
}

function HistoryTooltip({
  active,
  payload,
  mode,
  goldUnit,
  showDxy,
}: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0]?.payload;
  if (!d) return null;

  return (
    <div className="rounded-xl border border-slate-700 bg-[#0B1220]/95 px-3 py-2.5 text-xs shadow-xl backdrop-blur">
      <div className="mb-1.5 font-mono text-[11px] font-semibold text-slate-300">
        {d.dateKey}
      </div>
      {(mode === 'gold' || mode === 'compare') && d.goldOz !== null && (
        <div className="space-y-0.5">
          <div className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-amber-300">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              មាស ({goldUnit === 'tael' ? 'តម្លឹង' : 'oz'})
            </span>
            <span className="font-mono font-bold text-slate-100">
              ${(goldUnit === 'tael' ? d.goldTael ?? 0 : d.goldOz).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>
          {goldUnit === 'oz' && d.goldTael !== null && (
            <div className="flex items-center justify-between gap-4 text-[10px] text-slate-400">
              <span>≈ តម្លឹងខ្មែរ</span>
              <span className="font-mono">
                ${d.goldTael.toLocaleString('en-US', {maximumFractionDigits: 2})}
              </span>
            </div>
          )}
        </div>
      )}
      {(mode === 'forex' || mode === 'compare') && d.usdKhr !== null && (
        <div className="mt-1 flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-400" />
            USD/KHR
          </span>
          <span className="font-mono font-bold text-slate-100">
            {d.usdKhr.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            ៛
          </span>
        </div>
      )}
      {mode === 'forex' && showDxy && d.dxy !== null && (
        <div className="mt-1 flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-sky-300">
            <span className="h-2 w-2 rounded-full bg-sky-400" />
            DXY Index
          </span>
          <span className="font-mono font-bold text-slate-100">
            {d.dxy.toFixed(2)}
          </span>
        </div>
      )}
    </div>
  );
}

export default function HistoricalPriceChart({
  defaultMode = 'compare',
  goldPremiumPerTael = 0,
}: HistoricalPriceChartProps) {
  const gradGoldId = useId().replace(/:/g, '');
  const gradFxId = useId().replace(/:/g, '');

  const [mode, setMode] = useState<ChartMode>(defaultMode);
  const [range, setRange] = useState<HistoryRange>('3m');
  const [goldUnit, setGoldUnit] = useState<'oz' | 'tael'>('oz');
  const [showDxy, setShowDxy] = useState(false);

  const [data, setData] = useState<HistoryApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = useCallback(async (targetRange: HistoryRange) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await fetch(`/api/history?range=${targetRange}`, {
        cache: 'no-store',
      });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const json = (await resp.json()) as HistoryApiResponse;
      if (!json.ok) throw new Error('Invalid response');
      setData(json);
    } catch {
      setError('មិនអាចទាញទិន្នន័យប្រវត្តិតម្លៃបានទេ សូមសាកល្បងម្ដងទៀត។');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(`/api/history?range=${range}`, {
          cache: 'no-store',
        });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const json = (await resp.json()) as HistoryApiResponse;
        if (!json.ok) throw new Error('Invalid response');
        if (!cancelled) {
          setData(json);
          setError(null);
        }
      } catch {
        if (!cancelled) {
          setError('មិនអាចទាញទិន្នន័យប្រវត្តិតម្លៃបានទេ សូមសាកល្បងម្ដងទៀត។');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [range]);

  const enrichedData = useMemo<EnrichedDatum[]>(() => {
    if (!data?.points) return [];
    return data.points.map((p) => {
      const goldTael =
        p.goldOz !== null
          ? Number((p.goldOz * OZ_TO_TAEL + goldPremiumPerTael).toFixed(2))
          : null;
      const goldVal = goldUnit === 'tael' ? goldTael : p.goldOz;
      return {
        dateKey: p.dateKey,
        label: p.label,
        goldVal,
        goldOz: p.goldOz,
        goldTael,
        usdKhr: p.usdKhr,
        dxy: p.dxy,
      };
    });
  }, [data, goldUnit, goldPremiumPerTael]);

  const goldStats = useMemo(
    () => computeStats(enrichedData.map((d) => d.goldVal)),
    [enrichedData]
  );
  const fxStats = useMemo(
    () => computeStats(enrichedData.map((d) => d.usdKhr)),
    [enrichedData]
  );

  const activeStats = mode === 'forex' ? fxStats : goldStats;
  const activeUnitPrefix = mode === 'forex' ? '' : '$';
  const activeUnitSuffix = mode === 'forex' ? ' ៛' : goldUnit === 'tael' ? ' /តម្លឹង' : ' /oz';

  const hasChartData =
    enrichedData.length > 0 &&
    ((mode === 'gold' && goldStats !== null) ||
      (mode === 'forex' && fxStats !== null) ||
      (mode === 'compare' && (goldStats !== null || fxStats !== null)));

  return (
    <div className="rounded-2xl border border-slate-800 bg-[#101828] p-4 sm:p-5 space-y-4">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm sm:text-base font-bold text-slate-100">
              ក្រាហ្វិកប្រវត្តិតម្លៃមាស & អត្រាប្តូរប្រាក់ (Recharts Historical)
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            ទិន្នន័យពិតពី Yahoo Finance (COMEX Gold `GC=F` · `USD/KHR` · `DXY`) — អូសរបារខាងក្រោមដើម្បីពង្រីកមើលចន្លោះថ្ងៃ
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchHistory(range)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1220] px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          ទាញថ្មី
        </button>
      </div>

      {/* Mode & Timeframe Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex flex-wrap rounded-xl border border-slate-700 bg-[#0B1220] p-1 text-[11px] gap-0.5">
          <button
            type="button"
            onClick={() => setMode('gold')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
              mode === 'gold'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Coins className="h-3.5 w-3.5" />
            មាស (XAU)
          </button>
          <button
            type="button"
            onClick={() => setMode('forex')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
              mode === 'forex'
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            អត្រា (USD/KHR)
          </button>
          <button
            type="button"
            onClick={() => setMode('compare')}
            className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
              mode === 'compare'
                ? 'bg-indigo-500/25 text-indigo-200 border border-indigo-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            ប្រៀបធៀបទាំងពីរ
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(mode === 'gold' || mode === 'compare') && (
            <div className="inline-flex rounded-lg border border-slate-700 bg-[#0B1220] p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setGoldUnit('oz')}
                className={`rounded-md px-2 py-1 font-semibold ${
                  goldUnit === 'oz' ? 'bg-amber-500/25 text-amber-200' : 'text-slate-400'
                }`}
              >
                $/oz
              </button>
              <button
                type="button"
                onClick={() => setGoldUnit('tael')}
                className={`rounded-md px-2 py-1 font-semibold ${
                  goldUnit === 'tael' ? 'bg-amber-500/25 text-amber-200' : 'text-slate-400'
                }`}
              >
                $/តម្លឹង
              </button>
            </div>
          )}

          {mode === 'forex' && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1220] px-2.5 py-1 text-[11px] font-medium text-slate-300">
              <input
                type="checkbox"
                checked={showDxy}
                onChange={(e) => setShowDxy(e.target.checked)}
                className="accent-sky-400"
              />
              បង្ហាញ DXY
            </label>
          )}

          <div className="inline-flex rounded-lg border border-slate-700 bg-[#0B1220] p-0.5 text-[11px]">
            {RANGE_OPTIONS.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`rounded-md px-2.5 py-1 font-mono font-semibold transition ${
                  range === r.id
                    ? 'bg-sky-500/25 text-sky-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Period Summary Stats */}
      {mode === 'compare' ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-[#0B1220] px-3.5 py-2.5">
            <div>
              <div className="text-[11px] text-amber-300/90">
                មាស ({goldUnit === 'tael' ? '$/តម្លឹង' : '$/oz'}) · រយៈពេល {range.toUpperCase()}
              </div>
              <div className="font-mono text-sm font-bold text-slate-100">
                {goldStats
                  ? `$${goldStats.latest.toLocaleString('en-US', {maximumFractionDigits: 2})}`
                  : '--'}
              </div>
            </div>
            {goldStats && (
              <div className="text-right font-mono text-[11px]">
                <div
                  className={`inline-flex items-center gap-0.5 font-bold ${
                    goldStats.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {goldStats.diff >= 0 ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  {goldStats.diff >= 0 ? '+' : ''}
                  {goldStats.pct.toFixed(2)}%
                </div>
                <div className="text-[10px] text-slate-400">
                  H ${goldStats.high.toLocaleString('en-US', {maximumFractionDigits: 0})} / L $
                  {goldStats.low.toLocaleString('en-US', {maximumFractionDigits: 0})}
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-[#0B1220] px-3.5 py-2.5">
            <div>
              <div className="text-[11px] text-emerald-300/90">
                អត្រា USD/KHR · រយៈពេល {range.toUpperCase()}
              </div>
              <div className="font-mono text-sm font-bold text-slate-100">
                {fxStats
                  ? `${fxStats.latest.toLocaleString('en-US', {maximumFractionDigits: 2})} ៛`
                  : '--'}
              </div>
            </div>
            {fxStats && (
              <div className="text-right font-mono text-[11px]">
                <div
                  className={`inline-flex items-center gap-0.5 font-bold ${
                    fxStats.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {fxStats.diff >= 0 ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  {fxStats.diff >= 0 ? '+' : ''}
                  {fxStats.pct.toFixed(2)}%
                </div>
                <div className="text-[10px] text-slate-400">
                  H {fxStats.high.toLocaleString('en-US', {maximumFractionDigits: 0})}៛ / L{' '}
                  {fxStats.low.toLocaleString('en-US', {maximumFractionDigits: 0})}៛
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        activeStats && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-800 bg-[#0B1220] px-3 py-2">
              <div className="text-[10px] text-slate-400">តម្លៃដើម ({range.toUpperCase()})</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-slate-200">
                {activeUnitPrefix}
                {activeStats.start.toLocaleString('en-US', {maximumFractionDigits: 2})}
                {activeUnitSuffix}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B1220] px-3 py-2">
              <div className="text-[10px] text-slate-400">ខ្ពស់បំផុត (High)</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                {activeUnitPrefix}
                {activeStats.high.toLocaleString('en-US', {maximumFractionDigits: 2})}
                {activeUnitSuffix}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B1220] px-3 py-2">
              <div className="text-[10px] text-slate-400">ទាបបំផុត (Low)</div>
              <div className="mt-0.5 font-mono text-sm font-bold text-rose-300">
                {activeUnitPrefix}
                {activeStats.low.toLocaleString('en-US', {maximumFractionDigits: 2})}
                {activeUnitSuffix}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-[#0B1220] px-3 py-2">
              <div className="text-[10px] text-slate-400">បម្រែបម្រួលសរុប</div>
              <div
                className={`mt-0.5 font-mono text-sm font-bold ${
                  activeStats.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {activeStats.diff >= 0 ? '+' : ''}
                {activeStats.pct.toFixed(2)}% ({activeStats.diff >= 0 ? '+' : ''}
                {activeUnitPrefix}
                {activeStats.diff.toLocaleString('en-US', {maximumFractionDigits: 2})})
              </div>
            </div>
          </div>
        )
      )}

      {/* Recharts Canvas */}
      <div className="h-[310px] w-full rounded-xl border border-slate-800/80 bg-[#0B1220] p-2 sm:p-3">
        {loading && !data ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
            កំពុងទាញយកទិន្នន័យប្រវត្តិផ្ទាល់ពីទីផ្សារ...
          </div>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-rose-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchHistory(range)}
              className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1 font-semibold hover:bg-rose-500/25"
            >
              សាកល្បងម្ដងទៀត
            </button>
          </div>
        ) : !hasChartData ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500">
            មិនមានទិន្នន័យប្រវត្តិសម្រាប់ចន្លោះពេលនេះទេ។
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={enrichedData}
              margin={{top: 10, right: 12, left: 4, bottom: 4}}
            >
              <defs>
                <linearGradient id={gradGoldId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.32} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id={gradFxId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                </linearGradient>
              </defs>

              <CartesianGrid
                strokeDasharray="3 3"
                stroke="#1e293b"
                vertical={false}
              />

              <XAxis
                dataKey="label"
                tick={{fill: '#94a3b8', fontSize: 10}}
                tickLine={false}
                axisLine={{stroke: '#334155'}}
                minTickGap={26}
              />

              {(mode === 'gold' || mode === 'compare') && (
                <YAxis
                  yAxisId="gold"
                  orientation="left"
                  domain={['auto', 'auto']}
                  tick={{fill: '#fbbf24', fontSize: 10}}
                  tickLine={false}
                  axisLine={false}
                  width={56}
                  tickFormatter={(v: number) => `$${Math.round(v).toLocaleString()}`}
                />
              )}

              {(mode === 'forex' || mode === 'compare') && (
                <YAxis
                  yAxisId="fx"
                  orientation={mode === 'compare' ? 'right' : 'left'}
                  domain={['auto', 'auto']}
                  tick={{fill: '#34d399', fontSize: 10}}
                  tickLine={false}
                  axisLine={false}
                  width={58}
                  tickFormatter={(v: number) => `${Math.round(v).toLocaleString()}៛`}
                />
              )}

              {mode === 'forex' && showDxy && (
                <YAxis
                  yAxisId="dxy"
                  orientation="right"
                  domain={['auto', 'auto']}
                  tick={{fill: '#38bdf8', fontSize: 10}}
                  tickLine={false}
                  axisLine={false}
                  width={42}
                  tickFormatter={(v: number) => v.toFixed(1)}
                />
              )}

              <Tooltip
                content={
                  <HistoryTooltip
                    mode={mode}
                    goldUnit={goldUnit}
                    showDxy={showDxy}
                  />
                }
              />

              {mode === 'gold' && goldStats && (
                <ReferenceLine
                  yAxisId="gold"
                  y={goldStats.avg}
                  stroke="#fbbf24"
                  strokeDasharray="4 4"
                  strokeOpacity={0.55}
                />
              )}

              {mode === 'forex' && fxStats && (
                <ReferenceLine
                  yAxisId="fx"
                  y={fxStats.avg}
                  stroke="#34d399"
                  strokeDasharray="4 4"
                  strokeOpacity={0.55}
                />
              )}

              {(mode === 'gold' || mode === 'compare') && (
                <Area
                  yAxisId="gold"
                  type="monotone"
                  dataKey="goldVal"
                  name={goldUnit === 'tael' ? 'Gold ($/តម្លឹង)' : 'Gold ($/oz)'}
                  stroke="#f59e0b"
                  strokeWidth={2}
                  fill={`url(#${gradGoldId})`}
                  connectNulls
                  dot={false}
                  activeDot={{r: 4, fill: '#fbbf24', stroke: '#0B1220', strokeWidth: 1.5}}
                />
              )}

              {mode === 'forex' && (
                <Area
                  yAxisId="fx"
                  type="monotone"
                  dataKey="usdKhr"
                  name="USD/KHR"
                  stroke="#10b981"
                  strokeWidth={2}
                  fill={`url(#${gradFxId})`}
                  connectNulls
                  dot={false}
                  activeDot={{r: 4, fill: '#34d399', stroke: '#0B1220', strokeWidth: 1.5}}
                />
              )}

              {mode === 'compare' && (
                <Line
                  yAxisId="fx"
                  type="monotone"
                  dataKey="usdKhr"
                  name="USD/KHR"
                  stroke="#10b981"
                  strokeWidth={2}
                  connectNulls
                  dot={false}
                  activeDot={{r: 4, fill: '#34d399', stroke: '#0B1220', strokeWidth: 1.5}}
                />
              )}

              {mode === 'forex' && showDxy && (
                <Line
                  yAxisId="dxy"
                  type="monotone"
                  dataKey="dxy"
                  name="DXY"
                  stroke="#38bdf8"
                  strokeWidth={1.75}
                  strokeDasharray="4 2"
                  connectNulls
                  dot={false}
                />
              )}

              <Brush
                dataKey="label"
                height={20}
                stroke="#334155"
                fill="#0f172a"
                travellerWidth={8}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Footer Source Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
        <div className="flex flex-wrap items-center gap-3">
          {(mode === 'gold' || mode === 'compare') && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-amber-400" />
              មាស ({data?.sources.gold || 'GC=F'})
            </span>
          )}
          {(mode === 'forex' || mode === 'compare') && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              USD/KHR ({data?.sources.usdKhr || 'KHR=X'})
            </span>
          )}
          {mode === 'forex' && showDxy && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-sky-400" />
              DXY ({data?.sources.dxy || 'DX-Y.NYB'})
            </span>
          )}
        </div>
        <span>
          ចំនួនទិន្នន័យ៖ {enrichedData.length} ចំណុច · បន្ទាត់ដាច់ៗ = មធ្យមភាគ (Avg)
        </span>
      </div>
    </div>
  );
}
