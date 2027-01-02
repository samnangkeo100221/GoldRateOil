'use client';

import React, {useState, useEffect, useCallback, useRef} from 'react';
import {motion} from 'motion/react';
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
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Newspaper,
  Volume2,
  VolumeX,
  BellRing,
  CalendarClock,
} from 'lucide-react';
import {
  useMarketAccess,
  AccessControlPanel,
  SharedMarketOverride,
} from '@/components/AccessControlPanel';
import AdminAuthGuard from '@/components/AdminAuthGuard';
import FirestoreHistoryPanel from '@/components/FirestoreHistoryPanel';
import AssetPriceHistoryPanel from '@/components/AssetPriceHistoryPanel';
import {
  PWAInstallButton,
  OfflineIndicator,
} from '@/components/PWAInstallButton';
import {
  MarketFeedCurrentDoc,
  syncMarketDataToFirestore,
  subscribeToCurrentMarketFeed,
} from '@/lib/market-firestore';
import {
  playMarketRingtone,
  stopMarketSpeech,
  unlockAudioContext,
  MarketSpeechAsset,
} from '@/lib/sound-alert';
import MarketChart, {
  ChartLineSeries,
  HorizontalLevel,
  ShadedZone,
} from '@/components/MarketChart';
import {
  AiRiskBanner,
  ForexDxyMultiConverterSection,
  FuelCambodiaAndAiForecastSection,
  RiskAndNewsCenterPanel,
} from '@/components/UnifiedCenterPanels';
import AiForecastStudio from '@/components/AiForecastStudio';
import IctFvgAutoSignalPanel from '@/components/IctFvgAutoSignalPanel';
import IctTechnicalInsightsSection from '@/components/IctTechnicalInsightsSection';
import HistoricalPriceChart from '@/components/HistoricalPriceChart';
import GoldTrendChart from '@/components/GoldTrendChart';
import GoldForexChart from '@/components/GoldForexChart';
import MacroNewsTicker from '@/components/MacroNewsTicker';
import LivePriceTickerBar from '@/components/LivePriceTickerBar';
import TelegramServerAutoCard from '@/components/TelegramServerAutoCard';
import TelegramEasySetupCard, {
  TelegramServerStatus,
} from '@/components/TelegramEasySetupCard';
import TelegramCardPreview from '@/components/TelegramCardPreview';
import {doc, getDoc, setDoc, serverTimestamp} from 'firebase/firestore';
import {db} from '@/lib/firebase';
import {
  buildTelegramReportV10,
  buildTelegramReportV10Markdown,
  buildTelegramTargetAlertCards,
  buildTelegramTestAlertCards,
  TelegramAssetKey,
  TelegramReportInput,
} from '@/lib/telegram-report';
import {
  MarketState,
  DEFAULT_MARKET_STATE,
  EconomicCalendarEvent,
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
  detectPDHPDLAndEqualLevels,
  detectKillzone,
  forecastSeries,
  generateIctFvgSignal,
  isCambodiaHolidayOrWeekend,
  getCambodiaEconomicCalendar,
  OHLCPoint,
} from '@/lib/indicators';

const STORAGE_KEY = 'market_dashboard_live_only_v12';

interface ToastMessage {
  id: number;
  text: string;
  type: 'info' | 'success' | 'warn';
}

interface MarketSessionComputed {
  ictClock: string;
  ictDayName: string;
  intlTitle: string;
  intlStatus: 'OPEN' | 'BREAK' | 'CLOSED';
  intlBadgeText: string;
  activeSessionLabel: string;
  scheduleSummary: string;
  breakSummary: string;
  primaryCountdownLabel: string;
  primaryCountdownStr: string;
  reopenCountdownLabel: string;
  reopenCountdownStr: string;
  reopenAtText: string;
  progressPct: number;
  localTitle: string;
  localStatus: 'OPEN' | 'CLOSED';
  localBadgeText: string;
  localScheduleText: string;
  localCountdownLabel: string;
  localCountdownStr: string;
}

function formatFullDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatCountdownTimer(totalSeconds: number, lang: 'km' | 'en'): string {
  const safeSec = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safeSec / 86400);
  const hours = Math.floor((safeSec % 86400) / 3600);
  const minutes = Math.floor((safeSec % 3600) / 60);
  const seconds = safeSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return lang === 'en'
      ? `${days}d ${pad(hours)}h : ${pad(minutes)}m : ${pad(seconds)}s`
      : `${days}ថ្ងៃ ${pad(hours)}ម៉ : ${pad(minutes)}នា : ${pad(seconds)}វិ`;
  }
  return lang === 'en'
    ? `${pad(hours)}h : ${pad(minutes)}m : ${pad(seconds)}s`
    : `${pad(hours)}ម៉ : ${pad(minutes)}នា : ${pad(seconds)}វិ`;
}

function isAssetMarketOpen(
  page: 'forex' | 'gold' | 'fuel',
  nowMs: number
): boolean {
  const effectiveNow = nowMs > 0 ? nowMs : Date.now();
  const ictDate = new Date(effectiveNow + 7 * 3600 * 1000);
  const ictDay = ictDate.getUTCDay(); // 0 = Sun .. 6 = Sat
  const ictHour = ictDate.getUTCHours();
  const ictMin = ictDate.getUTCMinutes();
  const ictSec = ictDate.getUTCSeconds();
  const secOfDay = ictHour * 3600 + ictMin * 60 + ictSec;
  const secOfWeek = ictDay * 86400 + secOfDay;

  const weekCloseSec = 6 * 86400 + 4 * 3600; // Sat 04:00 ICT
  if (page === 'forex') {
    const weekOpenSec = 1 * 86400 + 4 * 3600; // Mon 04:00 ICT
    const isWeekendClosed =
      secOfWeek < weekOpenSec || secOfWeek >= weekCloseSec;
    const isDailyRollover =
      !isWeekendClosed && ictDay >= 2 && ictDay <= 5 && ictHour === 4;
    return !isWeekendClosed && !isDailyRollover;
  }

  // Gold & Fuel: Mon 05:00 ICT -> Sat 04:00 ICT, daily break Tue–Fri 04:00–05:00 ICT
  const weekOpenSec = 1 * 86400 + 5 * 3600;
  const isWeekendClosed = secOfWeek < weekOpenSec || secOfWeek >= weekCloseSec;
  const isDailyBreak =
    !isWeekendClosed && ictDay >= 2 && ictDay <= 5 && ictHour === 4;
  return !isWeekendClosed && !isDailyBreak;
}

function computeAssetMarketSession(
  page: 'forex' | 'gold' | 'fuel',
  nowMs: number,
  lang: 'km' | 'en'
): MarketSessionComputed {
  const t = (km: string, en: string) => (lang === 'en' ? en : km);
  // Shift epoch by +7 hours to inspect exact Cambodia time (ICT / UTC+7) using UTC getters
  const ictDate = new Date(nowMs + 7 * 3600 * 1000);
  const ictDay = ictDate.getUTCDay(); // 0 = Sun .. 6 = Sat
  const ictHour = ictDate.getUTCHours();
  const ictMin = ictDate.getUTCMinutes();
  const ictSec = ictDate.getUTCSeconds();
  const secOfDay = ictHour * 3600 + ictMin * 60 + ictSec;
  const secOfWeek = ictDay * 86400 + secOfDay;

  const pad = (n: number) => String(n).padStart(2, '0');
  const ictClock = `${pad(ictHour)}:${pad(ictMin)}:${pad(ictSec)} ICT (UTC+7)`;
  const kmDays = [
    'ថ្ងៃអាទិត្យ',
    'ថ្ងៃចន្ទ',
    'ថ្ងៃអង្គារ',
    'ថ្ងៃពុធ',
    'ថ្ងៃព្រហស្បតិ៍',
    'ថ្ងៃសុក្រ',
    'ថ្ងៃសៅរ៍',
  ];
  const enDays = [
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ];
  const ictDayName = lang === 'en' ? enDays[ictDay] : kmDays[ictDay];

  // Determine current global trading session window in Cambodia time
  let globalWindow = '';
  if (ictHour >= 4 && ictHour < 7) {
    globalWindow = t(
      'វគ្គស៊ីដនី (Sydney Session · 04:00–07:00)',
      'Sydney Session (04:00–07:00 ICT)'
    );
  } else if (ictHour >= 7 && ictHour < 14) {
    globalWindow = t(
      'វគ្គអាស៊ី (Tokyo / Singapore · 07:00–14:00)',
      'Asian Session (Tokyo/SG 07:00–14:00 ICT)'
    );
  } else if (ictHour >= 14 && ictHour < 19) {
    globalWindow = t(
      'វគ្គអឺរ៉ុប (London Session · 14:00–19:00)',
      'London Session (14:00–19:00 ICT)'
    );
  } else if (ictHour >= 19 && ictHour <= 23) {
    globalWindow = t(
      'វគ្គត្រួតគ្នា London–New York (19:00–00:00 · សកម្មបំផុត)',
      'London–NY Overlap (19:00–00:00 ICT · Peak Liquidity)'
    );
  } else {
    globalWindow = t(
      'វគ្គអាមេរិក (New York Session · 00:00–04:00)',
      'New York Late Session (00:00–04:00 ICT)'
    );
  }

  if (page === 'forex') {
    // Forex 24/5: Opens Monday 04:00 ICT (100800) to Saturday 04:00 ICT (532800)
    const weekOpenSec = 1 * 86400 + 4 * 3600; // 100800
    const weekCloseSec = 6 * 86400 + 4 * 3600; // 532800
    const isWeekendClosed =
      secOfWeek < weekOpenSec || secOfWeek >= weekCloseSec;
    const isDailyRollover =
      !isWeekendClosed && ictDay >= 2 && ictDay <= 5 && ictHour === 4;

    let intlStatus: 'OPEN' | 'BREAK' | 'CLOSED' = 'OPEN';
    let intlBadgeText = t(
      'កំពុងបើកដំណើរការ (MARKET OPEN 24/5)',
      'MARKET OPEN (24/5)'
    );
    let activeSessionLabel = globalWindow;
    let primaryCountdownLabel = t(
      'រាប់ថយក្រោយដល់ម៉ោងបិទផ្សារចុងសប្ដាហ៍៖',
      'Weekend Close In:'
    );
    let primarySec = 0;
    let reopenCountdownLabel = t(
      'រាប់ថយក្រោយប្ដូរវគ្គប្រចាំថ្ងៃ (04:00 ព្រឹក)៖',
      'Next Daily Rollover (04:00 AM):'
    );
    let reopenSec = 0;
    let reopenAtText = t(
      'បើកបន្តឥតឈប់រហូតដល់ថ្ងៃសៅរ៍ ម៉ោង 04:00 ព្រឹក',
      'Continuous 24/5 trading until Sat 04:00 AM ICT'
    );
    let progressPct = 0;

    if (isWeekendClosed) {
      intlStatus = 'CLOSED';
      intlBadgeText = t(
        'បិទឈប់សម្រាកចុងសប្ដាហ៍ (WEEKEND CLOSED)',
        'WEEKEND CLOSED'
      );
      activeSessionLabel = t(
        'ផ្សារប្ដូរប្រាក់អន្តរជាតិសម្រាកចុងសប្ដាហ៍ (សៅរ៍ 04:00 – ចន្ទ 04:00)',
        'Global Forex Closed for Weekend (Sat 04:00 – Mon 04:00 ICT)'
      );
      const secUntilOpen =
        secOfWeek >= weekCloseSec
          ? 604800 - secOfWeek + weekOpenSec
          : weekOpenSec - secOfWeek;
      primaryCountdownLabel = t(
        'រាប់ថយក្រោយផ្សារនឹងបើកវិញ៖',
        'Market Reopens In:'
      );
      primarySec = secUntilOpen;
      reopenCountdownLabel = t(
        'រយៈពេលនៅសល់មុនផ្សារបើកវគ្គស៊ីដនី៖',
        'Sydney Open Countdown:'
      );
      reopenSec = secUntilOpen;
      reopenAtText = t(
        'បើកដំណើរការវិញ៖ ថ្ងៃចន្ទ ម៉ោង 04:00 ព្រឹក (ម៉ោងកម្ពុជា)',
        'Reopens: Monday 04:00 AM ICT'
      );
      const totalWeekendSec = 48 * 3600;
      progressPct = Math.min(
        100,
        Math.max(0, ((totalWeekendSec - secUntilOpen) / totalWeekendSec) * 100)
      );
    } else {
      const secUntilWeekClose = weekCloseSec - secOfWeek;
      const secUntilNext04 =
        secOfDay < 14400 ? 14400 - secOfDay : 86400 - secOfDay + 14400;
      if (isDailyRollover) {
        intlStatus = 'BREAK';
        intlBadgeText = t(
          'ម៉ោងប្ដូរថ្ងៃធនាគារ (NY Close / Rollover 04:00–05:00)',
          'Daily Bank Rollover (04:00–05:00 ICT)'
        );
        const secTo05 = 18000 - secOfDay;
        primaryCountdownLabel = t(
          'រាប់ថយក្រោយផ្សារពេញលេញបើកវិញ (05:00 ព្រឹក)៖',
          'Full Liquidity Reopens In:'
        );
        primarySec = secTo05;
        reopenCountdownLabel = t(
          'រាប់ថយក្រោយដល់បិទចុងសប្ដាហ៍៖',
          'Weekend Close In:'
        );
        reopenSec = secUntilWeekClose;
        reopenAtText = t(
          'បញ្ចប់ម៉ោង Rollover នៅម៉ោង 05:00 ព្រឹកថ្ងៃនេះ',
          'Rollover ends at 05:00 AM ICT today'
        );
        progressPct = ((3600 - secTo05) / 3600) * 100;
      } else {
        primarySec = secUntilWeekClose;
        reopenSec = secUntilNext04;
        const totalWeekOpenSec = 5 * 86400;
        progressPct = Math.min(
          100,
          Math.max(
            0,
            ((secOfWeek - weekOpenSec) / totalWeekOpenSec) * 100
          )
        );
      }
    }

    // Local Cambodia: ACLEDA Bank Counter (Mon–Fri 08:00–16:00 ICT)
    const isWeekday = ictDay >= 1 && ictDay <= 5;
    const isBankCounterOpen =
      isWeekday && secOfDay >= 8 * 3600 && secOfDay < 16 * 3600;
    let localCountdownSec = 0;
    if (isBankCounterOpen) {
      localCountdownSec = 16 * 3600 - secOfDay;
    } else {
      // Calculate seconds until next Mon–Fri 08:00 ICT
      let daysAhead = 0;
      if (isWeekday && secOfDay < 8 * 3600) {
        daysAhead = 0;
      } else if (ictDay === 5 && secOfDay >= 16 * 3600) {
        daysAhead = 3; // Fri evening -> Mon
      } else if (ictDay === 6) {
        daysAhead = 2; // Sat -> Mon
      } else if (ictDay === 0) {
        daysAhead = 1; // Sun -> Mon
      } else {
        daysAhead = 1; // Mon-Thu evening -> next morning
      }
      localCountdownSec = daysAhead * 86400 + 8 * 3600 - secOfDay;
    }

    return {
      ictClock,
      ictDayName,
      intlTitle: t(
        'ទីផ្សារប្ដូរប្រាក់អន្តរជាតិ (Global Forex USD/KHR)',
        'Global Forex Market (USD/KHR)'
      ),
      intlStatus,
      intlBadgeText,
      activeSessionLabel,
      scheduleSummary: t(
        'បើក៖ ចន្ទ 04:00 ព្រឹក – សៅរ៍ 04:00 ព្រឹក (24/5)',
        'Open: Mon 04:00 AM – Sat 04:00 AM ICT (24/5)'
      ),
      breakSummary: t(
        'ប្ដូរវគ្គប្រចាំថ្ងៃ៖ 04:00–05:00 ព្រឹក · ឈប់សម្រាក៖ សៅរ៍–អាទិត្យ',
        'Rollover: 04:00–05:00 AM · Closed: Weekend'
      ),
      primaryCountdownLabel,
      primaryCountdownStr: formatCountdownTimer(primarySec, lang),
      reopenCountdownLabel,
      reopenCountdownStr: formatCountdownTimer(reopenSec, lang),
      reopenAtText,
      progressPct,
      localTitle: t(
        'បញ្ជរធនាគារ អេស៊ីលីដា & ផ្សារប្ដូរប្រាក់ក្នុងស្រុក',
        'ACLEDA Bank Counter & Local Exchange'
      ),
      localStatus: isBankCounterOpen ? 'OPEN' : 'CLOSED',
      localBadgeText: isBankCounterOpen
        ? t('បញ្ជរកំពុងបើក (OPEN)', 'COUNTER OPEN')
        : t('បញ្ជរសម្រាក (អេបបើក 24/7)', 'COUNTER CLOSED (App 24/7)'),
      localScheduleText: t(
        'ម៉ោងធ្វើការបញ្ជរ៖ ចន្ទ–សុក្រ 08:00 ព្រឹក – 04:00 រសៀល',
        'Counter Hours: Mon–Fri 08:00 AM – 04:00 PM ICT'
      ),
      localCountdownLabel: isBankCounterOpen
        ? t('រាប់ថយក្រោយដល់ម៉ោងបិទបញ្ជរ៖', 'Counter Closes In:')
        : t('រាប់ថយក្រោយបញ្ជរធនាគារបើកវិញ៖', 'Counter Reopens In:'),
      localCountdownStr: formatCountdownTimer(localCountdownSec, lang),
    };
  }

  // Shared international schedule for Spot Gold (XAU/USD, COMEX) and Crude Oil (ICE Brent / NYMEX WTI):
  // Weekly Open: Monday 05:00 ICT (104400) to Saturday 04:00 ICT (532800)
  // Daily 1-Hour Maintenance Break: Tue–Fri 04:00–05:00 ICT (ictDay 2..5, ictHour === 4)
  const weekOpenSec = 1 * 86400 + 5 * 3600; // 104400 (Mon 05:00 ICT)
  const weekCloseSec = 6 * 86400 + 4 * 3600; // 532800 (Sat 04:00 ICT)
  const isWeekendClosed = secOfWeek < weekOpenSec || secOfWeek >= weekCloseSec;
  const isDailyBreak =
    !isWeekendClosed && ictDay >= 2 && ictDay <= 5 && ictHour === 4;

  let intlStatus: 'OPEN' | 'BREAK' | 'CLOSED' = 'OPEN';
  let intlBadgeText = t(
    'កំពុងបើកដំណើរការ (MARKET OPEN)',
    'MARKET OPEN'
  );
  let activeSessionLabel = globalWindow;
  let primaryCountdownLabel = '';
  let primarySec = 0;
  let reopenCountdownLabel = '';
  let reopenSec = 0;
  let reopenAtText = '';
  let progressPct = 0;

  if (isWeekendClosed) {
    intlStatus = 'CLOSED';
    intlBadgeText = t(
      'បិទឈប់សម្រាកចុងសប្ដាហ៍ (WEEKEND CLOSED)',
      'WEEKEND CLOSED'
    );
    activeSessionLabel = t(
      'ផ្សារអន្តរជាតិបិទឈប់សម្រាកចុងសប្ដាហ៍ (សៅរ៍ 04:00 – ចន្ទ 05:00)',
      'International Market Closed for Weekend (Sat 04:00 – Mon 05:00 ICT)'
    );
    const secUntilOpen =
      secOfWeek >= weekCloseSec
        ? 604800 - secOfWeek + weekOpenSec
        : weekOpenSec - secOfWeek;
    primaryCountdownLabel = t(
      'រាប់ថយក្រោយផ្សារនឹងបើកវិញ៖',
      'Market Reopens In:'
    );
    primarySec = secUntilOpen;
    reopenCountdownLabel = t(
      'រាប់ថយក្រោយបើកវគ្គអាស៊ី (ថ្ងៃចន្ទ 05:00 ព្រឹក)៖',
      'Monday 05:00 AM Reopen:'
    );
    reopenSec = secUntilOpen;
    reopenAtText = t(
      'បើកដំណើរការវិញ៖ ថ្ងៃចន្ទ ម៉ោង 05:00 ព្រឹក (ម៉ោងកម្ពុជា)',
      'Reopens: Monday 05:00 AM ICT'
    );
    const totalWeekendSec = 49 * 3600;
    progressPct = Math.min(
      100,
      Math.max(0, ((totalWeekendSec - secUntilOpen) / totalWeekendSec) * 100)
    );
  } else if (isDailyBreak) {
    intlStatus = 'BREAK';
    intlBadgeText = t(
      'បិទសម្រាកប្រចាំថ្ងៃ ១ ម៉ោង (DAILY BREAK 04:00–05:00)',
      'DAILY 1H MAINTENANCE BREAK'
    );
    activeSessionLabel = t(
      'ផ្អាកសម្រាកប្រចាំថ្ងៃ ៦០ នាទី (ចន្លោះម៉ោង 04:00 – 05:00 ព្រឹក)',
      'Daily 60-min Maintenance Break (04:00 – 05:00 AM ICT)'
    );
    const secUntilReopen = 5 * 3600 - secOfDay;
    primaryCountdownLabel = t(
      'រាប់ថយក្រោយផ្សារនឹងបើកវិញ៖',
      'Market Reopens In:'
    );
    primarySec = secUntilReopen;
    reopenCountdownLabel = t(
      'ផ្សារបើកដំណើរការវិញនៅម៉ោង 05:00 ព្រឹកក្នុងរយៈពេល៖',
      'Reopens at 05:00 AM In:'
    );
    reopenSec = secUntilReopen;
    reopenAtText = t(
      'បើកដំណើរការវិញ៖ ថ្ងៃនេះ ម៉ោង 05:00 ព្រឹក (ម៉ោងកម្ពុជា)',
      'Reopens: Today at 05:00 AM ICT'
    );
    progressPct = Math.min(
      100,
      Math.max(0, ((3600 - secUntilReopen) / 3600) * 100)
    );
  } else {
    // Market is OPEN (between 05:00 ICT and next day's 04:00 ICT)
    const secUntilNext04 =
      secOfDay < 14400 ? 14400 - secOfDay : 86400 - secOfDay + 14400;
    const isFridaySessionClosingForWeekend =
      (ictDay === 5 && ictHour >= 5) || (ictDay === 6 && ictHour < 4);

    primaryCountdownLabel = isFridaySessionClosingForWeekend
      ? t('រាប់ថយក្រោយដល់ម៉ោងបិទផ្សារចុងសប្ដាហ៍ (04:00 ព្រឹក)៖', 'Weekend Close In:')
      : t('រាប់ថយក្រោយដល់ម៉ោងបិទសម្រាកប្រចាំថ្ងៃ (04:00 ព្រឹក)៖', 'Daily Break In:');
    primarySec = secUntilNext04;

    // Countdown until the market reopens AFTER that upcoming break/weekend
    const secUntilNextReopen = isFridaySessionClosingForWeekend
      ? secUntilNext04 + 49 * 3600
      : secUntilNext04 + 3600;
    reopenCountdownLabel = isFridaySessionClosingForWeekend
      ? t('រាប់ថយក្រោយផ្សារបើកវិញថ្ងៃចន្ទ (05:00 ព្រឹក)៖', 'Mon 05:00 AM Reopen In:')
      : t('រាប់ថយក្រោយផ្សារបើកវគ្គថ្មីវិញ (05:00 ព្រឹក)៖', 'Next Session Reopens In:');
    reopenSec = secUntilNextReopen;
    reopenAtText = isFridaySessionClosingForWeekend
      ? t(
          'បិទចុងសប្ដាហ៍នៅម៉ោង 04:00 ព្រឹកថ្ងៃសៅរ៍ និងបើកវិញថ្ងៃចន្ទ 05:00 ព្រឹក',
          'Closes Sat 04:00 AM & reopens Mon 05:00 AM ICT'
        )
      : t(
          'សម្រាកប្រចាំថ្ងៃ 04:00–05:00 ព្រឹក រួចបើកដំណើរការវិញភ្លាមនៅម៉ោង 05:00 ព្រឹក',
          'Daily break 04:00–05:00 AM, reopens immediately at 05:00 AM ICT'
        );
    const totalDailyOpenSec = 23 * 3600;
    const elapsedDailySec = totalDailyOpenSec - secUntilNext04;
    progressPct = Math.min(
      100,
      Math.max(0, (elapsedDailySec / totalDailyOpenSec) * 100)
    );
  }

  if (page === 'gold') {
    // Local Cambodia Gold Shops: Daily 07:30 AM – 05:30 PM ICT (27000 .. 63000)
    const openSec = 7 * 3600 + 30 * 60; // 07:30
    const closeSec = 17 * 3600 + 30 * 60; // 17:30
    const isShopOpen = secOfDay >= openSec && secOfDay < closeSec;
    const localSec = isShopOpen
      ? closeSec - secOfDay
      : secOfDay < openSec
        ? openSec - secOfDay
        : 86400 - secOfDay + openSec;

    return {
      ictClock,
      ictDayName,
      intlTitle: t(
        'ទីផ្សារមាសអន្តរជាតិ (Spot Gold XAU/USD & COMEX)',
        'International Spot Gold (XAU/USD & COMEX)'
      ),
      intlStatus,
      intlBadgeText,
      activeSessionLabel,
      scheduleSummary: t(
        'បើក៖ ចន្ទ 05:00 ព្រឹក – សៅរ៍ 04:00 ព្រឹក (23ម៉ោង/ថ្ងៃ)',
        'Open: Mon 05:00 AM – Sat 04:00 AM ICT (23h/day)'
      ),
      breakSummary: t(
        'សម្រាកប្រចាំថ្ងៃ៖ 04:00–05:00 ព្រឹក (១ ម៉ោង) · បិទចុងសប្ដាហ៍៖ សៅរ៍–អាទិត្យ',
        'Daily Break: 04:00–05:00 AM (1h) · Closed: Weekend'
      ),
      primaryCountdownLabel,
      primaryCountdownStr: formatCountdownTimer(primarySec, lang),
      reopenCountdownLabel,
      reopenCountdownStr: formatCountdownTimer(reopenSec, lang),
      reopenAtText,
      progressPct,
      localTitle: t(
        'ហាងមាសក្នុងស្រុកកម្ពុជា (តម្លៃតម្លឹង និងជី)',
        'Cambodia Local Gold Shops (Tael & Chi)'
      ),
      localStatus: isShopOpen ? 'OPEN' : 'CLOSED',
      localBadgeText: isShopOpen
        ? t('ហាងមាសកំពុងបើក (OPEN)', 'SHOPS OPEN')
        : t('ហាងមាសបិទសម្រាកពេលយប់ (CLOSED)', 'SHOPS CLOSED'),
      localScheduleText: t(
        'ម៉ោងបើកហាងមាសក្នុងស្រុក៖ រៀងរាល់ថ្ងៃ 07:30 ព្រឹក – 05:30 ល្ងាច',
        'Local Gold Shop Hours: Daily 07:30 AM – 05:30 PM ICT'
      ),
      localCountdownLabel: isShopOpen
        ? t('រាប់ថយក្រោយដល់ម៉ោងបិទហាងមាស៖', 'Local Shops Close In:')
        : t('រាប់ថយក្រោយហាងមាសក្នុងស្រុកបើកវិញ៖', 'Local Shops Reopen In:'),
      localCountdownStr: formatCountdownTimer(localSec, lang),
    };
  }

  // Fuel page: Local Cambodia retail stations open 24/7; Ministry of Commerce updates official prices on 1st, 11th, 21st of each month
  const ictYear = ictDate.getUTCFullYear();
  const ictMonth = ictDate.getUTCMonth();
  const ictDayOfMonth = ictDate.getUTCDate();
  let nextReleaseUtcMs = 0;
  if (ictDayOfMonth < 11) {
    nextReleaseUtcMs = Date.UTC(ictYear, ictMonth, 11, 0, 0, 0) - 7 * 3600 * 1000;
  } else if (ictDayOfMonth < 21) {
    nextReleaseUtcMs = Date.UTC(ictYear, ictMonth, 21, 0, 0, 0) - 7 * 3600 * 1000;
  } else {
    nextReleaseUtcMs =
      Date.UTC(ictYear, ictMonth + 1, 1, 0, 0, 0) - 7 * 3600 * 1000;
  }
  const secUntilMoCUpdate = Math.max(
    0,
    Math.floor((nextReleaseUtcMs - nowMs) / 1000)
  );

  return {
    ictClock,
    ictDayName,
    intlTitle: t(
      'ទីផ្សារប្រេងឆៅអន្តរជាតិ (ICE Brent & NYMEX WTI Futures)',
      'International Crude Oil (ICE Brent & NYMEX WTI)'
    ),
    intlStatus,
    intlBadgeText,
    activeSessionLabel,
    scheduleSummary: t(
      'បើក៖ ចន្ទ 05:00 ព្រឹក – សៅរ៍ 04:00 ព្រឹក (23ម៉ោង/ថ្ងៃ)',
      'Open: Mon 05:00 AM – Sat 04:00 AM ICT (23h/day)'
    ),
    breakSummary: t(
      'សម្រាកប្រចាំថ្ងៃ៖ 04:00–05:00 ព្រឹក (១ ម៉ោង) · បិទចុងសប្ដាហ៍៖ សៅរ៍–អាទិត្យ',
      'Daily Break: 04:00–05:00 AM (1h) · Closed: Weekend'
    ),
    primaryCountdownLabel,
    primaryCountdownStr: formatCountdownTimer(primarySec, lang),
    reopenCountdownLabel,
    reopenCountdownStr: formatCountdownTimer(reopenSec, lang),
    reopenAtText,
    progressPct,
    localTitle: t(
      'ស្ថានីយប្រេងឥន្ធនៈកម្ពុជា & ប្រកាសក្រសួងពាណិជ្ជកម្ម',
      'Cambodia Fuel Stations & Ministry of Commerce Cycle'
    ),
    localStatus: 'OPEN',
    localBadgeText: t('ស្ថានីយបើកលក់ 24/7 (OPEN)', 'STATIONS OPEN 24/7'),
    localScheduleText: t(
      'ក្រសួងពាណិជ្ជកម្មកំណត់តម្លៃថ្មីរៀងរាល់ ១០ ថ្ងៃម្ដង (ថ្ងៃទី ១, ១១, និង ២១)',
      'MoC Retail Price Cycle: Updated every 10 days (1st, 11th, 21st)'
    ),
    localCountdownLabel: t(
      'រាប់ថយក្រោយដល់ថ្ងៃប្រកាសតម្លៃប្រេងថ្មីរបស់ក្រសួង៖',
      'Next MoC Official Price Update In:'
    ),
    localCountdownStr: formatCountdownTimer(secUntilMoCUpdate, lang),
  };
}

