'use client';

import React, {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {motion} from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  Coins,
  DollarSign,
  Fuel,
  Loader2,
  Minus,
  Newspaper,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {AppLocale, UI_COPY} from '@/lib/i18n';

interface TickerItem {
  id: string;
  region: 'CAMBODIA' | 'GLOBAL';
  tag: string;
  title: string;
  impact: 'UP' | 'DOWN' | 'NEUTRAL';
  sourceTitle: string;
  sourceUrl: string;
  pubDate?: string;
}

type MarketBias = 'BULLISH' | 'BEARISH' | 'NEUTRAL';

interface AssetNewsImpact {
  bias: MarketBias;
  noteKm: string;
}

interface AiEconomicSummary {
  executiveSummaryKm: string;
  keyTakeawaysKm: string[];
  marketImpacts: {
    gold: AssetNewsImpact;
    fx: AssetNewsImpact;
    fuel: AssetNewsImpact;
  };
  modelUsed: string;
}

interface GroundedSource {
  url: string;
  title?: string;
}

interface MacroNewsResponse {
  ok: boolean;
  region: 'all' | 'cambodia' | 'global';
  query?: string | null;
  grounded?: boolean;
  aiGenerated?: boolean;
  aiErrorCode?: string | null;
  aiError?: string | null;
  summaryText?: string;
  aiSummary?: AiEconomicSummary | null;
  tickerItems?: TickerItem[];
  sources?: GroundedSource[];
  updatedAt?: string;
}

const QUICK_TOPICS: Array<{labelKm: string; labelEn: string; query: string}> = [
  {labelKm: 'Fed & ដុល្លារ', labelEn: 'Fed & USD', query: 'Federal Reserve interest rate USD DXY'},
  {labelKm: 'តម្លៃមាស XAU', labelEn: 'Gold XAU', query: 'gold price XAU/USD outlook today'},
  {labelKm: 'ប្រេង OPEC+', labelEn: 'Oil OPEC+', query: 'Brent crude oil OPEC+ outlook'},
  {labelKm: 'សេដ្ឋកិច្ចកម្ពុជា', labelEn: 'Cambodia Economy', query: 'Cambodia economy NBC USD KHR fuel price'},
];

function formatUpdatedTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
}

function BiasBadge({
  bias,
  bullishLabel,
  bearishLabel,
  neutralLabel,
}: {
  bias: MarketBias;
  bullishLabel: string;
  bearishLabel: string;
  neutralLabel: string;
}) {
  if (bias === 'BULLISH') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
        <TrendingUp className="h-3 w-3" />
        {bullishLabel}
      </span>
    );
  }
  if (bias === 'BEARISH') {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
        <TrendingDown className="h-3 w-3" />
        {bearishLabel}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-200/80 dark:bg-slate-700 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
      <Minus className="h-3 w-3" />
      {neutralLabel}
    </span>
  );
}

