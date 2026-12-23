'use client';

import React, {useState} from 'react';
import {
  Check,
  Clock,
  Copy,
  Loader2,
  Play,
  Send,
  Server,
} from 'lucide-react';

interface AutoCheckResponse {
  ok: boolean;
  dryRun?: boolean;
  checkedAt?: string;
  triggeredCount?: number;
  triggeredTopics?: string[];
  error?: string;
}

interface TelegramServerAutoCardProps {
  chatId: string;
}

export default function TelegramServerAutoCard({
  chatId,
}: TelegramServerAutoCardProps) {
  const [copiedKey, setCopiedKey] = useState<'url' | 'script' | null>(null);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<string>('');

  const rawOrigin =
    typeof window !== 'undefined' ? window.location.origin : '';
  // External schedulers (Apps Script / cron-job.org) must hit the public shared URL (ais-pre-), not the private dev preview URL (ais-dev-)
  const publicOrigin = rawOrigin.includes('ais-dev-')
    ? rawOrigin.replace('ais-dev-', 'ais-pre-')
    : rawOrigin;
  const endpointUrl = publicOrigin
    ? `${publicOrigin}/api/telegram/auto-check`
    : '/api/telegram/auto-check';

  const appsScriptSnippet = `// Paste into script.google.com -> Run setupTrigger() once
const APP_CHECK_URL = '${endpointUrl}';
const STATE_KEY = 'TG_AUTO_STATE_V1';

function pingAppTelegram() {
  const props = PropertiesService.getScriptProperties();
  const prevRaw = props.getProperty(STATE_KEY);
  const payload = prevRaw ? { prevState: JSON.parse(prevRaw) } : {};
  const res = UrlFetchApp.fetch(APP_CHECK_URL, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() === 200) {
    const data = JSON.parse(res.getContentText());
    if (data && data.ok && data.state) {
      props.setProperty(STATE_KEY, JSON.stringify(data.state));
    }
  }
}

function setupTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => {
    if (t.getHandlerFunction() === 'pingAppTelegram') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('pingAppTelegram').timeBased().everyMinutes(1).create();
}`;

  const copyText = async (text: string, key: 'url' | 'script') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const runServerCheck = async (mode: 'dryRun' | 'force') => {
    setTesting(true);
    setResult('');
    try {
      const resp = await fetch('/api/telegram/auto-check', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          chatId: chatId.trim() || undefined,
          dryRun: mode === 'dryRun',
          force: mode === 'force',
        }),
      });
      const json = (await resp.json()) as AutoCheckResponse;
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

  return (
    <div className="rounded-xl border border-indigo-500/35 bg-indigo-950/20 p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-indigo-400" />
          <h4 className="font-bold text-indigo-100">
            ផ្ញើទៅ Telegram ស្វ័យប្រវត្តិ 24/7 ទោះបិទកម្មវិធី (Server Endpoint)
          </h4>
        </div>
        <span className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-semibold text-indigo-200">
          <Clock className="h-3 w-3" />
          អត្រា &gt;1៛ · ប្រេង &gt;$1 / &gt;1៛ · មាស &gt;$50/oz
        </span>
      </div>

      <p className="text-slate-300 leading-relaxed">
        ដោយសារ Browser បញ្ឈប់កូដពេលអ្នកបិទទំព័រ ហើយ Server លើ Cloud Run សម្រាកពេលគ្មានអ្នកចូល អ្នកអាចឱ្យ{' '}
        <strong>Google Apps Script Trigger (រៀងរាល់ ១ នាទី)</strong> ឬ{' '}
        <strong>cron-job.org</strong> ហៅ Endpoint ខាងក្រោម 24/7 — កូដទាំងអស់នឹងដំណើរការលើកម្មវិធីនេះផ្ទាល់!
      </p>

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
      </div>

      {result && (
        <div className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-[11px] text-slate-200">
          {result}
        </div>
      )}

      {/* Copyable Apps Script Pinger */}
      <div className="space-y-1.5 pt-1">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-200">
            កូដ Google Apps Script ខ្លីៗ (ហៅកម្មវិធីនេះរៀងរាល់ ១ នាទី + រក្សាគោលមាស &gt;$50/oz)
          </span>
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
        <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-[10px] leading-relaxed text-sky-200">
          {appsScriptSnippet}
        </pre>
      </div>
    </div>
  );
}
