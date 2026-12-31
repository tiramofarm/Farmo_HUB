import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  ArrowUpRight,
  Bell,
  Boxes,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  LayoutDashboard,
  Lock,
  LogOut,
  Megaphone,
  MessageCircle,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  ALL_MODULE_FLAGS,
  type AuthUserProfile,
  type LandingContentConfig,
  type LandingPageConfig,
  type PartnerAnnouncement,
  type QrisPaymentConfig,
  type Registration,
  type RegistrationStatus,
  type SystemAnnouncement,
  type SystemAnnouncementType,
  type SystemGlobalConfig,
  type Tenant,
} from '../types';
import { isFounderUser } from '../lib/constants';
import {
  approvePartnerRegistration,
  DEFAULT_SYSTEM_GLOBAL_CONFIG,
  deletePartnerRegistration,
  deleteSystemAnnouncement,
  listAllTenants,
  listRegistrations,
  loadPlatformBillingQris,
  loadSystemAnnouncements,
  loadSystemGlobalConfig,
  rejectPartnerRegistration,
  savePlatformBillingQris,
  saveSystemAnnouncement,
  saveSystemGlobalConfig,
  toggleSystemAnnouncement,
  updateTenantGovernance,
  type TenantGovernancePatch,
} from '../services/dataService';
import { sanitizeQrisConfig } from '../utils/qrisHelper';
import { ADMIN_WA_NUMBER } from '../lib/firebase';
import { buildActivationWaLink, formatDateID, formatInteger } from '../utils/format';
import {
  buildSubscriptionReminderWaLink,
  evaluateTenantExpiry,
  formatRelativeActivity,
  isTenantInactiveOver30Days,
  TENANT_PLAN_META,
} from '../utils/tenantGovernance';
import { SPRING_TACTILE } from '../utils/motion';
import { BrandLogo } from '../components/BrandLogo';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { Modal } from '../components/Modal';
import { RippleButton } from '../components/RippleButton';
import { RowActionMenu, type RowExtraAction } from '../components/RowActionMenu';
import { TableSkeleton } from '../components/SkeletonShimmer';
import { LandingPageCmsEditor } from '../components/LandingPageCmsEditor';
import { FounderPartnerManageModal } from '../components/FounderPartnerManageModal';
import { FounderPartnerOverviewModal } from '../components/FounderPartnerOverviewModal';
import { QrisConfigEditorCard } from '../components/QrisConfigEditorCard';
import {
  UniversalKpiModal,
  type UniversalKpiPayload,
} from '../components/UniversalKpiModal';
import { notify } from '../components/ToastHost';

interface SuperAdminMitraPageProps {
  isSuperAdmin: boolean;
  user: AuthUserProfile;
  userUid: string;
  authorName?: string;
  landingConfig: LandingPageConfig;
  onLandingConfigUpdated?: (next: LandingPageConfig) => void;
  landingContent: LandingContentConfig;
  onLandingContentUpdated?: (next: LandingContentConfig) => void;
  billingQris?: QrisPaymentConfig;
  onBillingQrisUpdated?: (next: QrisPaymentConfig) => void;
  initialInspectTenantId?: string | null;
  onConsumeInspectTenantId?: () => void;
  onEnterPrimaryDashboard: () => void | Promise<void>;
  onLogout: () => Promise<void>;
  announcements?: PartnerAnnouncement[];
  onSaveAnnouncement?: (ann: PartnerAnnouncement) => Promise<void>;
  onDeleteAnnouncement?: (id: string) => Promise<void>;
  systemConfig?: SystemGlobalConfig;
  onSystemConfigUpdated?: (next: SystemGlobalConfig) => void;
  onSystemAnnouncementUpdated?: () => void;
}

type FounderNavSection = 'mitra' | 'billing_qris' | 'landing' | 'pengumuman' | 'pengaturan';

