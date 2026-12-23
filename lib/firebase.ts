import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  doc,
  getDocFromServer,
  setLogLevel,
  type Firestore,
  type FirestoreSettings,
} from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

const globalForFirebase = globalThis as typeof globalThis & {
  __khMarketFirestore?: Firestore;
};

function createFirestoreInstance(): Firestore {
  if (globalForFirebase.__khMarketFirestore) {
    return globalForFirebase.__khMarketFirestore;
  }
  const isBrowser = typeof window !== 'undefined';
  if (isBrowser) {
    // Prevent transient mobile 4G / iframe reconnect notices from hijacking Next.js dev overlay;
    // real permission/config errors still report through handleFirestoreError().
    setLogLevel('silent');
  }
  const settings: FirestoreSettings = isBrowser
    ? {
        // Force HTTPS long-polling in browser to avoid WebChannel streaming hangs on mobile proxies & iframes
        experimentalForceLongPolling: true,
        experimentalLongPollingOptions: {
          timeoutSeconds: 20,
        },
        ignoreUndefinedProperties: true,
      }
    : {
        ignoreUndefinedProperties: true,
      };
  let instance: Firestore;
  try {
    instance = initializeFirestore(
      app,
      settings,
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    // Fallback if Firestore was already initialized during fast refresh / HMR
    instance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
  globalForFirebase.__khMarketFirestore = instance;
  return instance;
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function isFirestoreOfflineError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg = error instanceof Error ? error.message : String(error);
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'failed-precondition' ||
    combined.includes('the client is offline') ||
    combined.includes('could not reach cloud firestore backend') ||
    combined.includes('network-request-failed') ||
    combined.includes('code=unavailable')
  );
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested || typeof window === 'undefined') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      console.warn(
        'Firestore is temporarily offline or unreachable; retrying automatically when connectivity returns.'
      );
      return;
    }
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    if (code === 'not-found' || code === 'invalid-argument') {
      console.warn('Please check your Firebase configuration.');
    }
  }
}
