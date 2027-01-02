'use client';

import React, {useMemo, useState} from 'react';
import {
  Bell,
  Check,
  Copy,
  Plus,
  Trash2,
} from 'lucide-react';
import {AppLocale, UI_COPY} from '@/lib/i18n';

export type TargetAsset =
  | 'gold_oz'
  | 'acleda_buy'
  | 'acleda_sell'
  | 'inter_khr'
  | 'brent'
  | 'ea92'
  | 'diesel';

export interface PriceTarget {
  id: string;
  asset: TargetAsset;
  op: 'gte' | 'lte';
  value: number;
  enabled: boolean;
}

const STORAGE_KEY = 'goldrateoil_price_targets_v1';

const ASSET_META: Record<
  TargetAsset,
  {km: string; en: string; unit: '$' | '៛'; step: string}
> = {
  gold_oz: {km: 'មាសអន្តរជាតិ (oz)', en: 'Gold (oz)', unit: '$', step: '5'},
  acleda_buy: {km: 'ACLEDA ទិញ USD/KHR', en: 'ACLEDA Buy', unit: '៛', step: '1'},
  acleda_sell: {km: 'ACLEDA លក់ USD/KHR', en: 'ACLEDA Sell', unit: '៛', step: '1'},
  inter_khr: {km: 'Forex USD/KHR', en: 'Forex USD/KHR', unit: '៛', step: '1'},
  brent: {km: 'ប្រេង Brent ($/bbl)', en: 'Brent Oil ($/bbl)', unit: '$', step: '0.5'},
  ea92: {km: 'សាំង EA92 (MoC)', en: 'Gasoline EA92', unit: '៛', step: '50'},
  diesel: {km: 'ម៉ាស៊ូត (MoC)', en: 'Diesel (MoC)', unit: '៛', step: '50'},
};

function readInitialTargets(): PriceTarget[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as PriceTarget[]) : [];
  } catch {
    return [];
  }
}

