'use client';

import React, {useEffect, useId, useMemo, useState} from 'react';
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
  DollarSign,
  Fuel,
  Loader2,
  RefreshCw,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import GoldForexChart from '@/components/GoldForexChart';
import GoldTrendChart from '@/components/GoldTrendChart';
import {AppLocale, UI_COPY} from '@/lib/i18n';

export type ChartTab = 'gold' | 'fx' | 'oil';
type IntervalKey = '1w' | '1m' | '3m';

interface HistoryPoint {
  ts: number;
  dateKey: string;
  label: string;
  goldOz: number | null;
  usdKhr: number | null;
  dxy: number | null;
  brent: number | null;
  wti: number | null;
}

interface HistoryResponse {
  ok: boolean;
  range: string;
  points: HistoryPoint[];
}

function summarize(values: Array<number | null>) {
  const valid = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return null;
  const start = valid[0];
  const latest = valid[valid.length - 1];
  const high = Math.max(...valid);
  const low = Math.min(...valid);
  const diff = latest - start;
  const pct = start > 0 ? (diff / start) * 100 : 0;
  return {start, latest, high, low, diff, pct};
}

function FxTooltip({
  active,
  payload,
  acledaBuy,
  acledaSell,
  locale,
}: {
  active?: boolean;
  payload?: Array<{payload?: HistoryPoint}>;
  acledaBuy?: number | null;
  acledaSell?: number | null;
  locale: AppLocale;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="rounded-xl border border-slate-700/90 bg-[#0B1726]/95 px-3.5 py-2.5 text-xs text-slate-100 shadow-2xl">
      <div className="mb-1.5 font-mono text-[11px] font-semibold text-slate-300 border-b border-white/10 pb-1">
        {d.dateKey} (ICT)
      </div>
      <div className="space-y-1">
        {d.usdKhr !== null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-sky-300">Forex (KHR=X)</span>
            <span className="font-mono font-bold tabular-nums">{d.usdKhr.toFixed(2)} ៛</span>
          </div>
        )}
        {typeof acledaBuy === 'number' && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-emerald-300">
            <span>{locale === 'km' ? 'ACLEDA ទិញ' : 'ACLEDA Buy'}</span>
            <span className="font-mono tabular-nums">{Math.round(acledaBuy).toLocaleString()} ៛</span>
          </div>
        )}
        {typeof acledaSell === 'number' && (
          <div className="flex items-center justify-between gap-4 text-[11px] text-rose-300">
            <span>{locale === 'km' ? 'ACLEDA លក់' : 'ACLEDA Sell'}</span>
            <span className="font-mono tabular-nums">{Math.round(acledaSell).toLocaleString()} ៛</span>
          </div>
        )}
      </div>
    </div>
  );
}

