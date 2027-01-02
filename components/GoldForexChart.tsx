'use client';

import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Activity,
  CandlestickChart,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {AppLocale} from '@/lib/i18n';

export type ForexGoldTf = 'M5' | 'M15' | 'H1' | 'H4' | 'D1' | 'W1';
type EngineMode = 'tradingview' | 'mt5_canvas';

interface GoldCandle {
  ts: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface LiveForexQuote {
  bid: number | null;
  ask: number | null;
  mid: number | null;
  spread: number | null;
  source: string;
  updatedAt: string;
}

interface GoldCandlesApiResponse {
  ok: boolean;
  tf: ForexGoldTf;
  quote: LiveForexQuote;
  candleSource: string;
  count: number;
  candles: GoldCandle[];
}

const ESSENTIAL_TFS: ReadonlyArray<{id: ForexGoldTf; tv: string; label: string}> = [
  {id: 'M5', tv: '5', label: 'M5'},
  {id: 'M15', tv: '15', label: 'M15'},
  {id: 'H1', tv: '60', label: 'H1'},
  {id: 'H4', tv: '240', label: 'H4'},
  {id: 'D1', tv: 'D', label: 'D1'},
  {id: 'W1', tv: 'W', label: 'W1'},
];

const OZ_TO_TAEL = 37.5 / 31.1034768;

function computeEma(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function formatIctTime(unixSec: number, tf: ForexGoldTf): string {
  const d = new Date(unixSec * 1000 + 7 * 3600 * 1000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  if (tf === 'D1' || tf === 'W1') return `${dd}/${mm}`;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}

function buildTradingViewEmbedUrl(tf: ForexGoldTf, locale: AppLocale): string {
  const tvInterval = ESSENTIAL_TFS.find((t) => t.id === tf)?.tv || '60';
  const params = new URLSearchParams({
    symbol: 'OANDA:XAUUSD',
    interval: tvInterval,
    theme: 'dark',
    style: '1',
    timezone: 'Asia/Phnom_Penh',
    locale: locale === 'km' ? 'en' : 'en',
    withdateranges: '0',
    hide_top_toolbar: '1',
    hide_side_toolbar: '1',
    allow_symbol_change: '0',
    saveimage: '0',
    enable_publishing: '0',
    studies: 'MASimple@tv-basicstudies',
  });
  return `https://s.tradingview.com/widgetembed/?${params.toString()}`;
}

export interface GoldForexChartProps {
  locale?: AppLocale;
  defaultTf?: ForexGoldTf;
  goldPremiumPerTael?: number;
  usdKhrOverride?: number | null;
}

export default function GoldForexChart({
  locale = 'km',
  defaultTf = 'H1',
  goldPremiumPerTael = 0,
}: GoldForexChartProps) {
  const [engine, setEngine] = useState<EngineMode>('tradingview');
  const [tf, setTf] = useState<ForexGoldTf>(defaultTf);
  const [showEma, setShowEma] = useState<boolean>(true);
  const [expanded, setExpanded] = useState<boolean>(false);

  const [candles, setCandles] = useState<GoldCandle[]>([]);
  const [quote, setQuote] = useState<LiveForexQuote | null>(null);
  const [candleSource, setCandleSource] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState<number>(0);

  // MT5 Canvas Zoom/Pan state: visible count + offset from right edge (0 = latest candles)
  const [visibleCount, setVisibleCount] = useState<number>(64);
  const [rightOffset, setRightOffset] = useState<number>(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{active: boolean; startX: number; startOffset: number}>({
    active: false,
    startX: 0,
    startOffset: 0,
  });
  const pinchRef = useRef<{active: boolean; startDist: number; startCount: number}>({
    active: false,
    startDist: 0,
    startCount: 64,
  });

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      fetch(`/api/gold-candles?tf=${tf}`, {cache: 'no-store'})
        .then(async (resp) => {
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return (await resp.json()) as GoldCandlesApiResponse;
        })
        .then((json) => {
          if (cancelled) return;
          if (!json?.ok) throw new Error('Invalid candle payload');
          setCandles(Array.isArray(json.candles) ? json.candles : []);
          setQuote(json.quote || null);
          setCandleSource(json.candleSource || '');
          setError(null);
        })
        .catch(() => {
          if (!cancelled) {
            setError(
              locale === 'km'
                ? 'មិនអាចទាញទិន្នន័យក្រាប Forex មាសបានទេ។'
                : 'Unable to load Forex gold candle feed.'
            );
          }
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    };
    load();
    const id = window.setInterval(load, 15 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [tf, refreshTick, locale]);

  const clampZoom = useCallback(
    (nextCount: number) => Math.max(18, Math.min(Math.max(40, candles.length || 240), Math.round(nextCount))),
    [candles.length]
  );

  const clampOffset = useCallback(
    (nextOffset: number, count: number) => {
      const maxOffset = Math.max(0, candles.length - count);
      return Math.max(0, Math.min(maxOffset, Math.round(nextOffset)));
    },
    [candles.length]
  );

  const handleZoomIn = () => {
    setVisibleCount((prev) => clampZoom(prev * 0.72));
  };

  const handleZoomOut = () => {
    setVisibleCount((prev) => {
      const next = clampZoom(prev * 1.38);
      setRightOffset((o) => clampOffset(o, next));
      return next;
    });
  };

  const handleResetView = () => {
    setVisibleCount(64);
    setRightOffset(0);
    setHoverIdx(null);
  };

  const ema20 = useMemo(() => computeEma(candles.map((c) => c.close), 20), [candles]);
  const ema50 = useMemo(() => computeEma(candles.map((c) => c.close), 50), [candles]);

  const viewSlice = useMemo(() => {
    const total = candles.length;
    if (total === 0) return {start: 0, end: 0, items: [] as GoldCandle[]};
    const count = Math.min(total, clampZoom(visibleCount));
    const offset = clampOffset(rightOffset, count);
    const end = total - offset;
    const start = Math.max(0, end - count);
    return {start, end, items: candles.slice(start, end)};
  }, [candles, visibleCount, rightOffset, clampZoom, clampOffset]);

  const activeCandle = useMemo(() => {
    if (viewSlice.items.length === 0) return null;
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < viewSlice.items.length) {
      return viewSlice.items[hoverIdx];
    }
    return viewSlice.items[viewSlice.items.length - 1];
  }, [viewSlice, hoverIdx]);

  // Draw crisp High-DPI MetaTrader-style Candlestick Canvas
  useEffect(() => {
    if (engine !== 'mt5_canvas') return;
    const canvas = canvasRef.current;
    const wrap = canvasWrapRef.current;
    if (!canvas || !wrap) return;

    const draw = () => {
      const rect = wrap.getBoundingClientRect();
      const width = Math.max(280, Math.floor(rect.width));
      const height = Math.max(260, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.scale(dpr, dpr);

      // MetaTrader dark slate background
      ctx.fillStyle = '#0B1220';
      ctx.fillRect(0, 0, width, height);

      const items = viewSlice.items;
      if (items.length === 0) return;

      const padLeft = 8;
      const padRight = 68;
      const padTop = 14;
      const padBottom = 28;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;
      const volH = Math.floor(plotH * 0.16);
      const priceH = plotH - volH - 6;

      let minP = Infinity;
      let maxP = -Infinity;
      let maxVol = 0;
      for (const c of items) {
        if (c.low < minP) minP = c.low;
        if (c.high > maxP) maxP = c.high;
        if (c.volume > maxVol) maxVol = c.volume;
      }
      if (showEma) {
        for (let i = 0; i < items.length; i++) {
          const gIdx = viewSlice.start + i;
          const e20 = ema20[gIdx];
          const e50 = ema50[gIdx];
          if (e20 !== null) {
            minP = Math.min(minP, e20);
            maxP = Math.max(maxP, e20);
          }
          if (e50 !== null) {
            minP = Math.min(minP, e50);
            maxP = Math.max(maxP, e50);
          }
        }
      }
      const pPad = Math.max(0.5, (maxP - minP) * 0.08);
      minP -= pPad;
      maxP += pPad;
      const rangeP = Math.max(0.01, maxP - minP);

      const yOf = (p: number) => padTop + ((maxP - p) / rangeP) * priceH;
      const stepX = plotW / items.length;
      const bodyW = Math.max(2, Math.min(18, stepX * 0.66));

      // Horizontal price grid & right axis labels
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.fillStyle = '#94A3B8';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      const gridRows = 5;
      for (let i = 0; i <= gridRows; i++) {
        const y = padTop + (priceH / gridRows) * i;
        const pVal = maxP - (rangeP / gridRows) * i;
        ctx.beginPath();
        ctx.moveTo(padLeft, Math.round(y) + 0.5);
        ctx.lineTo(width - padRight, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.fillText(pVal.toFixed(1), width - padRight + 6, y);
      }

      // Vertical time grid & bottom labels
      const labelStep = Math.max(1, Math.ceil(items.length / (width < 520 ? 4 : 7)));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (let i = 0; i < items.length; i += labelStep) {
        const x = padLeft + i * stepX + stepX / 2;
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
        ctx.moveTo(Math.round(x) + 0.5, padTop);
        ctx.lineTo(Math.round(x) + 0.5, height - padBottom);
        ctx.stroke();
        ctx.fillStyle = '#64748B';
        ctx.fillText(formatIctTime(items[i].ts, tf), x, height - padBottom + 7);
      }

      // Volume sub-panel
      if (maxVol > 0) {
        const volBaseY = padTop + priceH + 6 + volH;
        for (let i = 0; i < items.length; i++) {
          const c = items[i];
          const x = padLeft + i * stepX + stepX / 2;
          const bh = Math.max(1, (c.volume / maxVol) * volH);
          const bull = c.close >= c.open;
          ctx.fillStyle = bull ? 'rgba(16, 185, 129, 0.25)' : 'rgba(244, 63, 94, 0.25)';
          ctx.fillRect(x - bodyW / 2, volBaseY - bh, bodyW, bh);
        }
      }

      // Candlesticks
      for (let i = 0; i < items.length; i++) {
        const c = items[i];
        const xCenter = padLeft + i * stepX + stepX / 2;
        const bull = c.close >= c.open;
        const color = bull ? '#10B981' : '#F43F5E';

        const yH = yOf(c.high);
        const yL = yOf(c.low);
        const yO = yOf(c.open);
        const yC = yOf(c.close);

        // Wick
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, Math.min(1.5, stepX * 0.14));
        ctx.beginPath();
        ctx.moveTo(Math.round(xCenter) + 0.5, yH);
        ctx.lineTo(Math.round(xCenter) + 0.5, yL);
        ctx.stroke();

        // Body
        const top = Math.min(yO, yC);
        const bh = Math.max(1.5, Math.abs(yC - yO));
        ctx.fillStyle = color;
        ctx.fillRect(xCenter - bodyW / 2, top, bodyW, bh);
      }

      // EMA 20 / 50 overlays
      const drawEma = (series: Array<number | null>, color: string) => {
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        let started = false;
        for (let i = 0; i < items.length; i++) {
          const val = series[viewSlice.start + i];
          if (val === null) continue;
          const x = padLeft + i * stepX + stepX / 2;
          const y = yOf(val);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };
      if (showEma) {
        drawEma(ema20, '#F59E0B');
        drawEma(ema50, '#38BDF8');
      }

      // Live current close dashed line + right-axis price pill
      const last = items[items.length - 1];
      const liveY = yOf(last.close);
      const liveColor = last.close >= last.open ? '#10B981' : '#F43F5E';
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = liveColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, liveY);
      ctx.lineTo(width - padRight, liveY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = liveColor;
      ctx.fillRect(width - padRight + 2, liveY - 9, padRight - 4, 18);
      ctx.fillStyle = '#04121A';
      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(last.close.toFixed(2), width - padRight + 6, liveY);

      // Interactive Crosshair
      if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < items.length) {
        const hc = items[hoverIdx];
        const hx = padLeft + hoverIdx * stepX + stepX / 2;
        const hy = yOf(hc.close);
        ctx.save();
        ctx.setLineDash([3, 3]);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, padTop);
        ctx.lineTo(hx, height - padBottom);
        ctx.moveTo(padLeft, hy);
        ctx.lineTo(width - padRight, hy);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#334155';
        ctx.fillRect(width - padRight + 2, hy - 9, padRight - 4, 18);
        ctx.fillStyle = '#F8FAFC';
        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(hc.close.toFixed(2), width - padRight + 6, hy);
      }

      // Right axis separator line
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.beginPath();
      ctx.moveTo(width - padRight + 0.5, 0);
      ctx.lineTo(width - padRight + 0.5, height);
      ctx.stroke();
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [engine, viewSlice, ema20, ema50, showEma, hoverIdx, tf]);

  // Pointer & touch handlers for effortless zoom/pan/crosshair on MT5 Canvas
  const updateHoverFromClientX = (clientX: number) => {
    const wrap = canvasWrapRef.current;
    if (!wrap || viewSlice.items.length === 0) return;
    const rect = wrap.getBoundingClientRect();
    const x = clientX - rect.left - 8;
    const plotW = Math.max(1, rect.width - 76);
    const idx = Math.floor((x / plotW) * viewSlice.items.length);
    if (idx >= 0 && idx < viewSlice.items.length) setHoverIdx(idx);
    else setHoverIdx(null);
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (engine !== 'mt5_canvas') return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 0.85 : 1.18;
    setVisibleCount((prev) => {
      const next = clampZoom(prev * factor);
      setRightOffset((o) => clampOffset(o, next));
      return next;
    });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (engine !== 'mt5_canvas') return;
    dragRef.current = {active: true, startX: e.clientX, startOffset: rightOffset};
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (engine !== 'mt5_canvas') return;
    if (dragRef.current.active && canvasWrapRef.current && viewSlice.items.length > 0) {
      const dx = e.clientX - dragRef.current.startX;
      const plotW = Math.max(1, canvasWrapRef.current.getBoundingClientRect().width - 76);
      const candlesDelta = Math.round((dx / plotW) * viewSlice.items.length);
      setRightOffset(clampOffset(dragRef.current.startOffset + candlesDelta, visibleCount));
    } else {
      updateHoverFromClientX(e.clientX);
    }
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (engine !== 'mt5_canvas') return;
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = {
        active: true,
        startDist: Math.hypot(dx, dy),
        startCount: visibleCount,
      };
      dragRef.current.active = false;
    } else if (e.touches.length === 1) {
      dragRef.current = {
        active: true,
        startX: e.touches[0].clientX,
        startOffset: rightOffset,
      };
      updateHoverFromClientX(e.touches[0].clientX);
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (engine !== 'mt5_canvas') return;
    if (e.touches.length === 2 && pinchRef.current.active && pinchRef.current.startDist > 0) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const scale = pinchRef.current.startDist / Math.max(10, dist);
      const next = clampZoom(pinchRef.current.startCount * scale);
      setVisibleCount(next);
      setRightOffset((o) => clampOffset(o, next));
    } else if (e.touches.length === 1 && dragRef.current.active && canvasWrapRef.current && viewSlice.items.length > 0) {
      const dx = e.touches[0].clientX - dragRef.current.startX;
      const plotW = Math.max(1, canvasWrapRef.current.getBoundingClientRect().width - 76);
      const candlesDelta = Math.round((dx / plotW) * viewSlice.items.length);
      setRightOffset(clampOffset(dragRef.current.startOffset + candlesDelta, visibleCount));
      updateHoverFromClientX(e.touches[0].clientX);
    }
  };

  const handleTouchEnd = () => {
    dragRef.current.active = false;
    pinchRef.current.active = false;
  };

  const activeTael =
    activeCandle ? Number((activeCandle.close * OZ_TO_TAEL + goldPremiumPerTael).toFixed(2)) : null;
  const activeChi = activeTael !== null ? Number((activeTael / 10).toFixed(2)) : null;
  const deltaPct =
    activeCandle && activeCandle.open > 0
      ? ((activeCandle.close - activeCandle.open) / activeCandle.open) * 100
      : null;

  const tvUrl = useMemo(() => buildTradingViewEmbedUrl(tf, locale), [tf, locale]);

  return (
    <section
      className={`rounded-2xl border border-slate-800 bg-[#0B1220] text-slate-100 shadow-lg overflow-hidden ${
        expanded ? 'fixed inset-2 sm:inset-4 z-50 flex flex-col' : ''
      }`}
    >
      {/* Top MetaTrader Broker Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-800 bg-[#0E1729]">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 font-bold text-sm text-amber-300">
            <CandlestickChart className="h-4 w-4 text-amber-400" />
            <span>XAU/USD</span>
            <span className="text-[11px] font-normal text-slate-400">
              {locale === 'km' ? '· ក្រាប Forex ផ្ទាល់' : '· Live Forex'}
            </span>
          </div>

          {quote?.bid !== null && quote?.ask !== null && quote && (
            <div className="inline-flex items-center gap-2 rounded-lg bg-slate-900/90 border border-slate-700/80 px-2.5 py-1 font-mono text-[11px] tabular-nums">
              <span className="text-rose-400">BID {quote.bid.toFixed(2)}</span>
              <span className="text-emerald-400">ASK {quote.ask.toFixed(2)}</span>
              {quote.spread !== null && (
                <span className="text-slate-400 hidden sm:inline">SPR {quote.spread.toFixed(2)}</span>
              )}
            </div>
          )}
        </div>

        {/* Engine Switcher + Fullscreen */}
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg bg-slate-900 border border-slate-700/80 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setEngine('tradingview')}
              className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                engine === 'tradingview'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              OANDA Live
            </button>
            <button
              type="button"
              onClick={() => setEngine('mt5_canvas')}
              className={`rounded-md px-2 py-1 font-semibold transition-colors ${
                engine === 'mt5_canvas'
                  ? 'bg-amber-500 text-slate-950'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {locale === 'km' ? 'MT5 (តម្លឹង/ជី)' : 'MT5 Canvas'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Exit fullscreen' : 'Fullscreen'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white"
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Essential Forex Timeframes + Zoom Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-b border-slate-800/80 bg-[#0B1220]">
        {/* ONLY 6 Essential Timeframes: M5, M15, H1, H4, D1, W1 */}
        <div className="inline-flex items-center gap-1 rounded-lg bg-slate-900 p-0.5 border border-slate-800 font-mono">
          {ESSENTIAL_TFS.map((item) => {
            const active = tf === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id !== tf) {
                    setLoading(true);
                    setRightOffset(0);
                    setHoverIdx(null);
                    setTf(item.id);
                  }
                }}
                className={`rounded-md px-2.5 py-1 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-sky-500 text-slate-950 shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Zoom / Reset / EMA Controls */}
        <div className="flex items-center gap-1">
          {engine === 'mt5_canvas' && (
            <>
              <button
                type="button"
                onClick={() => setShowEma((v) => !v)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold border transition-colors ${
                  showEma
                    ? 'border-amber-500/60 bg-amber-500/20 text-amber-300'
                    : 'border-slate-700 text-slate-400 hover:text-white'
                }`}
              >
                EMA
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                title={locale === 'km' ? 'ពង្រីក' : 'Zoom in'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                title={locale === 'km' ? 'បង្រួម' : 'Zoom out'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                title={locale === 'km' ? 'កំណត់ឡើងវិញ' : 'Reset zoom'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setLoading(true);
              setRefreshTick((n) => n + 1);
            }}
            title={locale === 'km' ? 'អាប់ដេត' : 'Refresh'}
            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Live OHLC + Local Cambodia Gold Strip (for MT5 Canvas view) */}
      {engine === 'mt5_canvas' && activeCandle && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-1.5 bg-slate-950/70 border-b border-slate-800/70 font-mono text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center gap-2.5 text-slate-300">
            <span>O <strong className="text-white">{activeCandle.open.toFixed(2)}</strong></span>
            <span>H <strong className="text-emerald-400">{activeCandle.high.toFixed(2)}</strong></span>
            <span>L <strong className="text-rose-400">{activeCandle.low.toFixed(2)}</strong></span>
            <span>C <strong className="text-amber-300">{activeCandle.close.toFixed(2)}</strong></span>
            {deltaPct !== null && (
              <span className={deltaPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {deltaPct >= 0 ? '+' : ''}
                {deltaPct.toFixed(2)}%
              </span>
            )}
          </div>
          {activeTael !== null && activeChi !== null && (
            <div className="text-emerald-300">
              {locale === 'km' ? 'មាសខ្មែរ' : 'Local'}: ${activeTael.toLocaleString('en-US')}/{locale === 'km' ? 'តម្លឹង' : 'tael'} · ${activeChi.toLocaleString('en-US')}/{locale === 'km' ? 'ជី' : 'chi'}
            </div>
          )}
        </div>
      )}

      {/* Chart Viewport */}
      <div
        className={`relative w-full ${
          expanded ? 'flex-1 min-h-0' : 'h-[380px] sm:h-[440px]'
        }`}
      >
        {engine === 'tradingview' ? (
          <iframe
            key={tvUrl}
            src={tvUrl}
            title="TradingView OANDA XAUUSD Live Forex Chart"
            className="h-full w-full border-0 bg-[#0B1220]"
            allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-popups"
          />
        ) : (
          <div
            ref={canvasWrapRef}
            onWheel={handleWheel}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={() => {
              handleMouseUp();
              setHoverIdx(null);
            }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="relative h-full w-full cursor-crosshair select-none touch-none"
          >
            {loading && candles.length === 0 ? (
              <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                <span>{locale === 'km' ? 'កំពុងទាញក្រាបទៀន XAU/USD...' : 'Loading XAU/USD candles...'}</span>
              </div>
            ) : error && candles.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-rose-400">
                <span>{error}</span>
              </div>
            ) : (
              <canvas ref={canvasRef} className="block h-full w-full" />
            )}
          </div>
        )}
      </div>

      {/* Footer Status Line */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-t border-slate-800 bg-[#0E1729] text-[10px] text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <Activity className="h-3 w-3 text-emerald-400" />
          {engine === 'tradingview'
            ? locale === 'km'
              ? 'ប្រភព: TradingView · OANDA:XAUUSD (ប្រើម្រាមដៃពង្រីក/បង្រួម ឬអូសលើក្រាប)'
              : 'Source: TradingView · OANDA:XAUUSD (pinch/scroll to zoom, drag to pan)'
            : `${locale === 'km' ? 'ប្រភពទៀន' : 'Candles'}: ${candleSource || 'Live'} · ${
                quote?.source && quote.source !== 'UNAVAILABLE' ? quote.source : ''
              }`}
        </span>
        <span className="font-mono">
          {locale === 'km'
            ? 'Timeframe ចាំបាច់៖ M5 · M15 · H1 · H4 · D1 · W1'
            : 'Essential TFs: M5 · M15 · H1 · H4 · D1 · W1'}
        </span>
      </div>
    </section>
  );
}
