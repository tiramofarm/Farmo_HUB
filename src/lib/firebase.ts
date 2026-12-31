import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import appletFirebaseConfig from '../../firebase-applet-config.json';
import { FOUNDER_EMAIL } from './constants';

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
  code?: string;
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

export const GOOGLE_CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar',
  'https://www.googleapis.com/auth/calendar.acls',
  'https://www.googleapis.com/auth/calendar.acls.readonly',
  'https://www.googleapis.com/auth/calendar.app.created',
  'https://www.googleapis.com/auth/calendar.calendarlist',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.calendars',
  'https://www.googleapis.com/auth/calendar.calendars.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.events.freebusy',
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.events.owned.readonly',
  'https://www.googleapis.com/auth/calendar.events.public.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.settings.readonly',
] as const;

export const GOOGLE_DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.activity',
  'https://www.googleapis.com/auth/drive.activity.readonly',
  'https://www.googleapis.com/auth/drive.appdata',
  'https://www.googleapis.com/auth/drive.apps.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.install',
  'https://www.googleapis.com/auth/drive.meet.readonly',
  'https://www.googleapis.com/auth/drive.metadata',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/drive.photos.readonly',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.scripts',
] as const;

export const GOOGLE_WORKSPACE_SCOPES = [
  ...GOOGLE_CALENDAR_SCOPES,
  ...GOOGLE_DRIVE_SCOPES,
] as const;

interface EnvFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  firestoreDatabaseId: string;
}

function cleanEnv(key: string, raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return fallback;
  if (trimmed === key) return fallback;
  if (/^(YOUR_|your-|MY_|PLACEHOLDER|undefined|null)/i.test(trimmed)) return fallback;
  return trimmed;
}

const bundledConfig = appletFirebaseConfig as Partial<EnvFirebaseConfig>;
const rawProjectId = cleanEnv(
  'VITE_FIREBASE_PROJECT_ID',
  import.meta.env.VITE_FIREBASE_PROJECT_ID,
  bundledConfig.projectId || ''
);

const rawEnvConfig: EnvFirebaseConfig = {
  apiKey: cleanEnv(
    'VITE_FIREBASE_API_KEY',
    import.meta.env.VITE_FIREBASE_API_KEY,
    bundledConfig.apiKey || ''
  ),
  authDomain: cleanEnv(
    'VITE_FIREBASE_AUTH_DOMAIN',
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    bundledConfig.authDomain || (rawProjectId ? `${rawProjectId}.firebaseapp.com` : '')
  ),
  projectId: rawProjectId,
  storageBucket: cleanEnv(
    'VITE_FIREBASE_STORAGE_BUCKET',
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    bundledConfig.storageBucket || (rawProjectId ? `${rawProjectId}.firebasestorage.app` : '')
  ),
  messagingSenderId: cleanEnv(
    'VITE_FIREBASE_MESSAGING_SENDER_ID',
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    bundledConfig.messagingSenderId || ''
  ),
  appId: cleanEnv(
    'VITE_FIREBASE_APP_ID',
    import.meta.env.VITE_FIREBASE_APP_ID,
    bundledConfig.appId || ''
  ),
  firestoreDatabaseId: cleanEnv(
    'VITE_FIREBASE_DATABASE_ID',
    import.meta.env.VITE_FIREBASE_DATABASE_ID,
    bundledConfig.firestoreDatabaseId || '(default)'
  ),
};

function isValidFirebaseConfig(cfg: EnvFirebaseConfig): boolean {
  const apiKeyOk = Boolean(cfg.apiKey && cfg.apiKey.startsWith('AIza') && cfg.apiKey.length >= 25);
  const projectIdOk = Boolean(
    cfg.projectId &&
      /^[a-z0-9-]+$/.test(cfg.projectId) &&
      !cfg.projectId.includes('your-project-id') &&
      cfg.projectId !== 'remixed-project-id'
  );
  const appIdOk = Boolean(cfg.appId && /^\d+:\d+:web:[a-f0-9]+$/i.test(cfg.appId));
  return apiKeyOk && projectIdOk && appIdOk;
}

export const firebaseConfigSummary = {
  hasApiKey: Boolean(rawEnvConfig.apiKey),
  hasAuthDomain: Boolean(rawEnvConfig.authDomain),
  hasProjectId: Boolean(rawEnvConfig.projectId),
  hasAppId: Boolean(rawEnvConfig.appId),
  projectId: rawEnvConfig.projectId || '',
  firestoreDatabaseId: rawEnvConfig.firestoreDatabaseId || '(default)',
};

let initializedApp: FirebaseApp | null = null;
let initializedDb: Firestore | null = null;
let initializedAuth: Auth | null = null;
let firebaseReady = false;

export const googleProvider = new GoogleAuthProvider();
GOOGLE_WORKSPACE_SCOPES.forEach((scope) => {
  googleProvider.addScope(scope);
});
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory cache for Google Workspace OAuth access token (never stored in localStorage/sessionStorage)
let cachedGoogleAccessToken: string | null = null;

export function setGoogleAccessToken(token: string | null): void {
  cachedGoogleAccessToken = token && token.trim() ? token.trim() : null;
}

export function getGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedGoogleAccessToken = null;
}

