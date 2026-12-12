'use client';

import React, {useId, useMemo, useState} from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ReferenceArea,
} from 'recharts';
import {Activity, Layers} from 'lucide-react';
import {
  OHLCPoint,
  buildOHLC,
  calcEMA,
  calcRSISeries,
} from '@/lib/indicators';

export interface ChartLineSeries {
  label: string;
  data: number[];
  color: string;
  dashed?: boolean;
  fillArea?: boolean;
  yAxis?: 'left' | 'right';
}

export interface HorizontalLevel {
  label: string;
  value: number;
  color: string;
}

export interface ShadedZone {
  label: string;
  low: number;
  high: number;
  color: string;
}

interface MarketChartProps {
  labels: string[];
  chartType: 'line' | 'candlestick';
  primaryLabel: string;
  primarySeries: number[];
  primaryColor: string;
  primaryOhlc?: OHLCPoint[];
  extraLines?: ChartLineSeries[];
  horizontalLevels?: HorizontalLevel[];
  shadedZones?: ShadedZone[];
  decimals?: number;
  rightDecimals?: number;
  enableTechnicalControls?: boolean;
  defaultShowEma?: boolean;
  defaultShowRsi?: boolean;
  rsiPeriod?: number;
}

interface ChartDatum {
  name: string;
  primary: number;
  open: number;
  high: number;
  low: number;
  close: number;
  wickRange: [number, number];
  ema9?: number;
  ema21?: number;
  ema50?: number;
  rsi?: number;
  [key: string]: string | number | [number, number] | undefined;
}

const BULL_COLOR = '#089981';
const BEAR_COLOR = '#F23645';
const EMA9_COLOR = '#22d3ee';
const EMA21_COLOR = '#f59e0b';
const EMA50_COLOR = '#a855f7';
const RSI_COLOR = '#818cf8';

interface CandleBarShapeProps {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  payload?: ChartDatum;
}

function CandlestickShape(props: CandleBarShapeProps) {
  const {x = 0, y = 0, width = 0, height = 0, payload} = props;
  if (!payload) return null;
  const {open, high, low, close} = payload;
  const isBull = close >= open;
  const color = isBull ? BULL_COLOR : BEAR_COLOR;

  const span = high - low;
  const cx = x + width / 2;
  const barW = Math.max(6, Math.min(28, width * 0.72));
  const topVal = Math.max(open, close);
  const botVal = Math.min(open, close);

  if (span <= 0 || height <= 0) {
    return (
      <g>
        <line x1={cx} y1={y} x2={cx} y2={y + 2} stroke={color} strokeWidth={1.6} />
        <rect
          x={cx - barW / 2}
          y={y}
          width={barW}
          height={2.5}
          fill={color}
          rx={1}
        />
      </g>
    );
  }

  const ratioTop = (high - topVal) / span;
  const ratioBot = (high - botVal) / span;
  const bodyY = y + ratioTop * height;
  const bodyBottom = y + ratioBot * height;
  const bodyH = Math.max(2.5, bodyBottom - bodyY);

  return (
    <g>
      <line
        x1={cx}
        y1={y}
        x2={cx}
        y2={y + height}
        stroke={color}
        strokeWidth={1.7}
      />
      <rect
        x={cx - barW / 2}
        y={bodyY}
        width={barW}
        height={bodyH}
        fill={color}
        rx={1}
      />
    </g>
  );
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{payload?: ChartDatum}>;
  label?: string;
  chartType: 'line' | 'candlestick';
  primaryLabel: string;
  extraLines: ChartLineSeries[];
  decimals: number;
  rightDecimals: number;
  showEma9: boolean;
  showEma21: boolean;
  showEma50: boolean;
  showRsi: boolean;
  rsiPeriod: number;
}

