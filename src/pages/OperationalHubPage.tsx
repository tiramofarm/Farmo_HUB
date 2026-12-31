import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Award,
  Box,
  CalendarClock,
  CheckCircle2,
  Layers,
  Minus,
  Plus,
  Printer,
  QrCode,
  ShieldAlert,
  Sprout,
  TrendingDown,
  Truck,
  Zap,
} from 'lucide-react';
import type {
  AttendanceLog,
  BaglogBatch,
  BaglogBatchStatus,
  BaglogProdStage,
  BaglogProductionBatch,
  ClimateLog,
  ContaminationCause,
  ContaminationLog,
  InventoryCategory,
  InventoryItem,
  PreOrder,
  PreOrderGrade,
  PreOrderStatus,
  ProcessedProductBatch,
  ProductionLog,
  Role,
  SopCategory,
  SopTask,
  Transaction,
  WorkspaceData,
} from '../types';
import {
  formatDateID,
  formatIDR,
  formatInteger,
  formatNumber,
  formatQty,
  getTodayWIB,
  parseLocalizedDecimal,
  preserveNumericPrecision,
} from '../utils/format';
import { findUnitItem, resolveUnitSymbol } from '../utils/masterResolver';
import { RippleButton } from '../components/RippleButton';
import { CheckToggle } from '../components/CheckToggle';
import { RowActionMenu } from '../components/RowActionMenu';
import { SearchableDropdown } from '../components/SearchableDropdown';
import { SearchableSelect } from '../components/SearchableSelect';
import { UniversalKpiModal, type UniversalKpiPayload } from '../components/UniversalKpiModal';
import { ClimatePage } from './ClimatePage';
import { AttendancePage } from './AttendancePage';
import {
  compareDates,
  compareNatural,
  compareNumbers,
} from '../components/TableSortControl';
import { CompactFilterToolbar, type CompactSortOption } from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { formatDateRangePeriodBadge, isWithinDateRange } from '../utils/dateFilterHelper';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { useDataSync } from '../context/DataSyncContext';
import { exportDatasetToExcel } from '../utils/excelEngine';
import {
  createBaglogBatchImportSchema,
  createProductionImportSchema,
} from '../utils/excelModuleSchemas';
import { QrLabelPrintModal } from '../components/QrBatchTools';
import { AttachmentBadgeLink, DriveAttachmentField } from '../components/DriveAttachmentField';

const HARVEST_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru', subtitle: 'Terbaru dulu' },
  { value: 'date_asc', label: 'Tanggal Terlama', subtitle: 'Terlama dulu' },
  { value: 'harvest_desc', label: 'Total Panen Tertinggi', subtitle: 'Kg terbesar' },
  { value: 'gradeA_desc', label: 'Grade A Tertinggi', subtitle: 'Kualitas terbaik' },
  { value: 'shrink_desc', label: 'Susut Tertinggi', subtitle: 'Susut terbesar' },
  { value: 'cycle_asc', label: 'Kode Siklus A–Z', subtitle: 'Urut siklus' },
];

const BAGLOG_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'start_desc', label: 'Tanggal Masuk Terbaru', subtitle: 'Terbaru dulu' },
  { value: 'start_asc', label: 'Tanggal Masuk Terlama', subtitle: 'Terlama dulu' },
  { value: 'code_asc', label: 'Kode Batch A–Z', subtitle: 'Urut kode' },
  { value: 'count_desc', label: 'Jumlah Baglog Terbanyak', subtitle: 'Populasi terbesar' },
  { value: 'survival_desc', label: 'Survival Rate Tertinggi', subtitle: '% sehat' },
  { value: 'afkir_asc', label: 'Est. Afkir Terdekat', subtitle: 'Prioritas ganti' },
];

const CONTAM_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru', subtitle: 'Terbaru dulu' },
  { value: 'date_asc', label: 'Tanggal Terlama', subtitle: 'Terlama dulu' },
  { value: 'count_desc', label: 'Jumlah Afkir Tertinggi', subtitle: 'Terbanyak dulu' },
  { value: 'batch_asc', label: 'Kode Batch A–Z', subtitle: 'Urut batch' },
];

const SOP_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'schedule_asc', label: 'Jadwal Paling Awal', subtitle: 'Urut jam' },
  { value: 'title_asc', label: 'Nama Tugas A–Z', subtitle: 'Alfabetis' },
  { value: 'status_asc', label: 'Belum Selesai Dulu', subtitle: 'Prioritas tugas' },
];

const BAGLOG_PROD_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru', subtitle: 'Terbaru dulu' },
  { value: 'qty_desc', label: 'Qty Baglog Terbanyak', subtitle: 'Batch terbesar' },
  { value: 'hpp_asc', label: 'HPP/Baglog Terendah', subtitle: 'Paling efisien' },
  { value: 'code_asc', label: 'Kode Batch A–Z', subtitle: 'Urut kode' },
];

const PROCESSED_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru', subtitle: 'Terbaru dulu' },
  { value: 'expiry_asc', label: 'Kedaluwarsa Terdekat', subtitle: 'Prioritas jual' },
  { value: 'margin_desc', label: 'Est. Margin Tertinggi', subtitle: 'Profit terbesar' },
  { value: 'name_asc', label: 'Nama Produk A–Z', subtitle: 'Alfabetis' },
];

const INVENTORY_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'status_asc', label: 'Stok Menipis Dulu', subtitle: 'Prioritas restok' },
  { value: 'name_asc', label: 'Nama Item A–Z', subtitle: 'Alfabetis' },
  { value: 'stock_asc', label: 'Stok Terendah', subtitle: 'Qty terkecil' },
  { value: 'stock_desc', label: 'Stok Tertinggi', subtitle: 'Qty terbesar' },
  { value: 'code_asc', label: 'Kode Item A–Z', subtitle: 'Urut kode' },
];

export type OperationalTab =
  | 'panen'
  | 'batch'
  | 'iklim'
  | 'sop'
  | 'absen'
  | 'baglog'
  | 'olahan'
  | 'inventaris';

interface OperationalHubPageProps {
  data: WorkspaceData;
  role: Role;
  userUid: string;
  initialTab?: OperationalTab;
  onNavigateRoute?: (route: string) => void;
  onOpenQrScanner?: () => void;
  onOpenQuickBatch?: (batch: BaglogBatch) => void;
  onSaveProduction: (log: ProductionLog, isNew: boolean) => Promise<void>;
  onDeleteProduction: (id: string) => Promise<void>;
  onSaveClimate: (log: ClimateLog, isNew: boolean) => Promise<void>;
  onBulkImportClimate: (logs: ClimateLog[]) => Promise<void>;
  onDeleteClimate: (id: string) => Promise<void>;
  onSaveAttendance: (log: AttendanceLog, isNew: boolean) => Promise<void>;
  onDeleteAttendance: (id: string) => Promise<void>;
  onPayWageTransaction: (tx: Transaction) => Promise<void>;
  onSaveBaglogBatch: (batch: BaglogBatch, isNew: boolean) => Promise<void>;
  onDeleteBaglogBatch: (id: string) => Promise<void>;
  onSaveContamination: (log: ContaminationLog) => Promise<void>;
  onDeleteContamination: (id: string) => Promise<void>;
  onSaveSopTask: (task: SopTask, isNew: boolean) => Promise<void>;
  onDeleteSopTask: (id: string) => Promise<void>;
  onSavePreOrder: (po: PreOrder, isNew: boolean) => Promise<void>;
  onDeletePreOrder: (id: string) => Promise<void>;
  onSaveBaglogProd: (batch: BaglogProductionBatch, isNew: boolean) => Promise<void>;
  onDeleteBaglogProd: (id: string) => Promise<void>;
  onSaveProcessed: (batch: ProcessedProductBatch, isNew: boolean) => Promise<void>;
  onDeleteProcessed: (id: string) => Promise<void>;
  onSaveInventory: (item: InventoryItem, isNew: boolean) => Promise<void>;
  onDeleteInventory: (id: string) => Promise<void>;
}

const CONTAMINATION_CAUSES: ContaminationCause[] = [
  'Trichoderma (Hijau)',
  'Hama / Ulat / Lalat',
  'Gagal Tumbuh / Miselium Lemah',
  'Bakteri / Busuk Batang',
  'Lainnya',
];

const SOP_CATEGORIES: SopCategory[] = ['Misting', 'Sanitasi', 'Hama', 'Shift'];
const BAGLOG_STAGES: BaglogProdStage[] = ['Press', 'Sterilisasi', 'Inokulasi', 'Inkubasi', 'Kumbung'];
const PREORDER_GRADES: PreOrderGrade[] = ['Grade A', 'Grade B', 'Grade BS', 'Campuran'];
const INVENTORY_CATEGORIES: InventoryCategory[] = [
  'Bahan Habis Pakai',
  'Sanitasi',
  'Peralatan & Mesin',
];

