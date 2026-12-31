import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  LayoutDashboard,
  Layers,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Sprout,
  Users,
  XCircle,
} from 'lucide-react';
import type { AuthUserProfile, Registration } from '../types';
import { PRIMARY_TENANT_ID } from '../lib/firebase';
import { listRegistrations } from '../services/dataService';
import { formatInteger } from '../utils/format';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';
import { BrandLogo } from '../components/BrandLogo';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { RippleButton } from '../components/RippleButton';
import { CardListSkeleton } from '../components/SkeletonShimmer';

interface FounderWorkspaceSelectorPageProps {
  user: AuthUserProfile;
  currentTenantId: string;
  currentFarmName: string;
  onEnterPrimaryDashboard: () => void | Promise<void>;
  onEnterFounderController: () => void;
  onInspectPartnerReadOnly?: (tenantId: string) => void;
  onLogout: () => Promise<void>;
}

export function FounderWorkspaceSelectorPage({
  user,
  currentTenantId,
  currentFarmName,
  onEnterPrimaryDashboard,
  onEnterFounderController,
  onInspectPartnerReadOnly,
  onLogout,
}: FounderWorkspaceSelectorPageProps) {
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [loading, setLoading] = useState(true);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const loadPartnerSummary = async () => {
    setLoading(true);
    try {
      const list = await listRegistrations();
      setRegistrations(list);
    } catch {
      // Non-blocking overview fetch
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPartnerSummary();
  }, []);

  const stats = useMemo(() => {
    const pending = registrations.filter((r) => r.status === 'pending').length;
    const active = registrations.filter((r) => r.status === 'active').length;
    const rejected = registrations.filter((r) => r.status === 'rejected').length;
    const totalBaglog = registrations
      .filter((r) => r.status !== 'rejected')
      .reduce((acc, r) => acc + (Number(r.baglogCapacity) || 0), 0);
    return {
      total: registrations.length,
      pending,
      active,
      rejected,
      totalBaglog,
    };
  }, [registrations]);

  const activePartnerWorkspaces = useMemo(
    () =>
      registrations.filter(
        (r) => r.status === 'active' && r.tenantId && r.tenantId !== PRIMARY_TENANT_ID
      ),
    [registrations]
  );

  const greetingName = user.displayName?.trim() || user.email.split('@')[0] || 'Founder';

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-[#F4F7F5] dark:bg-[#07110B] text-[#111C15] dark:text-[#E8F3EC] flex flex-col transition-colors duration-300">
      {/* Subtle Ambient Brand Glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden z-0" aria-hidden="true">
        <div className="liquid-blob-a absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full bg-[#0B5D2A]/12 dark:bg-[#0B5D2A]/35 blur-[95px]" />
        <div className="liquid-blob-b absolute bottom-0 -right-24 w-[420px] h-[420px] rounded-full bg-[#D98A36]/14 dark:bg-[#D98A36]/22 blur-[95px]" />
      </div>

      {/* Top Executive Header */}
      <header className="relative z-10 w-full max-w-[1160px] mx-auto px-4 sm:px-8 pt-5 sm:pt-7">
        <div className="bg-white/90 dark:bg-[#0F1F17]/85 backdrop-blur-xl border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 shadow-[0_6px_24px_rgba(7,17,11,0.05)]">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size="md" framed />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-display font-extrabold text-base tracking-tight text-[#0B3D2C] dark:text-white">
                  FARMO <span className="text-[#D98A36]">HUB</span>
                </span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#D98A36]/15 text-[#A86217] dark:text-[#F3B562]">
                  Founder Access
                </span>
              </div>
              <p className="text-xs text-[#5E7466] dark:text-[#96B09F] truncate">
                Selamat datang, <strong className="text-[#111C15] dark:text-white">{greetingName}</strong> · {user.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeSwitcher layoutId="founder-theme-pill" />
            <RippleButton
              type="button"
              variant="secondary"
              onClick={() => void onLogout()}
              className="px-3.5 py-2 text-xs"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Keluar</span>
            </RippleButton>
          </div>
        </div>
      </header>

      {/* Main Selection Arena */}
      <main className="relative z-10 flex-1 w-full max-w-[1160px] mx-auto px-4 sm:px-8 py-8 sm:py-12 flex flex-col justify-center">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: EASE_IOS }}
          className="mb-7 sm:mb-9 flex flex-col sm:flex-row sm:items-end justify-between gap-4"
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#0B5D2A] dark:text-[#86EFAC] mb-1.5">
              Pilih Ruang Kerja
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0B3D2C] dark:text-white">
              Ke mana Anda ingin masuk hari ini?
            </h1>
            <p className="text-sm text-[#5E7466] dark:text-[#96B09F] mt-1.5 max-w-2xl">
              Pilih antara mengelola operasional kumbung utama <strong>Tiramo Farm</strong> atau
              membuka <strong>FARMO HUB Controller</strong> untuk memverifikasi dan memantau seluruh akun mitra.
            </p>
          </div>

          <RippleButton
            type="button"
            variant="secondary"
            onClick={() => void loadPartnerSummary()}
            className="self-start sm:self-auto px-3.5 py-2 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Segarkan Ringkasan
          </RippleButton>
        </motion.div>

        {/* Two Large Interactive Selection Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 sm:gap-6">
          {/* Card 1: Masuk ke Dashboard Utama (Tiramo Farm) */}
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.32, ease: EASE_IOS }}
            whileHover={{ y: -3 }}
            whileTap={{ scale: 0.96 }}
            disabled={switchingId !== null}
            onClick={async () => {
              setSwitchingId('primary');
              try {
                await onEnterPrimaryDashboard();
              } finally {
                setSwitchingId(null);
              }
            }}
            className="group relative text-left rounded-3xl p-6 sm:p-8 bg-white dark:bg-[#0F1F17] border-2 border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A] dark:hover:border-[#15803D] shadow-[0_14px_40px_rgba(11,61,44,0.06)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.4)] transition-colors flex flex-col justify-between overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/45"
          >
            {/* Subtle corner gradient */}
            <div
              className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 rounded-full bg-[#0B5D2A]/10 dark:bg-[#0B5D2A]/25 blur-2xl group-hover:scale-125 transition-transform duration-500"
              aria-hidden="true"
            />

            <div className="relative z-10 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="w-14 h-14 rounded-2xl bg-[#0B5D2A] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(11,93,42,0.3)]">
                  <LayoutDashboard className="w-7 h-7" />
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-[#0B5D2A]/10 dark:bg-[#0B5D2A]/30 text-[#0B5D2A] dark:text-[#86EFAC]">
                  <Sprout className="w-3.5 h-3.5" />
                  Workspace Utama
                </span>
              </div>

              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-[#111C15] dark:text-white tracking-tight">
                  Masuk ke Dashboard Utama
                </h2>
                <p className="text-sm font-semibold text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                  Tiramo Farm ({PRIMARY_TENANT_ID})
                </p>
                <p className="text-sm text-[#5E7466] dark:text-[#96B09F] mt-2.5 leading-relaxed">
                  Kelola kumbung harian, panen jamur tiram, suhu & kelembapan, jurnal akuntansi
                  double-entry, faktur penjualan PDF/PNG, dan profit sharing pemodal.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0B1711] border border-[#E6ECE8] dark:border-[#1E3328] p-3">
                  <div className="text-[11px] font-semibold text-[#5E7466] dark:text-[#96B09F]">
                    Tenant Aktif
                  </div>
                  <div className="text-xs font-bold font-mono text-[#111C15] dark:text-white mt-1 truncate">
                    {currentTenantId === PRIMARY_TENANT_ID ? currentFarmName : 'Tiramo Farm'}
                  </div>
                </div>
                <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0B1711] border border-[#E6ECE8] dark:border-[#1E3328] p-3">
                  <div className="text-[11px] font-semibold text-[#5E7466] dark:text-[#96B09F]">
                    Modul Aktif
                  </div>
                  <div className="text-xs font-bold text-[#0B5D2A] dark:text-[#86EFAC] mt-1">
                    Lengkap (ERP)
                  </div>
                </div>
                <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0B1711] border border-[#E6ECE8] dark:border-[#1E3328] p-3">
                  <div className="text-[11px] font-semibold text-[#5E7466] dark:text-[#96B09F]">
                    Hak Akses
                  </div>
                  <div className="text-xs font-bold text-[#111C15] dark:text-white mt-1">
                    Management
                  </div>
                </div>
              </div>
            </div>

            <div className="relative z-10 mt-6 pt-4 border-t border-[#E6ECE8] dark:border-[#1E3328] flex items-center justify-between">
              <span className="text-sm font-bold text-[#0B5D2A] dark:text-[#86EFAC]">
                {switchingId === 'primary' ? 'Membuka Dashboard...' : 'Buka Dashboard Tiramo Farm'}
              </span>
              <span className="w-9 h-9 rounded-xl bg-[#0B5D2A] text-white flex items-center justify-center group-hover:translate-x-1 transition-transform">
                <ArrowRight className="w-4 h-4" />
              </span>
            </div>
          </motion.button>

          {/* Card 2: FARMO HUB Controller (Kontrol Akun Mitra) */}
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.36, delay: 0.05, ease: EASE_IOS }}
            whileHover={{ y: -3 }}
            whileTap={{ scale: 0.96 }}
            disabled={switchingId !== null}
            onClick={onEnterFounderController}
            className="group relative text-left rounded-3xl p-6 sm:p-8 bg-white dark:bg-[#0F1F17] border-2 border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#D98A36] dark:hover:border-[#D98A36] shadow-[0_14px_40px_rgba(11,61,44,0.06)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.4)] transition-colors flex flex-col justify-between overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D98A36]/45"
          >
            {/* Subtle amber glow */}
            <div
              className="pointer-events-none absolute -top-16 -right-16 w-48 h-48 rounded-full bg-[#D98A36]/14 dark:bg-[#D98A36]/25 blur-2xl group-hover:scale-125 transition-transform duration-500"
              aria-hidden="true"
            />

            <div className="relative z-10 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="w-14 h-14 rounded-2xl bg-[#D98A36] text-white flex items-center justify-center shadow-[0_10px_24px_rgba(217,138,54,0.32)]">
                  <ShieldCheck className="w-7 h-7" />
                </div>

                {stats.pending > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full bg-[#D98A36] text-white shadow-sm animate-pulse">
                    <Clock className="w-3.5 h-3.5" />
                    {stats.pending} Menunggu Konfirmasi
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-[#D98A36]/14 text-[#A86217] dark:text-[#F3B562]">
                    <Users className="w-3.5 h-3.5" />
                    Kontrol Akun Mitra
                  </span>
                )}
              </div>

              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-[#111C15] dark:text-white tracking-tight">
                  FARMO HUB Controller
                </h2>
                <p className="text-sm font-semibold text-[#B77928] dark:text-[#F3B562] mt-0.5">
                  Kontrol Akun Mitra, Aktivasi WA & Siaran Pengumuman
                </p>
                <p className="text-sm text-[#5E7466] dark:text-[#96B09F] mt-2 leading-relaxed">
                  Verifikasi pendaftar petani jamur baru, aktifkan workspace terisolasi + kirim
                  notifikasi WA, tolak atau bersihkan akun mitra dalam satu panel pusat.
                </p>
              </div>

              {/* Live Partner Overview inside the card */}
              {loading ? (
                <CardListSkeleton count={2} />
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0B1711] border border-[#E6ECE8] dark:border-[#1E3328] p-2.5">
                      <div className="text-[11px] font-semibold text-[#5E7466] dark:text-[#96B09F]">
                        Total Mitra
                      </div>
                      <div className="text-lg font-bold tabular-nums text-[#111C15] dark:text-white mt-0.5">
                        {formatInteger(stats.total)}
                      </div>
                    </div>

                    <div
                      className={`rounded-xl border p-2.5 ${
                        stats.pending > 0
                          ? 'bg-[#D98A36]/14 border-[#D98A36]/45'
                          : 'bg-[#F4F7F5] dark:bg-[#0B1711] border-[#E6ECE8] dark:border-[#1E3328]'
                      }`}
                    >
                      <div className="text-[11px] font-semibold text-[#A86217] dark:text-[#F3B562] flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        Pending
                      </div>
                      <div className="text-lg font-bold tabular-nums text-[#A86217] dark:text-[#F3B562] mt-0.5">
                        {formatInteger(stats.pending)}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0B1711] border border-[#E6ECE8] dark:border-[#1E3328] p-2.5">
                      <div className="text-[11px] font-semibold text-[#0B5D2A] dark:text-[#86EFAC] flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        Aktif
                      </div>
                      <div className="text-lg font-bold tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                        {formatInteger(stats.active)}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0B1711] border border-[#E6ECE8] dark:border-[#1E3328] p-2.5">
                      <div className="text-[11px] font-semibold text-[#627569] dark:text-[#96B09F] flex items-center gap-1">
                        <XCircle className="w-3 h-3" />
                        Ditolak
                      </div>
                      <div className="text-lg font-bold tabular-nums text-[#111C15] dark:text-white mt-0.5">
                        {formatInteger(stats.rejected)}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0B1711] border border-[#E6ECE8] dark:border-[#1E3328] px-3.5 py-2.5 flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#5E7466] dark:text-[#96B09F]">
                      <Layers className="w-3.5 h-3.5 text-[#D98A36]" />
                      Kapasitas Baglog Gabungan Mitra
                    </span>
                    <span className="font-mono font-bold tabular-nums text-[#111C15] dark:text-white">
                      {formatInteger(stats.totalBaglog)} baglog
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="relative z-10 mt-6 pt-4 border-t border-[#E6ECE8] dark:border-[#1E3328] flex items-center justify-between">
              <span className="text-sm font-bold text-[#B77928] dark:text-[#F3B562]">
                Buka FARMO HUB Controller
              </span>
              <span className="w-9 h-9 rounded-xl bg-[#D98A36] text-white flex items-center justify-center group-hover:translate-x-1 transition-transform">
                <ArrowRight className="w-4 h-4" />
              </span>
            </div>
          </motion.button>
        </div>

        {/* Active Partner Read-Only Quick Overview */}
        {activePartnerWorkspaces.length > 0 && onInspectPartnerReadOnly && (
          <motion.section
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.1, ease: EASE_IOS }}
            className="mt-7 bg-white/85 dark:bg-[#0F1F17]/85 backdrop-blur-xl border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3.5">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
                <h3 className="text-sm font-bold text-[#111C15] dark:text-white">
                  Tinjauan Cepat Mitra Aktif ({activePartnerWorkspaces.length})
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0B5D2A] dark:text-[#86EFAC]">
                <Eye className="w-3.5 h-3.5" />
                Mode Read-Only — hanya melihat ringkasan data mitra
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {activePartnerWorkspaces.map((partner) => (
                <motion.button
                  key={partner.uid}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  disabled={switchingId !== null}
                  onClick={() => onInspectPartnerReadOnly(partner.tenantId)}
                  className="flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl bg-[#F4F7F5] dark:bg-[#0B1711] hover:bg-[#E7F1EB] dark:hover:bg-[#162B20] border border-[#E2E8E5] dark:border-[#1E3328] text-left transition-colors"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#111C15] dark:text-white truncate">
                      {partner.farmName}
                    </div>
                    <div className="text-[11px] text-[#5E7466] dark:text-[#96B09F] truncate">
                      {partner.city} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatInteger(partner.baglogCapacity)} baglog
                      </span>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D2A] dark:text-[#86EFAC] shrink-0">
                    <Eye className="w-3.5 h-3.5" />
                    Overview
                  </span>
                </motion.button>
              ))}
            </div>
          </motion.section>
        )}
      </main>
    </div>
  );
}
