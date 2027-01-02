'use client';

import React, {useState} from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Search,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

export interface TelegramServerStatus {
  configured: boolean;
  tokenSource: 'env' | 'runtime' | 'none';
  chatIdConfigured: boolean;
  defaultChatId: string;
  chatIdSource: 'env' | 'runtime' | 'none';
  botUsername: string | null;
  serverAutoEnabled: boolean;
  checkIntervalSec: number;
  lastCheckedAt: string | null;
  lastSentAt: string | null;
  lastError: string | null;
  lastTriggeredTopics: string[];
  totalSentCount: number;
  envPersistent: boolean;
  schedulerRunning: boolean;
  acledaStepKhr?: number;
  forexStepKhr?: number;
  khFuelStepKhr?: number;
  goldStepUsd?: number;
  goldExtremeStepUsd?: number;
  oilStepUsd?: number;
  oilExtremeStepUsd?: number;
  oilExtremePct?: number;
}

interface DetectedChat {
  chatId: string;
  title: string;
  type: string;
  username?: string;
  lastText?: string;
}

interface TelegramEasySetupCardProps {
  chatId: string;
  serverStatus: TelegramServerStatus | null;
  onChatIdChange: (val: string) => void;
  onStatusUpdate: (status: TelegramServerStatus) => void;
  onSaveFirestorePrefs?: (chatId: string) => void;
  onSendTest: () => Promise<void>;
  isSending: boolean;
  getIdToken: () => Promise<string | null>;
}

const BOT_TOKEN_REGEX = /^[0-9]{6,15}:[A-Za-z0-9_-]{15,}$/;