export function OperationalHubPage({
  data,
  role,
  userUid,
  initialTab = 'panen',
  onNavigateRoute,
  onOpenQrScanner,
  onOpenQuickBatch,
  onSaveProduction,
  onDeleteProduction,
  onSaveClimate,
  onBulkImportClimate,
  onDeleteClimate,
  onSaveAttendance,
  onDeleteAttendance,
  onPayWageTransaction,
  onSaveBaglogBatch,
  onDeleteBaglogBatch,
  onSaveContamination,
  onDeleteContamination,
  onSaveSopTask,
  onDeleteSopTask,
  onSavePreOrder,
  onDeletePreOrder,
  onSaveBaglogProd,
  onDeleteBaglogProd,
  onSaveProcessed,
  onDeleteProcessed,
  onSaveInventory,
  onDeleteInventory,
}: OperationalHubPageProps) {
  const canEdit = role === 'management' || role === 'pengelola';
  const { openPrintPreview, userName, quantityPlaceholder } = useDataSync();
  const [kpiModal, setKpiModal] = useState<UniversalKpiPayload | null>(null);
  const [editingProdId, setEditingProdId] = useState<string | null>(null);
  const [qrPrintOpen, setQrPrintOpen] = useState(false);
  const [qrPrintInitialIds, setQrPrintInitialIds] = useState<string[] | undefined>(undefined);
  const optionalMods = data.settings.optionalModules || {
    baglogProduction: false,
    processedProducts: false,
    inventoryMaintenance: false,
  };

  const harvestImportSchema = useMemo(
    () => createProductionImportSchema(data, userUid),
    [data, userUid]
  );
  const baglogBatchImportSchema = useMemo(
    () => createBaglogBatchImportSchema(data, userUid),
    [data, userUid]
  );

  const openBaglogBatchDetailPrint = (b: BaglogBatch) => {
    const surv =
      b.baglogCount > 0
        ? Math.max(0, ((b.baglogCount - b.contaminatedCount) / b.baglogCount) * 100)
        : 100;
    const healthyCount = Math.max(0, b.baglogCount - b.contaminatedCount);
    const linkedContams = (data.contaminationLogs || [])
      .filter((c) => c.batchId === b.id || c.batchCode === b.code)
      .sort((a, x) => x.date.localeCompare(a.date));

    openPrintPreview({
      title: 'Kartu Detail Batch Baglog & Rak Kumbung',
      subtitle: `${b.code} · ${b.rackCode} (${b.cycleId})`,
      periodLabel: `Status: ${b.status.toUpperCase()}`,
      mode: 'detail',
      paperSize: 'A5',
      orientation: 'portrait',
      summaryCards: [
        { label: 'Total Baglog', value: `${formatInteger(b.baglogCount)} pcs` },
        { label: 'Baglog Sehat', value: `${formatInteger(healthyCount)} pcs`, emphasis: 'positive' },
        {
          label: 'Survival Rate',
          value: `${surv.toFixed(1)}%`,
          emphasis: surv >= 95 ? 'positive' : 'negative',
        },
        { label: 'Gelombang Panen', value: `Flush ${b.flushNumber}`, emphasis: 'accent' },
      ],
      detailFields: [
        { label: 'Kode Batch', value: b.code, mono: true },
        { label: 'Lokasi Rak / Kumbung', value: b.rackCode },
        { label: 'Siklus Produksi', value: b.cycleId, mono: true },
        { label: 'Supplier / Vendor', value: b.supplier || '-' },
        { label: 'Tanggal Masuk', value: formatDateID(b.startDate) },
        { label: 'Estimasi Afkir', value: formatDateID(b.estimatedAfkirDate) },
        { label: 'Terkontaminasi / Afkir', value: `${formatInteger(b.contaminatedCount)} pcs`, mono: true },
        { label: 'Status Batch', value: b.status.toUpperCase() },
      ],
      columns:
        linkedContams.length > 0
          ? [
              { key: 'date', label: 'Tanggal' },
              { key: 'cause', label: 'Penyebab Kontaminasi' },
              { key: 'count', label: 'Jumlah', align: 'right', numeric: true },
              { key: 'action', label: 'Tindakan Sanitasi' },
            ]
          : undefined,
      rows:
        linkedContams.length > 0
          ? linkedContams.map((c) => ({
              date: formatDateID(c.date),
              cause: c.cause,
              count: `${formatInteger(c.count)} pcs`,
              action: c.actionTaken || '-',
            }))
          : undefined,
      notes: b.notes || 'Kartu monitor siklus baglog resmi FARMO HUB.',
      signatures: {
        leftTitle: 'Penanggung Jawab Kumbung',
        leftName: userName,
        rightTitle: 'Mengetahui (Manajemen)',
      },
    });
  };

  const allowedTabs = useMemo<OperationalTab[]>(() => {
    const base: OperationalTab[] = ['panen', 'batch', 'iklim'];
    if (role !== 'investor') {
      base.push('sop', 'absen');
      if (optionalMods.baglogProduction || initialTab === 'baglog') {
        base.push('baglog');
      }
      if (optionalMods.processedProducts || initialTab === 'olahan') {
        base.push('olahan');
      }
      if (optionalMods.inventoryMaintenance || initialTab === 'inventaris') {
        base.push('inventaris');
      }
    }
    return base;
  }, [role, optionalMods, initialTab]);

  const [activeTab, setActiveTab] = useState<OperationalTab>(initialTab);

  useEffect(() => {
    if (allowedTabs.includes(initialTab)) {
      setActiveTab(initialTab);
    } else {
      setActiveTab('panen');
    }
  }, [initialTab, allowedTabs]);

  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle' && m.active),
    [data.masterItems]
  );
  const customers = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'customer' && m.active),
    [data.masterItems]
  );
  const vendors = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'vendor' && m.active),
    [data.masterItems]
  );
  const salesTypes = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'salesType' && m.active),
    [data.masterItems]
  );
  const products = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'product' && m.active),
    [data.masterItems]
  );
  const allUnits = useMemo(() => data.units || [], [data.units]);
  const activeUnits = useMemo(() => allUnits.filter((u) => u.isActive), [allUnits]);
  const kgUnitSymbol = useMemo(
    () => resolveUnitSymbol(allUnits, 'STN-001', 'Kg'),
    [allUnits]
  );
  const packUnitSymbol = useMemo(
    () => resolveUnitSymbol(allUnits, 'STN-003', 'Pack'),
    [allUnits]
  );
  const defaultInvUnit = useMemo(
    () => findUnitItem(activeUnits, 'STN-003', 'Pack') || activeUnits[0],
    [activeUnits]
  );

  // ================= TAB 1: PANEN, GRADING & PRE-ORDER =================
  const [prodDate, setProdDate] = useState(getTodayWIB());
  const [prodCycle, setProdCycle] = useState(cycles[0]?.code || 'SIKLUS-1');
  const [gradeA, setGradeA] = useState('');
  const [gradeB, setGradeB] = useState('');
  const [gradeBs, setGradeBs] = useState('');
  const [shrinkage, setShrinkage] = useState('');
  const [manualTotalKg, setManualTotalKg] = useState('');
  const [prodNotes, setProdNotes] = useState('');
  const [savingProd, setSavingProd] = useState(false);

  const parsedGradeA = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(gradeA, 0), 4));
  const parsedGradeB = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(gradeB, 0), 4));
  const parsedGradeBs = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(gradeBs, 0), 4));
  const parsedShrinkage = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(shrinkage, 0), 4));
  const parsedManualTotalKg = Math.max(
    0,
    preserveNumericPrecision(parseLocalizedDecimal(manualTotalKg, 0), 4)
  );
  const computedGradeTotal = preserveNumericPrecision(
    parsedGradeA + parsedGradeB + parsedGradeBs,
    4
  );
  const effectiveHarvestKg = computedGradeTotal > 0 ? computedGradeTotal : parsedManualTotalKg;

  // CompactFilterToolbar states (100% client-side, 0 extra Firestore reads)
  const [harvestSearch, setHarvestSearch] = useState('');
  const [harvestCycleFilter, setHarvestCycleFilter] = useState('ALL');
  const [harvestDateFrom, setHarvestDateFrom] = useState('');
  const [harvestDateTo, setHarvestDateTo] = useState('');
  const [harvestSortBy, setHarvestSortBy] = useState('date_desc');

  const [batchSearch, setBatchSearch] = useState('');
  const [batchStatusFilter, setBatchStatusFilter] = useState('ALL');
  const [batchCycleFilter, setBatchCycleFilter] = useState('ALL');
  const [batchDateFrom, setBatchDateFrom] = useState('');
  const [batchDateTo, setBatchDateTo] = useState('');
  const [batchSortBy, setBatchSortBy] = useState('start_desc');

  const [contamSearch, setContamSearch] = useState('');
  const [contamCauseFilter, setContamCauseFilter] = useState('ALL');
  const [contamDateFrom, setContamDateFrom] = useState('');
  const [contamDateTo, setContamDateTo] = useState('');
  const [contamSortBy, setContamSortBy] = useState('date_desc');

  const [sopSearch, setSopSearch] = useState('');
  const [sopCatFilter, setSopCatFilter] = useState('ALL');
  const [sopDoneFilter, setSopDoneFilter] = useState('ALL');
  const [sopSortBy, setSopSortBy] = useState('schedule_asc');

  const [bpSearch, setBpSearch] = useState('');
  const [bpStageFilter, setBpStageFilter] = useState('ALL');
  const [bpDateFrom, setBpDateFrom] = useState('');
  const [bpDateTo, setBpDateTo] = useState('');
  const [bpSortBy, setBpSortBy] = useState('date_desc');

  const [procSearch, setProcSearch] = useState('');
  const [procDateFrom, setProcDateFrom] = useState('');
  const [procDateTo, setProcDateTo] = useState('');
  const [procSortBy, setProcSortBy] = useState('date_desc');

  const [invSearch, setInvSearch] = useState('');
  const [invCatFilter, setInvCatFilter] = useState('ALL');
  const [invStockFilter, setInvStockFilter] = useState('ALL');
  const [invSortBy, setInvSortBy] = useState('status_asc');

  const displayedProduction = useMemo(() => {
    const q = harvestSearch.trim().toLowerCase();
    return [...data.productionLogs]
      .filter((p) => {
        if (harvestCycleFilter !== 'ALL' && p.cycleId !== harvestCycleFilter) return false;
        if (!isWithinDateRange(p.date, harvestDateFrom, harvestDateTo)) return false;
        if (q) {
          const hay = `${p.date} ${p.cycleId} ${p.notes || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (harvestSortBy) {
          case 'date_asc':
            return compareDates(a.date, b.date);
          case 'harvest_desc':
            return compareNumbers(b.harvestKg, a.harvestKg);
          case 'gradeA_desc':
            return compareNumbers(b.gradeAKg || 0, a.gradeAKg || 0);
          case 'shrink_desc':
            return compareNumbers(b.shrinkageKg || 0, a.shrinkageKg || 0);
          case 'cycle_asc':
            return compareNatural(a.cycleId, b.cycleId) || compareDates(b.date, a.date);
          case 'date_desc':
          default:
            return compareDates(b.date, a.date);
        }
      });
  }, [data.productionLogs, harvestSearch, harvestCycleFilter, harvestDateFrom, harvestDateTo, harvestSortBy]);

  const sortedBaglogBatches = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return [...(data.baglogBatches || [])]
      .filter((b) => {
        if (batchStatusFilter !== 'ALL' && b.status !== batchStatusFilter) return false;
        if (batchCycleFilter !== 'ALL' && b.cycleId !== batchCycleFilter) return false;
        if (!isWithinDateRange(b.startDate, batchDateFrom, batchDateTo)) return false;
        if (q) {
          const hay = `${b.code} ${b.rackCode} ${b.cycleId} ${b.supplier} ${b.status} ${b.notes || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (batchSortBy) {
          case 'start_asc':
            return compareDates(a.startDate, b.startDate);
          case 'code_asc':
            return compareNatural(a.code, b.code);
          case 'count_desc':
            return compareNumbers(b.baglogCount, a.baglogCount);
          case 'survival_desc': {
            const survA =
              a.baglogCount > 0 ? ((a.baglogCount - a.contaminatedCount) / a.baglogCount) * 100 : 100;
            const survB =
              b.baglogCount > 0 ? ((b.baglogCount - b.contaminatedCount) / b.baglogCount) * 100 : 100;
            return compareNumbers(survB, survA);
          }
          case 'afkir_asc':
            return compareDates(a.estimatedAfkirDate, b.estimatedAfkirDate);
          case 'start_desc':
          default:
            return compareDates(b.startDate, a.startDate);
        }
      });
  }, [data.baglogBatches, batchSearch, batchStatusFilter, batchCycleFilter, batchDateFrom, batchDateTo, batchSortBy]);

  const sortedContamLogs = useMemo(() => {
    const q = contamSearch.trim().toLowerCase();
    return [...(data.contaminationLogs || [])]
      .filter((c) => {
        if (contamCauseFilter !== 'ALL' && c.cause !== contamCauseFilter) return false;
        if (!isWithinDateRange(c.date, contamDateFrom, contamDateTo)) return false;
        if (q) {
          const hay = `${c.batchCode} ${c.rackCode} ${c.cause} ${c.actionTaken || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (contamSortBy) {
          case 'date_asc':
            return compareDates(a.date, b.date);
          case 'count_desc':
            return compareNumbers(b.count, a.count);
          case 'batch_asc':
            return compareNatural(a.batchCode, b.batchCode);
          case 'date_desc':
          default:
            return compareDates(b.date, a.date);
        }
      });
  }, [data.contaminationLogs, contamSearch, contamCauseFilter, contamDateFrom, contamDateTo, contamSortBy]);

  const sortedProcessedProducts = useMemo(() => {
    const q = procSearch.trim().toLowerCase();
    return [...(data.processedProducts || [])]
      .filter((p) => {
        if (!isWithinDateRange(p.date, procDateFrom, procDateTo)) return false;
        if (q) {
          const hay = `${p.batchCode} ${p.productName} ${p.date} ${p.expiryDate}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (procSortBy) {
          case 'expiry_asc':
            return compareDates(a.expiryDate, b.expiryDate);
          case 'margin_desc': {
            const mA = a.outputPackCount * a.sellingPricePerPack - a.hppTotal;
            const mB = b.outputPackCount * b.sellingPricePerPack - b.hppTotal;
            return compareNumbers(mB, mA);
          }
          case 'name_asc':
            return compareNatural(a.productName, b.productName);
          case 'date_desc':
          default:
            return compareDates(b.date, a.date);
        }
      });
  }, [data.processedProducts, procSearch, procDateFrom, procDateTo, procSortBy]);

  const filteredBaglogProduction = useMemo(() => {
    const q = bpSearch.trim().toLowerCase();
    return [...(data.baglogProduction || [])]
      .filter((bp) => {
        if (bpStageFilter !== 'ALL' && bp.stage !== bpStageFilter) return false;
        if (!isWithinDateRange(bp.date, bpDateFrom, bpDateTo)) return false;
        if (q) {
          const hay = `${bp.batchCode} ${bp.stage} ${bp.date}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (bpSortBy) {
          case 'qty_desc':
            return compareNumbers(b.qtyBaglog, a.qtyBaglog);
          case 'hpp_asc':
            return compareNumbers(a.hppPerBaglog, b.hppPerBaglog);
          case 'code_asc':
            return compareNatural(a.batchCode, b.batchCode);
          case 'date_desc':
          default:
            return compareDates(b.date, a.date);
        }
      });
  }, [data.baglogProduction, bpSearch, bpStageFilter, bpDateFrom, bpDateTo, bpSortBy]);

  const filteredInventoryItems = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return [...(data.inventoryItems || [])]
      .filter((item) => {
        if (invCatFilter !== 'ALL' && item.category !== invCatFilter) return false;
        const isLow = item.stockQty <= item.minStockQty;
        if (invStockFilter === 'LOW' && !isLow) return false;
        if (invStockFilter === 'SAFE' && isLow) return false;
        if (q) {
          const hay = `${item.code} ${item.name} ${item.category} ${item.unit}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (invSortBy) {
          case 'name_asc':
            return compareNatural(a.name, b.name);
          case 'stock_asc':
            return compareNumbers(a.stockQty, b.stockQty);
          case 'stock_desc':
            return compareNumbers(b.stockQty, a.stockQty);
          case 'code_asc':
            return compareNatural(a.code, b.code);
          case 'status_asc':
          default: {
            const aLow = a.stockQty <= a.minStockQty ? 0 : 1;
            const bLow = b.stockQty <= b.minStockQty ? 0 : 1;
            return compareNumbers(aLow, bLow) || compareNatural(a.name, b.name);
          }
        }
      });
  }, [data.inventoryItems, invSearch, invCatFilter, invStockFilter, invSortBy]);

  const harvestPeriodBadge = useMemo(
    () => formatDateRangePeriodBadge(harvestDateFrom, harvestDateTo),
    [harvestDateFrom, harvestDateTo]
  );
  const batchPeriodBadge = useMemo(
    () => formatDateRangePeriodBadge(batchDateFrom, batchDateTo),
    [batchDateFrom, batchDateTo]
  );
  const contamPeriodBadge = useMemo(
    () => formatDateRangePeriodBadge(contamDateFrom, contamDateTo),
    [contamDateFrom, contamDateTo]
  );
  const procPeriodBadge = useMemo(
    () => formatDateRangePeriodBadge(procDateFrom, procDateTo),
    [procDateFrom, procDateTo]
  );

  const harvestMetrics = useMemo(() => {
    const source = displayedProduction;
    const totalKg = source.reduce((s, p) => s + p.harvestKg, 0);
    const totalA = source.reduce((s, p) => s + (p.gradeAKg || 0), 0);
    const totalB = source.reduce((s, p) => s + (p.gradeBKg || 0), 0);
    const totalBs = source.reduce((s, p) => s + (p.gradeBsKg || 0), 0);
    const totalShrink = source.reduce((s, p) => s + (p.shrinkageKg || 0), 0);
    const gradedTotal = totalA + totalB + totalBs;

    // 7-day harvest forecast based on trailing 10 harvest days average within active filter
    const recent = [...source].sort((a, b) => compareDates(b.date, a.date)).slice(0, 10);
    const avgDailyHarvest =
      recent.length > 0 ? recent.reduce((s, p) => s + p.harvestKg, 0) / recent.length : 0;
    const forecast7dKg = avgDailyHarvest * 7;

    // Scheduled PO within active date filter or next 7 days
    const todayMs = new Date(getTodayWIB()).getTime();
    const hasHarvestDateFilter = Boolean(harvestDateFrom || harvestDateTo);
    const scheduledPo7dKg = (data.preOrders || [])
      .filter((po) => {
        if (po.status !== 'terjadwal') return false;
        if (hasHarvestDateFilter) {
          return isWithinDateRange(po.deliveryDate, harvestDateFrom, harvestDateTo);
        }
        const diff = Math.ceil((new Date(po.deliveryDate).getTime() - todayMs) / 86400000);
        return diff >= -1 && diff <= 7;
      })
      .reduce((s, po) => s + po.qtyKg, 0);

    return {
      totalKg,
      totalA,
      totalB,
      totalBs,
      totalShrink,
      gradeAPct: gradedTotal > 0 ? (totalA / gradedTotal) * 100 : 0,
      avgDailyHarvest,
      forecast7dKg,
      scheduledPo7dKg,
      surplus7dKg: forecast7dKg - scheduledPo7dKg,
    };
  }, [displayedProduction, data.preOrders, harvestDateFrom, harvestDateTo]);

  const handleProdSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || effectiveHarvestKg <= 0) return;
    setSavingProd(true);
    try {
      const now = new Date().toISOString();
      const existing = editingProdId
        ? data.productionLogs.find((p) => p.id === editingProdId)
        : undefined;
      const log: ProductionLog = {
        id: existing?.id || `prod_${Date.now()}`,
        date: prodDate,
        cycleId: prodCycle,
        harvestKg: effectiveHarvestKg,
        gradeAKg: parsedGradeA,
        gradeBKg: parsedGradeB,
        gradeBsKg: parsedGradeBs,
        shrinkageKg: parsedShrinkage,
        notes: prodNotes.trim(),
        createdBy: existing?.createdBy || userUid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      await onSaveProduction(log, !existing);
      setEditingProdId(null);
      setGradeA('');
      setGradeB('');
      setGradeBs('');
      setShrinkage('');
      setManualTotalKg('');
      setProdNotes('');
    } finally {
      setSavingProd(false);
    }
  };

  const startEditProduction = (p: ProductionLog) => {
    setEditingProdId(p.id);
    setProdDate(p.date);
    setProdCycle(p.cycleId);
    setGradeA(p.gradeAKg ? String(p.gradeAKg) : '');
    setGradeB(p.gradeBKg ? String(p.gradeBKg) : '');
    setGradeBs(p.gradeBsKg ? String(p.gradeBsKg) : '');
    setShrinkage(p.shrinkageKg ? String(p.shrinkageKg) : '');
    setManualTotalKg(
      (p.gradeAKg || 0) + (p.gradeBKg || 0) + (p.gradeBsKg || 0) > 0 ? '' : String(p.harvestKg)
    );
    setProdNotes(p.notes || '');
  };

  // Pre-Order state
  const [poDate, setPoDate] = useState(getTodayWIB());
  const [poCustomerId, setPoCustomerId] = useState(customers[0]?.id || '');
  const [poCustomer, setPoCustomer] = useState(customers[0]?.name || '');
  const [poGrade, setPoGrade] = useState<PreOrderGrade>('Grade A');
  const [poQty, setPoQty] = useState('');
  const [poPrice, setPoPrice] = useState(() => {
    const ch = String(customers[0]?.meta.channel || '');
    const st = salesTypes.find((s) => s.name.toLowerCase() === ch.toLowerCase()) || salesTypes[0];
    return String(st?.meta.defaultPrice ?? 16000);
  });
  const [poNotes, setPoNotes] = useState('');
  const [savingPo, setSavingPo] = useState(false);

  const handlePoCustomerChange = (val: string) => {
    setPoCustomer(val);
    const matched = customers.find((c) => c.name.toLowerCase() === val.trim().toLowerCase());
    setPoCustomerId(matched?.id || '');
    if (matched?.meta.channel) {
      const ch = String(matched.meta.channel).toLowerCase();
      const matchedSt = salesTypes.find((s) => s.name.toLowerCase() === ch);
      if (matchedSt && matchedSt.meta.defaultPrice !== undefined) {
        setPoPrice(String(matchedSt.meta.defaultPrice));
      }
    }
  };

  const handlePoGradeChange = (grade: PreOrderGrade) => {
    setPoGrade(grade);
    const gradeLow = grade.toLowerCase();
    const matchedProd = products.find((p) => p.name.toLowerCase().includes(gradeLow));
    if (matchedProd && matchedProd.meta.defaultPrice !== undefined) {
      setPoPrice(String(matchedProd.meta.defaultPrice));
    }
  };

  const handlePoSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsedPoQty = preserveNumericPrecision(parseLocalizedDecimal(poQty, 0), 4);
    const parsedPoPrice = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(poPrice, 0), 4));
    if (!canEdit || !poCustomer.trim() || parsedPoQty <= 0) return;
    setSavingPo(true);
    try {
      const now = new Date().toISOString();
      const matchedCustomer =
        customers.find((c) => c.id === poCustomerId) ||
        customers.find((c) => c.name.toLowerCase() === poCustomer.trim().toLowerCase());
      const po: PreOrder = {
        id: `po_${Date.now()}`,
        deliveryDate: poDate,
        customerId: matchedCustomer?.id || '',
        customerName: matchedCustomer?.name || poCustomer.trim(),
        grade: poGrade,
        qtyKg: parsedPoQty,
        unitPrice: parsedPoPrice,
        status: 'terjadwal',
        notes: poNotes.trim(),
        createdBy: userUid,
        createdAt: now,
        updatedAt: now,
      };
      await onSavePreOrder(po, true);
      setPoQty('');
      setPoNotes('');
    } finally {
      setSavingPo(false);
    }
  };

  const handleTogglePoStatus = async (po: PreOrder, nextStatus: PreOrderStatus) => {
    if (!canEdit) return;
    await onSavePreOrder({ ...po, status: nextStatus, updatedAt: new Date().toISOString() }, false);
  };

  // ================= TAB 2: BATCH BAGLOG, RAK & KONTAMINASI =================
  const [batchCode, setBatchCode] = useState('');
  const [batchCycle, setBatchCycle] = useState(cycles[0]?.code || 'SIKLUS-1');
  const [batchSupplierId, setBatchSupplierId] = useState('');
  const [batchSupplier, setBatchSupplier] = useState('');
  const [batchRack, setBatchRack] = useState('');
  const [batchCount, setBatchCount] = useState('1000');
  const [batchStart, setBatchStart] = useState(getTodayWIB());
  const [batchAfkir, setBatchAfkir] = useState('');
  const [batchFlush, setBatchFlush] = useState('1');
  const [batchStatus, setBatchStatus] = useState<BaglogBatchStatus>('produktif');
  const [savingBatch, setSavingBatch] = useState(false);

  const handleBatchSupplierChange = (val: string) => {
    setBatchSupplier(val);
    const matched = vendors.find((v) => v.name.toLowerCase() === val.trim().toLowerCase());
    setBatchSupplierId(matched?.id || '');
  };

  const [contamDate, setContamDate] = useState(getTodayWIB());
  const [contamBatchId, setContamBatchId] = useState(data.baglogBatches[0]?.id || '');
  const [contamCause, setContamCause] = useState<ContaminationCause>('Trichoderma (Hijau)');
  const [contamCount, setContamCount] = useState('');
  const [contamAction, setContamAction] = useState('Karantina & semprot alkohol/disinfektan');
  const [contamAttachment, setContamAttachment] = useState('');
  const [savingContam, setSavingContam] = useState(false);

  const batchSummary = useMemo(() => {
    const batches = sortedBaglogBatches;
    const activeBatches = batches.filter((b) => b.status !== 'afkir');
    const totalBaglog = activeBatches.reduce((s, b) => s + b.baglogCount, 0);
    const totalContam = activeBatches.reduce((s, b) => s + b.contaminatedCount, 0);
    const survivalRate =
      totalBaglog > 0 ? Math.max(0, ((totalBaglog - totalContam) / totalBaglog) * 100) : 100;
    const todayMs = new Date(getTodayWIB()).getTime();
    const nearAfkir = activeBatches.filter((b) => {
      if (!b.estimatedAfkirDate) return false;
      const days = Math.ceil((new Date(b.estimatedAfkirDate).getTime() - todayMs) / 86400000);
      return days <= 14;
    }).length;

    const byCause = new Map<string, number>();
    sortedContamLogs.forEach((c) => {
      byCause.set(c.cause, (byCause.get(c.cause) || 0) + c.count);
    });

    return {
      totalBaglog,
      totalContam,
      survivalRate,
      nearAfkir,
      causeList: Array.from(byCause.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [sortedBaglogBatches, sortedContamLogs]);

  const handleBatchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsedBatchCount = Math.max(0, Math.round(parseLocalizedDecimal(batchCount, 0)));
    if (!canEdit || !batchCode.trim() || parsedBatchCount <= 0) return;
    setSavingBatch(true);
    try {
      const now = new Date().toISOString();
      const start = new Date(batchStart);
      const defaultAfkir = new Date(start.getTime() + 120 * 86400000).toISOString().slice(0, 10);
      const matchedVendor =
        vendors.find((v) => v.id === batchSupplierId) ||
        vendors.find((v) => v.name.toLowerCase() === batchSupplier.trim().toLowerCase());
      const item: BaglogBatch = {
        id: `bgl_${Date.now()}`,
        code: batchCode.trim().toUpperCase(),
        cycleId: batchCycle,
        supplierId: matchedVendor?.id || '',
        supplier: matchedVendor?.name || batchSupplier.trim() || 'Internal / Mandiri',
        rackCode: batchRack.trim() || 'Rak A',
        baglogCount: parsedBatchCount,
        startDate: batchStart,
        estimatedAfkirDate: batchAfkir || defaultAfkir,
        flushNumber: Math.max(1, Math.min(6, Number(batchFlush) || 1)),
        contaminatedCount: 0,
        status: batchStatus,
        notes: '',
        createdBy: userUid,
        createdAt: now,
        updatedAt: now,
      };
      await onSaveBaglogBatch(item, true);
      setBatchCode('');
      setBatchRack('');
      setBatchSupplierId('');
      setBatchSupplier('');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleContamSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const qty = Math.max(0, Math.round(parseLocalizedDecimal(contamCount, 0)));
    if (!canEdit || qty <= 0) return;
    const targetBatch = data.baglogBatches.find((b) => b.id === contamBatchId) || data.baglogBatches[0];
    if (!targetBatch) return;
    setSavingContam(true);
    try {
      const log: ContaminationLog = {
        id: `ctm_${Date.now()}`,
        date: contamDate,
        batchId: targetBatch.id,
        batchCode: targetBatch.code,
        rackCode: targetBatch.rackCode,
        cause: contamCause,
        count: qty,
        actionTaken: contamAction.trim(),
        attachmentUrl: contamAttachment.trim() || undefined,
        createdBy: userUid,
        createdAt: new Date().toISOString(),
      };
      await onSaveContamination(log);
      await onSaveBaglogBatch(
        {
          ...targetBatch,
          contaminatedCount: targetBatch.contaminatedCount + qty,
          updatedAt: new Date().toISOString(),
        },
        false
      );
      setContamCount('');
      setContamAttachment('');
    } finally {
      setSavingContam(false);
    }
  };

  // ================= TAB 4: SOP & SANITASI =================
  const [sopDate, setSopDate] = useState(getTodayWIB());
  const [sopTitle, setSopTitle] = useState('');
  const [sopCat, setSopCat] = useState<SopCategory>('Misting');
  const [sopTime, setSopTime] = useState('07:00 WIB');
  const [sopAssignee, setSopAssignee] = useState('Tim Kumbung');

  const activeSopTasks = useMemo(
    () => (data.sopTasks || []).filter((t) => t.active),
    [data.sopTasks]
  );
  const completedSopCount = useMemo(
    () => activeSopTasks.filter((t) => t.completedDates.includes(sopDate)).length,
    [activeSopTasks, sopDate]
  );
  const sopCompletionPct =
    activeSopTasks.length > 0 ? Math.round((completedSopCount / activeSopTasks.length) * 100) : 0;

  const handleToggleSopDate = async (task: SopTask, checked: boolean) => {
    if (!canEdit) return;
    const nextDates = checked
      ? Array.from(new Set([...task.completedDates, sopDate]))
      : task.completedDates.filter((d) => d !== sopDate);
    await onSaveSopTask({ ...task, completedDates: nextDates, updatedAt: new Date().toISOString() }, false);
  };

  const handleAddSopTask = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !sopTitle.trim()) return;
    const now = new Date().toISOString();
    await onSaveSopTask(
      {
        id: `sop_${Date.now()}`,
        title: sopTitle.trim(),
        category: sopCat,
        scheduleTime: sopTime.trim() || '08:00 WIB',
        assignedTo: sopAssignee.trim() || 'Tim Kumbung',
        completedDates: [],
        active: true,
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      true
    );
    setSopTitle('');
  };

  // ================= OPTIONAL TAB: BAGLOG MANDIRI =================
  const [bpCode, setBpCode] = useState('');
  const [bpQty, setBpQty] = useState('500');
  const [bpSawdust, setBpSawdust] = useState('350');
  const [bpBran, setBpBran] = useState('60');
  const [bpLime, setBpLime] = useState('12');
  const [bpSpawn, setBpSpawn] = useState('25');
  const [bpCost, setBpCost] = useState('950000');

  const handleAddBaglogProd = async (e: FormEvent) => {
    e.preventDefault();
    const qty = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(bpQty, 0), 4));
    const totalCost = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(bpCost, 0), 4));
    if (!canEdit || !bpCode.trim() || qty <= 0) return;
    const now = new Date().toISOString();
    await onSaveBaglogProd(
      {
        id: `bprod_${Date.now()}`,
        date: getTodayWIB(),
        batchCode: bpCode.trim().toUpperCase(),
        qtyBaglog: qty,
        sawdustKg: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(bpSawdust, 0), 4)),
        branKg: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(bpBran, 0), 4)),
        limeKg: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(bpLime, 0), 4)),
        spawnBottles: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(bpSpawn, 0), 4)),
        totalCost,
        hppPerBaglog: preserveNumericPrecision(totalCost / qty, 3),
        stage: 'Press',
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      true
    );
    setBpCode('');
  };

  // ================= OPTIONAL TAB: OLAHAN TURUNAN =================
  const [procCode, setProcCode] = useState('');
  const [procName, setProcName] = useState('Jamur Krispi Original 100g');
  const [procFreshKg, setProcFreshKg] = useState('10');
  const [procPacks, setProcPacks] = useState('55');
  const [procGram, setProcGram] = useState('100');
  const [procExpiry, setProcExpiry] = useState('');
  const [procHpp, setProcHpp] = useState('320000');
  const [procPrice, setProcPrice] = useState('12000');

  const handleAddProcessed = async (e: FormEvent) => {
    e.preventDefault();
    const parsedPacks = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(procPacks, 0), 4));
    if (!canEdit || !procName.trim() || parsedPacks <= 0) return;
    const now = new Date().toISOString();
    const defaultExp = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
    await onSaveProcessed(
      {
        id: `proc_${Date.now()}`,
        date: getTodayWIB(),
        batchCode: procCode.trim().toUpperCase() || `OLH-${Date.now().toString().slice(-4)}`,
        productName: procName.trim(),
        inputFreshKg: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(procFreshKg, 0), 4)),
        outputPackCount: parsedPacks,
        packWeightGram: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(procGram, 100), 4)) || 100,
        expiryDate: procExpiry || defaultExp,
        hppTotal: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(procHpp, 0), 4)),
        sellingPricePerPack: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(procPrice, 0), 4)),
        notes: '',
        createdAt: now,
        updatedAt: now,
      },
      true
    );
    setProcCode('');
  };

  // ================= OPTIONAL TAB: INVENTARIS & SERVIS =================
  const [invCode, setInvCode] = useState('');
  const [invName, setInvName] = useState('');
  const [invCat, setInvCat] = useState<InventoryCategory>('Bahan Habis Pakai');
  const [invQty, setInvQty] = useState('10');
  const [invSatuanId, setInvSatuanId] = useState<string>(() => defaultInvUnit?.id || 'STN-003');
  const [invMin, setInvMin] = useState('5');
  const [invNextService, setInvNextService] = useState('');

  const invUnitOptions = useMemo(() => {
    const opts = activeUnits.map((u) => ({
      value: u.id,
      label: `${u.symbol} — ${u.name}`,
      subtitle: u.category || 'Satuan',
      badge: u.code,
    }));
    if (invSatuanId && !opts.some((o) => o.value === invSatuanId)) {
      const selected = findUnitItem(allUnits, invSatuanId);
      if (selected) {
        opts.unshift({
          value: selected.id,
          label: `${selected.symbol} — ${selected.name}`,
          subtitle: 'Nonaktif (Data Historis)',
          badge: selected.code,
        });
      }
    }
    return opts;
  }, [activeUnits, allUnits, invSatuanId]);

  const handleAddInventory = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !invName.trim()) return;
    const matchedUnit = findUnitItem(allUnits, invSatuanId);
    await onSaveInventory(
      {
        id: `inv_${Date.now()}`,
        code: invCode.trim().toUpperCase() || `INV-${Date.now().toString().slice(-3)}`,
        name: invName.trim(),
        category: invCat,
        stockQty: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(invQty, 0), 4)),
        satuanId: matchedUnit?.id || invSatuanId || '',
        unit: matchedUnit?.symbol || packUnitSymbol,
        minStockQty: Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(invMin, 0), 4)),
        lastServiceDate: '',
        nextServiceDate: invNextService,
        notes: '',
        updatedAt: new Date().toISOString(),
      },
      true
    );
    setInvCode('');
    setInvName('');
    setInvNextService('');
  };

  const openOperationalKpi = (
    kind:
      | 'totalHarvest'
      | 'gradeA'
      | 'shrinkage'
      | 'forecastPo'
      | 'activeBaglog'
      | 'survivalRate'
      | 'contamCount'
      | 'nearAfkir'
  ) => {
    const harvestBadge = harvestPeriodBadge || 'Data Operasional Aktif';
    const batchBadge = batchPeriodBadge || 'Data Operasional Aktif';
    const contamBadge = contamPeriodBadge || batchBadge;
    if (kind === 'totalHarvest') {
      setKpiModal({
        title: 'Total Panen Tercatat',
        icon: Sprout,
        periodBadge: harvestBadge,
        heroValue: `${formatNumber(harvestMetrics.totalKg, 1)} ${kgUnitSymbol}`,
        heroTone: 'green',
        statusLine: `Rata-rata ${formatNumber(harvestMetrics.avgDailyHarvest, 1)} ${kgUnitSymbol} per hari panen dari ${displayedProduction.length} catatan.`,
        breakdown: [
          { label: 'Grade A (Premium)', sign: '+', value: `${formatNumber(harvestMetrics.totalA, 1)} ${kgUnitSymbol}`, tone: 'green' },
          { label: 'Grade B (Standar)', sign: '+', value: `${formatNumber(harvestMetrics.totalB, 1)} ${kgUnitSymbol}` },
          { label: 'Grade BS (Sortir / Olahan)', sign: '+', value: `${formatNumber(harvestMetrics.totalBs, 1)} ${kgUnitSymbol}`, tone: 'amber' },
          { label: 'Total Panen Tercatat', sign: '=', value: `${formatNumber(harvestMetrics.totalKg, 1)} ${kgUnitSymbol}`, emphasis: true, tone: 'green' },
        ],
        records: displayedProduction.map((p) => ({
          id: p.id,
          date: formatDateID(p.date),
          code: p.cycleId,
          description: p.notes || `Panen harian (A: ${formatNumber(p.gradeAKg || 0, 1)} · B: ${formatNumber(p.gradeBKg || 0, 1)} · BS: ${formatNumber(p.gradeBsKg || 0, 1)} ${kgUnitSymbol})`,
          nominal: `${formatNumber(p.harvestKg, 1)} ${kgUnitSymbol}`,
          nominalTone: 'green',
          rawAmount: p.harvestKg,
        })),
        relatedRoute: '/statistik',
        relatedLabel: 'Lihat Analisis Produksi',
        exportFileName: 'FamoHUB_Total_Panen_Tercatat',
      });
    } else if (kind === 'gradeA') {
      const gradedTotal = harvestMetrics.totalA + harvestMetrics.totalB + harvestMetrics.totalBs;
      setKpiModal({
        title: 'Komposisi Grade A',
        icon: Award,
        periodBadge: harvestBadge,
        heroValue: `${harvestMetrics.gradeAPct.toFixed(1)}%`,
        heroTone: harvestMetrics.gradeAPct >= 70 ? 'green' : 'amber',
        statusLine: `${formatNumber(harvestMetrics.totalA, 1)} ${kgUnitSymbol} Grade A dari ${formatNumber(gradedTotal, 1)} ${kgUnitSymbol} panen tergrading.`,
        breakdown: [
          { label: 'Volume Grade A', sign: '+', value: `${formatNumber(harvestMetrics.totalA, 1)} ${kgUnitSymbol}`, tone: 'green' },
          { label: 'Volume Grade B', sign: '+', value: `${formatNumber(harvestMetrics.totalB, 1)} ${kgUnitSymbol}` },
          { label: 'Volume Grade BS', sign: '+', value: `${formatNumber(harvestMetrics.totalBs, 1)} ${kgUnitSymbol}`, tone: 'amber' },
          { label: 'Persentase Grade A', sign: '=', value: `${harvestMetrics.gradeAPct.toFixed(1)}%`, emphasis: true, tone: 'green' },
        ],
        records: displayedProduction
          .filter((p) => (p.gradeAKg || 0) > 0)
          .map((p) => ({
            id: p.id,
            date: formatDateID(p.date),
            code: p.cycleId,
            description: p.notes || 'Sortasi Grade A',
            nominal: `${formatNumber(p.gradeAKg || 0, 1)} ${kgUnitSymbol}`,
            nominalTone: 'green',
            rawAmount: p.gradeAKg || 0,
          })),
        relatedRoute: '/penjualan/invoice',
        relatedLabel: 'Buka Penjualan & Invoice',
        exportFileName: 'FamoHUB_Komposisi_Grade_A',
      });
    } else if (kind === 'shrinkage') {
      const shrinkPct =
        harvestMetrics.totalKg > 0 ? (harvestMetrics.totalShrink / harvestMetrics.totalKg) * 100 : 0;
      setKpiModal({
        title: 'Total Susut / Shrinkage',
        icon: TrendingDown,
        periodBadge: harvestBadge,
        heroValue: `${formatNumber(harvestMetrics.totalShrink, 1)} ${kgUnitSymbol}`,
        heroTone: shrinkPct <= 5 ? 'green' : 'amber',
        statusLine: `Rasio susut ${shrinkPct.toFixed(1)}% dari total bobot panen tercatat.`,
        inverseTrend: true,
        breakdown: [
          { label: 'Total Panen Bruto', sign: '+', value: `${formatNumber(harvestMetrics.totalKg, 1)} ${kgUnitSymbol}` },
          { label: 'Total Susut Pascapanen & Sortir', sign: '−', value: `${formatNumber(harvestMetrics.totalShrink, 1)} ${kgUnitSymbol}`, tone: 'amber' },
          { label: 'Estimasi Bobot Siap Jual', sign: '=', value: `${formatNumber(Math.max(0, harvestMetrics.totalKg - harvestMetrics.totalShrink), 1)} ${kgUnitSymbol}`, emphasis: true, tone: 'green' },
        ],
        records: displayedProduction
          .filter((p) => (p.shrinkageKg || 0) > 0)
          .map((p) => ({
            id: p.id,
            date: formatDateID(p.date),
            code: p.cycleId,
            description: p.notes || 'Susut pascapanen',
            nominal: `${formatNumber(p.shrinkageKg || 0, 1)} ${kgUnitSymbol}`,
            nominalTone: 'amber',
            rawAmount: p.shrinkageKg || 0,
          })),
        relatedRoute: '/operasional/iklim',
        relatedLabel: 'Cek Log Iklim Kumbung',
        exportFileName: 'FamoHUB_Susut_Panen',
      });
    } else if (kind === 'forecastPo') {
      setKpiModal({
        title: 'Forecast Panen 7 Hari vs PO',
        icon: CalendarClock,
        periodBadge: harvestPeriodBadge ? `Basis: ${harvestPeriodBadge}` : 'Proyeksi 7 Hari Kedepan',
        heroValue: `${formatNumber(harvestMetrics.forecast7dKg, 1)} ${kgUnitSymbol}`,
        heroTone: harvestMetrics.surplus7dKg >= 0 ? 'green' : 'red',
        statusLine: `PO Terjadwal: ${formatNumber(harvestMetrics.scheduledPo7dKg, 1)} ${kgUnitSymbol} (${harvestMetrics.surplus7dKg >= 0 ? 'Surplus +' : 'Defisit '}${formatNumber(harvestMetrics.surplus7dKg, 1)} ${kgUnitSymbol}).`,
        breakdown: [
          { label: 'Rata-rata Panen Harian (10 Panen Terakhir)', sign: '', value: `${formatNumber(harvestMetrics.avgDailyHarvest, 1)} ${kgUnitSymbol}/hr` },
          { label: 'Proyeksi Panen 7 Hari', sign: '+', value: `${formatNumber(harvestMetrics.forecast7dKg, 1)} ${kgUnitSymbol}`, tone: 'green' },
          { label: 'Komitmen Pre-Order 7 Hari', sign: '−', value: `${formatNumber(harvestMetrics.scheduledPo7dKg, 1)} ${kgUnitSymbol}`, tone: 'amber' },
          { label: 'Saldo Proyeksi (Surplus / Defisit)', sign: '=', value: `${harvestMetrics.surplus7dKg >= 0 ? '+' : ''}${formatNumber(harvestMetrics.surplus7dKg, 1)} ${kgUnitSymbol}`, emphasis: true, tone: harvestMetrics.surplus7dKg >= 0 ? 'green' : 'red' },
        ],
        records: (data.preOrders || [])
          .filter((po) =>
            harvestDateFrom || harvestDateTo
              ? isWithinDateRange(po.deliveryDate, harvestDateFrom, harvestDateTo)
              : true
          )
          .map((po) => ({
            id: po.id,
            date: formatDateID(po.deliveryDate),
            code: po.status.toUpperCase(),
            description: `${po.customerName} (${po.grade}) — ${po.notes || 'Pengiriman terjadwal'}`,
            nominal: `${formatNumber(po.qtyKg, 1)} ${kgUnitSymbol}`,
            nominalTone: po.status === 'terjadwal' ? 'amber' : po.status === 'terkirim' ? 'green' : 'neutral',
            rawAmount: po.qtyKg,
            details: [
              { label: `Harga/${kgUnitSymbol}`, value: formatIDR(po.unitPrice) },
              { label: 'Estimasi Nilai', value: formatIDR(po.qtyKg * po.unitPrice) },
            ],
          })),
        relatedRoute: '/penjualan/invoice',
        relatedLabel: 'Buat Invoice Penjualan',
        exportFileName: 'FamoHUB_Forecast_Panen_PO',
      });
    } else if (kind === 'activeBaglog') {
      const activeBatches = sortedBaglogBatches.filter((b) => b.status !== 'afkir');
      setKpiModal({
        title: 'Total Baglog Aktif',
        icon: Layers,
        periodBadge: batchBadge,
        heroValue: `${formatInteger(batchSummary.totalBaglog)} bgl`,
        heroTone: 'green',
        statusLine: `Tersebar di ${activeBatches.length} batch aktif (inkubasi & produktif) di dalam kumbung.`,
        breakdown: [
          { label: 'Total Baglog Terpasang (Aktif)', sign: '+', value: `${formatInteger(batchSummary.totalBaglog)} pcs` },
          { label: 'Terkontaminasi / Afkir pada Batch Aktif', sign: '−', value: `${formatInteger(batchSummary.totalContam)} pcs`, tone: 'red' },
          { label: 'Baglog Sehat Produktif', sign: '=', value: `${formatInteger(Math.max(0, batchSummary.totalBaglog - batchSummary.totalContam))} pcs`, emphasis: true, tone: 'green' },
        ],
        records: activeBatches.map((b) => ({
          id: b.id,
          date: formatDateID(b.startDate),
          code: b.code,
          description: `${b.rackCode} · ${b.supplier} (Flush ${b.flushNumber}, ${b.status})`,
          nominal: `${formatInteger(b.baglogCount)} pcs`,
          nominalTone: 'green',
          rawAmount: b.baglogCount,
        })),
        exportFileName: 'FamoHUB_Baglog_Aktif',
      });
    } else if (kind === 'survivalRate') {
      const activeBatches = sortedBaglogBatches.filter((b) => b.status !== 'afkir');
      setKpiModal({
        title: 'Survival Rate Baglog',
        icon: CheckCircle2,
        periodBadge: batchBadge,
        heroValue: `${batchSummary.survivalRate.toFixed(1)}%`,
        heroTone: batchSummary.survivalRate >= 95 ? 'green' : 'amber',
        statusLine: 'Target standar sehat kumbung budidaya jamur tiram ≥ 95%.',
        breakdown: [
          { label: 'Total Populasi Baglog Aktif', sign: '+', value: `${formatInteger(batchSummary.totalBaglog)} pcs` },
          { label: 'Total Kontaminasi / Afkir', sign: '−', value: `${formatInteger(batchSummary.totalContam)} pcs`, tone: 'red' },
          { label: 'Survival Rate Bersih', sign: '=', value: `${batchSummary.survivalRate.toFixed(1)}%`, emphasis: true, tone: batchSummary.survivalRate >= 95 ? 'green' : 'amber' },
        ],
        records: activeBatches.map((b) => {
          const surv = b.baglogCount > 0 ? Math.max(0, ((b.baglogCount - b.contaminatedCount) / b.baglogCount) * 100) : 100;
          return {
            id: b.id,
            date: formatDateID(b.startDate),
            code: b.code,
            description: `${b.rackCode} — ${formatInteger(b.contaminatedCount)} afkir dari ${formatInteger(b.baglogCount)} baglog`,
            nominal: `${surv.toFixed(1)}%`,
            nominalTone: surv >= 95 ? 'green' : 'red',
            rawAmount: surv,
          };
        }),
        exportFileName: 'FamoHUB_Survival_Rate_Baglog',
      });
    } else if (kind === 'contamCount') {
      setKpiModal({
        title: 'Total Kontaminasi / Afkir',
        icon: ShieldAlert,
        periodBadge: contamBadge,
        heroValue: `${formatInteger(batchSummary.totalContam)} pcs`,
        heroTone: batchSummary.totalContam > 0 ? 'red' : 'green',
        statusLine: `${sortedContamLogs.length} kejadian kontaminasi tercatat untuk evaluasi sanitasi.`,
        inverseTrend: true,
        breakdown: [
          ...batchSummary.causeList.map(([cause, cnt]) => ({
            label: cause,
            sign: '+' as const,
            value: `${formatInteger(cnt)} pcs`,
            tone: 'red' as const,
          })),
          { label: 'Total Baglog Terkontaminasi', sign: '=', value: `${formatInteger(batchSummary.totalContam)} pcs`, emphasis: true, tone: 'red' },
        ],
        records: sortedContamLogs.map((c) => ({
          id: c.id,
          date: formatDateID(c.date),
          code: c.batchCode,
          description: `${c.cause} (${c.rackCode}) — ${c.actionTaken || 'Tanpa catatan tindakan'}`,
          nominal: `${formatInteger(c.count)} pcs`,
          nominalTone: 'red',
          rawAmount: c.count,
        })),
        relatedRoute: '/operasional/sop',
        relatedLabel: 'Cek SOP Sanitasi',
        exportFileName: 'FamoHUB_Log_Kontaminasi',
      });
    } else {
      const todayMs = new Date(getTodayWIB()).getTime();
      const nearList = sortedBaglogBatches.filter((b) => {
        if (b.status === 'afkir' || !b.estimatedAfkirDate) return false;
        const days = Math.ceil((new Date(b.estimatedAfkirDate).getTime() - todayMs) / 86400000);
        return days <= 14;
      });
      setKpiModal({
        title: 'Batch Mendekati Afkir',
        icon: AlertTriangle,
        periodBadge: batchPeriodBadge ? `${batchPeriodBadge} · ≤ 14 Hari` : 'Rentang ≤ 14 Hari',
        heroValue: `${batchSummary.nearAfkir} batch`,
        heroTone: batchSummary.nearAfkir > 0 ? 'amber' : 'green',
        statusLine: 'Batch yang dijadwalkan memasuki masa afkir dalam 14 hari ke depan.',
        breakdown: [
          { label: 'Batch Aktif Total', sign: '', value: `${sortedBaglogBatches.filter((b) => b.status !== 'afkir').length} batch` },
          { label: 'Mendekati Jadwal Afkir (≤ 14 hr)', sign: '=', value: `${batchSummary.nearAfkir} batch`, emphasis: true, tone: batchSummary.nearAfkir > 0 ? 'amber' : 'green' },
        ],
        records: nearList.map((b) => ({
          id: b.id,
          date: formatDateID(b.estimatedAfkirDate),
          code: b.code,
          description: `${b.rackCode} · Flush ${b.flushNumber} · ${formatInteger(b.baglogCount)} baglog`,
          nominal: b.status.toUpperCase(),
          nominalTone: 'amber',
          rawAmount: b.baglogCount,
        })),
        exportFileName: 'FamoHUB_Batch_Mendekati_Afkir',
      });
    }
  };

  return (
    <div className="space-y-5">

      {/* ==================== TAB 1: PANEN, GRADING & PRE-ORDER ==================== */}
      {activeTab === 'panen' && (
        <div className="space-y-5">
          {/* KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => openOperationalKpi('totalHarvest')}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-4 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="type-caption text-[#627569]">Total Panen Tercatat</span>
                <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
              </div>
              <div className="type-kpi-value font-mono text-[#0B5D2A] mt-1">
                {formatNumber(harvestMetrics.totalKg, 1)} {kgUnitSymbol}
              </div>
              <div className="text-[11px] text-[#7A8D81] font-mono tabular-nums mt-1">
                Rata-rata {formatNumber(harvestMetrics.avgDailyHarvest, 1)} {kgUnitSymbol}/hari panen
              </div>
            </button>

            <button
              type="button"
              onClick={() => openOperationalKpi('gradeA')}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-4 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="type-caption text-[#627569]">Komposisi Grade A</span>
                <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
              </div>
              <div className="type-kpi-value font-mono text-[#111C15] mt-1">
                {harvestMetrics.gradeAPct.toFixed(0)}%
              </div>
              <div className="text-[11px] text-[#7A8D81] font-mono tabular-nums mt-1">
                A: {formatNumber(harvestMetrics.totalA, 1)} • B: {formatNumber(harvestMetrics.totalB, 1)} • BS: {formatNumber(harvestMetrics.totalBs, 1)} {kgUnitSymbol}
              </div>
            </button>

            <button
              type="button"
              onClick={() => openOperationalKpi('shrinkage')}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-4 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="type-caption text-[#627569]">Total Susut / Shrinkage</span>
                <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
              </div>
              <div className="type-kpi-value font-mono text-[#D98A36] mt-1">
                {formatNumber(harvestMetrics.totalShrink, 1)} {kgUnitSymbol}
              </div>
              <div className="text-[11px] text-[#7A8D81] mt-1">
                Susut pascapanen & sortir batang
              </div>
            </button>

            <button
              type="button"
              onClick={() => openOperationalKpi('forecastPo')}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-4 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="type-caption text-[#627569] inline-flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  Forecast Panen 7 Hari vs PO
                </span>
                <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
              </div>
              <div className="type-kpi-value font-mono text-[#0B5D2A] mt-1">
                {formatNumber(harvestMetrics.forecast7dKg, 1)} {kgUnitSymbol}
              </div>
              <div
                className={`text-[11px] font-mono tabular-nums mt-1 font-semibold ${
                  harvestMetrics.surplus7dKg >= 0 ? 'text-[#0B5D2A]' : 'text-[#B91C1C]'
                }`}
              >
                PO Terjadwal: {formatNumber(harvestMetrics.scheduledPo7dKg, 1)} {kgUnitSymbol} (
                {harvestMetrics.surplus7dKg >= 0 ? 'Surplus +' : 'Defisit '}
                {formatNumber(harvestMetrics.surplus7dKg, 1)} {kgUnitSymbol})
              </div>
            </button>
          </div>

          {/* Harvest & Grading Form */}
          {canEdit && (
            <form
              onSubmit={handleProdSubmit}
              className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-[#111C15]">
                    Catat Panen Harian & Grading Kualitas
                  </h2>
                  <p className="text-xs text-[#627569]">
                    Isi rincian Grade A, B, BS (total {kgUnitSymbol} terhitung otomatis) beserta susut bobot
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums font-bold text-[#0B5D2A] bg-[#EEF6F0] px-3 py-1 rounded-xl">
                  Total Panen: {formatQty(effectiveHarvestKg)} {kgUnitSymbol}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-[#54675B]">Tanggal</label>
                  <input
                    type="date"
                    value={prodDate}
                    onChange={(e) => setProdDate(e.target.value)}
                    required
                    className="mt-1 w-full px-3 py-2 text-xs rounded-xl border border-[#DCE5E0] bg-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#54675B]">Siklus</label>
                  <SearchableDropdown
                    size="sm"
                    className="mt-1"
                    value={prodCycle}
                    onChange={setProdCycle}
                    placeholder="Pilih siklus"
                    searchPlaceholder="Cari siklus..."
                    options={cycles.map((c) => ({
                      value: c.code,
                      label: c.code,
                      subtitle: c.name,
                    }))}
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#0B5D2A]">Grade A ({kgUnitSymbol})</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    placeholder={quantityPlaceholder}
                    value={gradeA}
                    onChange={(e) => setGradeA(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#54675B]">Grade B ({kgUnitSymbol})</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    placeholder={quantityPlaceholder}
                    value={gradeB}
                    onChange={(e) => setGradeB(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#54675B]">Grade BS ({kgUnitSymbol})</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    placeholder={quantityPlaceholder}
                    value={gradeBs}
                    onChange={(e) => setGradeBs(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#D98A36]">Susut ({kgUnitSymbol})</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    placeholder={quantityPlaceholder}
                    value={shrinkage}
                    onChange={(e) => setShrinkage(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#54675B]">
                    Total Manual (Ops.)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0"
                    disabled={computedGradeTotal > 0}
                    placeholder={computedGradeTotal > 0 ? formatQty(computedGradeTotal) : quantityPlaceholder}
                    value={computedGradeTotal > 0 ? '' : manualTotalKg}
                    onChange={(e) => setManualTotalKg(e.target.value)}
                    className="mt-1 w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0] disabled:bg-[#F6F8F7]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  placeholder="Catatan panen (contoh: Flush 2 Rak A, tudung lebar bersih)"
                  value={prodNotes}
                  onChange={(e) => setProdNotes(e.target.value)}
                  className="flex-1 min-w-[220px] px-3.5 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <RippleButton type="submit" disabled={savingProd || effectiveHarvestKg <= 0}>
                  <Plus className="w-4 h-4" />
                  {editingProdId ? 'Perbarui Panen' : 'Simpan Panen'}
                </RippleButton>
                {editingProdId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProdId(null);
                      setGradeA('');
                      setGradeB('');
                      setGradeBs('');
                      setShrinkage('');
                      setManualTotalKg('');
                      setProdNotes('');
                    }}
                    className="px-3 py-2 text-xs font-semibold text-[#54675B] hover:text-[#111C15]"
                  >
                    Batal Edit
                  </button>
                )}
              </div>
            </form>
          )}

          {/* Two-column layout: Harvest Table + Pre-Order Matcher */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8E5] space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-[#111C15]">Riwayat Panen & Grading</h3>
                  <span className="text-[11px] text-[#627569] font-mono tabular-nums">
                    {displayedProduction.length} catatan
                  </span>
                </div>
                <CompactFilterToolbar
                  search={harvestSearch}
                  onSearchChange={setHarvestSearch}
                  searchPlaceholder="Cari siklus, catatan panen..."
                  sortOptions={HARVEST_COMPACT_SORT_OPTIONS}
                  sortValue={harvestSortBy}
                  defaultSortValue="date_desc"
                  onSortChange={setHarvestSortBy}
                  filters={[
                    {
                      key: 'cycle',
                      label: 'Siklus Produksi',
                      type: 'select',
                      defaultValue: 'ALL',
                      options: [
                        { value: 'ALL', label: 'Semua Siklus' },
                        ...cycles.map((c) => ({ value: c.code, label: c.name, badge: c.code })),
                      ],
                    },
                  ]}
                  values={{ cycle: harvestCycleFilter }}
                  onApplyAll={({ values: next, dateFrom, dateTo }) => {
                    setHarvestCycleFilter(next.cycle || 'ALL');
                    setHarvestDateFrom(dateFrom);
                    setHarvestDateTo(dateTo);
                  }}
                  onResetFilters={() => {
                    setHarvestSearch('');
                    setHarvestCycleFilter('ALL');
                    setHarvestDateFrom('');
                    setHarvestDateTo('');
                    setHarvestSortBy('date_desc');
                  }}
                  showDateRange
                  dateFrom={harvestDateFrom}
                  dateTo={harvestDateTo}
                  onDateRangeChange={({ dateFrom, dateTo }) => {
                    setHarvestDateFrom(dateFrom);
                    setHarvestDateTo(dateTo);
                  }}
                  resultCount={displayedProduction.length}
                  totalCount={data.productionLogs.length}
                  countLabel="catatan"
                  rightSlot={
                    <ExcelToolbarMenu
                      importSchema={harvestImportSchema}
                      allowImport={canEdit}
                      filteredCount={displayedProduction.length}
                      totalCount={data.productionLogs.length}
                      onExportFiltered={() =>
                        exportDatasetToExcel(
                          'Panen_Grading',
                          'Panen_Grading',
                          displayedProduction.map((p) => ({
                            Tanggal: p.date,
                            Siklus: p.cycleId,
                            Total_Panen_Kg: p.harvestKg,
                            Grade_A_Kg: p.gradeAKg || 0,
                            Grade_B_Kg: p.gradeBKg || 0,
                            Grade_BS_Kg: p.gradeBsKg || 0,
                            Susut_Kg: p.shrinkageKg || 0,
                            Catatan: p.notes || '',
                          }))
                        )
                      }
                    onPrint={() => {
                      const totKg = displayedProduction.reduce((s, p) => s + p.harvestKg, 0);
                      const totA = displayedProduction.reduce((s, p) => s + (p.gradeAKg || 0), 0);
                      const totSusut = displayedProduction.reduce((s, p) => s + (p.shrinkageKg || 0), 0);
                      openPrintPreview({
                        title: 'Laporan Panen & Grading Harian',
                        subtitle: 'Rekapitulasi hasil panen Grade A, B, BS & susut pascapanen',
                        periodLabel: harvestPeriodBadge
                          ? `${harvestPeriodBadge} · ${displayedProduction.length} Catatan`
                          : `${displayedProduction.length} Catatan Panen`,
                        mode: 'table',
                        paperSize: 'A4',
                        orientation: 'landscape',
                        summaryCards: [
                          { label: 'Total Panen', value: `${formatNumber(totKg, 1)} ${kgUnitSymbol}`, emphasis: 'positive' },
                          { label: 'Total Grade A', value: `${formatNumber(totA, 1)} ${kgUnitSymbol}` },
                          { label: 'Total Susut', value: `${formatNumber(totSusut, 1)} ${kgUnitSymbol}`, emphasis: 'accent' },
                        ],
                        columns: [
                          { key: 'date', label: 'Tanggal' },
                          { key: 'cycle', label: 'Siklus' },
                          { key: 'total', label: `Total (${kgUnitSymbol})`, align: 'right', numeric: true },
                          { key: 'grading', label: 'Grade A / B / BS', align: 'right', numeric: true },
                          { key: 'susut', label: 'Susut', align: 'right', numeric: true },
                          { key: 'notes', label: 'Catatan' },
                        ],
                        rows: displayedProduction.map((p) => ({
                          date: formatDateID(p.date),
                          cycle: p.cycleId,
                          total: formatNumber(p.harvestKg, 1),
                          grading: `${formatNumber(p.gradeAKg || 0, 1)} / ${formatNumber(p.gradeBKg || 0, 1)} / ${formatNumber(p.gradeBsKg || 0, 1)}`,
                          susut: formatNumber(p.shrinkageKg || 0, 1),
                          notes: p.notes || '-',
                        })),
                        totals: [
                          { label: 'Total Panen', value: `${formatNumber(totKg, 1)} ${kgUnitSymbol}`, emphasis: 'positive' },
                        ],
                      });
                    }}
                  />
                  }
                />
              </div>
              <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B] sticky top-0">
                    <tr>
                      <th className="px-4 py-2.5">Tanggal</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                      <th className="px-3 py-2.5 text-right">Grade A/B/BS</th>
                      <th className="px-3 py-2.5 text-right">Susut</th>
                      <th className="px-3 py-2.5">Catatan</th>
                      {canEdit && <th className="px-3 py-2.5 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E5]">
                    {displayedProduction.map((p) => (
                      <tr key={p.id} className="hover:bg-[#FAFBF9]">
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="font-medium text-[#111C15]">{formatDateID(p.date)}</div>
                          <div className="text-[10px] text-[#7A8D81]">{p.cycleId}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-[#0B5D2A]">
                          {formatNumber(p.harvestKg, 1)} {kgUnitSymbol}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#54675B]">
                          {formatNumber(p.gradeAKg || 0, 1)} / {formatNumber(p.gradeBKg || 0, 1)} /{' '}
                          {formatNumber(p.gradeBsKg || 0, 1)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#D98A36]">
                          {formatNumber(p.shrinkageKg || 0, 1)}
                        </td>
                        <td className="px-3 py-2.5 text-[#54675B] max-w-[160px] truncate">
                          {p.notes || '—'}
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2.5 text-right">
                            <RowActionMenu
                              itemLabel={`Panen ${formatDateID(p.date)} (${formatNumber(p.harvestKg, 1)} ${kgUnitSymbol})`}
                              isActive={true}
                              canEdit={true}
                              canToggleActive={false}
                              onEdit={() => startEditProduction(p)}
                              onDelete={() => onDeleteProduction(p.id)}
                            />
                          </td>
                        )}
                      </tr>
                    ))}
                    {displayedProduction.length === 0 && (
                      <tr>
                        <td colSpan={canEdit ? 7 : 6} className="px-4 py-4">
                          <FilterEmptyState
                            title="Tidak ada riwayat panen ditemukan"
                            description={
                              harvestPeriodBadge
                                ? `Tidak ada catatan panen pada rentang ${harvestPeriodBadge}.`
                                : 'Tidak ada riwayat panen yang cocok dengan filter aktif.'
                            }
                            onReset={
                              data.productionLogs.length > 0
                                ? () => {
                                    setHarvestSearch('');
                                    setHarvestCycleFilter('ALL');
                                    setHarvestDateFrom('');
                                    setHarvestDateTo('');
                                  }
                                : undefined
                            }
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Pre-Order & Jadwal Kirim */}
            <div className="lg:col-span-5 bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-[#111C15] inline-flex items-center gap-1.5">
                    <Truck className="w-4 h-4 text-[#0B5D2A]" />
                    Pre-Order & Jadwal Kirim
                  </h3>
                  <p className="text-[11px] text-[#627569]">
                    Cocokkan pesanan pelanggan terhadap estimasi panen 7 hari
                  </p>
                </div>
              </div>

              {canEdit && (
                <form
                  onSubmit={handlePoSubmit}
                  className="p-3.5 rounded-2xl bg-[#F6F8F7] border border-[#E2E8E5] space-y-2.5"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={poDate}
                      onChange={(e) => setPoDate(e.target.value)}
                      required
                      className="px-2.5 py-1.5 text-xs rounded-xl border border-[#DCE5E0] bg-white"
                    />
                    <SearchableDropdown
                      size="sm"
                      value={poGrade}
                      onChange={(v) => handlePoGradeChange(v as PreOrderGrade)}
                      searchPlaceholder="Cari grade..."
                      options={PREORDER_GRADES.map((g) => ({ value: g, label: g }))}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                    <div className="sm:col-span-1">
                      <SearchableSelect
                        label=""
                        placeholder="Pilih pelanggan..."
                        value={poCustomer}
                        onChange={handlePoCustomerChange}
                        options={customers.map((c) => ({
                          value: c.name,
                          label: c.name,
                          sublabel: `${c.code} · ${String(c.meta.channel || 'Pelanggan')}`,
                        }))}
                        allowCustom
                      />
                    </div>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      placeholder={`Qty ${kgUnitSymbol} (${quantityPlaceholder})`}
                      value={poQty}
                      onChange={(e) => setPoQty(e.target.value)}
                      required
                      className="px-2.5 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0] bg-white"
                    />
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      placeholder={`Harga/${kgUnitSymbol}`}
                      value={poPrice}
                      onChange={(e) => setPoPrice(e.target.value)}
                      className="px-2.5 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0] bg-white"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Catatan pengiriman..."
                      value={poNotes}
                      onChange={(e) => setPoNotes(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 text-xs rounded-xl border border-[#DCE5E0] bg-white"
                    />
                    <RippleButton type="submit" disabled={savingPo} className="px-3 py-1.5 text-xs">
                      <Plus className="w-3.5 h-3.5" />
                      Tambah PO
                    </RippleButton>
                  </div>
                </form>
              )}

              <div className="space-y-2 max-h-[300px] overflow-y-auto">
                {(data.preOrders || []).length === 0 ? (
                  <p className="text-xs text-[#7A8D81] text-center py-6">
                    Belum ada jadwal Pre-Order pelanggan.
                  </p>
                ) : (
                  [...(data.preOrders || [])]
                    .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate))
                    .map((po) => (
                      <div
                        key={po.id}
                        className="p-3 rounded-xl border border-[#E2E8E5] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#111C15] truncate">
                            {po.customerName} •{' '}
                            <span className="font-mono tabular-nums text-[#0B5D2A]">
                              {formatNumber(po.qtyKg, 1)} {kgUnitSymbol}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#627569] font-mono tabular-nums">
                            {formatDateID(po.deliveryDate)} • {po.grade} •{' '}
                            {formatIDR(po.qtyKg * po.unitPrice)}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {canEdit ? (
                            <select
                              value={po.status}
                              onChange={(e) =>
                                handleTogglePoStatus(po, e.target.value as PreOrderStatus)
                              }
                              className="text-[11px] font-semibold px-2 py-1 rounded-lg border border-[#DCE5E0] bg-white"
                            >
                              <option value="terjadwal">Terjadwal</option>
                              <option value="terkirim">Terkirim</option>
                              <option value="batal">Batal</option>
                            </select>
                          ) : (
                            <span className="text-[11px] font-semibold capitalize text-[#54675B]">
                              {po.status}
                            </span>
                          )}
                          {canEdit && (
                            <RowActionMenu
                              itemLabel={`PO ${po.customerName} (${formatNumber(po.qtyKg, 1)} ${kgUnitSymbol})`}
                              isActive={po.status !== 'batal'}
                              canEdit={false}
                              toggleActiveLabel={po.status === 'terjadwal' ? 'Tandai Terkirim' : 'Aktifkan Terjadwal'}
                              onToggleActive={() =>
                                handleTogglePoStatus(
                                  po,
                                  po.status === 'terjadwal' ? 'terkirim' : 'terjadwal'
                                )
                              }
                              onDelete={() => onDeletePreOrder(po.id)}
                            />
                          )}
                        </div>
                      </div>
                    ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: BATCH BAGLOG, RAK & KONTAMINASI ==================== */}
      {activeTab === 'batch' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <button
              type="button"
              onClick={() => openOperationalKpi('activeBaglog')}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-4 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="type-caption text-[#627569]">Total Baglog Aktif</span>
                <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
              </div>
              <div className="type-kpi-value font-mono text-[#111C15] mt-1">
                {formatInteger(batchSummary.totalBaglog)}
              </div>
              <div className="text-[11px] text-[#7A8D81] mt-1">
                {(data.baglogBatches || []).filter((b) => b.status !== 'afkir').length} batch di kumbung
              </div>
            </button>
            <button
              type="button"
              onClick={() => openOperationalKpi('survivalRate')}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-4 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="type-caption text-[#627569]">Survival Rate Baglog</span>
                <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
              </div>
              <div
                className={`type-kpi-value font-mono mt-1 ${
                  batchSummary.survivalRate >= 95 ? 'text-[#0B5D2A]' : 'text-[#D98A36]'
                }`}
              >
                {batchSummary.survivalRate.toFixed(1)}%
              </div>
              <div className="text-[11px] text-[#7A8D81] mt-1">Target sehat ≥ 95%</div>
            </button>
            <button
              type="button"
              onClick={() => openOperationalKpi('contamCount')}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-4 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="type-caption text-[#627569]">Total Kontaminasi / Afkir</span>
                <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
              </div>
              <div className="type-kpi-value font-mono text-[#B91C1C] mt-1">
                {formatInteger(batchSummary.totalContam)} pcs
              </div>
              <div className="text-[11px] text-[#7A8D81] mt-1">
                {(data.contaminationLogs || []).length} kejadian tercatat
              </div>
            </button>
            <button
              type="button"
              onClick={() => openOperationalKpi('nearAfkir')}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-4 transition-all"
            >
              <div className="flex items-center justify-between">
                <span className="type-caption text-[#627569]">Batch Mendekati Afkir</span>
                <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
              </div>
              <div className="type-kpi-value font-mono text-[#D98A36] mt-1">
                {batchSummary.nearAfkir} batch
              </div>
              <div className="text-[11px] text-[#7A8D81] mt-1">Dalam rentang ≤ 14 hari</div>
            </button>
          </div>

          {canEdit && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Add Batch Form */}
              <form
                onSubmit={handleBatchSubmit}
                className="lg:col-span-7 bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3"
              >
                <h3 className="text-sm font-bold text-[#111C15]">Registrasi Batch Baglog & Rak</h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <input
                    type="text"
                    placeholder="Kode Batch (BGL-03)"
                    value={batchCode}
                    onChange={(e) => setBatchCode(e.target.value)}
                    required
                    className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                  />
                  <input
                    type="text"
                    placeholder="Rak (Rak C1-C2)"
                    value={batchRack}
                    onChange={(e) => setBatchRack(e.target.value)}
                    required
                    className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                  />
                  <div>
                    <SearchableSelect
                      label=""
                      placeholder="Supplier Baglog (Vendor)"
                      value={batchSupplier}
                      onChange={handleBatchSupplierChange}
                      options={vendors.map((v) => ({
                        value: v.name,
                        label: v.name,
                        sublabel: `${v.code} · ${String(v.meta.specialty || 'Vendor')}`,
                      }))}
                      allowCustom
                    />
                  </div>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="1"
                    placeholder="Jumlah Baglog"
                    value={batchCount}
                    onChange={(e) => setBatchCount(e.target.value)}
                    required
                    className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <SearchableDropdown
                    size="sm"
                    value={batchCycle}
                    onChange={setBatchCycle}
                    placeholder="Siklus"
                    searchPlaceholder="Cari siklus..."
                    options={cycles.map((c) => ({ value: c.code, label: c.code, subtitle: c.name }))}
                  />
                  <input
                    type="date"
                    title="Tanggal Masuk"
                    value={batchStart}
                    onChange={(e) => setBatchStart(e.target.value)}
                    className="px-2.5 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                  />
                  <input
                    type="date"
                    title="Estimasi Afkir"
                    value={batchAfkir}
                    onChange={(e) => setBatchAfkir(e.target.value)}
                    className="px-2.5 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                  />
                  <SearchableDropdown
                    size="sm"
                    value={batchFlush}
                    onChange={setBatchFlush}
                    searchPlaceholder="Cari flush..."
                    options={[1, 2, 3, 4, 5, 6].map((f) => ({
                      value: String(f),
                      label: `Flush ${f}`,
                    }))}
                  />
                  <SearchableDropdown
                    size="sm"
                    value={batchStatus}
                    onChange={(v) => setBatchStatus(v as BaglogBatchStatus)}
                    searchPlaceholder="Cari status..."
                    options={[
                      { value: 'inkubasi', label: 'Inkubasi' },
                      { value: 'produktif', label: 'Produktif' },
                      { value: 'afkir', label: 'Afkir' },
                    ]}
                  />
                </div>
                <div className="flex justify-end">
                  <RippleButton type="submit" disabled={savingBatch}>
                    <Plus className="w-4 h-4" />
                    Simpan Batch
                  </RippleButton>
                </div>
              </form>

              {/* Log Contamination Form */}
              <form
                onSubmit={handleContamSubmit}
                className="lg:col-span-5 bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3"
              >
                <h3 className="text-sm font-bold text-[#111C15] inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-[#D98A36]" />
                  Catat Kontaminasi / Afkir
                </h3>
                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="date"
                    value={contamDate}
                    onChange={(e) => setContamDate(e.target.value)}
                    className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                  />
                  <SearchableDropdown
                    size="sm"
                    value={contamBatchId}
                    onChange={setContamBatchId}
                    placeholder="Pilih batch"
                    searchPlaceholder="Cari batch baglog..."
                    options={(data.baglogBatches || []).map((b) => ({
                      value: b.id,
                      label: `${b.code} (${b.rackCode})`,
                      subtitle: b.cycleId,
                    }))}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <SearchableDropdown
                    size="sm"
                    className="col-span-2"
                    value={contamCause}
                    onChange={(v) => setContamCause(v as ContaminationCause)}
                    searchPlaceholder="Cari penyebab..."
                    options={CONTAMINATION_CAUSES.map((c) => ({ value: c, label: c }))}
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="1"
                    placeholder="Jml Pcs"
                    value={contamCount}
                    onChange={(e) => setContamCount(e.target.value)}
                    required
                    className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Tindakan sanitasi..."
                    value={contamAction}
                    onChange={(e) => setContamAction(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                  />
                  <RippleButton
                    type="submit"
                    disabled={savingContam || (data.baglogBatches || []).length === 0}
                  >
                    Catat
                  </RippleButton>
                </div>
                <DriveAttachmentField
                  label="Foto Kondisi Baglog (Google Drive, Opsional)"
                  value={contamAttachment}
                  onChange={setContamAttachment}
                  driveFolderUrl={data.settings.driveFolderUrl}
                  compact
                />
              </form>
            </div>
          )}

          {/* Batches Table */}
          <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8E5] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#111C15]">Daftar Batch Baglog & Rak Kumbung</h3>
                  <p className="text-[11px] text-[#627569] tabular-nums">
                    {sortedBaglogBatches.length} batch terdaftar
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onOpenQrScanner && (
                    <button
                      type="button"
                      onClick={onOpenQrScanner}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EDF3EF] hover:bg-[#DFECE4] border border-[#CBE0D3] text-xs font-semibold text-[#0B5D2A] transition-colors"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      Scan QR
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setQrPrintInitialIds(undefined);
                      setQrPrintOpen(true);
                    }}
                    disabled={sortedBaglogBatches.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-[#EDF3EF] border border-[#DCE5E0] text-xs font-semibold text-[#0B3D2C] transition-colors disabled:opacity-50"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#0B5D2A]" />
                    Cetak Label QR
                  </button>
                </div>
              </div>
              <CompactFilterToolbar
                search={batchSearch}
                onSearchChange={setBatchSearch}
                searchPlaceholder="Cari kode batch, rak, supplier, siklus..."
                sortOptions={BAGLOG_COMPACT_SORT_OPTIONS}
                sortValue={batchSortBy}
                defaultSortValue="start_desc"
                onSortChange={setBatchSortBy}
                filters={[
                  {
                    key: 'status',
                    label: 'Status Batch',
                    type: 'select',
                    defaultValue: 'ALL',
                    searchable: false,
                    options: [
                      { value: 'ALL', label: 'Semua Status' },
                      { value: 'inkubasi', label: 'Inkubasi' },
                      { value: 'produktif', label: 'Produktif' },
                      { value: 'menurun', label: 'Menurun' },
                      { value: 'afkir', label: 'Afkir' },
                    ],
                  },
                  {
                    key: 'cycle',
                    label: 'Siklus Produksi',
                    type: 'select',
                    defaultValue: 'ALL',
                    options: [
                      { value: 'ALL', label: 'Semua Siklus' },
                      ...cycles.map((c) => ({ value: c.code, label: c.name, badge: c.code })),
                    ],
                  },
                ]}
                values={{ status: batchStatusFilter, cycle: batchCycleFilter }}
                onApplyAll={({ values: next, dateFrom, dateTo }) => {
                  setBatchStatusFilter(next.status || 'ALL');
                  setBatchCycleFilter(next.cycle || 'ALL');
                  setBatchDateFrom(dateFrom);
                  setBatchDateTo(dateTo);
                }}
                onResetFilters={() => {
                  setBatchSearch('');
                  setBatchStatusFilter('ALL');
                  setBatchCycleFilter('ALL');
                  setBatchDateFrom('');
                  setBatchDateTo('');
                  setBatchSortBy('start_desc');
                }}
                showDateRange
                dateFrom={batchDateFrom}
                dateTo={batchDateTo}
                onDateRangeChange={({ dateFrom, dateTo }) => {
                  setBatchDateFrom(dateFrom);
                  setBatchDateTo(dateTo);
                }}
                resultCount={sortedBaglogBatches.length}
                totalCount={(data.baglogBatches || []).length}
                countLabel="batch"
                rightSlot={
                  <ExcelToolbarMenu
                    importSchema={baglogBatchImportSchema}
                    allowImport={canEdit}
                    filteredCount={sortedBaglogBatches.length}
                    totalCount={(data.baglogBatches || []).length}
                  onExportFiltered={() =>
                    exportDatasetToExcel(
                      'Siklus_Baglog',
                      'Batch_Baglog',
                      sortedBaglogBatches.map((b) => {
                        const surv =
                          b.baglogCount > 0
                            ? Math.max(0, ((b.baglogCount - b.contaminatedCount) / b.baglogCount) * 100)
                            : 100;
                        return {
                          Kode_Batch: b.code,
                          Siklus: b.cycleId,
                          Rak_Kumbung: b.rackCode,
                          Supplier: b.supplier,
                          Jumlah_Baglog: b.baglogCount,
                          Terkontaminasi_Afkir: b.contaminatedCount,
                          Survival_Rate_Pct: Number(surv.toFixed(1)),
                          Flush_Ke: b.flushNumber,
                          Tanggal_Masuk: b.startDate,
                          Estimasi_Afkir: b.estimatedAfkirDate,
                          Status: b.status,
                          Catatan: b.notes || '',
                        };
                      })
                    )
                  }
                  onPrint={() =>
                    openPrintPreview({
                      title: 'Laporan Siklus Baglog & Rak Kumbung',
                      subtitle: 'Monitoring populasi baglog, survival rate, flush panen & jadwal afkir',
                      periodLabel: batchPeriodBadge
                        ? `${batchPeriodBadge} · ${sortedBaglogBatches.length} Batch`
                        : `${sortedBaglogBatches.length} Batch Terdaftar`,
                      mode: 'table',
                      paperSize: 'A4',
                      orientation: 'landscape',
                      summaryCards: [
                        { label: 'Total Baglog Aktif', value: formatInteger(batchSummary.totalBaglog) },
                        {
                          label: 'Survival Rate',
                          value: `${batchSummary.survivalRate.toFixed(1)}%`,
                          emphasis: batchSummary.survivalRate >= 95 ? 'positive' : 'accent',
                        },
                        {
                          label: 'Total Kontaminasi',
                          value: `${formatInteger(batchSummary.totalContam)} pcs`,
                          emphasis: 'negative',
                        },
                        { label: 'Mendekati Afkir (≤14 hr)', value: `${batchSummary.nearAfkir} batch` },
                      ],
                      columns: [
                        { key: 'code', label: 'Batch & Rak' },
                        { key: 'supplier', label: 'Supplier' },
                        { key: 'count', label: 'Baglog', align: 'right', numeric: true },
                        { key: 'contam', label: 'Afkir/Kontam', align: 'right', numeric: true },
                        { key: 'surv', label: 'Survival', align: 'right', numeric: true },
                        { key: 'flush', label: 'Flush', align: 'center' },
                        { key: 'afkir', label: 'Est. Afkir' },
                        { key: 'status', label: 'Status' },
                      ],
                      rows: sortedBaglogBatches.map((b) => {
                        const surv =
                          b.baglogCount > 0
                            ? Math.max(0, ((b.baglogCount - b.contaminatedCount) / b.baglogCount) * 100)
                            : 100;
                        return {
                          code: `${b.code} (${b.rackCode} · ${b.cycleId})`,
                          supplier: b.supplier || '-',
                          count: formatInteger(b.baglogCount),
                          contam: formatInteger(b.contaminatedCount),
                          surv: `${surv.toFixed(1)}%`,
                          flush: `Flush ${b.flushNumber}`,
                          afkir: formatDateID(b.estimatedAfkirDate),
                          status: b.status.toUpperCase(),
                        };
                      }),
                    })
                  }
                />
                }
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B]">
                  <tr>
                    <th className="px-4 py-2.5">Batch & Rak</th>
                    <th className="px-3 py-2.5">Supplier</th>
                    <th className="px-3 py-2.5 text-right">Baglog</th>
                    <th className="px-3 py-2.5 text-right">Survival</th>
                    <th className="px-3 py-2.5">Flush</th>
                    <th className="px-3 py-2.5">Est. Afkir</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5]">
                  {sortedBaglogBatches.map((b) => {
                    const surv =
                      b.baglogCount > 0
                        ? Math.max(0, ((b.baglogCount - b.contaminatedCount) / b.baglogCount) * 100)
                        : 100;
                    return (
                      <tr key={b.id} className="hover:bg-[#FAFBF9]">
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-[#111C15]">{b.code}</div>
                          <div className="text-[11px] text-[#627569]">
                            {b.rackCode} • {b.cycleId}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-[#54675B]">{b.supplier}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          <div className="font-semibold text-[#111C15]">
                            {formatInteger(b.baglogCount)}
                          </div>
                          <div className="text-[10px] text-[#B91C1C]">
                            -{formatInteger(b.contaminatedCount)} afkir
                          </div>
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold ${
                            surv >= 95 ? 'text-[#0B5D2A]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {surv.toFixed(1)}%
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums">
                          <div className="inline-flex items-center gap-1.5">
                            <span>Flush {b.flushNumber}</span>
                            {canEdit && b.flushNumber < 6 && b.status !== 'afkir' && (
                              <button
                                type="button"
                                onClick={() =>
                                  onSaveBaglogBatch(
                                    {
                                      ...b,
                                      flushNumber: b.flushNumber + 1,
                                      updatedAt: new Date().toISOString(),
                                    },
                                    false
                                  )
                                }
                                className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-[#EEF6F0] text-[#0B5D2A] hover:bg-[#DCEEE2]"
                              >
                                +1
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums text-[#54675B]">
                          {formatDateID(b.estimatedAfkirDate)}
                        </td>
                        <td className="px-3 py-2.5">
                          {canEdit ? (
                            <select
                              value={b.status}
                              onChange={(e) =>
                                onSaveBaglogBatch(
                                  {
                                    ...b,
                                    status: e.target.value as BaglogBatchStatus,
                                    updatedAt: new Date().toISOString(),
                                  },
                                  false
                                )
                              }
                              className="text-[11px] font-semibold px-2 py-1 rounded-lg border border-[#DCE5E0] bg-white"
                            >
                              <option value="inkubasi">Inkubasi</option>
                              <option value="produktif">Produktif</option>
                              <option value="afkir">Afkir</option>
                            </select>
                          ) : (
                            <span className="capitalize font-semibold text-[#54675B]">{b.status}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {canEdit ? (
                            <RowActionMenu
                              itemLabel={`Batch ${b.code} (${b.rackCode})`}
                              isActive={b.status !== 'afkir'}
                              canEdit={false}
                              extraActions={[
                                {
                                  label: 'Cetak 1 Label QR',
                                  icon: <QrCode className="w-3.5 h-3.5" />,
                                  tone: 'green',
                                  onClick: () => {
                                    setQrPrintInitialIds([b.id]);
                                    setQrPrintOpen(true);
                                  },
                                },
                                ...(onOpenQuickBatch
                                  ? [
                                      {
                                        label: 'Aksi Cepat Batch',
                                        icon: <Zap className="w-3.5 h-3.5" />,
                                        tone: 'amber' as const,
                                        onClick: () => onOpenQuickBatch(b),
                                      },
                                    ]
                                  : []),
                              ]}
                              onPrintDetail={() => openBaglogBatchDetailPrint(b)}
                              printDetailLabel="Cetak Detail Batch"
                              toggleActiveLabel={b.status !== 'afkir' ? 'Nonaktifkan (Afkir)' : 'Aktifkan (Produktif)'}
                              onToggleActive={() =>
                                onSaveBaglogBatch(
                                  {
                                    ...b,
                                    status: b.status !== 'afkir' ? 'afkir' : 'produktif',
                                    updatedAt: new Date().toISOString(),
                                  },
                                  false
                                )
                              }
                              onDelete={() => onDeleteBaglogBatch(b.id)}
                            />
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setQrPrintInitialIds([b.id]);
                                  setQrPrintOpen(true);
                                }}
                                title={`Cetak Label QR ${b.code}`}
                                className="p-1.5 rounded-lg text-[#54675B] hover:text-[#0B5D2A] hover:bg-[#F2F6F4] transition-colors"
                              >
                                <QrCode className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openBaglogBatchDetailPrint(b)}
                                title={`Cetak Detail Batch ${b.code}`}
                                className="p-1.5 rounded-lg text-[#54675B] hover:text-[#0B5D2A] hover:bg-[#F2F6F4] transition-colors"
                              >
                                <Printer className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {sortedBaglogBatches.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-4">
                        <FilterEmptyState
                          title="Tidak ada batch baglog ditemukan"
                          description="Tidak ada data batch baglog yang cocok dengan filter aktif."
                          onReset={
                            (data.baglogBatches || []).length > 0
                              ? () => {
                                  setBatchSearch('');
                                  setBatchStatusFilter('ALL');
                                  setBatchCycleFilter('ALL');
                                  setBatchDateFrom('');
                                  setBatchDateTo('');
                                }
                              : undefined
                          }
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Contamination Log + Cause Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E2E8E5] space-y-3">
                <h3 className="text-sm font-bold text-[#111C15]">Riwayat Log Kontaminasi</h3>
                <CompactFilterToolbar
                  search={contamSearch}
                  onSearchChange={setContamSearch}
                  searchPlaceholder="Cari batch, rak, penyebab, tindakan..."
                  sortOptions={CONTAM_COMPACT_SORT_OPTIONS}
                  sortValue={contamSortBy}
                  defaultSortValue="date_desc"
                  onSortChange={setContamSortBy}
                  filters={[
                    {
                      key: 'cause',
                      label: 'Penyebab Kontaminasi',
                      type: 'select',
                      defaultValue: 'ALL',
                      options: [
                        { value: 'ALL', label: 'Semua Penyebab' },
                        ...CONTAMINATION_CAUSES.map((c) => ({ value: c, label: c })),
                      ],
                    },
                  ]}
                  values={{ cause: contamCauseFilter }}
                  onApplyAll={({ values: next, dateFrom, dateTo }) => {
                    setContamCauseFilter(next.cause || 'ALL');
                    setContamDateFrom(dateFrom);
                    setContamDateTo(dateTo);
                  }}
                  onResetFilters={() => {
                    setContamSearch('');
                    setContamCauseFilter('ALL');
                    setContamDateFrom('');
                    setContamDateTo('');
                    setContamSortBy('date_desc');
                  }}
                  showDateRange
                  dateFrom={contamDateFrom}
                  dateTo={contamDateTo}
                  onDateRangeChange={({ dateFrom, dateTo }) => {
                    setContamDateFrom(dateFrom);
                    setContamDateTo(dateTo);
                  }}
                  resultCount={sortedContamLogs.length}
                  totalCount={(data.contaminationLogs || []).length}
                  countLabel="kejadian"
                  rightSlot={
                    <ExcelToolbarMenu
                      allowImport={false}
                      filteredCount={sortedContamLogs.length}
                    onExportFiltered={() =>
                      exportDatasetToExcel(
                        'Log_Kontaminasi_Baglog',
                        'Kontaminasi',
                        sortedContamLogs.map((c) => ({
                          Tanggal: c.date,
                          Kode_Batch: c.batchCode,
                          Rak: c.rackCode,
                          Penyebab: c.cause,
                          Jumlah_Pcs: c.count,
                          Tindakan: c.actionTaken || '',
                        }))
                      )
                    }
                    onPrint={() =>
                      openPrintPreview({
                        title: 'Laporan Log Kontaminasi Baglog',
                        subtitle: 'Catatan kejadian kontaminasi dan tindakan sanitasi kumbung',
                        periodLabel: contamPeriodBadge
                          ? `${contamPeriodBadge} · ${sortedContamLogs.length} Kejadian`
                          : `${sortedContamLogs.length} Kejadian Tercatat`,
                        mode: 'table',
                        paperSize: 'A4',
                        orientation: 'portrait',
                        columns: [
                          { key: 'date', label: 'Tanggal' },
                          { key: 'batch', label: 'Batch & Rak' },
                          { key: 'cause', label: 'Penyebab' },
                          { key: 'count', label: 'Jumlah', align: 'right', numeric: true },
                          { key: 'action', label: 'Tindakan Sanitasi' },
                        ],
                        rows: sortedContamLogs.map((c) => ({
                          date: formatDateID(c.date),
                          batch: `${c.batchCode} (${c.rackCode})`,
                          cause: c.cause,
                          count: `${formatInteger(c.count)} pcs`,
                          action: c.actionTaken || '-',
                        })),
                        totals: [
                          {
                            label: 'Total Baglog Terkontaminasi',
                            value: `${formatInteger(sortedContamLogs.reduce((s, c) => s + c.count, 0))} pcs`,
                            emphasis: 'negative',
                          },
                        ],
                      })
                    }
                  />
                  }
                />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B]">
                    <tr>
                      <th className="px-4 py-2.5">Tanggal</th>
                      <th className="px-3 py-2.5">Batch</th>
                      <th className="px-3 py-2.5">Penyebab</th>
                      <th className="px-3 py-2.5 text-right">Jumlah</th>
                      <th className="px-3 py-2.5">Tindakan</th>
                      {canEdit && <th className="px-3 py-2.5 text-right">Aksi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E5]">
                    {sortedContamLogs.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-2.5 whitespace-nowrap">{formatDateID(c.date)}</td>
                        <td className="px-3 py-2.5 font-semibold text-[#111C15]">
                          {c.batchCode} <span className="text-[#7A8D81]">({c.rackCode})</span>
                        </td>
                        <td className="px-3 py-2.5 text-[#B91C1C] font-medium">{c.cause}</td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold">
                          {formatInteger(c.count)}
                        </td>
                        <td className="px-3 py-2.5 text-[#54675B]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{c.actionTaken || '—'}</span>
                            {c.attachmentUrl && <AttachmentBadgeLink url={c.attachmentUrl} />}
                          </div>
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2.5 text-right">
                            <RowActionMenu
                              itemLabel={`Kontaminasi ${c.batchCode} (${c.count} pcs)`}
                              canEdit={false}
                              canToggleActive={false}
                              onDelete={() => onDeleteContamination(c.id)}
                            />
                          </td>
                        )}
                      </tr>
                    ))}
                    {sortedContamLogs.length === 0 && (
                      <tr>
                        <td colSpan={canEdit ? 6 : 5} className="px-4 py-4">
                          <FilterEmptyState
                            title="Tidak ada log kontaminasi ditemukan"
                            description="Tidak ada catatan kontaminasi yang cocok dengan filter aktif."
                            onReset={
                              (data.contaminationLogs || []).length > 0
                                ? () => {
                                    setContamSearch('');
                                    setContamCauseFilter('ALL');
                                    setContamDateFrom('');
                                    setContamDateTo('');
                                  }
                                : undefined
                            }
                          />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-4 bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-[#111C15]">Distribusi Penyebab Kontaminasi</h3>
              {batchSummary.causeList.length === 0 ? (
                <p className="text-xs text-[#7A8D81]">Belum ada catatan kontaminasi.</p>
              ) : (
                <div className="space-y-2.5">
                  {batchSummary.causeList.map(([cause, count]) => (
                    <div key={cause} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#111C15] font-medium">{cause}</span>
                        <span className="font-mono tabular-nums font-bold text-[#B91C1C]">
                          {formatInteger(count)} pcs
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#F1F5F2] overflow-hidden">
                        <div
                          className="h-full bg-[#D98A36] rounded-full"
                          style={{
                            width: `${Math.min(
                              100,
                              batchSummary.totalContam > 0 ? (count / batchSummary.totalContam) * 100 : 100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: IKLIM C & RH ==================== */}
      {activeTab === 'iklim' && (
        <ClimatePage
          data={data}
          role={role}
          userUid={userUid}
          onSave={onSaveClimate}
          onBulkImport={onBulkImportClimate}
          onDelete={onDeleteClimate}
        />
      )}

      {/* ==================== TAB 4: SOP & SANITASI ==================== */}
      {activeTab === 'sop' && role !== 'investor' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-bold text-[#111C15]">Checklist SOP & Sanitasi Harian</h2>
              <p className="text-xs text-[#627569]">
                Tandai penyelesaian misting, sanitasi rak, kontrol hama, dan serah terima shift
              </p>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="date"
                value={sopDate}
                onChange={(e) => setSopDate(e.target.value)}
                className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0] bg-white font-mono"
              />
              <div className="text-right">
                <div className="text-xs font-mono tabular-nums font-bold text-[#0B5D2A]">
                  {completedSopCount}/{activeSopTasks.length} Selesai ({sopCompletionPct}%)
                </div>
                <div className="w-32 h-1.5 rounded-full bg-[#E2E8E5] overflow-hidden mt-1">
                  <div
                    className="h-full bg-[#0B5D2A] rounded-full transition-all duration-300"
                    style={{ width: `${sopCompletionPct}%` }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
            <CompactFilterToolbar
              search={sopSearch}
              onSearchChange={setSopSearch}
              searchPlaceholder="Cari judul tugas SOP, PIC, jadwal..."
              sortOptions={SOP_COMPACT_SORT_OPTIONS}
              sortValue={sopSortBy}
              defaultSortValue="schedule_asc"
              onSortChange={setSopSortBy}
              filters={[
                {
                  key: 'category',
                  label: 'Kategori SOP',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Kategori' },
                    ...SOP_CATEGORIES.map((c) => ({ value: c, label: c })),
                  ],
                },
                {
                  key: 'done',
                  label: 'Status Harian',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Status' },
                    { value: 'DONE', label: 'Selesai' },
                    { value: 'PENDING', label: 'Belum Selesai' },
                  ],
                },
              ]}
              values={{ category: sopCatFilter, done: sopDoneFilter }}
              onApplyFilters={(next) => {
                setSopCatFilter(next.category || 'ALL');
                setSopDoneFilter(next.done || 'ALL');
              }}
              onResetFilters={() => {
                setSopSearch('');
                setSopCatFilter('ALL');
                setSopDoneFilter('ALL');
                setSopSortBy('schedule_asc');
              }}
              resultCount={
                activeSopTasks.filter((t) => {
                  if (sopCatFilter !== 'ALL' && t.category !== sopCatFilter) return false;
                  const done = t.completedDates.includes(sopDate);
                  if (sopDoneFilter === 'DONE' && !done) return false;
                  if (sopDoneFilter === 'PENDING' && done) return false;
                  const q = sopSearch.trim().toLowerCase();
                  if (q && !`${t.title} ${t.assignedTo} ${t.scheduleTime} ${t.category}`.toLowerCase().includes(q)) {
                    return false;
                  }
                  return true;
                }).length
              }
              totalCount={activeSopTasks.length}
              countLabel="tugas SOP"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {SOP_CATEGORIES.filter((cat) => sopCatFilter === 'ALL' || cat === sopCatFilter).map((cat) => {
              const q = sopSearch.trim().toLowerCase();
              const list = activeSopTasks
                .filter((t) => {
                  if (t.category !== cat) return false;
                  const done = t.completedDates.includes(sopDate);
                  if (sopDoneFilter === 'DONE' && !done) return false;
                  if (sopDoneFilter === 'PENDING' && done) return false;
                  if (q && !`${t.title} ${t.assignedTo} ${t.scheduleTime}`.toLowerCase().includes(q)) return false;
                  return true;
                })
                .sort((a, b) => {
                  if (sopSortBy === 'title_asc') return compareNatural(a.title, b.title);
                  if (sopSortBy === 'status_asc') {
                    const aDone = a.completedDates.includes(sopDate) ? 1 : 0;
                    const bDone = b.completedDates.includes(sopDate) ? 1 : 0;
                    return compareNumbers(aDone, bDone) || compareNatural(a.scheduleTime, b.scheduleTime);
                  }
                  return compareNatural(a.scheduleTime, b.scheduleTime);
                });
              return (
                <div key={cat} className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#111C15]">{cat}</h3>
                    <span className="text-[11px] font-mono tabular-nums text-[#627569]">
                      {list.filter((t) => t.completedDates.includes(sopDate)).length}/{list.length}
                    </span>
                  </div>
                  {list.length === 0 ? (
                    <p className="text-xs text-[#7A8D81]">Belum ada item SOP di kategori ini.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {list.map((task) => {
                        const checked = task.completedDates.includes(sopDate);
                        return (
                          <div
                            key={task.id}
                            className={`p-3 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                              checked
                                ? 'bg-[#F2FBF5] border-[#CBE4D4]'
                                : 'bg-[#FAFBF9] border-[#E2E8E5]'
                            }`}
                          >
                            <CheckToggle
                              checked={checked}
                              onChange={(val) => handleToggleSopDate(task, val)}
                              disabled={!canEdit}
                              label={task.title}
                              description={`${task.scheduleTime} • PIC: ${task.assignedTo}`}
                            />
                            {canEdit && (
                              <RowActionMenu
                                itemLabel={`SOP ${task.title}`}
                                isActive={task.active}
                                canEdit={false}
                                onToggleActive={() =>
                                  onSaveSopTask(
                                    { ...task, active: !task.active, updatedAt: new Date().toISOString() },
                                    false
                                  )
                                }
                                onDelete={() => onDeleteSopTask(task.id)}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {canEdit && (
            <form
              onSubmit={handleAddSopTask}
              className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3"
            >
              <h3 className="text-sm font-bold text-[#111C15]">Tambah Tugas SOP Baru</h3>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <input
                  type="text"
                  placeholder="Nama tugas SOP harian"
                  value={sopTitle}
                  onChange={(e) => setSopTitle(e.target.value)}
                  required
                  className="sm:col-span-2 px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <SearchableDropdown
                  size="sm"
                  value={sopCat}
                  onChange={(v) => setSopCat(v as SopCategory)}
                  searchPlaceholder="Cari kategori SOP..."
                  options={SOP_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
                <input
                  type="text"
                  placeholder="Jadwal (07:00 WIB)"
                  value={sopTime}
                  onChange={(e) => setSopTime(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <input
                  type="text"
                  placeholder="PIC / Penanggung Jawab"
                  value={sopAssignee}
                  onChange={(e) => setSopAssignee(e.target.value)}
                  className="flex-1 max-w-xs px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <RippleButton type="submit">
                  <Plus className="w-4 h-4" />
                  Tambah SOP
                </RippleButton>
              </div>
            </form>
          )}
        </div>
      )}

      {/* ==================== TAB 5: ABSEN & UPAH ==================== */}
      {activeTab === 'absen' && role !== 'investor' && (
        <AttendancePage
          data={data}
          role={role}
          userUid={userUid}
          onSaveAttendance={onSaveAttendance}
          onDeleteAttendance={onDeleteAttendance}
          onPayWageTransaction={onPayWageTransaction}
        />
      )}

      {/* ==================== OPTIONAL: BAGLOG MANDIRI ==================== */}
      {activeTab === 'baglog' && optionalMods.baglogProduction && role !== 'investor' && (
        <div className="space-y-5">
          {canEdit && (
            <form
              onSubmit={handleAddBaglogProd}
              className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-[#111C15]">
                    Produksi Baglog Mandiri (Resep & HPP)
                  </h2>
                  <p className="text-xs text-[#627569]">
                    Hitung HPP/baglog otomatis dan pantau tahapan Press → Sterilisasi → Inokulasi → Inkubasi → Kumbung
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums font-bold text-[#0B5D2A]">
                  Est. HPP:{' '}
                  {parseLocalizedDecimal(bpQty, 0) > 0
                    ? formatIDR(
                        preserveNumericPrecision(
                          parseLocalizedDecimal(bpCost, 0) / parseLocalizedDecimal(bpQty, 1),
                          3
                        )
                      )
                    : formatIDR(0)}
                  /baglog
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                <input
                  type="text"
                  placeholder="Kode (BP-01)"
                  value={bpCode}
                  onChange={(e) => setBpCode(e.target.value)}
                  required
                  className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="Qty Baglog"
                  value={bpQty}
                  onChange={(e) => setBpQty(e.target.value)}
                  required
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={`Serbuk (KG) ${quantityPlaceholder}`}
                  value={bpSawdust}
                  onChange={(e) => setBpSawdust(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={`Dedak (KG) ${quantityPlaceholder}`}
                  value={bpBran}
                  onChange={(e) => setBpBran(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={`Kapur (KG) ${quantityPlaceholder}`}
                  value={bpLime}
                  onChange={(e) => setBpLime(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="Bibit (Botol)"
                  value={bpSpawn}
                  onChange={(e) => setBpSpawn(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="Total Biaya (Rp)"
                  value={bpCost}
                  onChange={(e) => setBpCost(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div className="flex justify-end">
                <RippleButton type="submit">
                  <Plus className="w-4 h-4" />
                  Mulai Batch Produksi
                </RippleButton>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
            <CompactFilterToolbar
              search={bpSearch}
              onSearchChange={setBpSearch}
              searchPlaceholder="Cari kode batch baglog mandiri..."
              sortOptions={BAGLOG_PROD_COMPACT_SORT_OPTIONS}
              sortValue={bpSortBy}
              defaultSortValue="date_desc"
              onSortChange={setBpSortBy}
              filters={[
                {
                  key: 'stage',
                  label: 'Tahapan Produksi',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Tahapan' },
                    ...BAGLOG_STAGES.map((st) => ({ value: st, label: st })),
                  ],
                },
              ]}
              values={{ stage: bpStageFilter }}
              onApplyAll={({ values: next, dateFrom, dateTo }) => {
                setBpStageFilter(next.stage || 'ALL');
                setBpDateFrom(dateFrom);
                setBpDateTo(dateTo);
              }}
              onResetFilters={() => {
                setBpSearch('');
                setBpStageFilter('ALL');
                setBpDateFrom('');
                setBpDateTo('');
                setBpSortBy('date_desc');
              }}
              showDateRange
              dateFrom={bpDateFrom}
              dateTo={bpDateTo}
              onDateRangeChange={({ dateFrom, dateTo }) => {
                setBpDateFrom(dateFrom);
                setBpDateTo(dateTo);
              }}
              resultCount={filteredBaglogProduction.length}
              totalCount={(data.baglogProduction || []).length}
              countLabel="batch produksi"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredBaglogProduction.map((bp) => {
              const stageIdx = BAGLOG_STAGES.indexOf(bp.stage);
              const nextStage = stageIdx < BAGLOG_STAGES.length - 1 ? BAGLOG_STAGES[stageIdx + 1] : null;
              return (
                <div key={bp.id} className="bg-white border border-[#E2E8E5] rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-sm font-bold text-[#111C15]">{bp.batchCode}</div>
                      <div className="text-[11px] text-[#627569] font-mono tabular-nums">
                        {formatDateID(bp.date)} • {formatInteger(bp.qtyBaglog)} baglog • HPP{' '}
                        <span className="font-bold text-[#0B5D2A]">{formatIDR(bp.hppPerBaglog)}</span>/bgl
                      </div>
                    </div>
                    {canEdit && (
                      <RowActionMenu
                        itemLabel={`Produksi Baglog ${bp.batchCode}`}
                        canEdit={false}
                        canToggleActive={false}
                        onDelete={() => onDeleteBaglogProd(bp.id)}
                      />
                    )}
                  </div>
                  <div className="text-[11px] text-[#54675B] font-mono tabular-nums bg-[#F6F8F7] rounded-xl px-3 py-2">
                    Serbuk {bp.sawdustKg}kg • Dedak {bp.branKg}kg • Kapur {bp.limeKg}kg • Bibit{' '}
                    {bp.spawnBottles} btl • Total {formatIDR(bp.totalCost)}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {BAGLOG_STAGES.map((st, idx) => (
                      <span
                        key={st}
                        className={`text-[10px] font-semibold px-2 py-1 rounded-lg ${
                          idx <= stageIdx
                            ? 'bg-[#0B5D2A] text-white'
                            : 'bg-[#F1F5F2] text-[#7A8D81]'
                        }`}
                      >
                        {st}
                      </span>
                    ))}
                  </div>
                  {canEdit && nextStage && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          onSaveBaglogProd(
                            { ...bp, stage: nextStage, updatedAt: new Date().toISOString() },
                            false
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B5D2A] hover:underline"
                      >
                        Lanjut ke {nextStage}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {filteredBaglogProduction.length === 0 && (
              <div className="col-span-full bg-white border border-[#E2E8E5] rounded-2xl">
                <FilterEmptyState
                  title="Tidak ada batch produksi baglog ditemukan"
                  description="Tidak ada data produksi baglog mandiri yang cocok dengan filter aktif."
                  onReset={
                    (data.baglogProduction || []).length > 0
                      ? () => {
                          setBpSearch('');
                          setBpStageFilter('ALL');
                          setBpDateFrom('');
                          setBpDateTo('');
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== OPTIONAL: OLAHAN TURUNAN ==================== */}
      {activeTab === 'olahan' && optionalMods.processedProducts && role !== 'investor' && (
        <div className="space-y-5">
          {canEdit && (
            <form
              onSubmit={handleAddProcessed}
              className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3"
            >
              <h2 className="text-sm font-bold text-[#111C15]">
                Konversi Produk Olahan Turunan (Jamur Krispi / Kaldu / Kering)
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <input
                  type="text"
                  placeholder="Kode Batch (OLH-01)"
                  value={procCode}
                  onChange={(e) => setProcCode(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="text"
                  placeholder="Nama Produk Olahan"
                  value={procName}
                  onChange={(e) => setProcName(e.target.value)}
                  required
                  className="sm:col-span-2 px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="date"
                  title="Tanggal Kedaluwarsa"
                  value={procExpiry}
                  onChange={(e) => setProcExpiry(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={`Input Jamur (KG) ${quantityPlaceholder}`}
                  value={procFreshKg}
                  onChange={(e) => setProcFreshKg(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="Output Pack (Pcs)"
                  value={procPacks}
                  onChange={(e) => setProcPacks(e.target.value)}
                  required
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="Total HPP (Rp)"
                  value={procHpp}
                  onChange={(e) => setProcHpp(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder="Harga Jual / Pack"
                  value={procPrice}
                  onChange={(e) => setProcPrice(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div className="flex justify-end">
                <RippleButton type="submit">
                  <Plus className="w-4 h-4" />
                  Simpan Batch Olahan
                </RippleButton>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8E5] space-y-3">
              <h3 className="text-sm font-bold text-[#111C15]">Daftar Batch Produk Olahan Turunan</h3>
              <CompactFilterToolbar
                search={procSearch}
                onSearchChange={setProcSearch}
                searchPlaceholder="Cari kode batch, nama produk olahan..."
                sortOptions={PROCESSED_COMPACT_SORT_OPTIONS}
                sortValue={procSortBy}
                defaultSortValue="date_desc"
                onSortChange={setProcSortBy}
                onResetFilters={() => {
                  setProcSearch('');
                  setProcDateFrom('');
                  setProcDateTo('');
                  setProcSortBy('date_desc');
                }}
                showDateRange
                dateFrom={procDateFrom}
                dateTo={procDateTo}
                onDateRangeChange={({ dateFrom, dateTo }) => {
                  setProcDateFrom(dateFrom);
                  setProcDateTo(dateTo);
                }}
                resultCount={sortedProcessedProducts.length}
                totalCount={(data.processedProducts || []).length}
                countLabel="batch olahan"
                rightSlot={
                  <ExcelToolbarMenu
                    allowImport={false}
                    filteredCount={sortedProcessedProducts.length}
                  onExportFiltered={() =>
                    exportDatasetToExcel(
                      'Produk_Olahan_Turunan',
                      'Olahan_Turunan',
                      sortedProcessedProducts.map((p) => ({
                        Kode_Batch: p.batchCode,
                        Tanggal: p.date,
                        Nama_Produk: p.productName,
                        Input_Jamur_Kg: p.inputFreshKg,
                        Output_Pack: p.outputPackCount,
                        Kedaluwarsa: p.expiryDate,
                        Total_HPP: p.hppTotal,
                        Harga_Per_Pack: p.sellingPricePerPack,
                        Potensi_Omset: p.outputPackCount * p.sellingPricePerPack,
                        Estimasi_Margin: p.outputPackCount * p.sellingPricePerPack - p.hppTotal,
                      }))
                    )
                  }
                  onPrint={() =>
                    openPrintPreview({
                      title: 'Laporan Produksi Produk Olahan Turunan',
                      subtitle: 'Konversi jamur segar ke produk turunan, HPP & estimasi margin',
                      periodLabel: procPeriodBadge
                        ? `${procPeriodBadge} · ${sortedProcessedProducts.length} Batch`
                        : `${sortedProcessedProducts.length} Batch Olahan`,
                      mode: 'table',
                      paperSize: 'A4',
                      orientation: 'landscape',
                      columns: [
                        { key: 'product', label: 'Batch & Produk' },
                        { key: 'conv', label: 'Konversi', align: 'right', numeric: true },
                        { key: 'exp', label: 'Kedaluwarsa' },
                        { key: 'hpp', label: 'Total HPP', align: 'right', numeric: true },
                        { key: 'rev', label: 'Potensi Omset', align: 'right', numeric: true },
                        { key: 'margin', label: 'Est. Margin', align: 'right', numeric: true },
                      ],
                      rows: sortedProcessedProducts.map((p) => {
                        const rev = p.outputPackCount * p.sellingPricePerPack;
                        const margin = rev - p.hppTotal;
                        return {
                          product: `${p.productName} (${p.batchCode})`,
                          conv: `${p.inputFreshKg} KG → ${p.outputPackCount} pack`,
                          exp: formatDateID(p.expiryDate),
                          hpp: formatIDR(p.hppTotal),
                          rev: formatIDR(rev),
                          margin: formatIDR(margin),
                        };
                      }),
                    })
                  }
                />
                }
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B]">
                  <tr>
                    <th className="px-4 py-2.5">Batch & Produk</th>
                    <th className="px-3 py-2.5 text-right">Konversi</th>
                    <th className="px-3 py-2.5">Kedaluwarsa</th>
                    <th className="px-3 py-2.5 text-right">Total HPP</th>
                    <th className="px-3 py-2.5 text-right">Potensi Omset</th>
                    <th className="px-3 py-2.5 text-right">Est. Margin</th>
                    {canEdit && <th className="px-3 py-2.5 text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5]">
                  {sortedProcessedProducts.map((p) => {
                    const rev = p.outputPackCount * p.sellingPricePerPack;
                    const margin = rev - p.hppTotal;
                    const daysToExp = Math.ceil(
                      (new Date(p.expiryDate).getTime() - new Date(getTodayWIB()).getTime()) /
                        86400000
                    );
                    return (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-[#111C15]">{p.productName}</div>
                          <div className="text-[11px] text-[#627569]">
                            {p.batchCode} • {formatDateID(p.date)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {p.inputFreshKg} KG → <span className="font-bold">{p.outputPackCount} pack</span>
                        </td>
                        <td className="px-3 py-2.5 font-mono tabular-nums">
                          <span
                            className={
                              daysToExp <= 14 ? 'text-[#B91C1C] font-bold' : 'text-[#54675B]'
                            }
                          >
                            {formatDateID(p.expiryDate)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {formatIDR(p.hppTotal)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#0B5D2A]">
                          {formatIDR(rev)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold ${
                            margin >= 0 ? 'text-[#0B5D2A]' : 'text-[#B91C1C]'
                          }`}
                        >
                          {formatIDR(margin)}
                        </td>
                        {canEdit && (
                          <td className="px-3 py-2.5 text-right">
                            <RowActionMenu
                              itemLabel={`Olahan ${p.productName} (${p.batchCode})`}
                              canEdit={false}
                              canToggleActive={false}
                              onDelete={() => onDeleteProcessed(p.id)}
                            />
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {sortedProcessedProducts.length === 0 && (
                    <tr>
                      <td colSpan={canEdit ? 7 : 6} className="px-4 py-4">
                        <FilterEmptyState
                          title="Tidak ada batch produk olahan ditemukan"
                          description="Tidak ada data produk olahan turunan yang cocok dengan filter aktif."
                          onReset={
                            (data.processedProducts || []).length > 0
                              ? () => {
                                  setProcSearch('');
                                  setProcDateFrom('');
                                  setProcDateTo('');
                                }
                              : undefined
                          }
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== OPTIONAL: INVENTARIS & MAINTENANCE ==================== */}
      {activeTab === 'inventaris' &&
        (optionalMods.inventoryMaintenance || initialTab === 'inventaris') &&
        role !== 'investor' && (
        <div className="space-y-5">
          {canEdit && (
            <form
              onSubmit={handleAddInventory}
              className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3"
            >
              <h2 className="text-sm font-bold text-[#111C15]">
                Stok Bahan Habis Pakai & Jadwal Servis Mesin
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <input
                  type="text"
                  placeholder="Kode (INV-04)"
                  value={invCode}
                  onChange={(e) => setInvCode(e.target.value)}
                  className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="text"
                  placeholder="Nama Item / Mesin"
                  value={invName}
                  onChange={(e) => setInvName(e.target.value)}
                  required
                  className="sm:col-span-2 px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
                <SearchableDropdown
                  size="sm"
                  value={invCat}
                  onChange={(v) => setInvCat(v as InventoryCategory)}
                  searchPlaceholder="Cari kategori..."
                  options={INVENTORY_CATEGORIES.map((c) => ({ value: c, label: c }))}
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={`Stok (${quantityPlaceholder})`}
                  value={invQty}
                  onChange={(e) => setInvQty(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={`Min. Stok (${quantityPlaceholder})`}
                  value={invMin}
                  onChange={(e) => setInvMin(e.target.value)}
                  className="px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <SearchableDropdown
                    size="sm"
                    className="w-48"
                    value={invSatuanId}
                    onChange={setInvSatuanId}
                    placeholder="Pilih satuan"
                    searchPlaceholder="Cari satuan..."
                    options={invUnitOptions}
                  />
                  <input
                    type="date"
                    title="Jadwal Servis Berikutnya (opsional)"
                    value={invNextService}
                    onChange={(e) => setInvNextService(e.target.value)}
                    className="px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                  />
                </div>
                <RippleButton type="submit">
                  <Plus className="w-4 h-4" />
                  Tambah Item
                </RippleButton>
              </div>
            </form>
          )}

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
            <CompactFilterToolbar
              search={invSearch}
              onSearchChange={setInvSearch}
              searchPlaceholder="Cari kode, nama item/mesin, kategori..."
              sortOptions={INVENTORY_COMPACT_SORT_OPTIONS}
              sortValue={invSortBy}
              defaultSortValue="status_asc"
              onSortChange={setInvSortBy}
              filters={[
                {
                  key: 'category',
                  label: 'Kategori Inventaris',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Kategori' },
                    ...INVENTORY_CATEGORIES.map((c) => ({ value: c, label: c })),
                  ],
                },
                {
                  key: 'stock',
                  label: 'Status Stok',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Status' },
                    { value: 'LOW', label: 'Stok Menipis' },
                    { value: 'SAFE', label: 'Stok Aman' },
                  ],
                },
              ]}
              values={{ category: invCatFilter, stock: invStockFilter }}
              onApplyFilters={(next) => {
                setInvCatFilter(next.category || 'ALL');
                setInvStockFilter(next.stock || 'ALL');
              }}
              onResetFilters={() => {
                setInvSearch('');
                setInvCatFilter('ALL');
                setInvStockFilter('ALL');
                setInvSortBy('status_asc');
              }}
              resultCount={filteredInventoryItems.length}
              totalCount={(data.inventoryItems || []).length}
              countLabel="item gudang"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredInventoryItems.map((item) => {
              const isLow = item.stockQty <= item.minStockQty;
              return (
                <div
                  key={item.id}
                  className={`bg-white border rounded-2xl p-4 space-y-3 ${
                    isLow ? 'border-[#F2C7C7] bg-[#FDF9F9]' : 'border-[#E2E8E5]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] font-mono text-[#627569]">
                        {item.code} • {item.category}
                      </div>
                      <div className="text-sm font-bold text-[#111C15] mt-0.5">{item.name}</div>
                    </div>
                    {isLow ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#B91C1C]">
                        <AlertTriangle className="w-3 h-3" />
                        Stok Menipis
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0B5D2A]">
                        <CheckCircle2 className="w-3 h-3" />
                        Aman
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between bg-[#F6F8F7] rounded-xl px-3 py-2">
                    <div>
                      <div className="text-[10px] text-[#627569]">Stok Aktual / Min</div>
                      <div className="text-base font-bold font-mono tabular-nums text-[#111C15]">
                        {item.stockQty}{' '}
                        <span className="text-xs font-normal text-[#627569]">
                          / {item.minStockQty} {item.unit}
                        </span>
                      </div>
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            onSaveInventory(
                              {
                                ...item,
                                stockQty: Math.max(0, item.stockQty - 1),
                                updatedAt: new Date().toISOString(),
                              },
                              false
                            )
                          }
                          className="p-1.5 rounded-lg bg-white border border-[#DCE5E0] hover:bg-[#EEF6F0]"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onSaveInventory(
                              {
                                ...item,
                                stockQty: item.stockQty + 1,
                                updatedAt: new Date().toISOString(),
                              },
                              false
                            )
                          }
                          className="p-1.5 rounded-lg bg-white border border-[#DCE5E0] hover:bg-[#EEF6F0]"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-[#627569]">
                    <span className="inline-flex items-center gap-1">
                      <Box className="w-3 h-3" />
                      {item.nextServiceDate
                        ? `Servis berikutnya: ${formatDateID(item.nextServiceDate)}`
                        : 'Tidak ada jadwal servis'}
                    </span>
                    {canEdit && (
                      <RowActionMenu
                        itemLabel={`Inventaris ${item.name} (${item.code})`}
                        canEdit={false}
                        canToggleActive={false}
                        onDelete={() => onDeleteInventory(item.id)}
                      />
                    )}
                  </div>
                </div>
              );
            })}
            {filteredInventoryItems.length === 0 && (
              <div className="col-span-full bg-white border border-[#E2E8E5] rounded-2xl">
                <FilterEmptyState
                  title="Tidak ada item gudang ditemukan"
                  description="Tidak ada item inventaris yang cocok dengan filter atau pencarian aktif."
                  onReset={
                    (data.inventoryItems || []).length > 0
                      ? () => {
                          setInvSearch('');
                          setInvCatFilter('ALL');
                          setInvStockFilter('ALL');
                        }
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </div>
      )}

      <UniversalKpiModal
        payload={kpiModal}
        onClose={() => setKpiModal(null)}
        onNavigateRoute={onNavigateRoute}
      />

      <QrLabelPrintModal
        open={qrPrintOpen}
        onClose={() => setQrPrintOpen(false)}
        batches={sortedBaglogBatches}
        initialSelectedIds={qrPrintInitialIds}
        farmName={data.tenant.farmName}
      />
    </div>
  );
}
