'use client';

import React, {useEffect, useMemo, useState} from 'react';
import {motion, AnimatePresence, useReducedMotion} from 'motion/react';
import {ArrowUpRight, ArrowDownRight, Minus} from 'lucide-react';

export interface LiveTickerEntry {
  id: string;
  targetPage: 'forex' | 'gold' | 'fuel';
  label: string;
  value: number | null;
  secondary?: string | null;
  formatted: string;
  unit?: string;
  isOpen: boolean;
  isRefreshing: boolean;
  changePct?: number | null;
}

interface LivePriceTickerBarProps {
  lang: 'km' | 'en';
  entries: LiveTickerEntry[];
  anyRefreshing: boolean;
  lastUpdatedLabel: string | null;
  onSelectPage: (page: 'forex' | 'gold' | 'fuel') => void;
}

type Direction = 'up' | 'down' | 'flat' | 'init';

interface DeltaSnapshot {
  prev: Record<string, number>;
  dirs: Record<string, Direction>;
  pulseSeq: Record<string, number>;
}

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export default function LivePriceTickerBar({
  lang,
  entries,
  anyRefreshing,
  lastUpdatedLabel,
  onSelectPage,
}: LivePriceTickerBarProps) {
  const prefersReducedMotion = useReducedMotion();
  const [deltas, setDeltas] = useState<DeltaSnapshot>({
    prev: {},
    dirs: {},
    pulseSeq: {},
  });

  // Compact primitive signature so effect only reacts to real numeric price updates
  const valueSignature = useMemo(
    () =>
      entries
        .map((e) => `${e.id}:${e.value !== null ? e.value : 'null'}`)
        .join('|'),
    [entries]
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDeltas((current) => {
        let changed = false;
        const nextPrev = {...current.prev};
        const nextDirs = {...current.dirs};
        const nextSeq = {...current.pulseSeq};

        for (const item of entries) {
          if (item.value === null || !Number.isFinite(item.value)) continue;
          const hadPrev = item.id in current.prev;
          const oldVal = current.prev[item.id];
          if (!hadPrev) {
            nextPrev[item.id] = item.value;
            nextDirs[item.id] = 'init';
            nextSeq[item.id] = (current.pulseSeq[item.id] ?? 0) + 1;
            changed = true;
          } else if (oldVal !== item.value) {
            nextPrev[item.id] = item.value;
            nextDirs[item.id] = item.value > oldVal ? 'up' : 'down';
            nextSeq[item.id] = (current.pulseSeq[item.id] ?? 0) + 1;
            changed = true;
          }
        }

        if (!changed) return current;
        return {prev: nextPrev, dirs: nextDirs, pulseSeq: nextSeq};
      });
    }, 0);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueSignature]);

  const anyMarketOpen = entries.some((e) => e.isOpen);

  return (
    <motion.div
      initial={prefersReducedMotion ? false : {opacity: 0, y: -6}}
      animate={{opacity: 1, y: 0}}
      transition={{duration: 0.24, ease: EASE_OUT_EXPO}}
      className="border-t border-white/10 bg-slate-950/60 backdrop-blur-md"
      aria-label={
        lang === 'en' ? 'Live market price ticker' : 'របារតម្លៃទីផ្សារផ្ទាល់'
      }
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-9 flex items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {/* Live Stream Pulse Indicator */}
        <div className="flex items-center gap-1.5 pr-2.5 mr-0.5 border-r border-white/15 shrink-0">
          <span className="relative flex h-2 w-2 items-center justify-center">
            {!prefersReducedMotion && (anyRefreshing || anyMarketOpen) && (
              <motion.span
                key={anyRefreshing ? 'syncing' : lastUpdatedLabel || 'live'}
                aria-hidden="true"
                className={`absolute inline-flex h-full w-full rounded-full ${
                  anyRefreshing
                    ? 'bg-amber-400'
                    : anyMarketOpen
                      ? 'bg-emerald-400'
                      : 'bg-slate-400'
                }`}
                initial={{scale: 1, opacity: 0.75}}
                animate={
                  anyRefreshing
                    ? {scale: [1, 2.4], opacity: [0.85, 0]}
                    : {scale: [1, 2.1], opacity: [0.65, 0]}
                }
                transition={{
                  duration: anyRefreshing ? 0.85 : 2.1,
                  repeat: Infinity,
                  ease: 'easeOut',
                }}
              />
            )}
            <span
              className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                anyRefreshing
                  ? 'bg-amber-300'
                  : anyMarketOpen
                    ? 'bg-emerald-400'
                    : 'bg-slate-400'
              }`}
            />
          </span>
          <span className="text-[10px] font-mono font-semibold tracking-wider text-slate-200 whitespace-nowrap">
            {anyRefreshing
              ? lang === 'en'
                ? 'SYNC'
                : 'ទាញ'
              : anyMarketOpen
                ? 'LIVE'
                : lang === 'en'
                  ? 'PAUSED'
                  : 'សម្រាក'}
          </span>
        </div>

        {/* Staggered Real-Time Market Price Items */}
        <div className="flex items-center divide-x divide-white/10 min-w-max">
          {entries.map((item, idx) => {
            const dir = deltas.dirs[item.id] ?? 'init';
            const seq = deltas.pulseSeq[item.id] ?? 0;
            const isUp = dir === 'up';
            const isDown = dir === 'down';
            const hasFlash = seq > 0 && item.value !== null && (isUp || isDown);

            const dotColor = item.isRefreshing
              ? 'bg-amber-300'
              : isUp
                ? 'bg-emerald-400'
                : isDown
                  ? 'bg-rose-400'
                  : item.isOpen
                    ? 'bg-sky-400'
                    : 'bg-slate-500';

            const flashBg = isUp
              ? 'bg-emerald-400/25'
              : isDown
                ? 'bg-rose-400/25'
                : 'bg-amber-300/20';

            const pctValue =
              typeof item.changePct === 'number' &&
              Number.isFinite(item.changePct)
                ? item.changePct
                : null;

            return (
              <motion.button
                key={item.id}
                type="button"
                onClick={() => onSelectPage(item.targetPage)}
                initial={prefersReducedMotion ? false : {opacity: 0, y: 6}}
                animate={{opacity: 1, y: 0}}
                transition={{
                  duration: 0.22,
                  delay: prefersReducedMotion ? 0 : idx * 0.04,
                  ease: EASE_OUT_EXPO,
                }}
                whileHover={prefersReducedMotion ? undefined : {y: -1}}
                whileTap={prefersReducedMotion ? undefined : {scale: 0.98}}
                className="relative flex items-center gap-1.5 px-2.5 sm:px-3 py-1 text-[11px] leading-none hover:bg-white/10 transition-colors cursor-pointer overflow-hidden whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-400"
                title={
                  lang === 'en'
                    ? `Open ${item.label} tab`
                    : `ចុចមើលផ្ទាំង ${item.label}`
                }
              >
                {/* One-shot background flash on real price update */}
                {!prefersReducedMotion && hasFlash && (
                  <motion.span
                    key={`flash-${item.id}-${seq}`}
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 ${flashBg}`}
                    initial={{opacity: 0.75}}
                    animate={{opacity: 0}}
                    transition={{duration: 1.05, ease: 'easeOut'}}
                  />
                )}

                {/* Per-item pulse dot for active fetch or real price tick */}
                <span className="relative flex h-1.5 w-1.5 items-center justify-center shrink-0">
                  {!prefersReducedMotion &&
                    (item.isRefreshing || hasFlash) && (
                      <motion.span
                        key={`ring-${item.id}-${seq}-${item.isRefreshing ? 'r' : 'p'}`}
                        aria-hidden="true"
                        className={`absolute inline-flex h-full w-full rounded-full ${dotColor}`}
                        initial={{scale: 1, opacity: 0.85}}
                        animate={{scale: 2.8, opacity: 0}}
                        transition={{
                          duration: item.isRefreshing ? 0.75 : 0.95,
                          repeat: item.isRefreshing ? Infinity : 0,
                          ease: EASE_OUT_EXPO,
                        }}
                      />
                    )}
                  <span
                    className={`relative inline-flex h-1.5 w-1.5 rounded-full ${dotColor}`}
                  />
                </span>

                {/* Label */}
                <span className="font-semibold text-slate-300 tracking-wide">
                  {item.label}
                </span>

                {/* Animated tabular numeric price value (with shimmer skeleton on initial load) */}
                <span className="relative inline-flex items-baseline gap-0.5 font-mono font-bold tabular-nums text-white overflow-hidden">
                  {item.value === null && item.isRefreshing ? (
                    <span
                      aria-hidden="true"
                      className="inline-block h-3 w-12 rounded bg-white/20 animate-pulse align-middle"
                    />
                  ) : (
                    <>
                      <AnimatePresence mode="popLayout" initial={false}>
                        <motion.span
                          key={`${item.id}-${item.formatted}`}
                          initial={
                            prefersReducedMotion
                              ? false
                              : {
                                  opacity: 0,
                                  y: isUp ? 7 : isDown ? -7 : 4,
                                }
                          }
                          animate={{opacity: 1, y: 0}}
                          exit={
                            prefersReducedMotion
                              ? undefined
                              : {
                                  opacity: 0,
                                  y: isUp ? -7 : isDown ? 7 : -4,
                                }
                          }
                          transition={{duration: 0.2, ease: EASE_OUT_EXPO}}
                          className={`inline-block ${
                            hasFlash
                              ? isUp
                                ? 'text-emerald-300'
                                : 'text-rose-300'
                              : 'text-white'
                          }`}
                        >
                          {item.formatted}
                        </motion.span>
                      </AnimatePresence>
                      {item.unit && (
                        <span className="text-[9px] font-medium text-slate-400">
                          {item.unit}
                        </span>
                      )}
                    </>
                  )}
                </span>

                {/* Secondary quick value (e.g. ACLEDA sell or Diesel) */}
                {item.secondary && (
                  <span className="font-mono text-[10px] tabular-nums text-slate-400 hidden sm:inline">
                    {item.secondary}
                  </span>
                )}

                {/* Directional icon or daily % change */}
                {pctValue !== null ? (
                  <span
                    className={`inline-flex items-center font-mono text-[10px] font-semibold tabular-nums ${
                      pctValue > 0
                        ? 'text-emerald-300'
                        : pctValue < 0
                          ? 'text-rose-300'
                          : 'text-slate-400'
                    }`}
                  >
                    {pctValue > 0 ? (
                      <ArrowUpRight className="w-3 h-3 -mr-0.5" />
                    ) : pctValue < 0 ? (
                      <ArrowDownRight className="w-3 h-3 -mr-0.5" />
                    ) : (
                      <Minus className="w-2.5 h-2.5 mr-0.5" />
                    )}
                    {pctValue > 0 ? '+' : ''}
                    {pctValue.toFixed(2)}%
                  </span>
                ) : hasFlash ? (
                  <span
                    className={`inline-flex items-center ${
                      isUp ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {isUp ? (
                      <ArrowUpRight className="w-3 h-3" />
                    ) : (
                      <ArrowDownRight className="w-3 h-3" />
                    )}
                  </span>
                ) : null}
              </motion.button>
            );
          })}
        </div>

        {/* Timestamp on wide screens */}
        {lastUpdatedLabel && (
          <span className="hidden lg:inline ml-auto pl-3 text-[10px] font-mono tabular-nums text-slate-400 shrink-0 whitespace-nowrap">
            {lastUpdatedLabel}
          </span>
        )}
      </div>
    </motion.div>
  );
}
