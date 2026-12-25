'use client';

import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  Clock,
  Cloud,
  Database,
  History,
  PlusCircle,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {MarketState} from '@/lib/indicators';
import {auth} from '@/lib/firebase';
import {
  MarketSnapshotHistoryDoc,
  queryHistoricalMarketSnapshots,
} from '@/lib/market-firestore';

export type HistoryPageType = 'forex' | 'gold' | 'fuel';

interface StoredHistoryEntry {
  id: string;
  recordedAtMs: number;
  source: 'live' | 'cloud';
  acledaBuy: number | null;
  acledaSell: number | null;
  interRate: number | null;
  goldOz: number | null;
  goldTael: number | null;
  goldChi: number | null;
  khEa92: number | null;
  khEa95: number | null;
  khDiesel: number | null;
  brentOil: number | null;
  wtiOil: number | null;
}

const HISTORY_STORAGE_KEY = 'goldrateoil_asset_history_v1';
const MAX_LOCAL_ENTRIES = 60;

function formatIctDateTime(ms: number): string {
  const d = new Date(ms + 7 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function fmtDeltaBadge(
  curr: number | null,
  prev: number | null,
  decimals: number,
  suffix = '',
  prefix = ''
) {
  if (
    curr === null ||
    prev === null ||
    !Number.isFinite(curr) ||
    !Number.isFinite(prev)
  ) {
    return null;
  }
  const diff = Number((curr - prev).toFixed(decimals));
  if (diff === 0) {
    return (
      <span className="ml-1 text-[10px] font-mono text-slate-400">0</span>
    );
  }
  const isUp = diff > 0;
  return (
    <span
      className={`ml-1 inline-flex items-center text-[10px] font-mono font-semibold ${
        isUp
          ? 'text-emerald-600 dark:text-emerald-400'
          : 'text-rose-600 dark:text-rose-400'
      }`}
    >
      {isUp ? '+' : '-'}
      {prefix}
      {Math.abs(diff).toLocaleString('en-US', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
      {suffix}
    </span>
  );
}

function loadLocalEntries(page: HistoryPageType): StoredHistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${HISTORY_STORAGE_KEY}_${page}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

function saveLocalEntries(page: HistoryPageType, items: StoredHistoryEntry[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${HISTORY_STORAGE_KEY}_${page}`,
      JSON.stringify(items.slice(0, MAX_LOCAL_ENTRIES))
    );
  } catch {
    // ignore quota errors
  }
}

function entryKeyForPage(page: HistoryPageType, e: StoredHistoryEntry): string {
  if (page === 'forex') {
    return `${e.acledaBuy ?? ''}|${e.acledaSell ?? ''}|${e.interRate ?? ''}`;
  }
  if (page === 'gold') {
    return `${e.goldOz ?? ''}|${e.goldTael ?? ''}`;
  }
  return `${e.khEa92 ?? ''}|${e.khEa95 ?? ''}|${e.khDiesel ?? ''}|${e.brentOil ?? ''}|${e.wtiOil ?? ''}`;
}

export default function AssetPriceHistoryPanel({
  activePage,
  state,
}: {
  activePage: HistoryPageType;
  state: MarketState;
}) {
  const [localEntries, setLocalEntries] = useState<StoredHistoryEntry[]>([]);
  const [cloudEntries, setCloudEntries] = useState<StoredHistoryEntry[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [changedOnly, setChangedOnly] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const acledaBuy = state.acledaBuy;
  const acledaSell = state.acledaSell;
  const interRate = state.interRate;
  const goldOz = state.goldOz;
  const goldPremium = state.khGoldPremiumPerTael || 0;
  const khEa92 = state.khGasoline;
  const khEa95 = state.khGasolineSuper;
  const khDiesel = state.khDiesel;
  const brentOil = state.brentOil;
  const wtiOil = state.wtiOil;

  const goldTael =
    goldOz !== null
      ? Number(((goldOz / 31.1035) * 37.5 + goldPremium).toFixed(2))
      : null;
  const goldChi = goldTael !== null ? Number((goldTael / 10).toFixed(2)) : null;

  const buildCurrentEntry = useCallback((): StoredHistoryEntry | null => {
    const hasData =
      activePage === 'forex'
        ? acledaBuy !== null || acledaSell !== null || interRate !== null
        : activePage === 'gold'
          ? goldOz !== null
          : khEa92 !== null ||
            khEa95 !== null ||
            khDiesel !== null ||
            brentOil !== null ||
            wtiOil !== null;

    if (!hasData) return null;
    const now = Date.now();
    return {
      id: `local_${activePage}_${now}`,
      recordedAtMs: now,
      source: 'live',
      acledaBuy,
      acledaSell,
      interRate,
      goldOz,
      goldTael,
      goldChi,
      khEa92,
      khEa95,
      khDiesel,
      brentOil,
      wtiOil,
    };
  }, [
    activePage,
    acledaBuy,
    acledaSell,
    interRate,
    goldOz,
    goldTael,
    goldChi,
    khEa92,
    khEa95,
    khDiesel,
    brentOil,
    wtiOil,
  ]);

  // Load saved local entries when switching tab
  useEffect(() => {
    setLocalEntries(loadLocalEntries(activePage));
    setConfirmClear(false);
  }, [activePage]);

  // Auto-record real price changes into localStorage history
  useEffect(() => {
    const current = buildCurrentEntry();
    if (!current) return;

    setLocalEntries((prev) => {
      const base = prev.length > 0 ? prev : loadLocalEntries(activePage);
      const latest = base[0];
      if (latest && entryKeyForPage(activePage, latest) === entryKeyForPage(activePage, current)) {
        return base;
      }
      const next = [current, ...base].slice(0, MAX_LOCAL_ENTRIES);
      saveLocalEntries(activePage, next);
      return next;
    });
  }, [
    activePage,
    acledaBuy,
    acledaSell,
    interRate,
    goldOz,
    khEa92,
    khEa95,
    khDiesel,
    brentOil,
    wtiOil,
    buildCurrentEntry,
  ]);

  const loadCloudSnapshots = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadingCloud(true);
    try {
      const docs: MarketSnapshotHistoryDoc[] =
        await queryHistoricalMarketSnapshots(35);
      const mapped: StoredHistoryEntry[] = docs.map((d) => ({
        id: d.snapshotId,
        recordedAtMs: d.recordedAtMs,
        source: 'cloud',
        acledaBuy: d.acledaBuy > 0 ? d.acledaBuy : null,
        acledaSell: d.acledaSell > 0 ? d.acledaSell : null,
        interRate: d.interRate > 0 ? d.interRate : null,
        goldOz: d.goldOz > 0 ? d.goldOz : null,
        goldTael: d.goldTael > 0 ? d.goldTael : null,
        goldChi: d.goldTael > 0 ? Number((d.goldTael / 10).toFixed(2)) : null,
        khEa92: d.khGasoline > 0 ? d.khGasoline : null,
        khEa95: null,
        khDiesel: d.khDiesel > 0 ? d.khDiesel : null,
        brentOil: d.brentOil > 0 ? d.brentOil : null,
        wtiOil: d.wtiOil > 0 ? d.wtiOil : null,
      }));
      setCloudEntries(mapped);
    } catch {
      // keep local history visible cleanly
    } finally {
      setLoadingCloud(false);
    }
  }, []);

  useEffect(() => {
    void loadCloudSnapshots();
  }, [activePage, loadCloudSnapshots]);

  const mergedRows = useMemo(() => {
    const combined = [...localEntries, ...cloudEntries].sort(
      (a, b) => b.recordedAtMs - a.recordedAtMs
    );
    const deduped: StoredHistoryEntry[] = [];
    for (const item of combined) {
      const sig = entryKeyForPage(activePage, item);
      const dup = deduped.some(
        (existing) =>
          Math.abs(existing.recordedAtMs - item.recordedAtMs) < 45_000 &&
          entryKeyForPage(activePage, existing) === sig
      );
      if (!dup) deduped.push(item);
    }

    if (!changedOnly) return deduped;
    return deduped.filter((row, idx) => {
      const older = deduped[idx + 1];
      if (!older) return true;
      return entryKeyForPage(activePage, row) !== entryKeyForPage(activePage, older);
    });
  }, [activePage, localEntries, cloudEntries, changedOnly]);

  const handleManualSnapshot = () => {
    const current = buildCurrentEntry();
    if (!current) return;
    setLocalEntries((prev) => {
      const next = [current, ...prev].slice(0, MAX_LOCAL_ENTRIES);
      saveLocalEntries(activePage, next);
      return next;
    });
  };

  const handleClearLocal = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    saveLocalEntries(activePage, []);
    setLocalEntries([]);
    setConfirmClear(false);
  };

  const title =
    activePage === 'forex'
      ? 'បញ្ជីប្រវត្តិអត្រាប្តូរប្រាក់ (USD/KHR)'
      : activePage === 'gold'
        ? 'បញ្ជីប្រវត្តិតម្លៃមាស (XAU/USD · តម្លឹង · ជី)'
        : 'បញ្ជីប្រវត្តិតម្លៃប្រេង (សាំង EA92 · EA95 · ម៉ាស៊ូត)';

  const accentBadge =
    activePage === 'forex'
      ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20'
      : activePage === 'gold'
        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20'
        : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${accentBadge}`}
          >
            <History className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
              {title}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              កត់ត្រាស្វ័យប្រវត្តិរាល់ពេលតម្លៃប្រែប្រួល ({mergedRows.length} កំណត់ត្រា)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setChangedOnly((v) => !v)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
              changedOnly
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
            }`}
          >
            {changedOnly ? 'បង្ហាញតែប្រែប្រួល' : 'ទាំងអស់'}
          </button>

          <button
            type="button"
            onClick={handleManualSnapshot}
            title="កត់ត្រាតម្លៃបច្ចុប្បន្ន"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>កត់ត្រា</span>
          </button>

          {auth.currentUser && (
            <button
              type="button"
              onClick={() => void loadCloudSnapshots()}
              disabled={loadingCloud}
              title="ទាញប្រវត្តិពី Cloud Firestore"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingCloud ? 'animate-spin' : ''}`}
              />
            </button>
          )}

          {localEntries.length > 0 && (
            <button
              type="button"
              onClick={handleClearLocal}
              title={confirmClear ? 'ចុចម្តងទៀតដើម្បីលុប' : 'លុបប្រវត្តិលើឧបករណ៍នេះ'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition ${
                confirmClear
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 hover:text-rose-600'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {confirmClear && <span>បញ្ជាក់លុប</span>}
            </button>
          )}
        </div>
      </div>

      {mergedRows.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
          មិនទាន់មានកំណត់ត្រាប្រវត្តិនៅឡើយទេ — ប្រព័ន្ធនឹងកត់ត្រាដោយស្វ័យប្រវត្តិពេលទាញបានទិន្នន័យផ្ទាល់។
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse min-w-[540px]">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    <span>ម៉ោង (ICT)</span>
                  </span>
                </th>
                {activePage === 'forex' && (
                  <>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      ACLEDA ទិញ
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      ACLEDA លក់
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      Forex USD/KHR
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      គម្លាត
                    </th>
                  </>
                )}
                {activePage === 'gold' && (
                  <>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      XAU/USD ($/oz)
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      តម្លៃតម្លឹង
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      តម្លៃជី
                    </th>
                  </>
                )}
                {activePage === 'fuel' && (
                  <>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      សាំង EA92
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      សាំង EA95
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      ម៉ាស៊ូត
                    </th>
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      Brent / WTI
                    </th>
                  </>
                )}
                <th className="py-2.5 px-3 font-medium text-center whitespace-nowrap">
                  ប្រភព
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {mergedRows.slice(0, 30).map((row, idx) => {
                const prevRow = mergedRows[idx + 1] ?? null;
                const gap =
                  row.interRate !== null && row.acledaSell !== null
                    ? row.interRate - row.acledaSell
                    : null;
                return (
                  <tr
                    key={row.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatIctDateTime(row.recordedAtMs)}
                    </td>

                    {activePage === 'forex' && (
                      <>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.acledaBuy !== null
                            ? `${Math.round(row.acledaBuy).toLocaleString('en-US')}៛`
                            : '--'}
                          {fmtDeltaBadge(
                            row.acledaBuy,
                            prevRow?.acledaBuy ?? null,
                            0,
                            '៛'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.acledaSell !== null
                            ? `${Math.round(row.acledaSell).toLocaleString('en-US')}៛`
                            : '--'}
                          {fmtDeltaBadge(
                            row.acledaSell,
                            prevRow?.acledaSell ?? null,
                            0,
                            '៛'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-blue-600 dark:text-blue-400 font-semibold whitespace-nowrap">
                          {row.interRate !== null
                            ? `${row.interRate.toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}៛`
                            : '--'}
                          {fmtDeltaBadge(
                            row.interRate,
                            prevRow?.interRate ?? null,
                            2,
                            '៛'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {gap !== null
                            ? `${gap >= 0 ? '+' : ''}${gap.toFixed(2)}៛`
                            : '--'}
                        </td>
                      </>
                    )}

                    {activePage === 'gold' && (
                      <>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-amber-600 dark:text-amber-400 font-semibold whitespace-nowrap">
                          {row.goldOz !== null
                            ? `$${row.goldOz.toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}`
                            : '--'}
                          {fmtDeltaBadge(
                            row.goldOz,
                            prevRow?.goldOz ?? null,
                            2,
                            '',
                            '$'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.goldTael !== null
                            ? `$${row.goldTael.toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}`
                            : '--'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {row.goldChi !== null
                            ? `$${row.goldChi.toLocaleString('en-US', {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}`
                            : '--'}
                        </td>
                      </>
                    )}

                    {activePage === 'fuel' && (
                      <>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.khEa92 !== null
                            ? `${Math.round(row.khEa92).toLocaleString('en-US')}៛`
                            : '--'}
                          {fmtDeltaBadge(
                            row.khEa92,
                            prevRow?.khEa92 ?? null,
                            0,
                            '៛'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-emerald-600 dark:text-emerald-400 font-semibold whitespace-nowrap">
                          {row.khEa95 !== null
                            ? `${Math.round(row.khEa95).toLocaleString('en-US')}៛`
                            : '--'}
                          {fmtDeltaBadge(
                            row.khEa95,
                            prevRow?.khEa95 ?? null,
                            0,
                            '៛'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {row.khDiesel !== null
                            ? `${Math.round(row.khDiesel).toLocaleString('en-US')}៛`
                            : '--'}
                          {fmtDeltaBadge(
                            row.khDiesel,
                            prevRow?.khDiesel ?? null,
                            0,
                            '៛'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-right text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {row.brentOil !== null
                            ? `$${row.brentOil.toFixed(2)}`
                            : '--'}
                          {' / '}
                          {row.wtiOil !== null
                            ? `$${row.wtiOil.toFixed(2)}`
                            : '--'}
                        </td>
                      </>
                    )}

                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                      {row.source === 'cloud' ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-600 dark:text-sky-400">
                          <Cloud className="w-3 h-3" />
                          <span>Cloud</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          <Database className="w-3 h-3" />
                          <span>Live</span>
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
