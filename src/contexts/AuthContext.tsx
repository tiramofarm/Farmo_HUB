import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { FOUNDER_EMAIL, isFounderUser } from '../lib/constants';
import {
  auth,
  clearGoogleAccessToken,
  extractFirebaseErrorCode,
  getFirebaseErrorMessage,
  getGoogleAccessToken,
  googleProvider,
  isFirebaseConfigured,
  setGoogleAccessToken,
} from '../lib/firebase';
import {
  loadWorkspaceData,
  resolveUserAccess,
  submitPartnerRegistration,
} from '../services/dataService';
import type {
  AuthUserProfile,
  Registration,
  Role,
  UserWorkspace,
  WorkspaceData,
} from '../types';
import { notify } from '../components/ToastHost';

export type PreviewPreset = 'superadmin' | 'pengelola' | 'investor' | 'new_partner';

const PREVIEW_USERS: Record<PreviewPreset, AuthUserProfile> = {
  superadmin: {
    uid: 'super-admin-tiramo',
    email: FOUNDER_EMAIL,
    displayName: 'H. Ahmad Fauzi (Founder)',
    emailVerified: true,
  },
  pengelola: {
    uid: 'demo-pengelola-01',
    email: 'pengelola@tiramofarm.id',
    displayName: 'Dedi Kurniawan (Pengelola)',
    emailVerified: true,
  },
  investor: {
    uid: 'demo-investor-01',
    email: 'budi.investor@example.com',
    displayName: 'Budi Santoso (Investor A)',
    emailVerified: true,
  },
  new_partner: {
    uid: `mitra-baru-${Date.now().toString(36)}`,
    email: 'petani.baru@example.com',
    displayName: 'Calon Mitra Jamur',
    emailVerified: true,
  },
};

