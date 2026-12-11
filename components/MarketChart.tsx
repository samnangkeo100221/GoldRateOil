'use client';

import React, {useMemo} from 'react';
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
import {OHLCPoint, buildOHLC} from '@/lib/indicators';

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
}

interface ChartDatum {
  name: string;
  primary: number;
  open: number;
  high: number;
  low: number;
  close: number;
  wickRange: [number, number];
  [key: string]: string | number | [number, number] | undefined;
}

const BULL_COLOR = '#089981';
const BEAR_COLOR = '#F23645';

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
}: CustomTooltipProps) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0]?.payload;
  if (!row) return null;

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
          {primaryLabel}:{' '}
          {row.primary.toLocaleString('en-US', {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
          })}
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
              {line.label}:{' '}
              {val.toLocaleString('en-US', {
                minimumFractionDigits: dec,
                maximumFractionDigits: dec,
              })}
            </span>
          </div>
        );
      })}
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
}: MarketChartProps) {
  const hasSecondaryAxis = extraLines.some((l) => l.yAxis === 'right');

  const {chartData, primaryDomain, secondaryDomain, lastPrice, lastBadgeColor} =
    useMemo(() => {
      if (!primarySeries || primarySeries.length === 0) {
        return {
          chartData: [] as ChartDatum[],
          primaryDomain: [0, 100] as [number, number],
          secondaryDomain: [0, 100] as [number, number],
          lastPrice: 0,
          lastBadgeColor: primaryColor,
        };
      }

      const ohlc: OHLCPoint[] =
        primaryOhlc && primaryOhlc.length === primarySeries.length
          ? primaryOhlc
          : buildOHLC(primarySeries);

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
    ]);

  if (!primarySeries || primarySeries.length === 0) {
    return (
      <div className="h-64 sm:h-72 w-full rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        មិនមានទិន្នន័យក្រាបពីប្រភពផ្ទាល់នៅឡើយទេ — សូមចុច «ទាញទិន្នន័យថ្មី»
      </div>
    );
  }

  const gradId = `recharts-fill-${primaryColor.replace(/[^a-zA-Z0-9]/g, '')}`;

  return (
    <div className="relative w-full">
      {/* Legend Bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mb-2 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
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

      {/* Recharts Interactive ComposedChart */}
      <div className="w-full h-[300px] sm:h-[330px] select-none">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <ComposedChart
            data={chartData}
            margin={{top: 12, right: 12, left: hasSecondaryAxis ? 4 : 0, bottom: 8}}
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

            {/* Horizontal ICT Levels (BSL / SSL / CE 50%) */}
            {horizontalLevels.map((lvl) => (
              <ReferenceLine
                key={lvl.label}
                yAxisId="primary"
                y={lvl.value}
                stroke={lvl.color}
                strokeWidth={1.4}
                strokeDasharray="6 4"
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

            {/* Extra Overlay Lines (EMA, Bollinger Bands, Secondary Series) */}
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
    </div>
  );
}
