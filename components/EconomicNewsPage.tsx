'use client';

import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {motion} from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Coins,
  FlaskConical,
  Fuel,
  Globe2,
  Landmark,
  Loader2,
  Minus,
  Newspaper,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Sprout,
  TrendingDown,
  TrendingUp,
  Wheat,
} from 'lucide-react';
import {AppLocale} from '@/lib/i18n';

export type CommodityCategory =
  | 'fuel'
  | 'rice'
  | 'fertilizer'
  | 'agriculture'
  | 'macro_fx_gold';

type OfficialSourceType =
  | 'OFFICIAL_GOV'
  | 'GLOBAL_INSTITUTION'
  | 'VERIFIED_WIRE';

interface CommodityNewsItem {
  id: string;
  region: 'CAMBODIA' | 'GLOBAL';
  category: CommodityCategory;
  categoryLabelKm: string;
  titleKm: string;
  originalTitle: string;
  source: string;
  sourceDomain: string;
  sourceType: OfficialSourceType;
  sourceTypeLabelKm: string;
  pubDate: string;
  publishedAtMs: number;
  link: string;
  impact: 'UP' | 'DOWN' | 'NEUTRAL';
  impactNoteKm: string;
}

interface CommodityNewsResponse {
  ok: boolean;
  updatedAt?: string;
  totalCount?: number;
  aiGenerated?: boolean;
  aiError?: string | null;
  aiSummary?: {
    executiveSummaryKm: string;
    highlightsKm: string[];
    modelUsed: string;
  } | null;
  trackedSources?: Array<{
    name: string;
    domain: string;
    type: OfficialSourceType;
  }>;
  items: CommodityNewsItem[];
}

const CATEGORY_META: Array<{
  id: 'ALL' | CommodityCategory;
  labelKm: string;
  labelEn: string;
  icon: React.ComponentType<{className?: string}>;
  activeClass: string;
}> = [
  {
    id: 'ALL',
    labelKm: 'គ្រប់ទំនិញ',
    labelEn: 'All Commodities',
    icon: Newspaper,
    activeClass: 'bg-slate-900 text-white dark:bg-amber-500 dark:text-slate-950 border-transparent',
  },
  {
    id: 'fuel',
    labelKm: 'ប្រេង & ថាមពល',
    labelEn: 'Fuel & Oil',
    icon: Fuel,
    activeClass: 'bg-teal-600 text-white border-teal-500',
  },
  {
    id: 'rice',
    labelKm: 'អង្ករ & ស្រូវ',
    labelEn: 'Rice & Paddy',
    icon: Wheat,
    activeClass: 'bg-amber-500 text-slate-950 border-amber-400',
  },
  {
    id: 'fertilizer',
    labelKm: 'ជីកសិកម្ម',
    labelEn: 'Fertilizer',
    icon: FlaskConical,
    activeClass: 'bg-violet-600 text-white border-violet-500',
  },
  {
    id: 'agriculture',
    labelKm: 'ផលិតផលកសិកម្ម',
    labelEn: 'Agriculture',
    icon: Sprout,
    activeClass: 'bg-emerald-600 text-white border-emerald-500',
  },
  {
    id: 'macro_fx_gold',
    labelKm: 'មាស & USD/KHR',
    labelEn: 'Gold & FX',
    icon: Coins,
    activeClass: 'bg-indigo-600 text-white border-indigo-500',
  },
];

function getCategoryStyle(cat: CommodityCategory): string {
  switch (cat) {
    case 'fuel':
      return 'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/30';
    case 'rice':
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30';
    case 'fertilizer':
      return 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30';
    case 'agriculture':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    default:
      return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30';
  }
}