if (isValidFirebaseConfig(rawEnvConfig)) {
  try {
    initializedApp =
      getApps().length > 0
        ? getApp()
        : initializeApp({
            apiKey: rawEnvConfig.apiKey,
            authDomain: rawEnvConfig.authDomain,
            projectId: rawEnvConfig.projectId,
            storageBucket: rawEnvConfig.storageBucket,
            messagingSenderId: rawEnvConfig.messagingSenderId,
            appId: rawEnvConfig.appId,
          });

    const dbId =
      rawEnvConfig.firestoreDatabaseId && rawEnvConfig.firestoreDatabaseId !== '(default)'
        ? rawEnvConfig.firestoreDatabaseId
        : undefined;

    try {
      initializedDb = initializeFirestore(
        initializedApp,
        {
          experimentalAutoDetectLongPolling: true,
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        },
        dbId
      );
    } catch {
      try {
        initializedDb = initializeFirestore(
          initializedApp,
          { experimentalAutoDetectLongPolling: true },
          dbId
        );
      } catch {
        initializedDb = dbId ? getFirestore(initializedApp, dbId) : getFirestore(initializedApp);
      }
    }

    initializedAuth = getAuth(initializedApp);
    firebaseReady = Boolean(initializedApp && initializedDb && initializedAuth);
  } catch (err) {
    console.error('Gagal menginisialisasi Firebase SDK secara aman:', err);
    initializedApp = null;
    initializedDb = null;
    initializedAuth = null;
    firebaseReady = false;
  }
}

export const isFirebaseConfigured = firebaseReady;
export const app: FirebaseApp | null = initializedApp;
export const db: Firestore | null = initializedDb;
export const auth: Auth | null = initializedAuth;

export const SUPER_ADMIN_EMAIL = FOUNDER_EMAIL;

const rawAdminWa = cleanEnv(
  'VITE_ADMIN_WA_NUMBER',
  import.meta.env.VITE_ADMIN_WA_NUMBER,
  '6281234567890'
);
export const ADMIN_WA_NUMBER = /^[0-9+\-\s]{8,25}$/.test(rawAdminWa)
  ? rawAdminWa
  : '6281234567890';

const rawPrimaryTenant = cleanEnv(
  'VITE_PRIMARY_TENANT_ID',
  import.meta.env.VITE_PRIMARY_TENANT_ID,
  'tiramo-farm'
);
export const PRIMARY_TENANT_ID = /^[a-z0-9-]+$/.test(rawPrimaryTenant)
  ? rawPrimaryTenant
  : 'tiramo-farm';

export function extractFirebaseErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const rawCode = String((err as { code?: unknown }).code || '').trim();
    if (rawCode) return rawCode;
  }
  const message = err instanceof Error ? err.message : String(err || '');
  try {
    const parsed = JSON.parse(message) as { code?: string; error?: string };
    if (parsed?.code) return parsed.code;
    if (typeof parsed?.error === 'string') {
      if (/permission[-_\s]?denied|missing or insufficient permissions/i.test(parsed.error)) {
        return 'permission-denied';
      }
      const match = parsed.error.match(/\((auth\/[a-z-]+)\)/i);
      if (match) return match[1].toLowerCase();
    }
  } catch {
    // Plain string error
  }
  if (/permission[-_\s]?denied|missing or insufficient permissions/i.test(message)) {
    return 'permission-denied';
  }
  const inlineMatch = message.match(/(auth\/[a-z-]+)/i);
  if (inlineMatch) return inlineMatch[1].toLowerCase();
  return '';
}

export function getFirebaseErrorMessage(
  err: unknown,
  fallback = 'Terjadi kendala saat menghubungkan ke Firebase.'
): string {
  const code = extractFirebaseErrorCode(err);

  switch (code) {
    case 'auth/unauthorized-domain':
      return 'Domain belum diizinkan di Firebase Console > Authentication > Settings > Authorized domains.';
    case 'auth/popup-closed-by-user':
      return 'Login dibatalkan.';
    case 'auth/popup-blocked':
      return 'Popup diblokir browser, silakan izinkan popup atau coba lagi.';
    case 'auth/cancelled-popup-request':
      return 'Permintaan popup sebelumnya dibatalkan. Silakan coba masuk kembali.';
    case 'permission-denied':
    case 'firestore/permission-denied':
      return 'Akses database ditolak. Periksa Firestore Security Rules.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau kata sandi tidak cocok. Periksa kembali kredensial Anda.';
    case 'auth/email-already-in-use':
      return 'Email ini sudah terdaftar. Silakan masuk melalui tab Masuk.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter.';
    case 'auth/invalid-email':
      return 'Format alamat email tidak valid.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan login. Tunggu beberapa saat lalu coba lagi.';
    case 'auth/operation-not-allowed':
      return 'Metode login belum diaktifkan di Firebase Console > Authentication > Sign-in method.';
    case 'auth/network-request-failed':
      return 'Koneksi internet bermasalah. Periksa jaringan Anda lalu coba lagi.';
    case 'auth/account-exists-with-different-credential':
      return 'Email ini sudah terhubung dengan metode login lain. Gunakan metode masuk sebelumnya.';
    default: {
      const raw = err instanceof Error ? err.message : String(err || '');
      try {
        const parsed = JSON.parse(raw) as { error?: string };
        if (parsed?.error) {
          if (/permission[-_\s]?denied|missing or insufficient permissions/i.test(parsed.error)) {
            return 'Akses database ditolak. Periksa Firestore Security Rules.';
          }
          return parsed.error;
        }
      } catch {
        // Not JSON
      }
      if (/failed to fetch|unexpected end of json/i.test(raw)) {
        return 'Gagal terhubung ke layanan Firebase. Periksa koneksi internet dan konfigurasi environment.';
      }
      return raw || fallback;
    }
  }
}

export async function testConnection(): Promise<boolean> {
  if (!db) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    const code = extractFirebaseErrorCode(error);
    if (code === 'permission-denied') {
      // Reaching Firestore rules confirms active connectivity
      return true;
    }
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return false;
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const code = extractFirebaseErrorCode(error);
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    code: code || undefined,
    operationType,
    path,
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

if (isFirebaseConfigured) {
  void testConnection();
}
