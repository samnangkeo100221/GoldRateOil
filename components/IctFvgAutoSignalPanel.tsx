'use client';

import React from 'react';
import {
  CheckCircle2,
  Clock,
  Crosshair,
  Eye,
  EyeOff,
  Minus,
  Send,
  ShieldAlert,
  Target,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {IctFvgTradeSignal} from '@/lib/indicators';

interface IctFvgAutoSignalPanelProps {
  signal: IctFvgTradeSignal;
  timeframe: string;
  signalPaused: boolean;
  pauseReasonKm?: string;
  showLevelsOnChart: boolean;
  onToggleLevelsOnChart: () => void;
  onSendTelegramSignal: (message: string) => void;
  isSendingTelegram?: boolean;
  /** Optional Cambodia local Gold conversion inputs when assetKey === 'GOLD' */
  effectiveUsdKhr?: number | null;
  goldPremiumPerTael?: number;
}

export default function IctFvgAutoSignalPanel({
  signal,
  timeframe,
  signalPaused,
  pauseReasonKm,
  showLevelsOnChart,
  onToggleLevelsOnChart,
  onSendTelegramSignal,
  isSendingTelegram = false,
  effectiveUsdKhr = null,
  goldPremiumPerTael = 0,
}: IctFvgAutoSignalPanelProps) {
  const fmt = (val: number) =>
    val.toLocaleString('en-US', {
      minimumFractionDigits: signal.decimals,
      maximumFractionDigits: signal.decimals,
    });

  const isBuy = signal.direction === 'BUY';
  const isSell = signal.direction === 'SELL';
  const isStrong =
    signal.action === 'STRONG_BUY' || signal.action === 'STRONG_SELL';

  const actionTheme = isBuy
    ? {
        border: 'border-emerald-500/45',
        bg: 'bg-emerald-500/10',
        badge: 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40',
        bar: 'bg-emerald-500',
        text: 'text-emerald-700 dark:text-emerald-300',
        Icon: TrendingUp,
      }
    : isSell
      ? {
          border: 'border-rose-500/45',
          bg: 'bg-rose-500/10',
          badge: 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-500/40',
          bar: 'bg-rose-500',
          text: 'text-rose-700 dark:text-rose-300',
          Icon: TrendingDown,
        }
      : {
          border: 'border-amber-500/35',
          bg: 'bg-amber-500/10',
          badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35',
          bar: 'bg-amber-500',
          text: 'text-amber-700 dark:text-amber-300',
          Icon: Minus,
        };

  const ActionIcon = actionTheme.Icon;

  const toCambodiaTaelUsd = (oz: number) =>
    oz * 1.20565 + (goldPremiumPerTael || 0);

  const buildSignalTelegramMsg = () => {
    const icon = isBuy ? '🟢' : isSell ? '🔴' : '🟡';
    const lines = [
      `${icon} [សញ្ញាស្វ័យប្រវត្តិ ICT + FVG · ${signal.assetTitleKm}]`,
      `• សញ្ញា៖ ${signal.actionLabelKm} (${signal.confidencePct}%)`,
      `• ថេរវេលា៖ ${timeframe.toUpperCase()} | Killzone: ${signal.killzoneLabel}`,
      `• តម្លៃបច្ចុប្បន្ន៖ ${fmt(signal.currentPrice)} ${signal.unitLabel}`,
      `• តំបន់ចូល (Entry)៖ ${fmt(signal.entryPrice)} [${fmt(signal.entryZoneLow)}–${fmt(signal.entryZoneHigh)}]`,
      `• កាត់ខាត (SL)៖ ${fmt(signal.stopLoss)}`,
      `• គោលដៅ TP1 (${signal.rr1})៖ ${fmt(signal.tp1)}`,
      `• គោលដៅ TP2 (${signal.rr2})៖ ${fmt(signal.tp2)}`,
    ];
    if (signal.fvgType !== 'NONE' && signal.fvgLow !== null && signal.fvgHigh !== null) {
      lines.push(
        `• FVG (${signal.fvgType})៖ [${fmt(signal.fvgLow)}–${fmt(signal.fvgHigh)}] · CE 50%: ${fmt(signal.fvgCeMid ?? signal.entryPrice)}`
      );
    }
    if (signal.assetKey === 'GOLD') {
      const entryTael = toCambodiaTaelUsd(signal.entryPrice);
      const taelKhr =
        effectiveUsdKhr !== null ? Math.round(entryTael * effectiveUsdKhr) : null;
      lines.push(
        `• មាសកម្ពុជា Entry៖ ~$${entryTael.toFixed(0)}/តម្លឹង${taelKhr ? ` (${taelKhr.toLocaleString()}៛)` : ''}`
      );
    }
    lines.push(
      `• EMA9/21/50: ${fmt(signal.ema9)} / ${fmt(signal.ema21)} / ${fmt(signal.ema50)} | RSI(14): ${signal.rsi14.toFixed(1)}`
    );
    if (signalPaused) {
      lines.push(`⚠️ កំណត់ចំណាំ AI Risk Filter: ${pauseReasonKm || 'កំពុងផ្អាកសញ្ញាបណ្ដោះអាសន្ន'}`);
    }
    return lines.join('\n');
  };

  if (!signal.hasData) {
    return (
      <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <Crosshair className="w-4 h-4 text-indigo-500" />
          <span>ប្រព័ន្ធផ្ដល់សញ្ញាទិញ-លក់ស្វ័យប្រវត្តិ ICT & FVG ({signal.assetTitleKm})</span>
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {signal.summaryKm}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Crosshair className="w-4 h-4 text-indigo-500 shrink-0" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              ប្រព័ន្ធសញ្ញាទិញ-លក់ស្វ័យប្រវត្តិ ICT & FVG — {signal.assetTitleKm}
            </h2>
            <span className="rounded-md border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300">
              {timeframe.toUpperCase()}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3 h-3 text-amber-500" />
              {signal.killzoneLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              តំបន់:{' '}
              <strong className="text-slate-700 dark:text-slate-200">
                {signal.dealingZone}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              FVG:{' '}
              <strong className="text-purple-600 dark:text-purple-300">
                {signal.fvgType === 'BISI'
                  ? 'Bullish BISI'
                  : signal.fvgType === 'SIBI'
                    ? 'Bearish SIBI'
                    : 'គ្មាន FVG ថ្មី'}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleLevelsOnChart}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              showLevelsOnChart
                ? 'border-indigo-500/50 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {showLevelsOnChart ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span>បង្ហាញ Entry/SL/TP លើក្រាប</span>
          </button>

          <button
            type="button"
            disabled={isSendingTelegram}
            onClick={() => onSendTelegramSignal(buildSignalTelegramMsg())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-60 px-2.5 py-1.5 text-xs font-semibold text-sky-700 dark:text-sky-300 transition-colors cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>ផ្ញើសញ្ញា Telegram</span>
          </button>
        </div>
      </div>

      {/* AI Risk Filter Safety Gate Notice */}
      {signalPaused && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200">
          <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold">
              AI Risk Filter កំពុងផ្អាកការចូល Order ស្វ័យប្រវត្តិ (Signal Paused)
            </div>
            <div className="text-[11px] opacity-90 mt-0.5">
              {pauseReasonKm ||
                'មានហានិភ័យព័ត៌មានក្រហម USD ឬការប្រែប្រួលខ្លាំង — សូមរង់ចាំការបញ្ជាក់ Liquidity Sweep + MSS + FVG មុនចូល។'}
            </div>
          </div>
        </div>
      )}

      {/* Main Signal Verdict + Confidence Meter */}
      <div
        className={`rounded-xl border p-4 ${actionTheme.border} ${actionTheme.bg} flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4`}
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs sm:text-sm font-bold ${actionTheme.badge}`}
            >
              <ActionIcon className="w-4 h-4" />
              {signal.actionLabelKm}
            </span>
            {isStrong && !signalPaused && (
              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-600 text-white px-2 py-0.5 text-[10px] font-bold">
                <Zap className="w-3 h-3" />
                High Confluence
              </span>
            )}
            {signal.priceInFvg && signal.fvgType !== 'NONE' && (
              <span className="inline-flex items-center gap-1 rounded-md border border-purple-500/40 bg-purple-500/15 px-2 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                តម្លៃកំពុងប៉ះ FVG Zone!
              </span>
            )}
          </div>
          <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            {signal.summaryKm}
          </p>
        </div>

        <div className="shrink-0 min-w-[200px] space-y-1.5 rounded-lg border border-slate-200/70 dark:border-slate-800 bg-white/80 dark:bg-slate-950/70 p-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              ភាពជឿជាក់ (Confluence)
            </span>
            <span className={`font-mono font-bold tabular-nums ${actionTheme.text}`}>
              {signal.confidencePct}%
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${actionTheme.bar}`}
              style={{width: `${signal.confidencePct}%`}}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <span className="text-emerald-600 dark:text-emerald-400">
              ទិញ: +{signal.bullPoints}
            </span>
            <span className="text-rose-600 dark:text-rose-400">
              លក់: -{signal.bearPoints}
            </span>
          </div>
        </div>
      </div>

      {/* Automated Trade Plan Grid: Entry, Stop Loss, TP1, TP2 */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* Entry Zone */}
        <div className="rounded-lg border border-blue-500/35 bg-blue-500/5 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-blue-700 dark:text-blue-300 font-semibold">
            <span>ចំណុចចូល (Entry / CE 50%)</span>
            <Target className="w-3.5 h-3.5" />
          </div>
          <div className="font-mono text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {fmt(signal.entryPrice)}{' '}
            <span className="text-xs font-normal text-slate-500">
              {signal.unitLabel}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            Zone: {fmt(signal.entryZoneLow)} – {fmt(signal.entryZoneHigh)}
          </div>
          {signal.assetKey === 'GOLD' && (
            <div className="text-[11px] font-mono text-amber-600 dark:text-amber-300 tabular-nums">
              ≈ ${toCambodiaTaelUsd(signal.entryPrice).toFixed(0)}/តម្លឹង
              {effectiveUsdKhr
                ? ` (${Math.round(toCambodiaTaelUsd(signal.entryPrice) * effectiveUsdKhr).toLocaleString()}៛)`
                : ''}
            </div>
          )}
        </div>

        {/* Stop Loss */}
        <div className="rounded-lg border border-rose-500/35 bg-rose-500/5 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
            <span>កាត់ខាត (Stop Loss - SL)</span>
            <ShieldAlert className="w-3.5 h-3.5" />
          </div>
          <div className="font-mono text-base font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {fmt(signal.stopLoss)}{' '}
            <span className="text-xs font-normal text-slate-500">
              {signal.unitLabel}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            ហានិភ័យ: {fmt(Math.abs(signal.entryPrice - signal.stopLoss))}{' '}
            {signal.unitLabel}
          </div>
          {signal.assetKey === 'GOLD' && (
            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              ≈ ${toCambodiaTaelUsd(signal.stopLoss).toFixed(0)}/តម្លឹង
            </div>
          )}
        </div>

        {/* Take Profit 1 */}
        <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/5 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
            <span>គោលដៅ TP1 ({signal.rr1})</span>
            <CheckCircle2 className="w-3.5 h-3.5" />
          </div>
          <div className="font-mono text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {fmt(signal.tp1)}{' '}
            <span className="text-xs font-normal text-slate-500">
              {signal.unitLabel}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            ផលចំណេញ: +{fmt(Math.abs(signal.tp1 - signal.entryPrice))}{' '}
            {signal.unitLabel}
          </div>
          {signal.assetKey === 'GOLD' && (
            <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
              ≈ ${toCambodiaTaelUsd(signal.tp1).toFixed(0)}/តម្លឹង
            </div>
          )}
        </div>

        {/* Take Profit 2 */}
        <div className="rounded-lg border border-teal-500/35 bg-teal-500/5 p-3 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-teal-700 dark:text-teal-300 font-semibold">
            <span>គោលដៅ TP2 ({signal.rr2})</span>
            <CheckCircle2 className="w-3.5 h-3.5" />
          </div>
          <div className="font-mono text-base font-bold text-teal-600 dark:text-teal-400 tabular-nums">
            {fmt(signal.tp2)}{' '}
            <span className="text-xs font-normal text-slate-500">
              {signal.unitLabel}
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            ផលចំណេញ: +{fmt(Math.abs(signal.tp2 - signal.entryPrice))}{' '}
            {signal.unitLabel}
          </div>
          {signal.assetKey === 'GOLD' && (
            <div className="text-[11px] font-mono text-teal-700 dark:text-teal-300 tabular-nums">
              ≈ ${toCambodiaTaelUsd(signal.tp2).toFixed(0)}/តម្លឹង
            </div>
          )}
        </div>
      </div>

      {/* ICT & FVG Confluence Verification Checklist */}
      <div className="space-y-2">
        <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
          បញ្ជីផ្ទៀងផ្ទាត់លក្ខខណ្ឌ ICT & FVG (Confluence Checklist)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {signal.checklist.map((item) => {
            const badgeCls =
              item.status === 'BUY'
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : item.status === 'SELL'
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300';
            const badgeText =
              item.status === 'BUY'
                ? 'ទិញ (BUY)'
                : item.status === 'SELL'
                  ? 'លក់ (SELL)'
                  : 'ធម្មតា';
            return (
              <div
                key={item.id}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 px-3 py-2 flex items-start justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    {item.labelKm}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed mt-0.5 break-words">
                    {item.detailKm}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold ${badgeCls}`}
                >
                  {badgeText}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
