'use client';

import React, {useState} from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Flame,
  Loader2,
  Play,
  Power,
  Send,
  Server,
} from 'lucide-react';
import type {TelegramServerStatus} from '@/components/TelegramEasySetupCard';
import {
  DEFAULT_ALERT_THRESHOLDS,
  buildAppPingerAppsScript,
  buildStandaloneAppsScript,
} from '@/lib/alert-thresholds';

interface AutoCheckResponse {
  ok: boolean;
  dryRun?: boolean;
  checkedAt?: string;
  triggeredCount?: number;
  triggeredTopics?: string[];
  error?: string;
  serverStatus?: TelegramServerStatus;
}

interface TelegramServerAutoCardProps {
  chatId: string;
  serverStatus?: TelegramServerStatus | null;
  onStatusUpdate?: (status: TelegramServerStatus) => void;
  getIdToken?: () => Promise<string | null>;
}

export default function TelegramServerAutoCard({
  chatId,
  serverStatus,
  onStatusUpdate,
  getIdToken,
}: TelegramServerAutoCardProps) {
  const [copiedKey, setCopiedKey] = useState<'url' | 'script' | null>(null);
  const [testing, setTesting] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [result, setResult] = useState<string>('');
  const [showScript, setShowScript] = useState(false);
  const [scriptMode, setScriptMode] = useState<'standalone' | 'pinger'>(
    'standalone'
  );
  const [acledaStep, setAcledaStep] = useState<string>(
    String(serverStatus?.acledaStepKhr ?? DEFAULT_ALERT_THRESHOLDS.acledaStepKhr)
  );
  const [forexStep, setForexStep] = useState<string>(
    String(serverStatus?.forexStepKhr ?? DEFAULT_ALERT_THRESHOLDS.forexStepKhr)
  );
  const [khFuelStep, setKhFuelStep] = useState<string>(
    String(serverStatus?.khFuelStepKhr ?? DEFAULT_ALERT_THRESHOLDS.khFuelStepKhr)
  );
  const [goldStep, setGoldStep] = useState<string>(
    String(serverStatus?.goldStepUsd ?? DEFAULT_ALERT_THRESHOLDS.goldStepUsd)
  );
  const [goldExtreme, setGoldExtreme] = useState<string>(
    String(
      serverStatus?.goldExtremeStepUsd ??
        DEFAULT_ALERT_THRESHOLDS.goldExtremeStepUsd
    )
  );
  const [oilStep, setOilStep] = useState<string>(
    String(serverStatus?.oilStepUsd ?? DEFAULT_ALERT_THRESHOLDS.oilStepUsd)
  );
  const [oilExtreme, setOilExtreme] = useState<string>(
    String(
      serverStatus?.oilExtremeStepUsd ??
        DEFAULT_ALERT_THRESHOLDS.oilExtremeStepUsd
    )
  );
  const [oilExtremePct, setOilExtremePct] = useState<string>(
    String(serverStatus?.oilExtremePct ?? DEFAULT_ALERT_THRESHOLDS.oilExtremePct)
  );

  const rawOrigin =
    typeof window !== 'undefined' ? window.location.origin : '';
  // External triggers (Google Apps Script) must hit the public shared URL (ais-pre-), not the private dev preview URL (ais-dev-)
  const publicOrigin = rawOrigin.includes('ais-dev-')
    ? rawOrigin.replace('ais-dev-', 'ais-pre-')
    : rawOrigin;
  const endpointUrl = publicOrigin
    ? `${publicOrigin}/api/telegram/auto-check`
    : '/api/telegram/auto-check';

  const currentRuleConfig = {
    acledaStepKhr: Math.max(1, Number(acledaStep) || DEFAULT_ALERT_THRESHOLDS.acledaStepKhr),
    forexStepKhr: Math.max(1, Number(forexStep) || DEFAULT_ALERT_THRESHOLDS.forexStepKhr),
    khFuelStepKhr: Math.max(1, Number(khFuelStep) || DEFAULT_ALERT_THRESHOLDS.khFuelStepKhr),
    goldStepUsd: Math.max(5, Number(goldStep) || DEFAULT_ALERT_THRESHOLDS.goldStepUsd),
    goldExtremeStepUsd: Math.max(10, Number(goldExtreme) || DEFAULT_ALERT_THRESHOLDS.goldExtremeStepUsd),
    oilStepUsd: Math.max(0.2, Number(oilStep) || DEFAULT_ALERT_THRESHOLDS.oilStepUsd),
    oilExtremeStepUsd: Math.max(0.5, Number(oilExtreme) || DEFAULT_ALERT_THRESHOLDS.oilExtremeStepUsd),
    oilExtremePct: Number.isFinite(Number(oilExtremePct))
      ? Math.max(0, Number(oilExtremePct))
      : DEFAULT_ALERT_THRESHOLDS.oilExtremePct,
  };

  const appsScriptSnippet =
    scriptMode === 'standalone'
      ? buildStandaloneAppsScript(currentRuleConfig, endpointUrl)
      : buildAppPingerAppsScript(endpointUrl);

  const copyText = async (text: string, key: 'url' | 'script') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const authHeaders = async (): Promise<Record<string, string>> => {
    const token = getIdToken ? await getIdToken() : null;
    return {
      'Content-Type': 'application/json',
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
    };
  };

  const toggleServerAuto = async () => {
    if (!onStatusUpdate || !serverStatus) return;
    setToggling(true);
    setResult('');
    try {
      const headers = await authHeaders();
      const nextEnabled = !serverStatus.serverAutoEnabled;
      const resp = await fetch('/api/telegram/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({serverAutoEnabled: nextEnabled}),
      });
      const json = (await resp.json()) as {
        ok: boolean;
        error?: string;
      } & Partial<TelegramServerStatus>;
      if (resp.ok && json.ok) {
        onStatusUpdate(json as TelegramServerStatus);
        setResult(
          nextEnabled
            ? '✅ បានបើក Server Background Auto-Check (រៀងរាល់ 60 វិនាទី)'
            : '⏸️ បានផ្អាក Server Background Auto-Check'
        );
      } else {
        setResult(`❌ ${json.error || 'សូមចូលគណនី Google (Owner) ជាមុន'}`);
      }
    } catch {
      setResult('❌ មិនអាចកែប្រែស្ថានភាព Server Auto-Check បានទេ');
    } finally {
      setToggling(false);
    }
  };

  const saveVolatilityRules = async () => {
    setSavingRules(true);
    setResult('');
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/telegram/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          acledaStepKhr: currentRuleConfig.acledaStepKhr,
          forexStepKhr: currentRuleConfig.forexStepKhr,
          khFuelStepKhr: currentRuleConfig.khFuelStepKhr,
          goldStepUsd: currentRuleConfig.goldStepUsd,
          goldExtremeStepUsd: currentRuleConfig.goldExtremeStepUsd,
          oilStepUsd: currentRuleConfig.oilStepUsd,
          oilExtremeStepUsd: currentRuleConfig.oilExtremeStepUsd,
          oilExtremePct: currentRuleConfig.oilExtremePct,
        }),
      });
      const json = (await resp.json()) as {
        ok: boolean;
        error?: string;
      } & Partial<TelegramServerStatus>;
      if (resp.ok && json.ok) {
        if (onStatusUpdate) onStatusUpdate(json as TelegramServerStatus);
        setResult(
          `✅ បានរក្សាទុកលក្ខខណ្ឌ៖ ACLEDA ≥${json.acledaStepKhr ?? 1}៛ · Forex ≥${json.forexStepKhr ?? 10}៛ · មាស ≥$${json.goldStepUsd ?? 50} · ប្រេងខ្មែរ ≥${json.khFuelStepKhr ?? 1}៛ · ប្រេងពិភពលោក ≥$${json.oilStepUsd ?? 5}`
        );
      } else {
        setResult(`❌ ${json.error || 'សូមចូលគណនី Google (Owner) ជាមុន'}`);
      }
    } catch {
      setResult('❌ មិនអាចរក្សាទុកកម្រិតប្រកាសអាសន្នបានទេ');
    } finally {
      setSavingRules(false);
    }
  };

  const runServerCheck = async (mode: 'dryRun' | 'force') => {
    setTesting(true);
    setResult('');
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/telegram/auto-check', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          chatId: chatId.trim() || undefined,
          dryRun: mode === 'dryRun',
          force: mode === 'force',
        }),
      });
      const json = (await resp.json()) as AutoCheckResponse;
      if (json.serverStatus && onStatusUpdate) {
        onStatusUpdate(json.serverStatus);
      }
      if (!json.ok) {
        setResult(`❌ ${json.error || 'បរាជ័យ'}`);
      } else if (mode === 'dryRun') {
        setResult(
          `✅ ពិនិត្យផ្ទាល់ជោគជ័យ (${json.checkedAt}) — ត្រូវលក្ខខណ្ឌ: ${json.triggeredCount ?? 0} (${json.triggeredTopics?.join(', ') || 'គ្មាន'})`
        );
      } else {
        setResult(`✅ បានផ្ញើសារសង្ខេបផ្ទាល់ពី Server ទៅ Telegram (${json.checkedAt})`);
      }
    } catch {
      setResult('❌ មិនអាចតភ្ជាប់ទៅ /api/telegram/auto-check បានទេ');
    } finally {
      setTesting(false);
    }
  };

  const autoOn = Boolean(serverStatus?.serverAutoEnabled ?? true);
  const schedulerRunning = Boolean(serverStatus?.schedulerRunning);

  return (
    <div className="rounded-xl border border-indigo-500/35 bg-indigo-950/20 p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-indigo-400" />
          <h4 className="font-bold text-indigo-100">
            ផ្ញើទៅ Telegram ស្វ័យប្រវត្តិ 24/7 ទោះបិទកម្មវិធី (Server Auto-Send)
          </h4>
        </div>
        <button
          type="button"
          disabled={toggling || !serverStatus}
          onClick={() => void toggleServerAuto()}
          className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-50 ${
            autoOn
              ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-200'
              : 'border-slate-600 bg-slate-800 text-slate-300'
          }`}
        >
          <Power className="h-3 w-3" />
          <span>{autoOn ? 'Server Auto: ON' : 'Server Auto: OFF'}</span>
        </button>
      </div>

      {/* Live server background status */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 rounded-lg border border-indigo-500/25 bg-slate-950/60 p-2.5 text-[11px]">
        <div>
          <div className="text-slate-400">ស្ថានភាព Timer</div>
          <div className={`font-semibold ${schedulerRunning ? 'text-emerald-400' : 'text-amber-300'}`}>
            {schedulerRunning ? 'កំពុងដំណើរការ (60s)' : 'រង់ចាំ Trigger/Ping'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">ពិនិត្យចុងក្រោយ</div>
          <div className="font-mono text-slate-200 truncate">
            {serverStatus?.lastCheckedAt || 'មិនទាន់មាន'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">ផ្ញើចុងក្រោយ</div>
          <div className="font-mono text-slate-200 truncate">
            {serverStatus?.lastSentAt
              ? new Date(serverStatus.lastSentAt).toLocaleTimeString('en-GB')
              : 'មិនទាន់មាន'}
          </div>
        </div>
        <div>
          <div className="text-slate-400">សារបានផ្ញើសរុប</div>
          <div className="font-mono font-bold text-indigo-300">
            {serverStatus?.totalSentCount ?? 0} សារ
          </div>
        </div>
      </div>

      {serverStatus?.lastError && (
        <div className="rounded-lg border border-amber-500/35 bg-amber-950/30 px-3 py-1.5 text-[11px] text-amber-200">
          ⚠️ កំហុសចុងក្រោយ: {serverStatus.lastError}
        </div>
      )}

      {/* Gold & Oil Extreme Volatility Alert Thresholds */}
      <div className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-rose-200 flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-rose-400" />
            <span>កម្រិតប្រកាសអាសន្នពេលមាស ឬប្រេងប្រែប្រួលខ្លាំង</span>
          </div>
          <button
            type="button"
            disabled={savingRules}
            onClick={() => void saveVolatilityRules()}
            className="inline-flex items-center gap-1 rounded-md bg-rose-600 hover:bg-rose-500 disabled:opacity-50 px-2.5 py-1 text-[10px] font-semibold text-white cursor-pointer"
          >
            {savingRules ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Check className="h-3 w-3" />
            )}
            <span>រក្សាទុកកម្រិត</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
          <label className="space-y-0.5">
            <span className="text-slate-300 block">អេស៊ីលីដា ACLEDA (≥៛)</span>
            <input
              type="number"
              min={1}
              step={1}
              value={acledaStep}
              onChange={(e) => setAcledaStep(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-300 block">Forex USD/KHR (≥៛)</span>
            <input
              type="number"
              min={1}
              step={1}
              value={forexStep}
              onChange={(e) => setForexStep(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-300 block">មាស Forex (≥$/oz)</span>
            <input
              type="number"
              min={5}
              step={5}
              value={goldStep}
              onChange={(e) => setGoldStep(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-300 block">ប្រេងកម្ពុជា សាំង/ម៉ាស៊ូត (≥៛)</span>
            <input
              type="number"
              min={1}
              step={1}
              value={khFuelStep}
              onChange={(e) => setKhFuelStep(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-300 block">ប្រេងអន្តរជាតិ (≥$/bbl)</span>
            <input
              type="number"
              min={0.5}
              step={0.5}
              value={oilStep}
              onChange={(e) => setOilStep(e.target.value)}
              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-rose-300 block">មាសខ្លាំង (≥$/oz)</span>
            <input
              type="number"
              min={10}
              step={10}
              value={goldExtreme}
              onChange={(e) => setGoldExtreme(e.target.value)}
              className="w-full rounded border border-rose-500/40 bg-slate-950 px-2 py-1 font-mono text-rose-200"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-rose-300 block">ប្រេងខ្លាំង (≥$/bbl)</span>
            <input
              type="number"
              min={1}
              step={1}
              value={oilExtreme}
              onChange={(e) => setOilExtreme(e.target.value)}
              className="w-full rounded border border-rose-500/40 bg-slate-950 px-2 py-1 font-mono text-rose-200"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-rose-300 block">Brent ថ្ងៃនេះ (±%, 0=បិទ)</span>
            <input
              type="number"
              min={0}
              step={0.5}
              value={oilExtremePct}
              onChange={(e) => setOilExtremePct(e.target.value)}
              className="w-full rounded border border-rose-500/40 bg-slate-950 px-2 py-1 font-mono text-rose-200"
            />
          </label>
        </div>
      </div>

      {/* Google Apps Script ONLY Instructions */}
      <div className="rounded-lg border border-slate-700/80 bg-slate-900/70 p-3 space-y-2 text-slate-200 leading-relaxed">
        <div className="font-semibold text-sky-300 flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5" />
          <span>ផ្ញើ Telegram តាម Google Apps Script តែមួយគត់ (គ្មានសារស្ទួន!)</span>
        </div>
        <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-300">
          <li>ចុចប៊ូតុង <strong>កូដ Google Apps Script</strong> ខាងក្រោម ហើយ Copy យកទៅដាក់ក្នុង script.google.com។</li>
          <li>ដំណើរការ <code className="font-mono text-emerald-300">setupTrigger()</code> ម្ដង — Apps Script នឹងផ្ញើសារមាស/អត្រា/ប្រេង និងតម្លៃគោលដៅទៅ Telegram 24/7។</li>
        </ol>
        <p className="text-[10px] text-amber-200/90">
          💡 ចំណាំ៖ ដើម្បីឱ្យដំណើរការរហូតទោះ Cloud Run Restart សូមដាក់ <code className="font-mono">TELEGRAM_BOT_TOKEN</code> និង <code className="font-mono">TELEGRAM_CHAT_ID</code> ក្នុង <strong>Settings &gt; Secrets</strong>។
        </p>
      </div>

      {/* Endpoint URL */}
      <div className="flex flex-wrap items-center gap-2">
        <code className="flex-1 min-w-[220px] truncate rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-[11px] text-emerald-300">
          {endpointUrl}
        </code>
        <button
          type="button"
          onClick={() => void copyText(endpointUrl, 'url')}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-100 hover:bg-slate-700 cursor-pointer"
        >
          {copiedKey === 'url' ? (
            <Check className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
          Copy URL
        </button>
      </div>

      {/* Test Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={testing}
          onClick={() => void runServerCheck('dryRun')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
        >
          {testing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          សាកល្បងពិនិត្យ (Dry Run)
        </button>
        <button
          type="button"
          disabled={testing}
          onClick={() => void runServerCheck('force')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/20 px-3 py-1.5 font-semibold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50 cursor-pointer"
        >
          <Send className="h-3.5 w-3.5" />
          ផ្ញើសង្ខេបពី Server ឥឡូវនេះ
        </button>
        <button
          type="button"
          onClick={() => setShowScript((v) => !v)}
          className="inline-flex items-center gap-1 rounded-lg border border-indigo-400/35 bg-indigo-500/15 px-2.5 py-1.5 font-semibold text-indigo-200 hover:bg-indigo-500/25 cursor-pointer"
        >
          <span>{showScript ? 'លាក់កូដ Apps Script' : 'កូដ Google Apps Script'}</span>
        </button>
      </div>

      {result && (
        <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] text-slate-200">
          {result}
        </div>
      )}

      {/* Copyable Apps Script (Standalone 24/7 or Server Pinger) */}
      {showScript && (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-900 border border-slate-700 p-0.5">
              <button
                type="button"
                onClick={() => setScriptMode('standalone')}
                className={`px-2.5 py-1 rounded-md text-[10px] font-semibold cursor-pointer transition-colors ${
                  scriptMode === 'standalone'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                កូដ V10.5 ពេញលេញ (រក្សាមុខងារចាស់ទាំងអស់)
              </button>
              <button
                type="button"
                onClick={() => setScriptMode('pinger')}
                className={`px-2.5 py-1 rounded-md text-[10px] font-semibold cursor-pointer transition-colors ${
                  scriptMode === 'pinger'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Pinger (ហៅ App API)
              </button>
            </div>
            <button
              type="button"
              onClick={() => void copyText(appsScriptSnippet, 'script')}
              className="inline-flex items-center gap-1 rounded-md border border-indigo-400/40 bg-indigo-500/20 px-2 py-1 text-[10px] font-semibold text-indigo-100 hover:bg-indigo-500/30 cursor-pointer"
            >
              {copiedKey === 'script' ? (
                <Check className="h-3 w-3 text-emerald-400" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              Copy Script
            </button>
          </div>
          <p className="text-[11px] text-slate-300 leading-relaxed">
            {scriptMode === 'standalone'
              ? `លក្ខខណ្ឌ V10.5៖ ACLEDA ទិញ/លក់ ≥${currentRuleConfig.acledaStepKhr}៛ · Forex ≥${currentRuleConfig.forexStepKhr}៛ · មាស ≥$${currentRuleConfig.goldStepUsd}/oz · ប្រេង MoC ជុំ 10 ថ្ងៃ · ប្រេងអន្តរជាតិ Brent/WTI ≥$${currentRuleConfig.oilStepUsd}/bbl`
              : 'កូដខ្លីសម្រាប់ Ping មក /api/telegram/auto-check រៀងរាល់ ១ នាទី។'}
          </p>
          <pre className="max-h-96 overflow-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[10px] leading-relaxed text-sky-200">
            {appsScriptSnippet}
          </pre>
        </div>
      )}

      {serverStatus?.lastTriggeredTopics && serverStatus.lastTriggeredTopics.length > 0 && (
        <div className="inline-flex items-center gap-1 text-[10px] text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          <span>សារស្វ័យប្រវត្តិចុងក្រោយ: {serverStatus.lastTriggeredTopics.join(', ')}</span>
        </div>
      )}
    </div>
  );
}
