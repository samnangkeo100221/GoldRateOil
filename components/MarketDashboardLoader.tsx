'use client';

import React, {useCallback, useEffect, useState} from 'react';
import dynamic from 'next/dynamic';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  Clock,
  Coins,
  DollarSign,
  Fuel,
  Globe,
  Landmark,
  Newspaper,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {motion} from 'motion/react';
import MarketChartsPanel from '@/components/MarketChartsPanel';
import PriceAlertsCard from '@/components/PriceAlertsCard';
import EconomicNewsPage from '@/components/EconomicNewsPage';
import {AppLocale, UI_COPY} from '@/lib/i18n';

const OZ_TO_TAEL = 37.5 / 31.1034768;
const LANG_STORAGE_KEY = 'goldrateoil_lang';

interface AutoCheckSnapshot {
  ok: boolean;
  checkedAt?: string;
  marketsOpen?: boolean;
  current?: {
    forex?: {
      acledaBuy?: number | null;
      acledaSell?: number | null;
      acledaAsOf?: string | null;
      nbcRate?: number | null;
      interRate?: number | null;
    };
    goldOz?: number | null;
    fuel?: {
      brent?: number | null;
      brentChangePct?: number | null;
      wti?: number | null;
      khEa92?: number | null;
      khEa95?: number | null;
      ea95Verified?: boolean;
      khDiesel?: number | null;
      khSource?: string | null;
      khAsOf?: string | null;
      mocAnnouncementUrl?: string | null;
    };
  };
  analysis?: {
    session?: string;
    forex?: {
      acledaSpread?: number | null;
      acledaNote?: string;
      gap?: number | null;
      changePct?: number | null;
      rsi?: number | null;
      rsiBar?: string;
      forecastLabel?: string;
      forecastConf?: number;
      trend?: string;
      targetRate?: number | null;
      ictSig?: string;
      ictLine?: string;
      action?: string;
      riskLabel?: string;
      riskNote?: string;
    };
    gold?: {
      changePct?: number | null;
      delta?: number | null;
      rsi?: number | null;
      rsiBar?: string;
      forecastLabel?: string;
      forecastConf?: number;
      trend?: string;
      targetPrice?: number | null;
      ictSig?: string;
      ictLine?: string;
      planLabel?: string;
      riskLabel?: string;
      riskNote?: string;
    };
    fuel?: {
      khGasoline?: number | null;
      khDiesel?: number | null;
      dieselSpread?: number | null;
      domesticNote?: string;
      brentChangePct?: number | null;
      forecastLabel?: string;
      riskLabel?: string;
      riskNote?: string;
    };
  };
  hybridAiQuota?: {
    dayKey: string;
    fx: string;
    gold: string;
    fuel: string;
  };
}

function DashboardSkeleton() {
  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
      aria-busy="true"
    >
      <div className="bg-[#0D253F] border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-white/10 animate-pulse" />
            <div className="space-y-1.5">
              <div className="h-4 w-44 rounded bg-white/15 animate-pulse" />
              <div className="h-2.5 w-28 rounded bg-white/10 animate-pulse" />
            </div>
          </div>
          <div className="h-8 w-36 rounded-lg bg-white/10 animate-pulse" />
        </div>
      </div>
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({length: 4}).map((_, i) => (
            <div
              key={i}
              className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
        <div className="h-96 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </main>
    </div>
  );
}

const FullMarketDashboard = dynamic(() => import('@/components/MarketDashboard'), {
  ssr: false,
  loading: () => <DashboardSkeleton />,
});

function fmtMoney(v: number | null | undefined, digits = 2): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '--';
  return `$${v.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function fmtKhr(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '--';
  return `${Math.round(v).toLocaleString('en-US')} ៛`;
}

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'km';
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    return saved === 'en' ? 'en' : 'km';
  } catch {
    return 'km';
  }
}

function RsiMeter({value, locale}: {value: number | null | undefined; locale: AppLocale}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return <span className="font-mono text-xs text-slate-400">--</span>;
  }
  const pct = Math.max(0, Math.min(100, value));
  const color =
    value >= 70 ? 'bg-rose-500' : value <= 30 ? 'bg-emerald-500' : 'bg-amber-500';
  const label =
    locale === 'km'
      ? value >= 70
        ? 'ទិញជ្រុល (OB)'
        : value <= 30
          ? 'លក់ជ្រុល (OS)'
          : 'តុល្យភាព'
      : value >= 70
        ? 'Overbought'
        : value <= 30
          ? 'Oversold'
          : 'Neutral';
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-500 dark:text-slate-400">RSI (14) · {label}</span>
        <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
          {value.toFixed(1)}%
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${color}`}
          style={{width: `${pct}%`}}
        />
      </div>
    </div>
  );
}