export default function PriceAlertsCard({
  locale,
  values,
}: {
  locale: AppLocale;
  values: {
    goldOz: number | null;
    acledaBuy: number | null;
    acledaSell: number | null;
    interRate: number | null;
    brent: number | null;
    khEa92: number | null;
    khDiesel: number | null;
  };
}) {
  const t = UI_COPY[locale];
  const [targets, setTargets] = useState<PriceTarget[]>(() => readInitialTargets());
  const [asset, setAsset] = useState<TargetAsset>('gold_oz');
  const [op, setOp] = useState<'gte' | 'lte'>('gte');
  const [rawValue, setRawValue] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);

  const persist = (next: PriceTarget[]) => {
    setTargets(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const currentMap: Record<TargetAsset, number | null> = useMemo(
    () => ({
      gold_oz: values.goldOz,
      acleda_buy: values.acledaBuy,
      acleda_sell: values.acledaSell,
      inter_khr: values.interRate,
      brent: values.brent,
      ea92: values.khEa92,
      diesel: values.khDiesel,
    }),
    [values]
  );

  const addTarget = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(rawValue);
    if (!Number.isFinite(num) || num <= 0) return;
    const item: PriceTarget = {
      id: `${Date.now()}`,
      asset,
      op,
      value: num,
      enabled: true,
    };
    persist([item, ...targets].slice(0, 20));
    setRawValue('');
  };

  const toggleTarget = (id: string) => {
    persist(targets.map((x) => (x.id === id ? {...x, enabled: !x.enabled} : x)));
  };

  const removeTarget = (id: string) => {
    persist(targets.filter((x) => x.id !== id));
  };

  const copyAppsScript = async () => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin.replace('ais-dev-', 'ais-pre-')
        : '';
    const endpoint = `${origin}/api/telegram/auto-check`;
    const activeTargets = targets
      .filter((x) => x.enabled)
      .map((x) => ({
        id: x.id,
        asset: x.asset,
        op: x.op,
        value: x.value,
        label: ASSET_META[x.asset].km,
      }));
    const snippet = `// GoldRateOil — Google Apps Script ONLY Telegram Sender (Weekend-Safe)
const APP_CHECK_URL = '${endpoint}';
const STATE_KEY = 'TG_AUTO_STATE_V2';
const SENT_TARGETS_KEY = 'TG_SENT_TARGETS_V1';
const TARGET_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 ម៉ោង
const TIMEZONE = 'Asia/Phnom_Penh';
const TARGETS = ${JSON.stringify(activeTargets, null, 2)};

function isWeekendClosedKh_() {
  const d = new Date();
  const isoDay = Number(Utilities.formatDate(d, TIMEZONE, 'u'));
  const day = isoDay === 7 ? 0 : isoDay;
  const hour = Number(Utilities.formatDate(d, TIMEZONE, 'H'));
  const secOfWeek = day * 86400 + hour * 3600;
  return secOfWeek < (1 * 86400 + 4 * 3600) || secOfWeek >= (6 * 86400 + 4 * 3600);
}

function pingGoldRateOil() {
  if (isWeekendClosedKh_()) {
    Logger.log('🔴 WEEKEND CLOSED — រំលងការផ្ញើ');
    return;
  }
  const props = PropertiesService.getScriptProperties();
  const prevRaw = props.getProperty(STATE_KEY);
  const sentMap = JSON.parse(props.getProperty(SENT_TARGETS_KEY) || '{}');
  const now = Date.now();
  const dueTargets = TARGETS.filter(t => !sentMap[t.id] || (now - sentMap[t.id]) >= TARGET_COOLDOWN_MS);
  const body = {
    prevState: prevRaw ? JSON.parse(prevRaw) : {},
    targets: dueTargets,
  };
  const res = UrlFetchApp.fetch(APP_CHECK_URL, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(body),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() === 200) {
    const data = JSON.parse(res.getContentText());
    if (data && data.ok && data.state) {
      props.setProperty(STATE_KEY, JSON.stringify(data.state));
    }
    if (data && Array.isArray(data.triggeredTargets) && data.triggeredTargets.length > 0) {
      data.triggeredTargets.forEach(h => { sentMap[h.id] = now; });
      props.setProperty(SENT_TARGETS_KEY, JSON.stringify(sentMap));
    }
  }
}

function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(tr => {
    if (tr.getHandlerFunction() === 'pingGoldRateOil') ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger('pingGoldRateOil').timeBased().everyMinutes(1).create();
}`;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const fmtVal = (a: TargetAsset, v: number | null) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) return '--';
    const meta = ASSET_META[a];
    return meta.unit === '$'
      ? `$${v.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`
      : `${Math.round(v).toLocaleString('en-US')}៛`;
  };

  return (
    <section className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
            <Bell className="h-4.5 w-4.5" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {t.alertsTitle}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {t.alertsSub}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void copyAppsScript()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D253F] hover:bg-[#163a61] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 px-3 py-1.5 text-xs font-semibold transition-colors"
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? t.alertCopied : t.alertCopyScript}</span>
        </button>
      </div>

      {/* Add Target Form */}
      <form onSubmit={addTarget} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
        <select
          value={asset}
          onChange={(e) => setAsset(e.target.value as TargetAsset)}
          aria-label={t.alertAsset}
          className="sm:col-span-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-slate-900 dark:text-slate-100"
        >
          {(Object.keys(ASSET_META) as TargetAsset[]).map((key) => (
            <option key={key} value={key}>
              {locale === 'km' ? ASSET_META[key].km : ASSET_META[key].en}
            </option>
          ))}
        </select>
        <select
          value={op}
          onChange={(e) => setOp(e.target.value as 'gte' | 'lte')}
          aria-label={t.alertCondition}
          className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 font-mono text-slate-900 dark:text-slate-100"
        >
          <option value="gte">≥</option>
          <option value="lte">≤</option>
        </select>
        <input
          type="number"
          step={ASSET_META[asset].step}
          value={rawValue}
          onChange={(e) => setRawValue(e.target.value)}
          placeholder={currentMap[asset] !== null ? String(currentMap[asset]) : t.alertTarget}
          className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 font-mono text-slate-900 dark:text-slate-100"
          required
        />
        <button
          type="submit"
          className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-3 py-2 transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{locale === 'km' ? 'បន្ថែម' : 'Add'}</span>
        </button>
      </form>

      {/* Active Target List */}
      {targets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 px-4 py-4 text-center text-xs text-slate-500 dark:text-slate-400">
          {t.alertEmpty}
        </div>
      ) : (
        <div className="space-y-2">
          {targets.map((item) => {
            const cur = currentMap[item.asset];
            const hit =
              item.enabled &&
              typeof cur === 'number' &&
              (item.op === 'gte' ? cur >= item.value : cur <= item.value);
            const diff =
              typeof cur === 'number' ? item.value - cur : null;
            const meta = ASSET_META[item.asset];
            return (
              <div
                key={item.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                  hit
                    ? 'border-emerald-300 dark:border-emerald-700/70 bg-emerald-50 dark:bg-emerald-950/30'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    checked={item.enabled}
                    onChange={() => toggleTarget(item.id)}
                    className="h-3.5 w-3.5 accent-amber-500"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {locale === 'km' ? meta.km : meta.en}{' '}
                      <span className="font-mono text-amber-600 dark:text-amber-400">
                        {item.op === 'gte' ? '≥' : '≤'} {fmtVal(item.asset, item.value)}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {locale === 'km' ? 'បច្ចុប្បន្ន' : 'Now'}: {fmtVal(item.asset, cur)}
                      {diff !== null && !hit && (
                        <span>
                          {' '}
                          ({diff >= 0 ? '+' : ''}
                          {meta.unit === '$' ? diff.toFixed(2) : Math.round(diff)}
                          {meta.unit})
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      hit
                        ? 'bg-emerald-600 text-white'
                        : item.enabled
                          ? 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                          : 'bg-slate-200/50 dark:bg-slate-800 text-slate-400'
                    }`}
                  >
                    {hit ? t.alertHit : t.alertWatching}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeTarget(item.id)}
                    aria-label="Remove target"
                    className="text-slate-400 hover:text-rose-500 transition-colors"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-slate-500 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2.5">
        {t.alertOnlyNote}
      </p>
    </section>
  );
}