function formatUpdated(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function EconomicNewsPage({locale = 'km'}: {locale?: AppLocale}) {
  const isKm = locale === 'km';
  const [data, setData] = useState<CommodityNewsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [regionFilter, setRegionFilter] = useState<'ALL' | 'CAMBODIA' | 'GLOBAL'>('ALL');
  const [catFilter, setCatFilter] = useState<'ALL' | CommodityCategory>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [showOriginalId, setShowOriginalId] = useState<string | null>(null);

  const loadCommodityNews = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(
          `/api/commodity-news${refresh ? '?refresh=1' : ''}`,
          {cache: 'no-store'}
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as CommodityNewsResponse;
        if (json?.ok) {
          setData(json);
        } else {
          setErrorMsg(
            isKm
              ? 'មិនអាចទាញព័ត៌មានសេដ្ឋកិច្ចផ្លូវការបានទេ។'
              : 'Failed to load official economic news.'
          );
        }
      } catch {
        setErrorMsg(
          isKm
            ? 'មានបញ្ហាតភ្ជាប់ទៅប្រភពព័ត៌មានផ្លូវការ សូមសាកល្បងម្ដងទៀត។'
            : 'Unable to reach official news sources. Please retry.'
        );
      } finally {
        setLoading(false);
      }
    },
    [isKm]
  );

  useEffect(() => {
    let cancelled = false;
    fetch('/api/commodity-news', {cache: 'no-store'})
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as CommodityNewsResponse;
      })
      .then((json) => {
        if (!cancelled && json?.ok) setData(json);
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg(
            isKm
              ? 'មានបញ្ហាតភ្ជាប់ទៅប្រភពព័ត៌មានផ្លូវការ សូមសាកល្បងម្ដងទៀត។'
              : 'Unable to reach official news sources. Please retry.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isKm]);

  const counts = useMemo(() => {
    const all = data?.items || [];
    const byCat: Record<string, number> = {ALL: all.length};
    for (const item of all) {
      byCat[item.category] = (byCat[item.category] || 0) + 1;
    }
    return {
      byCat,
      cambodia: all.filter((i) => i.region === 'CAMBODIA').length,
      global: all.filter((i) => i.region === 'GLOBAL').length,
    };
  }, [data]);

  const filteredItems = useMemo(() => {
    const all = data?.items || [];
    const q = searchTerm.trim().toLowerCase();
    return all.filter((item) => {
      if (regionFilter !== 'ALL' && item.region !== regionFilter) return false;
      if (catFilter !== 'ALL' && item.category !== catFilter) return false;
      if (q) {
        const hay = `${item.titleKm} ${item.originalTitle} ${item.source} ${item.categoryLabelKm}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, regionFilter, catFilter, searchTerm]);

  const updatedLabel = formatUpdated(data?.updatedAt);

  return (
    <motion.div
      initial={{opacity: 0, y: 10}}
      animate={{opacity: 1, y: 0}}
      transition={{duration: 0.25}}
      className="space-y-5"
    >
      {/* Hero Header Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-[#0D253F] via-[#123357] to-slate-900 text-white p-5 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 max-w-3xl">
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-1 text-[11px] font-bold text-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                {isKm
                  ? 'ប្រភពផ្លូវការ & ពិត (Official Verified Sources)'
                  : 'Official & Verified Sources Only'}
              </span>
            </div>
            <h1 className="text-lg sm:text-2xl font-extrabold tracking-tight">
              {isKm ? 'ព័ត៌មានសេដ្ឋកិច្ច & តម្លៃទំនិញ' : 'Economic & Commodity News'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              {isKm
                ? 'ប្រមូលផ្តុំ និងបកប្រែជាភាសាខ្មែរតែព័ត៌មានជាតិ និងអន្តរជាតិពិតប្រាកដ ដែលជះឥទ្ធិពលផ្ទាល់ដល់តម្លៃប្រេងឥន្ធនៈ អង្ករ/ស្រូវ ជីកសិកម្ម ផលិតផលកសិកម្ម មាស និងអត្រា USD/KHR។'
                : 'Curated, Khmer-translated official Cambodia and global news strictly focused on commodity prices: fuel, rice, fertilizers, agriculture, gold, and USD/KHR.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-300">
              <span className="inline-flex items-center gap-1">
                <Landmark className="h-3.5 w-3.5 text-amber-300" />
                MoC · NBC · MAFF · CRF · AKP
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <Globe2 className="h-3.5 w-3.5 text-sky-300" />
                FAO · World Bank · IMF · OPEC · EIA · Reuters
              </span>
            </div>
          </div>

          <div className="flex flex-col items-end gap-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadCommodityNews(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 px-4 py-2 text-xs font-extrabold text-slate-950 transition-colors shadow-sm cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{loading ? (isKm ? 'កំពុងទាញ...' : 'Loading...') : (isKm ? 'អាប់ដេតព័ត៌មាន' : 'Refresh News')}</span>
            </button>
            {updatedLabel && (
              <span className="text-[11px] font-mono text-slate-300">
                {isKm ? 'អាប់ដេត: ' : 'Updated: '}
                {updatedLabel}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* AI Executive Summary Box (when available) */}
      {data?.aiSummary && (
        <section className="rounded-2xl border border-sky-200 dark:border-sky-500/35 bg-gradient-to-br from-sky-50/90 via-white to-amber-50/60 dark:from-sky-950/35 dark:via-slate-900 dark:to-amber-950/20 p-4 sm:p-5 space-y-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-sky-800 dark:text-sky-300">
              <Sparkles className="h-4 w-4 text-amber-500" />
              <span>
                {isKm ? 'សេចក្តីសង្ខេបព័ត៌មានសេដ្ឋកិច្ចដោយ AI' : 'AI Economic Briefing (Khmer)'}
              </span>
            </div>
            <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
              {data.aiSummary.modelUsed}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
            {data.aiSummary.executiveSummaryKm}
          </p>
          {data.aiSummary.highlightsKm.length > 0 && (
            <ul className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/60 text-xs sm:text-[13px] text-slate-700 dark:text-slate-200">
              {data.aiSummary.highlightsKm.map((h, i) => (
                <li key={i} className="flex items-start gap-2 leading-relaxed">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Honest AI Status Notice (when Gemini quota is paused/429) */}
      {data?.aiError && !data?.aiSummary && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/80 dark:border-amber-500/35 bg-amber-50/90 dark:bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{data.aiError}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Filters Toolbar */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Region Tabs */}
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs">
            {[
              {id: 'ALL' as const, label: isKm ? `ទាំងអស់ (${counts.byCat.ALL || 0})` : `All (${counts.byCat.ALL || 0})`},
              {id: 'CAMBODIA' as const, label: isKm ? `🇰🇭 កម្ពុជា (${counts.cambodia})` : `Cambodia (${counts.cambodia})`},
              {id: 'GLOBAL' as const, label: isKm ? `🌍 អន្តរជាតិ (${counts.global})` : `Global (${counts.global})`},
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRegionFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 font-bold transition-colors cursor-pointer ${
                  regionFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Search */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={isKm ? 'ស្វែងរក អង្ករ, ជី, ប្រេង, កៅស៊ូ...' : 'Filter rice, fertilizer, oil, rubber...'}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />
          </div>
        </div>

        {/* Commodity Category Chips */}
        <div className="flex flex-wrap gap-2">
          {CATEGORY_META.map((cat) => {
            const Icon = cat.icon;
            const active = catFilter === cat.id;
            const count = counts.byCat[cat.id] || 0;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCatFilter(cat.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? cat.activeClass
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 hover:border-amber-400/70'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{isKm ? cat.labelKm : cat.labelEn}</span>
                <span className="font-mono text-[10px] opacity-80">({count})</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Commodity News Cards Grid */}
      {loading && (!data || data.items.length === 0) ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
          <Loader2 className="h-6 w-6 animate-spin text-amber-500" />
          <p className="text-xs sm:text-sm font-medium">
            {isKm
              ? 'កំពុងទាញព័ត៌មានផ្លូវការ និងបកប្រែជាភាសាខ្មែរ...'
              : 'Fetching official sources and translating into Khmer...'}
          </p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-12 text-center text-xs sm:text-sm text-slate-500">
          {isKm
            ? 'មិនមានព័ត៌មានត្រូវនឹងតម្រងដែលបានជ្រើសទេ។ សូមសាកល្បងប្ដូរប្រភេទទំនិញ ឬចុច «អាប់ដេតព័ត៌មាន»។'
            : 'No verified headlines match the selected filters.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filteredItems.map((item) => {
            const showOrig = showOriginalId === item.id;
            return (
              <article
                key={item.id}
                className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm hover:border-amber-400/70 transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  {/* Top Badges Row */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold ${getCategoryStyle(item.category)}`}
                      >
                        {item.categoryLabelKm}
                      </span>
                      <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        {item.region === 'CAMBODIA' ? (isKm ? '🇰🇭 កម្ពុជា' : 'Cambodia') : (isKm ? '🌍 អន្តរជាតិ' : 'Global')}
                      </span>
                    </div>

                    {item.impact === 'UP' ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                        <TrendingUp className="h-3 w-3" />
                        {isKm ? 'អាចឡើងថ្លៃ' : 'Price Up'}
                      </span>
                    ) : item.impact === 'DOWN' ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        <TrendingDown className="h-3 w-3" />
                        {isKm ? 'អាចធូរថ្លៃ' : 'Price Down'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-md bg-slate-200/80 dark:bg-slate-700 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        <Minus className="h-3 w-3" />
                        {isKm ? 'តាមដាន' : 'Monitor'}
                      </span>
                    )}
                  </div>

                  {/* Khmer Headline */}
                  <h3 className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100 leading-relaxed">
                    {item.titleKm}
                  </h3>

                  {/* Commodity Price Impact Line */}
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    💡 {item.impactNoteKm}
                  </p>

                  {/* Toggle Original English Title for Transparency */}
                  {item.originalTitle && item.originalTitle !== item.titleKm && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowOriginalId(showOrig ? null : item.id)}
                        className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                      >
                        {showOrig
                          ? isKm ? 'លាក់ចំណងជើងដើម' : 'Hide original'
                          : isKm ? 'មើលចំណងជើងដើម (English)' : 'Show original headline'}
                      </button>
                      {showOrig && (
                        <p className="mt-1 rounded-lg bg-slate-50 dark:bg-slate-800/70 px-2.5 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                          {item.originalTitle}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer: Verified Official Source + Date + Link */}
                <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        item.sourceType === 'OFFICIAL_GOV'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : item.sourceType === 'GLOBAL_INSTITUTION'
                            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Building2 className="h-2.5 w-2.5" />
                      {item.sourceTypeLabelKm}
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 truncate">
                      {item.source}
                    </span>
                    {item.pubDate && (
                      <span className="text-slate-400 font-mono text-[10px]">
                        · {item.pubDate}
                      </span>
                    )}
                  </div>

                  <a
                    href={item.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 font-bold text-amber-600 dark:text-amber-400 hover:underline"
                  >
                    <span>{isKm ? 'អានប្រភពដើម' : 'Open Source'}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Transparent Tracked Official Sources Panel */}
      {data?.trackedSources && data.trackedSources.length > 0 && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <span>
              {isKm
                ? 'ប្រភពផ្លូវការ និងទីភ្នាក់ងារព័ត៌មានពិតដែលបានផ្ទៀងផ្ទាត់'
                : 'Verified Official & Tier-1 News Sources in This Feed'}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.trackedSources.map((src) => (
              <a
                key={src.domain}
                href={`https://${src.domain}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-emerald-400 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 transition-colors"
              >
                <span>{src.name}</span>
                <span className="text-[10px] font-mono text-slate-400">({src.domain})</span>
              </a>
            ))}
          </div>
        </section>
      )}
    </motion.div>
  );
}