export default function KhmerNewsFeedCard({locale}: {locale: AppLocale}) {
  const t = UI_COPY[locale];
  const [region, setRegion] = useState<'ALL' | 'CAMBODIA' | 'GLOBAL'>('ALL');
  const [searchInput, setSearchInput] = useState<string>('');
  const [activeQuery, setActiveQuery] = useState<string>('');
  const [news, setNews] = useState<MacroNewsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const loadNews = useCallback(
    async (opts?: {query?: string; refresh?: boolean; reg?: 'ALL' | 'CAMBODIA' | 'GLOBAL'}) => {
      const targetRegion = (opts?.reg ?? region).toLowerCase();
      const targetQuery = (opts?.query ?? activeQuery).trim();
      const params = new URLSearchParams({region: targetRegion});
      if (targetQuery) params.set('q', targetQuery);
      if (opts?.refresh) params.set('refresh', '1');

      setLoading(true);
      try {
        const r = await fetch(`/api/macro-news-grounded?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const json = (await r.json()) as MacroNewsResponse;
        if (json?.ok) setNews(json);
      } catch {
        setNews((prev) =>
          prev
            ? {
                ...prev,
                aiError:
                  locale === 'km'
                    ? 'មិនអាចទាញព័ត៌មានសេដ្ឋកិច្ចបានទេ សូមសាកល្បងម្ដងទៀត។'
                    : 'Unable to reach economic news service. Please try again.',
              }
            : {
                ok: false,
                region: 'all',
                aiError:
                  locale === 'km'
                    ? 'មិនអាចទាញព័ត៌មានសេដ្ឋកិច្ចបានទេ សូមសាកល្បងម្ដងទៀត។'
                    : 'Unable to reach economic news service. Please try again.',
                tickerItems: [],
              }
        );
      } finally {
        setLoading(false);
      }
    },
    [activeQuery, locale, region]
  );

  useEffect(() => {
    let cancelled = false;
    fetch('/api/macro-news-grounded?region=all', {cache: 'no-store'})
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as MacroNewsResponse;
      })
      .then((json) => {
        if (!cancelled && json?.ok) setNews(json);
      })
      .catch(() => {
        // leave empty state cleanly
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmitSearch = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim();
    setActiveQuery(cleaned);
    void loadNews({query: cleaned, refresh: false});
  };

  const handleQuickTopic = (q: string) => {
    setSearchInput(q);
    setActiveQuery(q);
    void loadNews({query: q, refresh: false});
  };

  const handleRegionChange = (next: 'ALL' | 'CAMBODIA' | 'GLOBAL') => {
    setRegion(next);
    setActiveQuery('');
    setSearchInput('');
    void loadNews({reg: next, query: ''});
  };

  const items = useMemo(() => {
    const all = news?.tickerItems || [];
    if (activeQuery || region === 'ALL') return all.slice(0, 8);
    return all.filter((i) => i.region === region).slice(0, 8);
  }, [news, region, activeQuery]);

  const executiveText = news?.aiSummary?.executiveSummaryKm || news?.summaryText || '';
  const takeaways = news?.aiSummary?.keyTakeawaysKm || [];
  const impacts = news?.aiSummary?.marketImpacts || null;
  const updatedTime = formatUpdatedTime(news?.updatedAt);

  return (
    <motion.section
      initial={{opacity: 0, y: 12}}
      animate={{opacity: 1, y: 0}}
      transition={{duration: 0.28}}
      className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm space-y-4"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500/20 to-sky-500/20 text-amber-600 dark:text-amber-400">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                {t.newsTitle}
              </h2>
              {news?.aiGenerated ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                  <Sparkles className="h-2.5 w-2.5" />
                  {news.grounded ? t.newsAiBadge : t.newsAiReadyBadge}
                </span>
              ) : news && (
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                  <Newspaper className="h-2.5 w-2.5" />
                  {t.newsRssBadge}
                </span>
              )}
              {updatedTime && (
                <span className="text-[10px] text-slate-400 font-mono">
                  {updatedTime}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t.newsSub}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px]">
            {([
              {id: 'ALL', label: t.newsAll},
              {id: 'CAMBODIA', label: t.newsCambodia},
              {id: 'GLOBAL', label: t.newsGlobal},
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleRegionChange(opt.id)}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                  region === opt.id && !activeQuery
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadNews({refresh: true})}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t.newsRefreshAi}</span>
          </button>
        </div>
      </div>

      {/* Topic Search + Quick Topic Chips */}
      <div className="space-y-2">
        <form onSubmit={handleSubmitSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={t.newsSearchPlaceholder}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t.newsSearchBtn}</span>
          </button>
        </form>
        <div className="flex flex-wrap items-center gap-1.5">
          {QUICK_TOPICS.map((topic) => {
            const isActive = activeQuery === topic.query;
            return (
              <button
                key={topic.query}
                type="button"
                onClick={() => handleQuickTopic(topic.query)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700/80 bg-slate-50/60 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300 hover:border-amber-400/70'
                }`}
              >
                {locale === 'km' ? topic.labelKm : topic.labelEn}
              </button>
            );
          })}
          {activeQuery && (
            <button
              type="button"
              onClick={() => {
                setActiveQuery('');
                setSearchInput('');
                void loadNews({query: ''});
              }}
              className="rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
            >
              {locale === 'km' ? 'សម្អាត' : 'Clear'}
            </button>
          )}
        </div>
      </div>

      {/* Honest AI Status / Quota Notice */}
      {news?.aiError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-300/70 dark:border-amber-500/35 bg-amber-50/80 dark:bg-amber-500/10 px-3 py-2.5 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{news.aiError}</span>
        </div>
      )}

      {/* Executive Summary Box */}
      {executiveText && (
        <div className="rounded-xl border border-sky-200/80 dark:border-sky-500/30 bg-gradient-to-br from-sky-50/80 via-white to-amber-50/50 dark:from-sky-950/30 dark:via-slate-900 dark:to-amber-950/20 p-3.5 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>{t.newsExecutiveTitle}</span>
            {activeQuery && (
              <span className="font-normal text-slate-500 dark:text-slate-400">
                · «{activeQuery}»
              </span>
            )}
          </div>
          <p className="text-xs sm:text-[13px] text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
            {executiveText}
          </p>

          {takeaways.length > 0 && (
            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700/60 space-y-1.5">
              <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                {t.newsTakeawaysTitle}
              </p>
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-200">
                {takeaways.map((point, idx) => (
                  <li key={idx} className="flex items-start gap-2 leading-relaxed">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* 3-Column Market Impact Breakdown (when AI summary produced it) */}
      {impacts && (impacts.gold.noteKm || impacts.fx.noteKm || impacts.fuel.noteKm) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {[
            {
              key: 'gold',
              label: t.newsImpactGold,
              data: impacts.gold,
              icon: Coins,
              accent: 'text-amber-600 dark:text-amber-400 bg-amber-500/10',
            },
            {
              key: 'fx',
              label: t.newsImpactFx,
              data: impacts.fx,
              icon: DollarSign,
              accent: 'text-blue-600 dark:text-blue-400 bg-blue-500/10',
            },
            {
              key: 'fuel',
              label: t.newsImpactFuel,
              data: impacts.fuel,
              icon: Fuel,
              accent: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10',
            },
          ].map(({key, label, data, icon: Icon, accent}) => (
            <div
              key={key}
              className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className={`inline-flex h-6 w-6 items-center justify-center rounded-lg ${accent}`}>
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                    {label}
                  </span>
                </div>
                <BiasBadge
                  bias={data.bias}
                  bullishLabel={t.newsBiasBullish}
                  bearishLabel={t.newsBiasBearish}
                  neutralLabel={t.newsBiasNeutral}
                />
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                {data.noteKm || '--'}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Headlines Grid */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
          <Newspaper className="h-3.5 w-3.5 text-sky-500" />
          <span>{t.newsHeadlinesTitle}</span>
        </div>

        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
            <span>{t.newsLoading}</span>
          </div>
        ) : items.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">{t.newsEmpty}</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {items.map((item) => (
              <a
                key={item.id}
                href={item.sourceUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="group rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-amber-400/70 p-3 transition-colors flex flex-col justify-between gap-2"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold">
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      {item.region === 'CAMBODIA' ? t.newsCambodia : t.newsGlobal} · {item.sourceTitle}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 ${
                        item.impact === 'UP'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : item.impact === 'DOWN'
                            ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {item.impact === 'UP' && <TrendingUp className="h-2.5 w-2.5" />}
                      {item.impact === 'DOWN' && <TrendingDown className="h-2.5 w-2.5" />}
                      {item.impact}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-900 dark:text-slate-100 leading-snug group-hover:text-amber-700 dark:group-hover:text-amber-300">
                    {item.title}
                  </p>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>{item.pubDate || ''}</span>
                  <ArrowUpRight className="h-3 w-3 opacity-60 group-hover:opacity-100" />
                </div>
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Verified Source Citations */}
      {news?.sources && news.sources.length > 0 && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-semibold text-slate-400 mr-1">
            {t.newsSourcesTitle}:
          </span>
          {news.sources.slice(0, 6).map((src, i) => (
            <a
              key={`${src.url}-${i}`}
              href={src.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700/80 px-2 py-0.5 text-[10px] text-slate-600 dark:text-slate-300 hover:border-amber-400 hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
            >
              <span className="truncate max-w-[140px]">{src.title || src.url}</span>
              <ArrowUpRight className="h-2.5 w-2.5 shrink-0" />
            </a>
          ))}
        </div>
      )}
    </motion.section>
  );
}
