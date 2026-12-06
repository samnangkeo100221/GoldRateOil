'use client';

import React, {useState, useEffect, useCallback} from 'react';
import {
  Database,
  Save,
  RefreshCw,
  Trash2,
  Clock,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import {
  MarketSnapshotHistoryDoc,
  MarketFeedCurrentDoc,
  queryHistoricalMarketSnapshots,
  deleteHistoricalSnapshot,
} from '@/lib/market-firestore';

interface FirestoreHistoryPanelProps {
  lang: 'km' | 'en';
  isOwner: boolean;
  isSignedIn: boolean;
  isSyncingFirestore: boolean;
  latestFirestoreFeed: MarketFeedCurrentDoc | null;
  onSyncNow: (recordHistory: boolean) => Promise<void>;
}

export default function FirestoreHistoryPanel({
  lang,
  isOwner,
  isSignedIn,
  isSyncingFirestore,
  latestFirestoreFeed,
  onSyncNow,
}: FirestoreHistoryPanelProps) {
  const [snapshots, setSnapshots] = useState<MarketSnapshotHistoryDoc[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const loadSnapshots = useCallback(async () => {
    if (!isSignedIn) return;
    setLoadingHistory(true);
    try {
      const list = await queryHistoricalMarketSnapshots(25);
      setSnapshots(list);
    } catch {
      // handled by handleFirestoreError
    } finally {
      setLoadingHistory(false);
    }
  }, [isSignedIn]);

  useEffect(() => {
    if (!isSignedIn) return;
    const t = setTimeout(() => {
      loadSnapshots();
    }, 0);
    return () => clearTimeout(t);
  }, [isSignedIn, loadSnapshots]);

  const handleDelete = async (id: string) => {
    if (!isOwner) return;
    await deleteHistoricalSnapshot(id);
    await loadSnapshots();
  };

  // Compute historical delta analysis between newest and oldest recorded snapshot
  const newest = snapshots[0] || null;
  const oldest = snapshots.length > 1 ? snapshots[snapshots.length - 1] : null;

  const usdDelta =
    newest && oldest && oldest.interRate > 0
      ? newest.interRate - oldest.interRate
      : null;
  const goldDelta =
    newest && oldest && oldest.goldOz > 0
      ? newest.goldOz - oldest.goldOz
      : null;
  const brentDelta =
    newest && oldest && oldest.brentOil > 0
      ? newest.brentOil - oldest.brentOil
      : null;

  return (
    <div className="p-5 sm:p-6 space-y-6">
      {/* Header & Firestore Collection Architecture Overview */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              {lang === 'km'
                ? 'ទិន្នន័យប្រវត្តិ និងសមកាលកម្ម Firestore (Real-Time & Historical Time-Series)'
                : 'Firebase Firestore Real-Time Feed & Historical Time-Series Analysis'}
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {lang === 'km'
              ? 'រចនាសម្ព័ន្ធ Collection: /market_feeds/current (ទិន្នន័យបច្ចុប្បន្ន) និង /market_snapshots/{snapshotId} (ប្រវត្តិទិន្នន័យតាមពេលវេលា)'
              : 'Collections: /market_feeds/current (live state) & /market_snapshots/{snapshotId} (timestamp-indexed historical records)'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwner && (
            <>
              <button
                type="button"
                disabled={isSyncingFirestore}
                onClick={async () => {
                  await onSyncNow(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-600/40 bg-blue-600/10 text-blue-700 dark:text-blue-300 text-xs font-medium cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isSyncingFirestore ? 'animate-spin' : ''}`}
                />
                <span>
                  {lang === 'km'
                    ? 'អាប់ដេត Live Feed'
                    : 'Update Live Feed'}
                </span>
              </button>

              <button
                type="button"
                disabled={isSyncingFirestore}
                onClick={async () => {
                  await onSyncNow(true);
                  await loadSnapshots();
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-medium cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>
                  {lang === 'km'
                    ? 'កត់ត្រាទិន្នន័យប្រវត្តិ (Save Snapshot)'
                    : 'Save Historical Snapshot'}
                </span>
              </button>
            </>
          )}

          {isSignedIn && (
            <button
              type="button"
              disabled={loadingHistory}
              onClick={loadSnapshots}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingHistory ? 'animate-spin' : ''}`}
              />
              <span>
                {lang === 'km' ? 'ទាញប្រវត្តិថ្មី' : 'Query History'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Live Firestore Document Status (/market_feeds/current) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
          <div className="font-semibold text-blue-600 dark:text-blue-400">
            1. /market_feeds/current (Real-Time Sync)
          </div>
          {latestFirestoreFeed ? (
            <div className="space-y-1 font-mono tabular-nums text-slate-700 dark:text-slate-300">
              <div>
                ACLEDA: {latestFirestoreFeed.acledaBuy} /{' '}
                {latestFirestoreFeed.acledaSell} KHR
              </div>
              <div>
                Forex: {latestFirestoreFeed.interRate.toFixed(2)} KHR · Gold: $
                {latestFirestoreFeed.goldOz.toFixed(2)}/oz
              </div>
              <div className="text-slate-500 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                <span>
                  {new Date(latestFirestoreFeed.recordedAtMs).toLocaleString(
                    'en-GB'
                  )}
                </span>
              </div>
            </div>
          ) : (
            <div className="text-slate-500">
              {isSignedIn
                ? lang === 'km'
                  ? 'មិនទាន់មានទិន្នន័យកត់ត្រា — ចុច «អាប់ដេត Live Feed»'
                  : 'No live feed document saved yet.'
                : lang === 'km'
                  ? 'សូមចូលគណនី Google ដើម្បីភ្ជាប់ Firestore'
                  : 'Sign in with Google to subscribe to Firestore'}
            </div>
          )}
        </div>

        {/* Historical Delta Summary across queried snapshots */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5 md:col-span-2">
          <div className="font-semibold text-emerald-600 dark:text-emerald-400">
            2.{' '}
            {lang === 'km'
              ? `ការវិភាគបម្រែបម្រួលប្រវត្តិ (Historical Analysis — ${snapshots.length} Snapshots)`
              : `Historical Variance Analysis (${snapshots.length} Indexed Snapshots)`}
          </div>
          {newest && oldest ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 font-mono tabular-nums">
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500 font-sans">
                  USD/KHR (Forex Change)
                </div>
                <div className="text-sm font-bold flex items-center gap-1 mt-0.5">
                  {usdDelta !== null ? (
                    <>
                      {usdDelta > 0 ? (
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                      ) : usdDelta < 0 ? (
                        <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
                      ) : (
                        <Minus className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <span>
                        {usdDelta >= 0 ? '+' : ''}
                        {usdDelta.toFixed(2)} KHR
                      </span>
                    </>
                  ) : (
                    '--'
                  )}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500 font-sans">
                  Gold XAU/USD (Change)
                </div>
                <div className="text-sm font-bold flex items-center gap-1 mt-0.5">
                  {goldDelta !== null ? (
                    <>
                      {goldDelta > 0 ? (
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                      ) : goldDelta < 0 ? (
                        <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
                      ) : (
                        <Minus className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <span>
                        {goldDelta >= 0 ? '+$' : '-$'}
                        {Math.abs(goldDelta).toFixed(2)} / oz
                      </span>
                    </>
                  ) : (
                    '--'
                  )}
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500 font-sans">
                  ICE Brent Oil (Change)
                </div>
                <div className="text-sm font-bold flex items-center gap-1 mt-0.5">
                  {brentDelta !== null ? (
                    <>
                      {brentDelta > 0 ? (
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                      ) : brentDelta < 0 ? (
                        <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
                      ) : (
                        <Minus className="w-3.5 h-3.5 text-slate-400" />
                      )}
                      <span>
                        {brentDelta >= 0 ? '+$' : '-$'}
                        {Math.abs(brentDelta).toFixed(2)} / bbl
                      </span>
                    </>
                  ) : (
                    '--'
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-slate-500">
              {lang === 'km'
                ? 'សូមរក្សាទុកយ៉ាងហោចណាស់ ២ Snapshots ដើម្បីគណនាបម្រែបម្រួលប្រវត្តិ (Historical Delta Analysis)។'
                : 'Save at least 2 historical snapshots to compute chronological delta analysis.'}
            </div>
          )}
        </div>
      </div>

      {/* Time-Series Snapshots Table (/market_snapshots) */}
      <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto bg-white dark:bg-slate-900">
        <table className="w-full text-left border-collapse text-xs font-mono tabular-nums">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-300 font-sans">
              <th className="py-3 px-4">
                {lang === 'km' ? 'ម៉ោងកត់ត្រា (Timestamp)' : 'Timestamp'}
              </th>
              <th className="py-3 px-4">ACLEDA (Buy/Sell)</th>
              <th className="py-3 px-4">Forex USD/KHR</th>
              <th className="py-3 px-4">
                {lang === 'km' ? 'មាស (XAU / តម្លឹង)' : 'Gold (XAU / Tael)'}
              </th>
              <th className="py-3 px-4">
                {lang === 'km' ? 'សាំង / ម៉ាស៊ូតកម្ពុជា' : 'KH Gas / Diesel'}
              </th>
              <th className="py-3 px-4">Brent / WTI</th>
              {isOwner && <th className="py-3 px-4 text-right">Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {snapshots.length === 0 ? (
              <tr>
                <td
                  colSpan={isOwner ? 7 : 6}
                  className="py-6 px-4 text-center font-sans text-slate-500"
                >
                  {isSignedIn
                    ? lang === 'km'
                      ? 'មិនទាន់មានទិន្នន័យប្រវត្តិក្នុង /market_snapshots ទេ។ សូមចុច «កត់ត្រាទិន្នន័យប្រវត្តិ (Save Snapshot)»។'
                      : 'No historical snapshots found in /market_snapshots. Click "Save Historical Snapshot" above.'
                    : lang === 'km'
                      ? 'សូមចូលគណនី Google នៅក្នុងផ្ទាំង «គណនីម្ចាស់ & អ្នកមើល» ដើម្បីមើលប្រវត្តិទិន្នន័យ Firestore។'
                      : 'Please sign in with Google under the Access Control tab to query Firestore historical snapshots.'}
                </td>
              </tr>
            ) : (
              snapshots.map((s) => (
                <tr
                  key={s.snapshotId}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    {new Date(s.recordedAtMs).toLocaleString('en-GB')}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap text-blue-600 dark:text-blue-400 font-semibold">
                    {s.acledaBuy || '--'} / {s.acledaSell || '--'} ៛
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                    {s.interRate ? `${s.interRate.toFixed(2)} ៛` : '--'}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap text-amber-600 dark:text-amber-400">
                    {s.goldOz ? `$${s.goldOz.toFixed(2)}` : '--'} /{' '}
                    {s.goldTael ? `$${s.goldTael.toFixed(0)}` : '--'}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    {s.khGasoline ? `${s.khGasoline.toLocaleString()}៛` : '--'}{' '}
                    / {s.khDiesel ? `${s.khDiesel.toLocaleString()}៛` : '--'}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">
                    {s.brentOil ? `$${s.brentOil.toFixed(2)}` : '--'} /{' '}
                    {s.wtiOil ? `$${s.wtiOil.toFixed(2)}` : '--'}
                  </td>
                  {isOwner && (
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(s.snapshotId)}
                        className="p-1 rounded text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                        title="Delete snapshot"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
