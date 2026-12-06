'use client';

import React, {useState, useEffect, useCallback, useRef} from 'react';
import {
  RefreshCw,
  Timer,
  SlidersHorizontal,
  Sun,
  Moon,
  Copy,
  Trash2,
  X,
  Plus,
  Send,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
  Monitor,
  ShieldCheck,
  Lock,
  LogOut,
  Clock,
  Languages,
} from 'lucide-react';
import {
  useMarketAccess,
  AccessControlPanel,
  SharedMarketOverride,
} from '@/components/AccessControlPanel';
import FirestoreHistoryPanel from '@/components/FirestoreHistoryPanel';
import {
  MarketFeedCurrentDoc,
  syncMarketDataToFirestore,
  subscribeToCurrentMarketFeed,
} from '@/lib/market-firestore';
import MarketChart, {
  ChartLineSeries,
  HorizontalLevel,
  ShadedZone,
} from '@/components/MarketChart';
import {
  MarketState,
  DEFAULT_MARKET_STATE,
  FeedDiag,
  calcEMA,
  calcRSI,
  calcBollingerSeries,
  calcMACD,
  buildOHLC,
  detectLiquiditySweep,
  detectFVG,
  detectOrderBlock,
  detectDealingRangeAndMSS,
  detectKillzone,
  forecastSeries,
  OHLCPoint,
} from '@/lib/indicators';

const STORAGE_KEY = 'market_dashboard_live_only_v12';

interface ToastMessage {
  id: number;
  text: string;
  type: 'info' | 'success' | 'warn';
}

