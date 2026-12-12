'use client';

import dynamic from 'next/dynamic';

const MarketDashboard = dynamic(() => import('@/components/MarketDashboard'), {
  ssr: false,
  loading: () => (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="h-9 w-9 rounded-full border-2 border-blue-500/30 border-t-blue-400 animate-spin" />
        <p className="text-sm font-medium text-slate-300">
          កំពុងផ្ទុកផ្ទាំងតាមដានទីផ្សារ...
        </p>
      </div>
    </div>
  ),
});

export default function MarketDashboardLoader() {
  return <MarketDashboard />;
}
