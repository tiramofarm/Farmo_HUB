import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  LogOut,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  Sprout,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import type {
  AuthUserProfile,
  LandingContentConfig,
  LandingPageConfig,
  QrisPaymentConfig,
  Registration,
} from '../types';
import { ADMIN_WA_NUMBER, isFirebaseConfigured } from '../lib/firebase';
import {
  buildRegistrationWaLink,
  formatDateID,
  formatInteger,
  normalizeWaNumber,
} from '../utils/format';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';
import { BrandLogo } from '../components/BrandLogo';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { RippleButton } from '../components/RippleButton';
import { Modal } from '../components/Modal';
import { PartnerQrisCheckoutCard } from '../components/PartnerQrisCheckoutCard';
import { notify } from '../components/ToastHost';

interface AuthGatePageProps {
  user: AuthUserProfile | null;
  registration: Registration | null;
  landingConfig: LandingPageConfig;
  landingContent: LandingContentConfig;
  billingQris?: QrisPaymentConfig;
  isPreviewMode?: boolean;
  onExitPreview?: () => void;
  authLoading: boolean;
  googleLoading: boolean;
  authError: string | null;
  accessError: string | null;
  popupBlockedNotice: boolean;
  onGoogleLogin: () => Promise<void>;
  onGoogleRedirectLogin: () => Promise<void>;
  onEmailLogin: (email: string, password: string) => Promise<void>;
  onEmailRegister: (payload: {
    fullName: string;
    email: string;
    password: string;
  }) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onPreviewLogin: (preset: 'superadmin' | 'pengelola' | 'investor' | 'new_partner') => void;
  onSubmitRegistration: (payload: {
    farmName: string;
    ownerName: string;
    city: string;
    baglogCapacity: number;
    whatsapp: string;
  }) => Promise<void>;
  onRefreshStatus: () => Promise<void>;
  onLogout: () => Promise<void>;
}

type InfoSectionKey = 'ekosistem' | 'operasional' | 'akuntansi' | 'paketSaas';
type AuthScreenState = 'access_error' | 'pending' | 'rejected' | 'onboarding' | 'auth_form';

const LIQUID_SPRING = { type: 'spring' as const, stiffness: 320, damping: 28 };

function GoogleColorIcon() {
  return (
    <svg className="w-[18px] h-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3c-1.08.72-2.46 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.28a12 12 0 0 0 0 10.76l4-3.09Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09C6.23 6.87 8.88 4.76 12 4.76Z"
      />
    </svg>
  );
}

