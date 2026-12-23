'use client';

import dynamic from 'next/dynamic';

function DashboardSkeleton() {
  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
      aria-busy="true"
      aria-label="កំពុងផ្ទុកផ្ទាំងតាមដានទីផ្សារ"
    >
      {/* Top Header Skeleton */}
      <div className="bg-[#0D253F] border-b border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-white/10 animate-pulse" />
            <div className="space-y-1.5">
              <div className="h-4 w-44 rounded bg-white/15 animate-pulse" />
              <div className="h-2.5 w-28 rounded bg-white/10 animate-pulse" />
            </div>
          </div>
          <div className="hidden sm:flex items-center gap-2">
            <div className="h-8 w-20 rounded-lg bg-white/10 animate-pulse" />
            <div className="h-8 w-24 rounded-lg bg-white/10 animate-pulse" />
            <div className="h-8 w-8 rounded-lg bg-white/10 animate-pulse" />
          </div>
        </div>

        {/* Ticker Bar Skeleton */}
        <div className="border-t border-white/10 bg-slate-950/60">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-9 flex items-center gap-4 overflow-hidden">
            {Array.from({length: 6}).map((_, i) => (
              <div
                key={i}
                className="flex items-center gap-2 shrink-0"
              >
                <div className="h-2 w-2 rounded-full bg-emerald-400/40 animate-pulse" />
                <div className="h-3 w-12 rounded bg-white/10 animate-pulse" />
                <div className="h-3 w-16 rounded bg-white/15 animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content Skeleton */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* Session Strip Skeleton */}
        <div className="h-12 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-5 w-20 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-4 w-48 rounded bg-slate-200/80 dark:bg-slate-800/80 animate-pulse" />
          </div>
          <div className="h-5 w-28 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>

        {/* KPI Cards Grid Skeleton */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({length: 4}).map((_, i) => (
            <div
              key={i}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-6 w-6 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
              </div>
              <div className="h-8 w-36 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="flex items-center justify-between pt-1">
                <div className="h-3 w-20 rounded bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
                <div className="h-3 w-14 rounded bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
              </div>
            </div>
          ))}
        </div>

        {/* Chart & Analysis Skeleton */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="h-5 w-48 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
              <div className="flex gap-1.5">
                <div className="h-7 w-12 rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-7 w-12 rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
                <div className="h-7 w-12 rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
              </div>
            </div>
            <div className="h-64 w-full rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="h-5 w-36 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="space-y-2.5 pt-2">
              {Array.from({length: 5}).map((_, i) => (
                <div
                  key={i}
                  className="h-11 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse"
                />
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

const MarketDashboard = dynamic(() => import('@/components/MarketDashboard'), {
  ssr: false,
  loading: () => <DashboardSkeleton />,
});

export default function MarketDashboardLoader() {
  return <MarketDashboard />;
}
