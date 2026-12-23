'use client';

import React, {useState} from 'react';
import {User} from 'firebase/auth';
import {
  Check,
  Copy,
  ExternalLink,
  Lock,
  LogIn,
  LogOut,
  ShieldAlert,
} from 'lucide-react';
import firebaseConfig from '@/firebase-applet-config.json';

interface AdminAuthGuardProps {
  user: User | null;
  isOwner: boolean;
  authLoading: boolean;
  authError?: string | null;
  lang: 'km' | 'en';
  actionTitleKm: string;
  actionTitleEn: string;
  onSignIn: () => void;
  onSignOut?: () => void;
  onClose?: () => void;
  children: React.ReactNode;
}

/**
 * Reusable Firebase Authentication & Owner RBAC wrapper that gates
 * administrative actions such as manual data overrides, settings updates,
 * and Firestore snapshot publishing.
 */
export default function AdminAuthGuard({
  user,
  isOwner,
  authLoading,
  authError,
  lang,
  actionTitleKm,
  actionTitleEn,
  onSignIn,
  onSignOut,
  onClose,
  children,
}: AdminAuthGuardProps) {
  const [copiedHost, setCopiedHost] = useState(false);
  const t = (km: string, en: string) => (lang === 'en' ? en : km);

  if (user && isOwner) {
    return <>{children}</>;
  }

  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
  const isDomainError = Boolean(
    authError &&
      (authError.includes('Authorized domains') ||
        authError.includes('unauthorized-domain'))
  );
  const isPopupError = Boolean(
    authError &&
      (authError.includes('Popup') ||
        authError.includes('popup') ||
        authError.includes('ត្រូវបានបិទមុនពេលបញ្ចប់'))
  );

  const handleCopyHost = () => {
    if (!host) return;
    navigator.clipboard
      ?.writeText(host)
      .then(() => {
        setCopiedHost(true);
        setTimeout(() => setCopiedHost(false), 1800);
      })
      .catch(() => {});
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-center shadow-lg">
      <div
        className={`w-12 h-12 rounded-full flex items-center justify-center mx-auto border ${
          !user
            ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800/60 text-blue-600 dark:text-blue-400'
            : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800/60 text-amber-600 dark:text-amber-400'
        }`}
      >
        {!user ? (
          <Lock className="w-5 h-5" />
        ) : (
          <ShieldAlert className="w-5 h-5" />
        )}
      </div>

      <div className="space-y-1.5">
        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
          {t(actionTitleKm, actionTitleEn)}
        </h3>
        {!user ? (
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto">
            {t(
              'សូមចូលគណនី Google របស់ម្ចាស់កម្មវិធី (Owner) ជាមុនសិន ដើម្បីអាចកែតម្រូវអត្រាប្ដូរប្រាក់ដោយដៃ ឬផ្លាស់ប្ដូរការកំណត់ប្រព័ន្ធ និង Telegram។',
              'Please sign in with the Owner Google account via Firebase Auth to perform manual data overrides or update system & Telegram settings.'
            )}
          </p>
        ) : (
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto">
            {t(
              `គណនីបច្ចុប្បន្ន (${user.email}) មានសិទ្ធិត្រឹមជា «អ្នកមើល (Viewer)» ប៉ុណ្ណោះ។ សូមចុច «ប្ដូរគណនី Google» ដើម្បីចូលគណនីម្ចាស់ (Owner)។`,
              `Your account (${user.email}) is registered as a Viewer (Read-Only). Please switch to an authenticated Owner Google account.`
            )}
          </p>
        )}
      </div>

      {authError && (
        <div className="max-w-md mx-auto rounded-lg border border-rose-300 dark:border-rose-700/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-left text-xs text-rose-800 dark:text-rose-200 leading-relaxed space-y-2">
          <div>{authError}</div>
          {isDomainError && host && (
            <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-rose-700 dark:text-rose-300">
              <li>
                {t(
                  `ចុច «ចម្លង Domain» ខាងក្រោម (${host})`,
                  `Tap "Copy Domain" below (${host})`
                )}
              </li>
              <li>
                {t(
                  'ចុច «បើក Firebase Console» → ត្រង់ Authorized domains',
                  'Tap "Open Firebase Console" → Authorized domains'
                )}
              </li>
              <li>
                {t(
                  `ចុច Add domain → បិទភ្ជាប់ "${host}" → រក្សាទុក រួច refresh ទំព័រនេះ`,
                  `Click Add domain → paste "${host}" → Save and refresh`
                )}
              </li>
            </ol>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {isDomainError && host && (
              <>
                <button
                  type="button"
                  onClick={handleCopyHost}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-medium cursor-pointer"
                >
                  {copiedHost ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>
                    {copiedHost
                      ? t('បានចម្លង!', 'Copied!')
                      : t(`ចម្លង Domain: ${host}`, `Copy ${host}`)}
                  </span>
                </button>
                <a
                  href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-medium"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>
                    {t('បើក Firebase Console', 'Open Firebase Console')}
                  </span>
                </a>
              </>
            )}
            {isPopupError && currentUrl && (
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-medium"
              >
                <ExternalLink className="w-3 h-3" />
                <span>{t('បើកក្នុងផ្ទាំងថ្មី (Chrome/Safari)', 'Open in new tab')}</span>
              </a>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-medium cursor-pointer"
          >
            {t('បិទផ្ទាំងនេះ', 'Close')}
          </button>
        )}

        {user && onSignOut && (
          <button
            type="button"
            disabled={authLoading}
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-200 text-xs sm:text-sm font-medium cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{t('ប្ដូរគណនី Google', 'Switch Google Account')}</span>
          </button>
        )}

        {!user && (
          <button
            type="button"
            disabled={authLoading}
            onClick={onSignIn}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-xs sm:text-sm font-medium cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>
              {authLoading
                ? t('កំពុងភ្ជាប់...', 'Signing in...')
                : t('ចូលគណនី Google (Owner)', 'Sign in with Google (Owner)')}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