function CustomMarketTooltip({
  active,
  payload,
  label,
  chartType,
  primaryLabel,
  extraLines,
  decimals,
  rightDecimals,
  showEma9,
  showEma21,
  showEma50,
  showRsi,
  rsiPeriod,
}: CustomTooltipProps) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

  const fmt = (val: number, dec = decimals) =>
    val.toLocaleString('en-US', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec,
    });

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-2 text-xs shadow-md font-mono tabular-nums space-y-1">
      <div className="font-sans font-semibold text-slate-800 dark:text-slate-100">
        កាលបរិច្ឆេទ: {label}
      </div>
      {chartType === 'candlestick' ? (
        <div className="text-slate-700 dark:text-slate-200">
          {primaryLabel}: O {row.open.toFixed(decimals)} | H{' '}
          {row.high.toFixed(decimals)} | L {row.low.toFixed(decimals)} | C{' '}
          {row.close.toFixed(decimals)}
        </div>
      ) : (
        <div className="text-slate-700 dark:text-slate-200 font-semibold">
          {primaryLabel}: {fmt(row.primary)}
        </div>
      )}
      {showEma9 && typeof row.ema9 === 'number' && (
        <div className="flex items-center gap-1.5 text-cyan-600 dark:text-cyan-300">
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0"
            style={{backgroundColor: EMA9_COLOR}}
          />
          <span>EMA 9: {fmt(row.ema9)}</span>
        </div>
      )}
      {showEma21 && typeof row.ema21 === 'number' && (
        <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-300">
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0"
            style={{backgroundColor: EMA21_COLOR}}
          />
          <span>EMA 21: {fmt(row.ema21)}</span>
        </div>
      )}
      {showEma50 && typeof row.ema50 === 'number' && (
        <div className="flex items-center gap-1.5 text-purple-600 dark:text-purple-300">
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0"
            style={{backgroundColor: EMA50_COLOR}}
          />
          <span>EMA 50: {fmt(row.ema50)}</span>
        </div>
      )}
      {showRsi && typeof row.rsi === 'number' && (
        <div className="flex items-center gap-1.5 text-indigo-600 dark:text-indigo-300">
          <span
            className="inline-block w-2 h-2 rounded-full shrink-0"
            style={{backgroundColor: RSI_COLOR}}
          />
          <span>
            RSI ({rsiPeriod}): {row.rsi.toFixed(1)}{' '}
            {row.rsi >= 70
              ? '(ទិញលើស OB)'
              : row.rsi <= 30
                ? '(លក់លើស OS)'
                : ''}
          </span>
        </div>
      )}
      {extraLines.map((line, idx) => {
        const val = row[`extra_${idx}`];
        if (typeof val !== 'number') return null;
        const dec = line.yAxis === 'right' ? rightDecimals : decimals;
        return (
          <div
            key={line.label}
            className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300"
          >
            <span
              className="inline-block w-2 h-2 rounded-full shrink-0"
              style={{backgroundColor: line.color}}
            />
            <span>
              {line.label}: {fmt(val, dec)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

interface RsiTooltipProps {
  active?: boolean;
  payload?: Array<{payload?: ChartDatum}>;
  label?: string;
  rsiPeriod: number;
}

function CustomRsiTooltip({
  active,
  payload,
  label,
  rsiPeriod,
}: RsiTooltipProps) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  if (!row || typeof row.rsi !== 'number') return null;
  const rsiVal = row.rsi;
  const zoneLabel =
    rsiVal >= 70
      ? 'ទិញលើសកម្រិត (Overbought ≥ 70)'
      : rsiVal <= 30
        ? 'លក់លើសកម្រិត (Oversold ≤ 30)'
        : rsiVal >= 50
          ? 'កម្លាំងទិញនាំមុខ (Bullish 50–70)'
          : 'កម្លាំងលក់នាំមុខ (Bearish 30–50)';
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-2.5 py-1.5 text-[11px] shadow-md font-mono tabular-nums space-y-0.5">
      <div className="font-sans font-semibold text-slate-700 dark:text-slate-200">
        {label}
      </div>
      <div className="font-bold text-indigo-600 dark:text-indigo-300">
        RSI ({rsiPeriod}): {rsiVal.toFixed(1)}
      </div>
      <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
        {zoneLabel}
      </div>
    </div>
  );
}

export default function MarketChart({
  labels,
  chartType,
  primaryLabel,
  primarySeries,
  primaryColor,
  primaryOhlc,
  extraLines = [],
  horizontalLevels = [],
  shadedZones = [],
  decimals = 2,
  rightDecimals = 2,
  enableTechnicalControls = false,
  defaultShowEma = false,
  defaultShowRsi = false,
  rsiPeriod = 14,
}: MarketChartProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, '');
  const [showEma9, setShowEma9] = useState(defaultShowEma);
  const [showEma21, setShowEma21] = useState(defaultShowEma);
  const [showEma50, setShowEma50] = useState(defaultShowEma);
  const [showRsi, setShowRsi] = useState(defaultShowRsi);

  const hasSecondaryAxis = extraLines.some((l) => l.yAxis === 'right');

  const {
    chartData,
    primaryDomain,
    secondaryDomain,
    lastPrice,
    lastBadgeColor,
    latestEma9,
    latestEma21,
    latestEma50,
    latestRsi,
  } = useMemo(() => {
    if (!primarySeries || primarySeries.length === 0) {
      return {
        chartData: [] as ChartDatum[],
        primaryDomain: [0, 100] as [number, number],
        secondaryDomain: [0, 100] as [number, number],
        lastPrice: 0,
        lastBadgeColor: primaryColor,
        latestEma9: null as number | null,
        latestEma21: null as number | null,
        latestEma50: null as number | null,
        latestRsi: null as number | null,
      };
    }

    const ohlc: OHLCPoint[] =
      primaryOhlc && primaryOhlc.length === primarySeries.length
        ? primaryOhlc
        : buildOHLC(primarySeries);

    const ema9Arr = calcEMA(
      primarySeries,
      Math.min(9, Math.max(1, primarySeries.length))
    );
    const ema21Arr = calcEMA(
      primarySeries,
      Math.min(21, Math.max(1, primarySeries.length))
    );
    const ema50Arr = calcEMA(
      primarySeries,
      Math.min(50, Math.max(1, primarySeries.length))
    );
    const rsiArr = calcRSISeries(primarySeries, rsiPeriod);

    const rows: ChartDatum[] = primarySeries.map((val, i) => {
      const c = ohlc[i] || {open: val, high: val, low: val, close: val};
      const datum: ChartDatum = {
        name: labels[i] ?? `${i + 1}`,
        primary: val,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        wickRange: [c.low, c.high],
        ema9: ema9Arr[i],
        ema21: ema21Arr[i],
        ema50: ema50Arr[i],
        rsi: rsiArr[i],
      };
      extraLines.forEach((line, idx) => {
        if (typeof line.data[i] === 'number') {
          datum[`extra_${idx}`] = line.data[i];
        }
      });
      return datum;
    });

    const primaryVals: number[] = [...primarySeries];
    if (chartType === 'candlestick') {
      ohlc.forEach((c) => primaryVals.push(c.high, c.low));
    }
    if (showEma9) primaryVals.push(...ema9Arr);
    if (showEma21) primaryVals.push(...ema21Arr);
    if (showEma50) primaryVals.push(...ema50Arr);
    extraLines
      .filter((l) => (l.yAxis || 'left') === 'left')
      .forEach((l) => primaryVals.push(...l.data));
    horizontalLevels.forEach((h) => primaryVals.push(h.value));
    shadedZones.forEach((z) => primaryVals.push(z.low, z.high));

    const rawMinP = Math.min(...primaryVals);
    const rawMaxP = Math.max(...primaryVals);
    const spanP = rawMaxP - rawMinP || Math.max(Math.abs(rawMaxP) * 0.02, 1);
    const pDomain: [number, number] = [
      Number((rawMinP - spanP * 0.08).toFixed(decimals)),
      Number((rawMaxP + spanP * 0.08).toFixed(decimals)),
    ];

    const secVals: number[] = [];
    extraLines
      .filter((l) => l.yAxis === 'right')
      .forEach((l) => secVals.push(...l.data));
    const rawMinS = secVals.length ? Math.min(...secVals) : 0;
    const rawMaxS = secVals.length ? Math.max(...secVals) : 100;
    const spanS = rawMaxS - rawMinS || Math.max(Math.abs(rawMaxS) * 0.02, 1);
    const sDomain: [number, number] = [
      Number((rawMinS - spanS * 0.12).toFixed(rightDecimals)),
      Number((rawMaxS + spanS * 0.12).toFixed(rightDecimals)),
    ];

    const lastC = ohlc[ohlc.length - 1];
    const latest =
      lastC !== undefined
        ? lastC.close
        : primarySeries[primarySeries.length - 1];
    const latestBull = lastC !== undefined ? lastC.close >= lastC.open : true;
    const badgeCol =
      chartType === 'candlestick'
        ? latestBull
          ? BULL_COLOR
          : BEAR_COLOR
        : primaryColor;

    return {
      chartData: rows,
      primaryDomain: pDomain,
      secondaryDomain: sDomain,
      lastPrice: latest,
      lastBadgeColor: badgeCol,
      latestEma9: ema9Arr[ema9Arr.length - 1] ?? null,
      latestEma21: ema21Arr[ema21Arr.length - 1] ?? null,
      latestEma50: ema50Arr[ema50Arr.length - 1] ?? null,
      latestRsi: rsiArr[rsiArr.length - 1] ?? null,
    };
  }, [
    primarySeries,
    primaryOhlc,
    labels,
    extraLines,
    chartType,
    horizontalLevels,
    shadedZones,
    decimals,
    rightDecimals,
    primaryColor,
    showEma9,
    showEma21,
    showEma50,
    rsiPeriod,
  ]);

  if (!primarySeries || primarySeries.length === 0) {
    return (
      <div className="h-64 sm:h-72 w-full rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        មិនមានទិន្នន័យក្រាបពីប្រភពផ្ទាល់នៅឡើយទេ — សូមចុច «ទាញទិន្នន័យថ្មី»
      </div>
    );
  }

  const gradId = `recharts-fill-${reactId}`;
  const rsiGradId = `recharts-rsi-${reactId}`;
  const syncGroupId = `market-sync-${reactId}`;

  const rsiStatusBadge =
    latestRsi === null
      ? {
          text: '--',
          cls: 'border-slate-700 bg-slate-800/60 text-slate-300',
        }
      : latestRsi >= 70
        ? {
            text: `RSI ${latestRsi.toFixed(1)} · ទិញលើស (Overbought)`,
            cls: 'border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300',
          }
        : latestRsi <= 30
          ? {
              text: `RSI ${latestRsi.toFixed(1)} · លក់លើស (Oversold)`,
              cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
            }
          : latestRsi >= 50
            ? {
                text: `RSI ${latestRsi.toFixed(1)} · កម្លាំងឡើង (Bullish)`,
                cls: 'border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
              }
            : {
                text: `RSI ${latestRsi.toFixed(1)} · កម្លាំងចុះ (Bearish)`,
                cls: 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300',
              };

  const emaCrossLabel =
    latestEma9 !== null && latestEma21 !== null
      ? latestEma9 > latestEma21
        ? {
            text: 'EMA 9 > 21 (Golden Cross / ឡើង)',
            cls: 'text-emerald-600 dark:text-emerald-400',
          }
        : {
            text: 'EMA 9 < 21 (Death Cross / ចុះ)',
            cls: 'text-rose-600 dark:text-rose-400',
          }
      : null;

  return (
    <div className="relative w-full space-y-2.5">
      {/* Interactive Technical Indicator Toolbar (EMA 9 / EMA 21 / EMA 50 / RSI 14) */}
      {enableTechnicalControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mr-1">
              <Layers className="w-3.5 h-3.5 text-cyan-500" />
              សូចនាករ (EMA & RSI):
            </span>
            <button
              type="button"
              onClick={() => setShowEma9((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                showEma9
                  ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{backgroundColor: EMA9_COLOR}}
              />
              EMA 9
              {showEma9 && latestEma9 !== null && (
                <span className="opacity-85">
                  {latestEma9.toFixed(decimals)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowEma21((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                showEma21
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{backgroundColor: EMA21_COLOR}}
              />
              EMA 21
              {showEma21 && latestEma21 !== null && (
                <span className="opacity-85">
                  {latestEma21.toFixed(decimals)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowEma50((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                showEma50
                  ? 'border-purple-500/50 bg-purple-500/15 text-purple-700 dark:text-purple-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800'
              }`}
            >
              <span
                className="w-2 h-2 rounded-full"
                style={{backgroundColor: EMA50_COLOR}}
              />
              EMA 50
              {showEma50 && latestEma50 !== null && (
                <span className="opacity-85">
                  {latestEma50.toFixed(decimals)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowRsi((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                showRsi
                  ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-200/50 dark:hover:bg-slate-800'
              }`}
            >
              <Activity className="w-3 h-3" />
              RSI ({rsiPeriod})
            </button>
          </div>
          {emaCrossLabel && (showEma9 || showEma21) && (
            <span className={`text-[11px] font-semibold ${emaCrossLabel.cls}`}>
              {emaCrossLabel.text}
            </span>
          )}
        </div>
      )}

      {/* Legend Bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
        <div className="inline-flex items-center gap-1.5 font-sans font-medium">
          {chartType === 'candlestick' ? (
            <span className="inline-flex items-center gap-0.5">
              <span
                className="inline-block w-2 h-3"
                style={{backgroundColor: BULL_COLOR}}
              />
              <span
                className="inline-block w-2 h-3"
                style={{backgroundColor: BEAR_COLOR}}
              />
            </span>
          ) : (
            <span
              className="inline-block w-3 h-0.5 rounded"
              style={{backgroundColor: primaryColor}}
            />
          )}
          <span>
            {primaryLabel} ({chartType === 'candlestick' ? 'Candlestick' : 'Line'})
          </span>
        </div>
        {extraLines.map((line) => (
          <div key={line.label} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-0.5 rounded"
              style={{
                backgroundColor: line.color,
                borderTop: line.dashed ? `1px dashed ${line.color}` : undefined,
              }}
            />
            <span className="font-sans">{line.label}</span>
          </div>
        ))}
        {shadedZones.map((zone) => (
          <div key={zone.label} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-2 rounded-xs opacity-60"
              style={{backgroundColor: zone.color}}
            />
            <span>
              {zone.label} [{zone.low.toFixed(decimals)}–
              {zone.high.toFixed(decimals)}]
            </span>
          </div>
        ))}
        {horizontalLevels.map((lvl) => (
          <div key={lvl.label} className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-3 h-0.5"
              style={{backgroundColor: lvl.color}}
            />
            <span>
              {lvl.label}: {lvl.value.toFixed(decimals)}
            </span>
          </div>
        ))}
      </div>

      {/* Recharts Interactive Primary ComposedChart */}
      <div className="w-full h-[300px] sm:h-[330px] select-none">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <ComposedChart
            data={chartData}
            syncId={showRsi ? syncGroupId : undefined}
            margin={{
              top: 12,
              right: 12,
              left: hasSecondaryAxis ? 4 : 0,
              bottom: showRsi ? 2 : 8,
            }}
          >
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={primaryColor} stopOpacity={0.28} />
                <stop offset="95%" stopColor={primaryColor} stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid
              strokeDasharray="3 3"
              stroke="rgba(148, 163, 184, 0.22)"
              vertical={true}
            />

            <XAxis
              dataKey="name"
              tick={{fontSize: 11, fill: '#94a3b8'}}
              tickLine={false}
              axisLine={{stroke: 'rgba(148, 163, 184, 0.25)'}}
              minTickGap={22}
              hide={showRsi}
            />

            {/* Primary Price Axis on Right (TradingView-style) */}
            <YAxis
              yAxisId="primary"
              orientation="right"
              domain={primaryDomain}
              tick={{fontSize: 11, fill: '#94a3b8'}}
              tickLine={false}
              axisLine={false}
              width={72}
              tickFormatter={(val: number) =>
                Number(val).toLocaleString('en-US', {
                  minimumFractionDigits: decimals,
                  maximumFractionDigits: decimals,
                })
              }
            />

            {/* Optional Secondary Axis on Left (Dual-axis charts) */}
            {hasSecondaryAxis && (
              <YAxis
                yAxisId="secondary"
                orientation="left"
                domain={secondaryDomain}
                tick={{fontSize: 11, fill: '#10b981'}}
                tickLine={false}
                axisLine={false}
                width={62}
                tickFormatter={(val: number) =>
                  Number(val).toLocaleString('en-US', {
                    minimumFractionDigits: rightDecimals,
                    maximumFractionDigits: rightDecimals,
                  })
                }
              />
            )}

            <Tooltip
              content={
                <CustomMarketTooltip
                  chartType={chartType}
                  primaryLabel={primaryLabel}
                  extraLines={extraLines}
                  decimals={decimals}
                  rightDecimals={rightDecimals}
                  showEma9={showEma9}
                  showEma21={showEma21}
                  showEma50={showEma50}
                  showRsi={showRsi}
                  rsiPeriod={rsiPeriod}
                />
              }
            />

            {/* Shaded ICT Zones (FVG Imbalance / Order Block) */}
            {shadedZones.map((zone) => (
              <ReferenceArea
                key={zone.label}
                yAxisId="primary"
                y1={Math.min(zone.low, zone.high)}
                y2={Math.max(zone.low, zone.high)}
                fill={zone.color}
                fillOpacity={0.14}
                stroke={zone.color}
                strokeDasharray="3 3"
                strokeOpacity={0.6}
              />
            ))}

            {/* Horizontal ICT & Signal Levels (Entry / SL / TP / BSL / SSL / CE 50%) */}
            {horizontalLevels.map((lvl) => (
              <ReferenceLine
                key={lvl.label}
                yAxisId="primary"
                y={lvl.value}
                stroke={lvl.color}
                strokeWidth={1.5}
                strokeDasharray="6 4"
                label={{
                  value: lvl.label,
                  position: 'insideTopLeft',
                  fill: lvl.color,
                  fontSize: 10,
                  fontWeight: 600,
                }}
              />
            ))}

            {/* Current Price Dotted Reference Line */}
            <ReferenceLine
              yAxisId="primary"
              y={lastPrice}
              stroke={lastBadgeColor}
              strokeWidth={1.3}
              strokeDasharray="2 3"
              label={{
                value: lastPrice.toLocaleString('en-US', {
                  minimumFractionDigits: decimals,
                  maximumFractionDigits: decimals,
                }),
                position: 'insideTopRight',
                fill: lastBadgeColor,
                fontSize: 11,
                fontWeight: 700,
              }}
            />

            {/* Primary Series: Line/Area or Custom Recharts Candlestick Bar */}
            {chartType === 'line' ? (
              <Area
                yAxisId="primary"
                type="monotone"
                dataKey="primary"
                name={primaryLabel}
                stroke={primaryColor}
                strokeWidth={2.5}
                fill={`url(#${gradId})`}
                dot={{r: 2.5, fill: primaryColor}}
                activeDot={{r: 5, fill: primaryColor}}
                isAnimationActive={false}
              />
            ) : (
              <Bar
                yAxisId="primary"
                dataKey="wickRange"
                name={primaryLabel}
                shape={<CandlestickShape />}
                isAnimationActive={false}
              />
            )}

            {/* Interactive EMA 9 / EMA 21 / EMA 50 Overlays */}
            {showEma9 && (
              <Line
                yAxisId="primary"
                type="monotone"
                dataKey="ema9"
                name="EMA 9"
                stroke={EMA9_COLOR}
                strokeWidth={1.8}
                dot={false}
                activeDot={{r: 4, fill: EMA9_COLOR}}
                isAnimationActive={false}
              />
            )}
            {showEma21 && (
              <Line
                yAxisId="primary"
                type="monotone"
                dataKey="ema21"
                name="EMA 21"
                stroke={EMA21_COLOR}
                strokeWidth={1.9}
                dot={false}
                activeDot={{r: 4, fill: EMA21_COLOR}}
                isAnimationActive={false}
              />
            )}
            {showEma50 && (
              <Line
                yAxisId="primary"
                type="monotone"
                dataKey="ema50"
                name="EMA 50"
                stroke={EMA50_COLOR}
                strokeWidth={2}
                strokeDasharray="5 3"
                dot={false}
                activeDot={{r: 4, fill: EMA50_COLOR}}
                isAnimationActive={false}
              />
            )}

            {/* Extra Overlay Lines (Bollinger Bands, Secondary Series, etc.) */}
            {extraLines.map((line, idx) => (
              <Line
                key={line.label}
                yAxisId={line.yAxis === 'right' ? 'secondary' : 'primary'}
                type="monotone"
                dataKey={`extra_${idx}`}
                name={line.label}
                stroke={line.color}
                strokeWidth={line.dashed ? 1.5 : 2}
                strokeDasharray={line.dashed ? '4 4' : undefined}
                dot={line.dashed ? false : {r: 2.5, fill: line.color}}
                activeDot={{r: 4, fill: line.color}}
                isAnimationActive={false}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {/* Synchronized Recharts RSI (14) Oscillator Sub-Chart */}
      {showRsi && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              <Activity className="w-3.5 h-3.5 text-indigo-500" />
              <span>សូចនាករកម្លាំងទីផ្សារ RSI ({rsiPeriod})</span>
              <span className="text-[10px] font-normal text-slate-500 dark:text-slate-400">
                (70 = ទិញលើស · 30 = លក់លើស)
              </span>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 text-[10px] font-mono font-bold tabular-nums ${rsiStatusBadge.cls}`}
            >
              {rsiStatusBadge.text}
            </span>
          </div>

          <div className="w-full h-[115px] sm:h-[130px] select-none">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <ComposedChart
                data={chartData}
                syncId={syncGroupId}
                margin={{
                  top: 4,
                  right: 12,
                  left: hasSecondaryAxis ? 66 : 0,
                  bottom: 2,
                }}
              >
                <defs>
                  <linearGradient id={rsiGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={RSI_COLOR} stopOpacity={0.32} />
                    <stop offset="95%" stopColor={RSI_COLOR} stopOpacity={0.03} />
                  </linearGradient>
                </defs>

                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="rgba(148, 163, 184, 0.16)"
                  vertical={false}
                />

                <XAxis
                  dataKey="name"
                  tick={{fontSize: 10, fill: '#94a3b8'}}
                  tickLine={false}
                  axisLine={{stroke: 'rgba(148, 163, 184, 0.2)'}}
                  minTickGap={22}
                />

                <YAxis
                  orientation="right"
                  domain={[0, 100]}
                  ticks={[0, 30, 50, 70, 100]}
                  tick={{fontSize: 10, fill: '#94a3b8'}}
                  tickLine={false}
                  axisLine={false}
                  width={72}
                />

                <Tooltip content={<CustomRsiTooltip rsiPeriod={rsiPeriod} />} />

                {/* Overbought Zone (70 - 100) */}
                <ReferenceArea
                  y1={70}
                  y2={100}
                  fill="#f43f5e"
                  fillOpacity={0.11}
                />
                {/* Oversold Zone (0 - 30) */}
                <ReferenceArea
                  y1={0}
                  y2={30}
                  fill="#10b981"
                  fillOpacity={0.11}
                />

                <ReferenceLine
                  y={70}
                  stroke="#f43f5e"
                  strokeDasharray="4 4"
                  strokeWidth={1.1}
                />
                <ReferenceLine
                  y={50}
                  stroke="#64748b"
                  strokeDasharray="2 4"
                  strokeWidth={1}
                />
                <ReferenceLine
                  y={30}
                  stroke="#10b981"
                  strokeDasharray="4 4"
                  strokeWidth={1.1}
                />

                <Area
                  type="monotone"
                  dataKey="rsi"
                  name={`RSI (${rsiPeriod})`}
                  stroke={RSI_COLOR}
                  strokeWidth={2}
                  fill={`url(#${rsiGradId})`}
                  dot={false}
                  activeDot={{r: 4, fill: RSI_COLOR}}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