function OilTooltip({
  active,
  payload,
  locale,
}: {
  active?: boolean;
  payload?: Array<{payload?: HistoryPoint}>;
  locale: AppLocale;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  const spread = d.brent !== null && d.wti !== null ? d.brent - d.wti : null;
  return (
    <div className="rounded-xl border border-slate-700/90 bg-[#0B1726]/95 px-3.5 py-2.5 text-xs text-slate-100 shadow-2xl">
      <div className="mb-1.5 font-mono text-[11px] font-semibold text-slate-300 border-b border-white/10 pb-1">
        {d.dateKey} (ICT)
      </div>
      <div className="space-y-1">
        {d.brent !== null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-rose-300">Brent (BZ=F)</span>
            <span className="font-mono font-bold tabular-nums">${d.brent.toFixed(2)}</span>
          </div>
        )}
        {d.wti !== null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-amber-300">WTI (CL=F)</span>
            <span className="font-mono font-bold tabular-nums">${d.wti.toFixed(2)}</span>
          </div>
        )}
        {spread !== null && (
          <div className="flex items-center justify-between gap-4 pt-1 border-t border-white/10 text-[11px] text-slate-300">
            <span>{locale === 'km' ? 'គម្លាត Brent-WTI' : 'Brent-WTI Spread'}</span>
            <span className="font-mono tabular-nums">
              {spread >= 0 ? '+' : ''}${spread.toFixed(2)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function MarketChartsPanel({
  locale,
  usdKhrOverride,
  acledaBuy,
  acledaSell,
  khEa92,
  khDiesel,
  khAsOf,
}: {
  locale: AppLocale;
  usdKhrOverride?: number | null;
  acledaBuy?: number | null;
  acledaSell?: number | null;
  khEa92?: number | null;
  khDiesel?: number | null;
  khAsOf?: string | null;
}) {
  const t = UI_COPY[locale];
  const gradId = useId().replace(/:/g, '');
  const [tab, setTab] = useState<ChartTab>('gold');
  const [showTrendCompare, setShowTrendCompare] = useState<boolean>(false);
  const [interval, setInterval] = useState<IntervalKey>('1w');
  const [data, setData] = useState<HistoryPoint[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  useEffect(() => {
    if (tab === 'gold') return;
    let cancelled = false;
    fetch(`/api/history?range=${interval}`, {cache: 'no-store'})
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as HistoryResponse;
      })
      .then((json) => {
        if (cancelled) return;
        if (json?.ok && Array.isArray(json.points)) {
          setData(json.points);
        }
      })
      .catch(() => {
        // keep previous data on transient errors
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, interval, refreshTick]);

  const fxPoints = useMemo(
    () => data.filter((p) => typeof p.usdKhr === 'number' && Number.isFinite(p.usdKhr)),
    [data]
  );
  const oilPoints = useMemo(
    () =>
      data.filter(
        (p) =>
          (typeof p.brent === 'number' && Number.isFinite(p.brent)) ||
          (typeof p.wti === 'number' && Number.isFinite(p.wti))
      ),
    [data]
  );

  const fxSum = useMemo(() => summarize(fxPoints.map((p) => p.usdKhr)), [fxPoints]);
  const brentSum = useMemo(() => summarize(oilPoints.map((p) => p.brent)), [oilPoints]);
  const wtiSum = useMemo(() => summarize(oilPoints.map((p) => p.wti)), [oilPoints]);
  const acledaSpread =
    typeof acledaBuy === 'number' && typeof acledaSell === 'number'
      ? Math.round(acledaSell - acledaBuy)
      : null;

  const intervals: Array<{id: IntervalKey; label: string}> = [
    {id: '1w', label: t.week},
    {id: '1m', label: t.month},
    {id: '3m', label: t.threeMonths},
  ];

  return (
    <div className="space-y-3">
      {/* Unified Chart Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-slate-200/80 dark:bg-slate-800 p-1 gap-1">
          {([
            {id: 'gold', label: t.chartTabGold, icon: Coins},
            {id: 'fx', label: t.chartTabFx, icon: DollarSign},
            {id: 'oil', label: t.chartTabOil, icon: Fuel},
          ] as const).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id !== tab) {
                    if (item.id !== 'gold') setLoading(true);
                    setTab(item.id);
                  }
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#0D253F] text-white shadow-sm dark:bg-amber-500 dark:text-slate-950'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">{t.chartsSub}</span>
      </div>

      {tab === 'gold' && (
        <div className="space-y-3">
          <GoldForexChart
            locale={locale}
            defaultTf="H1"
            usdKhrOverride={usdKhrOverride}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowTrendCompare((v) => !v)}
              className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline"
            >
              {showTrendCompare
                ? locale === 'km'
                  ? 'លាក់ក្រាបប្រៀបធៀបសប្តាហ៍/ខែ'
                  : 'Hide weekly/monthly comparison'
                : locale === 'km'
                  ? 'បង្ហាញក្រាបប្រៀបធៀបមាសខ្មែរ (1W / 1M / 3M)'
                  : 'Show local Cambodia gold trend (1W / 1M / 3M)'}
            </button>
          </div>
          {showTrendCompare && (
            <GoldTrendChart
              defaultInterval="1w"
              defaultView="both"
              usdKhrOverride={usdKhrOverride}
            />
          )}
        </div>
      )}

      {tab === 'fx' && (
        <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {locale === 'km'
                  ? 'ក្រាបអត្រាប្តូរប្រាក់ USD/KHR (Forex & ACLEDA)'
                  : 'USD/KHR Exchange Rate Chart (Forex & ACLEDA)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {locale === 'km'
                  ? 'ប្រៀបធៀប KHR=X ជាមួយបន្ទាត់ទិញ/លក់ធនាគារ ACLEDA'
                  : 'Live KHR=X trend with ACLEDA Bank buy/sell reference lines'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                {intervals.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (opt.id !== interval) {
                        setLoading(true);
                        setInterval(opt.id);
                      }
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      interval === opt.id
                        ? 'bg-[#0D253F] text-white dark:bg-amber-500 dark:text-slate-950'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setRefreshTick((n) => n + 1);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                aria-label="Refresh FX chart"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {fxSum && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">Forex {t.latest}</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">
                  {fxSum.latest.toFixed(2)} ៛
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">{t.change}</div>
                <div
                  className={`inline-flex items-center gap-1 font-mono font-bold ${
                    fxSum.pct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {fxSum.pct >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                  {fxSum.pct >= 0 ? '+' : ''}
                  {fxSum.pct.toFixed(2)}%
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">{t.highLow}</div>
                <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  {Math.round(fxSum.high)} / {Math.round(fxSum.low)}
                </div>
              </div>
              <div className="rounded-xl bg-sky-50 dark:bg-sky-500/10 px-3 py-2">
                <div className="text-[11px] text-sky-700 dark:text-sky-300">ACLEDA {t.spreadLabel}</div>
                <div className="font-mono font-bold text-sky-900 dark:text-sky-200">
                  {acledaSpread !== null ? `${acledaSpread} ៛` : '--'}
                </div>
              </div>
            </div>
          )}

          <div className="h-72 sm:h-80 w-full">
            {loading && fxPoints.length === 0 ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
                <span>{t.loadingChart}</span>
              </div>
            ) : fxPoints.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                {t.noChartData}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={fxPoints} margin={{top: 8, right: 12, left: 0, bottom: 0}}>
                  <defs>
                    <linearGradient id={`fxArea-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0284C7" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#0284C7" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{fontSize: 11, fill: '#64748B'}} tickLine={false} axisLine={false} minTickGap={28} />
                  <YAxis domain={['auto', 'auto']} tick={{fontSize: 11, fill: '#64748B'}} tickLine={false} axisLine={false} width={54} />
                  <Tooltip
                    content={<FxTooltip acledaBuy={acledaBuy} acledaSell={acledaSell} locale={locale} />}
                  />
                  {typeof acledaBuy === 'number' && (
                    <ReferenceLine y={acledaBuy} stroke="#10B981" strokeDasharray="4 4" label={{value: `Buy ${Math.round(acledaBuy)}`, fontSize: 10, fill: '#10B981', position: 'insideTopRight'}} />
                  )}
                  {typeof acledaSell === 'number' && (
                    <ReferenceLine y={acledaSell} stroke="#F43F5E" strokeDasharray="4 4" label={{value: `Sell ${Math.round(acledaSell)}`, fontSize: 10, fill: '#F43F5E', position: 'insideBottomRight'}} />
                  )}
                  <Area
                    type="monotone"
                    dataKey="usdKhr"
                    stroke="#0284C7"
                    strokeWidth={2.2}
                    fill={`url(#fxArea-${gradId})`}
                    dot={false}
                    connectNulls
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      )}

      {tab === 'oil' && (
        <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {locale === 'km'
                  ? 'ក្រាបប្រេងឆៅពិភពលោក Brent & WTI'
                  : 'Global Crude Oil Chart (Brent & WTI)'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {typeof khEa92 === 'number' && typeof khDiesel === 'number'
                  ? `MoC: EA92 ${Math.round(khEa92).toLocaleString()}៛ · Diesel ${Math.round(khDiesel).toLocaleString()}៛${khAsOf ? ` (${khAsOf})` : ''}`
                  : 'Yahoo Finance BZ=F / CL=F'}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                {intervals.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      if (opt.id !== interval) {
                        setLoading(true);
                        setInterval(opt.id);
                      }
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      interval === opt.id
                        ? 'bg-[#0D253F] text-white dark:bg-amber-500 dark:text-slate-950'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setRefreshTick((n) => n + 1);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                aria-label="Refresh oil chart"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {brentSum && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-4 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">Brent {t.latest}</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">
                  ${brentSum.latest.toFixed(2)}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">Brent {t.change}</div>
                <div
                  className={`inline-flex items-center gap-1 font-mono font-bold ${
                    brentSum.pct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {brentSum.pct >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                  {brentSum.pct >= 0 ? '+' : ''}
                  {brentSum.pct.toFixed(2)}%
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                <div className="text-[11px] text-slate-500">WTI {t.latest}</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">
                  {wtiSum ? `$${wtiSum.latest.toFixed(2)}` : '--'}
                </div>
              </div>
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/10 px-3 py-2">
                <div className="text-[11px] text-rose-700 dark:text-rose-300">Brent - WTI</div>
                <div className="font-mono font-bold text-rose-900 dark:text-rose-200">
                  {wtiSum ? `$${(brentSum.latest - wtiSum.latest).toFixed(2)}` : '--'}
                </div>
              </div>
            </div>
          )}

          <div className="h-72 sm:h-80 w-full">
            {loading && oilPoints.length === 0 ? (
              <div className="flex h-full items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin text-rose-500" />
                <span>{t.loadingChart}</span>
              </div>
            ) : oilPoints.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                {t.noChartData}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={oilPoints} margin={{top: 8, right: 12, left: 0, bottom: 0}}>
                  <defs>
                    <linearGradient id={`oilArea-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F43F5E" stopOpacity={0.26} />
                      <stop offset="95%" stopColor="#F43F5E" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#94A3B8" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{fontSize: 11, fill: '#64748B'}} tickLine={false} axisLine={false} minTickGap={28} />
                  <YAxis domain={['auto', 'auto']} tick={{fontSize: 11, fill: '#64748B'}} tickLine={false} axisLine={false} width={52} tickFormatter={(v: number) => `$${Math.round(v)}`} />
                  <Tooltip content={<OilTooltip locale={locale} />} />
                  <Area type="monotone" dataKey="brent" name="Brent" stroke="#E11D48" strokeWidth={2.2} fill={`url(#oilArea-${gradId})`} dot={false} connectNulls />
                  <Line type="monotone" dataKey="wti" name="WTI" stroke="#D97706" strokeWidth={2} strokeDasharray="5 3" dot={false} connectNulls />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
              Brent (BZ=F)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
              WTI (CL=F)
            </span>
          </div>
        </section>
      )}
    </div>
  );
}
