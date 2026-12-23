import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { ApiKeyDoc, ConversionJobDoc, PlanTier, UserAccountDoc } from '../types/ledger';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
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
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client offline).');
      return false;
    }
    return true;
  }
}

export function subscribeToAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export async function ensureUserAccount(user: User): Promise<UserAccountDoc> {
  const userPath = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserAccountDoc;
    }
    const newAccount: UserAccountDoc = {
      uid: user.uid,
      email: (user.email || 'user@ledgerparse.app').slice(0, 200),
      displayName: (user.displayName || 'LedgerParse Member').slice(0, 120),
      planTier: 'free',
      creditsRemaining: 15,
      totalPagesConverted: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, newAccount);
    return {
      ...newAccount,
      creditsRemaining: 15,
      totalPagesConverted: 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export async function consumeUserCredits(uid: string, pages: number): Promise<void> {
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const current = snap.data() as UserAccountDoc;
    const nextCredits = Math.max(0, current.creditsRemaining - pages);
    await updateDoc(ref, {
      creditsRemaining: nextCredits,
      totalPagesConverted: increment(pages),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function upgradeUserPlan(
  uid: string,
  planTier: PlanTier,
  addedCredits: number,
): Promise<void> {
  const userPath = `users/${uid}`;
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    const currentCredits = snap.exists() ? (snap.data() as UserAccountDoc).creditsRemaining : 0;
    const nextCredits = Math.min(100000, currentCredits + addedCredits);
    await updateDoc(ref, {
      planTier,
      creditsRemaining: nextCredits,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function recordConversionJob(
  uid: string,
  job: Omit<ConversionJobDoc, 'id' | 'ownerId' | 'createdAtMs' | 'expiresAtMs' | 'status'>,
): Promise<string> {
  const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${uid}/conversions/${jobId}`;
  const expiresAt = Timestamp.fromMillis(Date.now() + 24 * 60 * 60 * 1000);
  try {
    await setDoc(doc(db, 'users', uid, 'conversions', jobId), {
      ownerId: uid,
      fileName: job.fileName.slice(0, 200),
      bankName: job.bankName.slice(0, 100),
      engineUsed: job.engineUsed,
      pageCount: Math.max(1, Math.min(1000, Math.round(job.pageCount))),
      transactionCount: Math.max(0, Math.min(50000, Math.round(job.transactionCount))),
      mathDiscrepancies: Math.max(0, Math.min(50000, Math.round(job.mathDiscrepancies))),
      exportFormat: job.exportFormat.slice(0, 32),
      status: 'completed',
      createdAt: serverTimestamp(),
      expiresAt,
    });
    return jobId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadActiveConversionJobs(uid: string): Promise<ConversionJobDoc[]> {
  const listPath = `users/${uid}/conversions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'conversions'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40),
    );
    const snap = await getDocs(q);
    const nowMs = Date.now();
    const active: ConversionJobDoc[] = [];
    const expiredIds: string[] = [];

    snap.docs.forEach((d) => {
      const data = d.data();
      const createdAtMs = data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : nowMs;
      const expiresAtMs = data.expiresAt instanceof Timestamp ? data.expiresAt.toMillis() : nowMs + 86400000;
      if (expiresAtMs <= nowMs || data.status === 'purged') {
        expiredIds.push(d.id);
      } else {
        active.push({
          id: d.id,
          ownerId: data.ownerId,
          fileName: data.fileName,
          bankName: data.bankName,
          engineUsed: data.engineUsed,
          pageCount: data.pageCount,
          transactionCount: data.transactionCount,
          mathDiscrepancies: data.mathDiscrepancies,
          exportFormat: data.exportFormat,
          status: data.status,
          createdAtMs,
          expiresAtMs,
        });
      }
    });

    // Enforce 24-hour auto-deletion sweep on expired metadata records
    if (expiredIds.length > 0) {
      const batch = writeBatch(db);
      expiredIds.forEach((id) => {
        batch.delete(doc(db, 'users', uid, 'conversions', id));
      });
      await batch.commit();
    }

    return active;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, listPath);
  }
}

export async function deleteConversionJobNow(uid: string, jobId: string): Promise<void> {
  const path = `users/${uid}/conversions/${jobId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'conversions', jobId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateConversionExportFormat(
  uid: string,
  jobId: string,
  exportFormat: string,
): Promise<void> {
  const path = `users/${uid}/conversions/${jobId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'conversions', jobId), {
      exportFormat: exportFormat.slice(0, 32),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function purgeAllConversionJobsNow(uid: string, jobIds: string[]): Promise<void> {
  if (jobIds.length === 0) return;
  const path = `users/${uid}/conversions`;
  try {
    const batch = writeBatch(db);
    jobIds.forEach((id) => {
      batch.delete(doc(db, 'users', uid, 'conversions', id));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createApiKeyRecord(
  uid: string,
  label: string,
): Promise<{ record: ApiKeyDoc; plainKey: string }> {
  const keyId = `key_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const randomSecret = Array.from(crypto.getRandomValues(new Uint8Array(18)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const plainKey = `lp_live_${randomSecret}`;
  const keyPrefix = plainKey.slice(0, 16);
  const keyHash = await sha256Hex(plainKey);
  const path = `users/${uid}/apiKeys/${keyId}`;

  try {
    await setDoc(doc(db, 'users', uid, 'apiKeys', keyId), {
      ownerId: uid,
      label: label.trim().slice(0, 80) || 'Production Key',
      keyPrefix,
      keyHash,
      status: 'active',
      createdAt: serverTimestamp(),
    });
    return {
      plainKey,
      record: {
        id: keyId,
        ownerId: uid,
        label: label.trim().slice(0, 80) || 'Production Key',
        keyPrefix,
        keyHash,
        status: 'active',
        createdAtMs: Date.now(),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadApiKeys(uid: string): Promise<ApiKeyDoc[]> {
  const path = `users/${uid}/apiKeys`;
  try {
    const q = query(
      collection(db, 'users', uid, 'apiKeys'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: data.ownerId,
        label: data.label,
        keyPrefix: data.keyPrefix,
        keyHash: data.keyHash,
        status: data.status,
        createdAtMs: data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function revokeApiKey(uid: string, keyId: string): Promise<void> {
  const path = `users/${uid}/apiKeys/${keyId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'apiKeys', keyId), {
      status: 'revoked',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