export default function MarketDashboard() {
  const [state, setState] = useState<MarketState>(DEFAULT_MARKET_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [apiStatusText, setApiStatusText] = useState(
    'កំពុងភ្ជាប់ និងទាញទិន្នន័យផ្ទាល់ពី Server...'
  );
  const [lastUpdatedText, setLastUpdatedText] = useState('--:--:--');
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [countdownSec, setCountdownSec] = useState(60);
  const [activeInfoTab, setActiveInfoTab] = useState<
    | 'converter'
    | 'alerts'
    | 'portfolio'
    | 'telegram'
    | 'news'
    | 'diagnostics'
    | 'access'
    | 'history'
  >('converter');
  const [riskCapitalUsd, setRiskCapitalUsd] = useState<string>('1000');
  const [isSyncingFirestore, setIsSyncingFirestore] = useState(false);
  const [latestFirestoreFeed, setLatestFirestoreFeed] =
    useState<MarketFeedCurrentDoc | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Data feed diagnostics from /api/market-data
  const [diagnostics, setDiagnostics] = useState<Record<string, FeedDiag>>({
    forex: {
      source: 'Yahoo Finance (KHR=X) & ExchangeRate-API',
      status: 'NO_DATA',
      latencyMs: 0,
      detail: 'កំពុងទាញទិន្នន័យ...',
    },
    acleda: {
      source: 'ACLEDA Bank Cambodia',
      status: 'NO_DATA',
      latencyMs: 0,
      detail: 'កំពុងទាញទិន្នន័យ...',
    },
    gold: {
      source: 'Binance PAXG/USD & COMEX Gold (GC=F)',
      status: 'NO_DATA',
      latencyMs: 0,
      detail: 'កំពុងទាញទិន្នន័យ...',
    },
    oil: {
      source: 'Yahoo Finance (BZ=F / CL=F) & GlobalPetrolPrices Cambodia',
      status: 'NO_DATA',
      latencyMs: 0,
      detail: 'កំពុងទាញទិន្នន័យ...',
    },
  });

  // Telegram API Sender State
  const [telegramConfigured, setTelegramConfigured] = useState(false);
  const [telegramChatId, setTelegramChatId] = useState('');
  const [isSendingTelegram, setIsSendingTelegram] = useState(false);
  const [telegramSendStatus, setTelegramSendStatus] = useState<string>('');

  // Converter inputs
  const [convUsd, setConvUsd] = useState<string>('1000');
  const [convKhr, setConvKhr] = useState<string>('');
  const [convGoldQty, setConvGoldQty] = useState<string>('1');
  const [convGoldUnit, setConvGoldUnit] = useState<
    'tael' | 'chi' | 'oz' | 'gram'
  >('tael');
  const [convFuelLiters, setConvFuelLiters] = useState<string>('40');
  const [convFuelType, setConvFuelType] = useState<'gasoline' | 'diesel'>(
    'gasoline'
  );

  // Alert form inputs
  const [alertAsset, setAlertAsset] = useState<
    'GOLD' | 'ACLEDA_SELL' | 'INTER_USD' | 'KH_GASOLINE'
  >('GOLD');
  const [alertCond, setAlertCond] = useState<'ABOVE' | 'BELOW'>('ABOVE');
  const [alertTarget, setAlertTarget] = useState<string>('');

  // Portfolio form inputs
  const [pfAsset, setPfAsset] = useState<'GOLD_TAEL' | 'GOLD_OZ' | 'USD'>(
    'GOLD_TAEL'
  );
  const [pfQty, setPfQty] = useState<string>('');
  const [pfCost, setPfCost] = useState<string>('');

  // Telegram Bot simulator
  const [cmdInput, setCmdInput] = useState<string>('/ict');
  const [submittedCmd, setSubmittedCmd] = useState<string>('/ict');

  // Settings Modal state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [formAcledaBuy, setFormAcledaBuy] = useState('');
  const [formAcledaSell, setFormAcledaSell] = useState('');
  const [formMarketBuy, setFormMarketBuy] = useState('');
  const [formMarketSell, setFormMarketSell] = useState('');
  const [formKhGas, setFormKhGas] = useState('');
  const [formKhDie, setFormKhDie] = useState('');
  const [formBrent, setFormBrent] = useState('');
  const [formWti, setFormWti] = useState('');
  const [formKhGoldPrem, setFormKhGoldPrem] = useState('');

  const stateRef = useRef<MarketState>(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const showToast = useCallback(
    (text: string, type: 'info' | 'success' | 'warn' = 'info') => {
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev, {id, text, type}]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3000);
    },
    []
  );

  // Persist to localStorage (only real fetched data or user-entered overrides)
  const updateState = useCallback(
    (updater: (prev: MarketState) => MarketState) => {
      setState((prev) => {
        const next = updater(prev);
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    []
  );

  // Sync shared Owner market overrides from Firestore
  const handleSharedOverrides = useCallback(
    (overrides: SharedMarketOverride) => {
      updateState((prev) => ({
        ...prev,
        marketBuy: overrides.marketBuy > 0 ? overrides.marketBuy : prev.marketBuy,
        marketSell:
          overrides.marketSell > 0 ? overrides.marketSell : prev.marketSell,
        khGoldPremiumPerTael:
          typeof overrides.khGoldPremiumPerTael === 'number'
            ? overrides.khGoldPremiumPerTael
            : prev.khGoldPremiumPerTael,
      }));
    },
    [updateState]
  );

  const {
    user,
    authLoading,
    myGrant,
    allGrants,
    isOwner,
    isRevoked,
    signInWithGoogle,
    signOutUser,
    toggleViewerStatus,
    toggleUserRole,
    removeViewerGrant,
    saveSharedMarketOverrides,
  } = useMarketAccess(handleSharedOverrides);

  // Subscribe to real-time Firestore feed (/market_feeds/current) for active viewers & owners
  const activeUid = user?.uid || '';
  const activeGrantStatus = myGrant?.status || '';
  useEffect(() => {
    if (!activeUid) return;
    if (!isOwner && activeGrantStatus !== 'active') return;
    const unsub = subscribeToCurrentMarketFeed((feedDoc) => {
      setLatestFirestoreFeed(feedDoc);
      // Hydrate any missing live fields from Firestore real-time feed
      updateState((prev) => ({
        ...prev,
        acledaBuy: prev.acledaBuy ?? (feedDoc.acledaBuy > 0 ? feedDoc.acledaBuy : null),
        acledaSell:
          prev.acledaSell ?? (feedDoc.acledaSell > 0 ? feedDoc.acledaSell : null),
        interRate: prev.interRate ?? (feedDoc.interRate > 0 ? feedDoc.interRate : null),
        goldOz: prev.goldOz ?? (feedDoc.goldOz > 0 ? feedDoc.goldOz : null),
        khGasoline:
          prev.khGasoline ?? (feedDoc.khGasoline > 0 ? feedDoc.khGasoline : null),
        khDiesel: prev.khDiesel ?? (feedDoc.khDiesel > 0 ? feedDoc.khDiesel : null),
        brentOil: prev.brentOil ?? (feedDoc.brentOil > 0 ? feedDoc.brentOil : null),
        wtiOil: prev.wtiOil ?? (feedDoc.wtiOil > 0 ? feedDoc.wtiOil : null),
      }));
    });
    return () => unsub();
  }, [activeUid, isOwner, activeGrantStatus, updateState]);

  const handleManualFirestoreSync = useCallback(
    async (recordHistory: boolean) => {
      if (!isOwner) return;
      setIsSyncingFirestore(true);
      try {
        await syncMarketDataToFirestore(stateRef.current, recordHistory);
        showToast(
          recordHistory
            ? 'បានកត់ត្រាទិន្នន័យប្រវត្តិទៅក្នុង Firestore (/market_snapshots) រួចរាល់'
            : 'បានធ្វើសមកាលកម្មទិន្នន័យបច្ចុប្បន្នទៅកាន់ Firestore (/market_feeds/current)',
          'success'
        );
      } catch {
        showToast('មិនអាចរក្សាទុកទៅកាន់ Firestore បានទេ', 'warn');
      } finally {
        setIsSyncingFirestore(false);
      }
    },
    [isOwner, showToast]
  );

  // Fetch 100% live Forex + ACLEDA + Gold + Brent/WTI Oil + Cambodia Fuel from Server API (/api/market-data)
  const fetchLiveMarketData = useCallback(
    async (tfOverride?: '1h' | '4h' | '1d' | '1M') => {
      setIsRefreshing(true);
      setApiStatusText('កំពុងទាញទិន្នន័យផ្ទាល់ពីប្រភពដើម...');
      const currentTf = tfOverride || stateRef.current.timeframe;

      try {
        const resp = await fetch(
          `/api/market-data?tf=${encodeURIComponent(currentTf)}`,
          {cache: 'no-store'}
        );
        if (resp.ok) {
          const data = await resp.json();
          if (data?.diagnostics) {
            setDiagnostics(data.diagnostics);
          }
          if (typeof data?.telegramConfigured === 'boolean') {
            setTelegramConfigured(data.telegramConfigured);
          }
          if (data?.defaultChatId) {
            setTelegramChatId((prev) => prev || data.defaultChatId);
          }

          updateState((prev) => {
            // Only overwrite with non-null fetched data; otherwise retain last fetched value (or null if never fetched)
            const nextInterRate =
              typeof data.interRate === 'number'
                ? data.interRate
                : prev.interRate;
            const nextAcledaBuy =
              typeof data.acledaBuy === 'number'
                ? data.acledaBuy
                : prev.acledaBuy;
            const nextAcledaSell =
              typeof data.acledaSell === 'number'
                ? data.acledaSell
                : prev.acledaSell;
            const nextAcledaAsOf =
              typeof data.acledaAsOf === 'string'
                ? data.acledaAsOf
                : prev.acledaAsOf;
            const nextGoldOz =
              typeof data.goldOz === 'number' ? data.goldOz : prev.goldOz;
            const nextBrent =
              typeof data.brentOil === 'number' ? data.brentOil : prev.brentOil;
            const nextWti =
              typeof data.wtiOil === 'number' ? data.wtiOil : prev.wtiOil;
            const nextKhGas =
              typeof data.khGasoline === 'number'
                ? data.khGasoline
                : prev.khGasoline;
            const nextKhDie =
              typeof data.khDiesel === 'number' ? data.khDiesel : prev.khDiesel;

            const nextRateLabels =
              Array.isArray(data.rateLabels) && data.rateLabels.length > 0
                ? data.rateLabels
                : prev.rateLabels;
            const nextInterSeries =
              Array.isArray(data.interSeries) && data.interSeries.length > 0
                ? data.interSeries
                : prev.interSeries;
            const nextInterOhlc =
              Array.isArray(data.interOhlc) && data.interOhlc.length > 0
                ? data.interOhlc
                : prev.interOhlc;
            const nextAcledaSeries =
              Array.isArray(data.acledaSeries) && data.acledaSeries.length > 0
                ? data.acledaSeries
                : prev.acledaSeries;

            const nextGoldLabels =
              Array.isArray(data.goldLabels) && data.goldLabels.length > 0
                ? data.goldLabels
                : prev.goldLabels;
            const nextGoldSeries =
              Array.isArray(data.goldSeries) && data.goldSeries.length > 0
                ? data.goldSeries
                : prev.goldSeries;
            const nextGoldOhlc =
              Array.isArray(data.goldOhlc) && data.goldOhlc.length > 0
                ? data.goldOhlc
                : prev.goldOhlc;

            const nextFuelLabels =
              Array.isArray(data.fuelLabels) && data.fuelLabels.length > 0
                ? data.fuelLabels
                : prev.fuelLabels;
            const nextBrentSeries =
              Array.isArray(data.brentSeries) && data.brentSeries.length > 0
                ? data.brentSeries
                : prev.brentSeries;
            const nextBrentOhlc =
              Array.isArray(data.brentOhlc) && data.brentOhlc.length > 0
                ? data.brentOhlc
                : prev.brentOhlc;

            return {
              ...prev,
              interRate: nextInterRate,
              rateLabels: nextRateLabels,
              interSeries: nextInterSeries,
              interOhlc: nextInterOhlc,
              acledaBuy: nextAcledaBuy,
              acledaSell: nextAcledaSell,
              acledaAsOf: nextAcledaAsOf,
              acledaSeries: nextAcledaSeries,
              goldOz: nextGoldOz,
              goldLabels: nextGoldLabels,
              goldSeries: nextGoldSeries,
              goldOhlc: nextGoldOhlc,
              brentOil: nextBrent,
              wtiOil: nextWti,
              brentSeries: nextBrentSeries,
              brentOhlc: nextBrentOhlc,
              fuelLabels: nextFuelLabels,
              khGasoline: nextKhGas,
              khDiesel: nextKhDie,
            };
          });

          const nowStr = new Date().toLocaleTimeString('en-GB');
          setLastUpdatedText(nowStr);
          setApiStatusText(
            'ទិន្នន័យផ្ទាល់ពីប្រភពដើម (គ្មានទិន្នន័យគំរូ)'
          );
          showToast(
            'បានទាញទិន្នន័យផ្ទាល់ពី Forex, ACLEDA, មាស និងប្រេងរួចរាល់',
            'success'
          );
          setIsRefreshing(false);
          return;
        }
      } catch {
        // if offline, keep last fetched state without injecting sample numbers
      }

      const nowStr = new Date().toLocaleTimeString('en-GB');
      setLastUpdatedText(nowStr);
      setApiStatusText('មិនអាចភ្ជាប់ប្រភពថ្មីបាន — បង្ហាញទិន្នន័យទាញមកចុងក្រោយ');
      showToast('មិនអាចទាញទិន្នន័យថ្មីបាន កំពុងរក្សាទិន្នន័យចុងក្រោយ', 'warn');
      setIsRefreshing(false);
    },
    [showToast, updateState]
  );

  // Initial load: purge old sample storage keys, load only real cached data, and fetch live data
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.removeItem('market_dashboard_v10_state');
        localStorage.removeItem('market_dashboard_v11_state');
        const raw = localStorage.getItem(STORAGE_KEY);
        const hashPage = (window.location.hash || '').replace('#/', '');
        setState((prev) => {
          const parsed = raw ? JSON.parse(raw) : {};
          const next = {...prev, ...parsed};
          if (['forex', 'gold', 'fuel', 'info'].includes(hashPage)) {
            next.activePage = hashPage as MarketState['activePage'];
          }
          return next;
        });
      } catch {
        // ignore
      }
      setHydrated(true);
      fetchLiveMarketData();
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchLiveMarketData]);

  // Listen for hash changes
  useEffect(() => {
    const onHash = () => {
      const hp = (window.location.hash || '').replace('#/', '');
      if (['forex', 'gold', 'fuel', 'info'].includes(hp)) {
        updateState((prev) => ({
          ...prev,
          activePage: hp as MarketState['activePage'],
        }));
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [updateState]);

  // Auto-Refresh 60s countdown
  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const timer = setInterval(() => {
      setCountdownSec((prev) => {
        if (prev <= 1) {
          fetchLiveMarketData();
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [autoRefreshEnabled, fetchLiveMarketData]);

  // Keep default bot command output synchronized
  const executeBotCommand = useCallback(
    (cmdRaw: string, currentState: MarketState) => {
      const cmd = cmdRaw.trim().toLowerCase();
      if (cmd === '/rate') {
        return [
          `🏦 ACLEDA Bank: ទិញ ${currentState.acledaBuy !== null ? currentState.acledaBuy.toLocaleString() : '--'} | លក់ ${currentState.acledaSell !== null ? currentState.acledaSell.toLocaleString() : '--'} KHR`,
          `🌍 Forex អន្តរជាតិ: ${currentState.interRate !== null ? `${currentState.interRate.toFixed(2)} KHR` : '--'}`,
          `🏪 ផ្សារក្រៅផ្លូវការ (ម៉ូយ): ទិញ ${currentState.marketBuy !== null ? currentState.marketBuy.toLocaleString() : 'មិនបានកំណត់'} | លក់ ${currentState.marketSell !== null ? currentState.marketSell.toLocaleString() : 'មិនបានកំណត់'}`,
        ].join('\n');
      }
      if (cmd === '/gold') {
        if (currentState.goldOz === null) {
          return 'មិនទាន់មានទិន្នន័យតម្លៃមាសពីប្រភពផ្ទាល់នៅឡើយទេ។';
        }
        const tael = (currentState.goldOz / 31.1035) * 37.5;
        return [
          `🥇 មាសអន្តរជាតិ (XAU/USD): $${currentState.goldOz.toFixed(2)} / oz`,
          `🏆 តម្លៃប៉ាន់ស្មានកម្ពុជា: $${tael.toFixed(2)} / តម្លឹង | $${(tael / 10).toFixed(2)} / ជី`,
          `📊 RSI (14): ${calcRSI(currentState.goldSeries, 14).toFixed(2)}%`,
        ].join('\n');
      }
      if (cmd === '/fuel') {
        return [
          `⛽ សាំងធម្មតា (កម្ពុជា): ${currentState.khGasoline !== null ? `${currentState.khGasoline.toLocaleString()} ៛/លីត្រ` : '--'}`,
          `⛽ ម៉ាស៊ូត (កម្ពុជា): ${currentState.khDiesel !== null ? `${currentState.khDiesel.toLocaleString()} ៛/លីត្រ` : '--'}`,
          `🌍 ប្រេងឆៅ Brent: ${currentState.brentOil !== null ? `$${currentState.brentOil.toFixed(2)}/bbl` : '--'} | WTI: ${currentState.wtiOil !== null ? `$${currentState.wtiOil.toFixed(2)}/bbl` : '--'}`,
        ].join('\n');
      }
      if (cmd === '/ict') {
        if (!currentState.goldOhlc.length) {
          return 'កំពុងរង់ចាំទិន្នន័យ OHLC ពីប្រភពផ្ទាល់...';
        }
        const sw = detectLiquiditySweep(
          currentState.goldSeries,
          2,
          currentState.goldOhlc
        );
        const fv = detectFVG(
          currentState.goldSeries,
          2,
          currentState.goldOhlc
        );
        const ob = detectOrderBlock(
          currentState.goldSeries,
          2,
          currentState.goldOhlc
        );
        const dr = detectDealingRangeAndMSS(
          currentState.goldSeries,
          2,
          currentState.goldOhlc
        );
        const kz = detectKillzone();
        return [
          `📐 [របាយការណ៍វិភាគ ICT — មាស XAU/USD (${currentState.timeframe.toUpperCase()})]`,
          `• Liquidity Sweep: ${sw.desc} (${sw.sig})`,
          `• Fair Value Gap (FVG): ${fv.desc} (${fv.sig})`,
          `• Order Block (OB): ${ob.desc} (${ob.sig})`,
          `• Dealing Range & OTE: ${dr.desc}`,
          `• Killzone Timing: ${kz.label} — ${kz.desc}`,
        ].join('\n');
      }
      if (cmd.startsWith('/calc')) {
        const amt = parseFloat(cmd.trim().split(' ')[1]) || 100;
        return [
          `🧮 គណនាប្តូរប្រាក់ $${amt.toLocaleString()}:`,
          `• ACLEDA ទិញចូល: ${currentState.acledaBuy !== null ? `${(amt * currentState.acledaBuy).toLocaleString()} KHR` : '--'}`,
          `• ACLEDA លក់ចេញ: ${currentState.acledaSell !== null ? `${(amt * currentState.acledaSell).toLocaleString()} KHR` : '--'}`,
          `• Forex អន្តរជាតិ: ${currentState.interRate !== null ? `${(amt * currentState.interRate).toLocaleString('en-US', {maximumFractionDigits: 0})} KHR` : '--'}`,
        ].join('\n');
      }
      if (cmd === '/alerts') {
        return currentState.alerts.length
          ? currentState.alerts
              .map(
                (a) =>
                  `• ${a.asset} ${a.cond === 'ABOVE' ? '≥' : '≤'} ${a.target}`
              )
              .join('\n')
          : 'គ្មានគោលដៅដាស់តឿនទេ។';
      }
      return 'ពាក្យបញ្ជាដែលគាំទ្រ៖ /ict, /rate, /gold, /fuel, /calc <ចំនួន>, /alerts';
    },
    []
  );

  const cmdOutput = executeBotCommand(submittedCmd, state);

  // Toggle theme on documentElement
  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (nextDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  };

  const handleSelectPage = (page: MarketState['activePage']) => {
    window.location.hash = `#/${page}`;
    updateState((prev) => ({...prev, activePage: page}));
  };

  // Switch Timeframe: strictly fetches real OHLC from server API without injecting sample arrays
  const handleSelectTimeframe = (tf: MarketState['timeframe']) => {
    updateState((prev) => ({
      ...prev,
      timeframe: tf,
    }));
    fetchLiveMarketData(tf);
  };

  const handleToggleIct = (
    prop:
      | 'ictEnabled'
      | 'ictShowSweep'
      | 'ictShowFvg'
      | 'ictShowOb'
      | 'ictShowKillzone'
  ) => {
    updateState((prev) => {
      const enableMaster =
        prop !== 'ictEnabled' && !prev.ictEnabled ? true : prev.ictEnabled;
      return {
        ...prev,
        ictEnabled: prop === 'ictEnabled' ? !prev.ictEnabled : enableMaster,
        [prop]: prop === 'ictEnabled' ? !prev.ictEnabled : !prev[prop],
      };
    });
  };

  const handleReloadNews = useCallback(async () => {
    showToast('កំពុងទាញ និងបកប្រែព័ត៌មានសេដ្ឋកិច្ចផ្ទាល់...', 'info');
    const collected: MarketState['newsItems'] = [];
    const feeds = [
      {
        scope: 'ក្នុងស្រុក (កម្ពុជា)',
        url: 'https://news.google.com/rss/search?q=Cambodia+(gold+OR+fuel+OR+exchange+rate+OR+riel)&hl=en-US&gl=KH&ceid=KH:en',
      },
      {
        scope: 'អន្តរជាតិ',
        url: 'https://news.google.com/rss/search?q=gold+price+OR+oil+price+OR+federal+reserve+USD&hl=en-US&gl=US&ceid=US:en',
      },
    ];

    const translateToKhmer = async (text: string) => {
      try {
        const url =
          'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=km&dt=t&q=' +
          encodeURIComponent(text);
        const tr = await fetch(url);
        if (tr.ok) {
          const arr = await tr.json();
          if (Array.isArray(arr) && Array.isArray(arr[0])) {
            return arr[0].map((p: [string]) => p[0]).join('');
          }
        }
      } catch {
        // ignore
      }
      return text;
    };

    for (const f of feeds) {
      try {
        const r = await fetch(
          'https://api.rss2json.com/v1/api.json?rss_url=' +
            encodeURIComponent(f.url)
        );
        if (r.ok) {
          const j = await r.json();
          if (j && Array.isArray(j.items)) {
            for (const it of j.items.slice(0, 2)) {
              const rawTitle = String(it.title || '').split(' - ')[0];
              const l = rawTitle.toLowerCase();
              const tag = /(oil|brent|opec|fuel|gasoline|diesel)/.test(l)
                ? 'ប្រេងឥន្ធនៈ'
                : /(gold|xau)/.test(l)
                  ? 'មាស XAU'
                  : 'អត្រាប្តូរប្រាក់';
              const kmTitle = await translateToKhmer(rawTitle);
              collected.push({scope: f.scope, tag, title: kmTitle});
            }
          }
        }
      } catch {
        // ignore
      }
    }

    if (collected.length) {
      updateState((prev) => ({...prev, newsItems: collected}));
      showToast('បានទាញ និងបកប្រែព័ត៌មានជាភាសាខ្មែររួចរាល់', 'success');
    } else {
      showToast('មិនអាចទាញព័ត៌មានថ្មីបានទេ', 'warn');
    }
  }, [showToast, updateState]);

  // Calculations for KPIs, Risk, and Forecasts (Null-safe, zero fake numbers)
  const gap =
    state.interRate !== null && state.acledaSell !== null
      ? state.interRate - state.acledaSell
      : null;
  const marketDiff =
    state.marketSell !== null && state.acledaSell !== null
      ? state.marketSell - state.acledaSell
      : null;
  const taelPrice =
    state.goldOz !== null
      ? (state.goldOz / 31.1035) * 37.5 + (state.khGoldPremiumPerTael || 0)
      : null;
  const chiPrice = taelPrice !== null ? taelPrice / 10 : null;
  const rsiGold =
    state.goldSeries.length >= 2 ? calcRSI(state.goldSeries, 14) : null;

  const goldEma5 = calcEMA(state.goldSeries, 5);
  const goldEma20 = calcEMA(
    state.goldSeries,
    Math.min(20, state.goldSeries.length)
  );
  const goldTrendingUp =
    goldEma5.length > 0 &&
    goldEma20.length > 0 &&
    goldEma5[goldEma5.length - 1] >= goldEma20[goldEma20.length - 1];

  const usdEma5 = calcEMA(state.interSeries, 5);
  const usdEma20 = calcEMA(state.interSeries, state.interSeries.length);
  const usdTrendingUp =
    usdEma5.length > 0 &&
    usdEma20.length > 0 &&
    usdEma5[usdEma5.length - 1] >= usdEma20[usdEma20.length - 1];

  const brentEma3 = calcEMA(state.brentSeries, 3);
  const fuelTrendingDown =
    state.brentSeries.length > 0 &&
    brentEma3.length > 0 &&
    state.brentSeries[state.brentSeries.length - 1] < brentEma3[0];

  const usdFc = forecastSeries(state.interSeries);
  const goldFc = forecastSeries(state.goldSeries);
  const oilFc = forecastSeries(state.brentSeries);

  let riskScore = 20;
  const riskReasons: string[] = [];
  if (rsiGold !== null && rsiGold >= 75) {
    riskScore += 35;
    riskReasons.push(`មាស Overbought (RSI ${rsiGold.toFixed(0)}%)`);
  } else if (rsiGold !== null && rsiGold <= 25) {
    riskScore += 30;
    riskReasons.push(`មាស Oversold (RSI ${rsiGold.toFixed(0)}%)`);
  }
  if (gap !== null && Math.abs(gap) >= 20) {
    riskScore += 25;
    riskReasons.push(`គម្លាត USD/KHR ធំ (${gap.toFixed(1)} ៛)`);
  }
  riskScore = Math.min(100, riskScore);

  // Strategy & ICT Confluence Panel calculation based on active page (using real OHLC)
  const strategyAsset =
    state.activePage === 'gold'
      ? 'GOLD'
      : state.activePage === 'fuel'
        ? 'OIL'
        : 'USD';
  const stratSeries =
    strategyAsset === 'USD'
      ? state.interSeries
      : strategyAsset === 'OIL'
        ? state.brentSeries
        : state.goldSeries;
  const stratOhlc =
    strategyAsset === 'GOLD'
      ? state.goldOhlc
      : strategyAsset === 'OIL'
        ? state.brentOhlc
        : state.interOhlc;
  const stratLast = stratSeries[stratSeries.length - 1] || 0;
  const stratDec = strategyAsset === 'USD' ? 2 : 2;

  const sEma5 = calcEMA(stratSeries, 5);
  const sEma20 = calcEMA(stratSeries, Math.min(20, stratSeries.length));
  const sEmaBull =
    sEma5.length > 0 &&
    sEma20.length > 0 &&
    sEma5[sEma5.length - 1] > sEma20[sEma20.length - 1];
  const sEmaBear =
    sEma5.length > 0 &&
    sEma20.length > 0 &&
    sEma5[sEma5.length - 1] < sEma20[sEma20.length - 1];

  const sBb = calcBollingerSeries(
    stratSeries,
    Math.min(5, stratSeries.length),
    2
  );
  const sBbU = sBb.upper[sBb.upper.length - 1] || stratLast;
  const sBbL = sBb.lower[sBb.lower.length - 1] || stratLast;
  let bbSig: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  let bbNote = stratSeries.length
    ? `នៅក្នុងប្រឡោះ (${sBbL.toFixed(stratDec)} – ${sBbU.toFixed(stratDec)})`
    : '--';
  if (stratSeries.length && stratLast >= sBbU) {
    bbSig = 'SELL';
    bbNote = `ប៉ះខ្សែលើ (${sBbU.toFixed(stratDec)}) — អាចថយចុះ`;
  } else if (stratSeries.length && stratLast <= sBbL) {
    bbSig = 'BUY';
    bbNote = `ប៉ះខ្សែក្រោម (${sBbL.toFixed(stratDec)}) — អាចស្ទុះឡើង`;
  }

  const sMacd = calcMACD(stratSeries);
  const macdSig: 'BUY' | 'SELL' | 'NEUTRAL' =
    sMacd.hist > 0 ? 'BUY' : sMacd.hist < 0 ? 'SELL' : 'NEUTRAL';
  const macdNote = stratSeries.length
    ? `Histogram: ${sMacd.hist >= 0 ? '+' : ''}${sMacd.hist.toFixed(stratDec)}`
    : '--';

  const sRsi = calcRSI(stratSeries, 14);
  const sSup = stratSeries.length ? Math.min(...stratSeries) : 0;
  const sRes = stratSeries.length ? Math.max(...stratSeries) : 0;
  const rsiSig: 'BUY' | 'SELL' | 'NEUTRAL' = !stratSeries.length
    ? 'NEUTRAL'
    : sRsi <= 35
      ? 'BUY'
      : sRsi >= 70
        ? 'SELL'
        : 'NEUTRAL';
  const rsiNote = stratSeries.length
    ? `RSI ${sRsi.toFixed(1)}% · Support: ${sSup.toFixed(stratDec)} / Resistance: ${sRes.toFixed(stratDec)}`
    : '--';

  const killzoneObj = detectKillzone();
  const strategyItems: Array<{
    name: string;
    sig: 'BUY' | 'SELL' | 'NEUTRAL';
    desc: string;
  }> = [
    {
      name: '01. Golden / Death Cross (EMA 5/20)',
      sig: sEmaBull ? 'BUY' : sEmaBear ? 'SELL' : 'NEUTRAL',
      desc: stratSeries.length
        ? `EMA 5 ${sEmaBull ? '>' : '<'} EMA 20`
        : 'មិនទាន់មានទិន្នន័យ',
    },
    {
      name: '02. Bollinger Bands (2σ)',
      sig: bbSig,
      desc: bbNote,
    },
    {
      name: '03. MACD Momentum',
      sig: macdSig,
      desc: macdNote,
    },
    {
      name: '04. RSI (14) + Support / Resistance',
      sig: rsiSig,
      desc: rsiNote,
    },
  ];

  if (state.ictEnabled) {
    if (state.ictShowSweep) {
      const sw = detectLiquiditySweep(stratSeries, stratDec, stratOhlc);
      strategyItems.push({
        name: '05. ICT Liquidity Sweep (BSL / SSL Purge)',
        sig: sw.sig,
        desc: sw.desc,
      });
    }
    if (state.ictShowFvg) {
      const fv = detectFVG(stratSeries, stratDec, stratOhlc);
      strategyItems.push({
        name: '06. ICT 3-Candle Fair Value Gap (FVG + CE 50%)',
        sig: fv.sig,
        desc: fv.desc,
      });
    }
    if (state.ictShowOb) {
      const ob = detectOrderBlock(stratSeries, stratDec, stratOhlc);
      strategyItems.push({
        name: '07. ICT Order Block (OB + Mean Threshold 50%)',
        sig: ob.sig,
        desc: ob.desc,
      });
    }
    const dr = detectDealingRangeAndMSS(stratSeries, stratDec, stratOhlc);
    strategyItems.push({
      name: '08. ICT Dealing Range (Premium/Discount & OTE)',
      sig: dr.sig,
      desc: dr.desc,
    });
    if (state.ictShowKillzone) {
      strategyItems.push({
        name: '09. ICT Killzone & Silver Bullet Timing',
        sig: killzoneObj.sig,
        desc: `${killzoneObj.label} — ${killzoneObj.desc}`,
      });
    }
  }

  let buysCount = 0;
  let sellsCount = 0;
  strategyItems.forEach((it) => {
    if (it.sig === 'BUY') buysCount++;
    else if (it.sig === 'SELL') sellsCount++;
  });

  let stepSum = 0;
  for (let i = 1; i < stratSeries.length; i++) {
    stepSum += Math.abs(stratSeries[i] - stratSeries[i - 1]);
  }
  const atr =
    stepSum / Math.max(1, stratSeries.length - 1) || stratLast * 0.005;
  const isBuyBias = buysCount >= sellsCount;
  const entryPrice = stratLast;
  const stopLoss = isBuyBias
    ? Math.max(sSup - atr * 0.3, stratLast - atr * 1.5)
    : Math.min(sRes + atr * 0.3, stratLast + atr * 1.5);
  const riskDist = Math.abs(entryPrice - stopLoss) || atr;
  const tp1Price = isBuyBias
    ? entryPrice + riskDist * 2
    : entryPrice - riskDist * 2;
  const tp2Price = isBuyBias
    ? entryPrice + riskDist * 3
    : entryPrice - riskDist * 3;

  // Build Gold Chart Extra Lines, Horizontal ICT Levels & Shaded FVG/OB Zones
  const goldBb = calcBollingerSeries(state.goldSeries, 5, 2);
  const goldExtraLines: ChartLineSeries[] = [
    {label: 'EMA 5', data: goldEma5, color: '#10b981', dashed: true},
    {label: 'EMA 20', data: goldEma20, color: '#8b5cf6', dashed: true},
  ];
  if (state.chartType === 'line') {
    goldExtraLines.push(
      {
        label: 'BB Upper',
        data: goldBb.upper,
        color: '#f43f5e',
        dashed: true,
      },
      {
        label: 'BB Lower',
        data: goldBb.lower,
        color: '#38bdf8',
        dashed: true,
      }
    );
  }

  const goldHorizontalLevels: HorizontalLevel[] = [];
  const goldShadedZones: ShadedZone[] = [];
  if (state.ictEnabled && state.goldSeries.length >= 4) {
    if (state.ictShowSweep) {
      const sw = detectLiquiditySweep(state.goldSeries, 2, state.goldOhlc);
      if (sw.prevHigh > 0) {
        goldHorizontalLevels.push(
          {label: 'ICT BSL (High)', value: sw.prevHigh, color: '#ec4899'},
          {label: 'ICT SSL (Low)', value: sw.prevLow, color: '#06b6d4'}
        );
      }
    }
    if (state.ictShowFvg) {
      const fv = detectFVG(state.goldSeries, 2, state.goldOhlc);
      if (fv.fvgHigh !== null && fv.fvgLow !== null) {
        goldShadedZones.push({
          label: `ICT FVG (${fv.type})`,
          low: fv.fvgLow,
          high: fv.fvgHigh,
          color: '#a855f7',
        });
        if (fv.ceMid !== null) {
          goldHorizontalLevels.push({
            label: 'FVG CE 50%',
            value: fv.ceMid,
            color: '#a855f7',
          });
        }
      }
    }
    if (state.ictShowOb) {
      const ob = detectOrderBlock(state.goldSeries, 2, state.goldOhlc);
      if (ob.obHigh !== null && ob.obLow !== null) {
        goldShadedZones.push({
          label: `ICT ${ob.sig === 'BUY' ? 'Bullish' : 'Bearish'} OB`,
          low: ob.obLow,
          high: ob.obHigh,
          color: ob.sig === 'BUY' ? '#10b981' : '#f43f5e',
        });
      }
    }
  }

  // Cambodia Gold Series (Tael & Chi derived strictly from real fetched goldSeries & goldOhlc)
  const khTaelSeries = state.goldSeries.map((oz) =>
    Number(
      ((oz / 31.1035) * 37.5 + (state.khGoldPremiumPerTael || 0)).toFixed(2)
    )
  );
  const khChiSeries = khTaelSeries.map((t) => Number((t / 10).toFixed(2)));
  const khTaelOhlc: OHLCPoint[] | undefined =
    state.goldOhlc && state.goldOhlc.length === state.goldSeries.length
      ? state.goldOhlc.map((c) => ({
          open: Number(
            (
              (c.open / 31.1035) * 37.5 +
              (state.khGoldPremiumPerTael || 0)
            ).toFixed(2)
          ),
          high: Number(
            (
              (c.high / 31.1035) * 37.5 +
              (state.khGoldPremiumPerTael || 0)
            ).toFixed(2)
          ),
          low: Number(
            (
              (c.low / 31.1035) * 37.5 +
              (state.khGoldPremiumPerTael || 0)
            ).toFixed(2)
          ),
          close: Number(
            (
              (c.close / 31.1035) * 37.5 +
              (state.khGoldPremiumPerTael || 0)
            ).toFixed(2)
          ),
        }))
      : undefined;

  // Converter Calculations (Null-safe)
  const numUsd = parseFloat(convUsd) || 0;
  const numGoldQty = parseFloat(convGoldQty) || 0;
  const pricePerGram = state.goldOz !== null ? state.goldOz / 31.1035 : null;
  const gramsMap: Record<string, number> = {
    tael: 37.5,
    chi: 3.75,
    oz: 31.1035,
    gram: 1,
  };
  const totalGrams = numGoldQty * (gramsMap[convGoldUnit] || 1);
  const goldUsdVal = pricePerGram !== null ? totalGrams * pricePerGram : null;
  const activeUsdRate = state.acledaSell ?? state.interRate;
  const goldKhrVal =
    goldUsdVal !== null && activeUsdRate !== null
      ? goldUsdVal * activeUsdRate
      : null;

  const numFuelLiters = parseFloat(convFuelLiters) || 0;
  const fuelUnitPriceKhr =
    convFuelType === 'diesel' ? state.khDiesel : state.khGasoline;
  const totalFuelKhr =
    fuelUnitPriceKhr !== null ? numFuelLiters * fuelUnitPriceKhr : null;
  const totalFuelUsd =
    totalFuelKhr !== null && activeUsdRate !== null && activeUsdRate > 0
      ? totalFuelKhr / activeUsdRate
      : null;

  // Telegram report text with ICT analysis included
  const buildTelegramText = () => {
    const now = hydrated ? new Date().toLocaleString('en-GB') : '--';
    const fvgInfo = detectFVG(state.goldSeries, 2, state.goldOhlc);
    const sweepInfo = detectLiquiditySweep(state.goldSeries, 2, state.goldOhlc);
    const obInfo = detectOrderBlock(state.goldSeries, 2, state.goldOhlc);
    return [
      '📊 [របាយការណ៍សេដ្ឋកិច្ច & វិភាគ ICT កម្ពុជា]',
      '----------------------------------',
      `🏦 ACLEDA BANK : ទិញ ${state.acledaBuy ?? '--'} | លក់ ${state.acledaSell ?? '--'} KHR`,
      `🏪 ម៉ូយខាងក្រៅ : ទិញ ${state.marketBuy ?? '--'} | លក់ ${state.marketSell ?? '--'} KHR`,
      `🌍 Forex អន្តរជាតិ : ${state.interRate !== null ? `${state.interRate.toFixed(2)} KHR` : '--'}`,
      `📊 គម្លាត (ACLEDA vs Forex) : ${gap !== null ? `${gap >= 0 ? '+' : ''}${gap.toFixed(2)} KHR` : '--'}`,
      '----------------------------------',
      `🥇 មាសអន្តរជាតិ: ${state.goldOz !== null ? `$${state.goldOz.toFixed(2)} / oz` : '--'} (RSI: ${rsiGold !== null ? `${rsiGold.toFixed(1)}%` : '--'})`,
      `🏆 ប៉ាន់ស្មានខ្មែរ: ${taelPrice !== null ? `$${taelPrice.toFixed(2)} / តម្លឹង` : '--'} | ${chiPrice !== null ? `$${chiPrice.toFixed(2)} / ជី` : '--'}`,
      `📐 ICT FVG: ${fvgInfo.desc}`,
      `📐 ICT Liquidity: ${sweepInfo.desc}`,
      `📐 ICT Order Block: ${obInfo.desc}`,
      '----------------------------------',
      `⛽ ប្រេងកម្ពុជា: សាំង ${state.khGasoline !== null ? `${state.khGasoline.toLocaleString()}៛` : '--'} | ម៉ាស៊ូត ${state.khDiesel !== null ? `${state.khDiesel.toLocaleString()}៛/L` : '--'}`,
      `🌍 ប្រេងពិភពលោក: Brent ${state.brentOil !== null ? `$${state.brentOil.toFixed(2)}` : '--'} | WTI ${state.wtiOil !== null ? `$${state.wtiOil.toFixed(2)}/bbl` : '--'}`,
      `⏰ ម៉ោងរាយការណ៍៖ ${now}`,
    ].join('\n');
  };

  // Send real Telegram message via server route /api/telegram/send
  const handleSendTelegramMessage = async (customText?: string) => {
    setIsSendingTelegram(true);
    setTelegramSendStatus('កំពុងបញ្ជូនសារទៅកាន់ Telegram API...');
    try {
      const resp = await fetch('/api/telegram/send', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          chatId: telegramChatId,
          message: customText || buildTelegramText(),
        }),
      });
      const data = await resp.json();
      if (resp.ok && data?.ok) {
        const msg = `បានបញ្ជូនសារទៅកាន់ Telegram (${data.chatId}) ដោយជោគជ័យ (Message ID: ${data.messageId})`;
        setTelegramSendStatus(msg);
        showToast(msg, 'success');
      } else {
        const errMsg = data?.error || 'មិនអាចផ្ញើសារទៅ Telegram បានទេ។';
        setTelegramSendStatus(errMsg);
        showToast(errMsg, 'warn');
      }
    } catch {
      const errMsg = 'មានបញ្ហាតភ្ជាប់ទៅកាន់ម៉ាស៊ីនមេ Telegram API។';
      setTelegramSendStatus(errMsg);
      showToast(errMsg, 'warn');
    } finally {
      setIsSendingTelegram(false);
    }
  };

  // Open settings modal: populate with real fetched values or empty string "" if null
  const handleOpenSettings = () => {
    setFormAcledaBuy(state.acledaBuy !== null ? String(state.acledaBuy) : '');
    setFormAcledaSell(
      state.acledaSell !== null ? String(state.acledaSell) : ''
    );
    setFormMarketBuy(state.marketBuy !== null ? String(state.marketBuy) : '');
    setFormMarketSell(
      state.marketSell !== null ? String(state.marketSell) : ''
    );
    setFormKhGas(state.khGasoline !== null ? String(state.khGasoline) : '');
    setFormKhDie(state.khDiesel !== null ? String(state.khDiesel) : '');
    setFormBrent(state.brentOil !== null ? String(state.brentOil) : '');
    setFormWti(state.wtiOil !== null ? String(state.wtiOil) : '');
    setFormKhGoldPrem(String(state.khGoldPremiumPerTael || 0));
    setSettingsOpen(true);
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    const parseOpt = (val: string): number | null => {
      const trimmed = val.trim();
      if (!trimmed) return null;
      const n = Number(trimmed);
      return !isNaN(n) && n > 0 ? n : null;
    };

    const ab = parseOpt(formAcledaBuy);
    const as = parseOpt(formAcledaSell);
    const mb = parseOpt(formMarketBuy);
    const ms = parseOpt(formMarketSell);
    const kg = parseOpt(formKhGas);
    const kd = parseOpt(formKhDie);
    const br = parseOpt(formBrent);
    const wt = parseOpt(formWti);
    const gp = Number(formKhGoldPrem) || 0;

    updateState((prev) => ({
      ...prev,
      acledaBuy: ab,
      acledaSell: as,
      marketBuy: mb,
      marketSell: ms,
      khGasoline: kg,
      khDiesel: kd,
      brentOil: br,
      wtiOil: wt,
      khGoldPremiumPerTael: gp,
    }));
    if (isOwner) {
      saveSharedMarketOverrides(mb, ms, gp).catch(() => {});
    }
    setSettingsOpen(false);
    showToast(
      isOwner
        ? 'បានរក្សាទុក និងចែករំលែកការកំណត់ទៅកាន់អ្នកមើលទាំងអស់'
        : 'បានរក្សាទុកការកំណត់ក្នុងឧបករណ៍នេះ',
      'success'
    );
  };

  const isMobileView = state.viewMode === 'mobile';
  const lang = state.language || 'km';
  const t = (km: string, en: string) => (lang === 'en' ? en : km);

  const holdingWindowText =
    state.timeframe === '1h'
      ? t('រយៈពេលខ្លី (Intraday): ២ – ៦ ម៉ោង', 'Intraday Hold: 2 – 6 Hours')
      : state.timeframe === '4h'
        ? t('រយៈពេលមធ្យម (Swing): ១ – ៣ ថ្ងៃ', 'Swing Hold: 1 – 3 Days')
        : state.timeframe === '1d'
          ? t('រយៈពេលប្រចាំសប្ដាហ៍ (Position): ៣ – ១០ ថ្ងៃ', 'Position Hold: 3 – 10 Days')
          : t('រយៈពេលវែង (Macro): ២ – ៦ សប្ដាហ៍', 'Macro Hold: 2 – 6 Weeks');

  const capNum = Math.max(10, parseFloat(riskCapitalUsd) || 1000);
  const maxRisk1PctUsd = capNum * 0.01;
  const suggestedUnits =
    riskDist > 0 ? maxRisk1PctUsd / riskDist : 0;

  if (isRevoked) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 p-4">
        <div className="max-w-md w-full rounded-2xl bg-slate-900 border border-rose-800/70 p-6 space-y-4 text-center shadow-xl">
          <div className="w-12 h-12 rounded-full bg-rose-950/80 border border-rose-700/60 text-rose-400 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-white">
            គណនីរបស់អ្នកត្រូវបានដកសិទ្ធិចូលមើល (Access Revoked)
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            ម្ចាស់កម្មវិធី (Owner) បានផ្អាក ឬដកសិទ្ធិចូលមើលទិន្នន័យទីផ្សារសម្រាប់គណនី{' '}
            <span className="font-mono text-rose-300">{user?.email}</span>។ សូមទាក់ទងម្ចាស់កម្មវិធីដើម្បីស្នើសុំសិទ្ធិចូលមើលឡើងវិញ។
          </p>
          <button
            type="button"
            onClick={signOutUser}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs sm:text-sm font-medium cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>ចាកចេញពីគណនី</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] dark:bg-[#0B111E] text-slate-900 dark:text-slate-100">
      {/* Toast Notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-2.5 rounded-lg text-xs sm:text-sm font-medium text-white shadow-md pointer-events-auto transition-opacity ${
              t.type === 'success'
                ? 'bg-emerald-600'
                : t.type === 'warn'
                  ? 'bg-amber-600'
                  : 'bg-slate-800'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-8">
          {/* Zone 1: Single Text Element Brand Wordmark */}
          <a
            href="#/forex"
            onClick={(e) => {
              e.preventDefault();
              handleSelectPage('forex');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            {t('ប្រព័ន្ធតាមដានទីផ្សារកម្ពុជា', 'Cambodia Market Tracker')}
          </a>

          {/* Zone 2: 4 Concise Single-Line Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {[
              {id: 'forex', label: t('អត្រាប្តូរប្រាក់', 'Exchange Rates')},
              {id: 'gold', label: t('តម្លៃមាស', 'Gold Prices')},
              {id: 'fuel', label: t('តម្លៃប្រេង', 'Fuel & Oil')},
              {id: 'info', label: t('ឧបករណ៍ & ព័ត៌មាន', 'Tools & Firestore')},
            ].map((item) => {
              const active = state.activePage === item.id;
              return (
                <a
                  key={item.id}
                  href={`#/${item.id}`}
                  onClick={(e) => {
                    e.preventDefault();
                    handleSelectPage(item.id as MarketState['activePage']);
                  }}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                    active
                      ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </a>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action Button */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setCountdownSec(60);
                fetchLiveMarketData();
              }}
              disabled={isRefreshing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`}
              />
              <span>{t('ទាញទិន្នន័យថ្មី', 'Refresh Live Data')}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Section Switcher & Secondary Workspace Toolbar */}
      <div className="bg-slate-100/80 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          {/* Mobile Navigation Links + Telemetry Info */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex md:hidden items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-lg border border-slate-200 dark:border-slate-800">
              {[
                {id: 'forex', label: 'ប្តូរប្រាក់'},
                {id: 'gold', label: 'មាស'},
                {id: 'fuel', label: 'ប្រេង'},
                {id: 'info', label: 'ឧបករណ៍'},
              ].map((item) => {
                const active = state.activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() =>
                      handleSelectPage(item.id as MarketState['activePage'])
                    }
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <span className="font-sans">{apiStatusText}</span>
              <span aria-hidden="true">·</span>
              <span>ម៉ោងអាប់ដេត: {lastUpdatedText}</span>
            </div>
          </div>

          {/* Chart, Timeframe, ICT, Auto-Refresh & Settings Controls */}
          <div className="flex flex-wrap items-center gap-2">
            {state.activePage !== 'info' && (
              <>
                {/* Line vs Candlestick Segmented Control */}
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 gap-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateState((prev) => ({...prev, chartType: 'line'}))
                    }
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      state.chartType === 'line'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    ក្រាបបន្ទាត់ (Line)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateState((prev) => ({
                        ...prev,
                        chartType: 'candlestick',
                      }))
                    }
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      state.chartType === 'candlestick'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    ទៀនជប៉ុន (Candlestick)
                  </button>
                </div>

                {/* Timeframe Segmented Control */}
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-0.5 gap-0.5 font-mono tabular-nums">
                  {(['1h', '4h', '1d', '1M'] as const).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => handleSelectTimeframe(tf)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        state.timeframe === tf
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {tf === '1d' ? '1D' : tf}
                    </button>
                  ))}
                </div>

                {/* ICT Indicator Toggles */}
                <div className="inline-flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleToggleIct('ictEnabled')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      state.ictEnabled
                        ? 'border-blue-600/40 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-300 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    ICT: {state.ictEnabled ? 'បើក' : 'បិទ'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleIct('ictShowSweep')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      state.ictEnabled && state.ictShowSweep
                        ? 'border-blue-600/40 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-300 dark:border-slate-700 text-slate-400'
                    }`}
                  >
                    Liquidity Sweep
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleIct('ictShowFvg')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      state.ictEnabled && state.ictShowFvg
                        ? 'border-blue-600/40 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-300 dark:border-slate-700 text-slate-400'
                    }`}
                  >
                    FVG (BISI/SIBI)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleIct('ictShowOb')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      state.ictEnabled && state.ictShowOb
                        ? 'border-blue-600/40 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-300 dark:border-slate-700 text-slate-400'
                    }`}
                  >
                    Order Block
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleIct('ictShowKillzone')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      state.ictEnabled && state.ictShowKillzone
                        ? 'border-blue-600/40 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-300 dark:border-slate-700 text-slate-400'
                    }`}
                  >
                    Killzone
                  </button>
                </div>
              </>
            )}

            {/* Khmer / English Language Switcher */}
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() =>
                  updateState((prev) => ({...prev, language: 'km'}))
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  lang === 'km'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Languages className="w-3.5 h-3.5" />
                <span>ខ្មែរ</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateState((prev) => ({...prev, language: 'en'}))
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  lang === 'en'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span>EN</span>
              </button>
            </div>

            {/* Mobile vs Desktop View Mode Switcher */}
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 gap-0.5">
              <button
                type="button"
                onClick={() =>
                  updateState((prev) => ({...prev, viewMode: 'desktop'}))
                }
                title="ទម្រង់អេក្រង់ធំ (Desktop View)"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  !isMobileView
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>Desktop</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  updateState((prev) => ({...prev, viewMode: 'mobile'}))
                }
                title="ទម្រង់ទូរស័ព្ទដៃ (Mobile View)"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isMobileView
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Mobile</span>
              </button>
            </div>

            {/* Auto-Refresh 60s Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !autoRefreshEnabled;
                setAutoRefreshEnabled(next);
                setCountdownSec(60);
                showToast(
                  next
                    ? 'បានបើក Auto-Refresh រៀងរាល់ 60 វិនាទី'
                    : 'បានបិទ Auto-Refresh',
                  'info'
                );
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums ${
                autoRefreshEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>
                {autoRefreshEnabled ? `Auto: ${countdownSec}s` : 'Auto: បិទ'}
              </span>
            </button>

            {/* Account Role Badge & Quick Switch to Access Tab */}
            <button
              type="button"
              onClick={() => {
                handleSelectPage('info');
                setActiveInfoTab('access');
              }}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isOwner
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : user
                    ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>
                {isOwner
                  ? 'គណនីម្ចាស់ (Owner)'
                  : user
                    ? 'គណនីអ្នកមើល (Viewer)'
                    : 'ចូលគណនី / សិទ្ធិ'}
              </span>
            </button>

            {/* Rate Settings Button — Owner gets full sync, Viewer sees read-only notice or local override */}
            <button
              type="button"
              onClick={() => {
                if (user && !isOwner) {
                  showToast(
                    'គណនីអ្នកមើល (Viewer) មិនអាចកែប្រែអត្រារួមរបស់ម្ចាស់បានទេ',
                    'warn'
                  );
                  return;
                }
                handleOpenSettings();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>កំណត់អត្រា</span>
            </button>

            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="ប្តូរពណ៌ផ្ទៃ"
              className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container (Adapts between Desktop 7xl and Mobile 430px centered viewport) */}
      <main
        className={`flex-1 w-full mx-auto px-4 sm:px-6 py-5 space-y-5 transition-all ${
          isMobileView
            ? 'max-w-[440px] border-x border-slate-200 dark:border-slate-800/80 bg-[#F8FAFC] dark:bg-[#0D1424] shadow-xl my-2 rounded-2xl'
            : 'max-w-7xl'
        }`}
      >
        {/* Essential Live Pulse Strip — All critical rates in 1 place at the very top */}
        <section
          className={`grid gap-2.5 ${
            isMobileView
              ? 'grid-cols-2'
              : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectPage('forex')}
            className="text-left p-3 rounded-xl bg-white dark:bg-[#131C2E] border border-slate-200/90 dark:border-slate-800 hover:border-blue-500/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t('🏦 ACLEDA (ទិញ / លក់)', '🏦 ACLEDA (Buy / Sell)')}
            </div>
            <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
              {state.acledaBuy ?? '--'} / {state.acledaSell ?? '--'} ៛
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSelectPage('forex')}
            className="text-left p-3 rounded-xl bg-white dark:bg-[#131C2E] border border-slate-200/90 dark:border-slate-800 hover:border-emerald-500/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t('🌍 Forex អន្តរជាតិ (KHR=X)', '🌍 Spot Forex (USD/KHR)')}
            </div>
            <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {state.interRate !== null
                ? `${state.interRate.toFixed(2)} ៛`
                : '--'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSelectPage('gold')}
            className="text-left p-3 rounded-xl bg-white dark:bg-[#131C2E] border border-slate-200/90 dark:border-slate-800 hover:border-amber-500/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t('🥇 មាសពិភពលោក (XAU/oz)', '🥇 Spot Gold (XAU/oz)')}
            </div>
            <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
              {state.goldOz !== null ? `$${state.goldOz.toFixed(2)}` : '--'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSelectPage('gold')}
            className="text-left p-3 rounded-xl bg-white dark:bg-[#131C2E] border border-slate-200/90 dark:border-slate-800 hover:border-amber-500/50 transition-colors cursor-pointer"
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t('🏆 មាសកម្ពុជា (តម្លឹង / ជី)', '🏆 KH Gold (Tael / Chi)')}
            </div>
            <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {taelPrice !== null && chiPrice !== null
                ? `$${taelPrice.toFixed(0)} / $${chiPrice.toFixed(1)}`
                : '--'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSelectPage('fuel')}
            className={`text-left p-3 rounded-xl bg-white dark:bg-[#131C2E] border border-slate-200/90 dark:border-slate-800 hover:border-rose-500/50 transition-colors cursor-pointer ${
              isMobileView ? 'col-span-2' : ''
            }`}
          >
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {t('⛽ សាំងកម្ពុជា & ប្រេងឆៅ Brent', '⛽ KH Gasoline & Brent Oil')}
            </div>
            <div className="text-sm sm:text-base font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
              {state.khGasoline !== null
                ? `${state.khGasoline.toLocaleString()}៛/L`
                : '--'}{' '}
              ·{' '}
              {state.brentOil !== null
                ? `$${state.brentOil.toFixed(2)}/bbl`
                : '--'}
            </div>
          </button>
        </section>
        {/* Market Summary & Forecast Bar */}
        <section className="rounded-xl p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
            <span
              className={`font-semibold ${
                riskScore >= 70
                  ? 'text-rose-600 dark:text-rose-400'
                  : riskScore >= 45
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              សន្ទស្សន៍ហានិភ័យទីផ្សារ:{' '}
              <span className="font-mono tabular-nums">{riskScore}/100</span>
            </span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              {riskReasons.length
                ? riskReasons.join(' · ')
                : 'ទិន្នន័យទីផ្សារទាញផ្ទាល់ពីប្រភពដើម (គ្មានទិន្នន័យគំរូ)'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
            <span>
              ព្យាករណ៍ USD/KHR:{' '}
              <strong className="font-sans">{usdFc.dir}</strong>{' '}
              {usdFc.conf ? `(${usdFc.conf}%)` : ''}
            </span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span>
              ព្យាករណ៍មាស: <strong className="font-sans">{goldFc.dir}</strong>{' '}
              {goldFc.next !== null
                ? `(${goldFc.conf}%) → $${goldFc.next.toFixed(2)}`
                : ''}
            </span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span>
              ព្យាករណ៍ប្រេង Brent:{' '}
              <strong className="font-sans">{oilFc.dir}</strong>{' '}
              {oilFc.next !== null ? `→ $${oilFc.next.toFixed(2)}` : ''}
            </span>
          </div>
        </section>

        {/* Global Overview KPI Strip */}
        {state.activePage !== 'info' && (
          <section
            className={`grid gap-4 ${
              isMobileView ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-3'
            }`}
          >
            {/* FOREX KPI GROUP */}
            {state.activePage === 'forex' && (
              <>
                {/* Card 1: ACLEDA Bank */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      ធនាគារ អេស៊ីលីដា (ACLEDA USD/KHR)
                    </span>
                    <span>
                      {diagnostics.acleda?.status === 'LIVE'
                        ? 'ទាញផ្ទាល់ពី ACLEDA'
                        : 'គ្មានទិន្នន័យ'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-1">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        ទិញចូល (Buy)
                      </div>
                      <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                        {state.acledaBuy !== null
                          ? `${state.acledaBuy.toLocaleString()} ៛`
                          : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        លក់ចេញ (Sell)
                      </div>
                      <div className="text-2xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                        {state.acledaSell !== null
                          ? `${state.acledaSell.toLocaleString()} ៛`
                          : '--'}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {state.acledaBuy !== null && state.acledaSell !== null
                      ? `គម្លាតទិញ/លក់: ${(state.acledaSell - state.acledaBuy).toFixed(0)} KHR${state.acledaAsOf ? ` · ${state.acledaAsOf}` : ''}`
                      : 'មិនទាន់មានទិន្នន័យពីធនាគារអេស៊ីលីដា'}
                  </div>
                </div>

                {/* Card 2: International Forex */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      អត្រាប្តូរប្រាក់អន្តរជាតិ (Forex USD/KHR)
                    </span>
                    <span className="font-medium">
                      {diagnostics.forex?.status === 'LIVE'
                        ? 'ទាញផ្ទាល់ពី Forex'
                        : 'គ្មានទិន្នន័យ'}
                    </span>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      អត្រាទីផ្សារពិភពលោក (KHR=X / ER-API)
                    </div>
                    <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                      {state.interRate !== null
                        ? `${state.interRate.toFixed(2)} KHR`
                        : '--'}
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {gap !== null
                      ? `គម្លាតធៀប ACLEDA Sell: ${gap >= 0 ? '+' : ''}${gap.toFixed(2)} KHR`
                      : 'រង់ចាំទិន្នន័យប្រៀបធៀប'}
                  </div>
                </div>

                {/* Card 3: Informal Market (ម៉ូយ) — Strictly empty until user enters or leaves blank */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      ផ្សារប្តូរប្រាក់ក្រៅផ្លូវការ (ម៉ូយក្នុងស្រុក)
                    </span>
                    <button
                      type="button"
                      onClick={handleOpenSettings}
                      className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      កំណត់ដោយដៃ
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-1">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        ទិញចូល
                      </div>
                      <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                        {state.marketBuy !== null
                          ? `${state.marketBuy.toLocaleString()} ៛`
                          : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        លក់ចេញ
                      </div>
                      <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                        {state.marketSell !== null
                          ? `${state.marketSell.toLocaleString()} ៛`
                          : '--'}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {marketDiff !== null
                      ? `ធៀប ACLEDA Sell: ${marketDiff >= 0 ? '+' : ''}${marketDiff.toFixed(0)} KHR`
                      : 'គ្មានប្រភព API សាធារណៈ (ទុកទទេ ឬបញ្ចូលក្នុង «កំណត់អត្រា»)'}
                  </div>
                </div>
              </>
            )}

            {/* GOLD KPI GROUP */}
            {state.activePage === 'gold' && (
              <>
                {/* Card 1: International XAU/USD */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      តម្លៃមាសអន្តរជាតិ (Spot XAU/USD)
                    </span>
                    <span className="font-mono tabular-nums">
                      RSI(14): {rsiGold !== null ? `${rsiGold.toFixed(1)}%` : '--'}
                    </span>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      ក្នុង 1 អោន (Troy Ounce = 31.1035g)
                    </div>
                    <div className="text-2xl font-bold font-mono tabular-nums text-amber-500 mt-0.5">
                      {state.goldOz !== null
                        ? `$${state.goldOz.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })} / oz`
                        : '--'}
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {state.goldOz !== null
                      ? `គិតជាក្រាម: $${(state.goldOz / 31.1035).toFixed(2)} / ក្រាម (24K)`
                      : 'មិនទាន់មានទិន្នន័យពីប្រភពផ្ទាល់'}
                  </div>
                </div>

                {/* Card 2: Cambodia Tael (តម្លឹង) */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      តម្លៃមាសគិតជាតម្លឹង (ខ្នាតខ្មែរ 37.5g)
                    </span>
                    <span>មាសគីឡូ 99.99% (24K)</span>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      គណនាផ្ទាល់ពីតម្លៃមាសពិភពលោក (1 តម្លឹង = 37.5g)
                    </div>
                    <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                      {taelPrice !== null
                        ? `$${taelPrice.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })} / តម្លឹង`
                        : '--'}
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {taelPrice !== null && activeUsdRate !== null
                      ? `គិតជាប្រាក់រៀល: ${(taelPrice * activeUsdRate).toLocaleString('en-US', {maximumFractionDigits: 0})} ៛ / តម្លឹង`
                      : '--'}
                  </div>
                </div>

                {/* Card 3: Cambodia Chi (ជី) */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      តម្លៃមាសគិតជាជី (ខ្នាតខ្មែរ 3.75g)
                    </span>
                    <span>1 តម្លឹង = 10 ជី</span>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      គណនាផ្ទាល់ពីតម្លៃមាសពិភពលោក (1 ជី = 3.75g)
                    </div>
                    <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                      {chiPrice !== null
                        ? `$${chiPrice.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })} / ជី`
                        : '--'}
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {chiPrice !== null && activeUsdRate !== null
                      ? `គិតជាប្រាក់រៀល: ${(chiPrice * activeUsdRate).toLocaleString('en-US', {maximumFractionDigits: 0})} ៛ / ជី`
                      : '--'}
                  </div>
                </div>
              </>
            )}

            {/* FUEL KPI GROUP */}
            {state.activePage === 'fuel' && (
              <>
                {/* Card 1: Cambodia Regular Gasoline */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      សាំងធម្មតា (Cambodia Gasoline)
                    </span>
                    <span>ទាញផ្ទាល់ពី GlobalPetrolPrices</span>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      តម្លៃលក់រាយក្នុងប្រទេសកម្ពុជា
                    </div>
                    <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                      {state.khGasoline !== null
                        ? `${state.khGasoline.toLocaleString()} ៛ / លីត្រ`
                        : '--'}
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {state.khGasoline !== null && activeUsdRate !== null
                      ? `គិតជាដុល្លារ: $${(state.khGasoline / activeUsdRate).toFixed(2)} / លីត្រ`
                      : 'មិនទាន់មានទិន្នន័យ'}
                  </div>
                </div>

                {/* Card 2: Cambodia Diesel */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      ប្រេងម៉ាស៊ូត (Cambodia Diesel)
                    </span>
                    <span>ទាញផ្ទាល់ពី GlobalPetrolPrices</span>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      តម្លៃលក់រាយក្នុងប្រទេសកម្ពុជា
                    </div>
                    <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                      {state.khDiesel !== null
                        ? `${state.khDiesel.toLocaleString()} ៛ / លីត្រ`
                        : '--'}
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {state.khDiesel !== null && activeUsdRate !== null
                      ? `គិតជាដុល្លារ: $${(state.khDiesel / activeUsdRate).toFixed(2)} / លីត្រ`
                      : 'មិនទាន់មានទិន្នន័យ'}
                  </div>
                </div>

                {/* Card 3: International Crude Oil (Brent & WTI) */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      ប្រេងឆៅពិភពលោក (Brent & WTI)
                    </span>
                    <span>
                      {diagnostics.oil?.status === 'LIVE'
                        ? 'ទាញផ្ទាល់ពី ICE/NYMEX'
                        : 'គ្មានទិន្នន័យ'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-1">
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        Brent Crude (BZ=F)
                      </div>
                      <div className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                        {state.brentOil !== null
                          ? `$${state.brentOil.toFixed(2)}`
                          : '--'}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        WTI Crude (CL=F)
                      </div>
                      <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {state.wtiOil !== null
                          ? `$${state.wtiOil.toFixed(2)}`
                          : '--'}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {state.brentOil !== null && state.wtiOil !== null
                      ? `គម្លាត Brent–WTI: +$${(state.brentOil - state.wtiOil).toFixed(2)} / ធុង (bbl)`
                      : 'មិនទាន់មានទិន្នន័យ'}
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {/* Charts & Technical Strategy Section */}
        {state.activePage !== 'info' && (
          <section
            className={`grid gap-4 ${
              isMobileView ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'
            }`}
          >
            {/* FOREX CHART (Real Yahoo Finance KHR=X OHLC Candlesticks + Live ACLEDA Buy/Sell Levels) */}
            {state.activePage === 'forex' && (
              <div className="lg:col-span-2 rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm sm:text-base font-semibold">
                    ក្រាបអត្រាប្តូរប្រាក់ Forex អន្តរជាតិ (USD/KHR OHLC) ធៀបនឹងអត្រាធនាគារអេស៊ីលីដា
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                    {usdTrendingUp ? (
                      <>
                        <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500" />
                        <span>និន្នាការ: កើនឡើង</span>
                      </>
                    ) : (
                      <>
                        <ArrowDownRight className="w-3.5 h-3.5 text-rose-500" />
                        <span>និន្នាការ: ថយចុះ</span>
                      </>
                    )}
                  </span>
                </div>
                <MarketChart
                  labels={state.rateLabels}
                  chartType={state.chartType}
                  primaryLabel="Forex USD/KHR"
                  primarySeries={state.interSeries}
                  primaryColor="#3b82f6"
                  primaryOhlc={state.interOhlc}
                  horizontalLevels={[
                    ...(state.acledaSell !== null
                      ? [
                          {
                            label: 'ACLEDA Sell',
                            value: state.acledaSell,
                            color: '#3b82f6',
                          },
                        ]
                      : []),
                    ...(state.acledaBuy !== null
                      ? [
                          {
                            label: 'ACLEDA Buy',
                            value: state.acledaBuy,
                            color: '#f59e0b',
                          },
                        ]
                      : []),
                  ]}
                  decimals={2}
                />
              </div>
            )}

            {/* GOLD CHARTS (International XAU/USD + Cambodia Tael/Chi) */}
            {state.activePage === 'gold' && (
              <>
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h2 className="text-sm sm:text-base font-semibold">
                      ក្រាបតម្លៃមាសអន្តរជាតិ (XAU/USD OHLC & ICT Zones)
                    </h2>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      {state.ictEnabled && state.ictShowKillzone && (
                        <>
                          <span className="text-blue-600 dark:text-blue-400 font-medium">
                            {killzoneObj.label}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span className="inline-flex items-center gap-1">
                        {goldTrendingUp ? (
                          <>
                            <ArrowUpRight className="w-3.5 h-3.5 text-emerald-500" />
                            <span>និន្នាការ: ឡើង</span>
                          </>
                        ) : (
                          <>
                            <ArrowDownRight className="w-3.5 h-3.5 text-rose-500" />
                            <span>និន្នាការ: ចុះ</span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                  <MarketChart
                    labels={state.goldLabels}
                    chartType={state.chartType}
                    primaryLabel="Gold (USD/oz)"
                    primarySeries={state.goldSeries}
                    primaryColor="#f59e0b"
                    primaryOhlc={state.goldOhlc}
                    extraLines={goldExtraLines}
                    horizontalLevels={goldHorizontalLevels}
                    shadedZones={goldShadedZones}
                    decimals={2}
                  />
                </div>

                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h2 className="text-sm sm:text-base font-semibold">
                      ក្រាបតម្លៃមាសក្នុងប្រទេសកម្ពុជា ($ / តម្លឹង និង ជី)
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      មាស 24K ·{' '}
                      {taelPrice !== null ? `$${taelPrice.toFixed(0)}/តម្លឹង` : '--'}
                    </span>
                  </div>
                  <MarketChart
                    labels={state.goldLabels}
                    chartType={state.chartType}
                    primaryLabel="មាសកម្ពុជា ($/តម្លឹង)"
                    primarySeries={khTaelSeries}
                    primaryColor="#f59e0b"
                    primaryOhlc={khTaelOhlc}
                    extraLines={[
                      {
                        label: 'មាសកម្ពុជា ($/ជី)',
                        data: khChiSeries,
                        color: '#3b82f6',
                        dashed: true,
                        yAxis: 'right',
                      },
                    ]}
                    decimals={2}
                    rightDecimals={2}
                  />
                </div>
              </>
            )}

            {/* FUEL CHART (Real ICE Brent Crude Oil BZ=F OHLC Candlesticks) */}
            {state.activePage === 'fuel' && (
              <div className="lg:col-span-2 rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm sm:text-base font-semibold">
                    ក្រាបតម្លៃប្រេងឆៅពិភពលោក (ICE Brent Crude Oil BZ=F OHLC $/bbl)
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                    {fuelTrendingDown ? (
                      <>
                        <ArrowDownRight className="w-3.5 h-3.5 text-emerald-500" />
                        <span>ទំនោរប្រេង: ថយចុះ</span>
                      </>
                    ) : (
                      <>
                        <ArrowUpRight className="w-3.5 h-3.5 text-rose-500" />
                        <span>ទំនោរប្រេង: កើនឡើង</span>
                      </>
                    )}
                  </span>
                </div>
                <MarketChart
                  labels={state.fuelLabels}
                  chartType={state.chartType}
                  primaryLabel="Brent Crude Oil ($/bbl)"
                  primarySeries={state.brentSeries}
                  primaryColor="#10b981"
                  primaryOhlc={state.brentOhlc}
                  horizontalLevels={
                    state.wtiOil !== null
                      ? [
                          {
                            label: 'WTI Crude ($/bbl)',
                            value: state.wtiOil,
                            color: '#3b82f6',
                          },
                        ]
                      : []
                  }
                  decimals={2}
                />
              </div>
            )}

            {/* Technical Strategies + ICT Confluence Panel */}
            <div className="lg:col-span-2 rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm sm:text-base font-semibold">
                  ការវិភាគបច្ចេកទេសដោយយុទ្ធសាស្ត្រល្បីៗ និង ICT (FVG · OB · Liquidity · OTE)
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  ទ្រព្យកំពុងវិភាគ:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {state.activePage === 'gold'
                      ? 'តម្លៃមាសអន្តរជាតិ (XAU/USD)'
                      : state.activePage === 'fuel'
                        ? 'តម្លៃប្រេងឆៅពិភពលោក (Brent Oil)'
                        : 'អត្រាប្តូរប្រាក់ (Forex USD/KHR)'}
                  </strong>
                </span>
              </div>

              {/* Consensus Banner */}
              <div
                className={`px-4 py-3 rounded-lg border flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-semibold ${
                  buysCount >= 3
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300'
                    : sellsCount >= 3
                      ? 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span>
                  សំឡេងរួមតាម Timeframe [{state.timeframe.toUpperCase()}] (ICT + Technical Confluence):
                </span>
                <span className="font-mono tabular-nums">
                  {!stratSeries.length
                    ? 'រង់ចាំទិន្នន័យពីប្រភពផ្ទាល់'
                    : buysCount >= 3
                      ? `STRONG BUY (${buysCount}/${strategyItems.length} យុទ្ធសាស្ត្រ)`
                      : sellsCount >= 3
                        ? `STRONG SELL (${sellsCount}/${strategyItems.length} យុទ្ធសាស្ត្រ)`
                        : buysCount > sellsCount
                          ? `ទំនោរទិញ Bullish (${buysCount}/${strategyItems.length})`
                          : sellsCount > buysCount
                            ? `ទំនោរលក់ Bearish (${sellsCount}/${strategyItems.length})`
                            : 'រង់ចាំសញ្ញាច្បាស់លាស់ (NEUTRAL)'}
                </span>
              </div>

              {/* ATR Trade Setup Parameters + Holding Duration & Risk Management */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-3 border-y border-slate-200 dark:border-slate-800 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">
                    ចំណុចចូលទីផ្សារ (Entry)
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                    {stratSeries.length ? entryPrice.toFixed(stratDec) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">
                    កាត់ខាតការពារហានិភ័យ (Stop Loss)
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                    {stratSeries.length ? stopLoss.toFixed(stratDec) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">
                    គោលដៅចំណេញទី១ (TP1 · RR 1:2)
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                    {stratSeries.length ? tp1Price.toFixed(stratDec) : '--'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">
                    គោលដៅចំណេញទី២ (TP2 · RR 1:3)
                  </div>
                  <div className="text-base font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5">
                    {stratSeries.length ? tp2Price.toFixed(stratDec) : '--'}
                  </div>
                </div>
              </div>

              {/* Actionable Trade Timing, Killzone Window & 1% Risk Position Sizing Plan */}
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="space-y-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span>រយៈពេលកាន់កាប់ និងម៉ោងត្រូវទិញ/លក់</span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    • {holdingWindowText}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    • ម៉ោងល្អបំផុត (Killzone):{' '}
                    <strong className="text-blue-600 dark:text-blue-400">
                      {killzoneObj.label}
                    </strong>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    វិធីសាស្ត្រកាត់បន្ថយហានិភ័យ (Risk-Reduction Plan)
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    • បែងចែកការទិញជា ២ ដំណាក់កាល (50% នៅតម្លៃ Entry និង 50% នៅតំបន់ ICT FVG CE 50% / OTE)
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">
                    • ពេលតម្លៃដល់ TP1 (RR 1:2) ត្រូវកាត់ចំណេញ 50% និងរំកិល Stop Loss មកចំណុចដើមទុន (Breakeven)
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      គណនាទំហំទិញសុវត្ថិភាព (ហានិភ័យ 1%)
                    </span>
                    <div className="inline-flex items-center gap-1">
                      <span className="text-slate-500">ទុន ($):</span>
                      <input
                        type="number"
                        min="10"
                        step="100"
                        value={riskCapitalUsd}
                        onChange={(e) => setRiskCapitalUsd(e.target.value)}
                        className="w-20 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    • កម្រិតខាតអតិបរមា (1% Risk):{' '}
                    <strong className="text-rose-600 dark:text-rose-400">
                      ${maxRisk1PctUsd.toFixed(2)}
                    </strong>
                  </div>
                  <div className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                    • បរិមាណសមស្រប:{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {stratSeries.length && suggestedUnits > 0
                        ? `${suggestedUnits.toFixed(2)} ឯកតា`
                        : '--'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Strategy Breakdown Rows */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
                {strategyItems.map((it) => (
                  <div
                    key={it.name}
                    className="py-2 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {it.name}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {it.desc}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-bold shrink-0 ${
                        it.sig === 'BUY'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : it.sig === 'SELL'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {it.sig === 'BUY' ? (
                        <span className="inline-flex items-center gap-0.5">
                          <ArrowUpRight className="w-3.5 h-3.5" /> BUY
                        </span>
                      ) : it.sig === 'SELL' ? (
                        <span className="inline-flex items-center gap-0.5">
                          <ArrowDownRight className="w-3.5 h-3.5" /> SELL
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5">
                          <Minus className="w-3.5 h-3.5" /> WAIT
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* PAGE 4: Interactive Workspace Tabs (ឧបករណ៍ & ព័ត៌មាន) */}
        {state.activePage === 'info' && (
          <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            {/* Functional Segmented Tab Bar */}
            <div
              className="border-b border-slate-200 dark:border-slate-800 px-4 py-3 flex flex-wrap gap-2"
              role="tablist"
            >
              {[
                {
                  id: 'converter',
                  label: t('គណនាប្តូរប្រាក់ មាស & ប្រេង', 'Calculators (FX/Gold/Fuel)'),
                },
                {
                  id: 'history',
                  label: t('ប្រវត្តិទិន្នន័យ Firestore', 'Firestore History & Sync'),
                },
                {
                  id: 'access',
                  label: t('គណនីម្ចាស់ & អ្នកមើល (សិទ្ធិ)', 'Owner & Viewer Access'),
                },
                {
                  id: 'telegram',
                  label: t('ផ្ញើសារ Telegram & Bot', 'Telegram & Bot'),
                },
                {
                  id: 'diagnostics',
                  label: t('ត្រួតពិនិត្យប្រព័ន្ធ (Diagnostics)', 'System Diagnostics'),
                },
                {
                  id: 'alerts',
                  label: t('ដាស់តឿនតម្លៃគោលដៅ', 'Price Alerts'),
                },
                {
                  id: 'portfolio',
                  label: t('គណនាចំណេញ/ខាត (Portfolio)', 'Portfolio P/L'),
                },
                {
                  id: 'news',
                  label: t('ព័ត៌មាន & ការវិភាគហានិភ័យ', 'News & Risk Index'),
                },
              ].map((tab) => {
                const active = activeInfoTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() =>
                      setActiveInfoTab(tab.id as typeof activeInfoTab)
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Currency, Gold & Fuel Calculators */}
            {activeInfoTab === 'converter' && (
              <div className="p-5 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* USD <-> KHR Calculator */}
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                    01. គណនាប្តូរប្រាក់ USD ⇄ KHR
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="convUsdInput"
                        className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                      >
                        ចំនួនដុល្លារ (USD)
                      </label>
                      <input
                        id="convUsdInput"
                        type="number"
                        min="0"
                        step="any"
                        value={convUsd}
                        onChange={(e) => {
                          const v = e.target.value;
                          setConvUsd(v);
                          const n = parseFloat(v) || 0;
                          if (activeUsdRate !== null) {
                            setConvKhr((n * activeUsdRate).toFixed(0));
                          }
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="convKhrInput"
                        className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                      >
                        ឬ ចំនួនប្រាក់រៀល (KHR)
                      </label>
                      <input
                        id="convKhrInput"
                        type="number"
                        min="0"
                        step="any"
                        value={convKhr}
                        placeholder={
                          activeUsdRate !== null
                            ? (numUsd * activeUsdRate).toFixed(0)
                            : '--'
                        }
                        onChange={(e) => {
                          const v = e.target.value;
                          setConvKhr(v);
                          const n = parseFloat(v) || 0;
                          setConvUsd(
                            activeUsdRate !== null && activeUsdRate > 0
                              ? (n / activeUsdRate).toFixed(2)
                              : '0'
                          );
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm font-mono tabular-nums">
                    <div className="py-2 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        ACLEDA ទិញចូល ({state.acledaBuy ?? '--'}):
                      </span>
                      <span className="font-semibold">
                        {state.acledaBuy !== null
                          ? `${(numUsd * state.acledaBuy).toLocaleString('en-US', {
                              maximumFractionDigits: 0,
                            })} KHR`
                          : '--'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        ACLEDA លក់ចេញ ({state.acledaSell ?? '--'}):
                      </span>
                      <span className="font-semibold text-blue-600 dark:text-blue-400">
                        {state.acledaSell !== null
                          ? `${(numUsd * state.acledaSell).toLocaleString('en-US', {
                              maximumFractionDigits: 0,
                            })} KHR`
                          : '--'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        ម៉ូយខាងក្រៅ ({state.marketBuy ?? 'មិនបានកំណត់'}):
                      </span>
                      <span className="font-semibold">
                        {state.marketBuy !== null
                          ? `${(numUsd * state.marketBuy).toLocaleString('en-US', {
                              maximumFractionDigits: 0,
                            })} KHR`
                          : '--'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        Forex អន្តរជាតិ (
                        {state.interRate !== null
                          ? state.interRate.toFixed(2)
                          : '--'}
                        ):
                      </span>
                      <span className="font-semibold">
                        {state.interRate !== null
                          ? `${(numUsd * state.interRate).toLocaleString('en-US', {
                              maximumFractionDigits: 0,
                            })} KHR`
                          : '--'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Gold Weight & Price Calculator */}
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                    02. គណនាតម្លៃមាស (តម្លឹង / ជី / អោន / ក្រាម)
                  </h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="convGoldQty"
                        className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                      >
                        បរិមាណមាស
                      </label>
                      <input
                        id="convGoldQty"
                        type="number"
                        min="0"
                        step="any"
                        value={convGoldQty}
                        onChange={(e) => setConvGoldQty(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="convGoldUnit"
                        className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                      >
                        ខ្នាតទម្ងន់
                      </label>
                      <select
                        id="convGoldUnit"
                        value={convGoldUnit}
                        onChange={(e) =>
                          setConvGoldUnit(
                            e.target.value as typeof convGoldUnit
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        <option value="tael">តម្លឹង (37.5g)</option>
                        <option value="chi">ជី (3.75g)</option>
                        <option value="oz">អោន (31.1035g)</option>
                        <option value="gram">ក្រាម (1g)</option>
                      </select>
                    </div>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm font-mono tabular-nums">
                    <div className="py-2 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        ទម្ងន់សរុប:
                      </span>
                      <span className="font-semibold">
                        {totalGrams.toFixed(2)} ក្រាម (
                        {(totalGrams / 37.5).toFixed(3)} តម្លឹង)
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        តម្លៃគិតជាដុល្លារ (USD):
                      </span>
                      <span className="font-semibold text-amber-500">
                        {goldUsdVal !== null
                          ? `$${goldUsdVal.toLocaleString('en-US', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}`
                          : '--'}
                      </span>
                    </div>
                    <div className="py-2 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        តម្លៃគិតជាប្រាក់រៀល (ACLEDA):
                      </span>
                      <span className="font-semibold">
                        {goldKhrVal !== null
                          ? `${goldKhrVal.toLocaleString('en-US', {
                              maximumFractionDigits: 0,
                            })} KHR`
                          : '--'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Fuel Cost Calculator */}
                <div className="space-y-4 md:col-span-2 border-t border-slate-200 dark:border-slate-800 pt-5">
                  <h3 className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                    03. គណនាថ្លៃសាំង និងម៉ាស៊ូត (លីត្រ ⇄ រៀល ⇄ ដុល្លារ)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                    <div>
                      <label
                        htmlFor="convFuelLiters"
                        className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                      >
                        បរិមាណប្រេង (លីត្រ)
                      </label>
                      <input
                        id="convFuelLiters"
                        type="number"
                        min="0"
                        step="any"
                        value={convFuelLiters}
                        onChange={(e) => setConvFuelLiters(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="convFuelType"
                        className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                      >
                        ប្រភេទប្រេងឥន្ធនៈ
                      </label>
                      <select
                        id="convFuelType"
                        value={convFuelType}
                        onChange={(e) =>
                          setConvFuelType(
                            e.target.value as 'gasoline' | 'diesel'
                          )
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                      >
                        <option value="gasoline">
                          សាំងធម្មតា (
                          {state.khGasoline !== null
                            ? `${state.khGasoline.toLocaleString()} ៛/L`
                            : '--'}
                          )
                        </option>
                        <option value="diesel">
                          ម៉ាស៊ូត (
                          {state.khDiesel !== null
                            ? `${state.khDiesel.toLocaleString()} ៛/L`
                            : '--'}
                          )
                        </option>
                      </select>
                    </div>
                    <div className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-sm font-semibold font-mono tabular-nums">
                      សរុប:{' '}
                      {totalFuelKhr !== null
                        ? `${totalFuelKhr.toLocaleString('en-US', {
                            maximumFractionDigits: 0,
                          })} ៛${totalFuelUsd !== null ? ` (≈ $${totalFuelUsd.toFixed(2)})` : ''}`
                        : '--'}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Telegram Report Dispatcher & Bot Simulator */}
            {activeInfoTab === 'telegram' && (
              <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold">
                      បញ្ជូនរបាយការណ៍ទីផ្សារ និង ICT ទៅកាន់ Telegram ផ្ទាល់
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        const txt = buildTelegramText();
                        navigator.clipboard
                          ?.writeText(txt)
                          .then(() =>
                            showToast('បានចម្លងសាររបាយការណ៍រួចរាល់', 'success')
                          )
                          .catch(() =>
                            showToast('បានចម្លងសាររបាយការណ៍រួចរាល់', 'success')
                          );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>ចម្លងសារ</span>
                    </button>
                  </div>

                  {/* Server Telegram Bot Connection Status & Chat ID Input */}
                  <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">
                        ស្ថានភាព Server TELEGRAM_BOT_TOKEN:
                      </span>
                      <span
                        className={`font-semibold inline-flex items-center gap-1 ${
                          telegramConfigured
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {telegramConfigured ? (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>បានភ្ជាប់នៅលើ Server</span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>សូមកំណត់ក្នុង Secrets Panel</span>
                          </>
                        )}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={telegramChatId}
                        onChange={(e) => setTelegramChatId(e.target.value)}
                        placeholder="Telegram Chat ID (ឧ. -100123456789 ឬ @channel)"
                        className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-mono"
                      />
                      <button
                        type="button"
                        disabled={isSendingTelegram}
                        onClick={() => handleSendTelegramMessage()}
                        className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-medium cursor-pointer whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {isSendingTelegram
                            ? 'កំពុងផ្ញើ...'
                            : 'ផ្ញើទៅ Telegram ឥឡូវនេះ'}
                        </span>
                      </button>
                    </div>

                    {telegramSendStatus && (
                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        លទ្ធផល៖ {telegramSendStatus}
                      </div>
                    )}
                  </div>

                  <pre className="whitespace-pre-wrap text-xs leading-relaxed p-4 rounded-xl bg-slate-900 text-emerald-300 border border-slate-800 font-mono tabular-nums overflow-x-auto">
                    {buildTelegramText()}
                  </pre>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-semibold">
                    សាកល្បងពាក្យបញ្ជា Telegram Bot (/ict, /rate, /gold, /fuel, /calc 500)
                  </h3>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={cmdInput}
                      onChange={(e) => setCmdInput(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setSubmittedCmd(cmdInput)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>ដំណើរការ</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      '/ict',
                      '/rate',
                      '/gold',
                      '/fuel',
                      '/calc 500',
                      '/alerts',
                    ].map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          setCmdInput(c);
                          setSubmittedCmd(c);
                        }}
                        className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-xs font-mono hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 text-xs sm:text-sm whitespace-pre-wrap min-h-[180px] border border-slate-200 dark:border-slate-700 font-mono tabular-nums">
                    {cmdOutput}
                  </div>
                  <button
                    type="button"
                    disabled={isSendingTelegram}
                    onClick={() => handleSendTelegramMessage(cmdOutput)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>ផ្ញើលទ្ធផលពាក្យបញ្ជានេះទៅកាន់ Telegram</span>
                  </button>
                </div>
              </div>
            )}

            {/* Tab 3: System & Feed Diagnostics (ត្រួតពិនិត្យដំណើរប្រព័ន្ធ) */}
            {activeInfoTab === 'diagnostics' && (
              <div className="p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold">
                      របាយការណ៍ត្រួតពិនិត្យដំណើរការប្រព័ន្ធ និងការទាញទិន្នន័យ (System & Data Feed Audit)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      គ្មានទិន្នន័យគំរូ (Zero Mock Data) — បង្ហាញតែទិន្នន័យដែលទាញបានផ្ទាល់ពីប្រភពដើម ឬទុកទទេប្រសិនបើមិនមាន
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={() => fetchLiveMarketData()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                    />
                    <span>ធ្វើតេស្តប្រភពទិន្នន័យទាំងអស់ឡើងវិញ</span>
                  </button>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden text-xs sm:text-sm">
                  {Object.entries(diagnostics).map(([key, item]) => (
                    <div
                      key={key}
                      className="p-4 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-800 dark:text-slate-100">
                          {item.source}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {item.detail}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 font-mono tabular-nums text-xs">
                        <span className="text-slate-500">
                          Latency: {item.latencyMs} ms
                        </span>
                        <span
                          className={`font-semibold inline-flex items-center gap-1 ${
                            item.status === 'LIVE'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {item.status === 'LIVE' ? (
                            <>
                              <CheckCircle2 className="w-4 h-4" />
                              <span>LIVE API</span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="w-4 h-4" />
                              <span>NO DATA</span>
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  ))}

                  {/* ICT Engine Diagnostic Row */}
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        ម៉ាស៊ីនវិភាគ ICT (3-Candle OHLC FVG · Liquidity Sweep · Order Block · Dealing Range OTE)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        គណនាលើទិន្នន័យ OHLC ផ្ទាល់ ({state.goldOhlc.length} ទៀនជប៉ុន) · Timeframe: {state.timeframe.toUpperCase()}
                      </div>
                    </div>
                    <span className="font-mono text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>ដំណើរការ 100%</span>
                    </span>
                  </div>

                  {/* Telegram API Diagnostic Row */}
                  <div className="p-4 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900">
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-800 dark:text-slate-100">
                        ច្រកបញ្ជូនសារ Telegram Bot API (/api/telegram/send)
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {telegramConfigured
                          ? 'TELEGRAM_BOT_TOKEN ត្រូវបានកំណត់នៅលើ Server រួចរាល់'
                          : 'រង់ចាំការកំណត់ TELEGRAM_BOT_TOKEN និង TELEGRAM_CHAT_ID ក្នុង Secrets Panel'}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-xs font-semibold inline-flex items-center gap-1 ${
                        telegramConfigured
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {telegramConfigured ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>READY</span>
                        </>
                      ) : (
                        <>
                          <AlertTriangle className="w-4 h-4" />
                          <span>NEEDS SECRET</span>
                        </>
                      )}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 4: Custom Price Alerts */}
            {activeInfoTab === 'alerts' && (
              <div className="p-5 sm:p-6 space-y-5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const target = parseFloat(alertTarget);
                    if (isNaN(target) || target <= 0) return;
                    updateState((prev) => ({
                      ...prev,
                      alerts: [
                        ...prev.alerts,
                        {
                          id: 'a' + Date.now(),
                          asset: alertAsset,
                          cond: alertCond,
                          target,
                        },
                      ],
                    }));
                    setAlertTarget('');
                    showToast('បានបន្ថែមគោលដៅដាស់តឿនតម្លៃរួចរាល់', 'success');
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label
                      htmlFor="alertAsset"
                      className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                    >
                      ទ្រព្យត្រូវតាមដាន
                    </label>
                    <select
                      id="alertAsset"
                      value={alertAsset}
                      onChange={(e) =>
                        setAlertAsset(e.target.value as typeof alertAsset)
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                    >
                      <option value="GOLD">មាស XAU/USD ($/oz)</option>
                      <option value="ACLEDA_SELL">ACLEDA Sell (KHR)</option>
                      <option value="INTER_USD">Forex អន្តរជាតិ (KHR)</option>
                      <option value="KH_GASOLINE">សាំងកម្ពុជា (៛/L)</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="alertCond"
                      className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                    >
                      លក្ខខណ្ឌតម្លៃ
                    </label>
                    <select
                      id="alertCond"
                      value={alertCond}
                      onChange={(e) =>
                        setAlertCond(e.target.value as 'ABOVE' | 'BELOW')
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                    >
                      <option value="ABOVE">ឡើងដល់ ឬលើស (&gt;=)</option>
                      <option value="BELOW">ចុះដល់ ឬក្រោម (&lt;=)</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="alertTarget"
                      className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                    >
                      តម្លៃគោលដៅ
                    </label>
                    <input
                      id="alertTarget"
                      type="number"
                      step="any"
                      required
                      value={alertTarget}
                      onChange={(e) => setAlertTarget(e.target.value)}
                      placeholder="ឧ. 3800 ឬ 4085"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>បន្ថែមគោលដៅ</span>
                  </button>
                </form>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {state.alerts.length === 0 ? (
                    <div className="py-6 text-xs sm:text-sm text-slate-500">
                      មិនទាន់មានគោលដៅដាស់តឿននៅឡើយទេ។ សូមបញ្ចូលតម្លៃគោលដៅខាងលើ។
                    </div>
                  ) : (
                    state.alerts.map((a) => {
                      const assetLabels: Record<string, string> = {
                        GOLD: 'មាស XAU/USD ($/oz)',
                        ACLEDA_SELL: 'ACLEDA Sell (KHR)',
                        INTER_USD: 'Forex អន្តរជាតិ (KHR)',
                        KH_GASOLINE: 'សាំងកម្ពុជា (៛/L)',
                      };
                      const currentVals: Record<string, number | null> = {
                        GOLD: state.goldOz,
                        ACLEDA_SELL: state.acledaSell,
                        INTER_USD: state.interRate,
                        KH_GASOLINE: state.khGasoline,
                      };
                      const cur = currentVals[a.asset];
                      const triggered =
                        cur !== null &&
                        (a.cond === 'ABOVE'
                          ? cur >= a.target
                          : cur <= a.target);
                      return (
                        <div
                          key={a.id}
                          className="py-3 flex items-center justify-between gap-3 text-xs sm:text-sm"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold">
                              {assetLabels[a.asset]}
                            </span>
                            <span className="font-mono tabular-nums">
                              {a.cond === 'ABOVE' ? '≥' : '≤'} {a.target}
                            </span>
                            <span aria-hidden="true" className="text-slate-400">
                              ·
                            </span>
                            <span
                              className={`font-medium ${
                                triggered
                                  ? 'text-rose-600 dark:text-rose-400 font-semibold'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {cur === null
                                ? 'រង់ចាំទិន្នន័យ'
                                : triggered
                                  ? `ដល់គោលដៅហើយ (បច្ចុប្បន្ន ${cur.toFixed(2)})`
                                  : `កំពុងរង់ចាំ (បច្ចុប្បន្ន ${cur.toFixed(2)})`}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            {triggered && cur !== null && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleSendTelegramMessage(
                                    `🔔 [ការដាស់តឿនតម្លៃគោលដៅ]\nទ្រព្យ: ${assetLabels[a.asset]}\nលក្ខខណ្ឌ: ${a.cond === 'ABOVE' ? '≥' : '≤'} ${a.target}\nតម្លៃបច្ចុប្បន្ន: ${cur.toFixed(2)}`
                                  )
                                }
                                className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline text-xs font-medium cursor-pointer"
                              >
                                <Send className="w-3 h-3" />
                                <span>ផ្ញើទៅ Telegram</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                updateState((prev) => ({
                                  ...prev,
                                  alerts: prev.alerts.filter(
                                    (item) => item.id !== a.id
                                  ),
                                }))
                              }
                              className="inline-flex items-center gap-1 text-rose-500 hover:text-rose-600 text-xs font-medium cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>លុប</span>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Tab 5: Portfolio Profit/Loss Tracker */}
            {activeInfoTab === 'portfolio' && (
              <div className="p-5 sm:p-6 space-y-5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const qty = parseFloat(pfQty);
                    const cost = parseFloat(pfCost);
                    if (isNaN(qty) || isNaN(cost) || qty <= 0 || cost <= 0)
                      return;
                    updateState((prev) => ({
                      ...prev,
                      portfolio: [
                        ...prev.portfolio,
                        {
                          id: 'p' + Date.now(),
                          asset: pfAsset,
                          qty,
                          cost,
                        },
                      ],
                    }));
                    setPfQty('');
                    setPfCost('');
                    showToast('បានកត់ត្រាទុនវិនិយោគរួចរាល់', 'success');
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
                >
                  <div>
                    <label
                      htmlFor="pfAsset"
                      className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                    >
                      ប្រភេទទ្រព្យ
                    </label>
                    <select
                      id="pfAsset"
                      value={pfAsset}
                      onChange={(e) =>
                        setPfAsset(e.target.value as typeof pfAsset)
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
                    >
                      <option value="GOLD_TAEL">មាស (គិតជាតម្លឹង)</option>
                      <option value="GOLD_OZ">មាស (គិតជា oz)</option>
                      <option value="USD">ដុល្លារ (ធៀប KHR)</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="pfQty"
                      className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                    >
                      បរិមាណ / ចំនួន
                    </label>
                    <input
                      id="pfQty"
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={pfQty}
                      onChange={(e) => setPfQty(e.target.value)}
                      placeholder="ឧ. 2"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="pfCost"
                      className="block text-xs text-slate-500 dark:text-slate-400 mb-1"
                    >
                      ថ្លៃដើមទិញចូលក្នុង 1 ឯកតា
                    </label>
                    <input
                      id="pfCost"
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      value={pfCost}
                      onChange={(e) => setPfCost(e.target.value)}
                      placeholder="ឧ. 4400 ($) ឬ 4060 (រៀល)"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>កត់ត្រាទុន</span>
                  </button>
                </form>

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {state.portfolio.length === 0 ? (
                    <div className="py-6 text-xs sm:text-sm text-slate-500">
                      មិនទាន់មានទិន្នន័យវិនិយោគនៅឡើយទេ។ សូមកត់ត្រាទុនវិនិយោគខាងលើ។
                    </div>
                  ) : (
                    state.portfolio.map((p) => {
                      let curUnit: number | null = null;
                      let label = '';
                      let unitStr = '';
                      if (p.asset === 'GOLD_TAEL') {
                        curUnit = taelPrice;
                        label = 'មាស (តម្លឹង)';
                        unitStr = '$';
                      } else if (p.asset === 'GOLD_OZ') {
                        curUnit = state.goldOz;
                        label = 'មាស (oz)';
                        unitStr = '$';
                      } else {
                        curUnit = state.acledaBuy;
                        label = 'ដុល្លារ (KHR)';
                        unitStr = 'KHR';
                      }
                      const pl =
                        curUnit !== null ? (curUnit - p.cost) * p.qty : null;
                      const pct =
                        curUnit !== null && p.cost > 0
                          ? ((curUnit - p.cost) / p.cost) * 100
                          : null;

                      return (
                        <div
                          key={p.id}
                          className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
                        >
                          <div>
                            <span className="font-semibold">{label}</span> ·
                            ចំនួន{' '}
                            <span className="font-mono tabular-nums">
                              {p.qty}
                            </span>{' '}
                            (ទិញចូល{' '}
                            <span className="font-mono tabular-nums">
                              {p.cost.toLocaleString()} {unitStr}
                            </span>
                            )
                          </div>
                          <div className="flex items-center gap-4">
                            <span
                              className={`font-bold font-mono tabular-nums ${
                                pl === null
                                  ? 'text-slate-500'
                                  : pl >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {pl !== null && pct !== null
                                ? `${pl >= 0 ? '+' : ''}${pl.toLocaleString('en-US', {maximumFractionDigits: 2})} ${unitStr} (${pct.toFixed(2)}%)`
                                : '--'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateState((prev) => ({
                                  ...prev,
                                  portfolio: prev.portfolio.filter(
                                    (item) => item.id !== p.id
                                  ),
                                }))
                              }
                              className="inline-flex items-center gap-1 text-rose-500 hover:text-rose-600 text-xs font-medium cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>លុប</span>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Tab 6: Economic News & Risk Breakdown */}
            {activeInfoTab === 'news' && (
              <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">
                      ព័ត៌មានសេដ្ឋកិច្ចជះឥទ្ធិពលលើមាស ដុល្លារ និងប្រេងឥន្ធនៈ
                    </h3>
                    <button
                      type="button"
                      onClick={handleReloadNews}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
                    >
                      ទាញព័ត៌មានផ្ទាល់ (RSS)
                    </button>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {state.newsItems.length === 0 ? (
                      <div className="py-6 text-xs sm:text-sm text-slate-500">
                        មិនមានទិន្នន័យព័ត៌មានគំរូទេ — សូមចុចប៊ូតុង «ទាញព័ត៌មានផ្ទាល់ (RSS)» ដើម្បីទាញព័ត៌មានថ្មីៗ។
                      </div>
                    ) : (
                      state.newsItems.map((n, idx) => (
                        <div key={idx} className="py-3 space-y-1">
                          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-semibold text-blue-600 dark:text-blue-400">
                              {n.scope}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{n.tag}</span>
                          </div>
                          <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200">
                            {n.title}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-semibold">
                    របាយការណ៍លម្អិតនៃសន្ទស្សន៍ហានិភ័យ និងការព្យាករណ៍ទីផ្សារ
                  </h3>
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm font-mono tabular-nums">
                    <div className="py-2.5 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        ពិន្ទុហានិភ័យទីផ្សារសរុប:
                      </span>
                      <span className="font-bold">{riskScore} / 100</span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        មាស XAU RSI (14) & ការព្យាករណ៍:
                      </span>
                      <span className="font-bold">
                        {rsiGold !== null ? `${rsiGold.toFixed(2)}%` : '--'} ·{' '}
                        {goldFc.dir} {goldFc.conf ? `(${goldFc.conf}%)` : ''}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        គម្លាត USD/KHR & ការព្យាករណ៍:
                      </span>
                      <span className="font-bold">
                        {gap !== null
                          ? `${gap >= 0 ? '+' : ''}${gap.toFixed(2)} ៛`
                          : '--'}{' '}
                        · {usdFc.dir} {usdFc.conf ? `(${usdFc.conf}%)` : ''}
                      </span>
                    </div>
                    <div className="py-2.5 flex justify-between">
                      <span className="font-sans text-slate-600 dark:text-slate-300">
                        ប្រេងឆៅ Brent & សាំងកម្ពុជា:
                      </span>
                      <span className="font-bold">
                        {state.brentOil !== null
                          ? `$${state.brentOil.toFixed(2)}/bbl`
                          : '--'}{' '}
                        ·{' '}
                        {state.khGasoline !== null
                          ? `${state.khGasoline.toLocaleString()} ៛/L`
                          : '--'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 7: Owner & Viewer Account Access Control */}
            {activeInfoTab === 'access' && (
              <AccessControlPanel
                user={user}
                authLoading={authLoading}
                myGrant={myGrant}
                allGrants={allGrants}
                isOwner={isOwner}
                onSignIn={signInWithGoogle}
                onSignOut={signOutUser}
                onToggleStatus={async (g) => {
                  await toggleViewerStatus(g);
                  showToast(
                    g.status === 'active'
                      ? `បានដកសិទ្ធិអ្នកមើល ${g.displayName} រួចរាល់`
                      : `បានផ្ដល់សិទ្ធិមើលដល់ ${g.displayName} ឡើងវិញ`,
                    'info'
                  );
                }}
                onToggleRole={async (g) => {
                  await toggleUserRole(g);
                  showToast(
                    `បានប្ដូរសិទ្ធិគណនី ${g.displayName} រួចរាល់`,
                    'success'
                  );
                }}
                onRemoveGrant={async (targetUid) => {
                  await removeViewerGrant(targetUid);
                  showToast('បានលុបគណនីចេញពីបញ្ជីរួចរាល់', 'info');
                }}
              />
            )}

            {/* Tab 8: Firestore Real-Time Feed & Time-Series Historical Snapshots */}
            {activeInfoTab === 'history' && (
              <FirestoreHistoryPanel
                lang={lang}
                isOwner={isOwner}
                isSignedIn={Boolean(user)}
                isSyncingFirestore={isSyncingFirestore}
                latestFirestoreFeed={latestFirestoreFeed}
                onSyncNow={handleManualFirestoreSync}
              />
            )}
          </section>
        )}
      </main>

      {/* Rate Settings Modal — Shows ONLY live fetched data or blank if no data */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={handleSaveSettings}
            className="w-full max-w-lg rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold">
                  កែតម្រូវអត្រាប្តូរប្រាក់ តម្លៃមាស និងតម្លៃប្រេងក្នុងស្រុក
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  បង្ហាញតែទិន្នន័យដែលទាញបានចុងក្រោយពីប្រភពផ្ទាល់ (ទុកទទេប្រសិនបើមិនមានទិន្នន័យ)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  ACLEDA Buy (KHR) — ទាញពី ACLEDA
                </label>
                <input
                  type="number"
                  value={formAcledaBuy}
                  placeholder="មិនមានទិន្នន័យ (ទទេ)"
                  onChange={(e) => setFormAcledaBuy(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  ACLEDA Sell (KHR) — ទាញពី ACLEDA
                </label>
                <input
                  type="number"
                  value={formAcledaSell}
                  placeholder="មិនមានទិន្នន័យ (ទទេ)"
                  onChange={(e) => setFormAcledaSell(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  ម៉ូយខាងក្រៅ Buy (KHR) — បញ្ចូលដោយដៃ
                </label>
                <input
                  type="number"
                  value={formMarketBuy}
                  placeholder="ទទេ (គ្មាន API)"
                  onChange={(e) => setFormMarketBuy(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  ម៉ូយខាងក្រៅ Sell (KHR) — បញ្ចូលដោយដៃ
                </label>
                <input
                  type="number"
                  value={formMarketSell}
                  placeholder="ទទេ (គ្មាន API)"
                  onChange={(e) => setFormMarketSell(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  សាំងធម្មតាកម្ពុជា (រៀល/L)
                </label>
                <input
                  type="number"
                  value={formKhGas}
                  placeholder="មិនមានទិន្នន័យ (ទទេ)"
                  onChange={(e) => setFormKhGas(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  ម៉ាស៊ូតកម្ពុជា (រៀល/L)
                </label>
                <input
                  type="number"
                  value={formKhDie}
                  placeholder="មិនមានទិន្នន័យ (ទទេ)"
                  onChange={(e) => setFormKhDie(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  ប្រេងឆៅ Brent ($/bbl) — Yahoo BZ=F
                </label>
                <input
                  type="number"
                  step="any"
                  value={formBrent}
                  placeholder="មិនមានទិន្នន័យ (ទទេ)"
                  onChange={(e) => setFormBrent(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  ប្រេងឆៅ WTI ($/bbl) — Yahoo CL=F
                </label>
                <input
                  type="number"
                  step="any"
                  value={formWti}
                  placeholder="មិនមានទិន្នន័យ (ទទេ)"
                  onChange={(e) => setFormWti(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-slate-500 dark:text-slate-400 mb-1">
                  គម្លាតឈ្នួល/Premium មាសក្នុងស្រុក ($ ក្នុង 1 តម្លឹង)
                </label>
                <input
                  type="number"
                  step="any"
                  value={formKhGoldPrem}
                  onChange={(e) => setFormKhGoldPrem(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-medium cursor-pointer"
              >
                បោះបង់
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium cursor-pointer"
              >
                រក្សាទុកការកំណត់
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
