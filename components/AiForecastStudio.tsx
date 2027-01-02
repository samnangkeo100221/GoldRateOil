'use client';

import React, {useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Compass,
  Loader2,
  Minus,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {AssetForecast, MarketState} from '@/lib/indicators';

interface AiForecastStudioProps {
  state: MarketState;
  activePage: 'forex' | 'gold' | 'fuel' | 'news' | 'info';
  horizon: '24H' | '7D' | '30D';
  onChangeHorizon: (h: '24H' | '7D' | '30D') => void;
  aiLoading: boolean;
  aiError: string | null;
  onRunForecast: (options?: {
    horizon?: '24H' | '7D' | '30D';
    customQuestion?: string;
  }) => void;
}

function biasStyle(bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL') {
  if (bias === 'BULLISH') {
    return {
      label: 'និន្នាការឡើង (Bullish)',
      badge: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
      Icon: TrendingUp,
    };
  }
  if (bias === 'BEARISH') {
    return {
      label: 'និន្នាការចុះ (Bearish)',
      badge: 'border-rose-500/40 bg-rose-500/15 text-rose-300',
      Icon: TrendingDown,
    };
  }
  return {
    label: 'ដើរថេរ (Neutral)',
    badge: 'border-slate-600 bg-slate-800 text-slate-300',
    Icon: Minus,
  };
}

function ForecastAssetCard({
  title,
  subtitle,
  livePriceText,
  forecast,
  riskScore,
  highlighted,
}: {
  title: string;
  subtitle: string;
  livePriceText: string;
  forecast?: AssetForecast;
  riskScore?: number;
  highlighted?: boolean;
}) {
  const b = biasStyle(forecast?.bias ?? 'NEUTRAL');
  const BiasIcon = b.Icon;

  return (
    <div
      className={`rounded-xl border p-4 flex flex-col justify-between transition-colors ${
        highlighted
          ? 'border-indigo-500/50 bg-[#0F172A] shadow-sm shadow-indigo-950/50'
          : 'border-slate-800 bg-[#0B1220]'
      }`}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs font-bold text-slate-100">{title}</div>
            <div className="text-[11px] text-slate-400">{subtitle}</div>
          </div>
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold shrink-0 ${b.badge}`}
          >
            <BiasIcon className="h-3 w-3" />
            {b.label}
          </span>
        </div>

        <div className="flex items-baseline justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2">
          <span className="text-[11px] text-slate-400">តម្លៃផ្ទាល់</span>
          <span className="font-mono text-xs font-bold text-slate-100 tabular-nums">
            {livePriceText}
          </span>
        </div>

        {forecast ? (
          <>
            <div className="rounded-lg border border-indigo-500/25 bg-indigo-950/20 px-3 py-2">
              <div className="flex items-center justify-between text-[11px] text-indigo-200/80">
                <span className="inline-flex items-center gap-1">
                  <Target className="h-3 w-3 text-indigo-400" />
                  គោលដៅព្យាករណ៍ (Target)
                </span>
                <span className="font-mono font-bold text-indigo-300">
                  ទំនុកចិត្ត {forecast.confidencePct}%
                </span>
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-white tabular-nums">
                {forecast.targetRange}
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-indigo-400"
                  style={{width: `${Math.min(100, forecast.confidencePct)}%`}}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5">
                <div className="text-slate-400">Support សំខាន់</div>
                <div className="mt-0.5 font-mono font-semibold text-emerald-300 tabular-nums">
                  {forecast.keySupport}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-1.5">
                <div className="text-slate-400">Resistance សំខាន់</div>
                <div className="mt-0.5 font-mono font-semibold text-rose-300 tabular-nums">
                  {forecast.keyResistance}
                </div>
              </div>
            </div>

            <p className="text-xs leading-relaxed text-slate-300">
              {forecast.rationaleKm}
            </p>
          </>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-800 px-3 py-4 text-center text-[11px] text-slate-500">
            ចុច «វិភាគ & ព្យាករណ៍ដោយ Gemini AI» ដើម្បីបង្កើតតម្លៃគោលដៅ Support / Resistance
          </div>
        )}
      </div>

      {typeof riskScore === 'number' && (
        <div className="mt-3 flex items-center justify-between border-t border-slate-800/80 pt-2 text-[11px]">
          <span className="text-slate-400">កម្រិតហានិភ័យ (Risk Score)</span>
          <span
            className={`font-mono font-bold ${
              riskScore >= 7
                ? 'text-rose-400'
                : riskScore >= 4
                  ? 'text-amber-300'
                  : 'text-emerald-400'
            }`}
          >
            {riskScore} / 10
          </span>
        </div>
      )}
    </div>
  );
}

export default function AiForecastStudio({
  state,
  activePage,
  horizon,
  onChangeHorizon,
  aiLoading,
  aiError,
  onRunForecast,
}: AiForecastStudioProps) {
  const [question, setQuestion] = useState('');
  const ai = state.aiRiskAnalysis;

  const quickPrompts =
    activePage === 'gold'
      ? [
          'តើមាស XAU/USD និងមាសតម្លឹងកម្ពុជាគួរទិញ ឬរង់ចាំ?',
          'វិភាគចំណុច Liquidity Sweep & FVG សម្រាប់មាសថ្ងៃនេះ',
          'ឥទ្ធិពល DXY និង US10Y លើតម្លៃមាសសប្ដាហ៍នេះ',
        ]
      : activePage === 'forex'
        ? [
            'ព្យាករណ៍អត្រា USD/KHR (ACLEDA & NBC) សប្ដាហ៍នេះ',
            'តើសន្ទស្សន៍ DXY នឹងបន្តឡើង ឬថយចុះ?',
            'ពេលណាល្អបំផុតដើម្បីប្ដូរប្រាក់ USD ទៅ KHR?',
          ]
        : activePage === 'fuel'
          ? [
              'ព្យាករណ៍តម្លៃសាំង EA92 / ម៉ាស៊ូតកម្ពុជានៅជុំបន្ទាប់',
              'ឥទ្ធិពល Brent & WTI លើតម្លៃប្រេងនៅកម្ពុជា',
              'តើតម្លៃប្រេងឆៅមានហានិភ័យឡើងថ្លៃខ្លាំងដែរឬទេ?',
            ]
          : [
              'សង្ខេបទិសដៅមាស ដុល្លារ និងប្រេងសម្រាប់សប្ដាហ៍នេះ',
              'ព័ត៌មានក្រហម USD ណាដែលមានហានិភ័យខ្ពស់បំផុត?',
              'អនុសាសន៍គ្រប់គ្រងហានិភ័យ និងទំហំ Lot ថ្ងៃនេះ',
            ];

  const handleSubmitQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    onRunForecast({horizon, customQuestion: question.trim()});
  };

  const taelUsd =
    state.goldOz !== null
      ? state.goldOz * 1.20565 + (state.khGoldPremiumPerTael || 0)
      : null;

  return (
    <section
      aria-label="ការវិភាគ និងព្យាករណ៍ទីផ្សារដោយ Gemini AI"
      className="rounded-2xl border border-indigo-500/35 bg-[#101828] p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-400/40 bg-indigo-500/15 text-indigo-300">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-slate-100">
                ការវិភាគ និងព្យាករណ៍ទីផ្សារដោយ Gemini AI
              </h2>
              {ai?.horizon && (
                <span className="rounded-md border border-indigo-500/35 bg-indigo-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-indigo-200">
                  Horizon: {ai.horizon}
                </span>
              )}
              {ai && (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <Clock className="h-3 w-3" />
                  {new Date(ai.analyzedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              វិភាគទិន្នន័យផ្ទាល់ XAU/USD, មាសតម្លឹង, USD/KHR, DXY, US10Y, Brent/WTI & ប្រតិទិនសេដ្ឋកិច្ចអាមេរិក ដើម្បីព្យាករណ៍គោលដៅតម្លៃ និងហានិភ័យ
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl border border-slate-700 bg-[#0B1220] p-0.5 text-xs">
            {(
              [
                ['24H', '24 ម៉ោង'],
                ['7D', '7 ថ្ងៃ'],
                ['30D', '30 ថ្ងៃ'],
              ] as const
            ).map(([h, label]) => (
              <button
                key={h}
                type="button"
                onClick={() => onChangeHorizon(h)}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition cursor-pointer ${
                  horizon === h
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              onRunForecast({horizon, customQuestion: question.trim()})
            }
            disabled={aiLoading}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-60 cursor-pointer"
          >
            {aiLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {aiLoading ? 'កំពុងវិភាគ...' : 'វិភាគ & ព្យាករណ៍ថ្មី'}
          </button>
        </div>
      </div>

      {/* Interactive Custom Market Question Form */}
      <form onSubmit={handleSubmitQuestion} className="space-y-2">
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="សួរ Gemini AI អំពីទីផ្សារ (ឧ. តើមាស XAU/USD គួរទិញ ឬរង់ចាំ? ឬ ព្យាករណ៍ USD/KHR សប្ដាហ៍នេះ...)"
            className="flex-1 rounded-xl border border-slate-700 bg-[#0B1220] px-3.5 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={aiLoading}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-400/40 bg-indigo-500/20 px-4 py-2.5 text-xs font-bold text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Send className="h-3.5 w-3.5" />
            សួរ & ព្យាករណ៍
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              disabled={aiLoading}
              onClick={() => {
                setQuestion(qp);
                onRunForecast({horizon, customQuestion: qp});
              }}
              className="rounded-lg border border-slate-800 bg-[#0B1220] px-2.5 py-1 text-[11px] text-slate-300 hover:border-indigo-500/40 hover:text-indigo-200 transition cursor-pointer disabled:opacity-50"
            >
              {qp}
            </button>
          ))}
        </div>
      </form>

      {/* Real API Error Notice */}
      {aiError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{aiError}</span>
        </div>
      )}

      {/* 3-Market Structured Price Forecast Grid */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <ForecastAssetCard
          title="ព្យាករណ៍មាស (XAU/USD & តម្លឹង)"
          subtitle="Spot Gold + មាស 24K កម្ពុជា"
          livePriceText={
            state.goldOz !== null
              ? `$${state.goldOz.toFixed(2)}/oz${
                  taelUsd !== null ? ` · $${taelUsd.toFixed(0)}/តម្លឹង` : ''
                }`
              : '--'
          }
          forecast={ai?.goldForecast}
          riskScore={ai?.goldRiskScore}
          highlighted={activePage === 'gold'}
        />

        <ForecastAssetCard
          title="ព្យាករណ៍អត្រាប្ដូរប្រាក់ (USD/KHR & DXY)"
          subtitle="ACLEDA / NBC + US Dollar Index"
          livePriceText={
            state.acledaSell !== null || state.interRate !== null
              ? `${(state.acledaSell ?? state.interRate)?.toLocaleString()} ៛${
                  state.dxyPrice !== null
                    ? ` · DXY ${state.dxyPrice.toFixed(2)}`
                    : ''
                }`
              : '--'
          }
          forecast={ai?.forexForecast}
          riskScore={ai?.usdRiskScore}
          highlighted={activePage === 'forex'}
        />

        <ForecastAssetCard
          title="ព្យាករណ៍ប្រេងឆៅ & ប្រេងកម្ពុជា"
          subtitle="ICE Brent / WTI & EA92 / Diesel"
          livePriceText={
            state.brentOil !== null
              ? `Brent $${state.brentOil.toFixed(2)}${
                  state.khGasoline !== null
                    ? ` · ${state.khGasoline.toLocaleString()}៛/L`
                    : ''
                }`
              : '--'
          }
          forecast={ai?.oilForecast}
          riskScore={ai?.oilRiskScore}
          highlighted={activePage === 'fuel'}
        />
      </div>

      {/* Macro Summary, Key Drivers & Custom Answer */}
      {ai && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3.5 lg:col-span-7 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-300">
              <Compass className="h-4 w-4" />
              សង្ខេបការវិភាគម៉ាក្រូ & ចម្លើយ Gemini AI
            </div>
            <p className="text-xs leading-relaxed text-slate-200">
              {ai.summaryKm}
            </p>
            {ai.customAnswerKm && (
              <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/25 p-2.5 text-xs leading-relaxed text-indigo-100">
                <strong className="text-indigo-300">ចំណុចសំខាន់ / ចម្លើយផ្ទាល់៖ </strong>
                {ai.customAnswerKm}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0B1220] p-3.5 lg:col-span-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                កត្តាជំរុញទីផ្សារសំខាន់ៗ (Key Drivers)
              </span>
              <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-200">
                <ShieldAlert className="h-3 w-3 text-amber-400" />
                Risk {ai.overallRiskScore}/10
              </span>
            </div>

            {ai.keyDriversKm && ai.keyDriversKm.length > 0 ? (
              <ul className="space-y-1.5 text-xs text-slate-300">
                {ai.keyDriversKm.map((driver, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />
                    <span>{driver}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/20 p-2.5 text-xs text-emerald-100">
              <strong className="text-emerald-300">អនុសាសន៍យុទ្ធសាស្ត្រ៖ </strong>
              {ai.actionRecommendationKm}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
