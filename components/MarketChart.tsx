'use client';

import React, {useState} from 'react';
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
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!primarySeries || primarySeries.length === 0) {
    return (
      <div className="h-64 sm:h-72 w-full rounded-lg border border-dashed border-slate-200 dark:border-slate-800 flex items-center justify-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        មិនមានទិន្នន័យក្រាបពីប្រភពផ្ទាល់នៅឡើយទេ — សូមចុច «ទាញទិន្នន័យថ្មី»
      </div>
    );
  }

  const width = 860;
  const height = 310;
  const hasSecondaryAxis = extraLines.some((l) => l.yAxis === 'right');
  const padLeft = hasSecondaryAxis ? 68 : 20;
  const padRight = 84; // TradingView-style right price axis & current price tag badge
  const padTop = 20;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const ohlc: OHLCPoint[] =
    primaryOhlc && primaryOhlc.length === primarySeries.length
      ? primaryOhlc
      : buildOHLC(primarySeries);

  // Compute Primary Axis range (rendered on the Right side like TradingView)
  const primaryValues: number[] = [...primarySeries];
  if (chartType === 'candlestick') {
    ohlc.forEach((c) => {
      primaryValues.push(c.high, c.low);
    });
  }
  extraLines
    .filter((l) => (l.yAxis || 'left') === 'left')
    .forEach((l) => primaryValues.push(...l.data));
  horizontalLevels.forEach((h) => primaryValues.push(h.value));
  shadedZones.forEach((z) => primaryValues.push(z.low, z.high));

  const rawMinP = primaryValues.length ? Math.min(...primaryValues) : 0;
  const rawMaxP = primaryValues.length ? Math.max(...primaryValues) : 100;
  const spanP = rawMaxP - rawMinP || Math.max(Math.abs(rawMaxP) * 0.02, 1);
  const minP = rawMinP - spanP * 0.08;
  const maxP = rawMaxP + spanP * 0.08;

  // Compute Secondary Axis range if present (rendered on the Left side)
  const secondaryValues: number[] = [];
  extraLines
    .filter((l) => l.yAxis === 'right')
    .forEach((l) => secondaryValues.push(...l.data));
  const rawMinS = secondaryValues.length ? Math.min(...secondaryValues) : 0;
  const rawMaxS = secondaryValues.length ? Math.max(...secondaryValues) : 100;
  const spanS = rawMaxS - rawMinS || Math.max(Math.abs(rawMaxS) * 0.02, 1);
  const minS = rawMinS - spanS * 0.12;
  const maxS = rawMaxS + spanS * 0.12;

  const count = Math.max(labels.length, primarySeries.length);
  const slotW = plotW / Math.max(1, count);

  // Center each candle in its horizontal slot so wide bodies sit side-by-side cleanly
  const getX = (i: number) => {
    return padLeft + (i + 0.5) * slotW;
  };

  const getYPrimary = (val: number) => {
    return padTop + plotH - ((val - minP) / (maxP - minP || 1)) * plotH;
  };

  const getYSecondary = (val: number) => {
    return padTop + plotH - ((val - minS) / (maxS - minS || 1)) * plotH;
  };

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  const primaryPoints = primarySeries
    .map((v, i) => `${getX(i).toFixed(1)},${getYPrimary(v).toFixed(1)}`)
    .join(' ');

  const areaPoints =
    primarySeries.length > 1
      ? `${getX(0).toFixed(1)},${(padTop + plotH).toFixed(1)} ${primaryPoints} ${getX(
          primarySeries.length - 1
        ).toFixed(1)},${(padTop + plotH).toFixed(1)}`
      : '';

  // Latest candle price & color for TradingView-style current price line and right-axis badge
  const lastCandle = ohlc[ohlc.length - 1];
  const lastPrice =
    lastCandle !== undefined
      ? lastCandle.close
      : primarySeries[primarySeries.length - 1];
  const lastIsBull =
    lastCandle !== undefined ? lastCandle.close >= lastCandle.open : true;
  const bullColor = '#089981'; // TradingView Teal-Green
  const bearColor = '#F23645'; // TradingView Crimson-Red
  const lastBadgeColor =
    chartType === 'candlestick'
      ? lastIsBull
        ? bullColor
        : bearColor
      : primaryColor;
  const lastY = getYPrimary(lastPrice);

  // Candle bar width: ~70% of slot width (matches user screenshot proportions)
  const candleBarW = Math.max(10, Math.min(34, slotW * 0.7));

  return (
    <div className="relative w-full">
      {/* Legend Bar */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mb-2 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
        <div className="inline-flex items-center gap-1.5 font-sans font-medium">
          {chartType === 'candlestick' ? (
            <span className="inline-flex items-center gap-0.5">
              <span
                className="inline-block w-2 h-3"
                style={{backgroundColor: bullColor}}
              />
              <span
                className="inline-block w-2 h-3"
                style={{backgroundColor: bearColor}}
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

      {/* SVG Canvas */}
      <div className="relative h-68 sm:h-80 w-full select-none">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-full overflow-visible"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Vertical Dotted Grid Lines */}
          {labels.map((_, i) => {
            if (count > 12 && i % 2 !== 0) return null;
            const x = getX(i);
            return (
              <line
                key={`vgrid-${i}`}
                x1={x}
                y1={padTop}
                x2={x}
                y2={padTop + plotH}
                className="stroke-slate-200/80 dark:stroke-slate-800/80"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
            );
          })}

          {/* Horizontal Dotted Grid Lines & Price Axis Ticks */}
          {gridTicks.map((t, idx) => {
            const y = padTop + plotH * (1 - t);
            const valP = minP + t * (maxP - minP);
            const valS = minS + t * (maxS - minS);
            return (
              <g key={idx}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  className="stroke-slate-200 dark:stroke-slate-800"
                  strokeWidth="1"
                  strokeDasharray="2 3"
                />
                {/* Right-side Primary Price Axis Labels (TradingView style) */}
                <text
                  x={width - padRight + 10}
                  y={y + 4}
                  textAnchor="start"
                  className="fill-slate-600 dark:fill-slate-300 text-[11.5px] font-mono tabular-nums font-medium"
                >
                  {valP.toLocaleString('en-US', {
                    minimumFractionDigits: decimals,
                    maximumFractionDigits: decimals,
                  })}
                </text>
                {/* Left-side Secondary Axis Labels (when dual-axis is active) */}
                {hasSecondaryAxis && (
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    className="fill-emerald-600 dark:fill-emerald-400 text-[11px] font-mono tabular-nums"
                  >
                    {valS.toLocaleString('en-US', {
                      minimumFractionDigits: rightDecimals,
                      maximumFractionDigits: rightDecimals,
                    })}
                  </text>
                )}
              </g>
            );
          })}

          {/* Shaded ICT Zones (FVG Imbalance Zone / Order Block Zone) */}
          {shadedZones.map((zone) => {
            const yTop = getYPrimary(Math.max(zone.high, zone.low));
            const yBot = getYPrimary(Math.min(zone.high, zone.low));
            const boxH = Math.max(Math.abs(yBot - yTop), 4);
            return (
              <g key={zone.label}>
                <rect
                  x={padLeft}
                  y={yTop}
                  width={plotW}
                  height={boxH}
                  fill={zone.color}
                  fillOpacity="0.14"
                />
                <line
                  x1={padLeft}
                  y1={yTop}
                  x2={width - padRight}
                  y2={yTop}
                  stroke={zone.color}
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <line
                  x1={padLeft}
                  y1={yBot}
                  x2={width - padRight}
                  y2={yBot}
                  stroke={zone.color}
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
              </g>
            );
          })}

          {/* Horizontal ICT Levels (BSL / SSL / CE) */}
          {horizontalLevels.map((lvl) => {
            const y = getYPrimary(lvl.value);
            return (
              <g key={lvl.label}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke={lvl.color}
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                />
              </g>
            );
          })}

          {/* Primary Series: Line or TradingView-Style Candlestick */}
          {chartType === 'line' ? (
            <g>
              {areaPoints && (
                <polygon
                  points={areaPoints}
                  fill={primaryColor}
                  fillOpacity="0.1"
                />
              )}
              <polyline
                fill="none"
                stroke={primaryColor}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={primaryPoints}
              />
              {primarySeries.map((v, i) => (
                <circle
                  key={i}
                  cx={getX(i)}
                  cy={getYPrimary(v)}
                  r={hoverIdx === i ? 5 : 3}
                  fill={primaryColor}
                />
              ))}
            </g>
          ) : (
            <g>
              {ohlc.map((c, i) => {
                const x = getX(i);
                const yHigh = getYPrimary(c.high);
                const yLow = getYPrimary(c.low);
                const yOpen = getYPrimary(c.open);
                const yClose = getYPrimary(c.close);
                const isBull = c.close >= c.open;
                const color = isBull ? bullColor : bearColor;
                const top = Math.min(yOpen, yClose);
                const bodyH = Math.max(Math.abs(yClose - yOpen), 2.5);
                return (
                  <g key={i}>
                    {/* Centered High-Low Wick */}
                    <line
                      x1={x}
                      y1={yHigh}
                      x2={x}
                      y2={yLow}
                      stroke={color}
                      strokeWidth="1.8"
                    />
                    {/* Crisp Wide Rectangular Candle Body */}
                    <rect
                      x={x - candleBarW / 2}
                      y={top}
                      width={candleBarW}
                      height={bodyH}
                      fill={color}
                    />
                  </g>
                );
              })}
            </g>
          )}

          {/* Extra Overlay Lines (EMA, Bollinger, Secondary Series) */}
          {extraLines.map((line) => {
            const pts = line.data
              .map((v, i) => {
                const x = getX(i);
                const y =
                  line.yAxis === 'right'
                    ? getYSecondary(v)
                    : getYPrimary(v);
                return `${x.toFixed(1)},${y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <g key={line.label}>
                <polyline
                  fill="none"
                  stroke={line.color}
                  strokeWidth={line.dashed ? '1.5' : '2'}
                  strokeDasharray={line.dashed ? '4 4' : undefined}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={pts}
                />
                {!line.dashed &&
                  line.data.map((v, i) => (
                    <circle
                      key={i}
                      cx={getX(i)}
                      cy={
                        line.yAxis === 'right'
                          ? getYSecondary(v)
                          : getYPrimary(v)
                      }
                      r={hoverIdx === i ? 4 : 2.5}
                      fill={line.color}
                    />
                  ))}
              </g>
            );
          })}

          {/* TradingView-style Dotted Current Price Line & Highlighted Right-Axis Price Badge */}
          <g>
            <line
              x1={padLeft}
              y1={lastY}
              x2={width - padRight}
              y2={lastY}
              stroke={lastBadgeColor}
              strokeWidth="1.25"
              strokeDasharray="2 3"
            />
            <rect
              x={width - padRight + 4}
              y={lastY - 11}
              width={padRight - 6}
              height={22}
              rx="4"
              fill={lastBadgeColor}
            />
            <text
              x={width - padRight + 10}
              y={lastY + 4}
              textAnchor="start"
              className="fill-white text-[11.5px] font-mono tabular-nums font-bold"
            >
              {lastPrice.toLocaleString('en-US', {
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals,
              })}
            </text>
          </g>

          {/* Hover Crosshair Guideline */}
          {hoverIdx !== null && (
            <line
              x1={getX(hoverIdx)}
              y1={padTop}
              x2={getX(hoverIdx)}
              y2={padTop + plotH}
              className="stroke-slate-400 dark:stroke-slate-500"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
          )}

          {/* X-Axis Labels */}
          {labels.map((lbl, i) => {
            if (count > 12 && i % 2 !== 0 && i !== count - 1) return null;
            const x = getX(i);
            return (
              <text
                key={i}
                x={x}
                y={height - 10}
                textAnchor="middle"
                className="fill-slate-500 dark:fill-slate-400 text-[11px] font-mono tabular-nums"
              >
                {lbl}
              </text>
            );
          })}

          {/* Invisible Interactive Hover Columns */}
          {labels.map((_, i) => {
            const x = padLeft + i * slotW;
            return (
              <rect
                key={i}
                x={x}
                y={padTop}
                width={slotW}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIdx(i)}
              />
            );
          })}
        </svg>

        {/* Floating Tooltip on Hover */}
        {hoverIdx !== null && primarySeries[hoverIdx] !== undefined && (
          <div className="pointer-events-none absolute top-2 left-6 z-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-2 text-xs shadow-sm font-mono tabular-nums">
            <div className="font-sans font-semibold text-slate-700 dark:text-slate-200 mb-1">
              កាលបរិច្ឆេទ: {labels[hoverIdx]}
            </div>
            {chartType === 'candlestick' && ohlc[hoverIdx] ? (
              <div className="text-slate-600 dark:text-slate-300">
                {primaryLabel}: O {ohlc[hoverIdx].open.toFixed(decimals)} | H{' '}
                {ohlc[hoverIdx].high.toFixed(decimals)} | L{' '}
                {ohlc[hoverIdx].low.toFixed(decimals)} | C{' '}
                {ohlc[hoverIdx].close.toFixed(decimals)}
              </div>
            ) : (
              <div className="text-slate-600 dark:text-slate-300">
                {primaryLabel}:{' '}
                {primarySeries[hoverIdx].toLocaleString('en-US', {
                  minimumFractionDigits: decimals,
                  maximumFractionDigits: decimals,
                })}
              </div>
            )}
            {extraLines.map((l) =>
              l.data[hoverIdx] !== undefined ? (
                <div
                  key={l.label}
                  className="text-slate-500 dark:text-slate-400"
                >
                  {l.label}:{' '}
                  {l.data[hoverIdx].toLocaleString('en-US', {
                    minimumFractionDigits:
                      l.yAxis === 'right' ? rightDecimals : decimals,
                    maximumFractionDigits:
                      l.yAxis === 'right' ? rightDecimals : decimals,
                  })}
                </div>
              ) : null
            )}
          </div>
        )}
      </div>
    </div>
  );
}
