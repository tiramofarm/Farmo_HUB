import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  History,
  Loader2,
  MessageCircle,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  AuditAction,
  MasterItem,
  MasterKind,
  Role,
  SellerItem,
  TenantMember,
  TenantSettings,
  UnitCategory,
  UnitItem,
  WorkspaceData,
} from '../types';
import type { ResetProgressState, ResetWorkspaceMode } from '../services/dataService';
import { formatDateID, formatIDR, formatInteger, parseLocalizedDecimal } from '../utils/format';
import { exportWorkspaceToExcel, exportWorkspaceToJSON } from '../utils/exportTools';
import { EASE_IOS } from '../utils/motion';
import { Modal } from '../components/Modal';
import { CheckToggle } from '../components/CheckToggle';
import { RippleButton } from '../components/RippleButton';
import toast from 'react-hot-toast';
import { notify } from '../components/ToastHost';
import { DEFAULT_WA_TEMPLATES } from '../utils/whatsappTemplates';
import { RowActionMenu } from '../components/RowActionMenu';
import { SearchableDropdown } from '../components/SearchableDropdown';
import { CompactFilterToolbar, type CompactSortOption } from '../components/CompactFilterToolbar';
import {
  compareDates,
  compareNatural,
  compareNumbers,
} from '../components/TableSortControl';
import { getPaymentStatusMeta } from '../utils/paymentStatusHelper';
import {
  checkMasterItemUsage,
  checkSellerUsage,
  checkUnitUsage,
  findUnitItem,
  resolveUnitSymbol,
} from '../utils/masterResolver';
import {
  buildMasterItemDocId,
  buildSellerDocId,
  buildUnitDocId,
  DuplicateMasterCodeError,
  extractCustomPrefix,
  findDuplicateMasterItem,
  findDuplicateSeller,
  findDuplicateUnit,
  generateNextMasterCode,
  generateNextSellerCode,
  generateNextUnitCode,
  MASTER_CODE_PREFIX,
  normalizeMasterCode,
  SELLER_CODE_PREFIX,
  UNIT_CODE_PREFIX,
} from '../utils/masterCode';
import { useDataSync } from '../context/DataSyncContext';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { exportDatasetToExcel } from '../utils/excelEngine';
import {
  createMasterKindImportSchema,
  createSellersImportSchema,
  createUnitsImportSchema,
} from '../utils/excelModuleSchemas';
import { PRIMARY_TENANT_ID } from '../lib/firebase';
import { CycleArchivePanel } from '../components/CycleArchivePanel';
import { buildUpgradeQuotaWaLink, TENANT_PLAN_META } from '../utils/tenantGovernance';
import type { CycleSummary } from '../types';

interface MasterDataPageProps {
  data: WorkspaceData;
  initialTab?: string;
  userUid?: string;
  isSuperAdmin?: boolean;
  canResetData?: boolean;
  onSaveMasterItem: (item: MasterItem, isNew: boolean) => Promise<void>;
  onDeleteMasterItem: (id: string) => Promise<void>;
  onSaveUnit: (unit: UnitItem, isNew: boolean) => Promise<void>;
  onDeleteUnit: (id: string) => Promise<void>;
  onSaveSeller: (seller: SellerItem, isNew: boolean) => Promise<void>;
  onDeleteSeller: (id: string) => Promise<void>;
  onSaveSettings: (next: TenantSettings) => Promise<void>;
  onSaveMember: (member: TenantMember, isNew: boolean) => Promise<void>;
  onDeleteMember: (uid: string) => Promise<void>;
  onRestoreJSON: (payload: WorkspaceData) => Promise<void>;
  onResetWorkspace: (
    mode: ResetWorkspaceMode,
    onProgress: (progress: ResetProgressState) => void
  ) => Promise<{ deletedCount: number; reseededCount: number } | undefined>;
  onArchiveCycle?: (cycleId: string) => Promise<void>;
  onArchiveCycleWithSummary?: (summary: CycleSummary, purgeRawLogs: boolean) => Promise<void>;
}

type SectionTab = MasterKind | 'unit' | 'seller' | 'settings' | 'members' | 'backup' | 'audit';

const SELLER_ROLE_OPTIONS = [
  { value: 'Sales Lapangan', label: 'Sales Lapangan', subtitle: 'Penjualan langsung pasar & mitra' },
  { value: 'Admin Penjualan', label: 'Admin Penjualan', subtitle: 'Pengelola pesanan & invoice' },
  { value: 'Reseller', label: 'Reseller', subtitle: 'Mitra reseller / agen penjualan' },
  { value: 'Owner', label: 'Owner', subtitle: 'Pemilik usaha / Founder' },
  { value: 'Sales Online', label: 'Sales Online', subtitle: 'WhatsApp, marketplace & media sosial' },
];

const UNIT_CATEGORY_OPTIONS: Array<{ value: UnitCategory; label: string; subtitle: string }> = [
  { value: 'Berat', label: 'Berat', subtitle: 'Kg, Gram, Liter, Ton' },
  { value: 'Kemasan', label: 'Kemasan', subtitle: 'Pack, Paket, Box, Karung' },
  { value: 'Jumlah', label: 'Jumlah', subtitle: 'Pcs, Baglog, Unit, Buah' },
  { value: 'Waktu', label: 'Waktu', subtitle: 'Hari, Bulan, Minggu, Tahun' },
  { value: 'Lainnya', label: 'Lainnya', subtitle: 'Satuan khusus lainnya' },
];

const MASTER_TABS: Array<{ key: SectionTab; label: string }> = [
  { key: 'txType', label: 'Jenis Transaksi' },
  { key: 'category', label: 'Kategori / Jenis' },
  { key: 'salesType', label: 'Jenis Penjualan & Harga Standar' },
  { key: 'paymentMethod', label: 'Metode Pembayaran' },
  { key: 'paymentStatus', label: 'Status Pembayaran' },
  { key: 'asset', label: 'Daftar Aset (CAPEX)' },
  { key: 'owner', label: 'Data Pemilik' },
  { key: 'investor', label: 'Investor' },
  { key: 'cycle', label: 'Siklus Produksi' },
  { key: 'worker', label: 'Data Pekerja' },
  { key: 'seller', label: 'Penjual' },
  { key: 'customer', label: 'Data Pelanggan' },
  { key: 'vendor', label: 'Data Vendor' },
  { key: 'product', label: 'Data Produk' },
  { key: 'unit', label: 'Satuan' },
  { key: 'coa', label: 'COA' },
  { key: 'accountMapping', label: 'Mapping Akun' },
  { key: 'settings', label: 'Parameter & Modul' },
  { key: 'members', label: 'Anggota Tim' },
  { key: 'audit', label: 'Audit Trail' },
  { key: 'backup', label: 'Manajemen Data' },
];

const MASTER_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'code_asc', label: 'Kode A–Z / 0–9', subtitle: 'Urut naik' },
  { value: 'code_desc', label: 'Kode Z–A / 9–0', subtitle: 'Urut turun' },
  { value: 'name_asc', label: 'Nama A–Z', subtitle: 'Alfabetis' },
  { value: 'name_desc', label: 'Nama Z–A', subtitle: 'Terbalik' },
  { value: 'created_desc', label: 'Terbaru Ditambahkan', subtitle: 'Terbaru dulu' },
  { value: 'status_asc', label: 'Aktif dulu', subtitle: 'Status' },
];

const MEMBER_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'name_asc', label: 'Nama A–Z', subtitle: 'Alfabetis' },
  { value: 'name_desc', label: 'Nama Z–A', subtitle: 'Terbalik' },
  { value: 'role_asc', label: 'Peran RBAC A–Z', subtitle: 'Role' },
  { value: 'created_desc', label: 'Terbaru Ditambahkan', subtitle: 'Terbaru dulu' },
  { value: 'status_asc', label: 'Aktif dulu', subtitle: 'Status' },
];

const AUDIT_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'time_desc', label: 'Terbaru dulu', subtitle: 'Kronologis turun' },
  { value: 'time_asc', label: 'Terlama dulu', subtitle: 'Kronologis naik' },
];