export interface AuthContextValue {
  authReady: boolean;
  user: AuthUserProfile | null;
  isSuperAdmin: boolean;
  isFounder: boolean;
  authLoading: boolean;
  googleLoading: boolean;
  authError: string | null;
  accessError: string | null;
  popupBlockedNotice: boolean;
  workspaceLink: UserWorkspace | null;
  registration: Registration | null;
  workspaceData: WorkspaceData | null;
  loadingWorkspace: boolean;
  googleAccessToken: string | null;
  connectingCalendar: boolean;
  setWorkspaceData: React.Dispatch<React.SetStateAction<WorkspaceData | null>>;
  setWorkspaceLink: React.Dispatch<React.SetStateAction<UserWorkspace | null>>;
  loginWithGoogle: () => Promise<void>;
  loginWithGoogleRedirect: () => Promise<void>;
  connectGoogleCalendar: () => Promise<string | null>;
  connectGoogleWorkspace: (serviceLabel?: string) => Promise<string | null>;
  invalidateGoogleAccessToken: () => void;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (payload: {
    fullName: string;
    email: string;
    password: string;
  }) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  loginWithPreview: (preset: PreviewPreset) => void;
  switchPreviewRole: (nextRole: Role) => void;
  switchWorkspace: (nextTenantId: string, nextFarmName: string) => Promise<void>;
  submitRegistration: (payload: {
    farmName: string;
    ownerName: string;
    city: string;
    baglogCapacity: number;
    whatsapp: string;
  }) => Promise<void>;
  refreshAccess: () => Promise<void>;
  reloadWorkspace: () => Promise<void>;
  logout: () => Promise<void>;
  clearErrors: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured);
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [connectingCalendar, setConnectingCalendar] = useState(false);
  const [googleAccessToken, setGoogleAccessTokenState] = useState<string | null>(() =>
    getGoogleAccessToken()
  );
  const [authError, setAuthError] = useState<string | null>(null);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [popupBlockedNotice, setPopupBlockedNotice] = useState(false);

  const [workspaceLink, setWorkspaceLink] = useState<UserWorkspace | null>(null);
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [workspaceData, setWorkspaceData] = useState<WorkspaceData | null>(null);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const activeHydrateIdRef = useRef(0);

  const hydrateUserAccess = useCallback(async (profile: AuthUserProfile) => {
    const hydrateId = ++activeHydrateIdRef.current;
    setLoadingWorkspace(true);
    setAccessError(null);
    try {
      const access = await resolveUserAccess(profile);
      if (hydrateId !== activeHydrateIdRef.current) return;

      const founderActive = isFounderUser(profile);
      const effectiveLink: UserWorkspace | null = access.workspaceLink
        ? founderActive
          ? {
              ...access.workspaceLink,
              role: 'management',
              status: 'active',
            }
          : access.workspaceLink
        : null;

      setWorkspaceLink(effectiveLink);
      setRegistration(access.registration);

      if (effectiveLink && (founderActive || effectiveLink.status === 'active')) {
        const ws = await loadWorkspaceData(
          effectiveLink.tenantId,
          founderActive ? 'management' : effectiveLink.role,
          effectiveLink.investorId
        );
        if (hydrateId !== activeHydrateIdRef.current) return;
        setWorkspaceData(ws);
      } else {
        setWorkspaceData(null);
      }
    } catch (err) {
      if (hydrateId !== activeHydrateIdRef.current) return;
      const msg = getFirebaseErrorMessage(
        err,
        'Gagal memuat data workspace dari Cloud Firestore.'
      );
      setAccessError(msg);
      setWorkspaceData(null);
      notify.error(msg);
    } finally {
      if (hydrateId === activeHydrateIdRef.current) {
        setLoadingWorkspace(false);
      }
    }
  }, []);

  // Process returning Google Redirect login (when popup fallback triggered) & subscribe to Firebase Auth
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) return;
    let active = true;

    void getRedirectResult(auth)
      .then((res) => {
        if (!active || !res?.user) return;
        const credential = GoogleAuthProvider.credentialFromResult(res);
        if (credential?.accessToken) {
          setGoogleAccessToken(credential.accessToken);
          setGoogleAccessTokenState(credential.accessToken);
        }
        notify.success(`Selamat datang kembali, ${res.user.displayName || res.user.email}!`);
      })
      .catch((err) => {
        if (!active) return;
        const code = extractFirebaseErrorCode(err);
        if (code === 'auth/popup-closed-by-user') return;
        const msg = getFirebaseErrorMessage(err, 'Gagal menyelesaikan login Google.');
        setAuthError(msg);
        notify.error(msg);
      });

    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (!active) return;
      if (fbUser) {
        const profile: AuthUserProfile = {
          uid: fbUser.uid,
          email: (fbUser.email || '').trim().toLowerCase(),
          displayName: fbUser.displayName || fbUser.email || 'Pengguna FamoHUB',
          photoURL: fbUser.photoURL || undefined,
          emailVerified: fbUser.emailVerified,
        };
        setUser(profile);
        setAuthError(null);
        setPopupBlockedNotice(false);
        void hydrateUserAccess(profile);
      } else {
        activeHydrateIdRef.current += 1;
        clearGoogleAccessToken();
        setGoogleAccessTokenState(null);
        setUser(null);
        setWorkspaceLink(null);
        setRegistration(null);
        setWorkspaceData(null);
        setAccessError(null);
        setLoadingWorkspace(false);
      }
      setAuthReady(true);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [hydrateUserAccess]);

  const loginWithPreview = useCallback(
    (preset: PreviewPreset) => {
      const profile =
        preset === 'new_partner'
          ? {
              ...PREVIEW_USERS.new_partner,
              uid: `mitra-baru-${Date.now().toString(36)}`,
            }
          : PREVIEW_USERS[preset];
      setAuthError(null);
      setAccessError(null);
      setUser(profile);
      void hydrateUserAccess(profile);
    },
    [hydrateUserAccess]
  );

  const loginWithGoogleRedirect = useCallback(async () => {
    if (!isFirebaseConfigured || !auth) {
      loginWithPreview('superadmin');
      notify.info('Masuk menggunakan mode pratinjau lokal Super Admin.');
      return;
    }
    setAuthError(null);
    setGoogleLoading(true);
    setAuthLoading(true);
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      const msg = getFirebaseErrorMessage(err, 'Gagal mengalihkan ke halaman login Google.');
      setAuthError(msg);
      notify.error(msg);
      setGoogleLoading(false);
      setAuthLoading(false);
    }
  }, [loginWithPreview]);

  const loginWithGoogle = useCallback(async () => {
    if (googleLoading || authLoading) return;

    if (!isFirebaseConfigured || !auth) {
      loginWithPreview('superadmin');
      notify.info('Masuk menggunakan mode pratinjau lokal Super Admin.');
      return;
    }

    setAuthError(null);
    setPopupBlockedNotice(false);
    setGoogleLoading(true);
    setAuthLoading(true);

    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (credential?.accessToken) {
        setGoogleAccessToken(credential.accessToken);
        setGoogleAccessTokenState(credential.accessToken);
      }
    } catch (err) {
      const code = extractFirebaseErrorCode(err);

      if (code === 'auth/popup-closed-by-user') {
        const msg = getFirebaseErrorMessage(err, 'Login dibatalkan.');
        notify.info(msg);
      } else if (
        code === 'auth/popup-blocked' ||
        code === 'auth/cancelled-popup-request'
      ) {
        const msg =
          code === 'auth/popup-blocked'
            ? 'Popup diblokir browser, silakan izinkan popup atau coba lagi.'
            : 'Permintaan popup dibatalkan, mengalihkan ke metode login langsung...';
        setPopupBlockedNotice(true);
        setAuthError(msg);
        notify.warning(`${msg} Mengalihkan ke Google Sign-In...`);

        // Automatic fallback to signInWithRedirect for mobile browsers / strict popup blockers
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          const redirectMsg = getFirebaseErrorMessage(
            redirectErr,
            'Popup diblokir browser, silakan izinkan popup atau coba lagi.'
          );
          setAuthError(redirectMsg);
          notify.error(redirectMsg);
        }
      } else {
        const msg = getFirebaseErrorMessage(err, 'Gagal masuk dengan Google.');
        setAuthError(msg);
        notify.error(msg);
      }
    } finally {
      setGoogleLoading(false);
      setAuthLoading(false);
    }
  }, [googleLoading, authLoading, loginWithPreview]);

  const invalidateGoogleAccessToken = useCallback(() => {
    clearGoogleAccessToken();
    setGoogleAccessTokenState(null);
  }, []);

  const connectGoogleWorkspace = useCallback(
    async (serviceLabel = 'Google Workspace'): Promise<string | null> => {
      if (connectingCalendar) return getGoogleAccessToken();
      if (!isFirebaseConfigured || !auth) {
        notify.error(`Konfigurasi Firebase belum aktif untuk menghubungkan ${serviceLabel}.`);
        return null;
      }

      setConnectingCalendar(true);
      try {
        googleProvider.setCustomParameters({ prompt: 'consent select_account' });
        const result = await signInWithPopup(auth, googleProvider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (!credential?.accessToken) {
          notify.error(
            `Token akses ${serviceLabel} tidak diterima. Silakan setujui izin akses saat login.`
          );
          return null;
        }
        setGoogleAccessToken(credential.accessToken);
        setGoogleAccessTokenState(credential.accessToken);
        notify.success(`${serviceLabel} berhasil terhubung.`);
        return credential.accessToken;
      } catch (err) {
        const code = extractFirebaseErrorCode(err);
        if (code === 'auth/popup-closed-by-user') {
          notify.info(`Koneksi ${serviceLabel} dibatalkan.`);
        } else {
          notify.error(getFirebaseErrorMessage(err, `Gagal menghubungkan ${serviceLabel}.`));
        }
        return null;
      } finally {
        setConnectingCalendar(false);
      }
    },
    [connectingCalendar]
  );

  const connectGoogleCalendar = useCallback(
    () => connectGoogleWorkspace('Google Calendar'),
    [connectGoogleWorkspace]
  );

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      if (authLoading || googleLoading) return;
      const cleanEmail = email.trim().toLowerCase();
      setAuthError(null);

      if (!isFirebaseConfigured || !auth) {
        setAuthLoading(true);
        try {
          if (cleanEmail.includes('pengelola')) {
            loginWithPreview('pengelola');
          } else if (cleanEmail.includes('investor')) {
            loginWithPreview('investor');
          } else if (cleanEmail === FOUNDER_EMAIL) {
            loginWithPreview('superadmin');
          } else {
            const customProfile: AuthUserProfile = {
              uid: `mitra-preview-${cleanEmail.replace(/[^a-z0-9]/g, '').slice(0, 16) || 'user'}`,
              email: cleanEmail || 'petani.mitra@example.com',
              displayName: cleanEmail.split('@')[0] || 'Pengguna FamoHUB',
              emailVerified: true,
            };
            setUser(customProfile);
            await hydrateUserAccess(customProfile);
          }
          notify.success('Berhasil masuk ke workspace FARMO HUB.');
        } finally {
          setAuthLoading(false);
        }
        return;
      }

      setAuthLoading(true);
      try {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
      } catch (err) {
        const msg = getFirebaseErrorMessage(err, 'Gagal masuk dengan email dan kata sandi.');
        setAuthError(msg);
        notify.error(msg);
      } finally {
        setAuthLoading(false);
      }
    },
    [authLoading, googleLoading, loginWithPreview, hydrateUserAccess]
  );

  const registerWithEmail = useCallback(
    async (payload: { fullName: string; email: string; password: string }) => {
      if (authLoading || googleLoading) return;
      const cleanEmail = payload.email.trim().toLowerCase();
      const cleanName = payload.fullName.trim();
      setAuthError(null);

      if (!isFirebaseConfigured || !auth) {
        setAuthLoading(true);
        try {
          const newPartnerProfile: AuthUserProfile = {
            uid: `mitra-baru-${Date.now().toString(36)}`,
            email: cleanEmail,
            displayName: cleanName,
            emailVerified: true,
          };
          setUser(newPartnerProfile);
          await hydrateUserAccess(newPartnerProfile);
          notify.success('Akun dibuat. Lanjutkan melengkapi profil farm Anda.');
        } finally {
          setAuthLoading(false);
        }
        return;
      }

      setAuthLoading(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, payload.password);
        if (cleanName) {
          await updateProfile(cred.user, { displayName: cleanName });
        }
        notify.success('Akun berhasil dibuat. Lengkapi profil farm untuk aktivasi workspace.');
      } catch (err) {
        const msg = getFirebaseErrorMessage(err, 'Gagal membuat akun baru.');
        setAuthError(msg);
        notify.error(msg);
      } finally {
        setAuthLoading(false);
      }
    },
    [authLoading, googleLoading, hydrateUserAccess]
  );

  const resetPassword = useCallback(async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!isFirebaseConfigured || !auth) {
      notify.info(`Mode pratinjau: tautan reset kata sandi disimulasikan ke ${cleanEmail}.`);
      return;
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
      notify.success(`Tautan pengaturan ulang kata sandi telah dikirim ke ${cleanEmail}.`);
    } catch (err) {
      const msg = getFirebaseErrorMessage(err, 'Gagal mengirim email reset kata sandi.');
      notify.error(msg);
      throw new Error(msg);
    }
  }, []);

  const switchPreviewRole = useCallback(
    (nextRole: Role) => {
      if (nextRole === 'management') loginWithPreview('superadmin');
      else if (nextRole === 'pengelola') loginWithPreview('pengelola');
      else loginWithPreview('investor');
    },
    [loginWithPreview]
  );

  const switchWorkspace = useCallback(
    async (nextTenantId: string, nextFarmName: string) => {
      if (!workspaceLink) return;
      setLoadingWorkspace(true);
      try {
        const ws = await loadWorkspaceData(nextTenantId, 'management');
        setWorkspaceLink({
          ...workspaceLink,
          tenantId: nextTenantId,
          farmName: nextFarmName,
          role: 'management',
        });
        setWorkspaceData(ws);
        notify.success(`Berpindah ke workspace ${nextFarmName}.`);
      } catch (err) {
        notify.error(getFirebaseErrorMessage(err, 'Gagal berpindah workspace.'));
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [workspaceLink]
  );

  const submitRegistration = useCallback(
    async (payload: {
      farmName: string;
      ownerName: string;
      city: string;
      baglogCapacity: number;
      whatsapp: string;
    }) => {
      if (!user) return;
      try {
        const reg = await submitPartnerRegistration(user, payload);
        setRegistration(reg);
      } catch (err) {
        throw new Error(getFirebaseErrorMessage(err, 'Gagal mengirim pendaftaran workspace.'));
      }
    },
    [user]
  );

  const refreshAccess = useCallback(async () => {
    if (!user) return;
    await hydrateUserAccess(user);
  }, [user, hydrateUserAccess]);

  const reloadWorkspace = useCallback(async () => {
    if (!workspaceLink) return;
    const founderActive = isFounderUser(user);
    const ws = await loadWorkspaceData(
      workspaceLink.tenantId,
      founderActive ? 'management' : workspaceLink.role,
      workspaceLink.investorId
    );
    setWorkspaceData(ws);
  }, [workspaceLink, user]);

  const logout = useCallback(async () => {
    try {
      if (isFirebaseConfigured && auth) {
        await signOut(auth);
      }
    } catch (err) {
      notify.error(getFirebaseErrorMessage(err, 'Gagal keluar dari akun.'));
    } finally {
      activeHydrateIdRef.current += 1;
      clearGoogleAccessToken();
      setGoogleAccessTokenState(null);
      setUser(null);
      setWorkspaceLink(null);
      setRegistration(null);
      setWorkspaceData(null);
      setAuthError(null);
      setAccessError(null);
      setPopupBlockedNotice(false);
    }
  }, []);

  const clearErrors = useCallback(() => {
    setAuthError(null);
    setAccessError(null);
    setPopupBlockedNotice(false);
  }, []);

  const isSuperAdmin = useMemo(() => isFounderUser(user), [user]);

  const effectiveWorkspaceLink = useMemo<UserWorkspace | null>(() => {
    if (!workspaceLink) return null;
    if (isSuperAdmin) {
      return {
        ...workspaceLink,
        role: 'management',
        status: 'active',
      };
    }
    return workspaceLink;
  }, [workspaceLink, isSuperAdmin]);

  const value = useMemo<AuthContextValue>(
    () => ({
      authReady,
      user,
      isSuperAdmin,
      isFounder: isSuperAdmin,
      authLoading,
      googleLoading,
      authError,
      accessError,
      popupBlockedNotice,
      workspaceLink: effectiveWorkspaceLink,
      registration,
      workspaceData,
      loadingWorkspace,
      googleAccessToken,
      connectingCalendar,
      setWorkspaceData,
      setWorkspaceLink,
      loginWithGoogle,
      loginWithGoogleRedirect,
      connectGoogleCalendar,
      connectGoogleWorkspace,
      invalidateGoogleAccessToken,
      loginWithEmail,
      registerWithEmail,
      resetPassword,
      loginWithPreview,
      switchPreviewRole,
      switchWorkspace,
      submitRegistration,
      refreshAccess,
      reloadWorkspace,
      logout,
      clearErrors,
    }),
    [
      authReady,
      user,
      isSuperAdmin,
      authLoading,
      googleLoading,
      authError,
      accessError,
      popupBlockedNotice,
      effectiveWorkspaceLink,
      registration,
      workspaceData,
      loadingWorkspace,
      googleAccessToken,
      connectingCalendar,
      loginWithGoogle,
      loginWithGoogleRedirect,
      connectGoogleCalendar,
      connectGoogleWorkspace,
      invalidateGoogleAccessToken,
      loginWithEmail,
      registerWithEmail,
      resetPassword,
      loginWithPreview,
      switchPreviewRole,
      switchWorkspace,
      submitRegistration,
      refreshAccess,
      reloadWorkspace,
      logout,
      clearErrors,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam <AuthProvider>.');
  }
  return ctx;
}
