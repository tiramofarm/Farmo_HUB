import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  Boxes,
  Eye,
  Layers,
  RefreshCw,
  ShieldCheck,
  Sprout,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type { PartnerReadOnlyOverview, Registration, Tenant } from '../types';
import { loadPartnerReadOnlyOverview } from '../services/dataService';
import { formatDateID, formatInteger, formatIDR } from '../utils/format';
import {
  evaluateTenantExpiry,
  formatRelativeActivity,
  TENANT_PLAN_META,
} from '../utils/tenantGovernance';
import { SPRING_TACTILE } from '../utils/motion';
import { Modal } from './Modal';
import { CardListSkeleton } from './SkeletonShimmer';

interface FounderPartnerOverviewModalProps {
  open: boolean;
  onClose: () => void;
  registration: Registration | null;
  tenant: Tenant | null;
}

const ROLE_LABELS: Record<string, string> = {
  management: 'Management',
  pengelola: 'Pengelola',
  investor: 'Investor',
};

export function FounderPartnerOverviewModal({
  open,
  onClose,
  registration,
  tenant,
}: FounderPartnerOverviewModalProps) {
  const [overview, setOverview] = useState<PartnerReadOnlyOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tenantId = registration?.tenantId || tenant?.id || '';

  const fetchOverview = async () => {
    if (!tenantId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await loadPartnerReadOnlyOverview(tenantId);
      setOverview(res);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat ringkasan read-only workspace mitra.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !tenantId) {
      setOverview(null);
      setError(null);
      return;
    }
    void fetchOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tenantId]);

  const farmName = overview?.tenant.farmName || registration?.farmName || tenant?.farmName || 'Mitra';
  const city = overview?.tenant.city || registration?.city || tenant?.city || '';
  const ownerName = overview?.tenant.ownerName || registration?.ownerName || tenant?.ownerName || '';
  const activeTenant = overview?.tenant || tenant || undefined;
  const plan = activeTenant?.plan || 'FREE_MITRA';
  const expiry = evaluateTenantExpiry(activeTenant);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Overview Data Mitra — ${farmName}`}
      subtitle={`${ownerName}${city ? ` · ${city}` : ''} · tenants/${tenantId} · ${TENANT_PLAN_META[plan].label} (${expiry.label})`}
      maxWidth="2xl"
      footer={
        <div className="flex items-center justify-between gap-3">
          <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">
            Akses Read-Only dilindungi hingga level aturan database Firestore.
          </div>
          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              disabled={loading}
              onClick={() => void fetchOverview()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE5E0] dark:border-[#243D30] bg-white dark:bg-[#13261C] text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] hover:bg-[#F3F6F4] dark:hover:bg-[#1B3527] transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Segarkan
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#0B3D2C] hover:bg-[#0B5D2A] text-white text-xs font-semibold transition-colors whitespace-nowrap"
            >
              Tutup Tinjauan
            </motion.button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Mandatory Founder Read-Only Governance Banner */}
        <div className="rounded-xl px-4 py-3 bg-[#EFF8F2] dark:bg-[#0C2116] border border-[#BFE2CC] dark:border-[#1E4730] flex items-start gap-2.5">
          <Eye className="w-4 h-4 text-[#0B5D2A] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
          <p className="text-xs font-medium text-[#0B3D2C] dark:text-[#C9F0DA] leading-relaxed">
            <strong>Mode Tinjauan Founder (Read-Only)</strong> — Anda sedang melihat ringkasan data
            mitra dan tidak dapat mengubah data operasional milik mitra.
          </p>
        </div>

        {loading && !overview ? (
          <CardListSkeleton count={4} />
        ) : error ? (
          <div className="rounded-xl p-4 bg-red-50 dark:bg-rose-950/30 border border-red-200 dark:border-rose-900 text-xs text-red-700 dark:text-rose-300">
            {error}
          </div>
        ) : overview ? (
          <>
            {/* 8 Read-Only KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* 1. Total Panen KG */}
              <div className="rounded-2xl p-4 bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                  <span>Total Panen (KG)</span>
                  <Sprout className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#111C15] dark:text-white mt-1.5">
                  {overview.totalHarvestKg.toLocaleString('id-ID', {
                    maximumFractionDigits: 1,
                  })}{' '}
                  <span className="text-xs font-medium text-[#627569]">KG</span>
                </div>
                <div className="text-[11px] text-[#627569] dark:text-[#849B8D] mt-1 tabular-nums">
                  {formatInteger(overview.productionLogCount)} catatan panen
                </div>
              </div>

              {/* 2. Total Omzet */}
              <div className="rounded-2xl p-4 bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                  <span>Total Omzet</span>
                  <TrendingUp className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                </div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#0B5D2A] dark:text-[#6EE7B7] mt-1.5 truncate">
                  {formatIDR(overview.totalRevenue)}
                </div>
                <div className="text-[11px] text-[#627569] dark:text-[#849B8D] mt-1 tabular-nums">
                  Dari {formatInteger(overview.txCount)} total transaksi
                </div>
              </div>

              {/* 3. OPEX */}
              <div className="rounded-2xl p-4 bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                  <span>Total OPEX</span>
                  <TrendingDown className="w-3.5 h-3.5 text-[#D98A36]" />
                </div>
                <div className="text-lg font-bold font-mono tabular-nums text-[#111C15] dark:text-white mt-1.5 truncate">
                  {formatIDR(overview.totalOpex)}
                </div>
                <div className="text-[11px] text-[#627569] dark:text-[#849B8D] mt-1">
                  Biaya operasional tercatat
                </div>
              </div>

              {/* 4. Laba Bersih */}
              <div className="rounded-2xl p-4 bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                  <span>Laba Bersih</span>
                  <Wallet className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                </div>
                <div
                  className={`text-lg font-bold font-mono tabular-nums mt-1.5 truncate ${
                    overview.netProfit >= 0
                      ? 'text-[#0B5D2A] dark:text-[#6EE7B7]'
                      : 'text-red-600 dark:text-rose-400'
                  }`}
                >
                  {formatIDR(overview.netProfit)}
                </div>
                <div className="text-[11px] text-[#627569] dark:text-[#849B8D] mt-1">
                  Omzet dikurangi OPEX
                </div>
              </div>

              {/* 5. Kapasitas Baglog */}
              <div className="rounded-2xl p-4 bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                  <span>Kapasitas Baglog</span>
                  <Boxes className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#111C15] dark:text-white mt-1.5">
                  {formatInteger(overview.baglogCapacity)}
                </div>
                <div className="text-[11px] text-[#627569] dark:text-[#849B8D] mt-1 tabular-nums">
                  {overview.activeBatchCount > 0
                    ? `${formatInteger(overview.activeBaglogCount)} aktif (${overview.activeBatchCount} batch)`
                    : 'Kapasitas kumbung terdaftar'}
                </div>
              </div>

              {/* 6. Jumlah Anggota */}
              <div className="rounded-2xl p-4 bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                  <span>Jumlah Anggota</span>
                  <Users className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#111C15] dark:text-white mt-1.5">
                  {formatInteger(overview.activeMemberCount)}{' '}
                  <span className="text-xs font-medium text-[#627569]">
                    / {overview.maxMembers === null ? 'Unlimited' : `${formatInteger(overview.maxMembers)} kuota`}
                  </span>
                </div>
                <div className="text-[11px] text-[#627569] dark:text-[#849B8D] mt-1 tabular-nums">
                  Total {formatInteger(overview.totalMemberCount)} akun terdaftar
                </div>
              </div>

              {/* 7. Status Siklus Aktif */}
              <div className="rounded-2xl p-4 bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                  <span>Status Siklus Aktif</span>
                  <Layers className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                </div>
                <div className="text-base font-bold text-[#111C15] dark:text-white mt-1.5 truncate">
                  {overview.activeCycles.length > 0
                    ? `${overview.activeCycles.length} Siklus Aktif`
                    : 'Belum Ada Siklus'}
                </div>
                <div className="text-[11px] text-[#627569] dark:text-[#849B8D] mt-1 truncate">
                  {overview.activeCycles.length > 0
                    ? overview.activeCycles.map((c) => c.code).join(', ')
                    : 'Menunggu konfigurasi mitra'}
                </div>
              </div>

              {/* 8. Aktivitas Terakhir */}
              <div className="rounded-2xl p-4 bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                  <span>Aktivitas Terakhir</span>
                  <Activity className="w-3.5 h-3.5 text-[#D98A36]" />
                </div>
                <div className="text-base font-bold text-[#111C15] dark:text-white mt-1.5 truncate">
                  {formatRelativeActivity(overview.lastActiveAt)}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-[#627569] dark:text-[#849B8D] mt-1">
                  {overview.lastActiveAt ? formatDateID(overview.lastActiveAt) : 'Belum tercatat'}
                </div>
              </div>
            </div>

            {/* Read-Only Detail Grids: Anggota Tim & Siklus Aktif */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Anggota Tim (Read-Only) */}
              <div className="rounded-2xl border border-[#E2E8E5] dark:border-[#1E3328] overflow-hidden">
                <div className="px-4 py-3 bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] flex items-center justify-between">
                  <span className="text-xs font-bold text-[#111C15] dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                    Anggota Tim Workspace (Read-Only)
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#627569] dark:text-[#96B09F]">
                    {overview.members.length} akun
                  </span>
                </div>
                <div className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328] max-h-52 overflow-y-auto">
                  {overview.members.length === 0 ? (
                    <div className="p-4 text-xs text-[#627569] dark:text-[#96B09F] text-center">
                      Belum ada anggota tercatat.
                    </div>
                  ) : (
                    overview.members.map((m) => (
                      <div
                        key={m.uid}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#111C15] dark:text-white truncate">
                            {m.displayName}
                          </div>
                          <div className="text-[11px] text-[#627569] dark:text-[#96B09F] truncate">
                            {m.email}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="text-[11px] font-semibold text-[#0B5D2A] dark:text-[#6EE7B7]">
                            {ROLE_LABELS[m.role] || m.role}
                          </div>
                          <div className="text-[10px] text-[#627569] dark:text-[#849B8D]">
                            {m.status === 'active' ? 'Aktif' : 'Nonaktif'}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Catatan Panen Terbaru (Read-Only) */}
              <div className="rounded-2xl border border-[#E2E8E5] dark:border-[#1E3328] overflow-hidden">
                <div className="px-4 py-3 bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] flex items-center justify-between">
                  <span className="text-xs font-bold text-[#111C15] dark:text-white flex items-center gap-1.5">
                    <Sprout className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                    Ringkasan Panen Terbaru (Read-Only)
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#627569] dark:text-[#96B09F]">
                    {overview.recentProductionLogs.length} terakhir
                  </span>
                </div>
                <div className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328] max-h-52 overflow-y-auto">
                  {overview.recentProductionLogs.length === 0 ? (
                    <div className="p-4 text-xs text-[#627569] dark:text-[#96B09F] text-center">
                      Belum ada catatan panen pada workspace ini.
                    </div>
                  ) : (
                    overview.recentProductionLogs.map((log) => (
                      <div
                        key={log.id}
                        className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] text-[#627569] dark:text-[#96B09F] tabular-nums">
                            {formatDateID(log.date)} · {log.cycleId}
                          </div>
                          <div className="text-xs text-[#3C5043] dark:text-[#C5D8CC] truncate">
                            {log.notes || 'Panen harian kumbung'}
                          </div>
                        </div>
                        <div className="font-mono font-bold tabular-nums text-[#0B5D2A] dark:text-[#6EE7B7] shrink-0">
                          {log.harvestKg.toLocaleString('id-ID', { maximumFractionDigits: 1 })} KG
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Transaksi Terbaru (Read-Only Table) */}
            <div className="rounded-2xl border border-[#E2E8E5] dark:border-[#1E3328] overflow-hidden">
              <div className="px-4 py-3 bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] flex items-center justify-between">
                <span className="text-xs font-bold text-[#111C15] dark:text-white">
                  Transaksi Keuangan Terbaru (Read-Only)
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[#627569] dark:text-[#96B09F]">
                  Menampilkan {overview.recentTransactions.length} dari {overview.txCount} transaksi
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#FAFBFB] dark:bg-[#0C1912] border-b border-[#E2E8E5] dark:border-[#1E3328] text-[11px] text-[#54675B] dark:text-[#96B09F]">
                    <tr>
                      <th className="px-4 py-2.5">Tanggal</th>
                      <th className="px-4 py-2.5">Kode</th>
                      <th className="px-4 py-2.5">Keterangan</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                    {overview.recentTransactions.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="px-4 py-6 text-center text-xs text-[#627569] dark:text-[#96B09F]"
                        >
                          Belum ada transaksi keuangan pada workspace ini.
                        </td>
                      </tr>
                    ) : (
                      overview.recentTransactions.map((tx) => (
                        <tr key={tx.id}>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-[#54675B] dark:text-[#96B09F] whitespace-nowrap">
                            {formatDateID(tx.date)}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-bold text-[#111C15] dark:text-white whitespace-nowrap">
                            {tx.txCode}
                          </td>
                          <td className="px-4 py-2.5 text-[#111C15] dark:text-white max-w-[260px] truncate">
                            {tx.description}
                            {tx.counterparty ? (
                              <span className="text-[#627569] dark:text-[#849B8D]">
                                {' '}
                                · {tx.counterparty}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-2.5 text-[#54675B] dark:text-[#96B09F] whitespace-nowrap">
                            {tx.paymentStatus}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums text-[#111C15] dark:text-white whitespace-nowrap">
                            {formatIDR(tx.total)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