export function AuthGatePage({
  user,
  registration,
  landingConfig,
  landingContent,
  billingQris,
  isPreviewMode = false,
  onExitPreview,
  authLoading,
  googleLoading,
  authError,
  accessError,
  popupBlockedNotice,
  onGoogleLogin,
  onGoogleRedirectLogin,
  onEmailLogin,
  onEmailRegister,
  onPasswordReset,
  onPreviewLogin,
  onSubmitRegistration,
  onRefreshStatus,
  onLogout,
}: AuthGatePageProps) {
  const [authTab, setAuthTab] = useState<'masuk' | 'daftar'>('masuk');
  const [activeInfoModal, setActiveInfoModal] = useState<InfoSectionKey | null>(null);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const authCardRef = useRef<HTMLDivElement>(null);
  const loginEmailRef = useRef<HTMLInputElement>(null);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [localAuthError, setLocalAuthError] = useState('');

  // Register form state
  const [regFullName, setRegFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Forgot Password modal state
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSending, setForgotSending] = useState(false);
  const [forgotFeedback, setForgotFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Partner Onboarding Form state (after login, before workspace creation)
  const [farmName, setFarmName] = useState('');
  const [ownerName, setOwnerName] = useState(user?.displayName || '');
  const [city, setCity] = useState('');
  const [baglogCapacity, setBaglogCapacity] = useState('5000');
  const [whatsapp, setWhatsapp] = useState('628');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    setHeroImgFailed(false);
  }, [landingConfig.heroImageUrl]);

  useEffect(() => {
    if (user?.displayName) {
      setOwnerName(user.displayName);
    }
  }, [user?.displayName]);

  const screenState: AuthScreenState = isPreviewMode
    ? 'auth_form'
    : user && accessError
      ? 'access_error'
      : user && registration && registration.status === 'pending'
        ? 'pending'
        : user && registration && registration.status === 'rejected'
          ? 'rejected'
          : user && !registration
            ? 'onboarding'
            : 'auth_form';

  const navItems: Array<{ key: InfoSectionKey; label: string }> = [
    { key: 'ekosistem', label: landingContent.ekosistem.tabLabel || 'Ekosistem' },
    { key: 'operasional', label: landingContent.operasional.tabLabel || 'Operasional' },
    { key: 'akuntansi', label: landingContent.akuntansi.tabLabel || 'Akuntansi' },
    { key: 'paketSaas', label: landingContent.paketSaas.tabLabel || 'Paket SaaS' },
  ];

  const activeCmsSection = activeInfoModal ? landingContent[activeInfoModal] : null;

  const handleCopyWaUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify.success('Tautan konfirmasi WhatsApp disalin ke clipboard.');
    } catch {
      notify.error('Gagal menyalin tautan WhatsApp.');
    }
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const waClean = normalizeWaNumber(whatsapp);
    if (!farmName.trim() || !ownerName.trim() || !city.trim()) {
      const msg = 'Mohon lengkapi nama farm, nama pemilik, dan kota kumbung.';
      setFormError(msg);
      notify.error(msg);
      return;
    }
    if (waClean.length < 10) {
      const msg = 'Masukkan nomor WhatsApp aktif dengan format 628xxx.';
      setFormError(msg);
      notify.error(msg);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmitRegistration({
        farmName: farmName.trim(),
        ownerName: ownerName.trim(),
        city: city.trim(),
        baglogCapacity: Number(baglogCapacity) || 0,
        whatsapp: waClean,
      });
      notify.success('Pendaftaran berhasil dikirim. Silakan konfirmasi via WhatsApp.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengirim pendaftaran.';
      setFormError(msg);
      notify.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLoginFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalAuthError('');
    const emailTrim = loginEmail.trim();
    if (!emailTrim || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
      setLocalAuthError('Masukkan alamat email perusahaan yang valid.');
      return;
    }
    if (isFirebaseConfigured && loginPassword.length < 6) {
      setLocalAuthError('Masukkan kata sandi minimal 6 karakter.');
      return;
    }
    if (!loginPassword.trim()) {
      setLocalAuthError('Mohon masukkan kata sandi akun Anda.');
      return;
    }
    await onEmailLogin(emailTrim, loginPassword);
  };

  const handleRegisterFormSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalAuthError('');
    const nameTrim = regFullName.trim();
    const emailTrim = regEmail.trim();
    if (nameTrim.length < 2) {
      setLocalAuthError('Masukkan nama lengkap Anda (minimal 2 karakter).');
      return;
    }
    if (!emailTrim || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim)) {
      setLocalAuthError('Format alamat email tidak valid.');
      return;
    }
    if (regPassword.length < 6) {
      setLocalAuthError('Kata sandi minimal 6 karakter.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setLocalAuthError('Konfirmasi kata sandi tidak cocok.');
      return;
    }
    await onEmailRegister({
      fullName: nameTrim,
      email: emailTrim,
      password: regPassword,
    });
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setForgotFeedback(null);
    const target = forgotEmail.trim();
    if (!target || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) {
      setForgotFeedback({ type: 'err', text: 'Masukkan alamat email yang valid.' });
      return;
    }
    setForgotSending(true);
    try {
      await onPasswordReset(target);
      setForgotFeedback({
        type: 'ok',
        text: `Instruksi reset kata sandi telah diproses untuk ${target}.`,
      });
    } catch (err) {
      setForgotFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim reset kata sandi.',
      });
    } finally {
      setForgotSending(false);
    }
  };

  const switchAuthTab = (next: 'masuk' | 'daftar') => {
    setLocalAuthError('');
    setAuthTab(next);
  };

  const scrollToAuth = (tab: 'masuk' | 'daftar' = 'masuk') => {
    switchAuthTab(tab);
    authCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (tab === 'masuk') {
      window.setTimeout(() => loginEmailRef.current?.focus(), 260);
    }
  };

  const opacity = Math.max(0, Math.min(0.9, landingConfig.overlayOpacity));
  const combinedError = localAuthError || authError;
  const isSplitPublicView = screenState === 'auth_form';

  const pendingWaUrl =
    registration && registration.status === 'pending'
      ? buildRegistrationWaLink(ADMIN_WA_NUMBER, {
          farmName: registration.farmName,
          ownerName: registration.ownerName,
          email: registration.email,
          city: registration.city,
          baglogCapacity: registration.baglogCapacity,
          createdAt: registration.createdAt,
        })
      : '';

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#EEF3EF] dark:bg-[#07110B] text-[#111C15] dark:text-[#E8F3EC] flex flex-col selection:bg-[#0B5D2A]/20 selection:text-[#0B5D2A] dark:selection:text-[#86EFAC] transition-colors duration-300">
      {/* Ambient Liquid Blobs Canvas (#0B5D2A/40 & #D98A36/25, blur 90px) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
        <div className="liquid-blob-a absolute -top-28 -left-24 w-[420px] h-[420px] sm:w-[520px] sm:h-[520px] rounded-full bg-[#0B5D2A]/22 dark:bg-[#0B5D2A]/45 blur-[90px]" />
        <div className="liquid-blob-b absolute top-1/3 -right-24 w-[380px] h-[380px] sm:w-[480px] sm:h-[480px] rounded-full bg-[#D98A36]/22 dark:bg-[#D98A36]/28 blur-[90px]" />
        <div className="liquid-blob-c absolute -bottom-28 left-1/3 w-[400px] h-[400px] sm:w-[500px] sm:h-[500px] rounded-full bg-[#0B3D2C]/18 dark:bg-[#0B3D2C]/55 blur-[90px]" />
      </div>

      {/* Floating Glass Top Navigation Bar */}
      <header className="fixed top-3.5 sm:top-5 inset-x-0 z-30 px-4 sm:px-8 pointer-events-none">
        <div className="max-w-[1220px] mx-auto bg-white/80 dark:bg-[#0F1F17]/75 backdrop-blur-2xl border border-white/90 dark:border-white/15 shadow-[0_12px_36px_rgba(7,17,11,0.12)] rounded-full px-3.5 sm:px-5 py-2 flex items-center justify-between gap-4 pointer-events-auto transition-colors">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/40 rounded-full pr-1"
          >
            <BrandLogo size="sm" framed />
            <div className="leading-tight">
              <span className="font-display font-extrabold text-[15px] tracking-tight text-[#0B3D2C] dark:text-white block">
                FARMO <span className="text-[#D98A36]">HUB</span>
              </span>
              <span className="hidden sm:block text-[10px] font-medium text-[#5E7466] dark:text-[#96B09F]">
                Manage Smarter. Grow Better.
              </span>
            </div>
          </button>

          {isSplitPublicView && (
            <nav
              aria-label="Navigasi utama"
              className="hidden md:flex items-center gap-7 lg:gap-9 text-[13.5px] font-medium text-[#3C5043] dark:text-[#B8CEC0]"
            >
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveInfoModal(item.key)}
                  className="hover:text-[#0B5D2A] dark:hover:text-[#F3B562] transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:underline"
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <ThemeSwitcher layoutId="login-theme-pill" />
            {isPreviewMode && onExitPreview ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={onExitPreview}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#0B3D2C] hover:bg-[#0B5D2A] text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Kembali ke Controller
              </motion.button>
            ) : isSplitPublicView ? (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={() => scrollToAuth(authTab === 'masuk' ? 'daftar' : 'masuk')}
                className="hidden sm:inline-flex px-4 py-1.5 rounded-full bg-[#0B5D2A] hover:bg-[#15803D] text-white text-xs sm:text-[13px] font-semibold shadow-sm transition-colors whitespace-nowrap"
              >
                Masuk / Daftar
              </motion.button>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#DCE5DF] dark:border-white/15 bg-white/75 dark:bg-white/10 hover:bg-white dark:hover:bg-white/15 text-xs font-semibold text-[#3C5043] dark:text-white transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar
              </motion.button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content Grid — Morphs smoothly between Split Public Auth and Centered Onboarding/Status */}
      <main
        className={`relative z-10 flex-1 min-h-screen ${
          isSplitPublicView
            ? 'grid grid-cols-1 lg:grid-cols-12 items-stretch'
            : 'flex flex-col items-center justify-center px-4 pt-24 pb-12'
        }`}
      >
        {/* Left Visual Hero Panel (visible during public auth_form state) */}
        {isSplitPublicView && (
          <section className="relative lg:col-span-6 flex flex-col justify-end min-h-[260px] sm:min-h-[320px] lg:min-h-screen overflow-hidden bg-[#0B3D2C]">
            {!heroImgFailed ? (
              <img
                src={landingConfig.heroImageUrl}
                alt={landingConfig.heroImageAlt}
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-300"
              />
            ) : (
              <div className="absolute inset-0 bg-gradient-to-br from-[#0B5D2A] via-[#0B3D2C] to-[#07110B]" />
            )}

            <div
              className="absolute inset-0 transition-all duration-300"
              style={{
                background: `linear-gradient(to bottom, rgba(7, 17, 11, 0.25) 0%, rgba(11, 61, 44, 0.14) 32%, rgba(11, 61, 44, ${Math.min(
                  0.82,
                  opacity + 0.22
                )}) 72%, rgba(7, 17, 11, ${Math.min(0.95, opacity + 0.45)}) 100%)`,
              }}
            />

            <div className="relative z-10 px-6 sm:px-10 lg:px-14 pb-8 sm:pb-12 lg:pb-14 pt-24 max-w-xl">
              <div className="inline-flex items-center gap-3 mb-4">
                <BrandLogo size="lg" framed />
                <div className="text-white">
                  <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#F3B562]">
                    Integrated Mushroom Management
                  </div>
                  <div className="text-sm font-medium text-white/85">
                    Cloud SaaS Budidaya Jamur Tiram
                  </div>
                </div>
              </div>
              <h1
                className="text-3xl sm:text-5xl lg:text-[52px] font-extrabold tracking-tight text-white leading-[1.06] drop-shadow-[0_2px_12px_rgba(7,17,11,0.35)]"
                style={{ textWrap: 'balance' }}
              >
                {landingConfig.heroTitle}
              </h1>
              {landingConfig.heroSubtitle && (
                <p className="text-sm sm:text-lg lg:text-[20px] text-white/90 font-medium mt-3 leading-snug">
                  {landingConfig.heroSubtitle}
                </p>
              )}
              {landingConfig.heroTagline && (
                <p className="inline-flex items-center gap-2 text-xs sm:text-[15px] italic text-[#F3B562] mt-3">
                  <span>{landingConfig.heroTagline}</span>
                  <Sprout className="w-4 h-4 text-[#6EE7B7] shrink-0" />
                </p>
              )}
            </div>
          </section>
        )}

        {/* Right / Centered Liquid Glass Morphing Container */}
        <section
          ref={authCardRef}
          className={`${
            isSplitPublicView
              ? 'lg:col-span-6 flex flex-col items-center justify-center px-5 py-8 sm:px-10 sm:py-12 lg:pt-24'
              : 'w-full flex flex-col items-center justify-center'
          }`}
        >
          <motion.div
            layout
            transition={LIQUID_SPRING}
            className={`w-full ${
              isSplitPublicView
                ? 'max-w-[440px]'
                : screenState === 'pending' && billingQris?.isActive
                  ? 'max-w-[660px]'
                  : 'max-w-[540px]'
            } bg-white/80 dark:bg-white/[0.08] backdrop-blur-2xl border border-white/95 dark:border-white/20 rounded-3xl shadow-[0_24px_70px_rgba(7,17,11,0.14)] dark:shadow-[0_28px_80px_rgba(0,0,0,0.55)] p-6 sm:p-9 overflow-hidden`}
          >
            <AnimatePresence mode="wait" initial={false}>
              {/* STATE 0: FIRESTORE ACCESS ERROR */}
              {screenState === 'access_error' && user && (
                <motion.div
                  key="screen-access-error"
                  initial={{ opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12, scale: 0.98 }}
                  transition={LIQUID_SPRING}
                >
                  <div className="w-14 h-14 rounded-2xl bg-red-500/15 text-red-600 dark:text-red-400 flex items-center justify-center mb-5">
                    <ShieldAlert className="w-7 h-7" />
                  </div>
                  <h1 className="text-2xl font-bold text-[#111C15] dark:text-white mb-1.5">
                    Gagal Memuat Workspace
                  </h1>
                  <p className="text-xs text-[#5E7466] dark:text-white/60 mb-4">{user.email}</p>
                  <div className="bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-500/25 rounded-2xl p-4 mb-6">
                    <p className="text-sm text-red-800 dark:text-red-200 leading-relaxed">
                      {accessError}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <RippleButton
                      type="button"
                      onClick={onRefreshStatus}
                      className="px-5 py-2.5 text-sm"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Coba Lagi
                    </RippleButton>
                    <RippleButton
                      type="button"
                      variant="secondary"
                      onClick={onLogout}
                      className="px-5 py-2.5 text-sm"
                    >
                      <LogOut className="w-4 h-4" />
                      Ganti Akun
                    </RippleButton>
                  </div>
                </motion.div>
              )}

              {/* STATE 1: WAITING FOR WA CONFIRMATION (PENDING) */}
              {screenState === 'pending' && user && registration && (
                <motion.div
                  key="screen-pending"
                  initial={{ opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12, scale: 0.98 }}
                  transition={LIQUID_SPRING}
                >
                  <div className="flex items-center gap-3 mb-6">
                    <BrandLogo size="md" framed />
                    <div>
                      <div className="font-bold tracking-tight text-base text-[#111C15] dark:text-white">
                        FARMO <span className="text-[#D98A36]">HUB</span>
                      </div>
                      <div className="text-xs text-[#5E7466] dark:text-[#F3B562]">
                        Verifikasi Workspace Petani Mitra
                      </div>
                    </div>
                  </div>

                  <div className="w-14 h-14 rounded-2xl bg-[#D98A36]/15 text-[#D98A36] flex items-center justify-center mb-4">
                    <Clock className="w-7 h-7" />
                  </div>
                  <h1 className="text-2xl font-bold text-[#111C15] dark:text-white mb-2">
                    Menunggu Konfirmasi Admin
                  </h1>
                  <p className="text-sm text-[#5E7466] dark:text-white/75 leading-relaxed mb-6">
                    Pendaftaran workspace Petani Mitra Anda telah kami terima. Akses modul utama
                    akan aktif begitu Founder menyetujui farm Anda.
                  </p>

                  <div className="bg-[#F4F7F5] dark:bg-[#07110B]/70 border border-[#E2E8E5] dark:border-white/10 rounded-2xl p-4 sm:p-5 space-y-2.5 text-sm mb-6">
                    <div className="flex justify-between gap-4">
                      <span className="text-[#5E7466] dark:text-white/55">Nama Farm</span>
                      <span className="font-semibold text-[#111C15] dark:text-white text-right">
                        {registration.farmName}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-[#5E7466] dark:text-white/55">Pemilik</span>
                      <span className="text-[#111C15] dark:text-white text-right">
                        {registration.ownerName}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-[#5E7466] dark:text-white/55">Email Akun</span>
                      <span className="text-[#111C15] dark:text-white/90 text-right truncate">
                        {registration.email}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-[#5E7466] dark:text-white/55">Kota / Lokasi</span>
                      <span className="text-[#111C15] dark:text-white text-right">
                        {registration.city}
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-[#5E7466] dark:text-white/55">Kapasitas Baglog</span>
                      <span className="font-mono tabular-nums font-semibold text-[#0B5D2A] dark:text-[#86EFAC]">
                        {formatInteger(registration.baglogCapacity)} baglog
                      </span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-[#5E7466] dark:text-white/55">Tanggal Daftar</span>
                      <span className="text-[#111C15] dark:text-white/90">
                        {formatDateID(registration.createdAt)}
                      </span>
                    </div>
                  </div>

                  {billingQris?.isActive && billingQris.rawQrisString && (
                    <div className="mb-6">
                      <PartnerQrisCheckoutCard
                        farmName={registration.farmName}
                        landingContent={landingContent}
                        billingQris={billingQris}
                        mode="pending"
                      />
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <motion.a
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_TACTILE}
                      href={pendingWaUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#0B5D2A] hover:bg-[#15803D] text-white font-semibold text-sm transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Konfirmasi via WhatsApp
                      <ExternalLink className="w-3.5 h-3.5" />
                    </motion.a>
                    <RippleButton
                      type="button"
                      variant="secondary"
                      onClick={() => handleCopyWaUrl(pendingWaUrl)}
                      className="px-4 py-3 text-sm"
                    >
                      <Copy className="w-4 h-4" />
                      Salin WA
                    </RippleButton>
                    <RippleButton
                      type="button"
                      variant="secondary"
                      onClick={onRefreshStatus}
                      className="px-4 py-3 text-sm"
                    >
                      Cek Status
                    </RippleButton>
                  </div>
                </motion.div>
              )}

              {/* STATE 2: REJECTED */}
              {screenState === 'rejected' && user && registration && (
                <motion.div
                  key="screen-rejected"
                  initial={{ opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12, scale: 0.98 }}
                  transition={LIQUID_SPRING}
                >
                  <div className="w-14 h-14 rounded-2xl bg-red-500/15 text-red-600 dark:text-red-400 flex items-center justify-center mb-5">
                    <ShieldAlert className="w-7 h-7" />
                  </div>
                  <h1 className="text-2xl font-bold text-[#111C15] dark:text-white mb-2">
                    Pendaftaran Belum Disetujui
                  </h1>
                  <p className="text-sm text-[#5E7466] dark:text-white/75 leading-relaxed mb-5">
                    Mohon maaf, pendaftaran workspace untuk{' '}
                    <strong className="text-[#111C15] dark:text-white">
                      {registration.farmName}
                    </strong>{' '}
                    belum dapat diaktifkan oleh admin FARMO HUB.
                  </p>
                  <div className="bg-red-50 dark:bg-[#07110B]/70 border border-red-200 dark:border-red-500/25 rounded-2xl p-4 mb-6">
                    <div className="text-xs font-semibold text-red-700 dark:text-red-300 mb-1">
                      Catatan dari Admin
                    </div>
                    <p className="text-sm text-red-900 dark:text-white">
                      {registration.rejectionReason ||
                        'Data pendaftaran belum memenuhi persyaratan verifikasi mitra.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3">
                    <motion.a
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_TACTILE}
                      href={`https://wa.me/${normalizeWaNumber(ADMIN_WA_NUMBER)}?text=${encodeURIComponent(
                        `Halo Admin FARMO HUB, saya ${registration.ownerName} (${registration.farmName}) ingin menanyakan detail penolakan pendaftaran.`
                      )}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B5D2A] hover:bg-[#15803D] text-white text-sm font-semibold transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Hubungi Admin via WhatsApp
                    </motion.a>
                    <RippleButton
                      type="button"
                      variant="secondary"
                      onClick={onLogout}
                      className="px-5 py-2.5 text-sm"
                    >
                      <LogOut className="w-4 h-4" />
                      Keluar Akun
                    </RippleButton>
                  </div>
                </motion.div>
              )}

              {/* STATE 3: PARTNER ONBOARDING FORM */}
              {screenState === 'onboarding' && user && (
                <motion.div
                  key="screen-onboarding"
                  initial={{ opacity: 0, y: 14, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12, scale: 0.98 }}
                  transition={LIQUID_SPRING}
                >
                  <div className="flex items-center gap-3 mb-5">
                    <BrandLogo size="md" framed />
                    <div>
                      <h1 className="font-bold text-lg text-[#111C15] dark:text-white">
                        Daftar Perusahaan / Farm Baru
                      </h1>
                      <div className="text-xs text-[#5E7466] dark:text-white/65">{user.email}</div>
                    </div>
                  </div>

                  <p className="text-sm text-[#5E7466] dark:text-white/75 mb-5 leading-relaxed">
                    Lengkapi profil usaha jamur tiram Anda untuk membuat workspace FARMO HUB
                    terisolasi. Aktivasi 100% gratis setelah konfirmasi singkat via WhatsApp.
                  </p>

                  {formError && (
                    <div className="mb-4 p-3.5 rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 text-sm text-red-700 dark:text-red-200">
                      {formError}
                    </div>
                  )}

                  <form onSubmit={handleRegisterSubmit} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#3C5043] dark:text-white/80 mb-1.5">
                        Nama Farm / Usaha Jamur
                      </label>
                      <input
                        type="text"
                        required
                        value={farmName}
                        onChange={(e) => setFarmName(e.target.value)}
                        placeholder="Contoh: Kumbung Tiram Sejahtera"
                        className="w-full px-4 py-3 rounded-xl bg-white/90 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 focus:outline-none focus:border-[#D98A36]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#3C5043] dark:text-white/80 mb-1.5">
                          Nama Lengkap Pemilik
                        </label>
                        <input
                          type="text"
                          required
                          value={ownerName}
                          onChange={(e) => setOwnerName(e.target.value)}
                          placeholder="Nama pemilik farm"
                          className="w-full px-4 py-3 rounded-xl bg-white/90 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 focus:outline-none focus:border-[#D98A36]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#3C5043] dark:text-white/80 mb-1.5">
                          Kota / Lokasi Kumbung
                        </label>
                        <input
                          type="text"
                          required
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Contoh: Bandung Barat"
                          className="w-full px-4 py-3 rounded-xl bg-white/90 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 focus:outline-none focus:border-[#D98A36]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-[#3C5043] dark:text-white/80 mb-1.5">
                          Perkiraan Kapasitas Baglog
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min={100}
                          required
                          value={baglogCapacity}
                          onChange={(e) => setBaglogCapacity(e.target.value)}
                          className="w-full px-4 py-3 rounded-xl bg-white/90 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm font-mono tabular-nums text-[#111C15] dark:text-white focus:outline-none focus:border-[#D98A36]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#3C5043] dark:text-white/80 mb-1.5">
                          Nomor WhatsApp Aktif (628xxx)
                        </label>
                        <input
                          type="tel"
                          required
                          value={whatsapp}
                          onChange={(e) => setWhatsapp(e.target.value)}
                          placeholder="6281234567890"
                          className="w-full px-4 py-3 rounded-xl bg-white/90 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm font-mono text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 focus:outline-none focus:border-[#D98A36]"
                        />
                      </div>
                    </div>

                    <RippleButton
                      type="submit"
                      disabled={submitting}
                      className="w-full mt-2 px-5 py-3.5 text-sm"
                    >
                      {submitting ? 'Menyimpan Pendaftaran...' : 'Ajukan Pendaftaran Workspace'}
                      <ArrowRight className="w-4 h-4" />
                    </RippleButton>
                  </form>
                </motion.div>
              )}

              {/* STATE 4: PUBLIC AUTH FORM (GOOGLE & EMAIL) */}
              {screenState === 'auth_form' && (
                <motion.div
                  key="screen-auth-form"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  transition={LIQUID_SPRING}
                  className="space-y-5"
                >
                  {/* Brand Identity Mini Header */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <BrandLogo size="sm" framed />
                      <div>
                        <div className="text-sm font-bold text-[#111C15] dark:text-white leading-tight">
                          Portal Workspace
                        </div>
                        <div className="text-[11px] text-[#5E7466] dark:text-[#96B09F]">
                          FARMO HUB Multi-Tenant
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 1. Capsule Segmented Toggle Tab: Masuk | Daftar */}
                  <div
                    role="tablist"
                    aria-label="Mode autentikasi"
                    className="grid grid-cols-2 p-1 rounded-full bg-[#EDF2EE] dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/10"
                  >
                    {(
                      [
                        { key: 'masuk', label: 'Masuk' },
                        { key: 'daftar', label: 'Daftar' },
                      ] as const
                    ).map((tab) => {
                      const active = authTab === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => switchAuthTab(tab.key)}
                          className={`relative py-2.5 text-sm font-semibold rounded-full transition-colors duration-200 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/40 ${
                            active
                              ? 'text-white'
                              : 'text-[#5E7466] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="auth-capsule-pill"
                              transition={{ duration: 0.25, ease: EASE_IOS }}
                              className="absolute inset-0 rounded-full bg-[#0B5D2A] shadow-[0_4px_14px_rgba(11,93,42,0.3)]"
                            />
                          )}
                          <span className="relative z-10">{tab.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 2. Quick Auth Button: Lanjutkan dengan Google */}
                  <motion.button
                    type="button"
                    whileTap={authLoading || googleLoading ? undefined : { scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    disabled={authLoading || googleLoading}
                    aria-busy={googleLoading}
                    onClick={onGoogleLogin}
                    className="w-full h-11 sm:h-12 px-4 rounded-xl bg-white dark:bg-white/95 hover:bg-[#F7FAF8] text-[#111C15] border border-[#DCE5DF] dark:border-white/25 text-sm font-semibold flex items-center justify-center gap-2.5 shadow-sm transition-colors disabled:opacity-65 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/35"
                  >
                    {googleLoading ? (
                      <Loader2 className="w-[18px] h-[18px] animate-spin text-[#0B5D2A] shrink-0" />
                    ) : (
                      <GoogleColorIcon />
                    )}
                    <span className="whitespace-nowrap">
                      {googleLoading ? 'Menghubungkan Google...' : 'Lanjutkan dengan Google'}
                    </span>
                  </motion.button>

                  {popupBlockedNotice && (
                    <RippleButton
                      type="button"
                      variant="secondary"
                      disabled={authLoading || googleLoading}
                      onClick={onGoogleRedirectLogin}
                      className="w-full px-3.5 py-2 text-xs"
                    >
                      Popup diblokir? Lanjutkan login Google via pengalihan halaman
                    </RippleButton>
                  )}

                  {/* 3. Hairline Divider: "atau" */}
                  <div className="flex items-center gap-3.5 text-xs text-[#64748B] dark:text-[#96B09F]">
                    <div className="h-px flex-1 bg-[#DCE5DF] dark:bg-white/15" />
                    <span>atau</span>
                    <div className="h-px flex-1 bg-[#DCE5DF] dark:bg-white/15" />
                  </div>

                  {combinedError && (
                    <div
                      role="alert"
                      className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-200/80 dark:border-red-500/30 text-xs text-red-700 dark:text-red-200 leading-relaxed"
                    >
                      {combinedError}
                    </div>
                  )}

                  {/* 4. Smooth Animated Masuk / Daftar Form */}
                  <AnimatePresence mode="wait" initial={false}>
                    {authTab === 'masuk' ? (
                      <motion.form
                        key="form-masuk"
                        onSubmit={handleLoginFormSubmit}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={LIQUID_SPRING}
                        className="space-y-4"
                      >
                        <div>
                          <label
                            htmlFor="login-email"
                            className="block text-[13px] font-medium text-[#111C15] dark:text-white/90 mb-1.5"
                          >
                            Email
                          </label>
                          <input
                            ref={loginEmailRef}
                            id="login-email"
                            type="email"
                            autoComplete="email"
                            required
                            value={loginEmail}
                            onChange={(e) => setLoginEmail(e.target.value)}
                            placeholder="nama@perusahaan.com"
                            className="w-full h-11 px-3.5 rounded-xl bg-white/95 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 transition-colors focus:outline-none focus:border-[#0B5D2A] dark:focus:border-[#D98A36] focus:ring-2 focus:ring-[#0B5D2A]/20"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="login-password"
                            className="block text-[13px] font-medium text-[#111C15] dark:text-white/90 mb-1.5"
                          >
                            Kata Sandi
                          </label>
                          <div className="relative">
                            <input
                              id="login-password"
                              type="password"
                              autoComplete="current-password"
                              required
                              value={loginPassword}
                              onChange={(e) => setLoginPassword(e.target.value)}
                              placeholder="••••••••"
                              className="w-full h-11 pl-3.5 pr-16 rounded-xl bg-white/95 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 transition-colors focus:outline-none focus:border-[#0B5D2A] dark:focus:border-[#D98A36] focus:ring-2 focus:ring-[#0B5D2A]/20"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                setForgotEmail(loginEmail);
                                setForgotFeedback(null);
                                setForgotOpen(true);
                              }}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-[#5E7466] dark:text-[#96B09F] hover:text-[#0B5D2A] dark:hover:text-[#F3B562] transition-colors px-1 py-0.5 rounded"
                            >
                              Lupa?
                            </button>
                          </div>
                        </div>

                        <RippleButton
                          type="submit"
                          disabled={authLoading}
                          className="relative w-full h-11 sm:h-12 mt-1 px-5 text-sm shadow-[0_8px_22px_rgba(11,93,42,0.28)]"
                        >
                          <span>{authLoading ? 'Memproses...' : 'Masuk ke Workspace'}</span>
                          <ChevronRight className="w-4 h-4" />
                        </RippleButton>

                        <div className="pt-1 text-center">
                          <button
                            type="button"
                            onClick={() => switchAuthTab('daftar')}
                            className="text-[13px] font-medium text-[#0B5D2A] dark:text-[#F3B562] hover:underline transition-colors"
                          >
                            Daftar Perusahaan Baru
                          </button>
                        </div>
                      </motion.form>
                    ) : (
                      <motion.form
                        key="form-daftar"
                        onSubmit={handleRegisterFormSubmit}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={LIQUID_SPRING}
                        className="space-y-3.5"
                      >
                        <div>
                          <label
                            htmlFor="reg-fullname"
                            className="block text-[13px] font-medium text-[#111C15] dark:text-white/90 mb-1.5"
                          >
                            Nama Lengkap
                          </label>
                          <input
                            id="reg-fullname"
                            type="text"
                            autoComplete="name"
                            required
                            value={regFullName}
                            onChange={(e) => setRegFullName(e.target.value)}
                            placeholder="Nama pemilik atau pengelola farm"
                            className="w-full h-11 px-3.5 rounded-xl bg-white/95 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 transition-colors focus:outline-none focus:border-[#0B5D2A] dark:focus:border-[#D98A36]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="reg-email"
                            className="block text-[13px] font-medium text-[#111C15] dark:text-white/90 mb-1.5"
                          >
                            Email
                          </label>
                          <input
                            id="reg-email"
                            type="email"
                            autoComplete="email"
                            required
                            value={regEmail}
                            onChange={(e) => setRegEmail(e.target.value)}
                            placeholder="nama@perusahaan.com"
                            className="w-full h-11 px-3.5 rounded-xl bg-white/95 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 transition-colors focus:outline-none focus:border-[#0B5D2A] dark:focus:border-[#D98A36]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="reg-password"
                            className="block text-[13px] font-medium text-[#111C15] dark:text-white/90 mb-1.5"
                          >
                            Kata Sandi
                          </label>
                          <div className="relative">
                            <input
                              id="reg-password"
                              type={showRegPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              required
                              minLength={6}
                              value={regPassword}
                              onChange={(e) => setRegPassword(e.target.value)}
                              placeholder="Minimal 6 karakter"
                              className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-white/95 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 transition-colors focus:outline-none focus:border-[#0B5D2A] dark:focus:border-[#D98A36]"
                            />
                            <button
                              type="button"
                              onClick={() => setShowRegPassword((v) => !v)}
                              aria-label={
                                showRegPassword ? 'Sembunyikan kata sandi' : 'Lihat kata sandi'
                              }
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white p-1"
                            >
                              {showRegPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="reg-confirm-password"
                            className="block text-[13px] font-medium text-[#111C15] dark:text-white/90 mb-1.5"
                          >
                            Konfirmasi Kata Sandi
                          </label>
                          <input
                            id="reg-confirm-password"
                            type={showRegPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            minLength={6}
                            value={regConfirmPassword}
                            onChange={(e) => setRegConfirmPassword(e.target.value)}
                            placeholder="Ulangi kata sandi"
                            className="w-full h-11 px-3.5 rounded-xl bg-white/95 dark:bg-[#07110B]/70 border border-[#DCE5DF] dark:border-white/15 text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] dark:placeholder:text-white/35 transition-colors focus:outline-none focus:border-[#0B5D2A] dark:focus:border-[#D98A36]"
                          />
                        </div>

                        <RippleButton
                          type="submit"
                          disabled={authLoading}
                          className="relative w-full h-11 sm:h-12 mt-1 px-5 text-sm shadow-[0_8px_22px_rgba(11,93,42,0.28)]"
                        >
                          <span>{authLoading ? 'Membuat Akun...' : 'Buat Akun'}</span>
                          <ChevronRight className="w-4 h-4" />
                        </RippleButton>

                        <div className="pt-1 text-center">
                          <button
                            type="button"
                            onClick={() => switchAuthTab('masuk')}
                            className="text-[13px] text-[#5E7466] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white transition-colors"
                          >
                            Sudah punya workspace?{' '}
                            <span className="font-semibold text-[#0B5D2A] dark:text-[#F3B562] hover:underline">
                              Masuk
                            </span>
                          </button>
                        </div>
                      </motion.form>
                    )}
                  </AnimatePresence>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>

          {/* Local Preview Role Shortcuts (only visible when Firebase .env is not configured) */}
          {isSplitPublicView && !isFirebaseConfigured && (
            <div className="mt-5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs text-[#5E7466] dark:text-[#96B09F]">
              <span>Akses Cepat Pratinjau:</span>
              <button
                type="button"
                onClick={() => onPreviewLogin('superadmin')}
                className="font-semibold text-[#0B5D2A] dark:text-[#F3B562] hover:underline"
              >
                Founder / Super Admin
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onPreviewLogin('pengelola')}
                className="font-medium hover:text-[#0B5D2A] dark:hover:text-white hover:underline"
              >
                Pengelola
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onPreviewLogin('investor')}
                className="font-medium hover:text-[#0B5D2A] dark:hover:text-white hover:underline"
              >
                Investor
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onPreviewLogin('new_partner')}
                className="font-medium hover:text-[#0B5D2A] dark:hover:text-white hover:underline"
              >
                Mitra Baru
              </button>
            </div>
          )}

          {/* Mobile Quick Info Links */}
          {isSplitPublicView && (
            <nav
              aria-label="Informasi platform"
              className="mt-6 flex md:hidden flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs text-[#5E7466] dark:text-[#96B09F]"
            >
              {navItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveInfoModal(item.key)}
                  className="hover:text-[#0B5D2A] dark:hover:text-[#F3B562] transition-colors"
                >
                  {item.label}
                </button>
              ))}
            </nav>
          )}
        </section>
      </main>

      {/* Info Modal for Top Navigation Links (Live-Synced from systemConfig/landingContent) */}
      <Modal
        open={Boolean(activeInfoModal && activeCmsSection)}
        onClose={() => setActiveInfoModal(null)}
        title={activeCmsSection?.title || ''}
        subtitle={activeCmsSection?.subtitle || ''}
        maxWidth={activeInfoModal === 'paketSaas' ? '2xl' : 'lg'}
      >
        {activeInfoModal && activeCmsSection && (
          <div className="space-y-4">
            {activeCmsSection.badge && (
              <div className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#0B5D2A]/10 dark:bg-[#0B5D2A]/25 text-[#0B5D2A] dark:text-[#6EE7B7] text-[11px] font-bold uppercase tracking-wider">
                {activeCmsSection.badge}
              </div>
            )}

            {activeInfoModal === 'paketSaas' ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {landingContent.paketSaas.plans.map((plan, pIdx) => (
                  <div
                    key={`${plan.name}-${pIdx}`}
                    className={`rounded-2xl border p-4 flex flex-col justify-between ${
                      pIdx === 0
                        ? 'bg-[#EFF8F2]/80 dark:bg-[#0C2116] border-[#BFE2CC] dark:border-[#1E4730]'
                        : 'bg-[#F8FAF9] dark:bg-[#0B1711] border-[#E2E8E5] dark:border-[#1E3328]'
                    }`}
                  >
                    <div>
                      <div className="text-sm font-bold text-[#111C15] dark:text-white">
                        {plan.name}
                      </div>
                      <div className="text-lg font-extrabold tabular-nums text-[#0B5D2A] dark:text-[#6EE7B7] mt-1">
                        {plan.priceLabel}
                      </div>
                      <p className="text-xs text-[#54675B] dark:text-[#96B09F] mt-1.5 leading-relaxed">
                        {plan.description}
                      </p>
                      <ul className="mt-3 pt-3 border-t border-[#E2E8E5] dark:border-[#1E3328] space-y-1.5">
                        {plan.features.map((feat, fIdx) => (
                          <li
                            key={`${feat}-${fIdx}`}
                            className="flex items-start gap-2 text-xs text-[#3C5043] dark:text-[#C5D8CC]"
                          >
                            <Check className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                {landingContent[activeInfoModal].highlights.map((pt, idx) => (
                  <div key={`${pt.title}-${idx}`} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="text-sm font-bold text-[#111C15] dark:text-white">
                      <span className="font-mono text-[#0B5D2A] dark:text-[#F3B562] mr-2">
                        {String(idx + 1).padStart(2, '0')}.
                      </span>
                      {pt.title}
                    </div>
                    <p className="text-xs text-[#5E7466] dark:text-[#96B09F] mt-1 leading-relaxed">
                      {pt.description}
                    </p>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-[#E2E8E5] dark:border-[#1E3328] flex justify-end gap-2">
              <RippleButton
                type="button"
                onClick={() => {
                  setActiveInfoModal(null);
                  scrollToAuth('daftar');
                }}
                className="px-4 py-2 text-xs"
              >
                Mulai Daftar Mitra
                <ArrowRight className="w-3.5 h-3.5" />
              </RippleButton>
            </div>
          </div>
        )}
      </Modal>

      {/* Password Reset Modal ("Lupa?") */}
      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Atur Ulang Kata Sandi"
        subtitle="Kami akan mengirimkan tautan pemulihan ke email terdaftar Anda"
        maxWidth="md"
      >
        <form onSubmit={handleForgotSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="forgot-email"
              className="block text-xs font-semibold text-[#111C15] dark:text-white mb-1.5"
            >
              Alamat Email Akun
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
              placeholder="nama@perusahaan.com"
              className="w-full h-11 px-3.5 rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5DF] dark:border-[#1E3328] text-sm text-[#111C15] dark:text-white placeholder:text-[#8CA093] focus:outline-none focus:border-[#0B5D2A]"
            />
          </div>

          {forgotFeedback && (
            <div
              className={`px-3.5 py-2.5 rounded-xl text-xs leading-relaxed border ${
                forgotFeedback.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-700/40 text-emerald-800 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-700/40 text-red-700 dark:text-red-200'
              }`}
            >
              {forgotFeedback.text}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <RippleButton
              type="button"
              variant="secondary"
              onClick={() => setForgotOpen(false)}
              className="px-4 py-2 text-xs"
            >
              Tutup
            </RippleButton>
            <RippleButton type="submit" disabled={forgotSending} className="px-4 py-2 text-xs">
              {forgotSending ? 'Mengirim...' : 'Kirim Tautan Reset'}
            </RippleButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}
