'use client';

import React from 'react';
import {User} from 'firebase/auth';
import {Lock, LogIn, ShieldAlert} from 'lucide-react';

interface AdminAuthGuardProps {
  user: User | null;
  isOwner: boolean;
  authLoading: boolean;
  authError?: string | null;
  lang: 'km' | 'en';
  actionTitleKm: string;
  actionTitleEn: string;
  onSignIn: () => void;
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
  onClose,
  children,
}: AdminAuthGuardProps) {
  const t = (km: string, en: string) => (lang === 'en' ? en : km);

  if (user && isOwner) {
    return <>{children}</>;
  }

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
              'សូមចូលគណនី Google របស់ម្ចាស់កម្មវិធី (Owner) ជាមុនសិន ដើម្បីអាចកែតម្រូវអត្រាប្ដូរប្រាក់ដោយដៃ ឬផ្លាស់ប្ដូរការកំណត់ប្រព័ន្ធ។',
              'Please sign in with the Owner Google account via Firebase Auth to perform manual data overrides or update system settings.'
            )}
          </p>
        ) : (
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto">
            {t(
              `គណនីបច្ចុប្បន្ន (${user.email}) មានសិទ្ធិត្រឹមជា «អ្នកមើល (Viewer)» ប៉ុណ្ណោះ។ មានតែគណនីម្ចាស់ (Owner) ទេដែលអាចកែតម្រូវទិន្នន័យដោយដៃ ឬរក្សាទុកការកំណត់រួមបាន។`,
              `Your account (${user.email}) is registered as a Viewer (Read-Only). Only an authenticated Owner account can override market data or update settings.`
            )}
          </p>
        )}
      </div>

      {authError && (
        <div className="max-w-md mx-auto rounded-lg border border-rose-300 dark:border-rose-700/70 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-left text-xs text-rose-800 dark:text-rose-200 leading-relaxed">
          {authError}
        </div>
      )}

      <div className="flex items-center justify-center gap-2 pt-2">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-medium cursor-pointer"
          >
            {t('បិទផ្ទាំងនេះ', 'Close')}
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