export function MarketDashboard({
  onOpenFullWorkspace,
  locale,
  onToggleLocale,
}: {
  onOpenFullWorkspace?: () => void;
  locale: AppLocale;
  onToggleLocale: () => void;
}) {
  const t = UI_COPY[locale];
  const [snapshot, setSnapshot] = useState<AutoCheckSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [ictTab, setIctTab] = useState<'gold' | 'forex' | 'fuel'>('gold');
  const [view, setView] = useState<'overview' | 'news'>('overview');

  const fetchLive = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const resp = await fetch('/api/telegram/auto-check?dryRun=1', {cache: 'no-store'});
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as AutoCheckSnapshot;
      if (!json?.ok) throw new Error('Invalid snapshot');
      setSnapshot(json);
      setError(null);
    } catch {
      setError(t.loadErr);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t.loadErr]);

  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      fetch('/api/telegram/auto-check?dryRun=1', {cache: 'no-store'})
        .then(async (resp) => {
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          return (await resp.json()) as AutoCheckSnapshot;
        })
        .then((json) => {
          if (cancelled) return;
          if (!json?.ok) throw new Error('Invalid snapshot');
          setSnapshot(json);
          setError(null);
        })
        .catch(() => {
          if (cancelled) return;
          setError(UI_COPY[locale].loadErr);
        })
        .finally(() => {
          if (!cancelled) {
            setLoading(false);
            setRefreshing(false);
          }
        });
    };
    poll();
    const id = window.setInterval(poll, 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [locale]);

  const fx = snapshot?.current?.forex;
  const fuel = snapshot?.current?.fuel;
  const goldOz =
    typeof snapshot?.current?.goldOz === 'number' ? snapshot.current.goldOz : null;
  const goldTaelUsd = goldOz !== null ? Number((goldOz * OZ_TO_TAEL).toFixed(2)) : null;
  const goldChiUsd = goldTaelUsd !== null ? Number((goldTaelUsd / 10).toFixed(2)) : null;
  const usdKhrRef = fx?.acledaSell ?? fx?.interRate ?? null;
  const goldTaelKhr =
    goldTaelUsd !== null && typeof usdKhrRef === 'number' && usdKhrRef > 0
      ? goldTaelUsd * usdKhrRef
      : null;
  const acledaSpread =
    typeof fx?.acledaBuy === 'number' && typeof fx?.acledaSell === 'number'
      ? Math.round(fx.acledaSell - fx.acledaBuy)
      : null;
  const brentPct =
    typeof fuel?.brentChangePct === 'number' && Number.isFinite(fuel.brentChangePct)
      ? fuel.brentChangePct
      : null;

  const isCachedMoc = Boolean(fuel?.khSource && fuel.khSource.includes('រក្សាទុកចុងក្រោយ'));
  const isFallbackFuel = Boolean(fuel?.khSource && /GlobalPetrolPrices/i.test(fuel.khSource));

  const goldA = snapshot?.analysis?.gold;
  const fxA = snapshot?.analysis?.forex;
  const fuelA = snapshot?.analysis?.fuel;

  if (loading && !snapshot) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-[#0D253F] text-white border-b border-white/10 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-slate-950 shadow-sm">
              <Coins className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-sm sm:text-base font-bold tracking-tight">
                {t.brandTitle}
              </h1>
              <p className="truncate text-[11px] text-slate-300 hidden sm:block">
                {t.brandSub}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleLocale}
              className="inline-flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-bold transition-colors"
              aria-label="Toggle language"
            >
              <Globe className="h-3.5 w-3.5 text-amber-300" />
              <span>{locale === 'km' ? 'KH | EN' : 'EN | KH'}</span>
            </button>
            <button
              type="button"
              onClick={() => void fetchLive(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span className="hidden md:inline">{t.refresh}</span>
            </button>
            {onOpenFullWorkspace && (
              <button
                type="button"
                onClick={onOpenFullWorkspace}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 px-2.5 sm:px-3 py-1.5 text-xs font-bold transition-colors shadow-sm"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t.workspaceBtn}</span>
              </button>
            )}
          </div>
        </div>

        {/* Dedicated Page Switcher: Market Overview | Economic News */}
        <div className="border-t border-white/10 bg-slate-950/30">
          <div
            role="tablist"
            aria-label={locale === 'km' ? 'ប្តូរទំព័រ' : 'Switch page'}
            className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center gap-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === 'overview'}
              onClick={() => setView('overview')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                view === 'overview'
                  ? 'bg-amber-400 text-slate-950 shadow-sm'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>{locale === 'km' ? 'ទិដ្ឋភាពទីផ្សារ' : 'Market Overview'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === 'news'}
              onClick={() => setView('news')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-bold transition-colors cursor-pointer ${
                view === 'news'
                  ? 'bg-sky-400 text-slate-950 shadow-sm'
                  : 'text-slate-200 hover:bg-white/10'
              }`}
            >
              <Newspaper className="h-3.5 w-3.5" />
              <span>{locale === 'km' ? 'ព័ត៌មានសេដ្ឋកិច្ច' : 'Economic News'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {view === 'news' ? (
          <EconomicNewsPage locale={locale} />
        ) : (
          <>
        {/* Session & Quota Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <Activity className="h-3.5 w-3.5 text-emerald-500" />
              {t.sessionLabel}: {snapshot?.analysis?.session || '--'}
            </span>
            {snapshot?.checkedAt && (
              <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-mono">
                <Clock className="h-3 w-3" />
                {snapshot.checkedAt}
              </span>
            )}
          </div>
          {snapshot?.hybridAiQuota && (
            <div className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
              {t.aiToday}: {t.fxShort} {snapshot.hybridAiQuota.fx} · {t.goldShort}{' '}
              {snapshot.hybridAiQuota.gold} · {t.fuelShort} {snapshot.hybridAiQuota.fuel}
            </div>
          )}
        </div>

        {error && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchLive(true)}
              className="font-semibold underline underline-offset-2 shrink-0"
            >
              {t.retry}
            </button>
          </div>
        )}

        {/* 4 Live Tracking Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: International Gold */}
          <motion.div
            initial={{opacity: 0, y: 6}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.22}}
            className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.cardGoldIntl}
              </span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
                <Coins className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2.5">
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {fmtMoney(goldOz)}
                <span className="ml-1 text-xs font-normal text-slate-400">/ oz</span>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs">
                {typeof goldA?.delta === 'number' && (
                  <span
                    className={`inline-flex items-center gap-0.5 font-mono font-semibold ${
                      goldA.delta >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {goldA.delta >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {goldA.delta >= 0 ? '+' : ''}
                    {goldA.delta.toFixed(2)}$
                  </span>
                )}
                {goldA?.planLabel && (
                  <span className="text-slate-500 dark:text-slate-400">{goldA.planLabel}</span>
                )}
              </div>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 truncate">
              {t.cardGoldSource}
            </div>
          </motion.div>

          {/* Card 2: Local Cambodia Gold */}
          <motion.div
            initial={{opacity: 0, y: 6}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.25, delay: 0.04}}
            className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.cardGoldLocal}
              </span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Landmark className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2.5">
              <div className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {fmtMoney(goldTaelUsd)}
                <span className="ml-1 text-xs font-normal text-slate-400">{t.perTael}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-mono font-semibold tabular-nums">
                  {t.oneChi} ≈ {fmtMoney(goldChiUsd)}
                </span>
                {goldTaelKhr !== null && (
                  <span className="font-mono text-[11px] text-slate-400">
                    ≈ {(goldTaelKhr / 1_000_000).toFixed(2)}M ៛
                  </span>
                )}
              </div>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400">
              {t.cardGoldFormula}
            </div>
          </motion.div>

          {/* Card 3: USD/KHR & ACLEDA Bank */}
          <motion.div
            initial={{opacity: 0, y: 6}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.28, delay: 0.08}}
            className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.cardFxTitle}
              </span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-400">
                <DollarSign className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">{t.acledaBuySell}</span>
                <span className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                  {typeof fx?.acledaBuy === 'number' && typeof fx?.acledaSell === 'number'
                    ? `${Math.round(fx.acledaBuy).toLocaleString()} / ${Math.round(fx.acledaSell).toLocaleString()} ៛`
                    : '--'}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">{t.interForex}</span>
                <span className="font-mono font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                  {typeof fx?.interRate === 'number' ? `${fx.interRate.toFixed(2)} ៛` : '--'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Spread: {acledaSpread !== null ? `${acledaSpread}៛` : '--'}</span>
                {typeof fx?.nbcRate === 'number' && <span>NBC: {fmtKhr(fx.nbcRate)}</span>}
              </div>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 truncate">
              {fx?.acledaAsOf ? `ACLEDA: ${fx.acledaAsOf}` : t.acledaSrcFallback}
            </div>
          </motion.div>

          {/* Card 4: Local Cambodia Fuel (MoC) & Brent */}
          <motion.div
            initial={{opacity: 0, y: 6}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.31, delay: 0.12}}
            className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm flex flex-col justify-between"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {t.cardFuelTitle}
              </span>
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400">
                <Fuel className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-2.5 space-y-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">{t.ea92Diesel}</span>
                <span className="font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                  {typeof fuel?.khEa92 === 'number' ? Math.round(fuel.khEa92).toLocaleString() : '--'} /{' '}
                  {typeof fuel?.khDiesel === 'number' ? Math.round(fuel.khDiesel).toLocaleString() : '--'} ៛
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>EA95</span>
                <span className="truncate max-w-[160px] text-right">
                  {fuel?.ea95Verified && typeof fuel?.khEa95 === 'number'
                    ? fmtKhr(fuel.khEa95)
                    : t.ea95NotInMoc}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Brent</span>
                <span className="font-mono font-semibold tabular-nums">
                  {fmtMoney(fuel?.brent)}{' '}
                  {brentPct !== null && (
                    <span
                      className={
                        brentPct >= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }
                    >
                      ({brentPct >= 0 ? '+' : ''}
                      {brentPct.toFixed(2)}%)
                    </span>
                  )}
                </span>
              </div>
            </div>
            <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
              <span
                className={`truncate ${
                  isCachedMoc
                    ? 'text-amber-600 dark:text-amber-400 font-medium'
                    : isFallbackFuel
                      ? 'text-rose-500 dark:text-rose-400 font-medium'
                      : 'text-slate-400'
                }`}
              >
                {isCachedMoc
                  ? `${t.lastVerifiedBadge}${fuel?.khAsOf ? ` · ${fuel.khAsOf}` : ''}`
                  : isFallbackFuel
                    ? `${t.fallbackBadge}: ${fuel?.khSource}`
                    : fuel?.khSource || 'ក្រសួងពាណិជ្ជកម្ម (MOC)'}
              </span>
              {fuel?.mocAnnouncementUrl && (
                <a
                  href={fuel.mocAnnouncementUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 hover:underline shrink-0"
                >
                  MoC <ArrowUpRight className="h-3 w-3" />
                </a>
              )}
            </div>
          </motion.div>
        </div>

        {/* Main Section: Unified Interactive Charts (Gold, USD/KHR, Brent/WTI) + ICT Technical Analysis */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2">
            <MarketChartsPanel
              locale={locale}
              usdKhrOverride={usdKhrRef}
              acledaBuy={fx?.acledaBuy}
              acledaSell={fx?.acledaSell}
              khEa92={fuel?.khEa92}
              khDiesel={fuel?.khDiesel}
              khAsOf={fuel?.khAsOf}
            />
          </div>

          {/* ICT Technical Analysis Card */}
          <motion.section
            initial={{opacity: 0, y: 8}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.3, delay: 0.06}}
            className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm flex flex-col"
          >
            <div className="flex items-center gap-2 mb-3">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0D253F]/10 dark:bg-amber-500/15 text-[#0D253F] dark:text-amber-400">
                <ShieldAlert className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {t.ictTitle}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t.ictSub}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 mb-4">
              {([
                {id: 'gold', label: t.tabGold},
                {id: 'forex', label: t.tabForex},
                {id: 'fuel', label: t.tabFuel},
              ] as const).map((tab) => {
                const active = ictTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setIctTab(tab.id)}
                    className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {ictTab === 'gold' && (
              <div className="space-y-3.5 text-xs flex-1">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">{t.mathForecast}</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {goldA?.forecastLabel || '--'} ({goldA?.forecastConf ?? 0}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">{t.risk}</span>
                    <span className="font-semibold">{goldA?.riskLabel || '--'}</span>
                  </div>
                  {goldA?.riskNote && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {goldA.riskNote}
                    </p>
                  )}
                </div>

                <RsiMeter value={goldA?.rsi} locale={locale} />

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t.ictSignal} ({snapshot?.analysis?.session || '--'})
                  </div>
                  <p className="font-mono text-xs text-slate-800 dark:text-slate-100 leading-relaxed">
                    {goldA?.ictLine || t.noIctSignal}
                  </p>
                </div>

                <div className="mt-auto rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/30 p-3">
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">{t.actionPlan}</div>
                  <div className="mt-0.5 flex items-baseline justify-between gap-2">
                    <span className="font-bold text-amber-900 dark:text-amber-200">
                      {goldA?.planLabel || '--'}
                    </span>
                    {typeof goldA?.targetPrice === 'number' && (
                      <span className="font-mono text-xs text-amber-800 dark:text-amber-300">
                        {t.target}: {fmtMoney(goldA.targetPrice)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            )}

            {ictTab === 'forex' && (
              <div className="space-y-3.5 text-xs flex-1">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">{t.mathForecast}</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {fxA?.forecastLabel || '--'} ({fxA?.forecastConf ?? 0}%)
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">{t.risk}</span>
                    <span className="font-semibold">{fxA?.riskLabel || '--'}</span>
                  </div>
                  {fxA?.riskNote && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {fxA.riskNote}
                    </p>
                  )}
                </div>

                {fxA?.acledaNote && (
                  <div className="rounded-xl border border-sky-200/80 dark:border-sky-500/30 bg-sky-50/70 dark:bg-sky-500/10 p-3">
                    <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-300 mb-1">
                      {t.acledaAnalysis}
                    </div>
                    <p className="text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed">
                      {fxA.acledaNote}
                    </p>
                  </div>
                )}

                <RsiMeter value={fxA?.rsi} locale={locale} />

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-1">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {t.ictSignal}
                  </div>
                  <p className="font-mono text-xs text-slate-800 dark:text-slate-100 leading-relaxed">
                    {fxA?.ictLine || '--'}
                  </p>
                </div>

                <div className="mt-auto rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/30 p-3">
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-300">{t.advice}</div>
                  <div className="mt-0.5 font-bold text-emerald-900 dark:text-emerald-200">
                    {fxA?.action || '--'}
                  </div>
                </div>
              </div>
            )}

            {ictTab === 'fuel' && (
              <div className="space-y-3.5 text-xs flex-1">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">{t.fuelForecast}</span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {fuelA?.forecastLabel || '--'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">{t.risk}</span>
                    <span className="font-semibold">{fuelA?.riskLabel || '--'}</span>
                  </div>
                  {fuelA?.riskNote && (
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {fuelA.riskNote}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-rose-200/80 dark:border-rose-500/30 bg-rose-50/70 dark:bg-rose-500/10 p-3 space-y-1">
                  <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                    {t.domesticFuelAnalysis}
                  </div>
                  <p className="text-[11px] text-slate-800 dark:text-slate-200 leading-relaxed">
                    {fuelA?.domesticNote || t.noDomesticFuel}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/80 p-3 space-y-1.5 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{t.ea92Label}</span>
                    <span className="font-mono font-semibold">{fmtKhr(fuel?.khEa92)}/L</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{t.dieselLabel}</span>
                    <span className="font-mono font-semibold">{fmtKhr(fuel?.khDiesel)}/L</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{t.wtiLabel}</span>
                    <span className="font-mono font-semibold">{fmtMoney(fuel?.wti)}</span>
                  </div>
                  {fuel?.khAsOf && (
                    <div className="pt-1 border-t border-slate-100 dark:border-slate-800 text-slate-400">
                      {fuel.khAsOf}
                    </div>
                  )}
                </div>
              </div>
            )}
          </motion.section>
        </div>

        {/* Price-Target Alerts (Apps Script Telegram sender) */}
        <PriceAlertsCard
          locale={locale}
          values={{
            goldOz,
            acledaBuy: fx?.acledaBuy ?? null,
            acledaSell: fx?.acledaSell ?? null,
            interRate: fx?.interRate ?? null,
            brent: fuel?.brent ?? null,
            khEa92: fuel?.khEa92 ?? null,
            khDiesel: fuel?.khDiesel ?? null,
          }}
        />

        {/* Compact Link Card to Dedicated Economic News Page */}
        <section className="rounded-2xl border border-sky-200/80 dark:border-sky-800/60 bg-sky-50/70 dark:bg-sky-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
              <Newspaper className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {locale === 'km'
                  ? 'ព័ត៌មានសេដ្ឋកិច្ចផ្លូវការ (ខ្មែរ និងអន្តរជាតិ)'
                  : 'Official Economic & Commodity News'}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {locale === 'km'
                  ? 'ប្រេង អង្ករ/ស្រូវ ជីកសិកម្ម ផលិតផលកសិកម្ម មាស និង USD/KHR — បកប្រែជាភាសាខ្មែរពីប្រភពផ្លូវការ'
                  : 'Fuel, rice, fertilizer, agriculture, gold & USD/KHR — verified official sources translated to Khmer'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setView('news');
              window.scrollTo({top: 0, behavior: 'smooth'});
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white px-3.5 py-2 text-xs font-bold transition-colors shrink-0 cursor-pointer"
          >
            <span>{locale === 'km' ? 'បើកទំព័រព័ត៌មាន' : 'Open News Page'}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </section>
          </>
        )}

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>{t.footerSource}</span>
          {onOpenFullWorkspace && (
            <button
              type="button"
              onClick={onOpenFullWorkspace}
              className="font-semibold text-amber-600 dark:text-amber-400 hover:underline"
            >
              {t.footerOpenFull}
            </button>
          )}
        </footer>
      </main>
    </div>
  );
}

export default function MarketDashboardLoader() {
  const [showFullWorkspace, setShowFullWorkspace] = useState(false);
  const [locale, setLocale] = useState<AppLocale>(() => readInitialLocale());

  const toggleLocale = () => {
    setLocale((prev) => {
      const next = prev === 'km' ? 'en' : 'km';
      try {
        window.localStorage.setItem(LANG_STORAGE_KEY, next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const t = UI_COPY[locale];

  if (showFullWorkspace) {
    return (
      <div className="min-h-screen">
        <div className="bg-[#0D253F] border-b border-white/10 px-4 py-1.5 flex items-center justify-between text-xs text-slate-200">
          <button
            type="button"
            onClick={() => setShowFullWorkspace(false)}
            className="inline-flex items-center gap-1.5 font-semibold text-amber-300 hover:text-amber-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{t.backBtn}</span>
          </button>
          <span className="text-[11px] text-slate-400">{t.advancedTag}</span>
        </div>
        <FullMarketDashboard />
      </div>
    );
  }

  return (
    <MarketDashboard
      onOpenFullWorkspace={() => setShowFullWorkspace(true)}
      locale={locale}
      onToggleLocale={toggleLocale}
    />
  );
}
