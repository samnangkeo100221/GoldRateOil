'use client';

import React, {useCallback, useEffect, useState} from 'react';
import {motion, AnimatePresence, useReducedMotion} from 'motion/react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Loader2,
  Minus,
  Newspaper,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

interface GroundedSource {
  url: string;
  title?: string;
}

interface MacroTickerItem {
  id: string;
  region: 'CAMBODIA' | 'GLOBAL';
  tag: string;
  title: string;
  impact: 'UP' | 'DOWN' | 'NEUTRAL';
  sourceTitle: string;
  sourceUrl: string;
  pubDate?: string;
}

interface MacroNewsPayload {
  ok: boolean;
  region: 'all' | 'cambodia' | 'global';
  query: string | null;
  grounded: boolean;
  summaryText: string;
  tickerItems: MacroTickerItem[];
  sources: GroundedSource[];
  updatedAt: string;
}

const SUGGESTED_QUERIES = [
  'NBC Cambodia USD/KHR',
  'Cambodia retail fuel price MOC',
  'Federal Reserve interest rate',
  'Gold XAU/USD outlook',
  'Brent crude oil OPEC+',
];

function impactIcon(impact: MacroTickerItem['impact']) {
  if (impact === 'UP') return <TrendingUp className="h-3 w-3 text-emerald-400 shrink-0" />;
  if (impact === 'DOWN') return <TrendingDown className="h-3 w-3 text-rose-400 shrink-0" />;
  return <Minus className="h-3 w-3 text-slate-400 shrink-0" />;
}