export function SuperAdminMitraPage({
  isSuperAdmin,
  user,
  userUid,
  authorName = 'Super Admin FARMO HUB',
  landingConfig,
  onLandingConfigUpdated,
  landingContent,
  onLandingContentUpdated,
  billingQris: externalBillingQris,
  onBillingQrisUpdated,
  initialInspectTenantId,
  onConsumeInspectTenantId,
  onEnterPrimaryDashboard,
  onLogout,
  systemConfig: externalSystemConfig,
  onSystemConfigUpdated,
  onSystemAnnouncementUpdated,
}: SuperAdminMitraPageProps) {
  const [section, setSection] = useState<FounderNavSection>('mitra');
  const [tab, setTab] = useState<RegistrationStatus | 'all'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [enteringPrimary, setEnteringPrimary] = useState(false);

  // Partner & Tenant data
  const [items, setItems] = useState<Registration[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUid, setBusyUid] = useState<string | null>(null);

  // Billing QRIS state (platform_config/billing_qris — strictly separated from farm sales QRIS)
  const [billingQris, setBillingQris] = useState<QrisPaymentConfig>(() =>
    sanitizeQrisConfig(externalBillingQris, 'FARMO HUB', ADMIN_WA_NUMBER)
  );

  // Maintenance mode state
  const [maintMode, setMaintMode] = useState(
    externalSystemConfig?.maintenanceMode ?? DEFAULT_SYSTEM_GLOBAL_CONFIG.maintenanceMode
  );
  const [maintMessage, setMaintMessage] = useState(
    externalSystemConfig?.maintenanceMessage ?? DEFAULT_SYSTEM_GLOBAL_CONFIG.maintenanceMessage
  );
  const [maintEstimatedEnd, setMaintEstimatedEnd] = useState(
    externalSystemConfig?.estimatedEnd ?? ''
  );
  const [savingMaint, setSavingMaint] = useState(false);

  // Global Broadcast Announcements (systemAnnouncements)
  const [sysAnnouncements, setSysAnnouncements] = useState<SystemAnnouncement[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annMessage, setAnnMessage] = useState('');
  const [annType, setAnnType] = useState<SystemAnnouncementType>('info');
  const [annActiveOnCreate, setAnnActiveOnCreate] = useState(true);
  const [savingAnn, setSavingAnn] = useState(false);
  const [busyAnnId, setBusyAnnId] = useState<string | null>(null);

  // Modals
  const [rejectTarget, setRejectTarget] = useState<Registration | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [activatedInfo, setActivatedInfo] = useState<{
    reg: Registration;
    tenantId: string;
  } | null>(null);
  const [manageTarget, setManageTarget] = useState<{
    reg: Registration;
    tenant: Tenant | null;
    initialTab: 'modules' | 'plan';
  } | null>(null);
  const [overviewTarget, setOverviewTarget] = useState<{
    reg: Registration;
    tenant: Tenant | null;
  } | null>(null);
  const [kpiModalPayload, setKpiModalPayload] = useState<UniversalKpiPayload | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [regList, tenantList, cfg, annList, bQris] = await Promise.all([
        listRegistrations(),
        listAllTenants().catch(() => [] as Tenant[]),
        loadSystemGlobalConfig(),
        loadSystemAnnouncements(),
        loadPlatformBillingQris().catch(() => sanitizeQrisConfig(null, 'FARMO HUB', ADMIN_WA_NUMBER)),
      ]);
      setItems(regList);
      setTenants(tenantList);
      setMaintMode(cfg.maintenanceMode);
      setMaintMessage(cfg.maintenanceMessage);
      setMaintEstimatedEnd(cfg.estimatedEnd || '');
      setSysAnnouncements(annList);
      setBillingQris(bQris);
      onBillingQrisUpdated?.(bQris);
      if (regList.some((r) => r.status === 'pending') && !regList.some((r) => r.status === 'active')) {
        setTab('pending');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const tenantMap = useMemo(() => {
    const map = new Map<string, Tenant>();
    tenants.forEach((t) => map.set(t.id, t));
    return map;
  }, [tenants]);

  // Auto-open Read-Only Partner Overview modal if deep-linked from Workspace Selector / AppShell
  useEffect(() => {
    if (!initialInspectTenantId || loading) return;
    const matchedReg = items.find((r) => r.tenantId === initialInspectTenantId);
    const matchedTenant = tenantMap.get(initialInspectTenantId) || null;
    if (matchedReg) {
      setSection('mitra');
      setOverviewTarget({ reg: matchedReg, tenant: matchedTenant });
      onConsumeInspectTenantId?.();
    } else if (matchedTenant) {
      setSection('mitra');
      setOverviewTarget({
        reg: {
          uid: matchedTenant.ownerUid,
          email: '',
          farmName: matchedTenant.farmName,
          ownerName: matchedTenant.ownerName,
          city: matchedTenant.city,
          baglogCapacity: matchedTenant.baglogCapacity,
          whatsapp: matchedTenant.whatsapp,
          status: 'active',
          tenantId: matchedTenant.id,
          rejectionReason: '',
          createdAt: matchedTenant.createdAt,
          updatedAt: matchedTenant.updatedAt,
        },
        tenant: matchedTenant,
      });
      onConsumeInspectTenantId?.();
    }
  }, [initialInspectTenantId, loading, items, tenantMap, onConsumeInspectTenantId]);

  // Partner ecosystem health metrics
  const metrics = useMemo(() => {
    const pendingRegs = items.filter((i) => i.status === 'pending');
    const activeRegs = items.filter((i) => i.status === 'active');
    const rejectedRegs = items.filter((i) => i.status === 'rejected');

    const totalBaglog = items
      .filter((i) => i.status !== 'rejected')
      .reduce((sum, i) => {
        const t = i.tenantId ? tenantMap.get(i.tenantId) : undefined;
        return sum + (Number(t?.baglogCapacity ?? i.baglogCapacity) || 0);
      }, 0);

    const inactiveOver30 = activeRegs.filter((reg) => {
      const t = reg.tenantId ? tenantMap.get(reg.tenantId) : undefined;
      return isTenantInactiveOver30Days(t, reg.updatedAt || reg.createdAt);
    });

    const expiringSoon = activeRegs.filter((reg) => {
      const t = reg.tenantId ? tenantMap.get(reg.tenantId) : undefined;
      const ev = evaluateTenantExpiry(t);
      return ev.lifecycle === 'expiring_soon' || ev.lifecycle === 'expired';
    });

    const suspendedCount = activeRegs.filter((reg) => {
      const t = reg.tenantId ? tenantMap.get(reg.tenantId) : undefined;
      return t?.status === 'suspended';
    }).length;

    return {
      totalRegistered: items.length,
      pending: pendingRegs.length,
      active: activeRegs.length,
      rejected: rejectedRegs.length,
      totalBaglog,
      inactiveOver30,
      expiringSoonCount: expiringSoon.length,
      suspendedCount,
      pendingRegs,
      activeRegs,
    };
  }, [items, tenantMap]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((i) => {
      if (tab !== 'all' && i.status !== tab) return false;
      if (!q) return true;
      return (
        i.farmName.toLowerCase().includes(q) ||
        i.ownerName.toLowerCase().includes(q) ||
        i.city.toLowerCase().includes(q) ||
        i.email.toLowerCase().includes(q) ||
        (i.tenantId || '').toLowerCase().includes(q)
      );
    });
  }, [items, tab, searchQuery]);

  // Open 5-section UniversalKpiModal for each of the 4 ecosystem KPI cards
  const openEcosystemKpi = (kind: 'total' | 'active' | 'baglog' | 'inactive30') => {
    const todayBadge = `Ekosistem FARMO HUB · ${formatDateID(new Date().toISOString().slice(0, 10))}`;
    if (kind === 'total') {
      setKpiModalPayload({
        title: 'Total Mitra Terdaftar',
        icon: Users,
        periodBadge: todayBadge,
        heroValue: `${formatInteger(metrics.totalRegistered)} Farm`,
        heroTone: 'neutral',
        statusLine: `${metrics.active} aktif · ${metrics.pending} menunggu konfirmasi · ${metrics.rejected} ditolak`,
        breakdown: [
          { label: 'Mitra Aktif (Workspace Berjalan)', sign: '+', value: `${formatInteger(metrics.active)} Farm`, tone: 'green' },
          { label: 'Menunggu Konfirmasi Super Admin', sign: '+', value: `${formatInteger(metrics.pending)} Farm`, tone: metrics.pending > 0 ? 'amber' : 'neutral' },
          { label: 'Pendaftaran Ditolak', sign: '+', value: `${formatInteger(metrics.rejected)} Farm`, tone: 'red' },
          { label: 'Total Pendaftar Terdaftar', sign: '=', value: `${formatInteger(metrics.totalRegistered)} Farm`, emphasis: true },
        ],
        records: items.map((r) => ({
          id: r.uid,
          date: formatDateID(r.createdAt),
          code: r.tenantId || r.status.toUpperCase(),
          description: `${r.farmName} — ${r.ownerName} (${r.city})`,
          nominal: `${formatInteger(r.baglogCapacity)} Baglog`,
          nominalTone: r.status === 'active' ? 'green' : r.status === 'pending' ? 'amber' : 'red',
          rawAmount: r.baglogCapacity,
          details: [
            { label: 'Email', value: r.email },
            { label: 'WhatsApp', value: r.whatsapp },
            { label: 'Status', value: r.status.toUpperCase() },
          ],
        })),
        exportFileName: 'FARMO_HUB_Total_Mitra_Terdaftar',
      });
      return;
    }

    if (kind === 'active') {
      setKpiModalPayload({
        title: 'Mitra Aktif',
        icon: CheckCircle2,
        periodBadge: todayBadge,
        heroValue: `${formatInteger(metrics.active)} Farm`,
        heroTone: 'green',
        statusLine:
          metrics.expiringSoonCount > 0 || metrics.suspendedCount > 0
            ? `${metrics.expiringSoonCount} segera habis/expired · ${metrics.suspendedCount} suspended`
            : 'Seluruh workspace mitra aktif berjalan normal',
        breakdown: [
          { label: 'Total Workspace Aktif Disetujui', sign: '', value: `${formatInteger(metrics.active)} Farm`, tone: 'green' },
          { label: 'Status Suspended', sign: '−', value: `${formatInteger(metrics.suspendedCount)} Farm`, tone: metrics.suspendedCount > 0 ? 'red' : 'neutral' },
          { label: 'Segera Habis / Expired (≤7 Hari)', sign: '', value: `${formatInteger(metrics.expiringSoonCount)} Farm`, tone: metrics.expiringSoonCount > 0 ? 'amber' : 'neutral' },
          { label: 'Antrean Konfirmasi Baru (Pending)', sign: '+', value: `${formatInteger(metrics.pending)} Farm`, emphasis: true, tone: metrics.pending > 0 ? 'amber' : 'green' },
        ],
        records: metrics.activeRegs.map((r) => {
          const t = r.tenantId ? tenantMap.get(r.tenantId) : undefined;
          const ev = evaluateTenantExpiry(t);
          const plan = t?.plan || 'FREE_MITRA';
          return {
            id: r.uid,
            date: formatDateID(r.createdAt),
            code: TENANT_PLAN_META[plan].shortLabel,
            description: `${r.farmName} (${r.city}) · ${ev.label}`,
            nominal: `${t?.enabledModules?.length ?? ALL_MODULE_FLAGS.length}/${ALL_MODULE_FLAGS.length} Modul`,
            nominalTone: ev.lifecycle === 'active' ? 'green' : ev.lifecycle === 'expiring_soon' ? 'amber' : 'red',
            rawAmount: t?.enabledModules?.length ?? ALL_MODULE_FLAGS.length,
            details: [
              { label: 'Pemilik', value: r.ownerName },
              { label: 'Masa Aktif', value: t?.validUntil ? formatDateID(t.validUntil) : 'Tanpa Batas' },
              { label: 'Aktivitas Terakhir', value: formatRelativeActivity(t?.lastActiveAt) },
            ],
          };
        }),
        exportFileName: 'FARMO_HUB_Mitra_Aktif',
      });
      return;
    }

    if (kind === 'baglog') {
      const eligible = items.filter((i) => i.status !== 'rejected');
      const avgCap = eligible.length > 0 ? Math.round(metrics.totalBaglog / eligible.length) : 0;
      setKpiModalPayload({
        title: 'Total Kapasitas Baglog Gabungan',
        icon: Boxes,
        periodBadge: todayBadge,
        heroValue: `${formatInteger(metrics.totalBaglog)} Baglog`,
        heroTone: 'green',
        statusLine: `Rata-rata ${formatInteger(avgCap)} baglog per farm mitra (${eligible.length} farm aktif & pending)`,
        breakdown: [
          {
            label: 'Kapasitas Mitra Aktif',
            sign: '+',
            value: `${formatInteger(
              metrics.activeRegs.reduce((s, r) => s + (Number(tenantMap.get(r.tenantId)?.baglogCapacity ?? r.baglogCapacity) || 0), 0)
            )} Baglog`,
            tone: 'green',
          },
          {
            label: 'Kapasitas Calon Mitra Pending',
            sign: '+',
            value: `${formatInteger(
              metrics.pendingRegs.reduce((s, r) => s + (Number(r.baglogCapacity) || 0), 0)
            )} Baglog`,
            tone: 'amber',
          },
          {
            label: 'Total Kapasitas Ekosistem',
            sign: '=',
            value: `${formatInteger(metrics.totalBaglog)} Baglog`,
            emphasis: true,
            tone: 'green',
          },
        ],
        records: eligible
          .slice()
          .sort((a, b) => (b.baglogCapacity || 0) - (a.baglogCapacity || 0))
          .map((r) => {
            const cap = Number(tenantMap.get(r.tenantId)?.baglogCapacity ?? r.baglogCapacity) || 0;
            return {
              id: r.uid,
              date: formatDateID(r.createdAt),
              code: r.tenantId || 'PENDING',
              description: `${r.farmName} (${r.city})`,
              nominal: `${formatInteger(cap)} Baglog`,
              nominalTone: 'green',
              rawAmount: cap,
              details: [
                { label: 'Pemilik', value: r.ownerName },
                { label: 'Status', value: r.status.toUpperCase() },
              ],
            };
          }),
        exportFileName: 'FARMO_HUB_Kapasitas_Baglog_Gabungan',
      });
      return;
    }

    // inactive30
    setKpiModalPayload({
      title: 'Mitra Non-Aktif (>30 Hari)',
      icon: Activity,
      periodBadge: todayBadge,
      heroValue: `${formatInteger(metrics.inactiveOver30.length)} Farm`,
      heroTone: metrics.inactiveOver30.length > 0 ? 'amber' : 'green',
      inverseTrend: true,
      statusLine:
        metrics.inactiveOver30.length > 0
          ? 'Mitra berikut belum login lebih dari 30 hari — disarankan follow-up via WhatsApp.'
          : 'Seluruh mitra aktif tercatat login dalam 30 hari terakhir.',
      breakdown: [
        { label: 'Total Mitra Aktif', sign: '', value: `${formatInteger(metrics.active)} Farm` },
        {
          label: 'Aktif Login ≤ 30 Hari',
          sign: '−',
          value: `${formatInteger(metrics.active - metrics.inactiveOver30.length)} Farm`,
          tone: 'green',
        },
        {
          label: 'Non-Aktif > 30 Hari',
          sign: '=',
          value: `${formatInteger(metrics.inactiveOver30.length)} Farm`,
          emphasis: true,
          tone: metrics.inactiveOver30.length > 0 ? 'amber' : 'green',
        },
      ],
      records: metrics.inactiveOver30.map((r) => {
        const t = r.tenantId ? tenantMap.get(r.tenantId) : undefined;
        return {
          id: r.uid,
          date: t?.lastActiveAt ? formatDateID(t.lastActiveAt) : formatDateID(r.createdAt),
          code: r.tenantId || r.uid,
          description: `${r.farmName} — ${r.ownerName} (${r.whatsapp})`,
          nominal: formatRelativeActivity(t?.lastActiveAt),
          nominalTone: 'amber',
          rawAmount: 1,
          details: [
            { label: 'Kota', value: r.city },
            { label: 'WhatsApp', value: r.whatsapp },
          ],
        };
      }),
      exportFileName: 'FARMO_HUB_Mitra_NonAktif_30Hari',
    });
  };

  // Actions
  const handleCopyWaLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify.success('Tautan WhatsApp disalin ke clipboard.');
    } catch {
      notify.error('Gagal menyalin tautan WhatsApp.');
    }
  };

  const handleApprove = async (reg: Registration) => {
    setBusyUid(reg.uid);
    try {
      const tenantId = await approvePartnerRegistration(reg);
      setActivatedInfo({ reg, tenantId });
      await loadAll();
      notify.success(`Workspace "${reg.farmName}" berhasil diaktifkan.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyetujui mitra.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectTarget) return;
    setBusyUid(rejectTarget.uid);
    try {
      await rejectPartnerRegistration(rejectTarget.uid, rejectReason);
      const farm = rejectTarget.farmName;
      setRejectTarget(null);
      setRejectReason('');
      await loadAll();
      notify.warning(`Pendaftaran "${farm}" ditolak.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menolak pendaftaran.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleDelete = async (uid: string) => {
    setBusyUid(uid);
    try {
      await deletePartnerRegistration(uid);
      await loadAll();
      notify.info('Data pendaftaran mitra dihapus permanen.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus data mitra.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleSaveGovernance = async (
    tenantId: string,
    patch: TenantGovernancePatch,
    ownerUid?: string,
    farmName?: string
  ) => {
    try {
      await updateTenantGovernance(tenantId, patch, ownerUid, {
        uid: userUid,
        name: authorName,
        farmName,
      });
      await loadAll();
      notify.success(
        patch.maxMembers !== undefined && Object.keys(patch).length === 1
          ? `Kuota anggota ${farmName || tenantId} diperbarui (${patch.maxMembers === null ? 'Unlimited' : `${patch.maxMembers} akun`}) & tercatat di Audit Trail.`
          : 'Pengaturan modul, paket, kuota & masa aktif mitra berhasil disimpan.'
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan mitra.');
      throw err;
    }
  };

  const handleQuickSuspendToggle = async (reg: Registration, tenant: Tenant | undefined) => {
    if (!reg.tenantId) return;
    const nextStatus = tenant?.status === 'suspended' ? 'active' : 'suspended';
    setBusyUid(reg.uid);
    try {
      await updateTenantGovernance(reg.tenantId, { status: nextStatus }, reg.uid);
      await loadAll();
      notify.success(
        nextStatus === 'suspended'
          ? `Workspace "${reg.farmName}" ditangguhkan (Suspended).`
          : `Workspace "${reg.farmName}" diaktifkan kembali.`
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal memperbarui status mitra.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleActivateAndExtend30Days = async (reg: Registration, tenant: Tenant | undefined) => {
    if (!reg.tenantId) return;
    setBusyUid(reg.uid);
    try {
      const parsedValidMs =
        tenant?.validUntil && !Number.isNaN(new Date(`${tenant.validUntil}T00:00:00`).getTime())
          ? new Date(`${tenant.validUntil}T00:00:00`).getTime()
          : 0;
      const baseMs = Math.max(Date.now(), parsedValidMs);
      const nextDate = new Date(baseMs + 30 * 86400000);
      const nextValidUntil = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}-${String(nextDate.getDate()).padStart(2, '0')}`;
      await updateTenantGovernance(
        reg.tenantId,
        {
          status: 'active',
          validUntil: nextValidUntil,
        },
        reg.uid
      );
      await loadAll();
      notify.success(`Workspace "${reg.farmName}" diaktifkan & diperpanjang +30 hari (hingga ${nextValidUntil}).`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mengaktifkan & memperpanjang workspace.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleSaveBillingQris = async (nextConfig: QrisPaymentConfig) => {
    const saved = await savePlatformBillingQris(nextConfig, userUid);
    setBillingQris(saved);
    onBillingQrisUpdated?.(saved);
  };

  const handleGoPrimaryDashboard = async () => {
    setEnteringPrimary(true);
    try {
      await onEnterPrimaryDashboard();
    } finally {
      setEnteringPrimary(false);
    }
  };

  const handleSaveMaintenance = async (e: FormEvent) => {
    e.preventDefault();
    setSavingMaint(true);
    try {
      const saved = await saveSystemGlobalConfig({
        maintenanceMode: maintMode,
        maintenanceMessage: maintMessage,
        estimatedEnd: maintEstimatedEnd,
      });
      onSystemConfigUpdated?.(saved);
      notify.success(
        saved.maintenanceMode
          ? 'Maintenance Mode AKTIF — seluruh mitra kini melihat halaman pemeliharaan.'
          : 'Maintenance Mode NONAKTIF — seluruh mitra dapat kembali mengakses sistem.'
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi pemeliharaan.');
    } finally {
      setSavingMaint(false);
    }
  };

  const handleCreateSystemAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annMessage.trim()) return;
    setSavingAnn(true);
    try {
      await saveSystemAnnouncement({
        id: `sys_ann_${Date.now()}`,
        title: annTitle.trim(),
        message: annMessage.trim(),
        type: annType,
        isActive: annActiveOnCreate,
        createdBy: authorName,
      });
      setAnnTitle('');
      setAnnMessage('');
      setAnnType('info');
      setAnnActiveOnCreate(true);
      const next = await loadSystemAnnouncements();
      setSysAnnouncements(next);
      onSystemAnnouncementUpdated?.();
      notify.success('Pengumuman global berhasil disimpan & disinkronkan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menerbitkan pengumuman global.');
    } finally {
      setSavingAnn(false);
    }
  };

  const handleToggleSysAnn = async (ann: SystemAnnouncement) => {
    setBusyAnnId(ann.id);
    try {
      await toggleSystemAnnouncement(ann.id, !ann.isActive);
      const next = await loadSystemAnnouncements();
      setSysAnnouncements(next);
      onSystemAnnouncementUpdated?.();
      notify.success(
        !ann.isActive
          ? `Banner "${ann.title}" diaktifkan di Dashboard semua mitra.`
          : `Banner "${ann.title}" dinonaktifkan.`
      );
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mengubah status pengumuman.');
    } finally {
      setBusyAnnId(null);
    }
  };

  const handleDeleteSysAnn = async (ann: SystemAnnouncement) => {
    setBusyAnnId(ann.id);
    try {
      await deleteSystemAnnouncement(ann.id);
      const next = await loadSystemAnnouncements();
      setSysAnnouncements(next);
      onSystemAnnouncementUpdated?.();
      notify.info('Pengumuman global dihapus.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menghapus pengumuman global.');
    } finally {
      setBusyAnnId(null);
    }
  };

  const activeSysAnnCount = sysAnnouncements.filter((a) => a.isActive).length;

  const topNavItems: Array<{
    key: FounderNavSection;
    label: string;
    shortLabel: string;
    icon: typeof Users;
    badge?: string;
  }> = [
    {
      key: 'mitra',
      label: 'Overview Mitra',
      shortLabel: 'Overview Mitra',
      icon: Users,
      badge: String(items.length),
    },
    {
      key: 'billing_qris',
      label: 'QRIS Tagihan Mitra',
      shortLabel: 'QRIS Mitra',
      icon: QrCode,
      badge: billingQris.isActive ? 'ON' : undefined,
    },
    {
      key: 'landing',
      label: 'Editor Landing Page',
      shortLabel: 'Landing Page',
      icon: Sparkles,
    },
    {
      key: 'pengumuman',
      label: 'Pengumuman',
      shortLabel: 'Pengumuman',
      icon: Megaphone,
      badge: activeSysAnnCount > 0 ? String(activeSysAnnCount) : undefined,
    },
    {
      key: 'pengaturan',
      label: 'Pengaturan Platform',
      shortLabel: 'Platform',
      icon: SlidersHorizontal,
      badge: maintMode ? 'ON' : undefined,
    },
  ];

  if (!isSuperAdmin || !isFounderUser(user)) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#07110B] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#0F1F17] border border-red-200 dark:border-rose-900 rounded-2xl p-6 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-red-50 dark:bg-rose-950/40 text-red-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="text-base font-bold text-[#111C15] dark:text-white">Akses Ditolak</h2>
          <p className="text-xs text-[#627569] dark:text-[#96B09F]">
            Hanya akun Founder resmi yang diizinkan mengakses Founder Control Center.
          </p>
          <RippleButton type="button" onClick={onLogout} className="px-4 py-2 text-xs mx-auto">
            Kembali ke Login
          </RippleButton>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#07110B] text-[#111C15] dark:text-[#E8F3EC] flex flex-col transition-colors duration-200">
      {/* FULL-WIDTH FLOATING TOP HEADER (NO SIDE NAVBAR) */}
      <header className="sticky top-0 z-30 w-full px-3 sm:px-6 pt-3 pb-2 bg-[#F6F8F7]/85 dark:bg-[#07110B]/85 backdrop-blur-xl">
        <div className="max-w-[1440px] mx-auto bg-white/95 dark:bg-[#0F1F17]/95 border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl shadow-[0_6px_24px_rgba(7,17,11,0.06)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.4)] px-3.5 sm:px-5 py-2.5">
          <div className="flex items-center justify-between gap-3">
            {/* Left: Official Logo + Founder Controller Badge */}
            <div className="flex items-center gap-2.5 min-w-0 shrink-0">
              <BrandLogo size="sm" framed />
              <div className="min-w-0 leading-tight">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display font-extrabold text-[15px] tracking-tight text-[#0B3D2C] dark:text-white whitespace-nowrap">
                    FARMO <span className="text-[#D98A36]">HUB</span>
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#D98A36]/15 text-[#A86217] dark:text-[#F5B971] text-[10.5px] font-bold whitespace-nowrap">
                    <ShieldCheck className="w-3 h-3" />
                    Founder Controller
                  </span>
                </div>
                <p className="hidden sm:block text-[11px] text-[#5E7466] dark:text-[#96B09F] truncate max-w-[220px]">
                  {user.email}
                </p>
              </div>
            </div>

            {/* Center: Compact Pill Navigation (Desktop) */}
            <nav
              aria-label="Navigasi Founder Control Center"
              className="hidden xl:flex items-center gap-1 p-1 rounded-full bg-[#F2F6F4] dark:bg-[#09150E] border border-[#E2E8E5] dark:border-[#1E3328]"
            >
              {topNavItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.key;
                return (
                  <motion.button
                    key={item.key}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={() => setSection(item.key)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#0B3D2C] text-white shadow-xs'
                        : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                    {item.badge && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                          active
                            ? 'bg-white/20 text-white'
                            : item.key === 'pengaturan' && maintMode
                              ? 'bg-[#D98A36]/20 text-[#A86217] dark:text-[#F5B971]'
                              : 'bg-[#E2E8E5] dark:bg-[#1E3328] text-[#3C5043] dark:text-[#C5D8CC]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </motion.button>
                );
              })}
            </nav>

            {/* Right: Theme Switcher (Icons Only) + Ke Dashboard Utama + Keluar (Red #D92D20) */}
            <div className="flex items-center gap-2 shrink-0">
              <ThemeSwitcher layoutId="founder-controller-theme" />
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                disabled={enteringPrimary}
                onClick={() => void handleGoPrimaryDashboard()}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1C3628] border border-[#CBE0D3] dark:border-[#244533] text-[#0B5D2A] dark:text-[#6EE7B7] text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
              >
                <LayoutDashboard className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">
                  {enteringPrimary ? 'Membuka...' : 'Ke Dashboard Utama'}
                </span>
                <span className="md:hidden">Dashboard</span>
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={() => void onLogout()}
                className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl bg-[#D92D20] hover:bg-[#B42318] text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Keluar</span>
              </motion.button>
            </div>
          </div>

          {/* Compact Pill Navigation (Mobile / Tablet) */}
          <nav
            aria-label="Navigasi Founder Control Center Mobile"
            className="flex xl:hidden items-center gap-1.5 mt-2.5 pt-2.5 border-t border-[#E6ECE8] dark:border-[#1E3328] overflow-x-auto pb-0.5"
          >
            {topNavItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              return (
                <motion.button
                  key={item.key}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => setSection(item.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0B3D2C] text-white'
                      : 'bg-[#F2F6F4] dark:bg-[#09150E] text-[#54675B] dark:text-[#96B09F]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.shortLabel}</span>
                  {item.badge && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-[#E2E8E5] dark:bg-[#1E3328] text-[#3C5043] dark:text-[#C5D8CC]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </motion.button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* FULL-WIDTH MAIN WORKSPACE */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 sm:py-6 space-y-5">
        {/* Page Heading + Refresh Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#0B3D2C] dark:text-white">
              {section === 'mitra'
                ? 'Overview Mitra & Tata Kelola Platform'
                : section === 'billing_qris'
                  ? 'QRIS Tagihan Mitra (FARMO HUB Controller)'
                  : section === 'landing'
                    ? 'Editor Landing Page (CMS Publik)'
                    : section === 'pengumuman'
                      ? 'Papan Pengumuman & Broadcast Global'
                      : 'Pengaturan Platform & Maintenance Mode'}
            </h1>
            <p className="text-xs text-[#54675B] dark:text-[#96B09F] mt-0.5">
              {section === 'mitra'
                ? 'Verifikasi mitra, kelola paket SaaS & fitur modul, serta tinjau ringkasan operasional mitra dalam mode Read-Only.'
                : section === 'billing_qris'
                  ? 'Konfigurasi QRIS Livin\' Merchant khusus tagihan langganan & perpanjangan mitra (terpisah 100% dari QRIS penjualan kumbung).'
                  : section === 'landing'
                    ? 'Ubah konten 4 tab navigasi publik (Ekosistem, Operasional, Akuntansi, Paket SaaS) serta visual hero secara real-time.'
                    : section === 'pengumuman'
                      ? 'Terbitkan informasi, tips budidaya, atau peringatan sistem ke Dashboard seluruh petani mitra.'
                      : 'Kendali pemeliharaan sistem global dan ringkasan arsitektur privasi data mitra.'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {section === 'mitra' && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EFF8F2] dark:bg-[#0C2116] border border-[#BFE2CC] dark:border-[#1E4730] text-[11px] font-semibold text-[#0B5D2A] dark:text-[#6EE7B7]">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                Tinjauan Data Mitra: Read-Only
              </span>
            )}
            <RippleButton
              type="button"
              variant="secondary"
              onClick={loadAll}
              className="px-3.5 py-2 text-xs whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Muat Ulang
            </RippleButton>
          </div>
        </div>

        {/* QRIS TAGIHAN MITRA TAB (platform_config/billing_qris — Super Admin Exclusive) */}
        {section === 'billing_qris' && (
          <QrisConfigEditorCard
            scope="platform_billing"
            title="QRIS Outlet FARMO HUB — Langganan & Perpanjangan Mitra"
            subtitle="Digunakan saat petani mitra mendaftar, memilih paket SaaS, atau memperpanjang masa aktif workspace. Status tetap pending sampai Founder menekan Aktifkan Workspace."
            storagePathHint="platform_config/billing_qris"
            initialConfig={billingQris}
            defaultMerchantName="FARMO HUB"
            defaultWhatsappNumber={ADMIN_WA_NUMBER}
            onSave={handleSaveBillingQris}
          />
        )}

        {/* PENGATURAN PLATFORM TAB (Maintenance Mode Global + Privacy Policy Summary) */}
        {section === 'pengaturan' && (
          <div className="space-y-5">
            <form
              onSubmit={handleSaveMaintenance}
              className={`rounded-2xl border p-5 sm:p-6 transition-colors ${
                maintMode
                  ? 'bg-[#FEF6EC] dark:bg-[#23190B] border-[#E8B774] dark:border-[#6B4616]'
                  : 'bg-white dark:bg-[#0F1F17] border-[#E2E8E5] dark:border-[#1E3328]'
              }`}
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                      maintMode
                        ? 'bg-[#D98A36]/20 text-[#A86217] dark:text-[#F5B971]'
                        : 'bg-[#EDF3EF] dark:bg-[#13261C] text-[#0B5D2A] dark:text-[#6EE7B7]'
                    }`}
                  >
                    <Wrench className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-[#111C15] dark:text-white">
                        Maintenance Mode Global
                      </h2>
                      <span
                        className={`text-[11px] font-bold px-2.5 py-0.5 rounded-md ${
                          maintMode
                            ? 'bg-[#D98A36]/20 text-[#A86217] dark:text-[#F5B971]'
                            : 'bg-[#0B5D2A]/10 text-[#0B5D2A] dark:text-[#6EE7B7]'
                        }`}
                      >
                        {maintMode ? 'AKTIF (Mitra Diblokir)' : 'NONAKTIF (Normal)'}
                      </span>
                    </div>
                    <p className="text-xs text-[#54675B] dark:text-[#96B09F] mt-1">
                      Sakelar darurat untuk menampilkan halaman pemeliharaan pada semua akun mitra. Super Admin tetap dapat mengakses seluruh fitur.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={maintMode}
                    onClick={() => setMaintMode((v) => !v)}
                    className={`relative inline-flex h-7 w-13 items-center rounded-full transition-colors ${
                      maintMode ? 'bg-[#D98A36]' : 'bg-[#CBD5CF] dark:bg-[#2A3F33]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5.5 w-5.5 transform rounded-full bg-white shadow-xs transition-transform ${
                        maintMode ? 'translate-x-6.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                  <RippleButton
                    type="submit"
                    disabled={savingMaint}
                    variant={maintMode ? 'danger' : 'primary'}
                    className="px-4 py-2 text-xs whitespace-nowrap"
                  >
                    {savingMaint ? 'Menyimpan...' : 'Simpan Status'}
                  </RippleButton>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-5 pt-4 border-t border-black/5 dark:border-white/5">
                <div className="md:col-span-2">
                  <label className="block text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                    Pesan Pemeliharaan untuk Mitra
                  </label>
                  <input
                    type="text"
                    value={maintMessage}
                    onChange={(e) => setMaintMessage(e.target.value)}
                    placeholder="Contoh: Sistem sedang update database & sinkronisasi invoice..."
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                    Estimasi Selesai (Opsional)
                  </label>
                  <input
                    type="text"
                    value={maintEstimatedEnd}
                    onChange={(e) => setMaintEstimatedEnd(e.target.value)}
                    placeholder="Contoh: Hari ini, 16:00 WIB"
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                  />
                </div>
              </div>
            </form>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#111C15] dark:text-white">
                  <Lock className="w-4 h-4 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                  Perlindungan Privasi Data Mitra (Read-Only)
                </div>
                <p className="text-xs text-[#54675B] dark:text-[#96B09F] mt-2 leading-relaxed">
                  Founder Control Center hanya diizinkan meninjau ringkasan operasional & keuangan
                  mitra (Read-Only) serta mengelola tata kelola akun (persetujuan, paket SaaS,
                  feature flags, dan status suspend). Akses tulis ke transaksi, panen, maupun master
                  data milik mitra diblokir pada tingkat UI dan aturan database.
                </p>
              </div>
              <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#111C15] dark:text-white">
                  <ShieldCheck className="w-4 h-4 text-[#D98A36]" />
                  Arsitektur Hemat Kuota Firebase Spark
                </div>
                <p className="text-xs text-[#54675B] dark:text-[#96B09F] mt-2 leading-relaxed">
                  Seluruh konten 4 tab Landing Page disimpan dalam 1 dokumen ringan (
                  <code className="font-mono text-[11px]">systemConfig/landingContent</code>),
                  pengumuman aktif dibatasi 1 pembacaan per sesi, dan seluruh kalkulasi KPI berjalan
                  100% di sisi browser tanpa Cloud Functions berbayar.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* LANDING PAGE CMS EDITOR (4 TABS + HERO VISUAL) */}
        {section === 'landing' && (
          <LandingPageCmsEditor
            content={landingContent}
            heroConfig={landingConfig}
            isSuperAdmin={isSuperAdmin}
            userUid={userUid}
            authorName={authorName}
            onContentUpdated={onLandingContentUpdated}
            onHeroConfigUpdated={onLandingConfigUpdated}
          />
        )}

      {/* GLOBAL BROADCAST ANNOUNCEMENTS (systemAnnouncements) */}
      {section === 'pengumuman' && (
        <div className="space-y-5">
          <form
            onSubmit={handleCreateSystemAnnouncement}
            className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111C15] dark:text-white">
                  Papan Pengumuman & Broadcast Global
                </h2>
                <p className="text-xs text-[#627569] dark:text-[#96B09F] mt-0.5">
                  Tampil sebagai banner tipis di bagian atas Dashboard seluruh mitra (1 bacaan Firestore per sesi, hemat kuota Spark).
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] cursor-pointer">
                <input
                  type="checkbox"
                  checked={annActiveOnCreate}
                  onChange={(e) => setAnnActiveOnCreate(e.target.checked)}
                  className="rounded border-[#DCE5E0] text-[#0B5D2A] focus:ring-[#0B5D2A]"
                />
                Langsung Aktifkan di Dashboard Mitra
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="Judul pengumuman (mis. Tips Musim Hujan / Update Fitur v2.5)"
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                required
                className="sm:col-span-2 px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
              <select
                value={annType}
                onChange={(e) => setAnnType(e.target.value as SystemAnnouncementType)}
                className="px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              >
                <option value="info">Tipe: Info Platform</option>
                <option value="tips">Tipe: Tips Budidaya</option>
                <option value="warning">Tipe: Peringatan</option>
              </select>
            </div>

            <textarea
              rows={3}
              placeholder="Tulis isi pengumuman atau tips budidaya singkat untuk seluruh mitra petani jamur..."
              value={annMessage}
              onChange={(e) => setAnnMessage(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
            />

            <div className="flex justify-end">
              <RippleButton type="submit" disabled={savingAnn} className="px-4 py-2 text-xs">
                <Plus className="w-4 h-4" />
                {savingAnn ? 'Menerbitkan...' : 'Terbitkan Pengumuman Global'}
              </RippleButton>
            </div>
          </form>

          {/* List of System Announcements */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
            {sysAnnouncements.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#7A8D81] dark:text-[#96B09F]">
                Belum ada pengumuman global. Buat pengumuman pertama di formulir atas agar muncul di Dashboard mitra.
              </div>
            ) : (
              sysAnnouncements.map((ann) => {
                const badgeStyle =
                  ann.type === 'warning'
                    ? 'text-[#A86217] dark:text-[#F5B971] bg-[#FEF6EC] dark:bg-[#23190B]'
                    : ann.type === 'tips'
                      ? 'text-[#0B5D2A] dark:text-[#6EE7B7] bg-[#EFF8F2] dark:bg-[#0C2116]'
                      : 'text-sky-700 dark:text-sky-300 bg-[#F0F6FC] dark:bg-[#0C1B29]';
                const typeLabel =
                  ann.type === 'warning'
                    ? 'Peringatan'
                    : ann.type === 'tips'
                      ? 'Tips Budidaya'
                      : 'Info';
                return (
                  <div
                    key={ann.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className={`font-bold px-2 py-0.5 rounded-md ${badgeStyle}`}>
                          {typeLabel}
                        </span>
                        <span
                          className={`font-semibold ${
                            ann.isActive
                              ? 'text-[#0B5D2A] dark:text-[#6EE7B7]'
                              : 'text-[#7A8D81] dark:text-[#849B8D]'
                          }`}
                        >
                          {ann.isActive ? 'Sedang Tayang di Dashboard Mitra' : 'Nonaktif'}
                        </span>
                        <span className="text-[#B8C4BC] dark:text-[#2D4A3B]">·</span>
                        <span className="font-mono text-[#627569] dark:text-[#96B09F] tabular-nums">
                          {formatDateID(ann.createdAt.slice(0, 10))}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-[#111C15] dark:text-white">
                        {ann.title}
                      </div>
                      <p className="text-xs text-[#54675B] dark:text-[#B5C9BD] leading-relaxed">
                        {ann.message}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRING_TACTILE}
                        disabled={busyAnnId === ann.id}
                        onClick={() => handleToggleSysAnn(ann)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                          ann.isActive
                            ? 'bg-[#FEF6EC] dark:bg-[#23190B] border-[#F0C88F] dark:border-[#5E3E14] text-[#A86217] dark:text-[#F5B971]'
                            : 'bg-[#EDF3EF] dark:bg-[#13261C] border-[#CBE0D3] dark:border-[#244533] text-[#0B5D2A] dark:text-[#6EE7B7]'
                        }`}
                      >
                        <Bell className="w-3.5 h-3.5" />
                        {ann.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                      </motion.button>
                      <button
                        type="button"
                        disabled={busyAnnId === ann.id}
                        onClick={() => handleDeleteSysAnn(ann)}
                        className="p-2 rounded-xl text-[#7A8D81] hover:text-red-600 hover:bg-red-50 dark:hover:bg-rose-950/30 transition-colors"
                        title="Hapus Pengumuman"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* MITRA MANAGEMENT & ECOSYSTEM HEALTH VIEW */}
      {section === 'mitra' && (
        <>
          {/* Activation Success WA Prompt */}
          {activatedInfo &&
            (() => {
              const waLink = buildActivationWaLink(activatedInfo.reg.whatsapp, {
                ownerName: activatedInfo.reg.ownerName,
                farmName: activatedInfo.reg.farmName,
                tenantId: activatedInfo.tenantId,
              });
              return (
                <div className="bg-[#EFF8F2] dark:bg-[#0C2116] border border-[#BFE2CC] dark:border-[#1E4730] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-bold text-[#0B5D2A] dark:text-[#6EE7B7]">
                      Workspace "{activatedInfo.reg.farmName}" Berhasil Diaktifkan
                    </div>
                    <p className="text-xs text-[#3C5043] dark:text-[#B5C9BD] mt-0.5">
                      Tenant ID:{' '}
                      <span className="font-mono font-semibold">{activatedInfo.tenantId}</span> ·
                      Default Paket Pemula (4 modul aktif) & Master Data standar telah disiapkan.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <a
                      href={waLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0B5D2A] hover:bg-[#0B3D2C] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Kirim Info Aktivasi via WA
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <RippleButton
                      type="button"
                      variant="secondary"
                      onClick={() => handleCopyWaLink(waLink)}
                      className="px-3 py-2 text-xs whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Salin Link WA
                    </RippleButton>
                    <button
                      type="button"
                      onClick={() => setActivatedInfo(null)}
                      className="px-3 py-2 text-xs text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white"
                    >
                      Tutup
                    </button>
                  </div>
                </div>
              );
            })()}

          {/* 4 ECOSYSTEM HEALTH KPI CARDS (Clickable -> 5-Section UniversalKpiModal) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SPRING_TACTILE}
              onClick={() => openEcosystemKpi('total')}
              className="group text-left bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/50 rounded-2xl p-4 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#627569] dark:text-[#96B09F]">
                  Total Mitra Terdaftar
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#8A9D91] group-hover:text-[#0B5D2A] dark:group-hover:text-[#6EE7B7] transition-colors" />
              </div>
              <div className="text-2xl font-bold tabular-nums text-[#111C15] dark:text-white mt-1.5">
                {formatInteger(metrics.totalRegistered)}
              </div>
              <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-1 tabular-nums">
                {metrics.pending > 0
                  ? `${metrics.pending} menunggu konfirmasi`
                  : 'Semua pendaftaran terproses'}
              </div>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SPRING_TACTILE}
              onClick={() => openEcosystemKpi('active')}
              className="group text-left bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/50 rounded-2xl p-4 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0B5D2A] dark:text-[#6EE7B7]">
                  Mitra Aktif
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#8A9D91] group-hover:text-[#0B5D2A] dark:group-hover:text-[#6EE7B7] transition-colors" />
              </div>
              <div className="text-2xl font-bold tabular-nums text-[#0B5D2A] dark:text-[#6EE7B7] mt-1.5">
                {formatInteger(metrics.active)}
              </div>
              <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-1 tabular-nums">
                {metrics.expiringSoonCount > 0
                  ? `${metrics.expiringSoonCount} segera habis / expired`
                  : metrics.suspendedCount > 0
                    ? `${metrics.suspendedCount} workspace suspended`
                    : 'Semua paket dalam masa aktif'}
              </div>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SPRING_TACTILE}
              onClick={() => openEcosystemKpi('baglog')}
              className="group text-left bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/50 rounded-2xl p-4 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#627569] dark:text-[#96B09F]">
                  Kapasitas Baglog Gabungan
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#8A9D91] group-hover:text-[#0B5D2A] dark:group-hover:text-[#6EE7B7] transition-colors" />
              </div>
              <div className="text-2xl font-bold tabular-nums text-[#111C15] dark:text-white mt-1.5">
                {formatInteger(metrics.totalBaglog)}
              </div>
              <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-1">
                Akumulasi kapasitas kumbung mitra
              </div>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              transition={SPRING_TACTILE}
              onClick={() => openEcosystemKpi('inactive30')}
              className={`group text-left rounded-2xl p-4 border transition-colors ${
                metrics.inactiveOver30.length > 0
                  ? 'bg-[#FEF6EC] dark:bg-[#23190B] border-[#F0C88F] dark:border-[#5E3E14] hover:border-[#D98A36]'
                  : 'bg-white dark:bg-[#0F1F17] border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[11px] font-semibold uppercase tracking-wider ${
                    metrics.inactiveOver30.length > 0
                      ? 'text-[#A86217] dark:text-[#F5B971]'
                      : 'text-[#627569] dark:text-[#96B09F]'
                  }`}
                >
                  Mitra Non-Aktif (&gt;30 Hari)
                </span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#8A9D91] group-hover:text-[#A86217] transition-colors" />
              </div>
              <div
                className={`text-2xl font-bold tabular-nums mt-1.5 ${
                  metrics.inactiveOver30.length > 0
                    ? 'text-[#A86217] dark:text-[#F5B971]'
                    : 'text-[#111C15] dark:text-white'
                }`}
              >
                {formatInteger(metrics.inactiveOver30.length)}
              </div>
              <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-1">
                Berdasarkan log sesi login terakhir
              </div>
            </motion.button>
          </div>

          {/* Search & Status Filter Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-[#7A8D81] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama farm, pemilik, kota, email, atau tenant ID..."
                className="w-full pl-10 pr-4 py-2 text-xs rounded-xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'active', label: `Aktif (${metrics.active})` },
                  { key: 'pending', label: `Pending (${metrics.pending})` },
                  { key: 'rejected', label: `Ditolak (${metrics.rejected})` },
                  { key: 'all', label: `Semua (${metrics.totalRegistered})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setTab(f.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap tabular-nums ${
                    tab === f.key
                      ? 'bg-[#0B3D2C] text-white border-[#0B3D2C]'
                      : 'bg-white dark:bg-[#0F1F17] text-[#54675B] dark:text-[#96B09F] border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/40'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Partner Governance Data Table */}
          {loading ? (
            <TableSkeleton rows={5} cols={8} />
          ) : (
            <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] text-xs font-semibold text-[#54675B] dark:text-[#96B09F]">
                    <tr>
                      <th className="px-4 py-3.5">Farm & Pemilik</th>
                      <th className="px-4 py-3.5">Paket & Modul</th>
                      <th className="px-4 py-3.5">Anggota / Kuota</th>
                      <th className="px-4 py-3.5">Masa Aktif</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5 text-right">Baglog</th>
                      <th className="px-4 py-3.5">Aktivitas</th>
                      <th className="px-4 py-3.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                    {filtered.length === 0 && (
                      <tr>
                        <td
                          colSpan={8}
                          className="px-5 py-10 text-center text-xs text-[#6B7E72] dark:text-[#96B09F]"
                        >
                          Belum ada data mitra pada filter ini.
                        </td>
                      </tr>
                    )}
                    {filtered.map((reg) => {
                      const tenant = reg.tenantId ? tenantMap.get(reg.tenantId) : undefined;
                      const expiry = evaluateTenantExpiry(tenant);
                      const plan = tenant?.plan || 'FREE_MITRA';
                      const modCount =
                        tenant?.enabledModules?.length ?? ALL_MODULE_FLAGS.length;
                      const maxMembers =
                        tenant?.maxMembers === null
                          ? null
                          : (tenant?.maxMembers ?? TENANT_PLAN_META[plan].defaultMaxMembers);
                      const currentMembers = tenant?.currentMemberCount ?? 1;
                      const isQuotaFull =
                        typeof maxMembers === 'number' && currentMembers >= maxMembers;
                      const isQuotaNearFull =
                        typeof maxMembers === 'number' &&
                        !isQuotaFull &&
                        maxMembers > 1 &&
                        currentMembers >= maxMembers - 1;
                      const isInactive30 =
                        reg.status === 'active' &&
                        isTenantInactiveOver30Days(tenant, reg.updatedAt || reg.createdAt);

                      const rowActivationWa =
                        reg.status === 'active' && reg.tenantId
                          ? buildActivationWaLink(reg.whatsapp, {
                              ownerName: reg.ownerName,
                              farmName: reg.farmName,
                              tenantId: reg.tenantId,
                            })
                          : '';

                      const reminderWa =
                        reg.status === 'active' && expiry.shouldShowWaReminder
                          ? buildSubscriptionReminderWaLink({
                              phone: reg.whatsapp,
                              ownerName: reg.ownerName,
                              farmName: reg.farmName,
                              plan,
                              validUntil: tenant?.validUntil,
                              daysRemaining: expiry.daysRemaining,
                            })
                          : '';

                      const extraActions: RowExtraAction[] = [];
                      if (reg.status === 'active' && reg.tenantId) {
                        extraActions.push({
                          label: 'Lihat Overview (Read-Only)',
                          icon: <Eye className="w-3.5 h-3.5" />,
                          tone: 'green',
                          onClick: () =>
                            setOverviewTarget({
                              reg,
                              tenant: tenant || null,
                            }),
                        });
                        extraActions.push({
                          label: 'Kelola Modul & Paket',
                          icon: <Settings2 className="w-3.5 h-3.5" />,
                          onClick: () =>
                            setManageTarget({
                              reg,
                              tenant: tenant || null,
                              initialTab: 'modules',
                            }),
                        });
                        extraActions.push({
                          label: 'Atur Kuota Anggota',
                          icon: <Users className="w-3.5 h-3.5" />,
                          onClick: () =>
                            setManageTarget({
                              reg,
                              tenant: tenant || null,
                              initialTab: 'plan',
                            }),
                        });
                        if (rowActivationWa) {
                          extraActions.push({
                            label: 'Salin Link Aktivasi WA',
                            icon: <Copy className="w-3.5 h-3.5" />,
                            onClick: () => {
                              void handleCopyWaLink(rowActivationWa);
                            },
                          });
                        }
                      }

                      const statusBadge =
                        reg.status === 'pending'
                          ? {
                              label: 'Menunggu',
                              cls: 'bg-[#FEF6EC] dark:bg-[#23190B] text-[#A86217] dark:text-[#F5B971] border-[#F0C88F] dark:border-[#5E3E14]',
                            }
                          : reg.status === 'rejected'
                            ? {
                                label: 'Ditolak',
                                cls: 'bg-red-50 dark:bg-rose-950/40 text-red-700 dark:text-rose-300 border-red-200 dark:border-rose-900',
                              }
                            : expiry.lifecycle === 'suspended'
                              ? {
                                  label: 'Suspended',
                                  cls: 'bg-red-50 dark:bg-rose-950/40 text-red-700 dark:text-rose-300 border-red-200 dark:border-rose-900',
                                }
                              : expiry.lifecycle === 'expired'
                                ? {
                                    label: 'Expired',
                                    cls: 'bg-red-50 dark:bg-rose-950/40 text-red-700 dark:text-rose-300 border-red-200 dark:border-rose-900',
                                  }
                                : expiry.lifecycle === 'expiring_soon'
                                  ? {
                                      label: expiry.label,
                                      cls: 'bg-[#FEF6EC] dark:bg-[#23190B] text-[#A86217] dark:text-[#F5B971] border-[#F0C88F] dark:border-[#5E3E14]',
                                    }
                                  : {
                                      label: 'Aktif',
                                      cls: 'bg-[#EFF8F2] dark:bg-[#0C2116] text-[#0B5D2A] dark:text-[#6EE7B7] border-[#BFE2CC] dark:border-[#1E4730]',
                                    };

                      return (
                        <tr
                          key={reg.uid}
                          className="hover:bg-[#F9FBFA] dark:hover:bg-[#13261C]/60 transition-colors"
                        >
                          <td className="px-4 py-3.5">
                            <div className="font-semibold text-[#111C15] dark:text-white">
                              {reg.farmName}
                            </div>
                            <div className="text-xs text-[#627569] dark:text-[#96B09F]">
                              {reg.ownerName} · {reg.city}
                            </div>
                            <div className="text-[11px] font-mono text-[#627569] dark:text-[#849B8D] mt-0.5">
                              {reg.tenantId ? `tenants/${reg.tenantId}` : reg.email}
                            </div>
                            {reg.rejectionReason && (
                              <div className="text-[11px] text-red-600 dark:text-rose-400 mt-0.5">
                                Alasan: {reg.rejectionReason}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5">
                            {reg.status === 'active' ? (
                              <div>
                                <div className="text-xs font-bold text-[#111C15] dark:text-white">
                                  {TENANT_PLAN_META[plan].label}
                                </div>
                                <div className="text-[11px] text-[#627569] dark:text-[#96B09F] tabular-nums">
                                  {modCount}/{ALL_MODULE_FLAGS.length} modul
                                </div>
                              </div>
                            ) : (
                              <span className="text-xs text-[#8A9D91]">—</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5">
                            {reg.status === 'active' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setManageTarget({
                                    reg,
                                    tenant: tenant || null,
                                    initialTab: 'plan',
                                  })
                                }
                                title="Klik untuk ubah kuota anggota"
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold tabular-nums whitespace-nowrap transition-colors ${
                                  maxMembers === null
                                    ? 'bg-[#EFF8F2] dark:bg-[#0C2116] text-[#0B5D2A] dark:text-[#6EE7B7] border-[#BFE2CC] dark:border-[#1E4730]'
                                    : isQuotaFull
                                      ? 'bg-red-50 dark:bg-rose-950/40 text-red-700 dark:text-rose-300 border-red-200 dark:border-rose-900'
                                      : isQuotaNearFull
                                        ? 'bg-[#FEF6EC] dark:bg-[#23190B] text-[#A86217] dark:text-[#F5B971] border-[#F0C88F] dark:border-[#5E3E14]'
                                        : 'bg-[#F4FAF6] dark:bg-[#0D2116] text-[#0B5D2A] dark:text-[#6EE7B7] border-[#CBE0D3] dark:border-[#244533]'
                                }`}
                              >
                                <Users className="w-3 h-3 shrink-0" />
                                {maxMembers === null
                                  ? `${currentMembers} / ∞`
                                  : `${currentMembers} / ${maxMembers}`}
                                {isQuotaFull && (
                                  <span className="text-[10px] font-sans font-bold">Penuh</span>
                                )}
                              </button>
                            ) : (
                              <span className="text-xs text-[#8A9D91]">—</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-xs tabular-nums">
                            {reg.status === 'active' ? (
                              tenant?.validUntil ? (
                                <div>
                                  <div className="font-semibold text-[#111C15] dark:text-white">
                                    {formatDateID(tenant.validUntil)}
                                  </div>
                                  {expiry.daysRemaining !== null && (
                                    <div
                                      className={`text-[11px] ${
                                        expiry.daysRemaining < 0
                                          ? 'text-red-600 dark:text-rose-400 font-semibold'
                                          : expiry.daysRemaining <= 7
                                            ? 'text-[#A86217] dark:text-[#F5B971] font-semibold'
                                            : 'text-[#627569] dark:text-[#96B09F]'
                                      }`}
                                    >
                                      {expiry.daysRemaining < 0
                                        ? `Lewat ${Math.abs(expiry.daysRemaining)} hari`
                                        : expiry.daysRemaining === 0
                                          ? 'Habis hari ini'
                                          : `Sisa ${expiry.daysRemaining} hari`}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[#54675B] dark:text-[#96B09F]">
                                  Tanpa Batas
                                </span>
                              )
                            ) : (
                              <span className="text-[#8A9D91]">{formatDateID(reg.createdAt)}</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap ${statusBadge.cls}`}
                            >
                              {statusBadge.label}
                            </span>
                          </td>

                          <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-[#111C15] dark:text-white">
                            {formatInteger(tenant?.baglogCapacity ?? reg.baglogCapacity)}
                          </td>

                          <td className="px-4 py-3.5 text-xs">
                            {reg.status === 'active' ? (
                              <div
                                className={`tabular-nums ${
                                  isInactive30
                                    ? 'text-[#A86217] dark:text-[#F5B971] font-semibold'
                                    : 'text-[#54675B] dark:text-[#96B09F]'
                                }`}
                              >
                                {formatRelativeActivity(tenant?.lastActiveAt)}
                              </div>
                            ) : (
                              <span className="font-mono text-[11px] text-[#627569] dark:text-[#96B09F]">
                                {reg.whatsapp}
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3.5">
                            <div className="flex items-center justify-end gap-1.5">
                              {reg.status !== 'active' && (
                                <RippleButton
                                  type="button"
                                  disabled={busyUid === reg.uid}
                                  onClick={() => handleApprove(reg)}
                                  className="px-3 py-1.5 rounded-lg text-xs whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Aktifkan Workspace
                                </RippleButton>
                              )}

                              {reg.status === 'active' &&
                                reg.tenantId &&
                                (expiry.lifecycle === 'expired' ||
                                  expiry.lifecycle === 'expiring_soon' ||
                                  tenant?.status === 'suspended') && (
                                  <RippleButton
                                    type="button"
                                    disabled={busyUid === reg.uid}
                                    onClick={() => handleActivateAndExtend30Days(reg, tenant)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Aktifkan (+30 Hr)
                                  </RippleButton>
                                )}

                              {reg.status === 'active' && reg.tenantId && (
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.96 }}
                                  transition={SPRING_TACTILE}
                                  onClick={() =>
                                    setOverviewTarget({
                                      reg,
                                      tenant: tenant || null,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0B3D2C] hover:bg-[#0B5D2A] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Lihat Overview
                                </motion.button>
                              )}

                              {reminderWa && (
                                <a
                                  href={reminderWa}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#FEF6EC] dark:bg-[#23190B] hover:bg-[#FDEBD3] dark:hover:bg-[#33240F] border border-[#F0C88F] dark:border-[#5E3E14] text-[#A86217] dark:text-[#F5B971] text-xs font-semibold transition-colors whitespace-nowrap"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  Ingatkan via WA
                                </a>
                              )}

                              {reg.status === 'active' && !reminderWa && rowActivationWa && (
                                <a
                                  href={rowActivationWa}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1B3527] text-[#0B5D2A] dark:text-[#6EE7B7] text-xs font-semibold transition-colors whitespace-nowrap"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  Info WA
                                </a>
                              )}

                              {reg.status !== 'rejected' && reg.status !== 'active' && (
                                <button
                                  type="button"
                                  disabled={busyUid === reg.uid}
                                  onClick={() => {
                                    setRejectTarget(reg);
                                    setRejectReason(reg.rejectionReason || '');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D98A36]/40 text-[#A86217] dark:text-[#F5B971] hover:bg-[#D98A36]/10 text-xs font-semibold transition-colors whitespace-nowrap"
                                >
                                  <XCircle className="w-3.5 h-3.5" />
                                  Tolak
                                </button>
                              )}

                              {reg.status === 'active' ? (
                                <RowActionMenu
                                  itemLabel={reg.farmName}
                                  isActive={tenant?.status !== 'suspended'}
                                  canEdit={true}
                                  canToggleActive={Boolean(reg.tenantId)}
                                  canDelete={true}
                                  toggleActiveLabel={
                                    tenant?.status === 'suspended'
                                      ? 'Aktifkan Kembali'
                                      : 'Suspend Workspace'
                                  }
                                  deleteWarning={`Hapus data pendaftaran "${reg.farmName}" secara permanen? Tindakan ini berguna untuk menghemat kuota Spark.`}
                                  extraActions={extraActions}
                                  onEdit={() =>
                                    setManageTarget({
                                      reg,
                                      tenant: tenant || null,
                                      initialTab: 'modules',
                                    })
                                  }
                                  onToggleActive={() => handleQuickSuspendToggle(reg, tenant)}
                                  onDelete={() => handleDelete(reg.uid)}
                                />
                              ) : (
                                <button
                                  type="button"
                                  disabled={busyUid === reg.uid}
                                  onClick={() => handleDelete(reg.uid)}
                                  title="Hapus permanen untuk menghemat kuota Spark"
                                  className="p-1.5 rounded-lg text-[#6B7E72] hover:text-red-600 hover:bg-red-50 dark:hover:bg-rose-950/30 transition-colors"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Partner Read-Only Overview Dashboard Modal */}
          <FounderPartnerOverviewModal
            open={Boolean(overviewTarget)}
            onClose={() => setOverviewTarget(null)}
            registration={overviewTarget?.reg || null}
            tenant={overviewTarget?.tenant || null}
          />

          {/* Partner Feature Flags + Plan Management Modal */}
          <FounderPartnerManageModal
            open={Boolean(manageTarget)}
            onClose={() => setManageTarget(null)}
            registration={manageTarget?.reg || null}
            tenant={manageTarget?.tenant || null}
            initialTab={manageTarget?.initialTab || 'modules'}
            onSave={handleSaveGovernance}
          />

          {/* Reject Reason Modal */}
          <Modal
            open={Boolean(rejectTarget)}
            onClose={() => setRejectTarget(null)}
            title="Tolak Pendaftaran Mitra"
            subtitle={
              rejectTarget ? `${rejectTarget.farmName} (${rejectTarget.ownerName})` : ''
            }
            maxWidth="md"
          >
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#47584D] dark:text-[#C5D8CC] mb-1.5">
                  Alasan Penolakan (Opsional)
                </label>
                <textarea
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Contoh: Nomor WhatsApp belum aktif atau data lokasi belum lengkap."
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="px-4 py-2 rounded-xl text-sm font-medium text-[#54675B] dark:text-[#96B09F] hover:bg-[#F2F6F4] dark:hover:bg-[#162B20]"
                >
                  Batal
                </button>
                <RippleButton
                  type="button"
                  variant="danger"
                  onClick={handleConfirmReject}
                  className="px-4 py-2 text-sm"
                >
                  Konfirmasi Penolakan
                </RippleButton>
              </div>
            </div>
          </Modal>

          {/* 5-Section Ecosystem KPI Drilldown Modal */}
          <UniversalKpiModal
            payload={kpiModalPayload}
            onClose={() => setKpiModalPayload(null)}
          />
        </>
      )}
      </main>
    </div>
  );
}
