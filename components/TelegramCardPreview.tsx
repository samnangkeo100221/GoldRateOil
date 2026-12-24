'use client';

import React, {useMemo, useState} from 'react';
import {Copy, Check, Code2, FileText, LayoutTemplate} from 'lucide-react';
import {
  buildRsiBar,
  buildTelegramReportV10,
  buildTelegramReportV10Markdown,
  formatIctReportTimestamp,
  getIctSessionLabel,
  getTrendEmoji,
  TelegramReportInput,
} from '@/lib/telegram-report';
import {calcRSI, detectFVG, forecastSeries} from '@/lib/indicators';

interface TelegramCardPreviewProps {
  reportInput: TelegramReportInput;
  onCopy?: (format: 'card' | 'markdown' | 'plain') => void;
}

type PreviewMode = 'card' | 'markdown' | 'plain';

function derivePct(current: number | null, series: number[] | undefined): {
  delta: number | null;
  pct: number | null;
} {
  if (current === null || !Array.isArray(series)) {
    return {delta: null, pct: null};
  }
  const valid = series.filter((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (valid.length < 2) return {delta: null, pct: null};
  const base = valid[0];
  const delta = Number((current - base).toFixed(2));
  const pct = base > 0 ? Number((((current - base) / base) * 100).toFixed(2)) : null;
  return {delta, pct};
}

function summarizeSeries(
  prices: number[] | undefined,
  ohlc: TelegramReportInput['goldOhlc'],
  decimals: number,
  sessionName: string
) {
  const valid = Array.isArray(prices)
    ? prices.filter((v) => typeof v === 'number' && Number.isFinite(v))
    : [];
  const rsi =
    valid.length >= 2
      ? calcRSI(valid, Math.min(14, Math.max(2, valid.length - 1)))
      : null;
  const fc = valid.length >= 3 ? forecastSeries(valid) : null;
  const fvg = valid.length >= 4 ? detectFVG(valid, decimals, ohlc) : null;

  let forecastText = '⚖️ ដើរទន្ទឹម';
  let conf = fc?.conf || 50;
  let trend: 'UP' | 'DOWN' | 'FLAT' = fc?.trend || 'FLAT';
  if (trend === 'UP') forecastText = '🟢📈 ព្យាករណ៍ឡើង';
  else if (trend === 'DOWN') forecastText = '🔴📉 ព្យាករណ៍ចុះ';
  else if (rsi !== null && rsi >= 60) {
    forecastText = '🟢📈 ព្យាករណ៍ឡើង';
    conf = 60;
    trend = 'UP';
  } else if (rsi !== null && rsi <= 40) {
    forecastText = '🔴📉 ព្យាករណ៍ចុះ';
    conf = 60;
    trend = 'DOWN';
  }

  let ictLine = `NEUTRAL — គ្មាន FVG (${sessionName})`;
  let ictSig: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  if (fvg && fvg.fvgLow !== null && fvg.fvgHigh !== null) {
    const lowStr = fvg.fvgLow.toFixed(decimals);
    const highStr = fvg.fvgHigh.toFixed(decimals);
    if (fvg.sig === 'BUY') {
      ictSig = 'BUY';
      ictLine = `🟢 BUY · Bullish FVG [${lowStr}–${highStr}] (${sessionName})`;
    } else if (fvg.sig === 'SELL') {
      ictSig = 'SELL';
      ictLine = `🔴 SELL · Bearish FVG [${lowStr}–${highStr}] (${sessionName})`;
    }
  }

  return {rsi, next: fc?.next ?? null, forecastText, conf, trend, ictSig, ictLine};
}

function fmtMoney(n: number | null, decimals = 2): string {
  if (n === null || !Number.isFinite(n)) return '--';
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtInt(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '--';
  return Math.round(n).toLocaleString('en-US');
}

function TrendInlineBadge({
  delta,
  pct,
  prefix = '',
  suffix = '',
  decimals = 2,
}: {
  delta: number | null;
  pct: number | null;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}) {
  if (
    (delta === null || !Number.isFinite(delta) || delta === 0) &&
    (pct === null || !Number.isFinite(pct) || pct === 0)
  ) {
    return null;
  }
  const emoji = getTrendEmoji(delta, pct);
  const isUp = (pct ?? delta ?? 0) > 0;
  const parts: string[] = [];
  if (delta !== null && Number.isFinite(delta) && delta !== 0) {
    parts.push(
      `${delta > 0 ? '+' : '-'}${prefix}${Math.abs(delta).toFixed(decimals)}${suffix}`
    );
  }
  if (pct !== null && Number.isFinite(pct) && pct !== 0) {
    parts.push(`${pct > 0 ? '+' : ''}${pct.toFixed(2)}%`);
  }
  return (
    <span
      className={`font-mono text-[11px] font-semibold ${
        isUp ? 'text-emerald-300' : 'text-rose-300'
      }`}
    >
      {emoji} {parts.join(' · ')}
    </span>
  );
}

export default function TelegramCardPreview({
  reportInput,
  onCopy,
}: TelegramCardPreviewProps) {
  const [mode, setMode] = useState<PreviewMode>('plain');
  const [copied, setCopied] = useState(false);

  const plainText = useMemo(
    () => buildTelegramReportV10(reportInput),
    [reportInput]
  );
  const markdownText = useMemo(
    () => buildTelegramReportV10Markdown(reportInput),
    [reportInput]
  );

  const sessionName = getIctSessionLabel(reportInput.nowMs);
  const timestamp = formatIctReportTimestamp(reportInput.nowMs);
  const fxChange = derivePct(reportInput.interRate, reportInput.interSeries);
  const goldChange = derivePct(reportInput.goldOz, reportInput.goldSeries);
  const fxStats = summarizeSeries(
    reportInput.interSeries,
    reportInput.interOhlc,
    0,
    sessionName
  );
  const goldStats = summarizeSeries(
    reportInput.goldSeries,
    reportInput.goldOhlc,
    2,
    sessionName
  );

  const gap =
    reportInput.interRate !== null && reportInput.acledaSell !== null
      ? reportInput.interRate - reportInput.acledaSell
      : null;
  const premium = reportInput.khGoldPremiumPerTael ?? 0;
  const taelPrice =
    reportInput.goldOz !== null
      ? (reportInput.goldOz / 31.1035) * 37.5 + premium
      : null;
  const chiPrice = taelPrice !== null ? taelPrice / 10 : null;

  const khNews = (reportInput.newsItems || [])
    .filter((n) => n.region === 'CAMBODIA' && n.title.trim())
    .slice(0, 2);
  const globalNews = (reportInput.newsItems || [])
    .filter((n) => n.region === 'GLOBAL' && n.title.trim())
    .slice(0, 2);
  const orderedNews = [...khNews, ...globalNews];

  const oilPct = reportInput.brentChangePct ?? null;
  const oilForecast =
    oilPct === null
      ? '⚖️ តម្លៃប្រេងមានស្ថិរភាព'
      : oilPct >= 2
        ? '🚀📈 តម្លៃប្រេងហក់ឡើងខ្លាំង'
        : oilPct >= 0.8
          ? '🟢📈 តម្លៃប្រេងមានទំនោរឡើង'
          : oilPct <= -2
            ? '💥📉 តម្លៃប្រេងធ្លាក់ចុះខ្លាំង'
            : oilPct <= -0.8
              ? '🔴📉 តម្លៃប្រេងមានទំនោរចុះ'
              : '⚖️ តម្លៃប្រេងមានស្ថិរភាព';

  const handleCopy = () => {
    const content = mode === 'markdown' ? markdownText : plainText;
    navigator.clipboard
      ?.writeText(content)
      .then(() => {
        setCopied(true);
        onCopy?.(mode);
        setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {
        onCopy?.(mode);
      });
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0e1621] text-slate-100 overflow-hidden shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-[#17212b] border-b border-slate-800/80">
        <div className="flex items-center gap-1 text-[11px]">
          <button
            type="button"
            onClick={() => setMode('card')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
              mode === 'card'
                ? 'bg-sky-600/25 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutTemplate className="w-3 h-3" />
            <span>Card Preview</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('markdown')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
              mode === 'markdown'
                ? 'bg-sky-600/25 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Code2 className="w-3 h-3" />
            <span>MarkdownV2</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('plain')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
              mode === 'plain'
                ? 'bg-sky-600/25 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <FileText className="w-3 h-3" />
            <span>Plain</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-700 cursor-pointer transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span>បានចម្លង</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>ចម្លង</span>
            </>
          )}
        </button>
      </div>

      {mode === 'card' && (
        <div className="p-4 space-y-3 text-xs leading-relaxed">
          <div className="rounded-xl bg-[#182533] border border-slate-700/60 p-3.5 space-y-3">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-slate-100">
                📊 របាយការណ៍សេដ្ឋកិច្ច &amp; ICT V10.2
              </div>
              <code className="px-1.5 py-0.5 rounded bg-sky-950/90 text-sky-300 font-mono text-[11px]">
                {sessionName}
              </code>
            </div>

            {/* USD/KHR Quote Card */}
            <div className="space-y-1">
              <div className="font-semibold text-slate-100">
                💵 អត្រាប្តូរប្រាក់ USD/KHR
              </div>
              <blockquote className="border-l-[3px] border-sky-400 bg-[#203040]/70 rounded-r-lg px-3 py-2 space-y-1 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-x-2">
                  <span>🏦 <strong>ACLEDA</strong>:</span>
                  <span>
                    ទិញ{' '}
                    <code className="px-1 rounded bg-slate-900/70 text-sky-200 font-mono">
                      {fmtInt(reportInput.acledaBuy)}
                    </code>{' '}
                    | លក់{' '}
                    <code className="px-1 rounded bg-slate-900/70 text-sky-200 font-mono">
                      {fmtInt(reportInput.acledaSell)}
                    </code>{' '}
                    ៛
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2">
                  <span>🏪 <strong>ផ្សារក្រៅ</strong>:</span>
                  {reportInput.marketBuy !== null &&
                  reportInput.marketSell !== null ? (
                    <span>
                      ទិញ{' '}
                      <code className="px-1 rounded bg-slate-900/70 text-sky-200 font-mono">
                        {fmtInt(reportInput.marketBuy)}
                      </code>{' '}
                      | លក់{' '}
                      <code className="px-1 rounded bg-slate-900/70 text-sky-200 font-mono">
                        {fmtInt(reportInput.marketSell)}
                      </code>{' '}
                      ៛
                    </span>
                  ) : (
                    <span className="italic text-slate-400">មិនទាន់មានទិន្នន័យ</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>🌍 <strong>Forex</strong>:</span>
                  <code className="px-1 rounded bg-slate-900/70 text-sky-200 font-mono">
                    {reportInput.interRate !== null
                      ? `${fmtMoney(reportInput.interRate, 2)} KHR`
                      : '--'}
                  </code>
                  {gap !== null && (
                    <span className="text-slate-300 font-mono text-[11px]">
                      ({gap >= 0 ? '+' : ''}
                      {gap.toFixed(2)}៛)
                    </span>
                  )}
                  <TrendInlineBadge
                    delta={fxChange.delta}
                    pct={fxChange.pct}
                    suffix=" ៛"
                  />
                </div>
                <div>
                  🔮 ព្យាករណ៍: <strong>{fxStats.forecastText}</strong> ({fxStats.conf}%)
                </div>
                <div>
                  📶 RSI:{' '}
                  <code className="px-1 rounded bg-slate-900/70 text-emerald-300 font-mono text-[11px]">
                    {buildRsiBar(fxStats.rsi)}
                  </code>
                </div>
                <div className="text-slate-200">🧠 ICT: {fxStats.ictLine}</div>
                <div>
                  📢 ណែនាំ:{' '}
                  <strong>
                    {fxStats.ictSig === 'BUY' && fxStats.trend === 'UP'
                      ? '🟢📈 ឱកាសទិញ USD'
                      : fxStats.ictSig === 'SELL' && fxStats.trend === 'DOWN'
                        ? '🔴📉 ឱកាសលក់ USD'
                        : '⚖️ រង់ចាំមើលសិន'}
                  </strong>
                </div>
              </blockquote>
            </div>

            {/* Gold Quote Card */}
            <div className="space-y-1">
              <div className="font-semibold text-slate-100">
                🥇 តម្លៃមាស &amp; ICT XAU/USD
              </div>
              <blockquote className="border-l-[3px] border-amber-400 bg-[#2b2920]/55 rounded-r-lg px-3 py-2 space-y-1 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>💰 <strong>Spot</strong>:</span>
                  <code className="px-1 rounded bg-slate-900/70 text-amber-200 font-mono">
                    {reportInput.goldOz !== null
                      ? `$${fmtMoney(reportInput.goldOz, 2)} / oz`
                      : '--'}
                  </code>
                  <TrendInlineBadge
                    delta={goldChange.delta}
                    pct={goldChange.pct}
                    prefix="$"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-x-2">
                  <span>🏆 <strong>កម្ពុជា</strong>:</span>
                  <code className="px-1 rounded bg-slate-900/70 text-amber-200 font-mono">
                    {taelPrice !== null ? `$${fmtMoney(taelPrice, 2)}` : '--'}
                  </code>
                  <span>/តម្លឹង |</span>
                  <code className="px-1 rounded bg-slate-900/70 text-amber-200 font-mono">
                    {chiPrice !== null ? `$${fmtMoney(chiPrice, 2)}` : '--'}
                  </code>
                  <span>/ជី</span>
                </div>
                <div>
                  🔮 ព្យាករណ៍: <strong>{goldStats.forecastText}</strong> ({goldStats.conf}%)
                </div>
                <div>
                  📶 RSI:{' '}
                  <code className="px-1 rounded bg-slate-900/70 text-emerald-300 font-mono text-[11px]">
                    {buildRsiBar(goldStats.rsi)}
                  </code>
                </div>
                <div className="text-slate-200">🧠 ICT: {goldStats.ictLine}</div>
                <div>
                  👉 ផែនការ:{' '}
                  <strong>
                    {goldStats.ictSig === 'BUY' && goldStats.trend === 'UP'
                      ? '🟢📈 ផែនការទិញ'
                      : goldStats.ictSig === 'SELL' && goldStats.trend === 'DOWN'
                        ? '🔴📉 ផែនការលក់'
                        : '⚖️ ដើរទន្ទឹម'}
                  </strong>
                  {goldStats.next !== null && (
                    <span className="ml-1 text-slate-300">
                      (ប៉ាន់ស្មាន:{' '}
                      <code className="px-1 rounded bg-slate-900/70 text-amber-200 font-mono">
                        ${goldStats.next.toFixed(2)}
                      </code>
                      )
                    </span>
                  )}
                </div>
              </blockquote>
            </div>

            {/* Fuel Quote Card */}
            <div className="space-y-1">
              <div className="font-semibold text-slate-100">
                ⛽ តម្លៃសាំង &amp; ម៉ាស៊ូត
              </div>
              <blockquote className="border-l-[3px] border-emerald-400 bg-[#1c2e2a]/60 rounded-r-lg px-3 py-2 space-y-1 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-x-2">
                  <span>🇰🇭 <strong>កម្ពុជា</strong>:</span>
                  <span>
                    សាំង{' '}
                    <code className="px-1 rounded bg-slate-900/70 text-emerald-200 font-mono">
                      {reportInput.khGasoline !== null
                        ? `${fmtInt(reportInput.khGasoline)} ៛/L`
                        : '--'}
                    </code>{' '}
                    | ម៉ាស៊ូត{' '}
                    <code className="px-1 rounded bg-slate-900/70 text-emerald-200 font-mono">
                      {reportInput.khDiesel !== null
                        ? `${fmtInt(reportInput.khDiesel)} ៛/L`
                        : '--'}
                    </code>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>🛢️ <strong>Brent</strong>:</span>
                  <code className="px-1 rounded bg-slate-900/70 text-emerald-200 font-mono">
                    {reportInput.brentOil !== null
                      ? `$${fmtMoney(reportInput.brentOil, 2)}`
                      : '--'}
                  </code>
                  <TrendInlineBadge delta={null} pct={oilPct} />
                </div>
                <div>
                  ⛽ <strong>WTI</strong>:{' '}
                  <code className="px-1 rounded bg-slate-900/70 text-emerald-200 font-mono">
                    {reportInput.wtiOil !== null
                      ? `$${fmtMoney(reportInput.wtiOil, 2)}`
                      : '--'}
                  </code>
                </div>
                <div>
                  🔮 ទំនោរ: <strong>{oilForecast}</strong>
                </div>
              </blockquote>
            </div>

            {/* News Card */}
            <div className="space-y-1">
              <div className="font-semibold text-slate-100">
                📰 ព័ត៌មានជះឥទ្ធិពលទីផ្សារ
              </div>
              <blockquote className="border-l-[3px] border-slate-500 bg-slate-900/45 rounded-r-lg px-3 py-2 space-y-1 text-[11.5px] text-slate-200">
                {orderedNews.length > 0 ? (
                  orderedNews.map((item, idx) => (
                    <div key={`${item.region}-${idx}`}>
                      {item.region === 'CAMBODIA' ? '🇰🇭' : '🌍'} {item.title.trim()}
                    </div>
                  ))
                ) : (
                  <div className="italic text-slate-400">
                    មិនទាន់មានព័ត៌មានថ្មី
                  </div>
                )}
              </blockquote>
            </div>

            {/* Footer */}
            <div className="text-[11px] italic text-slate-400 pt-1">
              ⏰ {timestamp}
            </div>
          </div>
        </div>
      )}

      {mode === 'markdown' && (
        <pre className="whitespace-pre-wrap text-[11.5px] leading-relaxed p-4 text-sky-200 font-mono tabular-nums overflow-x-auto max-h-[520px]">
          {markdownText}
        </pre>
      )}

      {mode === 'plain' && (
        <pre className="whitespace-pre-wrap text-[11.5px] leading-relaxed p-4 text-emerald-300 font-mono tabular-nums overflow-x-auto max-h-[520px]">
          {plainText}
        </pre>
      )}
    </div>
  );
}
