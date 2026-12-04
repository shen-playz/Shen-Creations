import {initializeApp, getApps, getApp, type FirebaseApp} from 'firebase/app';
import {getAuth, GoogleAuthProvider, type Auth, type User} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore, type Firestore} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const PORTFOLIO_ADMIN_EMAIL = 'shehan200518@gmail.com';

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

export function isFirebaseConfigured(): boolean {
  const pid = (firebaseConfig?.projectId || '').trim();
  const key = (firebaseConfig?.apiKey || '').trim();
  return Boolean(
    pid &&
      key &&
      pid !== 'remixed-project-id' &&
      firebaseConfig?.firestoreDatabaseId !== 'remixed-firestore-database-id',
  );
}

const app: FirebaseApp | null = isFirebaseConfigured()
  ? getApps().length
    ? getApp()
    : initializeApp(firebaseConfig)
  : null;

export const db: Firestore | null = app
  ? getFirestore(app, firebaseConfig.firestoreDatabaseId || '(default)')
  : null;

export const auth: Auth | null = app ? getAuth(app) : null;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

export function isAuthorizedPortfolioAdmin(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === PORTFOLIO_ADMIN_EMAIL.toLowerCase();
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map(provider => ({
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

export async function testConnection(): Promise<void> {
  if (connectionTested || !db || typeof window === 'undefined') return;
  try {
    const backoff = Number(localStorage.getItem('vante_cloud_quota_backoff_until_v1') || '0') || 0;
    if (backoff > Date.now()) {
      connectionTested = true;
      return;
    }
  } catch {}
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    } else if (/quota\s*(limit\s*)?exceeded|free daily read units|resource-exhausted/i.test(msg)) {
      try {
        localStorage.setItem('vante_cloud_quota_backoff_until_v1', String(Date.now() + 10 * 60 * 1000));
      } catch {}
    }
  }
}

void testConnection();