export default function MacroNewsTicker() {
  const prefersReducedMotion = useReducedMotion();
  const [region, setRegion] = useState<'all' | 'cambodia' | 'global'>('all');
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [paused, setPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<MacroNewsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadNews = useCallback(
    async (
      targetRegion: 'all' | 'cambodia' | 'global',
      q: string,
      forceRefresh = false
    ) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        params.set('region', targetRegion);
        if (q.trim()) params.set('q', q.trim());
        if (forceRefresh) params.set('refresh', '1');
        const resp = await fetch(`/api/macro-news-grounded?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const json = (await resp.json()) as MacroNewsPayload;
        if (!json.ok) throw new Error('Bad payload');
        setData(json);
      } catch {
        setError('មិនអាចទាញព័ត៌មានម៉ាក្រូសេដ្ឋកិច្ចបានទេ សូមសាកល្បងម្ដងទៀត។');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams();
        params.set('region', region);
        if (activeQuery.trim()) params.set('q', activeQuery.trim());
        const resp = await fetch(`/api/macro-news-grounded?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const json = (await resp.json()) as MacroNewsPayload;
        if (!json.ok) throw new Error('Bad payload');
        if (!cancelled) {
          setData(json);
          setError(null);
        }
      } catch {
        if (!cancelled) {
          setError('មិនអាចទាញព័ត៌មានម៉ាក្រូសេដ្ឋកិច្ចបានទេ សូមសាកល្បងម្ដងទៀត។');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [region, activeQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim();
    setActiveQuery(cleaned);
    setExpanded(true);
  };

  const tickerItems = data?.tickerItems ?? [];
  // Duplicate items for seamless infinite marquee loop when enough items exist
  const marqueeList =
    tickerItems.length > 0 ? [...tickerItems, ...tickerItems] : [];

  return (
    <motion.section
      initial={prefersReducedMotion ? false : {opacity: 0, y: -4}}
      animate={{opacity: 1, y: 0}}
      transition={{duration: 0.24, delay: 0.06, ease: [0.16, 1, 0.3, 1]}}
      className="border-b border-slate-800 bg-[#0B1220] text-slate-100"
    >
      {/* Slim Live Scrolling Ticker Strip */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-10 flex items-center gap-2.5 overflow-hidden">
        {/* Live Grounded Badge */}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[10px] font-bold tracking-wide text-rose-200 shrink-0 hover:bg-rose-500/25 transition cursor-pointer"
          title="បើក/បិទ ព័ត៌មានម៉ាក្រូសេដ្ឋកិច្ច និង Search Grounding"
        >
          <span className="relative flex h-2 w-2 items-center justify-center shrink-0">
            {!prefersReducedMotion && (
              <motion.span
                key={data?.updatedAt || (loading ? 'loading' : 'idle')}
                aria-hidden="true"
                className={`absolute inline-flex h-full w-full rounded-full ${
                  loading ? 'bg-amber-400' : 'bg-rose-400'
                }`}
                initial={{scale: 1, opacity: 0.85}}
                animate={{scale: [1, 2.3], opacity: [0.8, 0]}}
                transition={{
                  duration: loading ? 0.9 : 2.0,
                  repeat: Infinity,
                  ease: 'easeOut',
                }}
              />
            )}
            <span
              className={`relative h-1.5 w-1.5 rounded-full ${
                loading ? 'bg-amber-300' : 'bg-rose-400'
              }`}
            />
          </span>
          <span>{data?.grounded ? 'LIVE · SEARCH' : 'LIVE NEWS'}</span>
        </button>

        {/* Scrolling Headlines */}
        <div
          className="relative flex-1 overflow-hidden h-full flex items-center"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
        >
          {loading && tickerItems.length === 0 ? (
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
              កំពុងទាញព័ត៌មានម៉ាក្រូសេដ្ឋកិច្ចកម្ពុជា & ពិភពលោក...
            </div>
          ) : error && tickerItems.length === 0 ? (
            <span className="text-[11px] text-rose-300 truncate">{error}</span>
          ) : tickerItems.length === 0 ? (
            <span className="text-[11px] text-slate-500">
              មិនមានព័ត៌មានថ្មីៗនៅពេលនេះទេ
            </span>
          ) : (
            <motion.div
              className="flex items-center gap-6 whitespace-nowrap will-change-transform"
              animate={
                paused || prefersReducedMotion
                  ? undefined
                  : {x: ['0%', '-50%']}
              }
              transition={
                paused || prefersReducedMotion
                  ? {duration: 0}
                  : {
                      repeat: Infinity,
                      repeatType: 'loop',
                      duration: Math.max(28, tickerItems.length * 7),
                      ease: 'linear',
                    }
              }
            >
              {marqueeList.map((item, idx) => (
                <a
                  key={`${item.id}-${idx}`}
                  href={item.sourceUrl || undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[11px] text-slate-200 hover:text-amber-300 transition-colors"
                >
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold border ${
                      item.region === 'CAMBODIA'
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                    }`}
                  >
                    {item.region === 'CAMBODIA' ? 'KH' : 'GLOBAL'}
                  </span>
                  {impactIcon(item.impact)}
                  <span className="max-w-[340px] truncate font-medium">
                    {item.title}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    ({item.sourceTitle})
                  </span>
                </a>
              ))}
            </motion.div>
          )}
        </div>

        {/* Ticker Controls */}
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            aria-label={paused ? 'បន្ត' : 'ផ្អាក'}
            className="rounded-md border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:bg-slate-800 hover:text-white transition"
            title={paused ? 'បន្តរំកិល' : 'ផ្អាករំកិល'}
          >
            {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          </button>
          <button
            type="button"
            onClick={() => void loadNews(region, activeQuery, true)}
            disabled={loading}
            aria-label="ទាញព័ត៌មានថ្មី"
            className="rounded-md border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-50 transition"
            title="ទាញព័ត៌មានថ្មី"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2 py-1 text-[10px] font-semibold text-indigo-200 hover:bg-indigo-500/25 transition"
          >
            <Sparkles className="h-3 w-3" />
            <span className="hidden sm:inline">Search Grounding</span>
            {expanded ? (
              <ChevronUp className="h-3 w-3" />
            ) : (
              <ChevronDown className="h-3 w-3" />
            )}
          </button>
        </div>
      </div>

      {/* Expandable Grounded Macro Briefing & Live Search Panel */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{height: 0, opacity: 0}}
            animate={{height: 'auto', opacity: 1}}
            exit={{height: 0, opacity: 0}}
            transition={{duration: 0.22}}
            className="overflow-hidden border-t border-slate-800 bg-[#0F172A]"
          >
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 space-y-3.5">
              {/* Top Controls: Region Filter + Grounded Search Form */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-xl border border-slate-700 bg-[#0B1220] p-0.5 text-[11px]">
                  {(
                    [
                      {id: 'all', label: 'ទាំងអស់ (KH + Global)'},
                      {id: 'cambodia', label: 'កម្ពុជា (NBC/MOC)'},
                      {id: 'global', label: 'ពិភពលោក (Fed/Gold/Oil)'},
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setRegion(opt.id);
                        setActiveQuery('');
                        setSearchInput('');
                      }}
                      className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                        region === opt.id && !activeQuery
                          ? 'bg-sky-500/25 text-sky-200'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={handleSearchSubmit}
                  className="flex flex-1 min-w-[240px] max-w-md items-center gap-1.5"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={searchInput}
                      onChange={(e) => setSearchInput(e.target.value)}
                      placeholder="ស្វែងរកព័ត៌មានសេដ្ឋកិច្ចផ្ទាល់ (ឧ. NBC USD/KHR, Fed)..."
                      className="w-full rounded-xl border border-slate-700 bg-[#0B1220] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center gap-1 rounded-xl border border-indigo-400/40 bg-indigo-500/25 px-3 py-1.5 text-xs font-semibold text-indigo-100 hover:bg-indigo-500/35 disabled:opacity-50 shrink-0"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    ស្វែងរក
                  </button>
                </form>
              </div>

              {/* Quick Suggested Queries */}
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="text-slate-400 mr-1">ប្រធានបទរហ័ស៖</span>
                {SUGGESTED_QUERIES.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      setSearchInput(q);
                      setActiveQuery(q);
                    }}
                    className="rounded-lg border border-slate-700 bg-[#0B1220] px-2 py-0.5 text-slate-300 hover:border-sky-500/50 hover:text-sky-200 transition"
                  >
                    {q}
                  </button>
                ))}
              </div>

              {/* Grounded Summary Paragraph */}
              {data?.summaryText && (
                <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3 text-xs leading-relaxed text-slate-200">
                  <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] font-bold text-indigo-200">
                    <Globe className="h-3.5 w-3.5 text-indigo-400" />
                    <span>
                      {data.grounded
                        ? 'សង្ខេបព័ត៌មានដោយ Google Search Grounding'
                        : 'សង្ខេបព័ត៌មានម៉ាក្រូសេដ្ឋកិច្ចផ្ទាល់'}
                    </span>
                    {data.query && (
                      <span className="rounded bg-indigo-500/25 px-1.5 py-0.5 font-mono text-[10px] text-indigo-100">
                        {data.query}
                      </span>
                    )}
                  </div>
                  <p className="whitespace-pre-line">{data.summaryText}</p>
                </div>
              )}

              {/* Headline Cards Grid */}
              {tickerItems.length > 0 && (
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                  {tickerItems.slice(0, 9).map((item) => (
                    <a
                      key={item.id}
                      href={item.sourceUrl || undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex flex-col justify-between rounded-xl border border-slate-800 bg-[#101828] p-3 hover:border-sky-500/50 transition"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[10px]">
                          <span
                            className={`rounded px-1.5 py-0.5 font-bold border ${
                              item.region === 'CAMBODIA'
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-sky-500/40 bg-sky-500/15 text-sky-300'
                            }`}
                          >
                            {item.region === 'CAMBODIA' ? 'កម្ពុជា' : 'ពិភពលោក'}
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            {impactIcon(item.impact)}
                            {item.pubDate || item.sourceTitle}
                          </span>
                        </div>
                        <p className="text-xs font-medium leading-snug text-slate-100 group-hover:text-amber-200 line-clamp-2">
                          {item.title}
                        </p>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                        <span className="inline-flex items-center gap-1 truncate">
                          <Newspaper className="h-3 w-3 shrink-0" />
                          {item.sourceTitle}
                        </span>
                        <ExternalLink className="h-3 w-3 shrink-0 text-sky-400 opacity-70 group-hover:opacity-100" />
                      </div>
                    </a>
                  ))}
                </div>
              )}

              {/* Grounded Web Citation Links */}
              {data?.sources && data.sources.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px]">
                  <span className="text-slate-400 font-semibold mr-1">
                    ប្រភពយោង (Sources)៖
                  </span>
                  {data.sources.map((src, i) => (
                    <a
                      key={`${src.url}-${i}`}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0B1220] px-2 py-0.5 text-sky-300 hover:border-sky-500/50 hover:text-sky-200 transition max-w-[220px]"
                    >
                      <span className="truncate">{src.title || src.url}</span>
                      <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    </a>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
