'use client';

import React, {useState, useEffect, useCallback} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {
  ShieldCheck,
  UserCheck,
  UserX,
  LogIn,
  LogOut,
  Lock,
  Trash2,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  testFirestoreConnection,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '@/lib/firebase';

const BOOTSTRAPPED_ADMIN_EMAILS = [
  'samnangkeo100221@gmail.com',
  'documentmy001@gmail.com',
] as const;
const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function isBootstrappedAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return (BOOTSTRAPPED_ADMIN_EMAILS as readonly string[]).includes(
    email.trim().toLowerCase()
  );
}

export interface ViewerGrantRecord {
  uid: string;
  displayName: string;
  email: string;
  role: 'owner' | 'viewer';
  status: 'active' | 'revoked';
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SharedMarketOverride {
  ownerId: string;
  marketBuy: number;
  marketSell: number;
  khGoldPremiumPerTael: number;
}

export function useMarketAccess(
  onSharedOverridesReceived?: (overrides: SharedMarketOverride) => void
) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [myGrant, setMyGrant] = useState<ViewerGrantRecord | null>(null);
  const [allGrants, setAllGrants] = useState<ViewerGrantRecord[]>([]);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const isOwner =
    Boolean(
      user?.emailVerified && isBootstrappedAdminEmail(user?.email)
    ) ||
    (myGrant?.role === 'owner' && myGrant?.status === 'active');

  const isRevoked = !isOwner && myGrant?.status === 'revoked';