export function MasterDataPage({
  data,
  initialTab,
  userUid = '',
  isSuperAdmin = false,
  canResetData = true,
  onSaveMasterItem,
  onDeleteMasterItem,
  onSaveUnit,
  onDeleteUnit,
  onSaveSeller,
  onDeleteSeller,
  onSaveSettings,
  onSaveMember,
  onDeleteMember,
  onRestoreJSON,
  onResetWorkspace,
  onArchiveCycleWithSummary,
}: MasterDataPageProps) {
  const { openPrintPreview, userName } = useDataSync();
  const [tab, setTab] = useState<SectionTab>((initialTab as SectionTab) || 'cycle');
  const [safeDeleteBlocked, setSafeDeleteBlocked] = useState<
    | { kind: 'master'; item: MasterItem; message: string }
    | { kind: 'unit'; unit: UnitItem; message: string }
    | { kind: 'seller'; seller: SellerItem; message: string }
    | null
  >(null);

  useEffect(() => {
    if (initialTab && MASTER_TABS.some((t) => t.key === initialTab)) {
      setTab(initialTab as SectionTab);
      setSafeDeleteBlocked(null);
    }
  }, [initialTab]);

  // Master item popup state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MasterItem | null>(null);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [active, setActive] = useState(true);
  const [metaField1, setMetaField1] = useState('');
  const [metaField2, setMetaField2] = useState('');
  const [metaField3, setMetaField3] = useState('');
  const [metaField4, setMetaField4] = useState('');
  const [savingMaster, setSavingMaster] = useState(false);
  const codeInputRef = useRef<HTMLInputElement>(null);

  // Unit (Satuan) popup state
  const [unitModalOpen, setUnitModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<UnitItem | null>(null);
  const [unitCode, setUnitCode] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitSymbol, setUnitSymbol] = useState('');
  const [unitCategory, setUnitCategory] = useState<UnitCategory>('Berat');
  const [unitActive, setUnitActive] = useState(true);
  const [savingUnit, setSavingUnit] = useState(false);
  const unitCodeInputRef = useRef<HTMLInputElement>(null);

  // Seller (Penjual) popup state — terpisah penuh dari Data Pekerja
  const [sellerModalOpen, setSellerModalOpen] = useState(false);
  const [editingSeller, setEditingSeller] = useState<SellerItem | null>(null);
  const [sellerCode, setSellerCode] = useState('');
  const [sellerName, setSellerName] = useState('');
  const [sellerPhone, setSellerPhone] = useState('');
  const [sellerRoleLabel, setSellerRoleLabel] = useState('Sales Lapangan');
  const [sellerActive, setSellerActive] = useState(true);
  const [savingSeller, setSavingSeller] = useState(false);
  const sellerCodeInputRef = useRef<HTMLInputElement>(null);

  // Settings form state
  const [settingsForm, setSettingsForm] = useState<TenantSettings>(data.settings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);

  useEffect(() => {
    setSettingsForm(data.settings);
  }, [data.settings]);

  // Member modal state
  const [memberModalOpen, setMemberModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<TenantMember | null>(null);
  const [memberUid, setMemberUid] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState<Role>('pengelola');
  const [memberInvestorId, setMemberInvestorId] = useState('');

  // Backup / Archive / Audit / Danger Zone Reset state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetMode, setResetMode] = useState<ResetWorkspaceMode>('operational');
  const [resetBackupDone, setResetBackupDone] = useState(false);
  const [resetSkipBackupChecked, setResetSkipBackupChecked] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [isResetting, setIsResetting] = useState(false);
  const [resetProgress, setResetProgress] = useState<ResetProgressState>({
    stageLabel: '',
    processed: 0,
    total: 0,
    percent: 0,
  });
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [archiveCycleCode, setArchiveCycleCode] = useState(
    () => data.masterItems.find((m) => m.kind === 'cycle')?.code || 'SIKLUS-1'
  );
  const [archiving, setArchiving] = useState(false);
  const [auditFilter, setAuditFilter] = useState<'ALL' | AuditAction>('ALL');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditEntityFilter, setAuditEntityFilter] = useState('ALL');
  const [auditSortBy, setAuditSortBy] = useState('time_desc');
  const [auditDateFrom, setAuditDateFrom] = useState('');
  const [auditDateTo, setAuditDateTo] = useState('');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);

  // CompactFilterToolbar states for Master Data & Members
  const [sellerSearch, setSellerSearch] = useState('');
  const [sellerStatusFilter, setSellerStatusFilter] = useState('ALL');
  const [sellerSortBy, setSellerSortBy] = useState('code_asc');

  const [unitSearch, setUnitSearch] = useState('');
  const [unitStatusFilter, setUnitStatusFilter] = useState('ALL');
  const [unitCategoryFilter, setUnitCategoryFilter] = useState('ALL');
  const [unitSortBy, setUnitSortBy] = useState('code_asc');

  const [masterSearch, setMasterSearch] = useState('');
  const [masterStatusFilter, setMasterStatusFilter] = useState('ALL');
  const [masterSortBy, setMasterSortBy] = useState('code_asc');

  const [memberSearch, setMemberSearch] = useState('');
  const [memberRoleFilter, setMemberRoleFilter] = useState('ALL');
  const [memberStatusFilter, setMemberStatusFilter] = useState('ALL');
  const [memberSortBy, setMemberSortBy] = useState('name_asc');

  useEffect(() => {
    setMasterSearch('');
    setMasterStatusFilter('ALL');
  }, [tab]);

  const expectedResetPhrase = `RESET-${data.tenant.id}`;
  const operationalRecordCount =
    data.transactions.length +
    (data.invoices?.length || 0) +
    data.productionLogs.length +
    data.climateLogs.length +
    data.attendanceLogs.length +
    (data.baglogBatches?.length || 0) +
    (data.contaminationLogs?.length || 0) +
    (data.sopTasks?.length || 0) +
    (data.preOrders?.length || 0) +
    (data.baglogProduction?.length || 0) +
    (data.processedProducts?.length || 0) +
    (data.inventoryItems?.length || 0) +
    (data.auditLogs?.length || 0);

  const openResetModal = (mode: ResetWorkspaceMode) => {
    setResetMode(mode);
    setResetBackupDone(false);
    setResetSkipBackupChecked(false);
    setResetConfirmText('');
    setIsResetting(false);
    setResetProgress({ stageLabel: '', processed: 0, total: 0, percent: 0 });
    setResetModalOpen(true);
  };

  const step1Satisfied = resetBackupDone || resetSkipBackupChecked;
  const step2Satisfied = resetConfirmText.trim() === expectedResetPhrase;
  const canExecuteReset = step1Satisfied && step2Satisfied && !isResetting;

  const handleExecuteReset = async () => {
    if (!canExecuteReset) return;
    setIsResetting(true);
    setResetProgress({
      stageLabel: 'Memindai koleksi workspace...',
      processed: 0,
      total: 1,
      percent: 5,
    });
    try {
      const result = await onResetWorkspace(resetMode, (progress) => {
        setResetProgress(progress);
      });
      setResetModalOpen(false);
      if (result) {
        setBackupMessage(
          resetMode === 'total'
            ? `Reset Total selesai: ${formatInteger(result.deletedCount)} dokumen dihapus dan ${formatInteger(result.reseededCount)} template Master Data default dipulihkan.`
            : `Reset Data Operasional & Keuangan selesai: ${formatInteger(result.deletedCount)} dokumen dibersihkan. Master Data tetap utuh.`
        );
      }
    } finally {
      setIsResetting(false);
    }
  };

  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle'),
    [data.masterItems]
  );

  const investors = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'investor'),
    [data.masterItems]
  );

  const isMasterTab =
    tab !== 'unit' &&
    tab !== 'seller' &&
    tab !== 'settings' &&
    tab !== 'members' &&
    tab !== 'backup' &&
    tab !== 'audit';

  const sortedUnits = useMemo(
    () => [...(data.units || [])].sort((a, b) => compareNatural(a.code, b.code)),
    [data.units]
  );

  const activeUnits = useMemo(
    () => sortedUnits.filter((u) => u.isActive),
    [sortedUnits]
  );

  const sortedSellers = useMemo(
    () => [...(data.sellers || [])].sort((a, b) => compareNatural(a.code, b.code)),
    [data.sellers]
  );

  const activeSellers = useMemo(
    () => sortedSellers.filter((s) => s.isActive),
    [sortedSellers]
  );

  const displayedSellers = useMemo(() => {
    const q = sellerSearch.trim().toLowerCase();
    return [...(data.sellers || [])]
      .filter((s) => {
        if (sellerStatusFilter === 'ACTIVE' && !s.isActive) return false;
        if (sellerStatusFilter === 'INACTIVE' && s.isActive) return false;
        if (q) {
          const hay = `${s.code} ${s.name} ${s.roleLabel || ''} ${s.phone || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sellerSortBy) {
          case 'code_desc':
            return compareNatural(b.code, a.code);
          case 'name_asc':
            return compareNatural(a.name, b.name);
          case 'name_desc':
            return compareNatural(b.name, a.name);
          case 'created_desc':
            return compareDates(b.createdAt, a.createdAt);
          case 'status_asc':
            return compareNumbers(a.isActive ? 0 : 1, b.isActive ? 0 : 1) || compareNatural(a.code, b.code);
          case 'code_asc':
          default:
            return compareNatural(a.code, b.code);
        }
      });
  }, [data.sellers, sellerSearch, sellerStatusFilter, sellerSortBy]);

  const displayedUnits = useMemo(() => {
    const q = unitSearch.trim().toLowerCase();
    return [...(data.units || [])]
      .filter((u) => {
        if (unitStatusFilter === 'ACTIVE' && !u.isActive) return false;
        if (unitStatusFilter === 'INACTIVE' && u.isActive) return false;
        if (unitCategoryFilter !== 'ALL' && (u.category || 'Lainnya') !== unitCategoryFilter) return false;
        if (q) {
          const hay = `${u.code} ${u.name} ${u.symbol} ${u.category || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (unitSortBy) {
          case 'code_desc':
            return compareNatural(b.code, a.code);
          case 'name_asc':
            return compareNatural(a.name, b.name);
          case 'name_desc':
            return compareNatural(b.name, a.name);
          case 'created_desc':
            return compareDates(b.createdAt, a.createdAt);
          case 'status_asc':
            return compareNumbers(a.isActive ? 0 : 1, b.isActive ? 0 : 1) || compareNatural(a.code, b.code);
          case 'code_asc':
          default:
            return compareNatural(a.code, b.code);
        }
      });
  }, [data.units, unitSearch, unitStatusFilter, unitCategoryFilter, unitSortBy]);

  const displayedMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return [...(data.members || [])]
      .filter((m) => {
        if (memberRoleFilter !== 'ALL' && m.role !== memberRoleFilter) return false;
        if (memberStatusFilter === 'ACTIVE' && m.status !== 'active') return false;
        if (memberStatusFilter === 'INACTIVE' && m.status === 'active') return false;
        if (q) {
          const hay = `${m.displayName} ${m.email} ${m.role} ${m.investorId || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (memberSortBy) {
          case 'name_desc':
            return compareNatural(b.displayName || b.email, a.displayName || a.email);
          case 'role_asc':
            return compareNatural(a.role, b.role) || compareNatural(a.displayName || a.email, b.displayName || b.email);
          case 'created_desc':
            return compareDates(b.createdAt, a.createdAt);
          case 'status_asc':
            return compareNumbers(a.status === 'active' ? 0 : 1, b.status === 'active' ? 0 : 1);
          case 'name_asc':
          default:
            return compareNatural(a.displayName || a.email, b.displayName || b.email);
        }
      });
  }, [data.members, memberSearch, memberRoleFilter, memberStatusFilter, memberSortBy]);

  const kgUnitSymbol = useMemo(
    () => resolveUnitSymbol(data.units || [], 'STN-001', 'Kg'),
    [data.units]
  );

  const productUnitOptions = useMemo(() => {
    const base = activeUnits.map((u) => ({
      value: u.id,
      label: `${u.symbol} — ${u.name}`,
      subtitle: u.category || 'Satuan',
      badge: u.code,
      keywords: `${u.code} ${u.name} ${u.symbol} ${u.category || ''}`,
    }));
    if (metaField1 && !base.some((o) => o.value === metaField1)) {
      const inactive = findUnitItem(data.units || [], metaField1, metaField1);
      if (inactive) {
        base.unshift({
          value: inactive.id,
          label: `${inactive.symbol} — ${inactive.name} (Nonaktif)`,
          subtitle: inactive.category || 'Satuan',
          badge: inactive.code,
          keywords: `${inactive.code} ${inactive.name} ${inactive.symbol}`,
        });
      }
    }
    return base;
  }, [activeUnits, data.units, metaField1]);

  const normalizedUnitInputCode = useMemo(() => normalizeMasterCode(unitCode), [unitCode]);
  const duplicateUnitConflict = useMemo(
    () => findDuplicateUnit(unitCode, data.units || [], editingUnit?.id),
    [unitCode, data.units, editingUnit?.id]
  );
  const suggestedUnitAutoCode = useMemo(() => {
    const customPrefix = extractCustomPrefix(unitCode);
    return generateNextUnitCode(data.units || [], customPrefix);
  }, [unitCode, data.units]);
  const defaultUnitAutoCode = useMemo(
    () => generateNextUnitCode(data.units || []),
    [data.units]
  );

  const normalizedSellerInputCode = useMemo(() => normalizeMasterCode(sellerCode), [sellerCode]);
  const duplicateSellerConflict = useMemo(
    () => findDuplicateSeller(sellerCode, data.sellers || [], editingSeller?.id),
    [sellerCode, data.sellers, editingSeller?.id]
  );
  const suggestedSellerAutoCode = useMemo(() => {
    const customPrefix = extractCustomPrefix(sellerCode);
    return generateNextSellerCode(data.sellers || [], customPrefix);
  }, [sellerCode, data.sellers]);
  const defaultSellerAutoCode = useMemo(
    () => generateNextSellerCode(data.sellers || []),
    [data.sellers]
  );

  const currentItems = useMemo(() => {
    if (!isMasterTab) return [];
    return data.masterItems.filter((m) => m.kind === tab);
  }, [data.masterItems, isMasterTab, tab]);

  const displayedMasterItems = useMemo(() => {
    const q = masterSearch.trim().toLowerCase();
    return [...currentItems]
      .filter((item) => {
        if (masterStatusFilter === 'ACTIVE' && !item.active) return false;
        if (masterStatusFilter === 'INACTIVE' && item.active) return false;
        if (q) {
          const metaStr = Object.values(item.meta || {}).join(' ');
          const hay = `${item.code} ${item.name} ${metaStr}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (masterSortBy) {
          case 'code_desc':
            return compareNatural(b.code, a.code);
          case 'name_asc':
            return compareNatural(a.name, b.name);
          case 'name_desc':
            return compareNatural(b.name, a.name);
          case 'created_desc':
            return compareDates(b.createdAt, a.createdAt);
          case 'status_asc':
            return compareNumbers(a.active ? 0 : 1, b.active ? 0 : 1) || compareNatural(a.code, b.code);
          case 'code_asc':
          default:
            return compareNatural(a.code, b.code);
        }
      });
  }, [currentItems, masterSearch, masterStatusFilter, masterSortBy]);

  const currentMasterTabLabel = useMemo(
    () => MASTER_TABS.find((t) => t.key === tab)?.label || String(tab),
    [tab]
  );

  const sellersImportSchema = useMemo(() => createSellersImportSchema(data), [data]);
  const unitsImportSchema = useMemo(() => createUnitsImportSchema(data), [data]);
  const currentMasterImportSchema = useMemo(() => {
    if (!isMasterTab) return undefined;
    return createMasterKindImportSchema(tab, currentMasterTabLabel, data);
  }, [isMasterTab, tab, currentMasterTabLabel, data]);

  const normalizedInputCode = useMemo(() => normalizeMasterCode(code), [code]);

  const duplicateConflict = useMemo(() => {
    if (!isMasterTab) return null;
    return findDuplicateMasterItem(tab, code, data.masterItems, editingItem?.id);
  }, [isMasterTab, tab, code, data.masterItems, editingItem?.id]);

  const suggestedAutoCode = useMemo(() => {
    if (!isMasterTab) return '';
    const customPrefix = extractCustomPrefix(code);
    return generateNextMasterCode(tab, data.masterItems, customPrefix);
  }, [isMasterTab, tab, code, data.masterItems]);

  const defaultAutoCode = useMemo(() => {
    if (!isMasterTab) return '';
    return generateNextMasterCode(tab, data.masterItems);
  }, [isMasterTab, tab, data.masterItems]);

  const auditEntityOptions = useMemo(() => {
    const set = new Set<string>();
    (data.auditLogs || []).forEach((l) => {
      if (l.entityType) set.add(l.entityType);
    });
    return Array.from(set).sort();
  }, [data.auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return [...(data.auditLogs || [])]
      .filter((l) => {
        if (auditFilter !== 'ALL' && l.action !== auditFilter) return false;
        if (auditEntityFilter !== 'ALL' && l.entityType !== auditEntityFilter) return false;
        const d = (l.timestamp || '').slice(0, 10);
        if (auditDateFrom && d && d < auditDateFrom) return false;
        if (auditDateTo && d && d > auditDateTo) return false;
        if (q) {
          const hay = `${l.action} ${l.entityType} ${l.entityLabel} ${l.summary} ${l.actorName} ${l.actorRole} ${l.status || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        auditSortBy === 'time_asc'
          ? a.timestamp.localeCompare(b.timestamp)
          : b.timestamp.localeCompare(a.timestamp)
      );
  }, [data.auditLogs, auditFilter, auditEntityFilter, auditSearch, auditSortBy, auditDateFrom, auditDateTo]);

  const checkUsageForSafeDelete = (item: MasterItem): string | null => {
    const usage = checkMasterItemUsage(item, data);
    return usage.inUse ? usage.summary : null;
  };

  const openCreateModal = () => {
    if (!isMasterTab) return;
    const nextCode = generateNextMasterCode(tab, data.masterItems);
    setEditingItem(null);
    setCode(nextCode);
    setName('');
    setActive(true);
    setMetaField1(tab === 'product' ? activeUnits[0]?.id || 'STN-001' : '');
    setMetaField2('');
    setMetaField3('');
    setMetaField4('');
    setModalOpen(true);
  };

  const handleApplyAutoCode = () => {
    if (!isMasterTab) return;
    const customPrefix = extractCustomPrefix(code);
    const nextCode = generateNextMasterCode(tab, data.masterItems, customPrefix);
    setCode(nextCode);
    window.requestAnimationFrame(() => {
      codeInputRef.current?.focus();
    });
  };

  const openEditModal = (item: MasterItem) => {
    setEditingItem(item);
    setCode(item.code);
    setName(item.name);
    setActive(item.active);

    if (item.kind === 'cycle') {
      setMetaField1(String(item.meta.baglogCount || 10000));
      setMetaField2(String(item.meta.targetGramPerBaglog || 420));
      setMetaField3(String(item.meta.startDate || ''));
    } else if (item.kind === 'investor') {
      setMetaField1(String(item.meta.baglogCount || 0));
      setMetaField2(String(item.meta.agreedCapital || 0));
      setMetaField3(String(item.meta.allocationWeight || 0));
    } else if (item.kind === 'worker') {
      setMetaField1(String(item.meta.wageScheme || 'Harian'));
      setMetaField2(String(item.meta.rate || 80000));
      setMetaField3(String(item.meta.phone || ''));
    } else if (item.kind === 'asset') {
      setMetaField1(String(item.meta.usefulLifeMonths || 36));
      setMetaField2(String(item.meta.category || ''));
      setMetaField3('');
    } else if (item.kind === 'product') {
      const matchedUnit = findUnitItem(
        data.units || [],
        typeof item.meta.satuanId === 'string' ? item.meta.satuanId : undefined,
        typeof item.meta.unit === 'string' ? item.meta.unit : undefined
      );
      setMetaField1(matchedUnit?.id || activeUnits[0]?.id || 'STN-001');
      setMetaField2(String(item.meta.defaultPrice || 15000));
      setMetaField3('');
    } else if (item.kind === 'salesType') {
      setMetaField1(String(item.meta.defaultPrice || 15000));
      setMetaField2(String(item.meta.revenueGroup || 'Omzet Tiramo'));
      setMetaField3('');
    } else if (item.kind === 'category') {
      setMetaField1(String(item.meta.txCode || 'OPX'));
      setMetaField2(String(item.meta.opexGroup || 'Umum'));
      setMetaField3('');
    } else if (item.kind === 'coa') {
      setMetaField1(String(item.meta.accountType || 'Aset'));
      setMetaField2(String(item.meta.normalBalance || 'Debit'));
      setMetaField3('');
    } else if (item.kind === 'accountMapping') {
      setMetaField1(String(item.meta.debitCode || '1101'));
      setMetaField2(String(item.meta.creditCode || '4101'));
      setMetaField3('');
    } else if (item.kind === 'paymentMethod') {
      setMetaField1(String(item.meta.channelType || 'Bank / QRIS'));
      setMetaField2(String(item.meta.description || ''));
      setMetaField3('');
    } else if (item.kind === 'paymentStatus') {
      setMetaField1(String(item.meta.stateGroup || 'Settled'));
      setMetaField2(String(item.meta.description || ''));
      setMetaField3('');
    } else if (item.kind === 'owner') {
      setMetaField1(String(item.meta.roleTitle || 'Pemilik'));
      setMetaField2(String(item.meta.phone || ''));
      setMetaField3('');
    } else if (item.kind === 'txType') {
      setMetaField1(String(item.meta.flow || 'neutral'));
      setMetaField2(String(item.meta.description || ''));
      setMetaField3('');
    } else if (item.kind === 'customer') {
      setMetaField1(String(item.meta.parameter || item.meta.channel || ''));
      setMetaField2(String(item.meta.detail || item.meta.description || ''));
      setMetaField3(String(item.meta.phone || ''));
      setMetaField4(String(item.meta.city || ''));
    } else if (item.kind === 'vendor') {
      setMetaField1(String(item.meta.parameter || item.meta.specialty || ''));
      setMetaField2(String(item.meta.detail || item.meta.description || ''));
      setMetaField3(String(item.meta.phone || ''));
      setMetaField4('');
    } else {
      setMetaField1(String(item.meta.phone || item.meta.channel || item.meta.specialty || ''));
      setMetaField2(String(item.meta.city || ''));
      setMetaField3('');
      setMetaField4('');
    }
    setModalOpen(true);
  };

  const handleSaveMaster = async (e: FormEvent) => {
    e.preventDefault();
    if (!isMasterTab) return;

    const cleanCode = normalizeMasterCode(code).slice(0, 64);
    const cleanName = name.trim().slice(0, 160);

    if (!cleanCode) {
      notify.error('Kode Master Data wajib diisi.');
      codeInputRef.current?.focus();
      return;
    }

    // Lapis 1 (Client-Side): Cek duplikasi ketat sebelum submit (termasuk saat paksa tekan Enter)
    const conflict = findDuplicateMasterItem(tab, cleanCode, data.masterItems, editingItem?.id);
    if (conflict) {
      setCode(cleanCode);
      notify.error('Gagal menyimpan: kode sudah digunakan!');
      window.requestAnimationFrame(() => {
        codeInputRef.current?.focus();
        codeInputRef.current?.select();
      });
      return;
    }

    if (!cleanName) {
      notify.error('Nama entitas wajib diisi.');
      return;
    }

    const meta: Record<string, string | number | boolean> = { ...(editingItem?.meta || {}) };
    if (tab === 'cycle') {
      meta.baglogCount = Math.max(0, parseLocalizedDecimal(metaField1, 0));
      meta.targetGramPerBaglog = parseLocalizedDecimal(metaField2, 400) || 400;
      meta.startDate = metaField3;
    } else if (tab === 'investor') {
      meta.baglogCount = Math.max(0, parseLocalizedDecimal(metaField1, 0));
      meta.agreedCapital = Math.max(0, parseLocalizedDecimal(metaField2, 0));
      meta.allocationWeight =
        parseLocalizedDecimal(metaField3, 0) || parseLocalizedDecimal(metaField1, 0);
    } else if (tab === 'worker') {
      meta.wageScheme = metaField1 === 'Per KG' ? 'Per KG' : 'Harian';
      meta.rate = Math.max(0, parseLocalizedDecimal(metaField2, 0));
      meta.phone = metaField3;
    } else if (tab === 'asset') {
      meta.usefulLifeMonths = Math.max(1, parseLocalizedDecimal(metaField1, 36) || 36);
      meta.category = metaField2;
    } else if (tab === 'product') {
      const selectedUnit = findUnitItem(data.units || [], metaField1, metaField1);
      meta.satuanId = selectedUnit?.id || metaField1 || 'STN-001';
      meta.unit = selectedUnit?.symbol || kgUnitSymbol;
      meta.defaultPrice = Math.max(0, parseLocalizedDecimal(metaField2, 0));
    } else if (tab === 'salesType') {
      meta.defaultPrice = Math.max(0, parseLocalizedDecimal(metaField1, 0));
      meta.revenueGroup = metaField2 || 'Omzet Tiramo';
    } else if (tab === 'category') {
      meta.txCode = metaField1 || 'OPX';
      meta.opexGroup = metaField2 || 'Umum';
    } else if (tab === 'paymentMethod') {
      meta.channelType = metaField1 || 'Bank / QRIS';
      meta.description = metaField2;
    } else if (tab === 'paymentStatus') {
      meta.stateGroup = metaField1 || 'Settled';
      meta.description = metaField2;
    } else if (tab === 'owner') {
      meta.roleTitle = metaField1 || 'Pemilik';
      meta.phone = metaField2;
    } else if (tab === 'txType') {
      meta.flow = metaField1 || 'neutral';
      meta.description = metaField2;
    } else if (tab === 'coa') {
      meta.accountType = metaField1 || 'Aset';
      meta.normalBalance = metaField2 || 'Debit';
    } else if (tab === 'accountMapping') {
      meta.debitCode = metaField1 || '1101';
      meta.creditCode = metaField2 || '4101';
    } else if (tab === 'customer') {
      const paramVal = metaField1.trim() || 'Bandar Besar';
      const detailVal = metaField2.trim();
      meta.parameter = paramVal;
      meta.channel = paramVal;
      meta.detail = detailVal;
      meta.description = detailVal;
      meta.phone = metaField3.trim();
      meta.city = metaField4.trim();
    } else if (tab === 'vendor') {
      const paramVal = metaField1.trim() || 'Umum';
      const detailVal = metaField2.trim();
      meta.parameter = paramVal;
      meta.specialty = paramVal;
      meta.detail = detailVal;
      meta.description = detailVal;
      meta.phone = metaField3.trim();
    }

    const now = new Date().toISOString();
    const item: MasterItem = {
      id: editingItem?.id || buildMasterItemDocId(tab, cleanCode),
      kind: tab,
      code: cleanCode,
      codeNormalized: cleanCode,
      name: cleanName,
      active,
      meta,
      createdAt: editingItem?.createdAt || now,
      updatedAt: now,
    };

    setSavingMaster(true);
    try {
      await onSaveMasterItem(item, !editingItem);
      setModalOpen(false);
    } catch (err) {
      if (err instanceof DuplicateMasterCodeError) {
        window.requestAnimationFrame(() => {
          codeInputRef.current?.focus();
          codeInputRef.current?.select();
        });
      }
    } finally {
      setSavingMaster(false);
    }
  };

  const handleQuickToggleActive = async (item: MasterItem, nextActive: boolean) => {
    await onSaveMasterItem(
      {
        ...item,
        active: nextActive,
        updatedAt: new Date().toISOString(),
      },
      false
    );
    if (safeDeleteBlocked?.kind === 'master' && safeDeleteBlocked.item.id === item.id && !nextActive) {
      setSafeDeleteBlocked(null);
    }
  };

  const handleSafeDelete = async (item: MasterItem) => {
    const blockedReason = checkUsageForSafeDelete(item);
    if (blockedReason) {
      setSafeDeleteBlocked({ kind: 'master', item, message: blockedReason });
      toast.custom(
        (t) => (
          <div
            className={`${
              t.visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
            } transition-all duration-200 max-w-md w-full bg-[#FFFDF7] border border-[#D98A36]/50 shadow-lg rounded-2xl p-3.5 text-xs text-[#6B3E0B] pointer-events-auto`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#D98A36] shrink-0 mt-0.5" />
              <div className="flex-1 space-y-2">
                <div className="font-semibold text-[#111C15]">
                  Penghapusan Diblokir (Safe Delete)
                </div>
                <p className="leading-relaxed text-[#6B3E0B]">{blockedReason}</p>
                <div className="flex items-center gap-2 pt-0.5">
                  {item.active && (
                    <button
                      type="button"
                      onClick={async () => {
                        toast.dismiss(t.id);
                        await handleQuickToggleActive(item, false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#D98A36] hover:bg-[#B87124] text-white font-semibold transition-colors"
                    >
                      Nonaktifkan
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toast.dismiss(t.id)}
                    className="px-2.5 py-1.5 rounded-lg text-[#627569] hover:bg-[#EEF3F0] font-medium transition-colors"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        ),
        { duration: 7000 }
      );
      return;
    }
    setSafeDeleteBlocked(null);
    await onDeleteMasterItem(item.id);
  };

  // --- UNIT (SATUAN) CRUD & SAFE DELETE HANDLERS ---
  const openCreateUnitModal = () => {
    setEditingUnit(null);
    setUnitCode(generateNextUnitCode(data.units || []));
    setUnitName('');
    setUnitSymbol('');
    setUnitCategory('Berat');
    setUnitActive(true);
    setUnitModalOpen(true);
  };

  const openEditUnitModal = (unit: UnitItem) => {
    setEditingUnit(unit);
    setUnitCode(unit.code);
    setUnitName(unit.name);
    setUnitSymbol(unit.symbol);
    setUnitCategory(unit.category || 'Lainnya');
    setUnitActive(unit.isActive);
    setUnitModalOpen(true);
  };

  const handleApplyUnitAutoCode = () => {
    const customPrefix = extractCustomPrefix(unitCode);
    setUnitCode(generateNextUnitCode(data.units || [], customPrefix));
    window.requestAnimationFrame(() => unitCodeInputRef.current?.focus());
  };

  const handleSaveUnitSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = normalizeMasterCode(unitCode).slice(0, 64);
    const cleanName = unitName.trim().slice(0, 120);
    const cleanSymbol = unitSymbol.trim().slice(0, 30);

    if (!cleanCode) {
      notify.error('Kode Satuan wajib diisi.');
      unitCodeInputRef.current?.focus();
      return;
    }

    const conflict = findDuplicateUnit(cleanCode, data.units || [], editingUnit?.id);
    if (conflict) {
      setUnitCode(cleanCode);
      notify.error('Gagal menyimpan: kode sudah digunakan!');
      window.requestAnimationFrame(() => {
        unitCodeInputRef.current?.focus();
        unitCodeInputRef.current?.select();
      });
      return;
    }

    if (!cleanName || !cleanSymbol) {
      notify.error('Nama Satuan dan Simbol/Singkatan wajib diisi.');
      return;
    }

    const now = new Date().toISOString();
    const unitPayload: UnitItem = {
      id: editingUnit?.id || buildUnitDocId(cleanCode),
      code: cleanCode,
      codeNormalized: cleanCode,
      name: cleanName,
      symbol: cleanSymbol,
      category: unitCategory,
      isActive: unitActive,
      createdAt: editingUnit?.createdAt || now,
      updatedAt: now,
    };

    setSavingUnit(true);
    try {
      await onSaveUnit(unitPayload, !editingUnit);
      setUnitModalOpen(false);
    } catch (err) {
      if (err instanceof DuplicateMasterCodeError) {
        window.requestAnimationFrame(() => {
          unitCodeInputRef.current?.focus();
          unitCodeInputRef.current?.select();
        });
      }
    } finally {
      setSavingUnit(false);
    }
  };

  const handleQuickToggleUnit = async (unit: UnitItem, nextActive: boolean) => {
    await onSaveUnit(
      {
        ...unit,
        isActive: nextActive,
        updatedAt: new Date().toISOString(),
      },
      false
    );
    if (safeDeleteBlocked?.kind === 'unit' && safeDeleteBlocked.unit.id === unit.id && !nextActive) {
      setSafeDeleteBlocked(null);
    }
  };

  const handleSafeDeleteUnit = async (unit: UnitItem) => {
    const usage = checkUnitUsage(unit, data);
    if (usage.inUse) {
      setSafeDeleteBlocked({ kind: 'unit', unit, message: usage.summary });
      toast.custom(
        (t) => (
          <div
            className={`${
              t.visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
            } transition-all duration-200 max-w-md w-full bg-[#FFFDF7] border border-[#D98A36]/50 shadow-lg rounded-2xl p-3.5 text-xs text-[#6B3E0B] pointer-events-auto`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#D98A36] shrink-0 mt-0.5" />
              <div className="flex-1 space-y-2">
                <div className="font-semibold text-[#111C15]">
                  Penghapusan Diblokir (Safe Delete)
                </div>
                <p className="leading-relaxed text-[#6B3E0B]">{usage.summary}</p>
                <div className="flex items-center gap-2 pt-0.5">
                  {unit.isActive && (
                    <button
                      type="button"
                      onClick={async () => {
                        toast.dismiss(t.id);
                        await handleQuickToggleUnit(unit, false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#D98A36] hover:bg-[#B87124] text-white font-semibold transition-colors"
                    >
                      Nonaktifkan
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toast.dismiss(t.id)}
                    className="px-2.5 py-1.5 rounded-lg text-[#627569] hover:bg-[#EEF3F0] font-medium transition-colors"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        ),
        { duration: 7000 }
      );
      return;
    }
    setSafeDeleteBlocked(null);
    await onDeleteUnit(unit.id);
  };

  // --- SELLER (PENJUAL) CRUD & SAFE DELETE HANDLERS ---
  const openCreateSellerModal = () => {
    setEditingSeller(null);
    setSellerCode(generateNextSellerCode(data.sellers || []));
    setSellerName('');
    setSellerPhone('');
    setSellerRoleLabel('Sales Lapangan');
    setSellerActive(true);
    setSellerModalOpen(true);
  };

  const openEditSellerModal = (seller: SellerItem) => {
    setEditingSeller(seller);
    setSellerCode(seller.code);
    setSellerName(seller.name);
    setSellerPhone(seller.phone || '');
    setSellerRoleLabel(seller.roleLabel || 'Sales Lapangan');
    setSellerActive(seller.isActive);
    setSellerModalOpen(true);
  };

  const handleApplySellerAutoCode = () => {
    const customPrefix = extractCustomPrefix(sellerCode);
    setSellerCode(generateNextSellerCode(data.sellers || [], customPrefix));
    window.requestAnimationFrame(() => sellerCodeInputRef.current?.focus());
  };

  const handleSaveSellerSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = normalizeMasterCode(sellerCode).slice(0, 64);
    const cleanName = sellerName.trim().slice(0, 120);
    const cleanPhone = sellerPhone.trim().slice(0, 30);
    const cleanRole = (sellerRoleLabel || 'Sales Lapangan').trim().slice(0, 60);

    if (!cleanCode) {
      notify.error('Kode Penjual wajib diisi.');
      sellerCodeInputRef.current?.focus();
      return;
    }

    const conflict = findDuplicateSeller(cleanCode, data.sellers || [], editingSeller?.id);
    if (conflict) {
      setSellerCode(cleanCode);
      notify.error('Gagal menyimpan: kode sudah digunakan!');
      window.requestAnimationFrame(() => {
        sellerCodeInputRef.current?.focus();
        sellerCodeInputRef.current?.select();
      });
      return;
    }

    if (!cleanName) {
      notify.error('Nama Penjual wajib diisi.');
      return;
    }

    const now = new Date().toISOString();
    const sellerPayload: SellerItem = {
      id: editingSeller?.id || buildSellerDocId(cleanCode),
      code: cleanCode,
      codeNormalized: cleanCode,
      name: cleanName,
      phone: cleanPhone,
      roleLabel: cleanRole,
      isActive: sellerActive,
      createdAt: editingSeller?.createdAt || now,
      updatedAt: now,
    };

    setSavingSeller(true);
    try {
      await onSaveSeller(sellerPayload, !editingSeller);
      setSellerModalOpen(false);
    } catch (err) {
      if (err instanceof DuplicateMasterCodeError) {
        window.requestAnimationFrame(() => {
          sellerCodeInputRef.current?.focus();
          sellerCodeInputRef.current?.select();
        });
      }
    } finally {
      setSavingSeller(false);
    }
  };

  const handleQuickToggleSeller = async (seller: SellerItem, nextActive: boolean) => {
    await onSaveSeller(
      {
        ...seller,
        isActive: nextActive,
        updatedAt: new Date().toISOString(),
      },
      false
    );
    if (
      safeDeleteBlocked?.kind === 'seller' &&
      safeDeleteBlocked.seller.id === seller.id &&
      !nextActive
    ) {
      setSafeDeleteBlocked(null);
    }
  };

  const handleSafeDeleteSeller = async (seller: SellerItem) => {
    const usage = checkSellerUsage(seller, data);
    if (usage.inUse) {
      setSafeDeleteBlocked({ kind: 'seller', seller, message: usage.summary });
      toast.custom(
        (t) => (
          <div
            className={`${
              t.visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
            } transition-all duration-200 max-w-md w-full bg-[#FFFDF7] border border-[#D98A36]/50 shadow-lg rounded-2xl p-3.5 text-xs text-[#6B3E0B] pointer-events-auto`}
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#D98A36] shrink-0 mt-0.5" />
              <div className="flex-1 space-y-2">
                <div className="font-semibold text-[#111C15]">
                  Penghapusan Diblokir (Safe Delete)
                </div>
                <p className="leading-relaxed text-[#6B3E0B]">{usage.summary}</p>
                <div className="flex items-center gap-2 pt-0.5">
                  {seller.isActive && (
                    <button
                      type="button"
                      onClick={async () => {
                        toast.dismiss(t.id);
                        await handleQuickToggleSeller(seller, false);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#D98A36] hover:bg-[#B87124] text-white font-semibold transition-colors"
                    >
                      Nonaktifkan
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => toast.dismiss(t.id)}
                    className="px-2.5 py-1.5 rounded-lg text-[#627569] hover:bg-[#EEF3F0] font-medium transition-colors"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          </div>
        ),
        { duration: 7000 }
      );
      return;
    }
    setSafeDeleteBlocked(null);
    await onDeleteSeller(seller.id);
  };

  const handleSaveSettingsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsSaved(false);
    try {
      await onSaveSettings({ ...settingsForm, updatedAt: new Date().toISOString() });
      setSettingsSaved(true);
    } finally {
      setSavingSettings(false);
    }
  };

  const activeMemberCount = useMemo(
    () => data.members.filter((m) => m.status === 'active').length,
    [data.members]
  );
  const isFounderWorkspace = Boolean(isSuperAdmin || data.tenant.id === PRIMARY_TENANT_ID);
  const isUnlimitedMemberQuota =
    isFounderWorkspace || data.tenant.maxMembers === null;
  const maxMembersQuota = isUnlimitedMemberQuota
    ? Infinity
    : typeof data.tenant.maxMembers === 'number' && data.tenant.maxMembers > 0
      ? data.tenant.maxMembers
      : TENANT_PLAN_META[data.tenant.plan || 'FREE_MITRA'].defaultMaxMembers;
  const isMemberQuotaFull =
    !isUnlimitedMemberQuota && activeMemberCount >= maxMembersQuota;

  const handleSaveMemberSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!memberEmail.trim() || !memberName.trim()) return;
    if (!editingMember && isMemberQuotaFull) {
      notify.error(
        `Kuota anggota workspace Anda sudah penuh (${activeMemberCount}/${maxMembersQuota}). Hubungi Admin/Founder FARMO HUB via WhatsApp untuk menambah kuota.`
      );
      return;
    }
    const now = new Date().toISOString();
    const uid =
      editingMember?.uid ||
      memberUid.trim() ||
      `usr-${memberEmail.split('@')[0].replace(/[^a-zA-Z0-9_-]/g, '')}-${Date.now().toString(36)}`;
    const member: TenantMember = {
      uid,
      email: memberEmail.trim().toLowerCase(),
      displayName: memberName.trim(),
      role: memberRole,
      investorId: memberRole === 'investor' ? memberInvestorId : '',
      status: 'active',
      createdAt: editingMember?.createdAt || now,
      updatedAt: now,
    };
    await onSaveMember(member, !editingMember);
    setMemberModalOpen(false);
  };

  const handleImportJSON = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WorkspaceData;
      if (!parsed.settings || !Array.isArray(parsed.masterItems) || !Array.isArray(parsed.transactions)) {
        const msg = 'Format file JSON tidak valid. Pastikan berasal dari ekspor backup FamoHUB.';
        setBackupMessage(msg);
        notify.error(msg);
        return;
      }
      await onRestoreJSON(parsed);
      setBackupMessage('Backup JSON berhasil dipulihkan ke workspace ini.');
    } catch {
      const msg = 'Gagal membaca file JSON. Periksa struktur file Anda.';
      setBackupMessage(msg);
      notify.error(msg);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const renderMetaSummary = (item: MasterItem) => {
    switch (item.kind) {
      case 'cycle':
        return `${formatInteger(Number(item.meta.baglogCount || 0))} baglog · Target ${item.meta.targetGramPerBaglog || 420} gr/bgl`;
      case 'investor':
        return `${formatInteger(Number(item.meta.baglogCount || 0))} baglog · Modal ${formatIDR(Number(item.meta.agreedCapital || 0))}`;
      case 'worker':
        return `${item.meta.wageScheme || 'Harian'} · ${formatIDR(Number(item.meta.rate || 0))}`;
      case 'asset':
        return `Umur ekonomis ${item.meta.usefulLifeMonths || 36} bulan`;
      case 'product':
        return `${resolveUnitSymbol(
          data.units || [],
          typeof item.meta.satuanId === 'string' ? item.meta.satuanId : undefined,
          String(item.meta.unit || kgUnitSymbol)
        )} · ${formatIDR(Number(item.meta.defaultPrice || 0))}`;
      case 'salesType':
        return `${formatIDR(Number(item.meta.defaultPrice || 0))}/${kgUnitSymbol} · ${item.meta.revenueGroup || 'Omzet Tiramo'}`;
      case 'category':
        return `Kode ${item.meta.txCode || '-'} · ${item.meta.opexGroup || item.meta.revenueType || '-'}`;
      case 'paymentMethod':
        return `${item.meta.channelType || 'Pembayaran'}${item.meta.description ? ` · ${item.meta.description}` : ''}`;
      case 'paymentStatus':
        return `${item.meta.stateGroup || 'Status'}${item.meta.description ? ` · ${item.meta.description}` : ''}`;
      case 'owner':
        return `${item.meta.roleTitle || 'Pemilik'}${item.meta.phone ? ` · WA ${item.meta.phone}` : ''}`;
      case 'txType':
        return `${item.meta.flow === 'in' ? 'Kas Masuk' : item.meta.flow === 'out' ? 'Kas Keluar' : 'Penyesuaian'}${item.meta.description ? ` · ${item.meta.description}` : ''}`;
      case 'coa':
        return `${item.meta.accountType || '-'} · Saldo normal ${item.meta.normalBalance || '-'}`;
      case 'accountMapping':
        return `Debit ${item.meta.debitCode || '-'} / Kredit ${item.meta.creditCode || '-'}`;
      case 'customer': {
        const param = String(item.meta.parameter || item.meta.channel || '').trim();
        const detail = String(item.meta.detail || item.meta.description || '').trim();
        const city = String(item.meta.city || '').trim();
        const phone = String(item.meta.phone || '').trim();
        const parts = [param || 'Pelanggan', detail, city, phone ? `WA ${phone}` : ''].filter(Boolean);
        return parts.join(' · ') || '-';
      }
      case 'vendor': {
        const param = String(item.meta.parameter || item.meta.specialty || '').trim();
        const detail = String(item.meta.detail || item.meta.description || '').trim();
        const phone = String(item.meta.phone || '').trim();
        const parts = [param || 'Umum', detail, phone ? `WA ${phone}` : ''].filter(Boolean);
        return parts.join(' · ') || '-';
      }
      default:
        return String(item.meta.parameter || item.meta.specialty || item.meta.channel || item.meta.detail || item.meta.description || '-');
    }
  };

  return (
    <div className="space-y-5">

      {safeDeleteBlocked && (
        <div className="p-4 rounded-2xl bg-[#D98A36]/12 border border-[#D98A36]/35 flex flex-wrap items-center justify-between gap-3 text-xs text-[#8A4F10]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{safeDeleteBlocked.message}</span>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            {safeDeleteBlocked.kind === 'master' && safeDeleteBlocked.item.active && (
              <button
                type="button"
                onClick={() => handleQuickToggleActive(safeDeleteBlocked.item, false)}
                className="px-3 py-1.5 rounded-lg bg-[#D98A36] hover:bg-[#B87124] text-white font-semibold transition-colors"
              >
                Nonaktifkan
              </button>
            )}
            {safeDeleteBlocked.kind === 'unit' && safeDeleteBlocked.unit.isActive && (
              <button
                type="button"
                onClick={() => handleQuickToggleUnit(safeDeleteBlocked.unit, false)}
                className="px-3 py-1.5 rounded-lg bg-[#D98A36] hover:bg-[#B87124] text-white font-semibold transition-colors"
              >
                Nonaktifkan
              </button>
            )}
            {safeDeleteBlocked.kind === 'seller' && safeDeleteBlocked.seller.isActive && (
              <button
                type="button"
                onClick={() => handleQuickToggleSeller(safeDeleteBlocked.seller, false)}
                className="px-3 py-1.5 rounded-lg bg-[#D98A36] hover:bg-[#B87124] text-white font-semibold transition-colors"
              >
                Nonaktifkan
              </button>
            )}
            <button
              type="button"
              onClick={() => setSafeDeleteBlocked(null)}
              className="font-semibold hover:underline"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* PENJUAL (SELLERS) MASTER TABLE — TERPISAH DARI DATA PEKERJA */}
      {tab === 'seller' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8E5] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111C15]">Daftar Penjual</h2>
                <p className="text-xs text-[#627569] tabular-nums">
                  {displayedSellers.length} penjual tampil · {activeSellers.length} aktif · Khusus sales / petugas transaksi (terpisah dari Data Pekerja)
                </p>
              </div>
              <RippleButton
                type="button"
                onClick={openCreateSellerModal}
                className="px-4 py-2 text-xs"
              >
                <Plus className="w-4 h-4" />
                Tambah Penjual
              </RippleButton>
            </div>
            <CompactFilterToolbar
              search={sellerSearch}
              onSearchChange={setSellerSearch}
              searchPlaceholder="Cari kode, nama penjual, peran, WA..."
              sortOptions={MASTER_COMPACT_SORT_OPTIONS}
              sortValue={sellerSortBy}
              defaultSortValue="code_asc"
              onSortChange={setSellerSortBy}
              filters={[
                {
                  key: 'status',
                  label: 'Status Aktif',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Status' },
                    { value: 'ACTIVE', label: 'Aktif' },
                    { value: 'INACTIVE', label: 'Nonaktif' },
                  ],
                },
              ]}
              values={{ status: sellerStatusFilter }}
              onApplyFilters={(next) => setSellerStatusFilter(next.status || 'ALL')}
              onResetFilters={() => {
                setSellerSearch('');
                setSellerStatusFilter('ALL');
                setSellerSortBy('code_asc');
              }}
              resultCount={displayedSellers.length}
              totalCount={(data.sellers || []).length}
              countLabel="penjual"
              rightSlot={
                <ExcelToolbarMenu
                  importSchema={sellersImportSchema}
                  allowImport={true}
                  onExportFiltered={() =>
                    exportDatasetToExcel(
                      'Master_Penjual',
                      'Penjual',
                      displayedSellers.map((s) => ({
                        Kode: s.code,
                        'Nama Penjual': s.name,
                        Peran: s.roleLabel || 'Sales Lapangan',
                        'Nomor WhatsApp': s.phone || '-',
                        Status: s.isActive ? 'Aktif' : 'Nonaktif',
                      }))
                    )
                  }
                  filteredCount={displayedSellers.length}
                  totalCount={(data.sellers || []).length}
                  onPrint={() =>
                    openPrintPreview({
                      title: 'Daftar Master Data Penjual',
                      subtitle: `${displayedSellers.length} penjual terdaftar (${activeSellers.length} aktif)`,
                      periodLabel: 'Master Data Aktif',
                      paperSize: 'A4',
                      orientation: 'portrait',
                      mode: 'table',
                      columns: [
                        { key: 'code', label: 'Kode', width: '16%' },
                        { key: 'name', label: 'Nama Penjual', width: '32%' },
                        { key: 'role', label: 'Peran', width: '22%' },
                        { key: 'phone', label: 'No. WhatsApp', width: '18%' },
                        { key: 'status', label: 'Status', width: '12%' },
                      ],
                      rows: displayedSellers.map((s) => ({
                        code: s.code,
                        name: s.name,
                        role: s.roleLabel || 'Sales Lapangan',
                        phone: s.phone || '—',
                        status: s.isActive ? 'Aktif' : 'Nonaktif',
                      })),
                      signatures: {
                        leftTitle: 'Dibuat Oleh',
                        leftName: userName,
                        rightTitle: 'Disetujui Oleh',
                      },
                    })
                  }
                />
              }
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                <tr>
                  <th className="px-4 py-3">Kode</th>
                  <th className="px-4 py-3">Nama Penjual</th>
                  <th className="px-4 py-3">Peran</th>
                  <th className="px-4 py-3">Nomor WhatsApp</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5]">
                {displayedSellers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-xs text-[#627569]">
                      Belum ada penjual terdaftar. Klik <strong>Tambah Penjual</strong> untuk menambahkan data baru.
                    </td>
                  </tr>
                ) : (
                  displayedSellers.map((seller) => (
                    <tr key={seller.id} className="hover:bg-[#F9FBFA]">
                      <td className="px-4 py-3 font-mono tabular-nums text-xs font-bold text-[#0B5D2A]">
                        {seller.code}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#111C15]">{seller.name}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#EDF3EF] text-[#0B3D2C] font-semibold text-xs">
                          {seller.roleLabel || 'Sales Lapangan'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-xs text-[#54675B]">
                        {seller.phone || '—'}
                      </td>
                      <td className="px-4 py-3">
                        <CheckToggle
                          checked={seller.isActive}
                          onChange={(next) => handleQuickToggleSeller(seller, next)}
                          label={seller.isActive ? 'Aktif' : 'Nonaktif'}
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <RowActionMenu
                          itemLabel={`${seller.code} — ${seller.name}`}
                          isActive={seller.isActive}
                          onEdit={() => openEditSellerModal(seller)}
                          onToggleActive={() => handleQuickToggleSeller(seller, !seller.isActive)}
                          onDelete={() => handleSafeDeleteSeller(seller)}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SATUAN (UNITS) MASTER TABLE */}
      {tab === 'unit' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8E5] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111C15]">Daftar Satuan</h2>
                <p className="text-xs text-[#627569] tabular-nums">
                  {displayedUnits.length} satuan tampil · {activeUnits.length} aktif · Tersinkronisasi otomatis ke seluruh modul
                </p>
              </div>
              <RippleButton
                type="button"
                onClick={openCreateUnitModal}
                className="px-4 py-2 text-xs"
              >
                <Plus className="w-4 h-4" />
                Tambah Satuan
              </RippleButton>
            </div>
            <CompactFilterToolbar
              search={unitSearch}
              onSearchChange={setUnitSearch}
              searchPlaceholder="Cari kode, nama satuan, simbol, kategori..."
              sortOptions={MASTER_COMPACT_SORT_OPTIONS}
              sortValue={unitSortBy}
              defaultSortValue="code_asc"
              onSortChange={setUnitSortBy}
              filters={[
                {
                  key: 'category',
                  label: 'Kategori Satuan',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Kategori' },
                    ...UNIT_CATEGORY_OPTIONS.map((c) => ({ value: c.value, label: c.label })),
                  ],
                },
                {
                  key: 'status',
                  label: 'Status Aktif',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Status' },
                    { value: 'ACTIVE', label: 'Aktif' },
                    { value: 'INACTIVE', label: 'Nonaktif' },
                  ],
                },
              ]}
              values={{ category: unitCategoryFilter, status: unitStatusFilter }}
              onApplyFilters={(next) => {
                setUnitCategoryFilter(next.category || 'ALL');
                setUnitStatusFilter(next.status || 'ALL');
              }}
              onResetFilters={() => {
                setUnitSearch('');
                setUnitCategoryFilter('ALL');
                setUnitStatusFilter('ALL');
                setUnitSortBy('code_asc');
              }}
              resultCount={displayedUnits.length}
              totalCount={(data.units || []).length}
              countLabel="satuan"
              rightSlot={
                <ExcelToolbarMenu
                  importSchema={unitsImportSchema}
                  allowImport={true}
                  onExportFiltered={() =>
                    exportDatasetToExcel(
                      'Master_Satuan',
                      'Satuan',
                      displayedUnits.map((u) => ({
                        Kode: u.code,
                        'Nama Satuan': u.name,
                        Simbol: u.symbol,
                        Kategori: u.category || 'Lainnya',
                        Status: u.isActive ? 'Aktif' : 'Nonaktif',
                      }))
                    )
                  }
                  filteredCount={displayedUnits.length}
                  totalCount={(data.units || []).length}
                  onPrint={() =>
                    openPrintPreview({
                      title: 'Daftar Master Data Satuan',
                      subtitle: `${displayedUnits.length} satuan terdaftar (${activeUnits.length} aktif)`,
                      periodLabel: 'Master Data Aktif',
                      paperSize: 'A4',
                      orientation: 'portrait',
                      mode: 'table',
                      columns: [
                        { key: 'code', label: 'Kode', width: '16%' },
                        { key: 'name', label: 'Nama Satuan', width: '32%' },
                        { key: 'symbol', label: 'Simbol', width: '18%' },
                        { key: 'cat', label: 'Kategori', width: '20%' },
                        { key: 'status', label: 'Status', width: '14%' },
                      ],
                      rows: displayedUnits.map((u) => ({
                        code: u.code,
                        name: u.name,
                        symbol: u.symbol,
                        cat: u.category || 'Lainnya',
                        status: u.isActive ? 'Aktif' : 'Nonaktif',
                      })),
                      signatures: {
                        leftTitle: 'Dibuat Oleh',
                        leftName: userName,
                        rightTitle: 'Disetujui Oleh',
                      },
                    })
                  }
                />
              }
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                <tr>
                  <th className="px-4 py-3">Kode</th>
                  <th className="px-4 py-3">Nama Satuan</th>
                  <th className="px-4 py-3">Simbol / Singkatan</th>
                  <th className="px-4 py-3">Kategori</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5]">
                {displayedUnits.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-xs text-[#627569]">
                      Belum ada satuan terdaftar. Klik <strong>Tambah Satuan</strong> untuk membuat data baru.
                    </td>
                  </tr>
                ) : (
                  displayedUnits.map((unit) => (
                    <tr key={unit.id} className="hover:bg-[#F9FBFA]">
                      <td className="px-4 py-3 font-mono tabular-nums text-xs font-bold text-[#0B5D2A]">
                        {unit.code}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#111C15]">{unit.name}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[#EDF3EF] text-[#0B3D2C] font-semibold text-xs tabular-nums">
                          {unit.symbol}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#54675B]">
                        {unit.category || 'Lainnya'}
                      </td>
                      <td className="px-4 py-3">
                        <CheckToggle
                          checked={unit.isActive}
                          onChange={(next) => handleQuickToggleUnit(unit, next)}
                          label={unit.isActive ? 'Aktif' : 'Nonaktif'}
                        />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <RowActionMenu
                          itemLabel={`${unit.code} — ${unit.name} (${unit.symbol})`}
                          isActive={unit.isActive}
                          onEdit={() => openEditUnitModal(unit)}
                          onToggleActive={() => handleQuickToggleUnit(unit, !unit.isActive)}
                          onDelete={() => handleSafeDeleteUnit(unit)}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MASTER DATA ENTITY TABLE */}
      {isMasterTab && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8E5] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111C15]">
                  Daftar {MASTER_TABS.find((t) => t.key === tab)?.label}
                </h2>
                <p className="text-xs text-[#627569] tabular-nums">
                  {displayedMasterItems.length} dari {currentItems.length} entitas terdaftar
                </p>
              </div>
              <RippleButton
                type="button"
                onClick={openCreateModal}
                className="px-4 py-2 text-xs"
              >
                <Plus className="w-4 h-4" />
                Tambah Baru
              </RippleButton>
            </div>
            <CompactFilterToolbar
              search={masterSearch}
              onSearchChange={setMasterSearch}
              searchPlaceholder={`Cari kode, nama ${currentMasterTabLabel.toLowerCase()}, detail...`}
              sortOptions={MASTER_COMPACT_SORT_OPTIONS}
              sortValue={masterSortBy}
              defaultSortValue="code_asc"
              onSortChange={setMasterSortBy}
              filters={[
                {
                  key: 'status',
                  label: 'Status Aktif',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Status' },
                    { value: 'ACTIVE', label: 'Aktif' },
                    { value: 'INACTIVE', label: 'Nonaktif' },
                  ],
                },
              ]}
              values={{ status: masterStatusFilter }}
              onApplyFilters={(next) => setMasterStatusFilter(next.status || 'ALL')}
              onResetFilters={() => {
                setMasterSearch('');
                setMasterStatusFilter('ALL');
                setMasterSortBy('code_asc');
              }}
              resultCount={displayedMasterItems.length}
              totalCount={currentItems.length}
              countLabel="entitas"
              rightSlot={
                <ExcelToolbarMenu
                  importSchema={currentMasterImportSchema}
                  allowImport={true}
                  onExportFiltered={() =>
                    exportDatasetToExcel(
                      `Master_${currentMasterTabLabel.replace(/[^a-zA-Z0-9]+/g, '_')}`,
                      currentMasterTabLabel,
                      displayedMasterItems.map((item) => ({
                        Kode: item.code,
                        Nama: item.name,
                        'Parameter & Detail': renderMetaSummary(item),
                        Status: item.active ? 'Aktif' : 'Nonaktif',
                      }))
                    )
                  }
                  filteredCount={displayedMasterItems.length}
                  totalCount={currentItems.length}
                  onPrint={() =>
                    openPrintPreview({
                      title: `Daftar Master Data — ${currentMasterTabLabel}`,
                      subtitle: `${displayedMasterItems.length} entitas terdaftar`,
                      periodLabel: 'Master Data Aktif',
                      paperSize: 'A4',
                      orientation: 'portrait',
                      mode: 'table',
                      columns: [
                        { key: 'code', label: 'Kode', width: '16%' },
                        { key: 'name', label: 'Nama Entitas', width: '32%' },
                        { key: 'meta', label: 'Parameter & Detail', width: '38%' },
                        { key: 'status', label: 'Status', width: '14%' },
                      ],
                      rows: displayedMasterItems.map((item) => ({
                        code: item.code,
                        name: item.name,
                        meta: renderMetaSummary(item),
                        status: item.active ? 'Aktif' : 'Nonaktif',
                      })),
                      signatures: {
                        leftTitle: 'Dibuat Oleh',
                        leftName: userName,
                        rightTitle: 'Disetujui Oleh',
                      },
                    })
                  }
                />
              }
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                <tr>
                  <th className="px-4 py-3">Kode</th>
                  <th className="px-4 py-3">Nama</th>
                  <th className="px-4 py-3">Parameter & Detail</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5]">
                {displayedMasterItems.map((item) => (
                  <tr key={item.id} className="hover:bg-[#F9FBFA]">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#0B5D2A]">
                      {item.code}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#111C15]">{item.name}</td>
                    <td className="px-4 py-3 text-xs text-[#54675B]">{renderMetaSummary(item)}</td>
                    <td className="px-4 py-3">
                      <CheckToggle
                        checked={item.active}
                        onChange={(next) => handleQuickToggleActive(item, next)}
                        label={item.active ? 'Aktif' : 'Nonaktif'}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <RowActionMenu
                        itemLabel={`${item.code} — ${item.name}`}
                        isActive={item.active}
                        onEdit={() => openEditModal(item)}
                        onToggleActive={() => handleQuickToggleActive(item, !item.active)}
                        onDelete={() => handleSafeDelete(item)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PARAMETER SISTEM */}
      {tab === 'settings' && (
        <form
          onSubmit={handleSaveSettingsSubmit}
          className="bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#111C15]">Parameter Operasional & Bagi Hasil</h2>
            {settingsSaved && (
              <span className="text-xs font-semibold text-[#0B5D2A]">Perubahan tersimpan.</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Suhu Ideal Min (°C)</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={settingsForm.tempMin}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, tempMin: parseLocalizedDecimal(e.target.value, 0) })
                }
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Suhu Ideal Max (°C)</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={settingsForm.tempMax}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, tempMax: parseLocalizedDecimal(e.target.value, 0) })
                }
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">RH Ideal Min (%)</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={settingsForm.rhMin}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, rhMin: parseLocalizedDecimal(e.target.value, 0) })
                }
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">RH Ideal Max (%)</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={settingsForm.rhMax}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, rhMax: parseLocalizedDecimal(e.target.value, 0) })
                }
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Zakat Laba (%)</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={settingsForm.zakatRate}
                onChange={(e) =>
                  setSettingsForm({ ...settingsForm, zakatRate: parseLocalizedDecimal(e.target.value, 0) })
                }
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Porsi Pemodal (%)</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={settingsForm.investorShareRate}
                onChange={(e) => {
                  const inv = parseLocalizedDecimal(e.target.value, 0);
                  setSettingsForm({
                    ...settingsForm,
                    investorShareRate: inv,
                    managerShareRate: Math.max(0, 100 - inv),
                  });
                }}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Porsi Pengelola (%)</label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={settingsForm.managerShareRate}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    managerShareRate: parseLocalizedDecimal(e.target.value, 0),
                  })
                }
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Nomor WA Admin (628xxx)</label>
              <input
                type="text"
                value={settingsForm.adminWa}
                onChange={(e) => setSettingsForm({ ...settingsForm, adminWa: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Kode Prefix Invoice</label>
              <input
                type="text"
                value={settingsForm.invoicePrefix}
                onChange={(e) => setSettingsForm({ ...settingsForm, invoicePrefix: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Alamat Farm (Header PDF)</label>
              <input
                type="text"
                value={settingsForm.farmAddress}
                onChange={(e) => setSettingsForm({ ...settingsForm, farmAddress: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Rekening Bank (Footer Invoice)</label>
              <input
                type="text"
                value={settingsForm.bankAccount}
                onChange={(e) => setSettingsForm({ ...settingsForm, bankAccount: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
              />
            </div>
          </div>

          {/* Tautan Folder Google Drive Workspace */}
          <div className="pt-4 border-t border-[#E2E8E5] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#111C15] inline-flex items-center gap-1.5">
                  <FolderOpen className="w-4 h-4 text-[#0B5D2A]" />
                  Folder Google Drive Workspace (Lampiran Bukti &amp; Foto Kumbung)
                </h3>
                <p className="text-xs text-[#627569]">
                  Semua foto bukti transfer &amp; dokumentasi kontaminasi akan diunggah ke folder Drive milik farm Anda (0 byte di kuota Firestore Spark).
                </p>
              </div>
              {settingsForm.driveFolderUrl && (
                <a
                  href={settingsForm.driveFolderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B5D2A] hover:underline"
                >
                  Buka Folder Drive
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
            <input
              type="url"
              value={settingsForm.driveFolderUrl || ''}
              onChange={(e) => setSettingsForm({ ...settingsForm, driveFolderUrl: e.target.value })}
              placeholder="https://drive.google.com/drive/folders/..."
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
            />
          </div>

          {/* Template Pesan WhatsApp Otomatis (Smart WA Templates) */}
          <div className="pt-4 border-t border-[#E2E8E5] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#111C15] inline-flex items-center gap-1.5">
                  <MessageCircle className="w-4 h-4 text-[#0B5D2A]" />
                  Template Pesan WhatsApp Otomatis
                </h3>
                <p className="text-xs text-[#627569]">
                  Sesuaikan 3 template pesan WA (Tagih Piutang, Slip Upah Pekerja, dan Laporan Ringkas Investor). Variabel di dalam {'{{...}}'} akan terisi otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setSettingsForm({
                    ...settingsForm,
                    waTemplates: { ...DEFAULT_WA_TEMPLATES },
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DCE5E0] bg-[#F6F8F7] hover:bg-[#EDF3EF] text-xs font-semibold text-[#365246]"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Default
              </button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#365246]">
                  1. Tagih Piutang / Invoice
                </label>
                <textarea
                  rows={7}
                  value={settingsForm.waTemplates?.invoiceReminder ?? DEFAULT_WA_TEMPLATES.invoiceReminder}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      waTemplates: {
                        ...DEFAULT_WA_TEMPLATES,
                        ...(settingsForm.waTemplates || {}),
                        invoiceReminder: e.target.value,
                      },
                    })
                  }
                  className="w-full px-3 py-2 text-xs leading-relaxed border border-[#E2E8E5] rounded-xl font-sans"
                />
                <p className="text-[10px] text-[#627569] font-mono">
                  {'{{nama_pelanggan}}, {{no_invoice}}, {{periode}}, {{total_tagihan}}, {{sisa_tagihan}}, {{rekening_bank}}, {{nama_farm}}'}
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#365246]">
                  2. Slip Upah Pekerja
                </label>
                <textarea
                  rows={7}
                  value={settingsForm.waTemplates?.workerPayroll ?? DEFAULT_WA_TEMPLATES.workerPayroll}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      waTemplates: {
                        ...DEFAULT_WA_TEMPLATES,
                        ...(settingsForm.waTemplates || {}),
                        workerPayroll: e.target.value,
                      },
                    })
                  }
                  className="w-full px-3 py-2 text-xs leading-relaxed border border-[#E2E8E5] rounded-xl font-sans"
                />
                <p className="text-[10px] text-[#627569] font-mono">
                  {'{{nama_pekerja}}, {{periode}}, {{volume}}, {{skema_upah}}, {{total_upah}}, {{sudah_dibayar}}, {{sisa_upah}}, {{nama_farm}}'}
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#365246]">
                  3. Laporan Ringkas Investor
                </label>
                <textarea
                  rows={7}
                  value={settingsForm.waTemplates?.investorSummary ?? DEFAULT_WA_TEMPLATES.investorSummary}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      waTemplates: {
                        ...DEFAULT_WA_TEMPLATES,
                        ...(settingsForm.waTemplates || {}),
                        investorSummary: e.target.value,
                      },
                    })
                  }
                  className="w-full px-3 py-2 text-xs leading-relaxed border border-[#E2E8E5] rounded-xl font-sans"
                />
                <p className="text-[10px] text-[#627569] font-mono">
                  {'{{nama_farm}}, {{periode}}, {{total_panen_kg}}, {{suhu_avg}}, {{rh_avg}}, {{total_omset}}, {{laba_bersih}}, {{status_kumbung}}'}
                </p>
              </div>
            </div>
          </div>

          {/* Optional Operational Modules Switches */}
          <div className="pt-4 border-t border-[#E2E8E5] space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[#111C15]">
                Modul Operasional Opsional (Hulu–Hilir)
              </h3>
              <p className="text-xs text-[#627569]">
                Aktifkan atau sembunyikan sub-modul tambahan di halaman Operasional & Budidaya sesuai kebutuhan farm Anda.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-2xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <CheckToggle
                  checked={Boolean(settingsForm.optionalModules?.baglogProduction)}
                  onChange={(val) =>
                    setSettingsForm({
                      ...settingsForm,
                      optionalModules: {
                        baglogProduction: val,
                        processedProducts: Boolean(settingsForm.optionalModules?.processedProducts),
                        inventoryMaintenance: Boolean(settingsForm.optionalModules?.inventoryMaintenance),
                      },
                    })
                  }
                  label="Produksi Baglog Mandiri"
                  description="Resep media, HPP/baglog, pipeline Press → Kumbung"
                />
              </div>
              <div className="p-3.5 rounded-2xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <CheckToggle
                  checked={Boolean(settingsForm.optionalModules?.processedProducts)}
                  onChange={(val) =>
                    setSettingsForm({
                      ...settingsForm,
                      optionalModules: {
                        baglogProduction: Boolean(settingsForm.optionalModules?.baglogProduction),
                        processedProducts: val,
                        inventoryMaintenance: Boolean(settingsForm.optionalModules?.inventoryMaintenance),
                      },
                    })
                  }
                  label="Produk Olahan Turunan"
                  description="Konversi jamur segar/BS → krispi, kaldu, kering & expiry"
                />
              </div>
              <div className="p-3.5 rounded-2xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <CheckToggle
                  checked={Boolean(settingsForm.optionalModules?.inventoryMaintenance)}
                  onChange={(val) =>
                    setSettingsForm({
                      ...settingsForm,
                      optionalModules: {
                        baglogProduction: Boolean(settingsForm.optionalModules?.baglogProduction),
                        processedProducts: Boolean(settingsForm.optionalModules?.processedProducts),
                        inventoryMaintenance: val,
                      },
                    })
                  }
                  label="Inventaris & Maintenance"
                  description="Stok bahan habis pakai, alert menipis & jadwal servis"
                />
              </div>
            </div>
          </div>

          <RippleButton
            type="submit"
            disabled={savingSettings}
            className="px-5 py-2.5 text-sm"
          >
            <Save className="w-4 h-4" />
            {savingSettings ? 'Menyimpan...' : 'Simpan Parameter Sistem'}
          </RippleButton>
        </form>
      )}

      {/* ANGGOTA TIM (RBAC) */}
      {tab === 'members' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8E5] flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#111C15]">Kelola Anggota & Peran RBAC</h2>
                {isFounderWorkspace ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-lg border bg-[#EFF8F2] border-[#BFE2CC] text-[#0B5D2A] tabular-nums">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Unlimited Anggota (Founder)
                  </span>
                ) : isUnlimitedMemberQuota ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-lg border bg-[#EFF8F2] border-[#BFE2CC] text-[#0B5D2A] tabular-nums">
                    Terpakai {activeMemberCount} anggota · Unlimited
                  </span>
                ) : (
                  <span
                    className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg border tabular-nums ${
                      isMemberQuotaFull
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : 'bg-[#EFF8F2] border-[#BFE2CC] text-[#0B5D2A]'
                    }`}
                  >
                    Terpakai {activeMemberCount} dari {maxMembersQuota} anggota
                  </span>
                )}
              </div>
              <p className="text-xs text-[#627569]">
                Hubungkan peran Investor dengan ID Pemodal agar data profit sharing terisolasi per pemodal.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isMemberQuotaFull ? (
                <a
                  href={buildUpgradeQuotaWaLink({
                    farmName: data.tenant.farmName,
                    tenantId: data.tenant.id,
                    currentMembers: activeMemberCount,
                    maxMembers: Number(maxMembersQuota),
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FEF6EC] hover:bg-[#FDEBD3] border border-[#F0C88F] text-[#A86217] text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  Minta Tambah Kuota via WA
                </a>
              ) : (
                <RippleButton
                  type="button"
                  onClick={() => {
                    setEditingMember(null);
                    setMemberUid('');
                    setMemberEmail('');
                    setMemberName('');
                    setMemberRole('pengelola');
                    setMemberInvestorId('');
                    setMemberModalOpen(true);
                  }}
                  className="px-4 py-2 text-xs"
                >
                  <UserPlus className="w-4 h-4" />
                  Tambah Anggota
                </RippleButton>
              )}
            </div>
          </div>
          <div className="px-5 py-3 border-b border-[#E2E8E5]">
            <CompactFilterToolbar
              search={memberSearch}
              onSearchChange={setMemberSearch}
              searchPlaceholder="Cari nama anggota, email, peran..."
              sortOptions={MEMBER_COMPACT_SORT_OPTIONS}
              sortValue={memberSortBy}
              defaultSortValue="name_asc"
              onSortChange={setMemberSortBy}
              filters={[
                {
                  key: 'role',
                  label: 'Peran RBAC',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Peran' },
                    { value: 'management', label: 'Manajemen' },
                    { value: 'pengelola', label: 'Pengelola' },
                    { value: 'investor', label: 'Investor' },
                  ],
                },
                {
                  key: 'status',
                  label: 'Status Anggota',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Status' },
                    { value: 'ACTIVE', label: 'Aktif' },
                    { value: 'INACTIVE', label: 'Nonaktif' },
                  ],
                },
              ]}
              values={{ role: memberRoleFilter, status: memberStatusFilter }}
              onApplyFilters={(next) => {
                setMemberRoleFilter(next.role || 'ALL');
                setMemberStatusFilter(next.status || 'ALL');
              }}
              onResetFilters={() => {
                setMemberSearch('');
                setMemberRoleFilter('ALL');
                setMemberStatusFilter('ALL');
                setMemberSortBy('name_asc');
              }}
              resultCount={displayedMembers.length}
              totalCount={(data.members || []).length}
              countLabel="anggota"
              rightSlot={
                <ExcelToolbarMenu
                  onExportFiltered={() =>
                    exportDatasetToExcel(
                      'Anggota_Tim_RBAC',
                      'Anggota_Tim',
                      displayedMembers.map((m) => ({
                        Nama: m.displayName,
                        Email: m.email,
                        'Peran RBAC': m.role,
                        'Tautan Pemodal': m.investorId
                          ? investors.find((i) => i.id === m.investorId)?.name || m.investorId
                          : '-',
                        Status: m.status === 'active' ? 'Aktif' : 'Nonaktif',
                      }))
                    )
                  }
                  filteredCount={displayedMembers.length}
                  totalCount={(data.members || []).length}
                  onPrint={() =>
                    openPrintPreview({
                      title: 'Daftar Anggota Tim & Akses RBAC',
                      subtitle: `${displayedMembers.length} pengguna terdaftar`,
                      periodLabel: 'Master Data Anggota Tim',
                      paperSize: 'A4',
                      orientation: 'portrait',
                      mode: 'table',
                      columns: [
                        { key: 'name', label: 'Nama Lengkap' },
                        { key: 'email', label: 'Email' },
                        { key: 'role', label: 'Peran RBAC' },
                        { key: 'inv', label: 'Tautan Pemodal' },
                        { key: 'status', label: 'Status' },
                      ],
                      rows: displayedMembers.map((m) => ({
                        name: m.displayName,
                        email: m.email,
                        role: m.role,
                        inv: m.investorId
                          ? investors.find((i) => i.id === m.investorId)?.name || m.investorId
                          : '-',
                        status: m.status === 'active' ? 'Aktif' : 'Nonaktif',
                      })),
                    })
                  }
                />
              }
            />
          </div>
          {isMemberQuotaFull && (
            <div className="px-5 py-3 bg-[#FEF6EC] border-b border-[#F0C88F] flex flex-wrap items-center justify-between gap-2 text-xs text-[#A86217]">
              <span>
                Kuota anggota workspace Anda sudah penuh ({activeMemberCount}/{maxMembersQuota}). Hubungi Admin/Founder FARMO HUB via WhatsApp untuk menambah kuota.
              </span>
              <a
                href={buildUpgradeQuotaWaLink({
                  farmName: data.tenant.farmName,
                  tenantId: data.tenant.id,
                  currentMembers: activeMemberCount,
                  maxMembers: Number(maxMembersQuota),
                })}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                Minta Tambah Kuota via WA
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                <tr>
                  <th className="px-4 py-3">Nama & Email</th>
                  <th className="px-4 py-3">Peran RBAC</th>
                  <th className="px-4 py-3">Tautan Pemodal</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5]">
                {displayedMembers.map((m) => (
                  <tr key={m.uid} className="hover:bg-[#F9FBFA]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#111C15]">
                        {m.displayName}
                        {m.status !== 'active' && (
                          <span className="ml-2 text-[10px] font-semibold text-[#A86217]">
                            (Nonaktif)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#627569]">{m.email}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold text-xs text-[#0B5D2A] capitalize">
                      {m.role}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#54675B]">
                      {m.investorId
                        ? investors.find((i) => i.id === m.investorId)?.name || m.investorId
                        : '-'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <RowActionMenu
                        itemLabel={`${m.displayName} (${m.email})`}
                        isActive={m.status === 'active'}
                        canEdit={true}
                        canToggleActive={m.uid !== data.tenant.ownerUid}
                        canDelete={m.uid !== data.tenant.ownerUid}
                        onEdit={() => {
                          setEditingMember(m);
                          setMemberUid(m.uid);
                          setMemberEmail(m.email);
                          setMemberName(m.displayName);
                          setMemberRole(m.role);
                          setMemberInvestorId(m.investorId);
                          setMemberModalOpen(true);
                        }}
                        onToggleActive={
                          m.uid !== data.tenant.ownerUid
                            ? () => {
                                const nextStatus = m.status === 'active' ? 'inactive' : 'active';
                                if (nextStatus === 'active' && isMemberQuotaFull) {
                                  notify.error(
                                    `Kuota anggota workspace Anda sudah penuh (${activeMemberCount}/${maxMembersQuota}). Hubungi Admin/Founder FARMO HUB via WhatsApp untuk menambah kuota.`
                                  );
                                  return;
                                }
                                void onSaveMember(
                                  {
                                    ...m,
                                    status: nextStatus,
                                    updatedAt: new Date().toISOString(),
                                  },
                                  false
                                );
                              }
                            : undefined
                        }
                        onDelete={
                          m.uid !== data.tenant.ownerUid ? () => onDeleteMember(m.uid) : undefined
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* AUDIT TRAIL */}
      {tab === 'audit' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8E5] space-y-3">
            <div>
              <h2 className="text-base font-bold text-[#111C15] inline-flex items-center gap-2">
                <History className="w-4 h-4 text-[#0B5D2A]" />
                Audit Trail & Log Aktivitas Workspace
              </h2>
              <p className="text-xs text-[#627569]">
                Catatan kronologis perubahan transaksi, master data, parameter sistem, dan arsip siklus (immutable)
              </p>
            </div>
            <CompactFilterToolbar
              search={auditSearch}
              onSearchChange={setAuditSearch}
              searchPlaceholder="Cari aksi, entitas, ringkasan, aktor..."
              sortOptions={AUDIT_COMPACT_SORT_OPTIONS}
              sortValue={auditSortBy}
              defaultSortValue="time_desc"
              onSortChange={setAuditSortBy}
              filters={[
                {
                  key: 'action',
                  label: 'Jenis Aksi',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: `Semua Aksi (${data.auditLogs?.length || 0})` },
                    { value: 'CREATE', label: 'CREATE' },
                    { value: 'UPDATE', label: 'UPDATE' },
                    { value: 'DELETE', label: 'DELETE' },
                    { value: 'SETTINGS', label: 'SETTINGS' },
                    { value: 'ARCHIVE', label: 'ARCHIVE' },
                  ],
                },
                {
                  key: 'entityType',
                  label: 'Tipe Entitas',
                  type: 'select',
                  defaultValue: 'ALL',
                  options: [
                    { value: 'ALL', label: 'Semua Entitas' },
                    ...auditEntityOptions.map((et) => ({ value: et, label: et })),
                  ],
                },
              ]}
              values={{ action: auditFilter, entityType: auditEntityFilter }}
              onApplyFilters={(next) => {
                setAuditFilter((next.action || 'ALL') as 'ALL' | AuditAction);
                setAuditEntityFilter(next.entityType || 'ALL');
              }}
              onResetFilters={() => {
                setAuditSearch('');
                setAuditFilter('ALL');
                setAuditEntityFilter('ALL');
                setAuditDateFrom('');
                setAuditDateTo('');
                setAuditSortBy('time_desc');
              }}
              showDateRange
              dateFrom={auditDateFrom}
              dateTo={auditDateTo}
              onDateRangeChange={({ dateFrom, dateTo }) => {
                setAuditDateFrom(dateFrom);
                setAuditDateTo(dateTo);
              }}
              resultCount={filteredAuditLogs.length}
              totalCount={(data.auditLogs || []).length}
              countLabel="log audit"
            />
          </div>
          <div className="divide-y divide-[#E2E8E5] max-h-[520px] overflow-y-auto">
            {filteredAuditLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#7A8D81]">
                Belum ada catatan audit trail untuk filter ini.
              </div>
            ) : (
              filteredAuditLogs.map((log) => {
                const expanded = expandedAuditId === log.id;
                const actionColor =
                  log.action === 'DELETE' || log.action === 'ARCHIVE'
                    ? 'text-[#B91C1C]'
                    : log.action === 'CREATE'
                      ? 'text-[#0B5D2A]'
                      : 'text-[#A86217]';
                const statusMeta = log.status
                  ? getPaymentStatusMeta({ rawStatus: log.status, totalAmount: 1 })
                  : null;
                return (
                  <div key={log.id} className="px-5 py-3.5 hover:bg-[#FAFBF9]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={`font-mono font-bold ${actionColor}`}>{log.action}</span>
                          <span className="text-[#B8C4BC]">•</span>
                          <span className="font-semibold text-[#111C15]">{log.entityType}</span>
                          <span className="font-mono text-[#54675B]">{log.entityLabel}</span>
                          {statusMeta && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusMeta.badgeClass}`}
                            >
                              <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                              {statusMeta.label}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#3C5043]">{log.summary}</div>
                      </div>
                      <div className="text-right text-[11px] text-[#627569] font-mono tabular-nums">
                        <div>
                          {log.actorName} ({log.actorRole})
                        </div>
                        <div>
                          {formatDateID(log.timestamp.slice(0, 10))} {log.timestamp.slice(11, 16)}
                        </div>
                      </div>
                    </div>
                    {(log.beforeSnapshot || log.afterSnapshot) && (
                      <div className="mt-2">
                        <button
                          type="button"
                          onClick={() => setExpandedAuditId(expanded ? null : log.id)}
                          className="text-[11px] font-semibold text-[#0B5D2A] hover:underline"
                        >
                          {expanded ? 'Sembunyikan Snapshot' : 'Lihat Snapshot Perubahan'}
                        </button>
                        {expanded && (
                          <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono">
                            {log.beforeSnapshot && (
                              <pre className="p-2.5 rounded-xl bg-[#FDF4F4] border border-[#F2C7C7] overflow-x-auto text-[#7F1D1D]">
                                Before: {log.beforeSnapshot}
                              </pre>
                            )}
                            {log.afterSnapshot && (
                              <pre className="p-2.5 rounded-xl bg-[#F2FBF5] border border-[#CBE4D4] overflow-x-auto text-[#14532D]">
                                After: {log.afterSnapshot}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* MANAJEMEN DATA: EKSPOR / BACKUP / ARSIP SIKLUS / ZONA BAHAYA */}
      {tab === 'backup' && (
        <div className="space-y-5">
          {backupMessage && (
            <div className="p-4 rounded-2xl bg-[#0B5D2A]/10 border border-[#0B5D2A]/25 text-xs font-medium text-[#0B5D2A] flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{backupMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <FileSpreadsheet className="w-7 h-7 text-[#0B5D2A] mb-3" />
                <h3 className="text-base font-bold text-[#111C15]">Ekspor Excel Lengkap (.xlsx)</h3>
                <p className="text-xs text-[#627569] mt-1 leading-relaxed">
                  Unduh seluruh workbook (Transaksi, Jurnal Umum, OPEX, CAPEX, Profit Sharing,
                  Produksi, Iklim, Absen, dan Master Data).
                </p>
              </div>
              <RippleButton
                type="button"
                onClick={() => {
                  exportWorkspaceToExcel(data);
                  notify.success('Workbook Excel (.xlsx) berhasil diunduh.');
                }}
                className="mt-5 w-full py-2.5 text-xs"
              >
                <Download className="w-4 h-4" />
                Unduh Excel (.xlsx)
              </RippleButton>
            </div>

            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-6 flex flex-col justify-between">
              <div>
                <Upload className="w-7 h-7 text-[#D98A36] mb-3" />
                <h3 className="text-base font-bold text-[#111C15]">Backup & Restore JSON</h3>
                <p className="text-xs text-[#627569] mt-1 leading-relaxed">
                  Simpan arsip ringan JSON untuk penghematan kapasitas Firestore Spark 1 GiB dan
                  pulihkan kapan saja.
                </p>
              </div>
              <div className="mt-5 flex gap-2">
                <RippleButton
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    exportWorkspaceToJSON(data);
                    notify.success('Arsip Backup JSON berhasil diunduh.');
                  }}
                  className="flex-1 py-2.5 text-xs"
                >
                  <Download className="w-3.5 h-3.5" />
                  Backup JSON
                </RippleButton>
                <RippleButton
                  type="button"
                  variant="amber"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 py-2.5 text-xs"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Restore
                </RippleButton>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportJSON}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          {/* Arsip Siklus Snapshot Otomatis (Penjaga Kuota 1 GiB Firestore) */}
          <CycleArchivePanel
            data={data}
            userUid={userUid}
            canArchive={canResetData}
            onArchiveCycleWithSummary={onArchiveCycleWithSummary}
          />

          {/* ZONA BAHAYA — RESET DATA WORKSPACE (Hanya Management / Super Admin) */}
          {canResetData && (
            <section
              aria-labelledby="danger-zone-heading"
              className="border border-red-200 bg-red-50/40 rounded-2xl p-6 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-red-200/70 pb-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-red-100/90 border border-red-200 flex items-center justify-center shrink-0 mt-0.5">
                    <AlertTriangle className="w-5 h-5 text-[#D92D20]" />
                  </div>
                  <div>
                    <h3
                      id="danger-zone-heading"
                      className="text-base font-bold text-[#7A271A] tracking-tight"
                    >
                      Zona Bahaya — Reset Data Workspace
                    </h3>
                    <p className="text-xs text-[#912018]/85 mt-1 leading-relaxed max-w-2xl">
                      Menghapus data di workspace <strong className="font-semibold">{data.tenant.farmName}</strong>{' '}
                      secara permanen agar pembukuan dan operasional kembali bersih seperti baru.
                      Tindakan ini tidak dapat dibatalkan setelah dieksekusi.
                    </p>
                  </div>
                </div>
                <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white/90 border border-[#DCE5E0] text-[11px] font-medium text-[#365246] shrink-0">
                  <ShieldCheck className="w-4 h-4 text-[#0B5D2A] shrink-0" />
                  <span>Anggota tim, profil workspace & akun login tetap aman</span>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Opsi 1: Reset Operasional & Keuangan */}
                <div className="bg-white border border-red-200/80 rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-[#111C15]">
                        1. Reset Data Operasional & Keuangan
                      </h4>
                      <span className="text-[11px] font-semibold text-[#0B5D2A] bg-[#EDF5F0] px-2.5 py-0.5 rounded-lg shrink-0">
                        Direkomendasikan
                      </span>
                    </div>
                    <p className="text-xs text-[#54675B] leading-relaxed">
                      Menghapus seluruh <strong className="text-[#111C15]">Transaksi Keuangan</strong> (Jurnal, Buku Besar, Piutang, Utang, OPEX, CAPEX, Rekonsiliasi, Invoice),{' '}
                      <strong className="text-[#111C15]">Operasional</strong> (Produksi, Batch Baglog, Kontaminasi, Suhu & RH, Absensi & Upah, SOP, Pre-Order, Produksi Baglog, Produk Olahan, Inventory),{' '}
                      <strong className="text-[#111C15]">Audit Trail</strong>, serta mengosongkan Periode Akuntansi & Saldo Kas Awal.
                    </p>
                    <p className="text-[11px] font-medium text-[#0B5D2A]">
                      Master Data (COA, Mapping Akun, 9 Kode Transaksi, Produk, Pekerja, Pelanggan, Vendor, Pemodal) tetap dipertahankan.
                    </p>
                    <div className="text-[11px] font-mono tabular-nums text-[#627569]">
                      Estimasi saat ini: {formatInteger(operationalRecordCount)} dokumen operasional & keuangan
                    </div>
                  </div>
                  <RippleButton
                    type="button"
                    variant="danger"
                    onClick={() => openResetModal('operational')}
                    className="w-full py-2.5 text-xs bg-[#D92D20] hover:bg-[#B42318] text-white"
                  >
                    <RotateCcw className="w-4 h-4" />
                    Reset Data Operasional & Keuangan
                  </RippleButton>
                </div>

                {/* Opsi 2: Reset Total */}
                <div className="bg-white border border-red-200/80 rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-[#111C15]">
                        2. Reset Total (Termasuk Master Data)
                      </h4>
                      <span className="text-[11px] font-semibold text-[#D92D20] bg-red-50 px-2.5 py-0.5 rounded-lg shrink-0">
                        Hapus Semua
                      </span>
                    </div>
                    <p className="text-xs text-[#54675B] leading-relaxed">
                      Menghapus seluruh data operasional, keuangan, pengaturan parameter workspace, DAN seluruh <strong className="text-[#111C15]">Master Data</strong> kustom yang ada di workspace ini.
                    </p>
                    <p className="text-[11px] font-medium text-[#7A271A]">
                      Setelah bersih, sistem otomatis mengisi ulang template default (9 Kode Jenis Transaksi, COA standar, Mapping Akun, Grade A/B/BS) agar aplikasi langsung siap digunakan.
                    </p>
                    <div className="text-[11px] font-mono tabular-nums text-[#627569]">
                      Estimasi saat ini: {formatInteger(operationalRecordCount + data.masterItems.length)} dokumen ({formatInteger(data.masterItems.length)} Master Data)
                    </div>
                  </div>
                  <RippleButton
                    type="button"
                    variant="danger"
                    onClick={() => openResetModal('total')}
                    className="w-full py-2.5 text-xs bg-[#D92D20] hover:bg-[#B42318] text-white"
                  >
                    <Trash2 className="w-4 h-4" />
                    Reset Total Semua Data
                  </RippleButton>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* MASTER ITEM DETAIL MODAL */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingItem
            ? `Edit ${editingItem.name}`
            : `Tambah ${MASTER_TABS.find((t) => t.key === tab)?.label || 'Entitas Master Data'}`
        }
        subtitle={
          isMasterTab && !editingItem
            ? `Penomoran otomatis berurutan (${MASTER_CODE_PREFIX[tab]}-NNN) · Validasi anti-duplikat aktif`
            : undefined
        }
        maxWidth="md"
      >
        <form
          onSubmit={handleSaveMaster}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && duplicateConflict) {
              e.preventDefault();
              notify.error('Gagal menyimpan: kode sudah digunakan!');
              window.requestAnimationFrame(() => {
                codeInputRef.current?.focus();
                codeInputRef.current?.select();
              });
            }
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="master-code-input" className="block text-xs font-medium text-[#47584D]">
                    Kode <span className="text-[#D92D20]">*</span>
                  </label>
                  {isMasterTab && !editingItem && (
                    <button
                      type="button"
                      onClick={handleApplyAutoCode}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D2A] hover:underline"
                      title={`Isi otomatis: ${suggestedAutoCode}`}
                    >
                      <Sparkles className="w-3 h-3" />
                      Auto ({suggestedAutoCode})
                    </button>
                  )}
                </div>
                <input
                  id="master-code-input"
                  ref={codeInputRef}
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(duplicateConflict)}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  onBlur={() => setCode((prev) => normalizeMasterCode(prev))}
                  placeholder={isMasterTab ? `Contoh: ${defaultAutoCode}` : 'Contoh: PLG-001'}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono uppercase rounded-xl border transition-colors focus:outline-none focus:ring-2 ${
                    duplicateConflict
                      ? 'border-[#D92D20] bg-red-50/40 text-[#B42318] focus:ring-red-200 focus:border-[#D92D20]'
                      : 'border-[#E2E8E5] bg-white text-[#111C15] focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]'
                  }`}
                />
              </div>
              <div className="flex flex-col justify-end pb-1">
                <label className="block text-xs font-medium text-[#47584D] mb-2">Status Entitas</label>
                <CheckToggle
                  checked={active}
                  onChange={setActive}
                  label={active ? 'Aktif digunakan' : 'Nonaktif'}
                />
              </div>
            </div>

            {duplicateConflict ? (
              <div
                role="alert"
                className="rounded-xl border border-[#F2B8B5] bg-[#FEF3F2] px-3.5 py-2.5 text-xs text-[#B42318] space-y-2"
              >
                <p className="leading-relaxed font-medium">
                  ⚠️ Kode{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white/80 border border-[#F2B8B5] font-mono font-bold text-[#D92D20]">
                    {normalizedInputCode}
                  </code>{' '}
                  sudah digunakan oleh{' '}
                  <strong className="font-bold text-[#7A271A]">{duplicateConflict.name}</strong>.
                  Silakan gunakan kode lain atau klik{' '}
                  <strong className="font-semibold">Gunakan Kode Otomatis</strong>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyAutoCode}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#D92D20]/30 text-[11px] font-semibold text-[#B42318] hover:bg-red-50 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#D92D20]" />
                    Gunakan Kode Otomatis ({suggestedAutoCode})
                  </button>
                  {suggestedAutoCode !== defaultAutoCode && (
                    <button
                      type="button"
                      onClick={() => {
                        setCode(defaultAutoCode);
                        window.requestAnimationFrame(() => codeInputRef.current?.focus());
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#54675B] hover:bg-white/80 transition-colors"
                    >
                      Pakai Prefix Standar ({defaultAutoCode})
                    </button>
                  )}
                </div>
              </div>
            ) : (
              isMasterTab && (
                <p className="text-[11px] text-[#627569]">
                  {tab === 'txType'
                    ? `Otomatis lanjut ke ${defaultAutoCode}. Tetap mendukung kode standar 3 huruf (UTG, KSB, MDL, PTG, CPX, OPX, PMD, PJL, REK).`
                    : `Format standar ${MASTER_CODE_PREFIX[tab]}-NNN (dapat diubah manual; otomatis huruf besar & anti-duplikat).`}
                </p>
              )
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">Nama Entitas</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
            />
          </div>

          {tab === 'cycle' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Jumlah Baglog</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={metaField1}
                  onChange={(e) => setMetaField1(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Target gr/Baglog</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={metaField2}
                  onChange={(e) => setMetaField2(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
                />
              </div>
            </div>
          )}

          {tab === 'investor' && (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Baglog</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={metaField1}
                  onChange={(e) => setMetaField1(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-[#E2E8E5] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Modal Disepakati</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={metaField2}
                  onChange={(e) => setMetaField2(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-[#E2E8E5] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Bobot Alokasi</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={metaField3}
                  onChange={(e) => setMetaField3(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-[#E2E8E5] rounded-xl"
                />
              </div>
            </div>
          )}

          {tab === 'worker' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Skema Upah</label>
                <SearchableDropdown
                  value={metaField1 || 'Harian'}
                  onChange={setMetaField1}
                  searchPlaceholder="Cari skema upah..."
                  options={[
                    { value: 'Harian', label: 'Harian' },
                    { value: 'Per KG', label: 'Per KG' },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Tarif (IDR)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={metaField2}
                  onChange={(e) => setMetaField2(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
                />
              </div>
            </div>
          )}

          {tab === 'asset' && (
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Umur Ekonomis (Bulan)
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min={1}
                value={metaField1}
                onChange={(e) => setMetaField1(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
          )}

          {(tab === 'product' ||
            tab === 'salesType' ||
            tab === 'category' ||
            tab === 'paymentMethod' ||
            tab === 'paymentStatus' ||
            tab === 'owner' ||
            tab === 'txType' ||
            tab === 'coa' ||
            tab === 'accountMapping') && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  {tab === 'product'
                    ? 'Satuan'
                    : tab === 'salesType'
                      ? 'Harga Standar (IDR)'
                      : tab === 'category'
                        ? 'Kode Transaksi'
                        : tab === 'paymentMethod'
                          ? 'Tipe Kanal'
                          : tab === 'paymentStatus'
                            ? 'Kelompok Status'
                            : tab === 'owner'
                              ? 'Jabatan / Peran'
                              : tab === 'txType'
                                ? 'Arah Kas (in / out / neutral)'
                                : tab === 'coa'
                                  ? 'Tipe Akun'
                                  : 'Kode Akun Debit'}
                </label>
                {tab === 'product' ? (
                  <SearchableDropdown
                    value={metaField1}
                    onChange={setMetaField1}
                    placeholder="Pilih satuan..."
                    searchPlaceholder="Cari satuan (Kg, Pack, Baglog)..."
                    options={productUnitOptions}
                  />
                ) : (
                  <input
                    type="text"
                    value={metaField1}
                    onChange={(e) => setMetaField1(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  {tab === 'product'
                    ? 'Harga Default (IDR)'
                    : tab === 'salesType'
                      ? 'Grup Omzet'
                      : tab === 'category'
                        ? 'Grup OPEX / Omzet'
                        : tab === 'paymentMethod' || tab === 'paymentStatus' || tab === 'txType'
                          ? 'Keterangan'
                          : tab === 'owner'
                            ? 'Nomor WhatsApp / Kontak'
                            : tab === 'coa'
                              ? 'Saldo Normal'
                              : 'Kode Akun Kredit'}
                </label>
                <input
                  type="text"
                  value={metaField2}
                  onChange={(e) => setMetaField2(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
                />
              </div>
            </div>
          )}

          {tab === 'vendor' && (
            <div className="space-y-3.5 pt-1">
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  Parameter Vendor (Kategori / Spesialisasi)
                </label>
                <input
                  type="text"
                  value={metaField1}
                  onChange={(e) => setMetaField1(e.target.value)}
                  placeholder="Pilih cepat di bawah atau ketik bebas (misal: Bahan Baglog)"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[
                    'Bahan Baglog',
                    'Bibit Jamur',
                    'Kemasan / Plastik',
                    'Peralatan / CAPEX',
                    'Transportasi',
                    'Umum',
                  ].map((preset) => {
                    const activePreset = metaField1.trim().toLowerCase() === preset.toLowerCase();
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMetaField1(preset)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                          activePreset
                            ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                            : 'bg-[#F6F8F7] text-[#47584D] border-[#DCE5E0] hover:bg-[#EBF2EE]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  Detail Vendor (Spesifikasi, Alamat, PIC, Tempo & Rekening)
                </label>
                <textarea
                  rows={3}
                  value={metaField2}
                  onChange={(e) => setMetaField2(e.target.value)}
                  placeholder="Contoh: Supplier serbuk gergaji albasia & dedak, PIC Pak Budi, Tempo 14 hari, BCA 1234567890 a.n. Budi"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A] resize-y"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  Nomor WhatsApp / Kontak Vendor (Opsional)
                </label>
                <input
                  type="text"
                  value={metaField3}
                  onChange={(e) => setMetaField3(e.target.value)}
                  placeholder="Contoh: 6281234567890"
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
                />
              </div>
            </div>
          )}

          {tab === 'customer' && (
            <div className="space-y-3.5 pt-1">
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  Parameter Pelanggan (Klasifikasi / Kanal Harga)
                </label>
                <input
                  type="text"
                  value={metaField1}
                  onChange={(e) => setMetaField1(e.target.value)}
                  placeholder="Pilih cepat di bawah atau ketik bebas (misal: Bandar Besar)"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
                />
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {[
                    'Bandar Besar',
                    'Reseller',
                    'Resto / Kafe',
                    'Pasar',
                    'Eceran / Retail',
                  ].map((preset) => {
                    const activePreset = metaField1.trim().toLowerCase() === preset.toLowerCase();
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMetaField1(preset)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                          activePreset
                            ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                            : 'bg-[#F6F8F7] text-[#47584D] border-[#DCE5E0] hover:bg-[#EBF2EE]'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#627569] mt-1">
                  Otomatis menyarankan harga standar di Input Transaksi Penjualan (PJL) jika cocok dengan Jenis Penjualan.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  Detail Pelanggan (Alamat Kirim, Jadwal Ambil, Batas Tempo & Catatan)
                </label>
                <textarea
                  rows={3}
                  value={metaField2}
                  onChange={(e) => setMetaField2(e.target.value)}
                  placeholder="Contoh: Pasar Induk Caringin Blok C-12, ambil rutin jam 05.30 WIB, batas tempo piutang 7 hari"
                  className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A] resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#47584D] mb-1">
                    Nomor WhatsApp (Opsional)
                  </label>
                  <input
                    type="text"
                    value={metaField3}
                    onChange={(e) => setMetaField3(e.target.value)}
                    placeholder="Contoh: 6281234567890"
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#47584D] mb-1">
                    Kota / Wilayah (Opsional)
                  </label>
                  <input
                    type="text"
                    value={metaField4}
                    onChange={(e) => setMetaField4(e.target.value)}
                    placeholder="Contoh: Bandung"
                    className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl text-sm text-[#54675B] hover:bg-[#F2F6F4]"
            >
              Batal
            </button>
            <RippleButton
              type="submit"
              disabled={Boolean(duplicateConflict) || !normalizedInputCode || savingMaster}
              className="px-5 py-2 text-sm"
            >
              {savingMaster ? 'Menyimpan...' : 'Simpan Data'}
            </RippleButton>
          </div>
        </form>
      </Modal>

      {/* SATUAN (UNIT) MODAL */}
      <Modal
        open={unitModalOpen}
        onClose={() => setUnitModalOpen(false)}
        title={editingUnit ? `Edit Satuan (${editingUnit.code})` : 'Tambah Satuan Baru'}
        subtitle="Perubahan simbol atau nama satuan otomatis tersinkronisasi ke seluruh transaksi, produk, gudang, dan Invoice PDF."
        maxWidth="md"
      >
        <form
          onSubmit={handleSaveUnitSubmit}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && duplicateUnitConflict) {
              e.preventDefault();
              notify.error('Gagal menyimpan: kode sudah digunakan!');
              window.requestAnimationFrame(() => {
                unitCodeInputRef.current?.focus();
                unitCodeInputRef.current?.select();
              });
            }
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="unit-code-input" className="block text-xs font-medium text-[#47584D]">
                    Kode Satuan <span className="text-[#D92D20]">*</span>
                  </label>
                  {!editingUnit && (
                    <button
                      type="button"
                      onClick={handleApplyUnitAutoCode}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D2A] hover:underline"
                      title={`Isi otomatis: ${suggestedUnitAutoCode}`}
                    >
                      <Sparkles className="w-3 h-3" />
                      Auto ({suggestedUnitAutoCode})
                    </button>
                  )}
                </div>
                <input
                  id="unit-code-input"
                  ref={unitCodeInputRef}
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(duplicateUnitConflict)}
                  value={unitCode}
                  onChange={(e) => setUnitCode(e.target.value.toUpperCase())}
                  onBlur={() => setUnitCode((prev) => normalizeMasterCode(prev))}
                  placeholder={`Contoh: ${defaultUnitAutoCode}`}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums uppercase rounded-xl border transition-colors focus:outline-none focus:ring-2 ${
                    duplicateUnitConflict
                      ? 'border-[#D92D20] bg-red-50/40 text-[#B42318] focus:ring-red-200 focus:border-[#D92D20]'
                      : 'border-[#E2E8E5] bg-white text-[#111C15] focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]'
                  }`}
                />
              </div>
              <div className="flex flex-col justify-end pb-1">
                <label className="block text-xs font-medium text-[#47584D] mb-2">Status Satuan</label>
                <CheckToggle
                  checked={unitActive}
                  onChange={setUnitActive}
                  label={unitActive ? 'Aktif digunakan' : 'Nonaktif'}
                />
              </div>
            </div>

            {duplicateUnitConflict ? (
              <div
                role="alert"
                className="rounded-xl border border-[#F2B8B5] bg-[#FEF3F2] px-3.5 py-2.5 text-xs text-[#B42318] space-y-2"
              >
                <p className="leading-relaxed font-medium">
                  ⚠️ Kode{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white/80 border border-[#F2B8B5] font-mono font-bold text-[#D92D20]">
                    {normalizedUnitInputCode}
                  </code>{' '}
                  sudah digunakan oleh{' '}
                  <strong className="font-bold text-[#7A271A]">
                    {duplicateUnitConflict.name} ({duplicateUnitConflict.symbol})
                  </strong>
                  . Silakan gunakan kode lain atau klik{' '}
                  <strong className="font-semibold">Gunakan Kode Otomatis</strong>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyUnitAutoCode}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#D92D20]/30 text-[11px] font-semibold text-[#B42318] hover:bg-red-50 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#D92D20]" />
                    Gunakan Kode Otomatis ({suggestedUnitAutoCode})
                  </button>
                  {suggestedUnitAutoCode !== defaultUnitAutoCode && (
                    <button
                      type="button"
                      onClick={() => {
                        setUnitCode(defaultUnitAutoCode);
                        window.requestAnimationFrame(() => unitCodeInputRef.current?.focus());
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#54675B] hover:bg-white/80 transition-colors"
                    >
                      Pakai Prefix Standar ({defaultUnitAutoCode})
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#627569]">
                Format standar {UNIT_CODE_PREFIX}-NNN (dapat diubah manual; otomatis huruf besar & anti-duplikat).
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Nama Satuan <span className="text-[#D92D20]">*</span>
              </label>
              <input
                type="text"
                required
                value={unitName}
                onChange={(e) => setUnitName(e.target.value)}
                placeholder="Contoh: Kilogram"
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Simbol / Singkatan <span className="text-[#D92D20]">*</span>
              </label>
              <input
                type="text"
                required
                value={unitSymbol}
                onChange={(e) => setUnitSymbol(e.target.value)}
                placeholder="Contoh: Kg"
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">
              Kategori Penggunaan
            </label>
            <SearchableDropdown
              value={unitCategory}
              onChange={(val) => setUnitCategory(val as UnitCategory)}
              searchPlaceholder="Cari kategori satuan..."
              options={UNIT_CATEGORY_OPTIONS}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setUnitModalOpen(false)}
              className="px-4 py-2 rounded-xl text-sm text-[#54675B] hover:bg-[#F2F6F4]"
            >
              Batal
            </button>
            <RippleButton
              type="submit"
              disabled={Boolean(duplicateUnitConflict) || !normalizedUnitInputCode || savingUnit}
              className="px-5 py-2 text-sm"
            >
              {savingUnit ? 'Menyimpan...' : 'Simpan Satuan'}
            </RippleButton>
          </div>
        </form>
      </Modal>

      {/* PENJUAL (SELLERS) MODAL */}
      <Modal
        open={sellerModalOpen}
        onClose={() => setSellerModalOpen(false)}
        title={editingSeller ? 'Edit Master Penjual' : 'Tambah Penjual Baru'}
        subtitle="Penjual / sales / petugas transaksi — tersinkronisasi ke form Penjualan & Invoice"
        maxWidth="md"
      >
        <form onSubmit={handleSaveSellerSubmit} className="space-y-4">
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-[#47584D]">Kode Penjual</label>
                  <button
                    type="button"
                    onClick={handleApplySellerAutoCode}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D2A] hover:text-[#08451F] transition-colors"
                    title="Isi kode urut otomatis berikutnya"
                  >
                    <Sparkles className="w-3 h-3" />
                    Kode Otomatis
                  </button>
                </div>
                <input
                  ref={sellerCodeInputRef}
                  type="text"
                  required
                  value={sellerCode}
                  onChange={(e) => setSellerCode(e.target.value)}
                  onBlur={() => setSellerCode((prev) => normalizeMasterCode(prev))}
                  placeholder={`${SELLER_CODE_PREFIX}-001`}
                  aria-invalid={Boolean(duplicateSellerConflict)}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono uppercase rounded-xl border transition-colors focus:outline-none focus:ring-2 ${
                    duplicateSellerConflict
                      ? 'border-[#D92D20] bg-red-50/40 text-[#912018] focus:ring-[#D92D20]/25 focus:border-[#D92D20]'
                      : 'border-[#E2E8E5] focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]'
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-2">Status Penjual</label>
                <CheckToggle
                  checked={sellerActive}
                  onChange={setSellerActive}
                  label={sellerActive ? 'Aktif digunakan' : 'Nonaktif'}
                />
              </div>
            </div>

            {duplicateSellerConflict ? (
              <div
                role="alert"
                className="rounded-xl border border-[#F2B8B5] bg-[#FEF3F2] px-3.5 py-2.5 text-xs text-[#B42318] space-y-2"
              >
                <p className="leading-relaxed font-medium">
                  ⚠️ Kode{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white/80 border border-[#F2B8B5] font-mono font-bold text-[#D92D20]">
                    {normalizedSellerInputCode}
                  </code>{' '}
                  sudah digunakan oleh{' '}
                  <strong className="font-bold text-[#7A271A]">
                    {duplicateSellerConflict.name}
                  </strong>
                  . Silakan gunakan kode lain atau klik{' '}
                  <strong className="font-semibold">Gunakan Kode Otomatis</strong>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplySellerAutoCode}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#D92D20]/30 text-[11px] font-semibold text-[#B42318] hover:bg-red-50 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#D92D20]" />
                    Gunakan Kode Otomatis ({suggestedSellerAutoCode})
                  </button>
                  {suggestedSellerAutoCode !== defaultSellerAutoCode && (
                    <button
                      type="button"
                      onClick={() => {
                        setSellerCode(defaultSellerAutoCode);
                        window.requestAnimationFrame(() => sellerCodeInputRef.current?.focus());
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-[#54675B] hover:bg-white/80 transition-colors"
                    >
                      Pakai Prefix Standar ({defaultSellerAutoCode})
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-[#627569]">
                Format standar {SELLER_CODE_PREFIX}-NNN (dapat diubah manual; otomatis huruf besar & anti-duplikat).
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">
              Nama Lengkap Penjual <span className="text-[#D92D20]">*</span>
            </label>
            <input
              type="text"
              required
              value={sellerName}
              onChange={(e) => setSellerName(e.target.value)}
              placeholder="Contoh: Rizal Pratama"
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Peran / Posisi
              </label>
              <SearchableDropdown
                value={sellerRoleLabel}
                onChange={setSellerRoleLabel}
                searchPlaceholder="Cari peran penjual..."
                options={SELLER_ROLE_OPTIONS}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Nomor WhatsApp (Opsional)
              </label>
              <input
                type="text"
                value={sellerPhone}
                onChange={(e) => setSellerPhone(e.target.value)}
                placeholder="Contoh: 6281234567890"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSellerModalOpen(false)}
              className="px-4 py-2 rounded-xl text-sm text-[#54675B] hover:bg-[#F2F6F4]"
            >
              Batal
            </button>
            <RippleButton
              type="submit"
              disabled={Boolean(duplicateSellerConflict) || !normalizedSellerInputCode || savingSeller}
              className="px-5 py-2 text-sm"
            >
              {savingSeller ? 'Menyimpan...' : 'Simpan Penjual'}
            </RippleButton>
          </div>
        </form>
      </Modal>

      {/* MEMBER MODAL */}
      <Modal
        open={memberModalOpen}
        onClose={() => setMemberModalOpen(false)}
        title={editingMember ? 'Ubah Peran Anggota' : 'Tambah Anggota Workspace'}
        maxWidth="md"
      >
        <form onSubmit={handleSaveMemberSubmit} className="space-y-4">
          {!editingMember && (
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                UID Firebase (Opsional, kosongkan jika otomatis)
              </label>
              <input
                type="text"
                value={memberUid}
                onChange={(e) => setMemberUid(e.target.value)}
                placeholder="Firebase Auth UID anggota"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#E2E8E5] rounded-xl"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">Nama Lengkap</label>
            <input
              type="text"
              required
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">Email Google</label>
            <input
              type="email"
              required
              disabled={Boolean(editingMember)}
              value={memberEmail}
              onChange={(e) => setMemberEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl disabled:bg-[#F6F8F7]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">Peran RBAC</label>
            <SearchableDropdown
              value={memberRole}
              onChange={(v) => setMemberRole(v as Role)}
              searchPlaceholder="Cari peran RBAC..."
              options={[
                { value: 'management', label: 'Management (Owner / Admin)' },
                { value: 'pengelola', label: 'Pengelola (Operasional Kumbung)' },
                { value: 'investor', label: 'Investor (Pemodal Read-Only)' },
              ]}
            />
          </div>
          {memberRole === 'investor' && (
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Hubungkan ke Profil Pemodal (Privasi Profit Sharing)
              </label>
              <SearchableDropdown
                value={memberInvestorId}
                onChange={setMemberInvestorId}
                placeholder="-- Pilih Pemodal --"
                searchPlaceholder="Cari pemodal..."
                options={[
                  { value: '', label: '-- Tidak terhubung --' },
                  ...investors.map((inv) => ({
                    value: inv.id,
                    label: `${inv.code} — ${inv.name}`,
                  })),
                ]}
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setMemberModalOpen(false)}
              className="px-4 py-2 rounded-xl text-sm text-[#54675B]"
            >
              Batal
            </button>
            <RippleButton type="submit" className="px-5 py-2 text-sm">
              Simpan Anggota
            </RippleButton>
          </div>
        </form>
      </Modal>

      {/* 3-STEP RESET DATA CONFIRMATION MODAL */}
      <Modal
        open={resetModalOpen}
        onClose={() => {
          if (!isResetting) setResetModalOpen(false);
        }}
        preventClose={isResetting}
        title={
          resetMode === 'total'
            ? 'Konfirmasi Reset Total Workspace'
            : 'Konfirmasi Reset Data Operasional & Keuangan'
        }
        subtitle={`Workspace: ${data.tenant.farmName} (${data.tenant.id})`}
        maxWidth="lg"
      >
        <div className="space-y-5">
          {/* Ringkasan Dampak */}
          <div className="p-4 rounded-2xl bg-red-50/70 border border-red-200 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#D92D20] shrink-0 mt-0.5" />
            <div className="text-xs text-[#7A271A] leading-relaxed space-y-1">
              <div className="font-bold">
                {resetMode === 'total'
                  ? 'Mode Reset Total: Semua data operasional, keuangan, dan Master Data akan dihapus lalu diisi ulang template default.'
                  : 'Mode Operasional & Keuangan: Seluruh transaksi, produksi, iklim, absensi, inventory, dan audit trail akan dihapus. Master Data tetap utuh.'}
              </div>
              <div className="text-[#912018]/85">
                Daftar anggota tim (<code className="font-mono">members</code>), profil workspace, dan akun login Firebase Auth <strong>tidak akan dihapus</strong>.
              </div>
            </div>
          </div>

          {/* LANGKAH 1: BACKUP GATE */}
          <div className="rounded-2xl border border-[#E2E8E5] p-4 space-y-3 bg-[#FAFBF9]">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#111C15]">
                Langkah 1 — Cadangkan Data Sebelum Menghapus (Wajib)
              </div>
              {step1Satisfied && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D2A]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Terpenuhi
                </span>
              )}
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <RippleButton
                type="button"
                variant="secondary"
                disabled={isResetting}
                onClick={() => {
                  exportWorkspaceToJSON(data);
                  setResetBackupDone(true);
                  notify.success('Backup JSON workspace berhasil diunduh.');
                }}
                className="px-4 py-2.5 text-xs shrink-0"
              >
                <Download className="w-4 h-4 text-[#0B5D2A]" />
                {resetBackupDone ? 'Backup JSON Sudah Diunduh' : 'Download Backup JSON Sekarang'}
              </RippleButton>
              <label className="inline-flex items-center gap-2.5 text-xs text-[#3C5043] cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={isResetting}
                  checked={resetSkipBackupChecked}
                  onChange={(e) => setResetSkipBackupChecked(e.target.checked)}
                  className="w-4 h-4 rounded border-[#CBD5CF] text-[#0B5D2A] focus:ring-[#0B5D2A]"
                />
                <span>Saya sudah mencadangkan data / tidak butuh backup</span>
              </label>
            </div>
          </div>

          {/* LANGKAH 2: EXACT CONFIRMATION PHRASE */}
          <div className="rounded-2xl border border-[#E2E8E5] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="reset-confirm-phrase"
                className="text-xs font-bold text-[#111C15]"
              >
                Langkah 2 — Ketik Ulang Kalimat Konfirmasi Persis
              </label>
              {step2Satisfied && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D2A]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Cocok
                </span>
              )}
            </div>
            <p className="text-xs text-[#54675B]">
              Ketik persis kalimat berikut untuk mengaktifkan tombol eksekusi:{' '}
              <code className="px-2 py-0.5 rounded-lg bg-red-50 border border-red-200 font-mono font-bold text-[#D92D20] select-all">
                {expectedResetPhrase}
              </code>
            </p>
            <input
              id="reset-confirm-phrase"
              type="text"
              autoComplete="off"
              spellCheck={false}
              disabled={isResetting}
              value={resetConfirmText}
              onChange={(e) => setResetConfirmText(e.target.value)}
              placeholder={`Ketik ${expectedResetPhrase}`}
              className="w-full px-3.5 py-2.5 text-sm font-mono border border-[#DCE5E0] rounded-xl focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-[#D92D20] disabled:bg-[#F6F8F7]"
            />
          </div>

          {/* LANGKAH 3: PROGRESS BAR EKSEKUSI */}
          {isResetting && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: EASE_IOS }}
              className="rounded-2xl border border-red-200 bg-red-50/50 p-4 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="font-semibold text-[#7A271A] inline-flex items-center gap-2 min-w-0 truncate">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D92D20] shrink-0" />
                  <span className="truncate">
                    {resetProgress.stageLabel || 'Menghapus data workspace...'}
                  </span>
                </span>
                <span className="font-mono tabular-nums font-bold text-[#D92D20] shrink-0">
                  ({formatInteger(resetProgress.processed)}/{formatInteger(resetProgress.total)}) ·{' '}
                  {resetProgress.percent}%
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-red-100 overflow-hidden">
                <motion.div
                  className="h-full bg-[#D92D20] rounded-full"
                  initial={{ width: '4%' }}
                  animate={{ width: `${Math.max(4, Math.min(100, resetProgress.percent))}%` }}
                  transition={{ duration: 0.25, ease: EASE_IOS }}
                />
              </div>
              <p className="text-[11px] text-[#912018]/80">
                Mohon jangan menutup tab ini hingga proses batch selesai dan log audit tercatat.
              </p>
            </motion.div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E2E8E5]">
            <button
              type="button"
              disabled={isResetting}
              onClick={() => setResetModalOpen(false)}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#54675B] hover:bg-[#F2F6F4] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Batal
            </button>
            <RippleButton
              type="button"
              variant="danger"
              disabled={!canExecuteReset}
              onClick={handleExecuteReset}
              className="px-5 py-2.5 text-xs bg-[#D92D20] hover:bg-[#B42318] text-white"
            >
              {isResetting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Mereset Workspace...
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4" />
                  {resetMode === 'total' ? 'Eksekusi Reset Total' : 'Hapus Data Operasional'}
                </>
              )}
            </RippleButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
