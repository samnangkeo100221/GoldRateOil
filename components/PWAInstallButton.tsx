'use client';

import React, {useState} from 'react';
import {Download, WifiOff, X, Share, MoreVertical} from 'lucide-react';
import {usePWAInstall, useOnlineStatus} from '@/hooks/use-pwa-install';

interface PWAInstallButtonProps {
  lang?: 'km' | 'en';
}

export function PWAInstallButton({lang = 'km'}: PWAInstallButtonProps) {
  const {isInstallable, isInstalled, isIOS, isInAppBrowser, install} =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  const t = (km: string, en: string) => (lang === 'en' ? en : km);

  // Suppress button when already running as an installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          isInstallable
            ? 'border-amber-400/70 bg-amber-400/20 text-amber-800 dark:text-amber-300 hover:bg-amber-400/30'
            : 'border-indigo-400/50 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20'
        }`}
      >
        <Download className="w-3.5 h-3.5" />
        <span>{t('ដំឡើងកម្មវិធី', 'Install App')}</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {isIOS
                  ? t(
                      'របៀបដំឡើងលើ iPhone / iPad',
                      'Install on iPhone / iPad'
                    )
                  : t(
                      'របៀបដំឡើងកម្មវិធីលើទូរស័ព្ទ (PWA)',
                      'How to Install App (PWA)'
                    )}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="បិទ"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  {t(
                    'បើកគេហទំព័រនេះនៅក្នុងកម្មវិធី Safari។',
                    'Open this website in Safari.'
                  )}
                </li>
                <li>
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white">
                    {t('ចុចប៊ូតុង Share', 'Tap the Share button')}{' '}
                    <Share className="w-3.5 h-3.5 inline" />
                  </span>{' '}
                  {t('នៅខាងក្រោមអេក្រង់។', 'at the bottom toolbar.')}
                </li>
                <li>
                  {t(
                    'អូសចុះក្រោម រួចចុច «Add to Home Screen» (បន្ថែមទៅអេក្រង់ដើម) ហើយចុច Add។',
                    'Scroll down, tap "Add to Home Screen", then tap Add.'
                  )}
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {isInAppBrowser && (
                  <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-xs font-medium">
                    {t(
                      'អ្នកកំពុងបើកក្នុងកម្មវិធីផ្សេង (Telegram / Facebook)។ សូមចុចសញ្ញាចុច ៣ ខាងស្ដាំលើ រួចជ្រើស «Open in Chrome» ជាមុនសិន!',
                      'You are using an in-app browser. Tap the 3-dot menu and select "Open in Chrome" first!'
                    )}
                  </div>
                )}
                <ol className="space-y-2 list-decimal list-inside">
                  <li>
                    {t(
                      'បើកតំណនេះដោយផ្ទាល់នៅក្នុងកម្មវិធី Google Chrome ពេញលេញ (មិនមែនបើកតាមតំណក្នុង Telegram ឬ Facebook ទេ)។',
                      'Open this URL directly in the full Google Chrome browser (not inside Telegram/Facebook in-app tab).'
                    )}
                  </li>
                  <li>
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white">
                      {t('ចុចសញ្ញាចុច ៣', 'Tap the 3-dot menu')}{' '}
                      <MoreVertical className="w-3.5 h-3.5 inline" />
                    </span>{' '}
                    {t('នៅជ្រុងខាងស្ដាំផ្នែកខាងលើ។', 'in the top-right corner.')}
                  </li>
                  <li>
                    {t(
                      'ជ្រើសរើស «Add to Home screen» → «Install» (ដំឡើងកម្មវិធី)។',
                      'Select "Add to Home screen" → "Install".'
                    )}
                  </li>
                </ol>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              {t('យល់ព្រម / បិទ', 'Got it')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator({lang = 'km'}: {lang?: 'km' | 'en'}) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5" />
      <span>
        {lang === 'en'
          ? 'Offline Mode — Showing last saved market data.'
          : 'គ្មានអ៊ីនធឺណិត (Offline) — កំពុងបង្ហាញទិន្នន័យចុងក្រោយដែលបានរក្សាទុក'}
      </span>
    </div>
  );
}
