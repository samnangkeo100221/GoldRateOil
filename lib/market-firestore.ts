import {
  doc,
  setDoc,
  deleteDoc,
  collection,
  query,
  where,
  orderBy,
  limit,
  getDocs,
  onSnapshot,
  serverTimestamp,
  Timestamp,
  documentId,
} from 'firebase/firestore';
import {
  db,
  auth,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from '@/lib/firebase';
import { MarketState } from '@/lib/indicators';

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

/**
 * Firestore Collection Structure:
 * 1. `/market_feeds/current`: Single real-time document storing the latest live USD/KHR,
 *    Gold (XAU/oz, Tael, Chi), and Fuel (Cambodia Gasoline/Diesel, ICE Brent, NYMEX WTI) prices
 *    with `recordedAtMs` and `updatedAt` server timestamp.
 * 2. `/market_snapshots/{snapshotId}`: Time-series historical collection indexed by `recordedAtMs`
 *    and `createdAt` server timestamp for efficient chronological querying and historical delta analysis.
 */
export interface MarketFeedCurrentDoc {
  authorId: string;
  acledaBuy: number;
  acledaSell: number;
  interRate: number;
  marketBuy: number;
  marketSell: number;
  goldOz: number;
  goldTael: number;
  goldChi: number;
  khGasoline: number;
  khDiesel: number;
  brentOil: number;
  wtiOil: number;
  timeframe: '1h' | '4h' | '1d' | '1M';
  recordedAtMs: number;
  updatedAt?: Timestamp;
}

export interface MarketSnapshotHistoryDoc {
  snapshotId: string;
  authorId: string;
  acledaBuy: number;
  acledaSell: number;
  interRate: number;
  goldOz: number;
  goldTael: number;
  khGasoline: number;
  khDiesel: number;
  brentOil: number;
  wtiOil: number;
  timeframe: '1h' | '4h' | '1d' | '1M';
  recordedAtMs: number;
  createdAt?: Timestamp;
}

function clampPrice(val: number | null | undefined): number {
  if (typeof val !== 'number' || isNaN(val)) return 0;
  return Math.max(0, Math.min(1000000, Number(val.toFixed(2))));
}

/**
 * Publishes the current live market state to `/market_feeds/current`
 * and optionally appends a time-series snapshot to `/market_snapshots/{snapshotId}`.
 */
export async function syncMarketDataToFirestore(
  state: MarketState,
  recordHistorySnapshot = false
): Promise<{ feedSynced: boolean; snapshotId: string | null }> {
  const uid = auth.currentUser?.uid;
  if (!uid || !ID_REGEX.test(uid)) {
    return { feedSynced: false, snapshotId: null };
  }

  const nowMs = Date.now();
  const taelPrice =
    state.goldOz !== null
      ? (state.goldOz / 31.1035) * 37.5 + (state.khGoldPremiumPerTael || 0)
      : 0;
  const chiPrice = taelPrice / 10;

  const feedPath = 'market_feeds/current';
  const validTf: '1h' | '4h' | '1d' | '1M' =
    state.timeframe === '1h' ||
    state.timeframe === '4h' ||
    state.timeframe === '1d' ||
    state.timeframe === '1M'
      ? state.timeframe
      : '1d';

  try {
    await setDoc(doc(db, 'market_feeds', 'current'), {
      authorId: uid,
      acledaBuy: clampPrice(state.acledaBuy),
      acledaSell: clampPrice(state.acledaSell),
      interRate: clampPrice(state.interRate),
      marketBuy: clampPrice(state.marketBuy),
      marketSell: clampPrice(state.marketSell),
      goldOz: clampPrice(state.goldOz),
      goldTael: clampPrice(taelPrice),
      goldChi: clampPrice(chiPrice),
      khGasoline: clampPrice(state.khGasoline),
      khDiesel: clampPrice(state.khDiesel),
      brentOil: clampPrice(state.brentOil),
      wtiOil: clampPrice(state.wtiOil),
      timeframe: validTf,
      recordedAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, feedPath);
  }

  if (!recordHistorySnapshot) {
    return { feedSynced: true, snapshotId: null };
  }

  const snapshotId = `snap_${nowMs}`;
  const snapshotPath = `market_snapshots/${snapshotId}`;
  try {
    await setDoc(doc(db, 'market_snapshots', snapshotId), {
      snapshotId,
      authorId: uid,
      acledaBuy: clampPrice(state.acledaBuy),
      acledaSell: clampPrice(state.acledaSell),
      interRate: clampPrice(state.interRate),
      goldOz: clampPrice(state.goldOz),
      goldTael: clampPrice(taelPrice),
      khGasoline: clampPrice(state.khGasoline),
      khDiesel: clampPrice(state.khDiesel),
      brentOil: clampPrice(state.brentOil),
      wtiOil: clampPrice(state.wtiOil),
      timeframe: validTf,
      recordedAtMs: nowMs,
      createdAt: serverTimestamp(),
    });
    return { feedSynced: true, snapshotId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, snapshotPath);
  }
}

/**
 * Subscribes to `/market_feeds/current` for real-time updates pushed by the Owner.
 */
export function subscribeToCurrentMarketFeed(
  onUpdate: (docData: MarketFeedCurrentDoc) => void
): () => void {
  const feedPath = 'market_feeds/current';
  return onSnapshot(
    doc(db, 'market_feeds', 'current'),
    (snap) => {
      if (snap.exists()) {
        onUpdate(snap.data() as MarketFeedCurrentDoc);
      }
    },
    (error) => {
      if (isFirestoreOfflineError(error)) return;
      try {
        handleFirestoreError(error, OperationType.GET, feedPath);
      } catch {
        // logged via handleFirestoreError
      }
    }
  );
}

/**
 * Queries historical snapshots from `/market_snapshots` ordered chronologically by `recordedAtMs`
 * with deterministic Enterprise Firestore ordering (`orderBy('recordedAtMs', 'desc'), orderBy(documentId(), 'desc')`).
 */
export async function queryHistoricalMarketSnapshots(
  maxResults = 25
): Promise<MarketSnapshotHistoryDoc[]> {
  const path = 'market_snapshots';
  const safeLimit = Math.max(1, Math.min(50, maxResults));
  try {
    const q = query(
      collection(db, path),
      where('recordedAtMs', '>', 0),
      orderBy('recordedAtMs', 'desc'),
      orderBy(documentId(), 'desc'),
      limit(safeLimit)
    );
    const snap = await getDocs(q);
    const out: MarketSnapshotHistoryDoc[] = [];
    snap.forEach((d) => {
      out.push(d.data() as MarketSnapshotHistoryDoc);
    });
    return out;
  } catch (error) {
    if (isFirestoreOfflineError(error)) {
      console.warn('Firestore offline while loading market snapshots.');
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteHistoricalSnapshot(
  snapshotId: string
): Promise<void> {
  if (!ID_REGEX.test(snapshotId)) return;
  const path = `market_snapshots/${snapshotId}`;
  try {
    await deleteDoc(doc(db, 'market_snapshots', snapshotId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