  // 1. Test connection, complete any redirect sign-in & subscribe to Firebase Auth state
  useEffect(() => {
    testFirestoreConnection();
    void getRedirectResult(auth).catch((err: unknown) => {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as {code?: unknown}).code || '')
          : '';
      const host =
        typeof window !== 'undefined' ? window.location.hostname : '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `Domain "${host}" មិនទាន់ត្រូវបានអនុញ្ញាតក្នុង Firebase Authentication ទេ។ សូមចូល Firebase Console → Authentication → Settings → Authorized domains → Add domain "${host}"។`
        );
      } else if (code) {
        setAuthError(`ចូលគណនី Google មិនបានជោគជ័យ (${code})។`);
      }
    });
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let onlineHandler: (() => void) | null = null;

    const cleanupRetry = () => {
      if (retryTimer) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }
      if (onlineHandler && typeof window !== 'undefined') {
        window.removeEventListener('online', onlineHandler);
        onlineHandler = null;
      }
    };

    const ensureViewerGrant = async (currUser: User, attempt = 0) => {
      if (disposed || !ID_REGEX.test(currUser.uid) || currUser.uid.length > 128) {
        return;
      }
      const grantPath = `viewer_grants/${currUser.uid}`;
      try {
        const snap = await getDoc(doc(db, 'viewer_grants', currUser.uid));
        if (disposed) return;
        const isBootstrap =
          Boolean(currUser.emailVerified && isBootstrappedAdminEmail(currUser.email));
        const safeDisplayName = (
          currUser.displayName ||
          currUser.email?.split('@')[0] ||
          'អ្នកប្រើប្រាស់'
        ).slice(0, 100);
        const safeEmail = (currUser.email || 'user@example.com').slice(0, 200);

        if (!snap.exists()) {
          await setDoc(doc(db, 'viewer_grants', currUser.uid), {
            uid: currUser.uid,
            displayName: safeDisplayName,
            email: safeEmail,
            role: isBootstrap ? 'owner' : 'viewer',
            status: 'active',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (isBootstrap) {
          const existingData = snap.data() as Partial<ViewerGrantRecord>;
          if (existingData.role !== 'owner' || existingData.status !== 'active') {
            await updateDoc(doc(db, 'viewer_grants', currUser.uid), {
              role: 'owner',
              status: 'active',
              displayName: safeDisplayName,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          if (attempt < 2 && !disposed) {
            const delayMs = attempt === 0 ? 2500 : 6000;
            retryTimer = setTimeout(() => {
              void ensureViewerGrant(currUser, attempt + 1);
            }, delayMs);
          } else if (typeof window !== 'undefined' && !disposed) {
            onlineHandler = () => {
              cleanupRetry();
              void ensureViewerGrant(currUser, 0);
            };
            window.addEventListener('online', onlineHandler, { once: true });
          }
          console.warn(
            `Deferred ${grantPath} sync while Firestore is offline.`
          );
          return;
        }
        try {
          handleFirestoreError(err, OperationType.WRITE, grantPath);
        } catch {
          // logged via handleFirestoreError
        }
      }
    };

    const unsub = onAuthStateChanged(auth, (currUser) => {
      cleanupRetry();
      setUser(currUser);
      setAuthReady(true);

      if (!currUser || !ID_REGEX.test(currUser.uid) || currUser.uid.length > 128) {
        setMyGrant(null);
        return;
      }

      void ensureViewerGrant(currUser, 0);
    });
    return () => {
      disposed = true;
      cleanupRetry();
      unsub();
    };
  }, []);

  // 2. Live listener on current user's grant document (detects instant revocation or role changes)
  const uid = user?.uid || '';
  useEffect(() => {
    if (!authReady || !uid) return;
    const grantPath = `viewer_grants/${uid}`;
    const unsub = onSnapshot(
      doc(db, 'viewer_grants', uid),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data() as ViewerGrantRecord;
          setMyGrant(d);
        }
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        try {
          handleFirestoreError(err, OperationType.GET, grantPath);
        } catch {
          // logged
        }
      }
    );
    return () => unsub();
  }, [authReady, uid]);

  // 3. Live listener on shared market overrides (/market_overrides/global) for active viewers & owners
  const myStatus = myGrant?.status || '';
  useEffect(() => {
    if (!authReady || !uid) return;
    if (!isOwner && myStatus !== 'active') return;
    const overridePath = 'market_overrides/global';
    const unsub = onSnapshot(
      doc(db, 'market_overrides', 'global'),
      (snap) => {
        if (snap.exists() && onSharedOverridesReceived) {
          const d = snap.data() as SharedMarketOverride;
          onSharedOverridesReceived(d);
        }
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        try {
          handleFirestoreError(err, OperationType.GET, overridePath);
        } catch {
          // logged
        }
      }
    );
    return () => unsub();
  }, [authReady, uid, isOwner, myStatus, onSharedOverridesReceived]);

  // 4. Live listener on all viewer_grants for Owner/Admin ONLY
  useEffect(() => {
    if (!authReady || !uid || !isOwner) return;
    const listPath = 'viewer_grants';
    const q = query(
      collection(db, listPath),
      where('role', 'in', ['owner', 'viewer']),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: ViewerGrantRecord[] = [];
        snap.forEach((docSnap) => {
          items.push(docSnap.data() as ViewerGrantRecord);
        });
        setAllGrants(items);
      },
      (err) => {
        if (isFirestoreOfflineError(err)) return;
        try {
          handleFirestoreError(err, OperationType.LIST, listPath);
        } catch {
          // logged
        }
      }
    );
    return () => unsub();
  }, [authReady, uid, isOwner]);

  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    const host =
      typeof window !== 'undefined' ? window.location.hostname : 'domain';
    try {
      await signInWithPopup(auth, googleProvider);
      setAuthError(null);
    } catch (err: unknown) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as {code?: unknown}).code || '')
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirErr: unknown) {
          const rCode =
            redirErr && typeof redirErr === 'object' && 'code' in redirErr
              ? String((redirErr as {code?: unknown}).code || '')
              : '';
          setAuthError(
            rCode === 'auth/unauthorized-domain'
              ? `Domain "${host}" មិនទាន់អនុញ្ញាតក្នុង Firebase ទេ។ សូមបន្ថែម "${host}" ទៅក្នុង Firebase Console → Authentication → Settings → Authorized domains។`
              : `កម្មវិធីរុករកបានប្លុក Popup ហើយ Redirect មិនដំណើរការ (${rCode || code})។ សូមបើកក្នុង Chrome/Safari ផ្ទាល់។`
          );
        }
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `Domain "${host}" (Vercel / Preview) មិនទាន់ត្រូវបានអនុញ្ញាតក្នុង Firebase Authentication ទេ! សូមចូល Firebase Console → Authentication → Settings → Authorized domains → បន្ថែម "${host}"។`
        );
      } else if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'Google Sign-In មិនទាន់ត្រូវបានបើកក្នុង Firebase Console → Authentication → Sign-in method ទេ។'
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError(
          'បញ្ហាអ៊ីនធឺណិតពេលតភ្ជាប់ទៅ Google Sign-In — សូមពិនិត្យសេវាអ៊ីនធឺណិត រួចសាកល្បងម្ដងទៀត។'
        );
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setAuthError(
          'ការចូលគណនីត្រូវបានបិទមុនពេលបញ្ចប់។ ប្រសិនបើអ្នកបើកលើទូរស័ព្ទ/Vercel សូមចុចសាកល្បងម្ដងទៀត ឬបើកក្នុង Chrome/Safari ផ្ទាល់។'
        );
      } else {
        setAuthError(
          `ចូលគណនី Google មិនបានជោគជ័យ${code ? ` (${code})` : ''}។`
        );
      }
      console.warn('Google Sign-In failed:', code || err);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthLoading(true);
    try {
      await signOut(auth);
      setMyGrant(null);
      setAllGrants([]);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const toggleViewerStatus = useCallback(
    async (targetGrant: ViewerGrantRecord) => {
      if (!isOwner || !ID_REGEX.test(targetGrant.uid)) return;
      const nextStatus: 'active' | 'revoked' =
        targetGrant.status === 'active' ? 'revoked' : 'active';
      const path = `viewer_grants/${targetGrant.uid}`;
      try {
        await updateDoc(doc(db, 'viewer_grants', targetGrant.uid), {
          status: nextStatus,
          role: targetGrant.role,
          displayName: targetGrant.displayName.slice(0, 100),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [isOwner]
  );

  const toggleUserRole = useCallback(
    async (targetGrant: ViewerGrantRecord) => {
      if (!isOwner || !ID_REGEX.test(targetGrant.uid)) return;
      const nextRole: 'owner' | 'viewer' =
        targetGrant.role === 'owner' ? 'viewer' : 'owner';
      const path = `viewer_grants/${targetGrant.uid}`;
      try {
        await updateDoc(doc(db, 'viewer_grants', targetGrant.uid), {
          role: nextRole,
          status: targetGrant.status,
          displayName: targetGrant.displayName.slice(0, 100),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [isOwner]
  );

  const removeViewerGrant = useCallback(
    async (targetUid: string) => {
      if (!isOwner || !ID_REGEX.test(targetUid) || targetUid === uid) return;
      const path = `viewer_grants/${targetUid}`;
      try {
        await deleteDoc(doc(db, 'viewer_grants', targetUid));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [isOwner, uid]
  );

  const saveSharedMarketOverrides = useCallback(
    async (
      marketBuy: number | null,
      marketSell: number | null,
      khGoldPremiumPerTael: number
    ) => {
      if (!isOwner || !uid || !ID_REGEX.test(uid)) return;
      const path = 'market_overrides/global';
      const safeBuy = Math.max(0, Math.min(100000, marketBuy || 0));
      const safeSell = Math.max(0, Math.min(100000, marketSell || 0));
      const safePrem = Math.max(-5000, Math.min(5000, khGoldPremiumPerTael || 0));
      try {
        await setDoc(doc(db, 'market_overrides', 'global'), {
          ownerId: uid,
          marketBuy: safeBuy,
          marketSell: safeSell,
          khGoldPremiumPerTael: safePrem,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [isOwner, uid]
  );

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  return {
    user,
    authReady,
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
  };
}

interface AccessControlPanelProps {
  user: User | null;
  authLoading: boolean;
  authError?: string | null;
  myGrant: ViewerGrantRecord | null;
  allGrants: ViewerGrantRecord[];
  isOwner: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onToggleStatus: (g: ViewerGrantRecord) => void;
  onToggleRole: (g: ViewerGrantRecord) => void;
  onRemoveGrant: (uid: string) => void;
}

export function AccessControlPanel({
  user,
  authLoading,
  authError,
  myGrant,
  allGrants,
  isOwner,
  onSignIn,
  onSignOut,
  onToggleStatus,
  onToggleRole,
  onRemoveGrant,
}: AccessControlPanelProps) {
  return (
    <div className="p-5 sm:p-6 space-y-6">
      {authError && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-700/70 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2 leading-relaxed">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
          <span>{authError}</span>
        </div>
      )}
      {/* Current Account Header */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              គ្រប់គ្រងគណនីម្ចាស់ (Owner) និងអ្នកមើល (Viewer Access Control)
            </h3>
          </div>
          {user ? (
            <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              គណនីកំពុងប្រើប្រាស់៖{' '}
              <strong className="text-slate-900 dark:text-white">
                {user.displayName || user.email}
              </strong>{' '}
              ({user.email}) · សិទ្ធិ៖{' '}
              <span
                className={`font-semibold ${
                  isOwner
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : myGrant?.status === 'revoked'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-blue-600 dark:text-blue-400'
                }`}
              >
                {isOwner
                  ? 'គណនីម្ចាស់ (Owner / Admin)'
                  : myGrant?.status === 'revoked'
                    ? 'ត្រូវបានដកសិទ្ធិមើល (Revoked)'
                    : 'គណនីអ្នកមើល (Active Viewer)'}
              </span>
            </div>
          ) : (
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              សូមចូលគណនី Google ដើម្បីកំណត់សិទ្ធិជាម្ចាស់ (Owner) ឬអ្នកមើល (Viewer) និងធ្វើសមកាលកម្មអត្រាប្ដូរប្រាក់ក្នុងស្រុក។
            </p>
          )}
        </div>

        <div>
          {user ? (
            <button
              type="button"
              disabled={authLoading}
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-medium cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>ចាកចេញពីគណនី</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={authLoading}
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-medium cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>ចូលគណនី Google</span>
            </button>
          )}
        </div>
      </div>

      {/* Role Capabilities Explanation */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
          <div className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>សិទ្ធិគណនីម្ចាស់ (Owner / Admin)</span>
          </div>
          <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 list-disc list-inside">
            <li>កែតម្រូវអត្រាប្ដូរប្រាក់ម៉ូយខាងក្រៅ និងតម្លៃមាស/ប្រេងក្នុងស្រុក (Sync ទៅអ្នកមើលទាំងអស់)</li>
            <li>បញ្ជូនរបាយការណ៍ទីផ្សារ និងសញ្ញា ICT ទៅកាន់ Telegram Channel/Group</li>
            <li>មើលបញ្ជីអ្នកចូលមើលទាំងអស់ និងអាច **ដកសិទ្ធិ (Revoke)** ឬ **ផ្ដល់សិទ្ធិវិញ (Restore)** បានភ្លាមៗ</li>
          </ul>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
          <div className="font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
            <Lock className="w-4 h-4" />
            <span>សិទ្ធិគណនីអ្នកមើល (Viewer)</span>
          </div>
          <ul className="space-y-1.5 text-slate-600 dark:text-slate-300 list-disc list-inside">
            <li>តាមដានអត្រាប្ដូរប្រាក់ តម្លៃមាស ប្រេង និងផែនការទិញ/លក់ ICT ក្នុងទម្រង់អានប៉ុណ្ណោះ (Read-Only)</li>
            <li>ប្រើប្រាស់ម៉ាស៊ីនគិតលេខប្ដូរប្រាក់ មាស និងប្រេងឥន្ធនៈ</li>
            <li>ប្រសិនបើម្ចាស់កម្មវិធីដកសិទ្ធិ (Revoke) ផ្ទាំងទិន្នន័យនឹងត្រូវបិទសិទ្ធិចូលមើលភ្លាមៗ</li>
          </ul>
        </div>
      </div>

      {/* Owner Access Management Table */}
      {isOwner ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              បញ្ជីគណនីអ្នកប្រើប្រាស់ទាំងអស់ ({allGrants.length} គណនី)
            </h4>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              រាល់ពេលអ្នកមើលចូលគណនី Google ឈ្មោះនឹងបង្ហាញនៅទីនេះដើម្បីឱ្យម្ចាស់គ្រប់គ្រងសិទ្ធិ
            </span>
          </div>

          <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
            {allGrants.length === 0 ? (
              <div className="p-5 text-xs sm:text-sm text-slate-500">
                មិនទាន់មានគណនីអ្នកមើលចុះឈ្មោះនៅឡើយទេ។
              </div>
            ) : (
              allGrants.map((g) => {
                const isSelf = g.uid === user?.uid;
                const isBootstrapped = isBootstrappedAdminEmail(g.email);
                return (
                  <div
                    key={g.uid}
                    className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                        <span>{g.displayName}</span>
                        {isSelf && (
                          <span className="text-xs font-normal text-blue-600 dark:text-blue-400">
                            (គណនីរបស់អ្នក)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        {g.email} · សិទ្ធិ:{' '}
                        <strong className="font-sans">
                          {g.role === 'owner' ? 'ម្ចាស់ (Owner)' : 'អ្នកមើល (Viewer)'}
                        </strong>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Status Indicator */}
                      <span
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold ${
                          g.status === 'active'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                            : 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60'
                        }`}
                      >
                        {g.status === 'active'
                          ? 'កំពុងអនុញ្ញាត (Active)'
                          : 'បានដកសិទ្ធិ (Revoked)'}
                      </span>

                      {/* Action Buttons for non-bootstrapped accounts */}
                      {!isBootstrapped && !isSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() => onToggleStatus(g)}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                              g.status === 'active'
                                ? 'bg-rose-600 hover:bg-rose-700 text-white'
                                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            }`}
                          >
                            {g.status === 'active' ? (
                              <>
                                <UserX className="w-3.5 h-3.5" />
                                <span>ដកសិទ្ធិមើល (Revoke)</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>ផ្ដល់សិទ្ធិវិញ (Restore)</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => onToggleRole(g)}
                            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium cursor-pointer"
                          >
                            {g.role === 'viewer'
                              ? 'ដំឡើងជា Owner'
                              : 'ប្ដូរជា Viewer'}
                          </button>

                          <button
                            type="button"
                            onClick={() => onRemoveGrant(g.uid)}
                            className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            title="លុបគណនីចេញពីបញ្ជី"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/20 flex items-center gap-3 text-xs sm:text-sm text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>
            មានតែគណនីម្ចាស់ (Owner: {BOOTSTRAPPED_ADMIN_EMAILS.join(', ')}) ប៉ុណ្ណោះដែលអាចមើលបញ្ជីអ្នកប្រើប្រាស់ កែប្រែការកំណត់អត្រារួម និងដកសិទ្ធិអ្នកមើលបាន។
          </span>
        </div>
      )}
    </div>
  );
}