export default function TelegramEasySetupCard({
  chatId,
  serverStatus,
  onChatIdChange,
  onStatusUpdate,
  onSaveFirestorePrefs,
  onSendTest,
  isSending,
  getIdToken,
}: TelegramEasySetupCardProps) {
  const [tokenInput, setTokenInput] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [detectedChats, setDetectedChats] = useState<DetectedChat[]>([]);
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err' | 'info';
    text: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const chatInputIsBotToken = BOT_TOKEN_REGEX.test(chatId.trim());
  const configured = Boolean(serverStatus?.configured);
  const tokenSource = serverStatus?.tokenSource || 'none';
  const botUsername = serverStatus?.botUsername || null;

  const copyText = (value: string, key: string) => {
    navigator.clipboard
      ?.writeText(value)
      .then(() => {
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 1800);
      })
      .catch(() => {});
  };

  const authHeaders = async (): Promise<Record<string, string>> => {
    const idToken = await getIdToken();
    return {
      'Content-Type': 'application/json',
      ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
    };
  };

  const handleSaveConfig = async (overrideChatId?: string) => {
    setSaving(true);
    setFeedback(null);
    const finalChat = (overrideChatId ?? chatId).trim();
    const finalToken = tokenInput.trim();

    if (finalChat && BOT_TOKEN_REGEX.test(finalChat)) {
      setFeedback({
        type: 'err',
        text: 'អ្នកបានដាក់ Bot Token ក្នុងប្រអប់ Chat ID! ចុចប៊ូតុង «ផ្លាស់ទីទៅប្រអប់ Bot Token» ខាងក្រោម។',
      });
      setSaving(false);
      return;
    }

    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/telegram/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          botToken: finalToken || undefined,
          chatId: finalChat,
        }),
      });
      const json = (await resp.json()) as {
        ok: boolean;
        error?: string;
      } & Partial<TelegramServerStatus>;

      if (!resp.ok || !json.ok) {
        setFeedback({
          type: 'err',
          text: json.error || 'មិនអាចរក្សាទុកការកំណត់ Telegram បានទេ។',
        });
        return;
      }

      onStatusUpdate(json as TelegramServerStatus);
      if (finalToken) {
        setTokenInput('');
      }
      if (overrideChatId !== undefined) {
        onChatIdChange(overrideChatId);
      }
      if (onSaveFirestorePrefs && finalChat) {
        onSaveFirestorePrefs(finalChat);
      }
      setFeedback({
        type: 'ok',
        text: `✅ រក្សាទុកជោគជ័យ!${json.botUsername ? ` Bot: ${json.botUsername}` : ''}${finalChat ? ` · Chat ID: ${finalChat}` : ''}`,
      });
    } catch {
      setFeedback({
        type: 'err',
        text: 'មានបញ្ហាតភ្ជាប់ទៅកាន់ /api/telegram/config។',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearRuntimeToken = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/telegram/config', {
        method: 'POST',
        headers,
        body: JSON.stringify({clearRuntimeToken: true}),
      });
      const json = (await resp.json()) as {
        ok: boolean;
        error?: string;
      } & Partial<TelegramServerStatus>;
      if (resp.ok && json.ok) {
        onStatusUpdate(json as TelegramServerStatus);
        setFeedback({type: 'info', text: 'បានលុប Bot Token បណ្ដោះអាសន្នចេញពី Server។'});
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDetectChats = async () => {
    setDetecting(true);
    setFeedback(null);
    setDetectedChats([]);
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/telegram/detect-chat', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          botToken: tokenInput.trim() || undefined,
        }),
      });
      const json = (await resp.json()) as {
        ok: boolean;
        error?: string;
        botUsername?: string;
        chats?: DetectedChat[];
        message?: string;
      };
      if (!resp.ok || !json.ok) {
        setFeedback({
          type: 'err',
          text: json.error || 'មិនអាចស្វែងរក Chat ID បានទេ។',
        });
        return;
      }
      setDetectedChats(json.chats || []);
      setFeedback({
        type: (json.chats || []).length > 0 ? 'ok' : 'info',
        text: json.message || 'បានពិនិត្យរួចរាល់។',
      });
      if (json.botUsername && serverStatus) {
        onStatusUpdate({
          ...serverStatus,
          botUsername: json.botUsername,
        });
      }
    } catch {
      setFeedback({
        type: 'err',
        text: 'មានបញ្ហាតភ្ជាប់ទៅកាន់ /api/telegram/detect-chat។',
      });
    } finally {
      setDetecting(false);
    }
  };

  return (
    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/50 space-y-4">
      {/* Header status */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-slate-700/70">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100">
          <Bot className="w-4 h-4 text-sky-500" />
          <span>កំណត់ Telegram Bot ងាយស្រួល (Easy Setup)</span>
        </div>

        <span
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold border ${
            configured
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
          }`}
        >
          {configured ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {botUsername ? `${botUsername} · ` : ''}
                {tokenSource === 'env'
                  ? 'Env Secret (អចិន្ត្រៃយ៍)'
                  : 'បានភ្ជាប់លើ Server'}
              </span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>មិនទាន់ដាក់ Bot Token</span>
            </>
          )}
        </span>
      </div>

      {/* Step 1: Bot Token */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="tgBotTokenInput"
            className="text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            ១. Telegram Bot Token (យកពី <span className="font-mono">@BotFather</span>)
          </label>
          <div className="flex items-center gap-1.5">
            {tokenSource === 'runtime' && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleClearRuntimeToken()}
                className="inline-flex items-center gap-1 text-[10px] text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>លុប Token បណ្ដោះអាសន្ន</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => copyText('TELEGRAM_BOT_TOKEN', 'envToken')}
              className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              title="Copy Secret Name for Settings > Secrets"
            >
              {copiedKey === 'envToken' ? (
                <Check className="w-2.5 h-2.5 text-emerald-500" />
              ) : (
                <Copy className="w-2.5 h-2.5" />
              )}
              TELEGRAM_BOT_TOKEN
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              id="tgBotTokenInput"
              type={showToken ? 'text' : 'password'}
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder={
                tokenSource === 'env'
                  ? 'បានកំណត់អចិន្ត្រៃយ៍ក្នុង Server Secrets រួចរាល់'
                  : tokenSource === 'runtime'
                    ? 'បានរក្សាទុក Token រួចរាល់ (បញ្ចូលថ្មីដើម្បីប្ដូរ)'
                    : 'ឧ. 1234567890:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw'
              }
              autoComplete="off"
              className="w-full pr-9 pl-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-mono"
            />
            <button
              type="button"
              onClick={() => setShowToken((v) => !v)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Toggle token visibility"
            >
              {showToken ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>
          <button
            type="button"
            disabled={saving || (!tokenInput.trim() && !configured)}
            onClick={() => void handleSaveConfig()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5" />
            )}
            <span>រក្សាទុក & ពិនិត្យ</span>
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          Token ត្រូវបានផ្ទៀងផ្ទាត់ និងរក្សាទុកតែលើ Server ប៉ុណ្ណោះ (មិនបង្ហាញទៅ Browser)។ ដើម្បីកុំឱ្យបាត់ពេល Server Restart ឬ Deploy ថ្មី សូមបន្ថែម{' '}
          <code className="font-mono text-slate-700 dark:text-slate-200">TELEGRAM_BOT_TOKEN</code> និង{' '}
          <code className="font-mono text-slate-700 dark:text-slate-200">TELEGRAM_CHAT_ID</code> ក្នុង <strong>Settings &gt; Secrets</strong> ផង។
        </p>
      </div>

      {/* Step 2: Chat ID + Auto-Detect */}
      <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-700/70">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="telegramChatIdInput"
            className="text-xs font-semibold text-slate-700 dark:text-slate-200"
          >
            ២. Telegram Chat ID ឬ Channel
          </label>
          <button
            type="button"
            onClick={() => copyText('TELEGRAM_CHAT_ID', 'envChat')}
            className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {copiedKey === 'envChat' ? (
              <Check className="w-2.5 h-2.5 text-emerald-500" />
            ) : (
              <Copy className="w-2.5 h-2.5" />
            )}
            TELEGRAM_CHAT_ID
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="telegramChatIdInput"
            type="text"
            value={chatId}
            onChange={(e) => onChatIdChange(e.target.value)}
            placeholder="ឧ. -100123456789 ឬ 123456789 ឬ @mychannel"
            className={`flex-1 px-3 py-2 rounded-lg border bg-white dark:bg-slate-900 text-xs sm:text-sm font-mono ${
              chatInputIsBotToken
                ? 'border-rose-500 ring-1 ring-rose-500'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          />
          <button
            type="button"
            disabled={detecting || (!configured && !tokenInput.trim())}
            onClick={() => void handleDetectChats()}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-indigo-400/60 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 disabled:opacity-50 text-indigo-700 dark:text-indigo-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            {detecting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>ស្វែងរក Chat ID ស្វ័យប្រវត្តិ</span>
          </button>
          <button
            type="button"
            disabled={isSending || !configured || !chatId.trim() || chatInputIsBotToken}
            onClick={() => void onSendTest()}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSending ? 'កំពុងផ្ញើ...' : 'ផ្ញើសាកល្បង'}</span>
          </button>
        </div>

        {/* One-click fix if user pasted Bot Token into Chat ID input */}
        {chatInputIsBotToken && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-400/60 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-200">
            <span>⚠️ អ្នកបានដាក់ Bot Token ចូលក្នុងប្រអប់ Chat ID ហើយ!</span>
            <button
              type="button"
              onClick={() => {
                setTokenInput(chatId.trim());
                onChatIdChange('');
                setFeedback({
                  type: 'info',
                  text: 'បានផ្លាស់ទី Bot Token ទៅប្រអប់ទី ១ រួចរាល់! សូមចុច «រក្សាទុក & ពិនិត្យ» រួចចុច «ស្វែងរក Chat ID ស្វ័យប្រវត្តិ»។',
                });
              }}
              className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer"
            >
              ផ្លាស់ទីទៅប្រអប់ Bot Token
            </button>
          </div>
        )}

        {/* Detected chats picker */}
        {detectedChats.length > 0 && (
          <div className="rounded-lg border border-emerald-500/35 bg-emerald-50/70 dark:bg-emerald-950/25 p-2.5 space-y-1.5">
            <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
              ជ្រើសរើស Chat / Group / Channel ដែលរកឃើញ៖
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {detectedChats.map((c) => (
                <button
                  key={c.chatId}
                  type="button"
                  onClick={() => void handleSaveConfig(c.chatId)}
                  className="text-left rounded-md border border-emerald-500/30 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 px-2.5 py-2 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {c.title}
                    </span>
                    <span className="text-[10px] uppercase font-mono text-emerald-600 dark:text-emerald-400">
                      {c.type}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                    {c.chatId}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {feedback && (
          <div
            className={`rounded-lg border px-3 py-2 text-[11px] leading-relaxed ${
              feedback.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                : feedback.type === 'err'
                  ? 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200'
                  : 'border-sky-500/40 bg-sky-50 dark:bg-sky-950/30 text-sky-800 dark:text-sky-200'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>
    </div>
  );
}