export default function MarketDashboard() {
  const [state, setState] = useState<MarketState>(DEFAULT_MARKET_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const [isDark, setIsDark] = useState(true);
  const [refreshingAsset, setRefreshingAsset] = useState<{
    forex: boolean;
    gold: boolean;
    fuel: boolean;
  }>({forex: false, gold: false, fuel: false});
  const [lastCheckedAt, setLastCheckedAt] = useState<{
    forex: string;
    gold: string;
    fuel: string;
  }>({forex: '--:--:--', gold: '--:--:--', fuel: '--:--:--'});
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [assetCountdown, setAssetCountdown] = useState<{
    forex: number;
    gold: number;
    fuel: number;
  }>({forex: 45, gold: 20, fuel: 60});
  const countdownRef = useRef<{forex: number; gold: number; fuel: number}>({
    forex: 45,
    gold: 20,
    fuel: 60,
  });
  const triggeredAlertsRef = useRef<Set<string>>(new Set());
  const preNewsSentRef = useRef<Set<string>>(new Set());
  const isRefreshing =
    refreshingAsset.forex || refreshingAsset.gold || refreshingAsset.fuel;
  const [activeInfoTab, setActiveInfoTab] = useState<
    | 'ai_risk'
    | 'ict_concepts'
    | 'converter'
    | 'alerts'
    | 'portfolio'
    | 'telegram'
    | 'news'
    | 'diagnostics'
    | 'access'
    | 'history'
  >('ai_risk');
  const [calendarEvents, setCalendarEvents] = useState<EconomicCalendarEvent[]>(
    () => getCambodiaEconomicCalendar(Date.now())
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiHorizon, setAiHorizon] = useState<'24H' | '7D' | '30D'>('7D');
  const [showSignalLevelsOnChart, setShowSignalLevelsOnChart] = useState(true);
  const [riskCapitalUsd, setRiskCapitalUsd] = useState<string>('1000');
  const [isSyncingFirestore, setIsSyncingFirestore] = useState(false);
  const [latestFirestoreFeed, setLatestFirestoreFeed] =
    useState<MarketFeedCurrentDoc | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [showMarketScheduleCards, setShowMarketScheduleCards] = useState(false);
  const [isLoadingNews, setIsLoadingNews] = useState(false);
  const [newsFilterTag, setNewsFilterTag] = useState<
    'ALL' | 'អត្រាប្តូរប្រាក់' | 'មាស XAU' | 'ប្រេងឥន្ធនៈ'
  >('ALL');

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
  const [telegramServerStatus, setTelegramServerStatus] =
    useState<TelegramServerStatus | null>(null);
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
    | 'GOLD'
    | 'GOLD_TAEL'
    | 'ACLEDA_SELL'
    | 'INTER_USD'
    | 'KH_GASOLINE'
    | 'BRENT_OIL'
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
    authError,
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
    getIdToken,
  } = useMarketAccess(handleSharedOverrides);

  const handleTelegramStatusUpdate = useCallback(
    (status: TelegramServerStatus) => {
      setTelegramServerStatus(status);
      setTelegramConfigured(status.configured);
      if (status.defaultChatId) {
        setTelegramChatId((prev) => prev || status.defaultChatId);
      }
    },
    []
  );

  // Fetch Telegram server status on mount so Easy Setup & 24/7 card display live status immediately
  useEffect(() => {
    let active = true;
    fetch('/api/telegram/config', {cache: 'no-store'})
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.ok) return;
        handleTelegramStatusUpdate(data as TelegramServerStatus);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [handleTelegramStatusUpdate]);

  // Hydrate non-secret Telegram settings from Firestore (/telegram_settings/default) for Owner
  const ownerUidForTg = isOwner && user?.uid ? user.uid : '';
  useEffect(() => {
    if (!ownerUidForTg) return;
    let active = true;
    getDoc(doc(db, 'telegram_settings', 'default'))
      .then((snap) => {
        if (!active || !snap.exists()) return;
        const d = snap.data() as {
          chatId?: string;
          autoEnabled?: boolean;
          autoOnPriceChange?: boolean;
          autoOnAlert?: boolean;
        };
        if (d.chatId) {
          setTelegramChatId((prev) => prev || d.chatId || '');
        }
        updateState((prev) => ({
          ...prev,
          telegramChatId: prev.telegramChatId || d.chatId || '',
          autoTelegramEnabled:
            typeof d.autoEnabled === 'boolean'
              ? d.autoEnabled
              : prev.autoTelegramEnabled,
          autoTelegramOnPriceChange:
            typeof d.autoOnPriceChange === 'boolean'
              ? d.autoOnPriceChange
              : prev.autoTelegramOnPriceChange,
          autoTelegramOnAlert:
            typeof d.autoOnAlert === 'boolean'
              ? d.autoOnAlert
              : prev.autoTelegramOnAlert,
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [ownerUidForTg, updateState]);

  const saveTelegramPrefsToFirestore = useCallback(
    async (overrides?: {
      chatId?: string;
      autoEnabled?: boolean;
      autoOnPriceChange?: boolean;
      autoOnAlert?: boolean;
    }) => {
      if (!isOwner || !user?.uid) return;
      const curr = stateRef.current;
      const safeChatId = (
        overrides?.chatId ??
        curr.telegramChatId ??
        telegramChatId ??
        ''
      )
        .trim()
        .slice(0, 80);
      try {
        await setDoc(doc(db, 'telegram_settings', 'default'), {
          ownerId: user.uid,
          chatId: safeChatId,
          autoEnabled:
            overrides?.autoEnabled ?? Boolean(curr.autoTelegramEnabled),
          autoOnPriceChange:
            overrides?.autoOnPriceChange ??
            Boolean(curr.autoTelegramOnPriceChange),
          autoOnAlert:
            overrides?.autoOnAlert ?? Boolean(curr.autoTelegramOnAlert),
          updatedAt: serverTimestamp(),
        });
      } catch {
        // non-blocking; local state still works
      }
    },
    [isOwner, user, telegramChatId]
  );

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

  // Unlock Web Audio API on first user interaction so ringtones work reliably on mobile & desktop
  useEffect(() => {
    const handleUnlock = () => {
      unlockAudioContext();
    };
    window.addEventListener('pointerdown', handleUnlock, {passive: true});
    window.addEventListener('keydown', handleUnlock, {passive: true});
    return () => {
      window.removeEventListener('pointerdown', handleUnlock);
      window.removeEventListener('keydown', handleUnlock);
    };
  }, []);

  const lastTelegramSentRef = useRef<Record<string, number>>({});

  // Automatic background dispatcher to Telegram Channel / Chat ID (with 60s per-key anti-spam cooldown)
  const dispatchAutoTelegram = useCallback(
    async (
      message: string,
      reasonKey: string,
      options?: {parseMode?: 'MarkdownV2' | 'HTML' | 'PLAIN'; plainFallback?: string}
    ) => {
      if (!user || !isOwner) return;
      const curr = stateRef.current;
      if (!curr.autoTelegramEnabled) return;
      const targetChatId = (curr.telegramChatId || '').trim() || telegramChatId.trim();
      const nowMsTs = Date.now();
      const prevTs = lastTelegramSentRef.current[reasonKey] || 0;
      if (nowMsTs - prevTs < 60_000) return;
      lastTelegramSentRef.current[reasonKey] = nowMsTs;

      try {
        const idToken = await getIdToken();
        const resp = await fetch('/api/telegram/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
          },
          body: JSON.stringify({
            chatId: targetChatId,
            message,
            ...(options?.parseMode ? {parseMode: options.parseMode} : {}),
            ...(options?.plainFallback ? {plainFallback: options.plainFallback} : {}),
          }),
        });
        const data = await resp.json();
        if (resp.ok && data?.ok) {
          setTelegramSendStatus(
            `ផ្ញើស្វ័យប្រវត្តិទៅ ${data.chatId} ជោគជ័យ (${formatFullDateTime(new Date())})`
          );
        }
      } catch {
        // Silent background failure so market polling is never interrupted
      }
    },
    [telegramChatId, user, isOwner, getIdToken]
  );

  const buildSnapshotTelegramInput = (
    snap: MarketState,
    options?: {
      updatedAssets?: TelegramAssetKey[];
      triggerNote?: string;
      urgency?: 'NORMAL' | 'HIGH' | 'EXTREME';
      acledaSellDelta?: number | null;
      interDelta?: number | null;
      goldDelta?: number | null;
      goldChangePct?: number | null;
      brentDelta?: number | null;
      wtiDelta?: number | null;
    }
  ): TelegramReportInput => {
    const brentChangePct =
      snap.brentSeries.length >= 2 && snap.brentSeries[0] > 0
        ? Number(
            (
              ((snap.brentSeries[snap.brentSeries.length - 1] -
                snap.brentSeries[0]) /
                snap.brentSeries[0]) *
              100
            ).toFixed(2)
          )
        : null;
    const mappedNews = (snap.newsItems || []).map((item) => {
      const scope = (item.scope || '').toUpperCase();
      const isCambodia =
        scope.includes('KH') ||
        scope.includes('CAMBODIA') ||
        scope.includes('LOCAL') ||
        scope.includes('កម្ពុជា');
      return {
        region: (isCambodia ? 'CAMBODIA' : 'GLOBAL') as 'CAMBODIA' | 'GLOBAL',
        title: item.title,
      };
    });
    return {
      acledaBuy: snap.acledaBuy,
      acledaSell: snap.acledaSell,
      acledaSellDelta: options?.acledaSellDelta ?? null,
      marketBuy: snap.marketBuy,
      marketSell: snap.marketSell,
      interRate: snap.interRate,
      interDelta: options?.interDelta ?? null,
      goldOz: snap.goldOz,
      goldDelta: options?.goldDelta ?? null,
      goldChangePct: options?.goldChangePct ?? null,
      khGoldPremiumPerTael: snap.khGoldPremiumPerTael || 0,
      khGasoline: snap.khGasoline,
      khDiesel: snap.khDiesel,
      brentOil: snap.brentOil,
      brentDelta: options?.brentDelta ?? null,
      brentChangePct,
      wtiOil: snap.wtiOil,
      wtiDelta: options?.wtiDelta ?? null,
      interSeries: snap.interSeries,
      interOhlc: snap.interOhlc,
      goldSeries: snap.goldSeries,
      goldOhlc: snap.goldOhlc,
      newsItems: mappedNews,
      updatedAssets: options?.updatedAssets,
      triggerNote: options?.triggerNote,
      urgency: options?.urgency,
    };
  };

  // Check user-configured Price Alerts for a single independently updated asset
  const checkAlertsForAsset = useCallback(
    (
      asset: 'forex' | 'gold' | 'fuel',
      currentState: MarketState,
      dateTimeStr: string
    ) => {
      if (!currentState.alerts.length) return;
      for (const a of currentState.alerts) {
        const belongsToAsset =
          (asset === 'forex' &&
            (a.asset === 'ACLEDA_SELL' || a.asset === 'INTER_USD')) ||
          (asset === 'gold' &&
            (a.asset === 'GOLD' || a.asset === 'GOLD_TAEL')) ||
          (asset === 'fuel' &&
            (a.asset === 'KH_GASOLINE' || a.asset === 'BRENT_OIL'));
        if (!belongsToAsset) continue;

        const computedTael =
          currentState.goldOz !== null
            ? Number(
                (
                  currentState.goldOz * 1.20565 +
                  (currentState.khGoldPremiumPerTael || 0)
                ).toFixed(2)
              )
            : null;

        const val =
          a.asset === 'GOLD'
            ? currentState.goldOz
            : a.asset === 'GOLD_TAEL'
              ? computedTael
              : a.asset === 'ACLEDA_SELL'
                ? currentState.acledaSell
                : a.asset === 'INTER_USD'
                  ? currentState.interRate
                  : a.asset === 'BRENT_OIL'
                    ? currentState.brentOil
                    : currentState.khGasoline;
        if (val === null) continue;

        const triggered =
          a.cond === 'ABOVE' ? val >= a.target : val <= a.target;

        if (triggered) {
          if (!triggeredAlertsRef.current.has(a.id)) {
            triggeredAlertsRef.current.add(a.id);
            if (currentState.soundEnabled) {
              const speechAsset: MarketSpeechAsset =
                a.asset === 'GOLD' || a.asset === 'GOLD_TAEL'
                  ? 'gold'
                  : a.asset === 'BRENT_OIL' || a.asset === 'KH_GASOLINE'
                    ? 'fuel'
                    : 'forex';
              playMarketRingtone('alert', speechAsset);
            }
            const labelMap: Record<string, string> = {
              GOLD: 'មាស XAU/USD',
              GOLD_TAEL: 'មាសតម្លឹងក្នុងស្រុក ($/តម្លឹង)',
              ACLEDA_SELL: 'ACLEDA លក់',
              INTER_USD: 'Forex USD/KHR',
              KH_GASOLINE: 'សាំងកម្ពុជា',
              BRENT_OIL: 'ប្រេងឆៅ Brent ($/bbl)',
            };
            const cards = buildTelegramTargetAlertCards({
              assetLabel: labelMap[a.asset] || a.asset,
              currentValue: val.toLocaleString(),
              conditionLabel: a.cond === 'ABOVE' ? '≥' : '≤',
              targetValue: a.target.toLocaleString(),
              direction: a.cond === 'ABOVE' ? 'ABOVE' : 'BELOW',
              timestamp: dateTimeStr,
            });
            showToast(
              `🔔 ដាស់តឿនតម្លៃ៖ ${labelMap[a.asset] || a.asset} ដល់ ${val.toLocaleString()} (${a.cond === 'ABOVE' ? '≥' : '≤'} ${a.target.toLocaleString()}) · ${dateTimeStr}`,
              'warn'
            );
            if (
              currentState.autoTelegramEnabled &&
              currentState.autoTelegramOnAlert
            ) {
              void dispatchAutoTelegram(cards.markdown, `alert_${a.id}`, {
                parseMode: 'MarkdownV2',
                plainFallback: cards.plain,
              });
            }
          }
        } else {
          triggeredAlertsRef.current.delete(a.id);
        }
      }
    },
    [dispatchAutoTelegram, showToast]
  );

  // Independent per-asset live fetcher: fetches ONLY 'forex', 'gold', or 'fuel',
  // updates ONLY that asset when threshold is met (or initial/forced), sets full Date+Time, and rings on change.
  const fetchAssetData = useCallback(
    async (
      asset: 'forex' | 'gold' | 'fuel',
      options?: {
        tfOverride?: MarketState['timeframe'];
        forceUpdate?: boolean;
        silent?: boolean;
      }
    ) => {
      const currentTf = options?.tfOverride || stateRef.current.timeframe;
      const forceUpdate = Boolean(options?.forceUpdate);
      const silent = Boolean(options?.silent);

      setRefreshingAsset((prev) => ({...prev, [asset]: true}));

      try {
        const resp = await fetch(
          `/api/market-data?scope=${asset}&tf=${encodeURIComponent(currentTf)}`,
          {cache: 'no-store'}
        );
        if (resp.ok) {
          const data = await resp.json();
          const now = new Date();
          const fullDateTime = formatFullDateTime(now);
          const checkedTime = now.toLocaleTimeString('en-GB');

          setLastCheckedAt((prev) => ({...prev, [asset]: checkedTime}));

          if (data?.diagnostics) {
            setDiagnostics((prev) => ({...prev, ...data.diagnostics}));
          }
          if (typeof data?.telegramConfigured === 'boolean') {
            setTelegramConfigured(data.telegramConfigured);
          }
          if (data?.defaultChatId) {
            setTelegramChatId((prev) => prev || data.defaultChatId);
          }

          const prev = stateRef.current;

          if (asset === 'forex') {
            const hasLiveValue =
              typeof data.interRate === 'number' ||
              typeof data.acledaBuy === 'number' ||
              typeof data.acledaSell === 'number';
            if (hasLiveValue) {
              const minKhr = Math.max(0, Number(prev.forexMinChangeKhr) || 0);
              const interDelta =
                typeof data.interRate === 'number' && prev.interRate !== null
                  ? Number((data.interRate - prev.interRate).toFixed(2))
                  : null;
              const sellDelta =
                typeof data.acledaSell === 'number' && prev.acledaSell !== null
                  ? Number((data.acledaSell - prev.acledaSell).toFixed(2))
                  : null;
              const buyDelta =
                typeof data.acledaBuy === 'number' && prev.acledaBuy !== null
                  ? Number((data.acledaBuy - prev.acledaBuy).toFixed(2))
                  : null;

              const isInitial =
                prev.interRate === null && prev.acledaSell === null;
              const minAcledaKhr = Math.max(
                1,
                Number(prev.acledaMinChangeKhr) || 1
              );
              const interMin = Math.max(1, minKhr);
              const interMet =
                interDelta !== null && Math.abs(interDelta) >= interMin;
              const sellMet =
                sellDelta !== null && Math.abs(sellDelta) >= minAcledaKhr;
              const buyMet =
                buyDelta !== null && Math.abs(buyDelta) >= minAcledaKhr;
              const metThreshold = interMet || sellMet || buyMet;

              if (isInitial || forceUpdate || metThreshold) {
                const deltaParts: string[] = [];
                let primaryDelta = 0;
                if (interDelta !== null && interDelta !== 0) {
                  deltaParts.push(
                    `Forex ${interDelta > 0 ? '+' : ''}${interDelta.toFixed(2)}៛`
                  );
                  primaryDelta = interDelta;
                }
                if (sellDelta !== null && sellDelta !== 0) {
                  deltaParts.push(
                    `ACLEDA លក់ ${sellDelta > 0 ? '+' : ''}${sellDelta.toFixed(0)}៛`
                  );
                  if (primaryDelta === 0) primaryDelta = sellDelta;
                }
                if (buyDelta !== null && buyDelta !== 0) {
                  deltaParts.push(
                    `ACLEDA ទិញ ${buyDelta > 0 ? '+' : ''}${buyDelta.toFixed(0)}៛`
                  );
                  if (primaryDelta === 0) primaryDelta = buyDelta;
                }
                const deltaSummary =
                  deltaParts.length > 0
                    ? deltaParts.join(' · ')
                    : isInitial
                      ? 'ទិន្នន័យដំបូង'
                      : 'គ្មានការប្រែប្រួលតម្លៃ';

                const nextForexSlice: Partial<MarketState> = {
                  interRate:
                    typeof data.interRate === 'number'
                      ? data.interRate
                      : prev.interRate,
                  acledaBuy:
                    typeof data.acledaBuy === 'number'
                      ? data.acledaBuy
                      : prev.acledaBuy,
                  acledaSell:
                    typeof data.acledaSell === 'number'
                      ? data.acledaSell
                      : prev.acledaSell,
                  acledaAsOf:
                    typeof data.acledaAsOf === 'string'
                      ? data.acledaAsOf
                      : prev.acledaAsOf,
                  nbcRate:
                    typeof data.nbcRate === 'number'
                      ? data.nbcRate
                      : prev.nbcRate,
                  fxChangePct:
                    typeof data.fxChangePct === 'number'
                      ? data.fxChangePct
                      : prev.fxChangePct,
                  fxRates:
                    data.fxRates && typeof data.fxRates === 'object'
                      ? {
                          THB:
                            typeof data.fxRates.THB === 'number'
                              ? data.fxRates.THB
                              : prev.fxRates.THB,
                          VND:
                            typeof data.fxRates.VND === 'number'
                              ? data.fxRates.VND
                              : prev.fxRates.VND,
                          EUR:
                            typeof data.fxRates.EUR === 'number'
                              ? data.fxRates.EUR
                              : prev.fxRates.EUR,
                          CNY:
                            typeof data.fxRates.CNY === 'number'
                              ? data.fxRates.CNY
                              : prev.fxRates.CNY,
                        }
                      : prev.fxRates,
                  dxyPrice:
                    typeof data.dxyPrice === 'number'
                      ? data.dxyPrice
                      : prev.dxyPrice,
                  dxyChangePct:
                    typeof data.dxyChangePct === 'number'
                      ? data.dxyChangePct
                      : prev.dxyChangePct,
                  dxyLabels:
                    Array.isArray(data.dxyLabels) && data.dxyLabels.length > 0
                      ? data.dxyLabels
                      : prev.dxyLabels,
                  dxySeries:
                    Array.isArray(data.dxySeries) && data.dxySeries.length > 0
                      ? data.dxySeries
                      : prev.dxySeries,
                  us10yYield:
                    typeof data.us10yYield === 'number'
                      ? data.us10yYield
                      : prev.us10yYield,
                  us10yChangePct:
                    typeof data.us10yChangePct === 'number'
                      ? data.us10yChangePct
                      : prev.us10yChangePct,
                  rateLabels:
                    Array.isArray(data.rateLabels) && data.rateLabels.length > 0
                      ? data.rateLabels
                      : prev.rateLabels,
                  interSeries:
                    Array.isArray(data.interSeries) &&
                    data.interSeries.length > 0
                      ? data.interSeries
                      : prev.interSeries,
                  interOhlc:
                    Array.isArray(data.interOhlc) && data.interOhlc.length > 0
                      ? data.interOhlc
                      : prev.interOhlc,
                  acledaSeries:
                    Array.isArray(data.acledaSeries) &&
                    data.acledaSeries.length > 0
                      ? data.acledaSeries
                      : prev.acledaSeries,
                  forexUpdatedAt: fullDateTime,
                  forexLastDelta: deltaSummary,
                };

                updateState((curr) => ({...curr, ...nextForexSlice}));
                const nextSnapshot = {...prev, ...nextForexSlice};

                if (metThreshold && !isInitial) {
                  if (prev.soundEnabled) {
                    playMarketRingtone(
                      primaryDelta >= 0 ? 'up' : 'down',
                      'forex'
                    );
                  }
                  showToast(
                    `🔔 អត្រាប្ដូរប្រាក់ប្រែប្រួល (${deltaSummary}) · ${fullDateTime}`,
                    'success'
                  );
                  if (
                    prev.autoTelegramEnabled &&
                    prev.autoTelegramOnPriceChange
                  ) {
                    const fxReport = buildSnapshotTelegramInput(nextSnapshot, {
                      updatedAssets: ['forex'],
                      triggerNote: `អត្រាប្តូរប្រាក់ប្រែប្រួល: ${deltaSummary}`,
                      urgency: 'NORMAL',
                      acledaSellDelta: sellDelta,
                      interDelta,
                    });
                    void dispatchAutoTelegram(
                      buildTelegramReportV10Markdown(fxReport),
                      'price_forex',
                      {
                        parseMode: 'MarkdownV2',
                        plainFallback: buildTelegramReportV10(fxReport),
                      }
                    );
                  }
                } else if (!silent && forceUpdate) {
                  showToast(
                    `បានអាប់ដេតអត្រាប្ដូរប្រាក់ · ${fullDateTime}`,
                    'success'
                  );
                }

                checkAlertsForAsset('forex', nextSnapshot, fullDateTime);
              }
            }
          } else if (asset === 'gold') {
            const hasLiveValue = typeof data.goldOz === 'number';
            if (hasLiveValue) {
              const minUsd = Math.max(0, Number(prev.goldMinChangeUsd) || 0);
              const goldDelta =
                prev.goldOz !== null
                  ? Number((data.goldOz - prev.goldOz).toFixed(2))
                  : null;
              const isInitial = prev.goldOz === null;
              const metThreshold =
                goldDelta !== null && Math.abs(goldDelta) >= minUsd;

              if (isInitial || forceUpdate || metThreshold) {
                const deltaSummary =
                  goldDelta !== null && goldDelta !== 0
                    ? `${goldDelta > 0 ? '+' : ''}$${goldDelta.toFixed(2)}/oz`
                    : isInitial
                      ? 'ទិន្នន័យដំបូង'
                      : 'គ្មានការប្រែប្រួលតម្លៃ';

                const nextGoldSlice: Partial<MarketState> = {
                  goldOz: data.goldOz,
                  goldLabels:
                    Array.isArray(data.goldLabels) && data.goldLabels.length > 0
                      ? data.goldLabels
                      : prev.goldLabels,
                  goldSeries:
                    Array.isArray(data.goldSeries) && data.goldSeries.length > 0
                      ? data.goldSeries
                      : prev.goldSeries,
                  goldOhlc:
                    Array.isArray(data.goldOhlc) && data.goldOhlc.length > 0
                      ? data.goldOhlc
                      : prev.goldOhlc,
                  goldUpdatedAt: fullDateTime,
                  goldLastDelta: deltaSummary,
                };

                updateState((curr) => ({...curr, ...nextGoldSlice}));
                const nextSnapshot = {...prev, ...nextGoldSlice};

                if (metThreshold && !isInitial && goldDelta !== null) {
                  if (prev.soundEnabled) {
                    playMarketRingtone(goldDelta >= 0 ? 'up' : 'down', 'gold');
                  }
                  showToast(
                    `🔔 តម្លៃមាសប្រែប្រួល (${deltaSummary}) · ${fullDateTime}`,
                    'success'
                  );
                  if (
                    prev.autoTelegramEnabled &&
                    prev.autoTelegramOnPriceChange
                  ) {
                    const goldPct =
                      prev.goldOz && prev.goldOz > 0
                        ? Number(((goldDelta / prev.goldOz) * 100).toFixed(2))
                        : null;
                    const goldReport = buildSnapshotTelegramInput(nextSnapshot, {
                      updatedAssets: ['gold'],
                      triggerNote: `តម្លៃមាសប្រែប្រួល: ${deltaSummary}`,
                      urgency:
                        Math.abs(goldDelta) >= 100
                          ? 'EXTREME'
                          : Math.abs(goldDelta) >= 50
                            ? 'HIGH'
                            : 'NORMAL',
                      goldDelta,
                      goldChangePct: goldPct,
                    });
                    void dispatchAutoTelegram(
                      buildTelegramReportV10Markdown(goldReport),
                      'price_gold',
                      {
                        parseMode: 'MarkdownV2',
                        plainFallback: buildTelegramReportV10(goldReport),
                      }
                    );
                  }
                } else if (!silent && forceUpdate) {
                  showToast(`បានអាប់ដេតតម្លៃមាស · ${fullDateTime}`, 'success');
                }

                checkAlertsForAsset('gold', nextSnapshot, fullDateTime);
              }
            }
          } else if (asset === 'fuel') {
            const hasLiveValue =
              typeof data.brentOil === 'number' ||
              typeof data.wtiOil === 'number' ||
              typeof data.khGasoline === 'number' ||
              typeof data.khDiesel === 'number';
            if (hasLiveValue) {
              const minOilUsd = Math.max(0, Number(prev.oilMinChangeUsd) || 0);
              const minFuelKhr = Math.max(
                0,
                Number(prev.fuelMinChangeKhr) || 0
              );

              const brentDelta =
                typeof data.brentOil === 'number' && prev.brentOil !== null
                  ? Number((data.brentOil - prev.brentOil).toFixed(2))
                  : null;
              const wtiDelta =
                typeof data.wtiOil === 'number' && prev.wtiOil !== null
                  ? Number((data.wtiOil - prev.wtiOil).toFixed(2))
                  : null;
              const gasDelta =
                typeof data.khGasoline === 'number' && prev.khGasoline !== null
                  ? Math.round(data.khGasoline - prev.khGasoline)
                  : null;
              const dieDelta =
                typeof data.khDiesel === 'number' && prev.khDiesel !== null
                  ? Math.round(data.khDiesel - prev.khDiesel)
                  : null;

              const isInitial =
                prev.brentOil === null &&
                prev.khGasoline === null &&
                prev.khDiesel === null;
              const brentMet =
                brentDelta !== null && Math.abs(brentDelta) >= minOilUsd;
              const wtiMet =
                wtiDelta !== null && Math.abs(wtiDelta) >= minOilUsd;
              const gasMet =
                gasDelta !== null && Math.abs(gasDelta) >= minFuelKhr;
              const dieMet =
                dieDelta !== null && Math.abs(dieDelta) >= minFuelKhr;
              const metThreshold = brentMet || wtiMet || gasMet || dieMet;

              if (isInitial || forceUpdate || metThreshold) {
                const deltaParts: string[] = [];
                let primaryDelta = 0;
                if (brentDelta !== null && brentDelta !== 0) {
                  deltaParts.push(
                    `Brent ${brentDelta > 0 ? '+' : ''}$${brentDelta.toFixed(2)}`
                  );
                  primaryDelta = brentDelta;
                }
                if (wtiDelta !== null && wtiDelta !== 0) {
                  deltaParts.push(
                    `WTI ${wtiDelta > 0 ? '+' : ''}$${wtiDelta.toFixed(2)}`
                  );
                  if (primaryDelta === 0) primaryDelta = wtiDelta;
                }
                if (gasDelta !== null && gasDelta !== 0) {
                  deltaParts.push(
                    `សាំង ${gasDelta > 0 ? '+' : ''}${gasDelta}៛`
                  );
                  if (primaryDelta === 0) primaryDelta = gasDelta;
                }
                if (dieDelta !== null && dieDelta !== 0) {
                  deltaParts.push(
                    `ម៉ាស៊ូត ${dieDelta > 0 ? '+' : ''}${dieDelta}៛`
                  );
                  if (primaryDelta === 0) primaryDelta = dieDelta;
                }
                const deltaSummary =
                  deltaParts.length > 0
                    ? deltaParts.join(' · ')
                    : isInitial
                      ? 'ទិន្នន័យដំបូង'
                      : 'គ្មានការប្រែប្រួលតម្លៃ';

                const nextFuelSlice: Partial<MarketState> = {
                  brentOil:
                    typeof data.brentOil === 'number'
                      ? data.brentOil
                      : prev.brentOil,
                  wtiOil:
                    typeof data.wtiOil === 'number' ? data.wtiOil : prev.wtiOil,
                  brentSeries:
                    Array.isArray(data.brentSeries) &&
                    data.brentSeries.length > 0
                      ? data.brentSeries
                      : prev.brentSeries,
                  brentOhlc:
                    Array.isArray(data.brentOhlc) && data.brentOhlc.length > 0
                      ? data.brentOhlc
                      : prev.brentOhlc,
                  fuelLabels:
                    Array.isArray(data.fuelLabels) && data.fuelLabels.length > 0
                      ? data.fuelLabels
                      : prev.fuelLabels,
                  khGasoline:
                    typeof data.khGasoline === 'number'
                      ? data.khGasoline
                      : prev.khGasoline,
                  khGasolineSuper:
                    typeof data.khGasolineSuper === 'number'
                      ? data.khGasolineSuper
                      : prev.khGasolineSuper,
                  khDiesel:
                    typeof data.khDiesel === 'number'
                      ? data.khDiesel
                      : prev.khDiesel,
                  khFuelSource:
                    typeof data.khFuelSource === 'string'
                      ? data.khFuelSource
                      : prev.khFuelSource,
                  khFuelAsOf:
                    typeof data.khFuelAsOf === 'string'
                      ? data.khFuelAsOf
                      : prev.khFuelAsOf,
                  fuelUpdatedAt: fullDateTime,
                  fuelLastDelta: deltaSummary,
                };

                updateState((curr) => ({...curr, ...nextFuelSlice}));
                const nextSnapshot = {...prev, ...nextFuelSlice};

                if (metThreshold && !isInitial) {
                  if (prev.soundEnabled) {
                    playMarketRingtone(
                      primaryDelta >= 0 ? 'up' : 'down',
                      'fuel'
                    );
                  }
                  showToast(
                    `🔔 តម្លៃប្រេងប្រែប្រួល (${deltaSummary}) · ${fullDateTime}`,
                    'success'
                  );
                  if (
                    prev.autoTelegramEnabled &&
                    prev.autoTelegramOnPriceChange
                  ) {
                    const fuelReport = buildSnapshotTelegramInput(nextSnapshot, {
                      updatedAssets: ['fuel'],
                      triggerNote: `តម្លៃប្រេងប្រែប្រួល: ${deltaSummary}`,
                      urgency:
                        brentDelta !== null && Math.abs(brentDelta) >= 10
                          ? 'EXTREME'
                          : brentDelta !== null && Math.abs(brentDelta) >= 5
                            ? 'HIGH'
                            : 'NORMAL',
                      brentDelta,
                      wtiDelta,
                    });
                    void dispatchAutoTelegram(
                      buildTelegramReportV10Markdown(fuelReport),
                      'price_fuel',
                      {
                        parseMode: 'MarkdownV2',
                        plainFallback: buildTelegramReportV10(fuelReport),
                      }
                    );
                  }
                } else if (!silent && forceUpdate) {
                  showToast(`បានអាប់ដេតតម្លៃប្រេង · ${fullDateTime}`, 'success');
                }

                checkAlertsForAsset('fuel', nextSnapshot, fullDateTime);
              }
            }
          }

          setRefreshingAsset((prev) => ({...prev, [asset]: false}));
          return;
        }
      } catch {
        // Offline or network failure: keep last fetched values
      }

      if (!silent) {
        const assetLabel =
          asset === 'forex'
            ? 'អត្រាប្ដូរប្រាក់'
            : asset === 'gold'
              ? 'មាស'
              : 'ប្រេង';
        showToast(
          `មិនអាចទាញទិន្នន័យ${assetLabel}ថ្មីបាន កំពុងរក្សាទិន្នន័យចុងក្រោយ`,
          'warn'
        );
      }
      setRefreshingAsset((prev) => ({...prev, [asset]: false}));
    },
    [checkAlertsForAsset, dispatchAutoTelegram, showToast, updateState]
  );

  // Trigger all 3 assets in parallel, each strictly independent (no cross-blocking)
  const fetchAllAssetsIndependently = useCallback(
    (tfOverride?: MarketState['timeframe'], forceUpdate = true) => {
      void fetchAssetData('forex', {tfOverride, forceUpdate, silent: true});
      void fetchAssetData('gold', {tfOverride, forceUpdate, silent: true});
      void fetchAssetData('fuel', {tfOverride, forceUpdate, silent: true});
    },
    [fetchAssetData]
  );

  // Initial load: purge old sample storage keys, load cached data, and fire all 3 assets independently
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
          if (!localStorage.getItem('kh_market_thresholds_v2_migrated')) {
            next.acledaMinChangeKhr = 1;
            next.forexMinChangeKhr = 10;
            next.goldMinChangeUsd = 50;
            next.fuelMinChangeKhr = 1;
            next.oilMinChangeUsd = 5;
            localStorage.setItem('kh_market_thresholds_v2_migrated', '1');
          }
          if (['forex', 'gold', 'fuel', 'info'].includes(hashPage)) {
            next.activePage = hashPage as MarketState['activePage'];
          }
          return next;
        });
      } catch {
        // ignore
      }
      setNowMs(Date.now());
      setHydrated(true);
      fetchAllAssetsIndependently(undefined, true);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchAllAssetsIndependently]);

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

  // Live 1-second clock for Market Open/Break/Close & Reopen Countdowns
  useEffect(() => {
    const tick = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(tick);
  }, []);

  // Automatically hide the Market Open/Close schedule cards after 8 seconds if expanded
  useEffect(() => {
    if (!showMarketScheduleCards) return;
    const hideTimer = setTimeout(() => {
      setShowMarketScheduleCards(false);
    }, 8000);
    return () => clearTimeout(hideTimer);
  }, [showMarketScheduleCards]);

  // Independent Auto-Polling Timers: Gold every 20s, Forex every 45s, Fuel every 60s
  // Automatically pauses polling for any asset whose international market is CLOSED or on maintenance break.
  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const timer = setInterval(() => {
      const now = Date.now();
      const forexOpen = isAssetMarketOpen('forex', now);
      const goldOpen = isAssetMarketOpen('gold', now);
      const fuelOpen = isAssetMarketOpen('fuel', now);

      const next = {
        forex: forexOpen ? countdownRef.current.forex - 1 : 45,
        gold: goldOpen ? countdownRef.current.gold - 1 : 20,
        fuel: fuelOpen ? countdownRef.current.fuel - 1 : 60,
      };
      const toFetch: Array<'forex' | 'gold' | 'fuel'> = [];

      if (goldOpen && next.gold <= 0) {
        next.gold = 20;
        toFetch.push('gold');
      }
      if (forexOpen && next.forex <= 0) {
        next.forex = 45;
        toFetch.push('forex');
      }
      if (fuelOpen && next.fuel <= 0) {
        next.fuel = 60;
        toFetch.push('fuel');
      }

      countdownRef.current = next;
      setAssetCountdown({...next});

      for (const asset of toFetch) {
        void fetchAssetData(asset, {forceUpdate: false, silent: true});
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [autoRefreshEnabled, fetchAssetData]);

  // Pre-News Telegram Bot Watcher (30m & 15m before Red USD releases; auto-skips weekends & Cambodia holidays)
  useEffect(() => {
    const checkPreNews = () => {
      const now = Date.now();
      const freshSchedule = getCambodiaEconomicCalendar(now);
      setCalendarEvents((prev) =>
        freshSchedule.map((ev) => {
          const existing = prev.find((p) => p.id === ev.id);
          return existing
            ? {...ev, actual: existing.actual, forecast: existing.forecast}
            : ev;
        })
      );

      const curr = stateRef.current;
      if (!curr.preNewsTelegramEnabled) return;
      const holiday = isCambodiaHolidayOrWeekend(now);
      if (holiday.skip) return;

      const dayKey = new Date(now + 7 * 3600 * 1000).toISOString().slice(0, 10);
      for (const ev of freshSchedule) {
        const mins = ev.minutesUntil;
        if (typeof mins !== 'number') continue;
        const win =
          mins <= 30 && mins >= 28 ? 30 : mins <= 15 && mins >= 13 ? 15 : null;
        if (!win) continue;

        const dedupKey = `${dayKey}_${ev.id}_${win}`;
        if (preNewsSentRef.current.has(dedupKey)) continue;
        preNewsSentRef.current.add(dedupKey);

        if (curr.soundEnabled) {
          const speechAsset: MarketSpeechAsset =
            curr.activePage === 'gold'
              ? 'gold'
              : curr.activePage === 'fuel'
                ? 'fuel'
                : 'forex';
          playMarketRingtone('alert', speechAsset);
        }
        const msg = `⚠️ [ព្រមានមុនព័ត៌មានក្រហម USD — នៅសល់ ${win} នាទី]\n• ព្រឹត្តិការណ៍៖ ${ev.code} — ${ev.titleKm}\n• ម៉ោងចេញផ្សាយ៖ ${ev.cambodiaTimeLabel}\n• Forecast: ${ev.forecast} | Previous: ${ev.previous}\n• អនុសាសន៍៖ សូមពិនិត្យបិទ Order ឬរំកិល Stop Loss មក Break-Even ដើម្បីការពារ Judas Swing!`;
        showToast(
          `⚠️ ព្រមានមុនព័ត៌មាន ${ev.code} (នៅសល់ ${win} នាទី) — រំកិល SL មក Break-Even`,
          'warn'
        );
        void dispatchAutoTelegram(msg, `prenews_${ev.id}_${win}`);
      }
    };

    checkPreNews();
    const interval = setInterval(checkPreNews, 60000);
    return () => clearInterval(interval);
  }, [dispatchAutoTelegram, showToast]);

  // Gemini AI Market Sentiment, Multi-Horizon Forecast (24H/7D/30D), Risk Score (1-10) & Custom Q&A
  const handleRunAiAnalysis = useCallback(
    async (options?: {
      horizon?: '24H' | '7D' | '30D';
      customQuestion?: string;
    }) => {
      const targetHorizon = options?.horizon ?? aiHorizon;
      if (options?.horizon && options.horizon !== aiHorizon) {
        setAiHorizon(options.horizon);
      }
      setAiLoading(true);
      setAiError(null);
      try {
        const curr = stateRef.current;
        const effUsd = curr.acledaSell ?? curr.interRate ?? curr.nbcRate;
        const computedTaelUsd =
          curr.goldOz !== null
            ? Number(
                (
                  curr.goldOz * 1.20565 +
                  (curr.khGoldPremiumPerTael || 0)
                ).toFixed(2)
              )
            : null;
        const computedTaelKhr =
          computedTaelUsd !== null && effUsd !== null
            ? Math.round(computedTaelUsd * effUsd)
            : null;

        const tail = (arr: number[]) =>
          arr
            .slice(-6)
            .map((v) => Number(v.toFixed(2)))
            .join(', ');
        const recentSeriesSummary = [
          curr.goldSeries.length > 0 ? `XAU/USD(${curr.timeframe}): [${tail(curr.goldSeries)}]` : '',
          curr.interSeries.length > 0 ? `USD/KHR(${curr.timeframe}): [${tail(curr.interSeries)}]` : '',
          curr.brentSeries.length > 0 ? `Brent(${curr.timeframe}): [${tail(curr.brentSeries)}]` : '',
        ]
          .filter(Boolean)
          .join(' | ');

        const resp = await fetch('/api/ai-market-analysis', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            horizon: targetHorizon,
            focusAsset: curr.activePage.toUpperCase(),
            customQuestion: options?.customQuestion?.trim() || '',
            recentSeriesSummary,
            goldOz: curr.goldOz,
            taelUsd: computedTaelUsd,
            taelKhr: computedTaelKhr,
            acledaBuy: curr.acledaBuy,
            acledaSell: curr.acledaSell,
            acledaAsOf: curr.acledaAsOf,
            nbcRate: curr.nbcRate,
            interRate: curr.interRate,
            dxyPrice: curr.dxyPrice,
            dxyChangePct: curr.dxyChangePct,
            us10yYield: curr.us10yYield,
            brentOil: curr.brentOil,
            wtiOil: curr.wtiOil,
            khGasoline: curr.khGasoline,
            khDiesel: curr.khDiesel,
            khFuelAsOf: curr.khFuelAsOf,
            ictSummary: `Timeframe=${curr.timeframe}, ICT=${curr.ictEnabled ? 'ON' : 'OFF'}`,
            economicEvents: calendarEvents.map((ev) => ({
              code: ev.code,
              titleKm: ev.titleKm,
              cambodiaTimeLabel: ev.cambodiaTimeLabel,
              actual: ev.actual,
              forecast: ev.forecast,
              previous: ev.previous,
              minutesUntil: ev.minutesUntil,
            })),
            headlines: curr.newsItems.slice(0, 8).map((n) => n.title),
          }),
        });
        const json = await resp.json();
        if (!resp.ok || !json?.ok || !json?.analysis) {
          const errMsg =
            json?.error || 'មិនអាចភ្ជាប់ Gemini AI ដើម្បីវិភាគទីផ្សារបានទេ។';
          setAiError(errMsg);
          showToast(errMsg, 'warn');
          return;
        }

        updateState((prev) => ({
          ...prev,
          aiRiskAnalysis: json.analysis,
        }));
        if (json.fallback && json.warning) {
          setAiError(String(json.warning));
          showToast(
            'កំពុងបង្ហាញការវិភាគស្ថិតិផ្ទាល់បណ្ដោះអាសន្ន (មិនទាន់មាន GEMINI_API_KEY)',
            'info'
          );
        } else {
          setAiError(null);
          showToast(
            `✨ Gemini AI (${targetHorizon}) ព្យាករណ៍រួចរាល់ · ហានិភ័យរួម ${json.analysis.overallRiskScore}/10`,
            'success'
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'មានបញ្ហាបណ្ដាញជាមួយ Gemini AI';
        setAiError(msg);
        showToast(msg, 'warn');
      } finally {
        setAiLoading(false);
      }
    },
    [aiHorizon, calendarEvents, showToast, updateState]
  );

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
    setShowMarketScheduleCards(false);
    updateState((prev) => ({...prev, activePage: page}));
  };

  // Switch Timeframe: strictly fetches real OHLC independently for the active asset (or all if on info)
  const handleSelectTimeframe = (tf: MarketState['timeframe']) => {
    updateState((prev) => ({
      ...prev,
      timeframe: tf,
    }));
    const page = stateRef.current.activePage;
    if (page === 'forex' || page === 'gold' || page === 'fuel') {
      void fetchAssetData(page, {tfOverride: tf, forceUpdate: true});
    } else {
      fetchAllAssetsIndependently(tf, true);
    }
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

  const handleReloadNews = useCallback(
    async (silent = false) => {
      setIsLoadingNews(true);
      if (!silent) {
        showToast(
          'កំពុងទាញ និងបកប្រែព័ត៌មានសេដ្ឋកិច្ចផ្ទាល់ជាភាសាខ្មែរ...',
          'info'
        );
      }
      try {
        const resp = await fetch('/api/market-news', {cache: 'no-store'});
        if (resp.ok) {
          const data = await resp.json();
          if (data && Array.isArray(data.items) && data.items.length > 0) {
            updateState((prev) => ({...prev, newsItems: data.items}));
            if (!silent) {
              showToast(
                'បានទាញ និងបកប្រែព័ត៌មានសេដ្ឋកិច្ចជាភាសាខ្មែររួចរាល់',
                'success'
              );
            }
            setIsLoadingNews(false);
            return;
          }
        }
      } catch {
        // ignore network error
      }
      if (!silent) {
        showToast('មិនអាចទាញព័ត៌មានថ្មីបានទេ', 'warn');
      }
      setIsLoadingNews(false);
    },
    [showToast, updateState]
  );

  // Automatically fetch Khmer economic news headlines on initial hydration
  useEffect(() => {
    if (!hydrated) return;
    const tmr = setTimeout(() => {
      handleReloadNews(true);
    }, 300);
    return () => clearTimeout(tmr);
  }, [hydrated, handleReloadNews]);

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

  // Build Gold Chart Extra Lines (BB in Line mode; EMA 9/21/50 + RSI 14 handled natively in MarketChart)
  const goldBb = calcBollingerSeries(state.goldSeries, 5, 2);
  const goldExtraLines: ChartLineSeries[] = [];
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

  // Automated ICT + FVG Buy/Sell Trade Signal Engines for Gold (XAU/USD) and Forex (USD/KHR)
  const goldIctSignal = generateIctFvgSignal({
    assetKey: 'GOLD',
    assetTitleKm: 'មាសអន្តរជាតិ (XAU/USD)',
    unitLabel: '$/oz',
    prices: state.goldSeries,
    ohlc: state.goldOhlc,
    decimals: 2,
    timeframe: state.timeframe,
  });
  const forexIctSignal = generateIctFvgSignal({
    assetKey: 'FOREX',
    assetTitleKm: 'អត្រាប្តូរប្រាក់ (USD/KHR)',
    unitLabel: 'KHR',
    prices: state.interSeries,
    ohlc: state.interOhlc,
    decimals: 2,
    timeframe: state.timeframe,
  });

  // Gold PDH / PDL & Equal Highs / Equal Lows + Higher-TF Bias
  const goldLiquidityPools = detectPDHPDLAndEqualLevels(
    state.goldSeries,
    state.goldOhlc
  );
  const goldHorizontalLevels: HorizontalLevel[] = [];
  const goldShadedZones: ShadedZone[] = [];
  let goldSweepConfirmed = false;
  let goldFvgConfirmed = false;
  if (state.ictEnabled && state.goldSeries.length >= 4) {
    if (goldLiquidityPools.pdh !== null) {
      goldHorizontalLevels.push({
        label: 'PDH',
        value: goldLiquidityPools.pdh,
        color: '#f59e0b',
      });
    }
    if (goldLiquidityPools.pdl !== null) {
      goldHorizontalLevels.push({
        label: 'PDL',
        value: goldLiquidityPools.pdl,
        color: '#38bdf8',
      });
    }
    if (goldLiquidityPools.eqh !== null) {
      goldHorizontalLevels.push({
        label: 'EQH (Liquidity)',
        value: goldLiquidityPools.eqh,
        color: '#fb7185',
      });
    }
    if (goldLiquidityPools.eql !== null) {
      goldHorizontalLevels.push({
        label: 'EQL (Liquidity)',
        value: goldLiquidityPools.eql,
        color: '#34d399',
      });
    }
    if (state.ictShowSweep) {
      const sw = detectLiquiditySweep(state.goldSeries, 2, state.goldOhlc);
      goldSweepConfirmed = sw.sig !== 'NEUTRAL';
      if (sw.prevHigh > 0) {
        goldHorizontalLevels.push(
          {label: 'ICT BSL (High)', value: sw.prevHigh, color: '#ec4899'},
          {label: 'ICT SSL (Low)', value: sw.prevLow, color: '#06b6d4'}
        );
      }
    }
    if (state.ictShowFvg) {
      const fv = detectFVG(state.goldSeries, 2, state.goldOhlc);
      goldFvgConfirmed = fv.sig !== 'NEUTRAL';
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

  // Plot Automated ICT/FVG Entry, SL, TP1, TP2 levels on Gold chart when enabled
  if (
    showSignalLevelsOnChart &&
    goldIctSignal.hasData &&
    goldIctSignal.direction !== 'NEUTRAL'
  ) {
    goldHorizontalLevels.push(
      {
        label: `${goldIctSignal.direction} Entry`,
        value: goldIctSignal.entryPrice,
        color: '#3b82f6',
      },
      {
        label: 'SL',
        value: goldIctSignal.stopLoss,
        color: '#f43f5e',
      },
      {
        label: 'TP1 (1:2)',
        value: goldIctSignal.tp1,
        color: '#10b981',
      },
      {
        label: 'TP2 (1:3)',
        value: goldIctSignal.tp2,
        color: '#14b8a6',
      }
    );
  }

  // Global Cross-Page Sync: Effective USD/KHR + AI Signal Pause Gate
  const effectiveUsdKhr =
    state.acledaSell ?? state.interRate ?? state.nbcRate;
  const upcomingRedEvent =
    calendarEvents
      .filter(
        (ev) =>
          typeof ev.minutesUntil === 'number' &&
          ev.minutesUntil >= -15 &&
          ev.minutesUntil <= 120
      )
      .sort((a, b) => (a.minutesUntil ?? 999) - (b.minutesUntil ?? 999))[0] ??
    null;
  const inPreNewsDangerWindow =
    upcomingRedEvent !== null &&
    typeof upcomingRedEvent.minutesUntil === 'number' &&
    upcomingRedEvent.minutesUntil <= 30 &&
    upcomingRedEvent.minutesUntil >= -15;
  const ictFullConfirmation =
    goldSweepConfirmed &&
    goldFvgConfirmed &&
    goldLiquidityPools.bias !== 'NEUTRAL';
  const autoShouldPause =
    (Boolean(state.aiRiskAnalysis?.signalPaused) ||
      (state.aiRiskAnalysis?.overallRiskScore ?? 0) >= 7 ||
      inPreNewsDangerWindow) &&
    !ictFullConfirmation;
  const effectiveSignalPaused =
    state.aiSignalPauseOverride === 'FORCE_PAUSE'
      ? true
      : state.aiSignalPauseOverride === 'FORCE_ACTIVE'
        ? false
        : autoShouldPause;
  const effectivePauseReasonKm =
    state.aiSignalPauseOverride === 'FORCE_PAUSE'
      ? 'អ្នកប្រើប្រាស់បានបើកផ្អាកសញ្ញា Entry ដោយដៃ (Manual AI Pause) លើគ្រប់ទំព័រ។'
      : inPreNewsDangerWindow && upcomingRedEvent
        ? `ព័ត៌មានក្រហម USD (${upcomingRedEvent.code}) ជិតចេញផ្សាយ — ផ្អាក Entry ដើម្បីការពារ Judas Swing រហូតមាន Sweep + MSS + FVG។`
        : state.aiRiskAnalysis?.pauseReasonKm ||
          'កំពុងផ្អាកសញ្ញា Entry បណ្ដោះអាសន្នដោយ AI Risk Filter រហូតមានការបញ្ជាក់ Liquidity Sweep + MSS + FVG។';

  // Build Forex (USD/KHR) Chart Extra Lines (BB in Line mode; EMA 9/21/50 + RSI 14 handled natively in MarketChart)
  const forexBb = calcBollingerSeries(state.interSeries, 5, 2);
  const forexExtraLines: ChartLineSeries[] = [];
  if (state.chartType === 'line') {
    forexExtraLines.push(
      {
        label: 'BB Upper',
        data: forexBb.upper,
        color: '#f43f5e',
        dashed: true,
      },
      {
        label: 'BB Lower',
        data: forexBb.lower,
        color: '#10b981',
        dashed: true,
      }
    );
  }

  // Fuel (Brent) Chart Extra Lines (EMA 9/21/50 + RSI 14 handled natively in MarketChart)
  const brentBb = calcBollingerSeries(state.brentSeries, 5, 2);
  const brentExtraLines: ChartLineSeries[] =
    state.chartType === 'line'
      ? [
          {
            label: 'BB Upper',
            data: brentBb.upper,
            color: '#f43f5e',
            dashed: true,
          },
          {
            label: 'BB Lower',
            data: brentBb.lower,
            color: '#38bdf8',
            dashed: true,
          },
        ]
      : [];

  const forexHorizontalLevels: HorizontalLevel[] = [
    ...(state.acledaSell !== null
      ? [{label: 'ACLEDA Sell', value: state.acledaSell, color: '#3b82f6'}]
      : []),
    ...(state.acledaBuy !== null
      ? [{label: 'ACLEDA Buy', value: state.acledaBuy, color: '#f59e0b'}]
      : []),
    ...(state.nbcRate !== null
      ? [{label: 'NBC Official', value: state.nbcRate, color: '#10b981'}]
      : []),
  ];
  const forexShadedZones: ShadedZone[] = [];
  if (state.ictEnabled && state.interSeries.length >= 4) {
    if (state.ictShowSweep) {
      const sw = detectLiquiditySweep(state.interSeries, 2, state.interOhlc);
      if (sw.prevHigh > 0) {
        forexHorizontalLevels.push(
          {label: 'ICT BSL (High)', value: sw.prevHigh, color: '#ec4899'},
          {label: 'ICT SSL (Low)', value: sw.prevLow, color: '#06b6d4'}
        );
      }
    }
    if (state.ictShowFvg) {
      const fv = detectFVG(state.interSeries, 2, state.interOhlc);
      if (fv.fvgHigh !== null && fv.fvgLow !== null) {
        forexShadedZones.push({
          label: `ICT FVG (${fv.type})`,
          low: fv.fvgLow,
          high: fv.fvgHigh,
          color: '#a855f7',
        });
        if (fv.ceMid !== null) {
          forexHorizontalLevels.push({
            label: 'FVG CE 50%',
            value: fv.ceMid,
            color: '#a855f7',
          });
        }
      }
    }
    if (state.ictShowOb) {
      const ob = detectOrderBlock(state.interSeries, 2, state.interOhlc);
      if (ob.obHigh !== null && ob.obLow !== null) {
        forexShadedZones.push({
          label: `ICT ${ob.sig === 'BUY' ? 'Bullish' : 'Bearish'} OB`,
          low: ob.obLow,
          high: ob.obHigh,
          color: ob.sig === 'BUY' ? '#10b981' : '#f43f5e',
        });
      }
    }
  }

  // Plot Automated ICT/FVG Entry, SL, TP1, TP2 levels on Forex chart when enabled
  if (
    showSignalLevelsOnChart &&
    forexIctSignal.hasData &&
    forexIctSignal.direction !== 'NEUTRAL'
  ) {
    forexHorizontalLevels.push(
      {
        label: `${forexIctSignal.direction} Entry`,
        value: forexIctSignal.entryPrice,
        color: '#6366f1',
      },
      {
        label: 'SL',
        value: forexIctSignal.stopLoss,
        color: '#f43f5e',
      },
      {
        label: 'TP1 (1:2)',
        value: forexIctSignal.tp1,
        color: '#10b981',
      },
      {
        label: 'TP2 (1:3)',
        value: forexIctSignal.tp2,
        color: '#14b8a6',
      }
    );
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
  const activeUsdRate = effectiveUsdKhr;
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

  // Shared report payload for Telegram Rich MarkdownV2 Card & Plain Text preview
  const buildTelegramReportInput = (): TelegramReportInput => {
    const brentChangePct =
      state.brentSeries.length >= 2 && state.brentSeries[0] > 0
        ? Number(
            (
              ((state.brentSeries[state.brentSeries.length - 1] -
                state.brentSeries[0]) /
                state.brentSeries[0]) *
              100
            ).toFixed(2)
          )
        : null;

    const mappedNews = (state.newsItems || []).map((item) => {
      const scope = (item.scope || '').toUpperCase();
      const isCambodia =
        scope.includes('KH') ||
        scope.includes('CAMBODIA') ||
        scope.includes('LOCAL') ||
        scope.includes('កម្ពុជា');
      return {
        region: (isCambodia ? 'CAMBODIA' : 'GLOBAL') as 'CAMBODIA' | 'GLOBAL',
        title: item.title,
      };
    });

    return {
      acledaBuy: state.acledaBuy,
      acledaSell: state.acledaSell,
      marketBuy: state.marketBuy,
      marketSell: state.marketSell,
      interRate: state.interRate,
      goldOz: state.goldOz,
      khGoldPremiumPerTael: state.khGoldPremiumPerTael || 0,
      khGasoline: state.khGasoline,
      khDiesel: state.khDiesel,
      brentOil: state.brentOil,
      brentChangePct,
      wtiOil: state.wtiOil,
      interSeries: state.interSeries,
      interOhlc: state.interOhlc,
      goldSeries: state.goldSeries,
      goldOhlc: state.goldOhlc,
      newsItems: mappedNews,
    };
  };

  const buildTelegramText = () => buildTelegramReportV10(buildTelegramReportInput());
  const buildTelegramMarkdown = () =>
    buildTelegramReportV10Markdown(buildTelegramReportInput());

  // Send real Telegram message via server route /api/telegram/send
  const handleSendTelegramMessage = async (
    customText?: string,
    options?: {parseMode?: 'MarkdownV2' | 'HTML' | 'PLAIN'; plainFallback?: string}
  ) => {
    const targetChat = (state.telegramChatId || telegramChatId || '').trim();
    if (/^[0-9]{6,15}:[A-Za-z0-9_-]{15,}$/.test(targetChat)) {
      const msg =
        'អ្នកបានដាក់ Bot Token ក្នុងប្រអប់ Chat ID! សូមចុច «ផ្លាស់ទីទៅប្រអប់ Bot Token» ឬបំពេញ Chat ID (ឧ. -100123456789 ឬ @channel_name)។';
      setTelegramSendStatus(msg);
      showToast(msg, 'warn');
      return;
    }
    setIsSendingTelegram(true);
    setTelegramSendStatus('កំពុងបញ្ជូនសារទៅកាន់ Telegram API...');
    try {
      const idToken = await getIdToken();
      const isDefaultReport = !customText;
      const messageToSend = isDefaultReport ? buildTelegramMarkdown() : customText;
      const parseMode = isDefaultReport ? 'MarkdownV2' : options?.parseMode;
      const plainFallback = isDefaultReport
        ? buildTelegramText()
        : options?.plainFallback;

      const resp = await fetch('/api/telegram/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? {Authorization: `Bearer ${idToken}`} : {}),
        },
        body: JSON.stringify({
          chatId: targetChat,
          message: messageToSend,
          ...(parseMode ? {parseMode} : {}),
          ...(plainFallback ? {plainFallback} : {}),
        }),
      });
      const data = await resp.json();
      if (resp.ok && data?.ok) {
        const msg = `បានបញ្ជូនសារទៅកាន់ Telegram (${data.chatId}) ដោយជោគជ័យ (Message ID: ${data.messageId})`;
        setTelegramSendStatus(msg);
        showToast(msg, 'success');
        void fetch('/api/telegram/config', {cache: 'no-store'})
          .then((r) => (r.ok ? r.json() : null))
          .then((st) => {
            if (st?.ok) handleTelegramStatusUpdate(st as TelegramServerStatus);
          })
          .catch(() => {});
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
    const manualDateTime = formatFullDateTime(new Date());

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
      forexUpdatedAt:
        ab !== prev.acledaBuy ||
        as !== prev.acledaSell ||
        mb !== prev.marketBuy ||
        ms !== prev.marketSell
          ? manualDateTime
          : prev.forexUpdatedAt,
      fuelUpdatedAt:
        kg !== prev.khGasoline ||
        kd !== prev.khDiesel ||
        br !== prev.brentOil ||
        wt !== prev.wtiOil
          ? manualDateTime
          : prev.fuelUpdatedAt,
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
          : state.timeframe === '1w'
            ? t('រយៈពេលសប្ដាហ៍ (Weekly Swing): ១ – ៣ សប្ដាហ៍', 'Weekly Swing: 1 – 3 Weeks')
            : state.timeframe === '1y'
              ? t('រយៈពេលវែងប្រចាំឆ្នាំ (Yearly Macro): ៣ – ១២ ខែ', 'Yearly Macro: 3 – 12 Months')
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

      {/* Offline Connectivity Indicator */}
      <OfflineIndicator lang={lang} />

      {/* Frozen (Sticky) Top Header + Page Switcher Bar (អត្រា, មាស, ប្រេង, ផ្សេងៗ) */}
      <header className="sticky top-0 z-40 border-b-2 border-amber-400/80 bg-gradient-to-r from-[#0D253F] via-[#12385B] to-[#0F3D3E] text-white shadow-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-3 pb-2.5 space-y-2.5">
          <div className="flex flex-nowrap items-center justify-between gap-2 sm:gap-4">
            {/* Zone 1: Brand Title on Row 1 */}
            <a
              href="#/forex"
              onClick={(e) => {
                e.preventDefault();
                handleSelectPage('forex');
              }}
              className="min-w-0 truncate text-base sm:text-2xl md:text-3xl font-extrabold tracking-tight text-amber-300 hover:text-amber-200 transition-colors leading-snug"
            >
              {t(
                'សំណាង បូរិន តាមដានទីផ្សារ',
                'សំណាង បូរិន តាមដានទីផ្សារ (Samnang Borin)'
              )}
            </a>

            {/* Zone 2: Icon-only Mute Sound + Refresh Buttons aligned right on Row 1 */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  unlockAudioContext();
                  const nextSound = !state.soundEnabled;
                  updateState((prev) => ({...prev, soundEnabled: nextSound}));
                  if (nextSound) {
                    const speechAsset: MarketSpeechAsset =
                      state.activePage === 'gold'
                        ? 'gold'
                        : state.activePage === 'fuel'
                          ? 'fuel'
                          : 'forex';
                    playMarketRingtone('up', speechAsset);
                  } else {
                    stopMarketSpeech();
                  }
                  showToast(
                    nextSound
                      ? 'បានបើកសម្លេងអានជូនដំណឹង (Speech-to-Speak)'
                      : 'បានបិទសម្លេងជូនដំណឹង (ស្ងាត់ / មិនរំខាន)',
                    'info'
                  );
                }}
                aria-label={
                  state.soundEnabled ? 'បិទសម្លេងរោទ៍' : 'បើកសម្លេងរោទ៍'
                }
                title={
                  state.soundEnabled
                    ? 'ចុចដើម្បីបិទសម្លេងកុំឱ្យរំខាន'
                    : 'ចុចដើម្បីបើកសម្លេងអានវិញ'
                }
                className={`inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl border transition-colors cursor-pointer shrink-0 ${
                  state.soundEnabled
                    ? 'border-white/25 bg-white/10 hover:bg-white/20 text-white'
                    : 'border-rose-400/70 bg-rose-500/25 hover:bg-rose-500/35 text-rose-100'
                }`}
              >
                {state.soundEnabled ? (
                  <Volume2 className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-amber-300" />
                ) : (
                  <VolumeX className="w-4 h-4 sm:w-[18px] sm:h-[18px] text-rose-300" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  unlockAudioContext();
                  if (
                    state.activePage === 'forex' ||
                    state.activePage === 'gold' ||
                    state.activePage === 'fuel'
                  ) {
                    const resetSec =
                      state.activePage === 'gold'
                        ? 20
                        : state.activePage === 'forex'
                          ? 45
                          : 60;
                    countdownRef.current = {
                      ...countdownRef.current,
                      [state.activePage]: resetSec,
                    };
                    setAssetCountdown({...countdownRef.current});
                    void fetchAssetData(state.activePage, {forceUpdate: true});
                  } else {
                    countdownRef.current = {forex: 45, gold: 20, fuel: 60};
                    setAssetCountdown({forex: 45, gold: 20, fuel: 60});
                    fetchAllAssetsIndependently(undefined, true);
                  }
                }}
                disabled={
                  state.activePage === 'forex'
                    ? refreshingAsset.forex
                    : state.activePage === 'gold'
                      ? refreshingAsset.gold
                      : state.activePage === 'fuel'
                        ? refreshingAsset.fuel
                        : isRefreshing
                }
                aria-label={
                  state.activePage === 'forex'
                    ? t('ទាញអត្រាថ្មី', 'Refresh Rates')
                    : state.activePage === 'gold'
                      ? t('ទាញមាសថ្មី', 'Refresh Gold')
                      : state.activePage === 'fuel'
                        ? t('ទាញប្រេងថ្មី', 'Refresh Fuel')
                        : t('ទាញទិន្នន័យថ្មី', 'Refresh All')
                }
                title={
                  state.activePage === 'forex'
                    ? t('ទាញអត្រាថ្មី', 'Refresh Rates')
                    : state.activePage === 'gold'
                      ? t('ទាញមាសថ្មី', 'Refresh Gold')
                      : state.activePage === 'fuel'
                        ? t('ទាញប្រេងថ្មី', 'Refresh Fuel')
                        : t('ទាញទិន្នន័យថ្មី', 'Refresh All')
                }
                className="inline-flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-60 text-slate-950 shadow-sm transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw
                  className={`w-4 h-4 sm:w-[18px] sm:h-[18px] ${
                    (
                      state.activePage === 'forex'
                        ? refreshingAsset.forex
                        : state.activePage === 'gold'
                          ? refreshingAsset.gold
                          : state.activePage === 'fuel'
                            ? refreshingAsset.fuel
                            : isRefreshing
                    )
                      ? 'animate-spin'
                      : ''
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Frozen Horizontal Scroll Bar Page Switcher: អត្រា, មាស, ប្រេង, ផ្សេងៗ */}
          <div
            role="tablist"
            aria-label="របាប្ដូរទំព័រ"
            className="flex flex-nowrap items-center gap-1.5 sm:gap-2 overflow-x-auto bg-slate-950/55 backdrop-blur-md p-1 rounded-xl border border-white/15"
          >
            {[
              {
                id: 'forex',
                label: t('អត្រា', 'Rates'),
                activeClass:
                  'bg-indigo-600 text-white shadow-md shadow-indigo-600/30 border-indigo-400',
                idleClass:
                  'text-slate-100 hover:bg-white/10 border-transparent',
              },
              {
                id: 'gold',
                label: t('មាស', 'Gold'),
                activeClass:
                  'bg-amber-400 text-slate-950 font-extrabold shadow-md shadow-amber-400/30 border-amber-300',
                idleClass:
                  'text-slate-100 hover:bg-white/10 border-transparent',
              },
              {
                id: 'fuel',
                label: t('ប្រេង', 'Fuel'),
                activeClass:
                  'bg-teal-500 text-slate-950 font-extrabold shadow-md shadow-teal-500/30 border-teal-300',
                idleClass:
                  'text-slate-100 hover:bg-white/10 border-transparent',
              },
              {
                id: 'info',
                label: t('ផ្សេងៗ', 'More'),
                activeClass:
                  'bg-purple-600 text-white shadow-md shadow-purple-600/30 border-purple-400',
                idleClass:
                  'text-slate-100 hover:bg-white/10 border-transparent',
              },
            ].map((item) => {
              const active = state.activePage === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() =>
                    handleSelectPage(item.id as MarketState['activePage'])
                  }
                  className={`flex-1 min-w-[78px] shrink-0 px-3.5 py-2 rounded-lg text-sm sm:text-base font-bold transition-all border cursor-pointer text-center whitespace-nowrap ${
                    active ? item.activeClass : item.idleClass
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Frozen Live Price Ticker Strip with motion entry animations & pulse indicators */}
        <LivePriceTickerBar
          lang={lang}
          anyRefreshing={
            isRefreshing ||
            refreshingAsset.forex ||
            refreshingAsset.gold ||
            refreshingAsset.fuel
          }
          lastUpdatedLabel={
            state.goldUpdatedAt || state.forexUpdatedAt || state.fuelUpdatedAt
          }
          onSelectPage={(page) => handleSelectPage(page)}
          entries={[
            {
              id: 'usdkhr',
              targetPage: 'forex',
              label: 'USD/KHR',
              value: state.interRate,
              formatted:
                state.interRate !== null ? state.interRate.toFixed(2) : '--',
              unit: '៛',
              changePct: state.fxChangePct,
              isOpen: isAssetMarketOpen('forex', nowMs),
              isRefreshing: refreshingAsset.forex,
            },
            {
              id: 'acleda',
              targetPage: 'forex',
              label: 'ACLEDA',
              value: state.acledaSell,
              formatted:
                state.acledaBuy !== null && state.acledaSell !== null
                  ? `${state.acledaBuy}/${state.acledaSell}`
                  : state.acledaSell !== null
                    ? `${state.acledaSell}`
                    : '--',
              unit: '៛',
              isOpen: isAssetMarketOpen('forex', nowMs),
              isRefreshing: refreshingAsset.forex,
            },
            {
              id: 'xauusd',
              targetPage: 'gold',
              label: 'XAU/USD',
              value: state.goldOz,
              formatted:
                state.goldOz !== null
                  ? `$${state.goldOz.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`
                  : '--',
              unit: '/oz',
              isOpen: isAssetMarketOpen('gold', nowMs),
              isRefreshing: refreshingAsset.gold,
            },
            {
              id: 'brent',
              targetPage: 'fuel',
              label: 'BRENT',
              value: state.brentOil,
              formatted:
                state.brentOil !== null ? `$${state.brentOil.toFixed(2)}` : '--',
              isOpen: isAssetMarketOpen('fuel', nowMs),
              isRefreshing: refreshingAsset.fuel,
            },
            {
              id: 'wti',
              targetPage: 'fuel',
              label: 'WTI',
              value: state.wtiOil,
              formatted:
                state.wtiOil !== null ? `$${state.wtiOil.toFixed(2)}` : '--',
              isOpen: isAssetMarketOpen('fuel', nowMs),
              isRefreshing: refreshingAsset.fuel,
            },
            {
              id: 'khfuel',
              targetPage: 'fuel',
              label: lang === 'en' ? 'KH FUEL' : 'សាំង KH',
              value: state.khGasoline,
              formatted:
                state.khGasoline !== null
                  ? `${state.khGasoline.toLocaleString('en-US')}`
                  : '--',
              unit: '៛',
              secondary:
                state.khDiesel !== null
                  ? `/ ${state.khDiesel.toLocaleString('en-US')}៛`
                  : null,
              isOpen: isAssetMarketOpen('fuel', nowMs),
              isRefreshing: refreshingAsset.fuel,
            },
            {
              id: 'dxy',
              targetPage: 'forex',
              label: 'DXY',
              value: state.dxyPrice,
              formatted:
                state.dxyPrice !== null ? state.dxyPrice.toFixed(2) : '--',
              changePct: state.dxyChangePct,
              isOpen: isAssetMarketOpen('forex', nowMs),
              isRefreshing: refreshingAsset.forex,
            },
          ]}
        />
      </header>

      {/* Live Macroeconomic & Financial News Ticker with Search Grounding (Cambodia & Global) */}
      <MacroNewsTicker />

      {/* Scrollable Control Toolbar (Theme, Language, View Mode, Auto-Refresh, Speech Sound, Chart Controls) */}
      <div className="bg-slate-100/90 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 space-y-2.5">
          {/* ROW 1: Single Horizontal Row for System Utilities & Timestamp (No multi-line wrapping) */}
          <div className="flex flex-nowrap items-center justify-between gap-1.5 overflow-x-auto py-0.5">
            <div className="flex flex-nowrap items-center gap-1.5 shrink-0">
              {/* Theme Toggle Button */}
              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label="ប្តូរពណ៌ផ្ទៃ"
                className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                {isDark ? (
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-slate-700" />
                )}
              </button>

              {/* In-App PWA Install Button (Auto-hides when installed in standalone mode) */}
              <PWAInstallButton lang={lang} />

              {/* Khmer / English Language Switcher */}
              <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    updateState((prev) => ({...prev, language: 'km'}))
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    lang === 'km'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Languages className="w-3 h-3" />
                  <span>ខ្មែរ</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateState((prev) => ({...prev, language: 'en'}))
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    lang === 'en'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>EN</span>
                </button>
              </div>

              {/* Mobile vs Desktop View Mode Switcher */}
              <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    updateState((prev) => ({...prev, viewMode: 'desktop'}))
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    !isMobileView
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateState((prev) => ({...prev, viewMode: 'mobile'}))
                  }
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    isMobileView
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  <span>Mobile</span>
                </button>
              </div>

              {/* Independent Auto-Refresh Toggle (Auto-pauses when market is CLOSED) */}
              {(() => {
                const activeMarketOpen =
                  nowMs === 0
                    ? true
                    : state.activePage === 'gold'
                      ? isAssetMarketOpen('gold', nowMs)
                      : state.activePage === 'fuel'
                        ? isAssetMarketOpen('fuel', nowMs)
                        : state.activePage === 'forex'
                          ? isAssetMarketOpen('forex', nowMs)
                          : isAssetMarketOpen('forex', nowMs) ||
                            isAssetMarketOpen('gold', nowMs) ||
                            isAssetMarketOpen('fuel', nowMs);
                return (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !autoRefreshEnabled;
                      setAutoRefreshEnabled(next);
                      countdownRef.current = {forex: 45, gold: 20, fuel: 60};
                      setAssetCountdown({forex: 45, gold: 20, fuel: 60});
                      showToast(
                        next
                          ? 'បានបើកការទាញស្វ័យប្រវត្តិ (ផ្អាកដោយស្វ័យប្រវត្តិពេលផ្សារបិទ)'
                          : 'បានបិទ Auto-Refresh ស្វ័យប្រវត្តិ',
                        'info'
                      );
                    }}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 font-mono tabular-nums ${
                      !autoRefreshEnabled
                        ? 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                        : activeMarketOpen
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          : 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <Timer className="w-3 h-3" />
                    <span>
                      {!autoRefreshEnabled
                        ? 'Auto: បិទ'
                        : !activeMarketOpen
                          ? t('Auto: ផ្អាក (ផ្សារបិទ)', 'Auto: Paused (Closed)')
                          : state.activePage === 'gold'
                            ? `Auto មាស: ${assetCountdown.gold}s`
                            : state.activePage === 'fuel'
                              ? `Auto ប្រេង: ${assetCountdown.fuel}s`
                              : `Auto អត្រា: ${assetCountdown.forex}s`}
                    </span>
                  </button>
                );
              })()}

              {/* Speech-to-Speak Sound Alert Toggle */}
              <button
                type="button"
                onClick={() => {
                  unlockAudioContext();
                  const nextSound = !state.soundEnabled;
                  updateState((prev) => ({...prev, soundEnabled: nextSound}));
                  if (nextSound) {
                    const speechAsset: MarketSpeechAsset =
                      state.activePage === 'gold'
                        ? 'gold'
                        : state.activePage === 'fuel'
                          ? 'fuel'
                          : 'forex';
                    playMarketRingtone('up', speechAsset);
                  } else {
                    stopMarketSpeech();
                  }
                  showToast(
                    nextSound
                      ? 'បានបើកសម្លេងអានជូនដំណឹង (Speech-to-Speak)'
                      : 'បានបិទសម្លេងអានជូនដំណឹង',
                    'info'
                  );
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  state.soundEnabled
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400'
                }`}
              >
                {state.soundEnabled ? (
                  <Volume2 className="w-3 h-3" />
                ) : (
                  <VolumeX className="w-3 h-3" />
                )}
                <span>
                  {state.soundEnabled
                    ? t('សម្លេងអាន: បើក', 'Voice: ON')
                    : t('សម្លេងអាន: បិទ', 'Voice: OFF')}
                </span>
              </button>

              {/* Test Speech-to-Speak Alert Button */}
              <button
                type="button"
                onClick={() => {
                  unlockAudioContext();
                  const speechAsset: MarketSpeechAsset =
                    state.activePage === 'gold'
                      ? 'gold'
                      : state.activePage === 'fuel'
                        ? 'fuel'
                        : 'forex';
                  const phrase =
                    speechAsset === 'gold'
                      ? 'gold price'
                      : speechAsset === 'fuel'
                        ? 'oil price'
                        : 'exchange rate';
                  playMarketRingtone('alert', speechAsset);
                  showToast(`🔊 កំពុងអាន៖ "${phrase}"`, 'success');
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 text-slate-700 dark:text-slate-200"
              >
                <BellRing className="w-3 h-3 text-amber-500" />
                <span>{t('សាកសម្លេង', 'Test Voice')}</span>
              </button>

              {/* Account Role Badge */}
              <button
                type="button"
                onClick={() => {
                  handleSelectPage('info');
                  setActiveInfoTab('access');
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isOwner
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : user
                      ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                <span>
                  {isOwner
                    ? 'ម្ចាស់ (Owner)'
                    : user
                      ? 'អ្នកមើល (Viewer)'
                      : 'គណនី / សិទ្ធិ'}
                </span>
              </button>

              {/* Rate Settings Button */}
              <button
                type="button"
                onClick={handleOpenSettings}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{t('កំណត់អត្រា', 'Admin Rates')}</span>
              </button>
            </div>

            {/* Active Page Full Date + Time Readout on the Same Row */}
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0 pl-2">
              <span className="font-sans">
                {t('អាប់ដេតឯករាជ្យ', 'Independent Live')}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {state.activePage === 'gold'
                  ? state.goldUpdatedAt || '--/--/---- --:--:--'
                  : state.activePage === 'fuel'
                    ? state.fuelUpdatedAt || '--/--/---- --:--:--'
                    : state.forexUpdatedAt || '--/--/---- --:--:--'}
              </span>
            </div>
          </div>

          {/* ROW 2: Single Horizontal Scrollable Row Combining Line/Candle + 1h/4h/1D/1M + ICT Toggles */}
          {state.activePage !== 'info' && (
            <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5">
              {/* Group A: Line vs Candlestick */}
              <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    updateState((prev) => ({...prev, chartType: 'line'}))
                  }
                  className={`py-1 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    state.chartType === 'line'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t('បន្ទាត់ (Line)', 'Line')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateState((prev) => ({
                      ...prev,
                      chartType: 'candlestick',
                    }))
                  }
                  className={`py-1 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    state.chartType === 'candlestick'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t('ទៀនជប៉ុន (Candle)', 'Candle')}
                </button>
              </div>

              {/* Group B: Timeframes 1h, 4h, 1D, 1W, 1M, 1Y */}
              <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5 gap-0.5 font-mono tabular-nums shrink-0">
                {(['1h', '4h', '1d', '1w', '1M', '1y'] as const).map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => handleSelectTimeframe(tf)}
                    className={`py-1 px-2.5 rounded-md text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      state.timeframe === tf
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tf === '1d'
                      ? '1D'
                      : tf === '1w'
                        ? '1W'
                        : tf === '1y'
                          ? '1Y'
                          : tf}
                  </button>
                ))}
              </div>

              {/* Group C: ICT Master & Overlays on the Same Horizontal Row */}
              <div className="inline-flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleIct('ictEnabled')}
                  className={`py-1 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    state.ictEnabled
                      ? 'border-blue-500/60 bg-blue-600/15 text-blue-600 dark:text-blue-400'
                      : 'border-slate-300 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  ICT: {state.ictEnabled ? t('បើក', 'ON') : t('បិទ', 'OFF')}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleIct('ictShowSweep')}
                  className={`py-1 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    state.ictEnabled && state.ictShowSweep
                      ? 'border-blue-500/60 bg-blue-600/15 text-blue-600 dark:text-blue-400'
                      : 'border-slate-300 dark:border-slate-700 text-slate-400'
                  }`}
                >
                  Liquidity Sweep
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleIct('ictShowFvg')}
                  className={`py-1 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    state.ictEnabled && state.ictShowFvg
                      ? 'border-blue-500/60 bg-blue-600/15 text-blue-600 dark:text-blue-400'
                      : 'border-slate-300 dark:border-slate-700 text-slate-400'
                  }`}
                >
                  FVG (BISI/SIBI)
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleIct('ictShowOb')}
                  className={`py-1 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    state.ictEnabled && state.ictShowOb
                      ? 'border-blue-500/60 bg-blue-600/15 text-blue-600 dark:text-blue-400'
                      : 'border-slate-300 dark:border-slate-700 text-slate-400'
                  }`}
                >
                  Order Block
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleIct('ictShowKillzone')}
                  className={`py-1 px-2.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    state.ictEnabled && state.ictShowKillzone
                      ? 'border-blue-500/60 bg-blue-600/15 text-blue-600 dark:text-blue-400'
                      : 'border-slate-300 dark:border-slate-700 text-slate-400'
                  }`}
                >
                  Killzone
                </button>
              </div>
            </div>
          )}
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
        {/* Subtle Live Fetch Progress Bar */}
        {isRefreshing && (
          <div
            aria-label={t('កំពុងទាញយកទិន្នន័យទីផ្សារ...', 'Refreshing live market data...')}
            className="h-1 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800/80"
          >
            <motion.div
              className="h-full w-1/3 rounded-full bg-gradient-to-r from-blue-500 via-sky-400 to-emerald-400"
              initial={{x: '-100%'}}
              animate={{x: '320%'}}
              transition={{duration: 1.25, repeat: Infinity, ease: 'easeInOut'}}
            />
          </div>
        )}

        {/* Initial Market Data Loading Skeleton (shown briefly until first live quotes arrive) */}
        {isRefreshing &&
          state.interRate === null &&
          state.goldOz === null &&
          state.brentOil === null &&
          state.activePage !== 'info' && (
            <div
              aria-busy="true"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5"
            >
              {Array.from({length: 4}).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 shadow-sm"
                >
                  <div className="flex items-center justify-between">
                    <div className="h-3 w-20 rounded bg-slate-200 dark:bg-slate-800 animate-pulse" />
                    <div className="h-4 w-4 rounded bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
                  </div>
                  <div className="h-7 w-28 rounded-md bg-slate-200 dark:bg-slate-800 animate-pulse" />
                  <div className="h-2.5 w-36 rounded bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
                </div>
              ))}
            </div>
          )}

        <motion.div
          key={state.activePage}
          initial={{opacity: 0, y: 8}}
          animate={{opacity: 1, y: 0}}
          transition={{duration: 0.22, ease: [0.16, 1, 0.3, 1]}}
          className="space-y-5"
        >
        {/* Compact Single-Countdown Market Bar (Open/Close Schedule Cards Auto-Hidden by Default) */}
        {state.activePage !== 'info' &&
          (() => {
            const sessionInfo = computeAssetMarketSession(
              state.activePage,
              nowMs,
              lang
            );
            const pageAccentBorder =
              state.activePage === 'forex'
                ? 'border-indigo-500/40 dark:border-indigo-500/40'
                : state.activePage === 'gold'
                  ? 'border-amber-500/40 dark:border-amber-500/40'
                  : 'border-teal-500/40 dark:border-teal-500/40';

            const intlStatusStyles =
              sessionInfo.intlStatus === 'OPEN'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : sessionInfo.intlStatus === 'BREAK'
                  ? 'bg-amber-500 text-slate-950 font-extrabold border-amber-400'
                  : 'bg-rose-600 text-white border-rose-500';

            const progressBarColor =
              sessionInfo.intlStatus === 'OPEN'
                ? 'bg-emerald-500'
                : sessionInfo.intlStatus === 'BREAK'
                  ? 'bg-amber-500'
                  : 'bg-rose-500';

            return (
              <section
                aria-label="របារាប់ថយក្រោយម៉ោងផ្សារ"
                className={`rounded-xl bg-white dark:bg-slate-900 border ${pageAccentBorder} px-3.5 py-2.5 shadow-sm space-y-2`}
              >
                {/* Compact Single-Row Bar with ONLY ONE Countdown */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${intlStatusStyles}`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          sessionInfo.intlStatus === 'OPEN'
                            ? 'bg-white animate-pulse'
                            : sessionInfo.intlStatus === 'BREAK'
                              ? 'bg-slate-950 animate-pulse'
                              : 'bg-white'
                        }`}
                      />
                      <span>{sessionInfo.intlBadgeText}</span>
                    </span>
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {sessionInfo.intlTitle}
                    </span>
                  </div>

                  {/* Single Countdown Display + Toggle Button for Auto-Hidden Schedule Cards */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg border text-xs sm:text-sm ${
                        sessionInfo.intlStatus === 'OPEN'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/10 border-rose-500/40 text-rose-600 dark:text-rose-300'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span className="font-medium text-xs text-slate-600 dark:text-slate-300">
                        {sessionInfo.primaryCountdownLabel}
                      </span>
                      <span className="font-extrabold font-mono tabular-nums">
                        {hydrated ? sessionInfo.primaryCountdownStr : '--:--:--'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setShowMarketScheduleCards((prev) => !prev)
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <span>
                        {showMarketScheduleCards
                          ? t('លាក់ម៉ោងផ្សារ', 'Hide Hours')
                          : t('ម៉ោងផ្សារ', 'Hours')}
                      </span>
                      {showMarketScheduleCards ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Thin Progress Bar */}
                <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${progressBarColor}`}
                    style={{
                      width: `${hydrated ? sessionInfo.progressPct : 0}%`,
                    }}
                  />
                </div>

                {/* Auto-Hidden Schedule Info (Hidden by default; auto-collapses after 8 seconds if opened) */}
                {showMarketScheduleCards && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('ម៉ោងផ្សារបើក (ICT)', 'Open Hours (ICT)')}
                      </div>
                      <div className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                        {sessionInfo.scheduleSummary}
                      </div>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('ម៉ោងបិទ / ឈប់សម្រាក', 'Break & Close Hours')}
                      </div>
                      <div className="font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
                        {sessionInfo.breakSummary}
                      </div>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {sessionInfo.localTitle}
                      </div>
                      <div className="font-semibold text-slate-700 dark:text-slate-200 mt-0.5">
                        {sessionInfo.localScheduleText}
                      </div>
                    </div>
                  </div>
                )}
              </section>
            );
          })()}

        {/* Dedicated Per-Page Independent Update Date+Time & Threshold Condition Strip */}
        {(state.activePage === 'forex' ||
          state.activePage === 'gold' ||
          state.activePage === 'fuel') &&
          (() => {
            const page = state.activePage;
            const pageTitle =
              page === 'forex'
                ? t('អត្រាប្ដូរប្រាក់', 'Forex Rates')
                : page === 'gold'
                  ? t('មាស', 'Gold')
                  : t('ប្រេង', 'Fuel');
            const updatedAt =
              page === 'forex'
                ? state.forexUpdatedAt
                : page === 'gold'
                  ? state.goldUpdatedAt
                  : state.fuelUpdatedAt;
            const lastDelta =
              page === 'forex'
                ? state.forexLastDelta
                : page === 'gold'
                  ? state.goldLastDelta
                  : state.fuelLastDelta;
            const checkedAt = lastCheckedAt[page];
            const assetBusy = refreshingAsset[page];
            const accentClass =
              page === 'forex'
                ? 'border-indigo-500/35 bg-indigo-50/70 dark:bg-indigo-950/25 text-indigo-800 dark:text-indigo-200'
                : page === 'gold'
                  ? 'border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200'
                  : 'border-teal-500/35 bg-teal-50/70 dark:bg-teal-950/25 text-teal-800 dark:text-teal-200';
            const btnAccentClass =
              page === 'forex'
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                : page === 'gold'
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                  : 'bg-teal-600 hover:bg-teal-500 text-white';

            return (
              <section
                aria-label={`កាលបរិច្ឆេទ និងលក្ខខណ្ឌអាប់ដេត ${pageTitle}`}
                className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs ${accentClass}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <CalendarClock className="w-4 h-4 shrink-0" />
                  <span className="font-bold">
                    {t(
                      `អាប់ដេត${pageTitle}ចុងក្រោយ៖`,
                      `${pageTitle} Last Updated:`
                    )}
                  </span>
                  <span className="font-mono tabular-nums font-bold px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/80 border border-slate-300/60 dark:border-slate-700">
                    {updatedAt || t('កំពុងទាញទិន្នន័យ...', 'Fetching...')}
                  </span>
                  {lastDelta && (
                    <span className="px-2 py-0.5 rounded-md bg-white/70 dark:bg-slate-900/70 border border-slate-300/50 dark:border-slate-700 font-mono text-[11px]">
                      {lastDelta}
                    </span>
                  )}
                  <span className="text-[11px] opacity-75 font-mono tabular-nums">
                    ({t('ពិនិត្យ៖', 'Checked:')} {checkedAt})
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {page === 'forex' && (
                    <div className="inline-flex flex-wrap items-center gap-2 text-[11px] font-medium">
                      <label className="inline-flex items-center gap-1">
                        <span>{t('ACLEDA ≥', 'ACLEDA ≥')}</span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={state.acledaMinChangeKhr ?? 1}
                          onChange={(e) => {
                            const v = Math.max(1, Number(e.target.value) || 1);
                            updateState((prev) => ({
                              ...prev,
                              acledaMinChangeKhr: v,
                            }));
                          }}
                          className="w-12 px-1.5 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs text-center"
                        />
                        <span>៛</span>
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <span>{t('Forex ≥', 'Forex ≥')}</span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={state.forexMinChangeKhr}
                          onChange={(e) => {
                            const v = Math.max(1, Number(e.target.value) || 1);
                            updateState((prev) => ({
                              ...prev,
                              forexMinChangeKhr: v,
                            }));
                          }}
                          className="w-14 px-1.5 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs text-center"
                        />
                        <span>៛</span>
                      </label>
                    </div>
                  )}

                  {page === 'gold' && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium">
                      <span>{t('លក្ខខណ្ឌអាប់ដេត៖ ≥ $', 'Trigger ≥ $')}</span>
                      <input
                        type="number"
                        min={0}
                        step={0.1}
                        value={state.goldMinChangeUsd}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          updateState((prev) => ({
                            ...prev,
                            goldMinChangeUsd: v,
                          }));
                        }}
                        className="w-16 px-1.5 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs text-center"
                      />
                      <span>/oz</span>
                    </label>
                  )}

                  {page === 'fuel' && (
                    <div className="inline-flex flex-wrap items-center gap-2 text-[11px] font-medium">
                      <label className="inline-flex items-center gap-1">
                        <span>Brent/WTI ≥ $</span>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={state.oilMinChangeUsd}
                          onChange={(e) => {
                            const v = Math.max(0, Number(e.target.value) || 0);
                            updateState((prev) => ({
                              ...prev,
                              oilMinChangeUsd: v,
                            }));
                          }}
                          className="w-14 px-1.5 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs text-center"
                        />
                      </label>
                      <label className="inline-flex items-center gap-1">
                        <span>{t('កម្ពុជា ≥', 'KH ≥')}</span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={state.fuelMinChangeKhr}
                          onChange={(e) => {
                            const v = Math.max(1, Number(e.target.value) || 1);
                            updateState((prev) => ({
                              ...prev,
                              fuelMinChangeKhr: v,
                            }));
                          }}
                          className="w-14 px-1.5 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-mono text-xs text-center"
                        />
                        <span>៛</span>
                      </label>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={assetBusy}
                    onClick={() => {
                      unlockAudioContext();
                      const resetSec =
                        page === 'gold' ? 20 : page === 'forex' ? 45 : 60;
                      countdownRef.current = {
                        ...countdownRef.current,
                        [page]: resetSec,
                      };
                      setAssetCountdown({...countdownRef.current});
                      void fetchAssetData(page, {forceUpdate: true});
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${btnAccentClass}`}
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${assetBusy ? 'animate-spin' : ''}`}
                    />
                    <span>{t(`អាប់ដេតតែ${pageTitle}`, `Update ${pageTitle}`)}</span>
                  </button>
                </div>
              </section>
            );
          })()}

        {/* Cross-Page AI Risk Filter & Signal Pause Banner */}
        {(state.activePage === 'forex' ||
          state.activePage === 'gold' ||
          state.activePage === 'fuel') && (
          <AiRiskBanner
            page={state.activePage}
            state={state}
            effectiveSignalPaused={effectiveSignalPaused}
            pauseReasonKm={effectivePauseReasonKm}
            upcomingEvent={upcomingRedEvent}
            aiLoading={aiLoading}
            onRunAiAnalysis={() => void handleRunAiAnalysis()}
            onChangeOverride={(mode) =>
              updateState((prev) => ({...prev, aiSignalPauseOverride: mode}))
            }
            onOpenRiskCenter={() => {
              updateState((prev) => ({...prev, activePage: 'info'}));
              setActiveInfoTab('ai_risk');
            }}
          />
        )}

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

                {/* Card 2: Cambodia Tael (តម្លឹង) with Inline Local Spread & KHR Conversion */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      តម្លៃមាសគិតជាតម្លឹង (37.5g ≈ 1.20565 oz)
                    </span>
                    <span>មាសគីឡូ 99.99% (24K)</span>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      គណនាស្វ័យប្រវត្តិ × អត្រា USD/KHR (
                      {effectiveUsdKhr
                        ? `${effectiveUsdKhr.toLocaleString()} ៛`
                        : '--'}
                      )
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
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    <span>
                      {taelPrice !== null && effectiveUsdKhr !== null
                        ? `${Math.round(taelPrice * effectiveUsdKhr).toLocaleString('en-US')} ៛ / តម្លឹង`
                        : '--'}
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-sans text-slate-400">
                      <span>គម្លាតហាង ($):</span>
                      <input
                        type="number"
                        step="1"
                        value={state.khGoldPremiumPerTael}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          updateState((prev) => ({
                            ...prev,
                            khGoldPremiumPerTael: isFinite(v) ? v : 0,
                          }));
                        }}
                        className="w-16 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-900 dark:text-amber-300"
                      />
                    </label>
                  </div>
                </div>

                {/* Card 3: Cambodia Chi (ជី) & UTC+7 ICT Killzones / 4H-1D Bias */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      តម្លៃមាសគិតជាជី (3.75g) & ICT Bias
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        goldLiquidityPools.bias === 'BULLISH'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : goldLiquidityPools.bias === 'BEARISH'
                            ? 'bg-rose-500/15 text-rose-400'
                            : 'bg-slate-700/50 text-slate-300'
                      }`}
                    >
                      4H/1D Bias: {goldLiquidityPools.bias}
                    </span>
                  </div>
                  <div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      1 តម្លឹង = 10 ជី · {killzoneObj.label}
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
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
                    <div>
                      {chiPrice !== null && effectiveUsdKhr !== null
                        ? `ប្រាក់រៀល: ${Math.round(chiPrice * effectiveUsdKhr).toLocaleString('en-US')} ៛ / ជី`
                        : '--'}
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-sky-300">
                        Asian 07-12
                      </span>
                      <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-amber-300">
                        London 14-17
                      </span>
                      <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-emerald-300">
                        NY 19-22 (UTC+7)
                      </span>
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* FUEL KPI GROUP */}
            {state.activePage === 'fuel' && (
              <>
                {/* Card 1: Cambodia Gasoline (EA92 Regular & EA95 Super) */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-amber-600 dark:text-amber-400">
                      សាំងកម្ពុជា (EA92 & EA95)
                    </span>
                    <span className="truncate">
                      {state.khFuelSource || 'ក្រសួងពាណិជ្ជកម្ម (MOC)'}
                      {state.khFuelAsOf ? ` · ${state.khFuelAsOf}` : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        សាំងធម្មតា (EA92)
                      </div>
                      <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums mt-0.5">
                        {state.khGasoline !== null
                          ? `${state.khGasoline.toLocaleString()} ៛`
                          : '--'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {state.khGasoline !== null && activeUsdRate !== null
                          ? `≈ $${(state.khGasoline / activeUsdRate).toFixed(2)} / លីត្រ`
                          : '--'}
                      </div>
                    </div>
                    <div className="border-l border-slate-200 dark:border-slate-800 pl-3">
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                        សាំងស៊ុបពែរ (EA95)
                      </div>
                      <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
                        {state.khGasolineSuper !== null
                          ? `${state.khGasolineSuper.toLocaleString()} ៛`
                          : '--'}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {state.khGasolineSuper !== null && activeUsdRate !== null
                          ? `≈ $${(state.khGasolineSuper / activeUsdRate).toFixed(2)} / លីត្រ`
                          : '--'}
                      </div>
                    </div>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800/80">
                    {activeUsdRate !== null
                      ? `គណនាតាម USD/KHR ស្នូល: ${activeUsdRate.toLocaleString()} ៛`
                      : 'មិនទាន់មានទិន្នន័យ'}
                  </div>
                </div>

                {/* Card 2: Cambodia Diesel */}
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                      ប្រេងម៉ាស៊ូត (Cambodia Diesel)
                    </span>
                    <span className="truncate">
                      {state.khFuelSource || 'ក្រសួងពាណិជ្ជកម្ម (MOC)'}
                      {state.khFuelAsOf ? ` · ${state.khFuelAsOf}` : ''}
                    </span>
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
                      ? `≈ $${(state.khDiesel / activeUsdRate).toFixed(2)} / លីត្រ (USD/KHR: ${activeUsdRate.toLocaleString()} ៛)`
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
                    ក្រាបអត្រាប្តូរប្រាក់ Forex អន្តរជាតិ (USD/KHR OHLC & ICT Zones) ធៀបនឹងអេស៊ីលីដា
                  </h2>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    {state.ictEnabled && state.ictShowKillzone && (
                      <>
                        <span className="text-indigo-600 dark:text-indigo-400 font-medium">
                          {killzoneObj.label}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span className="inline-flex items-center gap-1">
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
                </div>
                <MarketChart
                  labels={state.rateLabels}
                  chartType={state.chartType}
                  primaryLabel="Forex USD/KHR"
                  primarySeries={state.interSeries}
                  primaryColor="#3b82f6"
                  primaryOhlc={state.interOhlc}
                  extraLines={forexExtraLines}
                  horizontalLevels={forexHorizontalLevels}
                  shadedZones={forexShadedZones}
                  decimals={2}
                  enableTechnicalControls
                  defaultShowEma
                  defaultShowRsi
                />
              </div>
            )}

            {/* FOREX AUTOMATED ICT + FVG BUY/SELL SIGNAL PANEL */}
            {state.activePage === 'forex' && (
              <div className="lg:col-span-2">
                <IctFvgAutoSignalPanel
                  signal={forexIctSignal}
                  timeframe={state.timeframe}
                  signalPaused={effectiveSignalPaused}
                  pauseReasonKm={effectivePauseReasonKm}
                  showLevelsOnChart={showSignalLevelsOnChart}
                  onToggleLevelsOnChart={() =>
                    setShowSignalLevelsOnChart((v) => !v)
                  }
                  onSendTelegramSignal={(msg) =>
                    void handleSendTelegramMessage(msg)
                  }
                  isSendingTelegram={isSendingTelegram}
                />
              </div>
            )}

            {/* FOREX UNIFIED EXTENSION: ACLEDA vs NBC + Major FX, DXY (EMA 20/50 & RSI 14) & Multi-Currency Converter */}
            {state.activePage === 'forex' && (
              <div className="lg:col-span-2 space-y-4">
                <ForexDxyMultiConverterSection
                  state={state}
                  effectiveUsdKhr={effectiveUsdKhr}
                />
                <HistoricalPriceChart
                  defaultMode="forex"
                  goldPremiumPerTael={state.khGoldPremiumPerTael}
                />
              </div>
            )}

            {/* GOLD CHARTS (International XAU/USD + Cambodia Tael/Chi) */}
            {state.activePage === 'gold' && (
              <>
                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h2 className="text-sm sm:text-base font-semibold">
                      ក្រាបតម្លៃមាសអន្តរជាតិ (XAU/USD OHLC · EMA · RSI & ICT/FVG)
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
                    enableTechnicalControls
                    defaultShowEma
                    defaultShowRsi
                  />
                </div>

                <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <h2 className="text-sm sm:text-base font-semibold">
                      ក្រាបតម្លៃមាសក្នុងប្រទេសកម្ពុជា ($ / តម្លឹង និង ជី · EMA & RSI)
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
                    enableTechnicalControls
                    defaultShowEma
                    defaultShowRsi
                  />
                </div>

                {/* GOLD AUTOMATED ICT + FVG BUY/SELL SIGNAL PANEL */}
                <div className="lg:col-span-2">
                  <IctFvgAutoSignalPanel
                    signal={goldIctSignal}
                    timeframe={state.timeframe}
                    signalPaused={effectiveSignalPaused}
                    pauseReasonKm={effectivePauseReasonKm}
                    showLevelsOnChart={showSignalLevelsOnChart}
                    onToggleLevelsOnChart={() =>
                      setShowSignalLevelsOnChart((v) => !v)
                    }
                    onSendTelegramSignal={(msg) =>
                      void handleSendTelegramMessage(msg)
                    }
                    isSendingTelegram={isSendingTelegram}
                    effectiveUsdKhr={effectiveUsdKhr}
                    goldPremiumPerTael={state.khGoldPremiumPerTael}
                  />
                </div>
                <div className="lg:col-span-2 space-y-5">
                  <GoldForexChart
                    locale={state.language === 'en' ? 'en' : 'km'}
                    defaultTf="H1"
                    goldPremiumPerTael={state.khGoldPremiumPerTael}
                    usdKhrOverride={effectiveUsdKhr}
                  />
                  <GoldTrendChart
                    defaultInterval="1w"
                    defaultView="both"
                    goldPremiumPerTael={state.khGoldPremiumPerTael}
                    usdKhrOverride={effectiveUsdKhr}
                  />
                  <HistoricalPriceChart
                    defaultMode="gold"
                    goldPremiumPerTael={state.khGoldPremiumPerTael}
                  />
                </div>
              </>
            )}

            {/* FUEL CHART (Real ICE Brent Crude Oil BZ=F OHLC Candlesticks + EMA & RSI) */}
            {state.activePage === 'fuel' && (
              <div className="lg:col-span-2 rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h2 className="text-sm sm:text-base font-semibold">
                    ក្រាបតម្លៃប្រេងឆៅពិភពលោក (ICE Brent Crude Oil BZ=F · EMA 9/21/50 & RSI 14)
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
                  extraLines={brentExtraLines}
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
                  enableTechnicalControls
                  defaultShowEma
                  defaultShowRsi
                />
              </div>
            )}

            {/* FUEL UNIFIED EXTENSION: EA92 / EA95 / Diesel (KHR/L & USD/L) + AI Next-Round Fuel Forecast */}
            {state.activePage === 'fuel' && (
              <div className="lg:col-span-2">
                <FuelCambodiaAndAiForecastSection
                  state={state}
                  effectiveUsdKhr={effectiveUsdKhr}
                  aiLoading={aiLoading}
                  onRunAiAnalysis={() => void handleRunAiAnalysis()}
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

              {/* ATR Trade Setup Parameters + AI Signal Pause Gate */}
              {effectiveSignalPaused ? (
                <div className="rounded-xl border border-amber-500/45 bg-amber-950/30 p-4 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="font-bold text-amber-300">
                      ⏸ AI Signal Pause សកម្ម — សញ្ញា Entry / SL / TP ត្រូវបានផ្អាកបណ្ដោះអាសន្ន
                    </div>
                    <p className="text-slate-300">{effectivePauseReasonKm}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateState((prev) => ({
                        ...prev,
                        aiSignalPauseOverride: 'FORCE_ACTIVE',
                      }))
                    }
                    className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
                  >
                    បើកមើល Entry ដោយដៃ
                  </button>
                </div>
              ) : (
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
              )}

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

            {/* Dedicated ICT Trading Concepts & Technical Market Analysis Insights Section */}
            <div className="lg:col-span-2">
              <IctTechnicalInsightsSection
                key={`ict-${state.activePage}`}
                state={state}
                defaultAsset={
                  state.activePage === 'gold'
                    ? 'gold'
                    : state.activePage === 'fuel'
                      ? 'fuel'
                      : 'forex'
                }
                allowAssetSwitch={false}
                compact
              />
            </div>

            {/* Strictly Isolated Per-Page Forecast & Market News / Price Drivers Section */}
            <div className="lg:col-span-2 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Left Card: Advance Forecast & Key Price Drivers strictly for current page's asset */}
              <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                    {state.activePage === 'forex'
                      ? t(
                          '🔮 ការវិភាគ និងព្យាករណ៍អត្រាប្តូរប្រាក់ (USD/KHR) ទុកជាមុន',
                          '🔮 Advance Forecast & Analysis: USD/KHR Exchange Rate'
                        )
                      : state.activePage === 'gold'
                        ? t(
                            '🔮 ការវិភាគ និងព្យាករណ៍តម្លៃមាស (XAU/USD & តម្លឹង) ទុកជាមុន',
                            '🔮 Advance Forecast & Analysis: Gold (XAU/USD & Tael)'
                          )
                        : t(
                            '🔮 ការវិភាគ និងព្យាករណ៍តម្លៃប្រេង (Brent/WTI & សាំងកម្ពុជា) ទុកជាមុន',
                            '🔮 Advance Forecast & Analysis: Crude Oil & Cambodia Fuel'
                          )}
                  </h3>
                  <span className="text-xs font-mono px-2.5 py-1 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400 font-semibold">
                    Timeframe: {state.timeframe.toUpperCase()}
                  </span>
                </div>

                {/* Page-Isolated Forecast Metrics */}
                {state.activePage === 'forex' && (
                  <div className="space-y-3 text-xs sm:text-sm">
                    <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 flex items-center justify-between">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        ទិសដៅព្យាករណ៍ USD/KHR បន្ទាប់:
                      </span>
                      <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                        {usdFc.dir}{' '}
                        {usdFc.next !== null
                          ? `→ ${usdFc.next.toFixed(2)} KHR (ទំនុកចិត្ត ${usdFc.conf}%)`
                          : '--'}
                      </span>
                    </div>
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        កត្តាជះឥទ្ធិពលលើការឡើង ឬចុះនៃអត្រាប្តូរប្រាក់ USD/KHR៖
                      </div>
                      <ul className="list-disc list-inside space-y-1.5">
                        <li>
                          <strong>គម្លាត Forex និង ACLEDA Bank៖</strong>{' '}
                          {gap !== null
                            ? `បច្ចុប្បន្នគម្លាត ${gap >= 0 ? '+' : ''}${gap.toFixed(2)} ៛ (${Math.abs(gap) >= 15 ? 'គម្លាតធំ អាចមានការកែតម្រូវអត្រាលក់ចេញ' : 'គម្លាតស្ថិតក្នុងកម្រិតស្ថិរភាព'})`
                            : 'រង់ចាំទិន្នន័យប្រៀបធៀប'}
                        </li>
                        <li>
                          <strong>សន្ទស្សន៍ RSI (14) របស់ USD/KHR៖</strong>{' '}
                          {state.interSeries.length >= 2
                            ? `${calcRSI(state.interSeries, 14).toFixed(1)}% (${calcRSI(state.interSeries, 14) > 65 ? 'តម្រូវការប្រាក់ដុល្លារកំពុងកើនឡើងខ្លាំង' : calcRSI(state.interSeries, 14) < 35 ? 'ប្រាក់រៀលកំពុងឡើងថ្លៃធៀបនឹងដុល្លារ' : 'ចរន្តប្តូរប្រាក់មានតុល្យភាព'})`
                            : '--'}
                        </li>
                        <li>
                          <strong>គោលនយោបាយអត្រាការប្រាក់ Fed & NBC៖</strong> ការប្រែប្រួលអត្រាការប្រាក់ដុល្លារអាមេរិក និងការគ្រប់គ្រងសាច់ប្រាក់រៀលរបស់ធនាគារជាតិនៃកម្ពុជា។
                        </li>
                      </ul>
                    </div>
                  </div>
                )}

                {state.activePage === 'gold' && (
                  <div className="space-y-3 text-xs sm:text-sm">
                    <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        ទិសដៅព្យាករណ៍មាសបន្ទាប់:
                      </span>
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                        {goldFc.dir}{' '}
                        {goldFc.next !== null
                          ? `→ $${goldFc.next.toFixed(2)}/oz | ≈ $${((goldFc.next / 31.1035) * 37.5).toFixed(0)}/តម្លឹង (${goldFc.conf}%)`
                          : '--'}
                      </span>
                    </div>
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        កត្តាជះឥទ្ធិពលលើការឡើង ឬចុះនៃតម្លៃមាស៖
                      </div>
                      <ul className="list-disc list-inside space-y-1.5">
                        <li>
                          <strong>កម្លាំងទិញ/លក់មាស RSI (14)៖</strong>{' '}
                          {rsiGold !== null
                            ? `${rsiGold.toFixed(1)}% (${rsiGold >= 70 ? 'Overbought — ប្រុងប្រយ័ត្នការលក់យកចំណេញរយៈពេលខ្លី' : rsiGold <= 30 ? 'Oversold — ឱកាសប្រមូលទិញនៅតំបន់ Discount' : 'និន្នាការមាសកំពុងធ្វើដំណើរតាមរចនាសម្ព័ន្ធ ICT'})`
                            : '--'}
                        </li>
                        <li>
                          <strong>តំបន់ ICT Dealing Range & FVG៖</strong>{' '}
                          {state.goldSeries.length >= 4
                            ? detectDealingRangeAndMSS(
                                state.goldSeries,
                                2,
                                state.goldOhlc
                              ).desc
                            : '--'}
                        </li>
                        <li>
                          <strong>ទំនាក់ទំនងជាមួយប្រាក់ដុល្លារ និងភូមិសាស្ត្រនយោបាយ៖</strong> នៅពេលសន្ទស្សន៍ដុល្លារ (DXY) ថយចុះ ឬមានភាពតានតឹងសេដ្ឋកិច្ចពិភពលោក តម្រូវការមាសទុកជាទ្រព្យសុវត្ថិភាព (Safe Haven) នឹងកើនឡើង។
                        </li>
                      </ul>
                    </div>
                  </div>
                )}

                {state.activePage === 'fuel' && (
                  <div className="space-y-3 text-xs sm:text-sm">
                    <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/60 flex items-center justify-between">
                      <span className="font-medium text-slate-700 dark:text-slate-200">
                        ទិសដៅព្យាករណ៍ប្រេងឆៅ Brent បន្ទាប់:
                      </span>
                      <span className="font-mono font-bold text-teal-600 dark:text-teal-400">
                        {oilFc.dir}{' '}
                        {oilFc.next !== null
                          ? `→ $${oilFc.next.toFixed(2)}/bbl (ទំនុកចិត្ត ${oilFc.conf}%)`
                          : '--'}
                      </span>
                    </div>
                    <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        កត្តាជះឥទ្ធិពលលើការឡើង ឬចុះនៃតម្លៃប្រេងឥន្ធនៈ៖
                      </div>
                      <ul className="list-disc list-inside space-y-1.5">
                        <li>
                          <strong>ទំនោរប្រេងឆៅពិភពលោក (Brent & WTI)៖</strong>{' '}
                          {state.brentOil !== null
                            ? `Brent បច្ចុប្បន្ន $${state.brentOil.toFixed(2)}/bbl (${fuelTrendingDown ? 'កំពុងថយចុះ ដែលអាចជួយឱ្យតម្លៃសាំង/ម៉ាស៊ូតលក់រាយក្នុងស្រុកធូរថ្លៃនៅវគ្គបន្ទាប់' : 'កំពុងកើនឡើង ដែលអាចដាក់សម្ពាធឱ្យតម្លៃប្រេងលក់រាយឡើងថ្លៃ'})`
                            : '--'}
                        </li>
                        <li>
                          <strong>កម្លាំងទីផ្សារប្រេង RSI (14)៖</strong>{' '}
                          {state.brentSeries.length >= 2
                            ? `${calcRSI(state.brentSeries, 14).toFixed(1)}%`
                            : '--'}
                        </li>
                        <li>
                          <strong>ការសម្រេចចិត្តផលិតកម្ម OPEC+ និងការប្រកាសតម្លៃក្រសួងពាណិជ្ជកម្ម៖</strong> តម្លៃសាំងធម្មតា និងម៉ាស៊ូតនៅកម្ពុជាកែសម្រួលតាមតម្លៃប្រេងអន្តរជាតិ MOPS សិង្ហបុរី និងអត្រាប្តូរប្រាក់ USD/KHR។
                        </li>
                      </ul>
                    </div>
                  </div>
                )}
              </div>

              {/* Right Card: Dedicated Khmer Economic Headlines Section (Strictly Filtered for Current Page) */}
              <div className="rounded-xl p-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Newspaper className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                      {state.activePage === 'forex'
                        ? t(
                            'ព័ត៌មានសេដ្ឋកិច្ចជះឥទ្ធិពលលើអត្រាប្តូរប្រាក់ (USD/KHR & Fed)',
                            'Khmer Economic Headlines: Exchange Rate & Monetary Events'
                          )
                        : state.activePage === 'gold'
                          ? t(
                              'ព័ត៌មានសេដ្ឋកិច្ចជះឥទ្ធិពលលើតម្លៃមាស (Spot Gold XAU/USD)',
                              'Khmer Economic Headlines: Spot Gold & Bullion Events'
                            )
                          : t(
                              'ព័ត៌មានសេដ្ឋកិច្ចជះឥទ្ធិពលលើតម្លៃប្រេង (Brent, WTI & OPEC+)',
                              'Khmer Economic Headlines: Crude Oil, OPEC & Fuel Events'
                            )}
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={isLoadingNews}
                    onClick={() => handleReloadNews(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-xs font-medium cursor-pointer shrink-0"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoadingNews ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {isLoadingNews
                        ? t('កំពុងទាញព័ត៌មាន...', 'Fetching...')
                        : t('ទាញព័ត៌មានថ្មី (RSS)', 'Refresh News')}
                    </span>
                  </button>
                </div>

                {(() => {
                  const targetTag =
                    state.activePage === 'forex'
                      ? 'អត្រាប្តូរប្រាក់'
                      : state.activePage === 'gold'
                        ? 'មាស XAU'
                        : 'ប្រេងឥន្ធនៈ';
                  const pageNews = state.newsItems.filter(
                    (n) => n.tag === targetTag
                  );
                  return pageNews.length === 0 ? (
                    <div className="py-6 text-xs sm:text-sm text-slate-500 leading-relaxed">
                      {isLoadingNews
                        ? t(
                            'កំពុងទាញ និងបកប្រែព័ត៌មានសេដ្ឋកិច្ចផ្ទាល់ជាភាសាខ្មែរ...',
                            'Pulling and translating live economic headlines into Khmer...'
                          )
                        : t(
                            `មិនទាន់មានព័ត៌មានផ្ទាល់សម្រាប់ផ្នែក «${targetTag}» នៅឡើយទេ។ សូមចុចប៊ូតុង «ទាញព័ត៌មានថ្មី (RSS)» ខាងលើ។`,
                            `No live news loaded for ${targetTag} yet. Click "Refresh News" above.`
                          )}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {pageNews.map((n, idx) => {
                        const impactBadge =
                          n.impact === 'UP'
                            ? {
                                label: t('ឥទ្ធិពលឡើងថ្លៃ', 'Bullish Impact'),
                                cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
                              }
                            : n.impact === 'DOWN'
                              ? {
                                  label: t('ឥទ្ធិពលចុះថ្លៃ', 'Bearish Impact'),
                                  cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
                                }
                              : {
                                  label: t('ព្រឹត្តិការណ៍សំខាន់', 'Macro Event'),
                                  cls: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
                                };
                        return (
                          <article key={idx} className="py-3 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5 text-slate-500 dark:text-slate-400">
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${impactBadge.cls}`}
                                >
                                  {impactBadge.label}
                                </span>
                                {n.source && (
                                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                                    {n.source}
                                  </span>
                                )}
                                {n.pubDate && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">{n.pubDate}</span>
                                  </>
                                )}
                              </div>
                              {n.link && (
                                <a
                                  href={n.link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                                >
                                  <span>{t('ប្រភពដើម', 'Source')}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                            <div className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 leading-relaxed">
                              {n.title}
                            </div>
                            {n.impactNoteKm && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                💡 {n.impactNoteKm}
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>

            {/* Auto-recorded Asset Price History Table (Forex / Gold / Fuel EA92·EA95·Diesel) */}
            <AssetPriceHistoryPanel
              activePage={state.activePage}
              state={state}
            />

            {/* Dedicated Gemini AI Market Analysis & Multi-Horizon Forecasting Studio */}
            <AiForecastStudio
              state={state}
              activePage={state.activePage}
              horizon={aiHorizon}
              onChangeHorizon={setAiHorizon}
              aiLoading={aiLoading}
              aiError={aiError}
              onRunForecast={(opts) => void handleRunAiAnalysis(opts)}
            />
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
                  id: 'ai_risk',
                  label: t(
                    'AI & ហានិភ័យ (ប្រតិទិន USD)',
                    'AI Risk & USD Calendar'
                  ),
                },
                {
                  id: 'ict_concepts',
                  label: t(
                    'ICT & វិភាគបច្ចេកទេស',
                    'ICT Concepts & Analysis'
                  ),
                },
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

            {/* Tab 0b: Dedicated ICT Trading Concepts & Technical Market Analysis */}
            {activeInfoTab === 'ict_concepts' && (
              <div className="p-4 sm:p-6">
                <IctTechnicalInsightsSection
                  state={state}
                  defaultAsset="gold"
                  allowAssetSwitch
                />
              </div>
            )}

            {/* Tab 0: Unified Gemini AI Sentiment, Red USD Calendar (UTC+7), Pre-News Bot & Position Sizing */}
            {activeInfoTab === 'ai_risk' && (
              <div className="p-4 sm:p-6 space-y-5">
                <AiForecastStudio
                  state={state}
                  activePage={state.activePage}
                  horizon={aiHorizon}
                  onChangeHorizon={setAiHorizon}
                  aiLoading={aiLoading}
                  aiError={aiError}
                  onRunForecast={(opts) => void handleRunAiAnalysis(opts)}
                />
                <RiskAndNewsCenterPanel
                  state={state}
                  nowMs={nowMs}
                  calendarEvents={calendarEvents}
                  onUpdateCalendarEvent={(id, field, value) => {
                    setCalendarEvents((prev) =>
                      prev.map((ev) =>
                        ev.id === id ? {...ev, [field]: value} : ev
                      )
                    );
                  }}
                  aiLoading={aiLoading}
                  aiError={aiError}
                  onRunAiAnalysis={() => void handleRunAiAnalysis()}
                  onTogglePreNewsTelegram={(enabled) =>
                    updateState((prev) => ({
                      ...prev,
                      preNewsTelegramEnabled: enabled,
                    }))
                  }
                  onSendPreNewsTest={() => {
                    const nextEv = calendarEvents[0];
                    const holiday = isCambodiaHolidayOrWeekend(Date.now());
                    const msg = `⚠️ [សាកល្បងព្រមានមុនព័ត៌មានក្រហម USD]\n• ព្រឹត្តិការណ៍៖ ${nextEv ? `${nextEv.code} — ${nextEv.titleKm}` : 'FOMC / CPI / NFP'}\n• ម៉ោងកម្ពុជា៖ ${nextEv?.cambodiaTimeLabel ?? '19:30 / 20:30 (UTC+7)'}\n• ស្ថានភាពថ្ងៃនេះ៖ ${holiday.reasonKm}\n• អនុសាសន៍៖ រំកិល SL មក Break-Even ឬបិទ Order មុន 15–30 នាទី!`;
                    void dispatchAutoTelegram(msg, `prenews_test_${Date.now()}`);
                    showToast('បានផ្ញើសារសាកល្បង Pre-News ទៅ Telegram', 'success');
                  }}
                  effectiveUsdKhr={effectiveUsdKhr}
                  taelUsd={taelPrice}
                />
              </div>
            )}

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

                  {/* Server Telegram Bot Easy Setup & Auto-Send (Gated by AdminAuthGuard) */}
                  <AdminAuthGuard
                    user={user}
                    isOwner={isOwner}
                    authLoading={authLoading}
                    authError={authError}
                    lang={lang}
                    actionTitleKm="តម្រូវឱ្យមានសិទ្ធិគណនីម្ចាស់ (Owner) ដើម្បីកំណត់ និងបញ្ជូនសារទៅ Telegram"
                    actionTitleEn="Owner Authentication Required to Configure Telegram"
                    onSignIn={signInWithGoogle}
                    onSignOut={signOutUser}
                  >
                    <div className="space-y-3">
                      <TelegramEasySetupCard
                        chatId={state.telegramChatId || telegramChatId}
                        serverStatus={telegramServerStatus}
                        onChatIdChange={(val) => {
                          setTelegramChatId(val);
                          updateState((prev) => ({
                            ...prev,
                            telegramChatId: val,
                          }));
                        }}
                        onStatusUpdate={handleTelegramStatusUpdate}
                        onSaveFirestorePrefs={(savedChat) =>
                          void saveTelegramPrefsToFirestore({chatId: savedChat})
                        }
                        onSendTest={() => handleSendTelegramMessage()}
                        isSending={isSendingTelegram}
                        getIdToken={getIdToken}
                      />

                      {/* Automatic Telegram Market Reporting & Emergency Alert Settings */}
                      <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            ផ្ញើរបាយការណ៍ និងជូនដំណឹងអាសន្នដោយស្វ័យប្រវត្តិ (Browser Auto)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = !state.autoTelegramEnabled;
                              updateState((prev) => ({
                                ...prev,
                                autoTelegramEnabled: next,
                              }));
                              void saveTelegramPrefsToFirestore({
                                autoEnabled: next,
                              });
                              showToast(
                                next
                                  ? 'បានបើកការផ្ញើសារទៅ Telegram ដោយស្វ័យប្រវត្តិ'
                                  : 'បានបិទការផ្ញើសារទៅ Telegram ដោយស្វ័យប្រវត្តិ',
                                'info'
                              );
                            }}
                            className={`px-3 py-1 rounded-lg font-bold transition-colors cursor-pointer ${
                              state.autoTelegramEnabled
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {state.autoTelegramEnabled
                              ? 'ស្វ័យប្រវត្តិ៖ បើក (ON)'
                              : 'ស្វ័យប្រវត្តិ៖ បិទ (OFF)'}
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={state.autoTelegramOnPriceChange}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                updateState((prev) => ({
                                  ...prev,
                                  autoTelegramOnPriceChange: checked,
                                }));
                                void saveTelegramPrefsToFirestore({
                                  autoOnPriceChange: checked,
                                });
                              }}
                              className="rounded border-slate-400"
                            />
                            <span>
                              ផ្ញើពេលតម្លៃប្រែប្រួលត្រូវលក្ខខណ្ឌ (អត្រា/មាស/ប្រេង)
                            </span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={state.autoTelegramOnAlert}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                updateState((prev) => ({
                                  ...prev,
                                  autoTelegramOnAlert: checked,
                                }));
                                void saveTelegramPrefsToFirestore({
                                  autoOnAlert: checked,
                                });
                              }}
                              className="rounded border-slate-400"
                            />
                            <span>
                              ផ្ញើជូនដំណឹងអាសន្នពេលប៉ះគោលដៅដាស់តឿន (Price Alert)
                            </span>
                          </label>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isSendingTelegram}
                            onClick={() => {
                              const cards = buildTelegramTestAlertCards({
                                acledaBuy: state.acledaBuy,
                                acledaSell: state.acledaSell,
                                goldOz: state.goldOz,
                                khGasoline: state.khGasoline,
                                khDiesel: state.khDiesel,
                                timestamp: formatFullDateTime(new Date()),
                              });
                              void handleSendTelegramMessage(cards.markdown, {
                                parseMode: 'MarkdownV2',
                                plainFallback: cards.plain,
                              });
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 font-semibold cursor-pointer"
                          >
                            <BellRing className="w-3.5 h-3.5" />
                            <span>សាកល្បងផ្ញើជូនដំណឹងអាសន្នទៅ Telegram</span>
                          </button>
                        </div>

                        {telegramSendStatus && (
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            លទ្ធផល៖ {telegramSendStatus}
                          </div>
                        )}
                      </div>
                    </div>
                  </AdminAuthGuard>

                  <TelegramServerAutoCard
                    chatId={state.telegramChatId || telegramChatId}
                    serverStatus={telegramServerStatus}
                    onStatusUpdate={handleTelegramStatusUpdate}
                    getIdToken={getIdToken}
                  />

                  <TelegramCardPreview
                    reportInput={buildTelegramReportInput()}
                    onCopy={(fmt) =>
                      showToast(
                        fmt === 'markdown'
                          ? 'បានចម្លងទម្រង់ MarkdownV2 រួចរាល់'
                          : 'បានចម្លងសាររបាយការណ៍រួចរាល់',
                        'success'
                      )
                    }
                  />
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
                    onClick={() => fetchAllAssetsIndependently(undefined, true)}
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
                      <option value="GOLD_TAEL">
                        មាសតម្លឹងក្នុងស្រុក ($/តម្លឹង)
                      </option>
                      <option value="ACLEDA_SELL">ACLEDA Sell (KHR)</option>
                      <option value="INTER_USD">Forex អន្តរជាតិ (KHR)</option>
                      <option value="KH_GASOLINE">សាំងកម្ពុជា (៛/L)</option>
                      <option value="BRENT_OIL">ប្រេងឆៅ Brent ($/bbl)</option>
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
                        GOLD_TAEL: 'មាសតម្លឹងក្នុងស្រុក ($/តម្លឹង)',
                        ACLEDA_SELL: 'ACLEDA Sell (KHR)',
                        INTER_USD: 'Forex អន្តរជាតិ (KHR)',
                        KH_GASOLINE: 'សាំងកម្ពុជា (៛/L)',
                        BRENT_OIL: 'ប្រេងឆៅ Brent ($/bbl)',
                      };
                      const currentVals: Record<string, number | null> = {
                        GOLD: state.goldOz,
                        GOLD_TAEL:
                          taelPrice !== null ? Number(taelPrice.toFixed(2)) : null,
                        ACLEDA_SELL: state.acledaSell,
                        INTER_USD: state.interRate,
                        KH_GASOLINE: state.khGasoline,
                        BRENT_OIL: state.brentOil,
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
                                onClick={() => {
                                  const cards = buildTelegramTargetAlertCards({
                                    assetLabel: assetLabels[a.asset],
                                    currentValue: cur.toFixed(2),
                                    conditionLabel: a.cond === 'ABOVE' ? '≥' : '≤',
                                    targetValue: String(a.target),
                                    direction: a.cond === 'ABOVE' ? 'ABOVE' : 'BELOW',
                                    timestamp: formatFullDateTime(new Date()),
                                  });
                                  void handleSendTelegramMessage(cards.markdown, {
                                    parseMode: 'MarkdownV2',
                                    plainFallback: cards.plain,
                                  });
                                }}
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
                <div className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Newspaper className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <h3 className="text-sm font-semibold">
                        {t(
                          'ព័ត៌មានសេដ្ឋកិច្ចជាភាសាខ្មែរ (មាស ដុល្លារ និងប្រេងឥន្ធនៈ)',
                          'Khmer Economic Headlines (Gold, USD & Oil)'
                        )}
                      </h3>
                    </div>
                    <button
                      type="button"
                      disabled={isLoadingNews}
                      onClick={() => handleReloadNews(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 text-xs font-medium cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isLoadingNews ? 'animate-spin' : ''}`}
                      />
                      <span>
                        {isLoadingNews
                          ? t('កំពុងទាញ...', 'Fetching...')
                          : t('ទាញព័ត៌មានផ្ទាល់ (RSS)', 'Refresh RSS')}
                      </span>
                    </button>
                  </div>

                  {/* Category Filter Buttons */}
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        {id: 'ALL', label: t('ទាំងអស់', 'All')},
                        {
                          id: 'អត្រាប្តូរប្រាក់',
                          label: t('💱 អត្រាប្តូរប្រាក់', '💱 Forex'),
                        },
                        {id: 'មាស XAU', label: t('🥇 មាស XAU', '🥇 Gold')},
                        {
                          id: 'ប្រេងឥន្ធនៈ',
                          label: t('⛽ ប្រេងឥន្ធនៈ', '⛽ Fuel & Oil'),
                        },
                      ] as const
                    ).map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setNewsFilterTag(cat.id)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                          newsFilterTag === cat.id
                            ? 'bg-blue-600 text-white border-blue-500'
                            : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {(() => {
                      const filteredNews =
                        newsFilterTag === 'ALL'
                          ? state.newsItems
                          : state.newsItems.filter(
                              (n) => n.tag === newsFilterTag
                            );
                      return filteredNews.length === 0 ? (
                        <div className="py-6 text-xs sm:text-sm text-slate-500">
                          {isLoadingNews
                            ? 'កំពុងទាញ និងបកប្រែព័ត៌មានសេដ្ឋកិច្ចផ្ទាល់ជាភាសាខ្មែរ...'
                            : 'មិនទាន់មានទិន្នន័យព័ត៌មានទេ — សូមចុចប៊ូតុង «ទាញព័ត៌មានផ្ទាល់ (RSS)» ដើម្បីទាញព័ត៌មានថ្មីៗ។'}
                        </div>
                      ) : (
                        filteredNews.map((n, idx) => (
                          <div key={idx} className="py-3 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-blue-600 dark:text-blue-400">
                                  {n.tag}
                                </span>
                                {n.source && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{n.source}</span>
                                  </>
                                )}
                                {n.pubDate && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">{n.pubDate}</span>
                                  </>
                                )}
                              </div>
                              {n.link && (
                                <a
                                  href={n.link}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline"
                                >
                                  <span>{t('ប្រភពដើម', 'Source')}</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                            <div className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100">
                              {n.title}
                            </div>
                            {n.impactNoteKm && (
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                💡 {n.impactNoteKm}
                              </div>
                            )}
                          </div>
                        ))
                      );
                    })()}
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
                authError={authError}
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
        </motion.div>
      </main>

      {/* Rate Settings Modal — Gated by AdminAuthGuard so only authenticated Owner can override data */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg">
            <AdminAuthGuard
              user={user}
              isOwner={isOwner}
              authLoading={authLoading}
              authError={authError}
              lang={lang}
              actionTitleKm="កែតម្រូវអត្រាប្តូរប្រាក់ តម្លៃមាស និងតម្លៃប្រេងក្នុងស្រុក (សម្រាប់តែម្ចាស់កម្មវិធី)"
              actionTitleEn="Manual Data Overrides & Local Rate Settings (Owner Only)"
              onSignIn={signInWithGoogle}
              onSignOut={signOutUser}
              onClose={() => setSettingsOpen(false)}
            >
              <form
                onSubmit={handleSaveSettings}
                className="w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-xl"
              >
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h3 className="text-base font-bold">
                      {t(
                        'កែតម្រូវអត្រាប្តូរប្រាក់ តម្លៃមាស និងតម្លៃប្រេងក្នុងស្រុក',
                        'Override Local Exchange Rates, Gold & Fuel Settings'
                      )}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {t(
                        'បង្ហាញតែទិន្នន័យដែលទាញបានចុងក្រោយពីប្រភពផ្ទាល់ (ទុកទទេប្រសិនបើមិនមានទិន្នន័យ)',
                        'Displays only the latest live fetched values (leave blank if unavailable)'
                      )}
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
                    {t('បោះបង់', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium cursor-pointer"
                  >
                    {t('រក្សាទុកការកំណត់', 'Save Overrides')}
                  </button>
                </div>
              </form>
            </AdminAuthGuard>
          </div>
        </div>
      )}
    </div>
  );
}
