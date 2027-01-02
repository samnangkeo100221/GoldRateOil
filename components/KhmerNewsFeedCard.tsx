'use client';

import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowUpRight,
  Loader2,
  Newspaper,
  RefreshCw,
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

interface MacroNewsResponse {
  ok: boolean;
  summaryText?: string;
  tickerItems?: TickerItem[];
  updatedAt?: string;
}

export default function KhmerNewsFeedCard({locale}: {locale: AppLocale}) {
  const t = UI_COPY[locale];
  const [region, setRegion] = useState<'ALL' | 'CAMBODIA' | 'GLOBAL'>('ALL');
  const [news, setNews] = useState<MacroNewsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [tick, setTick] = useState<number>(0);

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
        // leave previous state
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  const items = useMemo(() => {
    const all = news?.tickerItems || [];
    if (region === 'ALL') return all.slice(0, 8);
    return all.filter((i) => i.region === region).slice(0, 8);
  }, [news, region]);

  return (
    <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400">
            <Newspaper className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t.newsTitle}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t.newsSub}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[11px]">
            {([
              {id: 'ALL', label: t.newsAll},
              {id: 'CAMBODIA', label: t.newsCambodia},
              {id: 'GLOBAL', label: t.newsGlobal},
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setRegion(opt.id)}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors ${
                  region === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400'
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
              setTick((n) => n + 1);
            }}
            aria-label="Refresh news"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {news?.summaryText && (
        <div className="rounded-xl border border-amber-200/70 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 p-3 text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
          {news.summaryText}
        </div>
      )}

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
              href={item.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 hover:border-amber-400/70 p-3 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10px] font-semibold">
                  <span className="text-slate-500 dark:text-slate-400">
                    {item.region === 'CAMBODIA' ? t.newsCambodia : t.newsGlobal} · {item.sourceTitle}
                  </span>
                  <span
                    className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 ${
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
    </section>
  );
}
