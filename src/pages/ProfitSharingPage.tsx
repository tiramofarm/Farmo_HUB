import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import {
  ArrowLeftRight,
  Banknote,
  Calculator,
  CheckCircle2,
  Eye,
  FileCheck2,
  FileDown,
  ImageDown,
  Lock,
  MessageCircle,
  PenTool,
  Printer,
  RefreshCw,
  Save,
  Scale,
  Trash2,
} from 'lucide-react';
import type {
  PaymentMethod,
  ProfitSharingSnapshot,
  ProfitSharingSnapshotStatus,
  ProfitSharingWaterfallConfig,
  Role,
  Transaction,
  WorkspaceData,
} from '../types';
import {
  buildProfitSharingConfirmWaMessage,
  buildWhatIfSimulationWaMessage,
  calculateWaterfallProfitSharing,
  computeWaterfallBaseMetrics,
  DEFAULT_WATERFALL_CONFIG,
  extractInvestorWaterfallConfig,
  type WaterfallBreakdownResult,
} from '../utils/profitSharingEngine';
import {
  formatDateID,
  formatIDR,
  formatInteger,
  formatPercent,
  getTodayWIB,
  parseLocalizedDecimal,
} from '../utils/format';
import { normalizePublicImageUrl } from '../utils/templateDefaults';
import { useDataSync } from '../context/DataSyncContext';
import { CheckToggle } from '../components/CheckToggle';
import { DigitalSignaturePad, SignatureSvgPreview } from '../components/DigitalSignaturePad';
import { Modal } from '../components/Modal';
import { RippleButton } from '../components/RippleButton';
import { SearchableDropdown, type SearchableOption } from '../components/SearchableDropdown';
import { CompactFilterToolbar, type CompactSortOption } from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { isWithinDateRange } from '../utils/dateFilterHelper';
import { WhatsAppPreviewModal, type WhatsAppPreviewPayload } from '../components/WhatsAppPreviewModal';
import { findSettledPaymentStatusMaster } from '../utils/paymentStatusHelper';
import { notify } from '../components/ToastHost';
import { SPRING_TACTILE } from '../utils/motion';

const SNAPSHOT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Terbaru Dibuat', subtitle: 'Terbaru dulu' },
  { value: 'date_asc', label: 'Terlama Dibuat', subtitle: 'Terlama dulu' },
  { value: 'net_desc', label: 'Bersih Investor Tertinggi', subtitle: 'Nominal terbesar' },
  { value: 'net_asc', label: 'Bersih Investor Terendah', subtitle: 'Nominal terkecil' },
  { value: 'investor_asc', label: 'Nama Investor A–Z', subtitle: 'Alfabetis' },
];

interface ProfitSharingPageProps {
  data: WorkspaceData;
  role: Role;
  userUid?: string;
  currentInvestorId: string;
  onSaveProfitSharingSnapshot?: (snapshot: ProfitSharingSnapshot, isNew: boolean) => Promise<void>;
  onDeleteProfitSharingSnapshot?: (snapshotId: string) => Promise<void>;
  onMarkProfitSharingPaidWithPmd?: (
    snapshot: ProfitSharingSnapshot,
    pmdTx: Transaction
  ) => Promise<void>;
  onInvestorConfirmSnapshot?: (
    snapshotId: string,
    patch: { investorSignatureSvgPath: string; investorConfirmedAt: string }
  ) => Promise<void>;
}

type ActiveTab = 'calculator' | 'whatif' | 'snapshots';

const STATUS_BADGE: Record<ProfitSharingSnapshotStatus, { label: string; cls: string }> = {
  DRAFT: {
    label: 'DRAFT',
    cls: 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700',
  },
  SIAP_DIBAGI: {
    label: 'SIAP DIBAGI',
    cls: 'bg-amber-50 text-[#A86217] border border-amber-200 dark:bg-amber-950/50 dark:text-[#F3B562] dark:border-amber-800/60',
  },
  SUDAH_DIBAYAR: {
    label: 'SUDAH DIBAYAR (PMD)',
    cls: 'bg-emerald-50 text-[#0B5D2A] border border-emerald-200 dark:bg-emerald-950/50 dark:text-[#86EFAC] dark:border-emerald-800/60',
  },
};

function WaterfallToggleControls({
  config,
  onChange,
  disabled = false,
  compact = false,
}: {
  config: ProfitSharingWaterfallConfig;
  onChange: (next: ProfitSharingWaterfallConfig) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const { currencyPlaceholder, percentPlaceholder } = useDataSync();
  return (
    <div className={compact ? 'space-y-2.5 text-xs' : 'space-y-3 text-xs'}>
      {/* Rasio Investor vs Pengelola */}
      <div className="grid grid-cols-2 gap-2.5 p-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328]">
        <div>
          <label className="block text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
            Pool Investor (%)
          </label>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min={0}
            max={100}
            placeholder={percentPlaceholder}
            disabled={disabled}
            value={config.investorShareRate}
            onChange={(e) => {
              const v = Math.max(0, Math.min(100, parseLocalizedDecimal(e.target.value, 0)));
              onChange({ ...config, investorShareRate: v, managerShareRate: Math.max(0, 100 - v) });
            }}
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
            Pool Pengelola (%)
          </label>
          <input
            type="number"
            inputMode="decimal"
            step="any"
            disabled
            value={config.managerShareRate}
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#EDF3EF] dark:bg-[#15291E] border border-[#DCE5E0] dark:border-[#1E3328] rounded-lg text-[#54675B]"
          />
        </div>
      </div>

      {/* 1. OPEX */}
      <div className="p-2.5 rounded-xl border border-[#E2E8E5] dark:border-[#1E3328]">
        <CheckToggle
          checked={config.deductOpex}
          disabled={disabled}
          onChange={(checked) => onChange({ ...config, deductOpex: checked })}
          label="1. Potong Biaya Operasional (OPEX)"
        />
      </div>

      {/* 2. Cadangan Baglog */}
      <div className="p-2.5 rounded-xl border border-[#E2E8E5] dark:border-[#1E3328] space-y-2">
        <CheckToggle
          checked={config.deductBaglogReserve}
          disabled={disabled}
          onChange={(checked) => onChange({ ...config, deductBaglogReserve: checked })}
          label="2. Potong Cadangan Reinvestasi Baglog"
        />
        {config.deductBaglogReserve && (
          <div className="pl-7 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              disabled={disabled}
              value={config.baglogReserveMode}
              onChange={(e) =>
                onChange({
                  ...config,
                  baglogReserveMode: e.target.value as 'percent' | 'per_baglog',
                })
              }
              className="px-2.5 py-1.5 text-xs bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-lg"
            >
              <option value="percent">% dari Laba Kotor</option>
              <option value="per_baglog">Rp per Baglog</option>
            </select>
            {config.baglogReserveMode === 'percent' ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min={0}
                  max={100}
                  placeholder={percentPlaceholder}
                  disabled={disabled}
                  value={config.baglogReservePercent}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      baglogReservePercent: Math.max(0, Math.min(100, parseLocalizedDecimal(e.target.value, 0))),
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-lg"
                />
                <span className="text-[#54675B] font-semibold">%</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <span className="text-[#54675B] font-semibold">Rp</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min={0}
                  placeholder={currencyPlaceholder}
                  disabled={disabled}
                  value={config.baglogReservePerBaglog}
                  onChange={(e) =>
                    onChange({
                      ...config,
                      baglogReservePerBaglog: Math.max(0, parseLocalizedDecimal(e.target.value, 0)),
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-lg"
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Penyusutan CAPEX */}
      <div className="p-2.5 rounded-xl border border-[#E2E8E5] dark:border-[#1E3328]">
        <CheckToggle
          checked={config.deductCapexDepreciation}
          disabled={disabled}
          onChange={(checked) => onChange({ ...config, deductCapexDepreciation: checked })}
          label="3. Potong Penyusutan Aset Tetap (CAPEX)"
        />
      </div>

      {/* 4. Zakat */}
      <div className="p-2.5 rounded-xl border border-[#E2E8E5] dark:border-[#1E3328] space-y-2">
        <CheckToggle
          checked={config.deductZakat}
          disabled={disabled}
          onChange={(checked) => onChange({ ...config, deductZakat: checked })}
          label="4. Potong Zakat Usaha / Hasil"
        />
        {config.deductZakat && (
          <div className="pl-7 grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                max={100}
                placeholder={percentPlaceholder}
                disabled={disabled}
                value={config.zakatRate}
                onChange={(e) =>
                  onChange({
                    ...config,
                    zakatRate: Math.max(0, Math.min(100, parseLocalizedDecimal(e.target.value, 0))),
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-lg"
              />
              <span className="text-[#54675B] font-semibold">%</span>
            </div>
            <select
              disabled={disabled}
              value={config.zakatTiming}
              onChange={(e) =>
                onChange({
                  ...config,
                  zakatTiming: e.target.value as 'before_split' | 'after_split',
                })
              }
              className="px-2.5 py-1.5 text-xs bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-lg"
            >
              <option value="before_split">Sebelum Bagi Hasil</option>
              <option value="after_split">Sesudah Bagi Hasil</option>
            </select>
          </div>
        )}
      </div>

      {/* 5. Pengembalian Pokok Modal (PMD) */}
      <div className="p-2.5 rounded-xl border border-[#E2E8E5] dark:border-[#1E3328] space-y-2">
        <CheckToggle
          checked={config.includePrincipalReturn}
          disabled={disabled}
          onChange={(checked) => onChange({ ...config, includePrincipalReturn: checked })}
          label="5. Tambah Pengembalian Pokok Modal (PMD)"
        />
        {config.includePrincipalReturn && (
          <div className="pl-7 flex items-center gap-1.5">
            <span className="text-[#54675B] font-semibold">Rp</span>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              min={0}
              placeholder={currencyPlaceholder}
              disabled={disabled}
              value={config.principalReturnAmount}
              onChange={(e) =>
                onChange({
                  ...config,
                  principalReturnAmount: Math.max(0, parseLocalizedDecimal(e.target.value, 0)),
                })
              }
              className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-lg"
            />
          </div>
        )}
      </div>
    </div>
  );
}

export function ProfitSharingPage({
  data,
  role,
  userUid = '',
  currentInvestorId,
  onSaveProfitSharingSnapshot,
  onDeleteProfitSharingSnapshot,
  onMarkProfitSharingPaidWithPmd,
  onInvestorConfirmSnapshot,
}: ProfitSharingPageProps) {
  const { openPrintPreview, documentTemplate, userName } = useDataSync();
  const [activeTab, setActiveTab] = useState<ActiveTab>('calculator');

  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle' && m.active),
    [data.masterItems]
  );
  const investors = useMemo(() => {
    const all = data.masterItems.filter((m) => m.kind === 'investor' && m.active);
    if (role === 'investor') {
      return currentInvestorId ? all.filter((i) => i.id === currentInvestorId) : [];
    }
    return all;
  }, [data.masterItems, role, currentInvestorId]);

  const [selectedCycle, setSelectedCycle] = useState<string>(cycles[0]?.code || 'ALL');
  const [selectedInvestorId, setSelectedInvestorId] = useState<string>(
    role === 'investor' ? currentInvestorId : investors[0]?.id || ''
  );

  // Keep selectedInvestorId valid when investors load
  useEffect(() => {
    if (role === 'investor' && currentInvestorId) {
      setSelectedInvestorId(currentInvestorId);
    } else if (!selectedInvestorId && investors[0]) {
      setSelectedInvestorId(investors[0].id);
    }
  }, [role, currentInvestorId, investors, selectedInvestorId]);

  const selectedInvestor = useMemo(
    () => investors.find((i) => i.id === selectedInvestorId) || investors[0],
    [investors, selectedInvestorId]
  );

  // Active Calculator Waterfall Config (auto-loaded from Investor Master Data template)
  const [config, setConfig] = useState<ProfitSharingWaterfallConfig>(() =>
    extractInvestorWaterfallConfig(selectedInvestor, data.settings)
  );
  const [periodNotes, setPeriodNotes] = useState('');
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  // What-If Scheme A & B Configs (100% client-side, 0 Firestore calls)
  const [schemeAConfig, setSchemeAConfig] = useState<ProfitSharingWaterfallConfig>(() =>
    extractInvestorWaterfallConfig(selectedInvestor, data.settings)
  );
  const [schemeBConfig, setSchemeBConfig] = useState<ProfitSharingWaterfallConfig>(() => ({
    ...DEFAULT_WATERFALL_CONFIG,
    deductOpex: true,
    deductBaglogReserve: true,
    baglogReserveMode: 'percent',
    baglogReservePercent: 15,
    deductCapexDepreciation: true,
    deductZakat: true,
    zakatRate: data.settings.zakatRate ?? 2.5,
    zakatTiming: 'before_split',
    investorShareRate: data.settings.investorShareRate ?? 50,
    managerShareRate: data.settings.managerShareRate ?? 50,
  }));

  useEffect(() => {
    if (selectedInvestor) {
      const tpl = extractInvestorWaterfallConfig(selectedInvestor, data.settings);
      setConfig(tpl);
      setSchemeAConfig(tpl);
    }
  }, [selectedInvestor?.id]);

  // Snapshot preview, signature, and PMD payment modals
  const [previewSnapshot, setPreviewSnapshot] = useState<ProfitSharingSnapshot | null>(null);
  const [editingSig, setEditingSig] = useState(false);
  const [sigDraft, setSigDraft] = useState('');
  const [signerNameDraft, setSignerNameDraft] = useState('');
  const [savingSig, setSavingSig] = useState(false);

  const [payModalSnapshot, setPayModalSnapshot] = useState<ProfitSharingSnapshot | null>(null);
  const [payDate, setPayDate] = useState(() => getTodayWIB());
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Transfer');
  const [payingPmd, setPayingPmd] = useState(false);

  const [waPreview, setWaPreview] = useState<WhatsAppPreviewPayload | null>(null);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [snapSearch, setSnapSearch] = useState('');
  const [snapSort, setSnapSort] = useState('date_desc');
  const [snapStatus, setSnapStatus] = useState('ALL');
  const [snapInvestor, setSnapInvestor] = useState('ALL');
  const [snapCycle, setSnapCycle] = useState('ALL');
  const [snapScheme, setSnapScheme] = useState('ALL');
  const [snapDateFrom, setSnapDateFrom] = useState('');
  const [snapDateTo, setSnapDateTo] = useState('');

  const cycleTx = useMemo(
    () =>
      selectedCycle === 'ALL'
        ? data.transactions
        : data.transactions.filter((t) => t.cycleId === selectedCycle),
    [data.transactions, selectedCycle]
  );

  const baseMetrics = useMemo(
    () =>
      computeWaterfallBaseMetrics({
        transactions: cycleTx,
        allTransactions: data.transactions,
        masterItems: data.masterItems,
        settings: data.settings,
        cycleId: selectedCycle,
        investorId: selectedInvestor?.id || '',
      }),
    [cycleTx, data.transactions, data.masterItems, data.settings, selectedCycle, selectedInvestor?.id]
  );

  const calcResult = useMemo(
    () => calculateWaterfallProfitSharing(baseMetrics, config),
    [baseMetrics, config]
  );

  const schemeAResult = useMemo(
    () => calculateWaterfallProfitSharing(baseMetrics, schemeAConfig),
    [baseMetrics, schemeAConfig]
  );
  const schemeBResult = useMemo(
    () => calculateWaterfallProfitSharing(baseMetrics, schemeBConfig),
    [baseMetrics, schemeBConfig]
  );

  const selectedCycleLabel = useMemo(() => {
    if (selectedCycle === 'ALL') return 'Semua Siklus';
    return cycles.find((c) => c.code === selectedCycle)?.name || selectedCycle;
  }, [selectedCycle, cycles]);

  const snapshots = useMemo(() => {
    const raw = data.profitSharingSnapshots || [];
    const visible =
      role === 'investor'
        ? currentInvestorId
          ? raw.filter((s) => s.investorId === currentInvestorId)
          : []
        : raw;
    return [...visible].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [data.profitSharingSnapshots, role, currentInvestorId]);

  const filteredSnapshots = useMemo(() => {
    const q = snapSearch.trim().toLowerCase();
    return snapshots
      .filter((s) => {
        if (snapStatus !== 'ALL' && s.status !== snapStatus) return false;
        if (snapInvestor !== 'ALL' && s.investorId !== snapInvestor) return false;
        if (snapCycle !== 'ALL' && (s.cycleId || 'ALL') !== snapCycle) return false;
        if (snapScheme === 'WITH_OPEX' && !s.config?.deductOpex) return false;
        if (snapScheme === 'WITH_BAGLOG' && !s.config?.deductBaglogReserve) return false;
        if (snapScheme === 'WITH_ZAKAT' && !s.config?.deductZakat) return false;
        if (snapScheme === 'WITH_PMD' && !s.config?.includePrincipalReturn) return false;
        const refDate = s.createdAt || s.dateTo || s.dateFrom || '';
        if (!isWithinDateRange(refDate, snapDateFrom, snapDateTo)) return false;
        if (q) {
          const hay = `${s.investorName} ${s.investorCode} ${s.periodLabel} ${s.pmdTxNumber || ''} ${s.notes || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (snapSort) {
          case 'date_asc':
            return (a.createdAt || '').localeCompare(b.createdAt || '');
          case 'net_desc':
            return b.netPayableToInvestor - a.netPayableToInvestor;
          case 'net_asc':
            return a.netPayableToInvestor - b.netPayableToInvestor;
          case 'investor_asc':
            return a.investorName.localeCompare(b.investorName, 'id');
          case 'date_desc':
          default:
            return (b.createdAt || '').localeCompare(a.createdAt || '');
        }
      });
  }, [
    snapshots,
    snapSearch,
    snapSort,
    snapStatus,
    snapInvestor,
    snapCycle,
    snapScheme,
    snapDateFrom,
    snapDateTo,
  ]);

  const resetSnapshotFilters = () => {
    setSnapSearch('');
    setSnapStatus('ALL');
    setSnapInvestor('ALL');
    setSnapCycle('ALL');
    setSnapScheme('ALL');
    setSnapDateFrom('');
    setSnapDateTo('');
    setSnapSort('date_desc');
  };

  const paymentMethodOptions = useMemo<SearchableOption[]>(() => {
    const active = data.masterItems.filter((m) => m.kind === 'paymentMethod' && m.active);
    if (active.length === 0) {
      return [
        { value: 'Transfer', label: 'Transfer Bank' },
        { value: 'Cash', label: 'Tunai / Cash' },
      ];
    }
    return active.map((m) => ({ value: m.name, label: m.name, badge: m.code }));
  }, [data.masterItems]);

  const handleSaveSnapshot = async (status: 'DRAFT' | 'SIAP_DIBAGI') => {
    if (!onSaveProfitSharingSnapshot) return;
    if (!selectedInvestor) {
      notify.error('Pilih Investor terlebih dahulu.');
      return;
    }

    const dates = cycleTx.map((t) => t.date).filter(Boolean).sort();
    const today = getTodayWIB();
    const nowIso = new Date().toISOString();

    const snapshot: ProfitSharingSnapshot = {
      id: `ps-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      periodLabel: `${selectedCycleLabel} (${formatDateID(today)})`,
      cycleId: selectedCycle,
      dateFrom: dates[0] || today,
      dateTo: dates[dates.length - 1] || today,
      investorId: selectedInvestor.id,
      investorCode: selectedInvestor.code,
      investorName: selectedInvestor.name,
      investorPhone: String(selectedInvestor.meta.phone || selectedInvestor.meta.whatsapp || '').trim(),
      ownershipPct: baseMetrics.investorOwnershipPct,
      baglogCount: baseMetrics.investorBaglogs,
      status,
      config: { ...config },
      totalRevenue: calcResult.totalRevenue,
      opexAmount: calcResult.opexAmount,
      baglogReserveAmount: calcResult.baglogReserveAmount,
      capexDepreciationAmount: calcResult.capexDepreciationAmount,
      zakatBeforeAmount: calcResult.zakatBeforeAmount,
      netDistributable: calcResult.netDistributable,
      investorGrossShare: calcResult.investorGrossShare,
      zakatAfterAmount: calcResult.zakatAfterAmount,
      principalReturnAmount: calcResult.principalReturnAmount,
      netPayableToInvestor: calcResult.netPayableToInvestor,
      managerShareAmount: calcResult.managerShareAmount,
      notes: periodNotes.trim(),
      signerName: userName || documentTemplate.companyName || data.tenant.farmName,
      createdBy: userUid || 'system',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setSavingSnapshot(true);
    try {
      await onSaveProfitSharingSnapshot(snapshot, true);
      setActiveTab('snapshots');
      setPreviewSnapshot(snapshot);
    } finally {
      setSavingSnapshot(false);
    }
  };

  const handleLockDraftToReady = async (snap: ProfitSharingSnapshot) => {
    if (!onSaveProfitSharingSnapshot) return;
    await onSaveProfitSharingSnapshot(
      { ...snap, status: 'SIAP_DIBAGI', updatedAt: new Date().toISOString() },
      false
    );
    if (previewSnapshot?.id === snap.id) {
      setPreviewSnapshot({ ...snap, status: 'SIAP_DIBAGI' });
    }
  };

  const handleConfirmPayWithPmd = async () => {
    if (!payModalSnapshot || !onMarkProfitSharingPaidWithPmd) return;
    const snap = payModalSnapshot;
    const nowIso = new Date().toISOString();
    const methodMaster = data.masterItems.find(
      (m) => m.kind === 'paymentMethod' && m.name.toLowerCase() === payMethod.toLowerCase()
    );
    const settledMaster = findSettledPaymentStatusMaster(data.masterItems);

    const existingPmdCount = data.transactions.filter((t) => t.txCode === 'PMD').length;
    const txNumber = `PMD-${payDate.slice(0, 7).replace('-', '')}-${String(existingPmdCount + 1).padStart(3, '0')}`;

    const pmdTx: Transaction = {
      id: `tx-pmd-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
      txNumber,
      date: payDate,
      txCode: 'PMD',
      category: 'Bagi Hasil Investor (Profit Sharing)',
      salesChannel: '',
      ownerName: documentTemplate.companyName || data.tenant.farmName,
      counterparty: snap.investorName,
      investorId: snap.investorId,
      workerId: '',
      description: `Pembayaran Bagi Hasil (${snap.periodLabel}) — ${snap.investorName}`,
      productName: 'Profit Sharing',
      quantity: 1,
      unit: 'Periode',
      unitPrice: snap.netPayableToInvestor,
      total: snap.netPayableToInvestor,
      paidAmount: snap.netPayableToInvestor,
      paymentStatus: 'LUNAS',
      status: 'LUNAS',
      paymentStatusId: settledMaster?.id,
      paymentMethod: methodMaster?.name || payMethod,
      paymentMethodId: methodMaster?.id,
      cycleId: snap.cycleId === 'ALL' ? cycles[0]?.code || 'SIKLUS-1' : snap.cycleId,
      invoiceNumber: '',
      notes: `Otomatis dari Tutup Buku Profit Sharing (${snap.id}). Omzet ${formatIDR(snap.totalRevenue)}, Bersih Investor ${formatIDR(snap.netPayableToInvestor)}.`,
      createdBy: userUid || 'system',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setPayingPmd(true);
    try {
      await onMarkProfitSharingPaidWithPmd(snap, pmdTx);
      const updated: ProfitSharingSnapshot = {
        ...snap,
        status: 'SUDAH_DIBAYAR',
        pmdTransactionId: pmdTx.id,
        pmdTxNumber: pmdTx.txNumber,
        paidAt: nowIso,
      };
      if (previewSnapshot?.id === snap.id) setPreviewSnapshot(updated);
      setPayModalSnapshot(null);
    } finally {
      setPayingPmd(false);
    }
  };

  const handleSaveSignature = async () => {
    if (!previewSnapshot) return;
    const nowIso = new Date().toISOString();
    setSavingSig(true);
    try {
      if (role === 'investor' && onInvestorConfirmSnapshot) {
        await onInvestorConfirmSnapshot(previewSnapshot.id, {
          investorSignatureSvgPath: sigDraft,
          investorConfirmedAt: nowIso,
        });
        setPreviewSnapshot({
          ...previewSnapshot,
          investorSignatureSvgPath: sigDraft,
          investorConfirmedAt: nowIso,
        });
        setEditingSig(false);
      } else if (role === 'management' && onSaveProfitSharingSnapshot) {
        const updated: ProfitSharingSnapshot = {
          ...previewSnapshot,
          signatureSvgPath: sigDraft,
          signerName: signerNameDraft.trim() || userName || documentTemplate.companyName,
          signedAt: nowIso,
          updatedAt: nowIso,
        };
        await onSaveProfitSharingSnapshot(updated, false);
        setPreviewSnapshot(updated);
        setEditingSig(false);
      }
    } finally {
      setSavingSig(false);
    }
  };

  const handlePrintSnapshot = (snap: ProfitSharingSnapshot) => {
    openPrintPreview({
      title: 'LEMBAR PERHITUNGAN PROFIT SHARING (WATERFALL)',
      subtitle: `${snap.investorName} (${snap.investorCode}) · ${snap.periodLabel}`,
      periodLabel: `Periode: ${formatDateID(snap.dateFrom)} – ${formatDateID(snap.dateTo)}`,
      mode: 'detail',
      paperSize: 'A4',
      orientation: 'portrait',
      statusStamp: {
        label: STATUS_BADGE[snap.status].label,
        tone: snap.status === 'SUDAH_DIBAYAR' ? 'green' : snap.status === 'SIAP_DIBAGI' ? 'amber' : 'green',
      },
      detailFields: [
        { label: 'Investor / Pemodal', value: `${snap.investorName} (${snap.investorCode})` },
        { label: 'Kepemilikan & Baglog', value: `${formatPercent(snap.ownershipPct)} · ${formatInteger(snap.baglogCount)} baglog` },
        { label: 'Rasio Pool', value: `Investor ${snap.config.investorShareRate}% : Pengelola ${snap.config.managerShareRate}%` },
        { label: 'Status Tutup Buku', value: STATUS_BADGE[snap.status].label },
        ...(snap.pmdTxNumber ? [{ label: 'No. Jurnal Kas PMD', value: snap.pmdTxNumber, mono: true }] : []),
      ],
      columns: [
        { key: 'step', label: 'Komponen Waterfall Bagi Hasil' },
        { key: 'amount', label: 'Nominal (IDR)', align: 'right', numeric: true },
      ],
      rows: [
        { step: 'Basis Awal: Total Omzet Penjualan (PJL)', amount: formatIDR(snap.totalRevenue) },
        ...(snap.config.deductOpex
          ? [{ step: '(-) Potongan Biaya Operasional (OPEX)', amount: `-${formatIDR(snap.opexAmount)}` }]
          : []),
        ...(snap.config.deductBaglogReserve
          ? [{ step: '(-) Cadangan Reinvestasi Baglog', amount: `-${formatIDR(snap.baglogReserveAmount)}` }]
          : []),
        ...(snap.config.deductCapexDepreciation
          ? [{ step: '(-) Penyusutan Aset Tetap (CAPEX)', amount: `-${formatIDR(snap.capexDepreciationAmount)}` }]
          : []),
        ...(snap.zakatBeforeAmount > 0
          ? [{ step: `(-) Zakat Sebelum Bagi (${snap.config.zakatRate}%)`, amount: `-${formatIDR(snap.zakatBeforeAmount)}` }]
          : []),
        { step: 'Laba Bersih Siap Bagi (100%)', amount: formatIDR(snap.netDistributable) },
        {
          step: `Hak Kotor Investor (${formatPercent(snap.config.investorShareRate)} × ${formatPercent(snap.ownershipPct)})`,
          amount: formatIDR(snap.investorGrossShare),
        },
        ...(snap.zakatAfterAmount > 0
          ? [{ step: `(-) Zakat Sesudah Bagi (${snap.config.zakatRate}%)`, amount: `-${formatIDR(snap.zakatAfterAmount)}` }]
          : []),
        ...(snap.principalReturnAmount > 0
          ? [{ step: '(+) Pengembalian Pokok Modal (PMD)', amount: `+${formatIDR(snap.principalReturnAmount)}` }]
          : []),
      ],
      totals: [
        { label: 'Total Bersih Diterima Investor', value: formatIDR(snap.netPayableToInvestor), emphasis: 'positive' },
        { label: `Porsi Pengelola (${snap.config.managerShareRate}%)`, value: formatIDR(snap.managerShareAmount) },
      ],
      notes: snap.notes || documentTemplate.footerText || 'Lembar Profit Sharing Resmi FARMO HUB.',
      signatures: {
        leftTitle: 'Manajemen / Pengelola',
        leftName: snap.signerName || documentTemplate.companyName || data.tenant.farmName,
        rightTitle: 'Investor / Pemodal',
        rightName: snap.investorName,
      },
    });
  };

  const handleDownloadSnapshotPng = async (snap: ProfitSharingSnapshot) => {
    if (!sheetRef.current) return;
    setExportingPng(true);
    try {
      const canvas = await html2canvas(sheetRef.current, {
        scale: 3,
        useCORS: true,
        backgroundColor: '#FFFFFF',
        logging: false,
      });
      const safeName = `${snap.investorCode}_${snap.cycleId}`.replace(/[^a-zA-Z0-9_-]/g, '-');
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png', 1.0);
      link.download = `ProfitSharing_${safeName}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      notify.success('Lembar Profit Sharing PNG berhasil diunduh!');
    } catch {
      notify.error('Gagal membuat gambar PNG Profit Sharing.');
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadSnapshotPdf = async (snap: ProfitSharingSnapshot) => {
    if (!sheetRef.current) return;
    setExportingPdf(true);
    try {
      const canvas = await html2canvas(sheetRef.current, {
        scale: 2.5,
        useCORS: true,
        backgroundColor: '#FFFFFF',
        logging: false,
      });
      const imgData = canvas.toDataURL('image/png');
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();
      const margin = 10;
      const imgW = pageW - margin * 2;
      const imgH = (canvas.height * imgW) / canvas.width;
      doc.addImage(imgData, 'PNG', margin, 10, imgW, Math.min(277, imgH));
      const safeName = `${snap.investorCode}_${snap.cycleId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
      doc.save(`ProfitSharing_${safeName}.pdf`);
      notify.success('Lembar Profit Sharing PDF A4 berhasil diunduh!');
    } catch {
      notify.error('Gagal membuat PDF Profit Sharing.');
    } finally {
      setExportingPdf(false);
    }
  };

  const renderWaterfallRows = (
    res: WaterfallBreakdownResult,
    cfg: ProfitSharingWaterfallConfig
  ) => (
    <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328] text-xs">
      <tr className="bg-emerald-50/40 dark:bg-[#0B5D2A]/10">
        <td className="px-4 py-2.5 font-bold text-[#111C15] dark:text-white">
          Basis Awal: Total Omzet Penjualan (PJL Non-Retur)
        </td>
        <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC]">
          {formatIDR(res.totalRevenue)}
        </td>
      </tr>
      <tr>
        <td className="px-4 py-2 text-[#54675B] dark:text-[#96B09F]">
          (-) Biaya Operasional (OPEX){' '}
          {!cfg.deductOpex && <span className="italic opacity-70">(Nonaktif)</span>}
        </td>
        <td className="px-4 py-2 text-right font-mono tabular-nums text-[#B91C1C] dark:text-rose-400">
          {res.opexAmount > 0 ? `-${formatIDR(res.opexAmount)}` : 'Rp 0'}
        </td>
      </tr>
      <tr>
        <td className="px-4 py-2 text-[#54675B] dark:text-[#96B09F]">
          (-) Cadangan Reinvestasi Baglog{' '}
          {cfg.deductBaglogReserve
            ? cfg.baglogReserveMode === 'per_baglog'
              ? `(${formatIDR(cfg.baglogReservePerBaglog)}/bgl)`
              : `(${cfg.baglogReservePercent}%)`
            : '(Nonaktif)'}
        </td>
        <td className="px-4 py-2 text-right font-mono tabular-nums text-[#B91C1C] dark:text-rose-400">
          {res.baglogReserveAmount > 0 ? `-${formatIDR(res.baglogReserveAmount)}` : 'Rp 0'}
        </td>
      </tr>
      <tr>
        <td className="px-4 py-2 text-[#54675B] dark:text-[#96B09F]">
          (-) Penyusutan Aset Tetap (CAPEX){' '}
          {!cfg.deductCapexDepreciation && <span className="italic opacity-70">(Nonaktif)</span>}
        </td>
        <td className="px-4 py-2 text-right font-mono tabular-nums text-[#B91C1C] dark:text-rose-400">
          {res.capexDepreciationAmount > 0 ? `-${formatIDR(res.capexDepreciationAmount)}` : 'Rp 0'}
        </td>
      </tr>
      {cfg.deductZakat && cfg.zakatTiming === 'before_split' && (
        <tr>
          <td className="px-4 py-2 text-[#54675B] dark:text-[#96B09F]">
            (-) Zakat Sebelum Pembagian ({cfg.zakatRate}%)
          </td>
          <td className="px-4 py-2 text-right font-mono tabular-nums text-[#B91C1C] dark:text-rose-400">
            -{formatIDR(res.zakatBeforeAmount)}
          </td>
        </tr>
      )}
      <tr className="bg-[#F6F8F7] dark:bg-[#0B1711] font-bold">
        <td className="px-4 py-2.5 text-[#111C15] dark:text-white">
          Laba Bersih Siap Bagi (100%)
        </td>
        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#111C15] dark:text-white">
          {formatIDR(res.netDistributable)}
        </td>
      </tr>
      <tr>
        <td className="px-4 py-2 text-[#54675B] dark:text-[#96B09F]">
          Porsi Pool Investor ({formatPercent(cfg.investorShareRate)}) × Kepemilikan ({formatPercent(res.investorOwnershipPct)})
        </td>
        <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold text-[#111C15] dark:text-white">
          {formatIDR(res.investorGrossShare)}
        </td>
      </tr>
      {cfg.deductZakat && cfg.zakatTiming === 'after_split' && (
        <tr>
          <td className="px-4 py-2 text-[#54675B] dark:text-[#96B09F]">
            (-) Zakat Sesudah Pembagian ({cfg.zakatRate}%)
          </td>
          <td className="px-4 py-2 text-right font-mono tabular-nums text-[#B91C1C] dark:text-rose-400">
            -{formatIDR(res.zakatAfterAmount)}
          </td>
        </tr>
      )}
      {cfg.includePrincipalReturn && res.principalReturnAmount > 0 && (
        <tr>
          <td className="px-4 py-2 text-[#0B5D2A] dark:text-[#86EFAC]">
            (+) Pengembalian Pokok Modal (PMD)
          </td>
          <td className="px-4 py-2 text-right font-mono tabular-nums font-semibold text-[#0B5D2A] dark:text-[#86EFAC]">
            +{formatIDR(res.principalReturnAmount)}
          </td>
        </tr>
      )}
      <tr className="bg-emerald-50 dark:bg-[#0B5D2A]/25">
        <td className="px-4 py-3 font-extrabold text-sm text-[#0B5D2A] dark:text-[#86EFAC]">
          TOTAL BERSIH DITERIMA INVESTOR
        </td>
        <td className="px-4 py-3 text-right font-mono tabular-nums font-black text-base text-[#0B5D2A] dark:text-[#86EFAC]">
          {formatIDR(res.netPayableToInvestor)}
        </td>
      </tr>
      <tr>
        <td className="px-4 py-2 text-[#627569] dark:text-[#96B09F]">
          Porsi Pengelola ({cfg.managerShareRate}%)
        </td>
        <td className="px-4 py-2 text-right font-mono tabular-nums text-[#54675B] dark:text-[#96B09F]">
          {formatIDR(res.managerShareAmount)}
        </td>
      </tr>
    </tbody>
  );

  const resolvedLogoSrc = normalizePublicImageUrl(documentTemplate.logoUrl);
  const whatIfDiff = schemeAResult.netPayableToInvestor - schemeBResult.netPayableToInvestor;
  const whatIfDiffPct =
    schemeBResult.netPayableToInvestor > 0
      ? (whatIfDiff / schemeBResult.netPayableToInvestor) * 100
      : 0;

  return (
    <div className="space-y-5">
      {role === 'investor' && (
        <div className="bg-[#0B5D2A]/8 border border-[#0B5D2A]/20 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs text-[#0B5D2A] dark:text-[#86EFAC]">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            Mode Pemodal (Read-Only + Konfirmasi): Anda dapat melihat kalkulasi Waterfall, simulasi
            What-If, dan menandatangani konfirmasi penerimaan pada Snapshot milik Anda.
          </span>
        </div>
      )}

      {/* Top Controls: Segmented Tabs + Cycle & Investor Picker */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-[#DCE5E0] dark:border-[#1E3328] p-0.5 bg-[#F6F8F7] dark:bg-[#0B1711] text-xs">
          {(
            [
              { id: 'calculator', label: 'Kalkulator & Tutup Buku', icon: Calculator },
              { id: 'whatif', label: 'Simulasi What-If (A vs B)', icon: Scale },
              { id: 'snapshots', label: `Riwayat Snapshot (${snapshots.length})`, icon: FileCheck2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg font-semibold transition-colors ${
                  activeTab === t.id
                    ? 'bg-[#0B5D2A] text-white'
                    : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <SearchableDropdown
            size="sm"
            className="w-48"
            value={selectedCycle}
            onChange={setSelectedCycle}
            placeholder="Pilih siklus"
            searchPlaceholder="Cari siklus..."
            options={[
              ...cycles.map((c) => ({ value: c.code, label: c.name, badge: c.code })),
              { value: 'ALL', label: 'Semua Siklus', badge: 'ALL' },
            ]}
          />
          {role !== 'investor' && (
            <SearchableDropdown
              size="sm"
              className="w-56"
              value={selectedInvestor?.id || ''}
              onChange={setSelectedInvestorId}
              placeholder="Pilih investor..."
              searchPlaceholder="Cari investor..."
              options={investors.map((i) => ({
                value: i.id,
                label: i.name,
                badge: i.code,
                subtitle: `${formatInteger(Number(i.meta.baglogCount || 0))} baglog`,
              }))}
            />
          )}
        </div>
      </div>

      {/* TAB 1: KALKULATOR WATERFALL & TUTUP BUKU */}
      {activeTab === 'calculator' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left: Waterfall Toggles */}
          <div className="xl:col-span-5 bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#111C15] dark:text-white">
                  Sakelar Pengurang Waterfall
                </h2>
                <p className="text-[11px] text-[#627569] dark:text-[#96B09F]">
                  100% real-time di browser (0 tambahan baca Firestore)
                </p>
              </div>
              {selectedInvestor && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => {
                    setConfig(extractInvestorWaterfallConfig(selectedInvestor, data.settings));
                    notify.info(`Parameter direset ke template perjanjian ${selectedInvestor.name}.`);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#F2F6F4] dark:bg-[#13261C] text-[#0B5D2A] dark:text-[#86EFAC]"
                >
                  <RefreshCw className="w-3 h-3" />
                  Muat Template
                </motion.button>
              )}
            </div>

            <WaterfallToggleControls config={config} onChange={setConfig} />

            {role === 'management' && (
              <div>
                <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Catatan Periode / Tutup Buku (Opsional)
                </label>
                <input
                  type="text"
                  value={periodNotes}
                  onChange={(e) => setPeriodNotes(e.target.value)}
                  placeholder="Misal: Tutup buku Siklus 1 sesuai kesepakatan rapat investor"
                  className="w-full px-3 py-2 text-xs bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                />
              </div>
            )}
          </div>

          {/* Right: Live Waterfall Breakdown & Tutup Buku Actions */}
          <div className="xl:col-span-7 space-y-4">
            {/* Summary Strip */}
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-3.5">
                <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">Basis Omzet (PJL)</div>
                <div className="text-base font-extrabold font-mono tabular-nums text-[#111C15] dark:text-white mt-0.5">
                  {formatIDR(calcResult.totalRevenue)}
                </div>
              </div>
              <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-3.5">
                <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">Laba Siap Bagi</div>
                <div className="text-base font-extrabold font-mono tabular-nums text-[#111C15] dark:text-white mt-0.5">
                  {formatIDR(calcResult.netDistributable)}
                </div>
              </div>
              <div className="bg-emerald-50/70 dark:bg-[#0B5D2A]/20 border border-emerald-200 dark:border-[#1E3A2A] rounded-2xl p-3.5">
                <div className="text-[11px] font-semibold text-[#0B5D2A] dark:text-[#86EFAC]">
                  Bersih Diterima {selectedInvestor?.name || 'Investor'}
                </div>
                <div className="text-base font-black font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                  {formatIDR(calcResult.netPayableToInvestor)}
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E2E8E5] dark:border-[#1E3328] flex items-center justify-between">
                <div className="text-xs font-bold text-[#111C15] dark:text-white">
                  Rincian Waterfall · {selectedInvestor?.name || '-'} ({selectedCycleLabel})
                </div>
                <span className="text-[11px] font-mono text-[#627569] dark:text-[#96B09F]">
                  Kepemilikan {formatPercent(calcResult.investorOwnershipPct)}
                </span>
              </div>
              <table className="w-full">{renderWaterfallRows(calcResult, config)}</table>
            </div>

            {role === 'management' && onSaveProfitSharingSnapshot && (
              <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-[#54675B] dark:text-[#96B09F]">
                  Simpan hasil perhitungan sebagai <strong>Snapshot Tutup Buku</strong> agar historis tidak berubah saat transaksi baru masuk.
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <RippleButton
                    type="button"
                    variant="secondary"
                    disabled={savingSnapshot || !selectedInvestor}
                    onClick={() => handleSaveSnapshot('DRAFT')}
                    className="px-4 py-2 text-xs"
                  >
                    <Save className="w-3.5 h-3.5 text-[#0B5D2A]" />
                    Simpan DRAFT
                  </RippleButton>
                  <RippleButton
                    type="button"
                    disabled={savingSnapshot || !selectedInvestor}
                    onClick={() => handleSaveSnapshot('SIAP_DIBAGI')}
                    className="px-4 py-2 text-xs"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Kunci Periode (SIAP DIBAGI)
                  </RippleButton>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SIMULASI PERBANDINGAN WHAT-IF (SKEMA A vs SKEMA B) */}
      {activeTab === 'whatif' && (
        <div className="space-y-5">
          {/* Diff Banner */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-[#0B5D2A] dark:text-[#86EFAC] inline-flex items-center gap-1.5">
                <ArrowLeftRight className="w-4 h-4" />
                Simulasi Perbandingan What-If (100% Browser · 0 Biaya Firestore)
              </div>
              <div className="text-sm font-bold text-[#111C15] dark:text-white mt-1">
                Selisih Bersih Investor (Skema A vs Skema B):{' '}
                <span
                  className={`font-mono tabular-nums ${
                    whatIfDiff > 0
                      ? 'text-[#0B5D2A] dark:text-[#86EFAC]'
                      : whatIfDiff < 0
                        ? 'text-[#D92D20] dark:text-rose-400'
                        : 'text-[#A86217]'
                  }`}
                >
                  {whatIfDiff >= 0 ? '+' : ''}
                  {formatIDR(whatIfDiff)} ({whatIfDiffPct >= 0 ? '+' : ''}
                  {formatPercent(whatIfDiffPct)})
                </span>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={() => {
                const msg = buildWhatIfSimulationWaMessage({
                  farmName: documentTemplate.companyName || data.tenant.farmName,
                  investorName: selectedInvestor?.name || 'Investor',
                  periodLabel: selectedCycleLabel,
                  schemeA: { label: 'Skema A (Saat Ini)', result: schemeAResult, config: schemeAConfig },
                  schemeB: { label: 'Skema B (Alternatif)', result: schemeBResult, config: schemeBConfig },
                });
                setWaPreview({
                  title: 'Salin / Kirim Hasil Simulasi What-If ke WhatsApp',
                  subtitle: `${selectedInvestor?.name || 'Investor'} · ${selectedCycleLabel}`,
                  recipientName: selectedInvestor?.name || 'Investor',
                  phone: String(selectedInvestor?.meta.phone || selectedInvestor?.meta.whatsapp || ''),
                  message: msg,
                });
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-[#0B5D2A] border border-emerald-200 text-xs font-semibold dark:bg-[#0B5D2A]/25 dark:text-[#86EFAC] dark:border-[#1E3A2A]"
            >
              <MessageCircle className="w-4 h-4" />
              Salin Hasil Simulasi ke WA
            </motion.button>
          </div>

          {/* Side-by-Side Schemes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Skema A */}
            <div className="bg-white dark:bg-[#0F1F17] border-2 border-[#0B5D2A]/30 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-50 text-[#0B5D2A] border border-emerald-200">
                    SKEMA A
                  </span>
                  <div className="text-lg font-black font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] mt-1">
                    {formatIDR(schemeAResult.netPayableToInvestor)}
                  </div>
                </div>
                <RippleButton
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setConfig({ ...schemeAConfig });
                    setActiveTab('calculator');
                    notify.success('Skema A diterapkan ke Kalkulator Draft Tutup Buku.');
                  }}
                  className="px-3 py-1.5 text-xs"
                >
                  Terapkan ke Draft
                </RippleButton>
              </div>
              <WaterfallToggleControls config={schemeAConfig} onChange={setSchemeAConfig} compact />
            </div>

            {/* Skema B */}
            <div className="bg-white dark:bg-[#0F1F17] border-2 border-[#D98A36]/40 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-amber-50 text-[#A86217] border border-amber-200">
                    SKEMA B (PEMBANDING)
                  </span>
                  <div className="text-lg font-black font-mono tabular-nums text-[#A86217] dark:text-[#F3B562] mt-1">
                    {formatIDR(schemeBResult.netPayableToInvestor)}
                  </div>
                </div>
                <RippleButton
                  type="button"
                  variant="amber"
                  onClick={() => {
                    setConfig({ ...schemeBConfig });
                    setActiveTab('calculator');
                    notify.success('Skema B diterapkan ke Kalkulator Draft Tutup Buku.');
                  }}
                  className="px-3 py-1.5 text-xs"
                >
                  Terapkan ke Draft
                </RippleButton>
              </div>
              <WaterfallToggleControls config={schemeBConfig} onChange={setSchemeBConfig} compact />
            </div>
          </div>

          {/* Side-by-Side Comparison Table */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-[#E2E8E5] dark:border-[#1E3328] text-xs font-bold text-[#111C15] dark:text-white">
              Tabel Komparasi Komponen Waterfall (Skema A vs Skema B)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#F6F8F7] dark:bg-[#0B1711] text-[#54675B] dark:text-[#96B09F] border-b border-[#E2E8E5] dark:border-[#1E3328]">
                  <tr>
                    <th className="px-4 py-2.5 text-left">Komponen</th>
                    <th className="px-4 py-2.5 text-right">Skema A</th>
                    <th className="px-4 py-2.5 text-right">Skema B</th>
                    <th className="px-4 py-2.5 text-right">Selisih (A − B)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328] font-mono tabular-nums">
                  {[
                    { label: 'Omzet Penjualan (PJL)', a: schemeAResult.totalRevenue, b: schemeBResult.totalRevenue },
                    { label: 'Potongan OPEX', a: schemeAResult.opexAmount, b: schemeBResult.opexAmount },
                    { label: 'Cadangan Baglog', a: schemeAResult.baglogReserveAmount, b: schemeBResult.baglogReserveAmount },
                    { label: 'Penyusutan CAPEX', a: schemeAResult.capexDepreciationAmount, b: schemeBResult.capexDepreciationAmount },
                    { label: 'Total Zakat', a: schemeAResult.zakatBeforeAmount + schemeAResult.zakatAfterAmount, b: schemeBResult.zakatBeforeAmount + schemeBResult.zakatAfterAmount },
                    { label: 'Laba Siap Bagi', a: schemeAResult.netDistributable, b: schemeBResult.netDistributable },
                    { label: 'Bersih Diterima Investor', a: schemeAResult.netPayableToInvestor, b: schemeBResult.netPayableToInvestor, bold: true },
                  ].map((row) => {
                    const diff = row.a - row.b;
                    return (
                      <tr key={row.label} className={row.bold ? 'bg-emerald-50/60 dark:bg-[#0B5D2A]/15 font-bold' : ''}>
                        <td className="px-4 py-2.5 font-sans text-[#111C15] dark:text-white">{row.label}</td>
                        <td className="px-4 py-2.5 text-right text-[#111C15] dark:text-white">{formatIDR(row.a)}</td>
                        <td className="px-4 py-2.5 text-right text-[#111C15] dark:text-white">{formatIDR(row.b)}</td>
                        <td
                          className={`px-4 py-2.5 text-right font-semibold ${
                            diff > 0 ? 'text-[#0B5D2A] dark:text-[#86EFAC]' : diff < 0 ? 'text-[#D92D20] dark:text-rose-400' : 'text-[#627569]'
                          }`}
                        >
                          {diff > 0 ? '+' : ''}
                          {formatIDR(diff)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: RIWAYAT SNAPSHOT & PEMBAYARAN PMD */}
      {activeTab === 'snapshots' && (
        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8E5] dark:border-[#1E3328] space-y-3">
            <div>
              <h2 className="text-sm font-bold text-[#111C15] dark:text-white">
                Riwayat Snapshot Tutup Buku &amp; Pembayaran Bagi Hasil (PMD)
              </h2>
              <p className="text-xs text-[#627569] dark:text-[#96B09F] mt-0.5">
                Alur terkunci: DRAFT → SIAP DIBAGI → SUDAH DIBAYAR (1 klik otomatis mencatat pengeluaran Kas PMD)
              </p>
            </div>
            <CompactFilterToolbar
              search={snapSearch}
              onSearchChange={setSnapSearch}
              searchPlaceholder="Cari investor, periode, nomor PMD, catatan..."
              sortOptions={SNAPSHOT_SORT_OPTIONS}
              sortValue={snapSort}
              defaultSortValue="date_desc"
              onSortChange={setSnapSort}
              filters={[
                {
                  key: 'investor',
                  label: 'Investor',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchPlaceholder: 'Cari investor...',
                  options: [
                    { value: 'ALL', label: 'Semua Investor' },
                    ...investors.map((inv) => ({
                      value: inv.id,
                      label: inv.name,
                      badge: inv.code,
                    })),
                  ],
                },
                {
                  key: 'cycle',
                  label: 'Siklus / Periode',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchPlaceholder: 'Cari siklus...',
                  options: [
                    { value: 'ALL', label: 'Semua Siklus' },
                    ...cycles.map((c) => ({
                      value: c.code,
                      label: `${c.code} — ${c.name}`,
                    })),
                  ],
                },
                {
                  key: 'status',
                  label: 'Status Pembayaran',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Status' },
                    { value: 'DRAFT', label: 'Draft' },
                    { value: 'SIAP_DIBAGI', label: 'Siap Dibagi' },
                    { value: 'SUDAH_DIBAYAR', label: 'Sudah Dibayar (PMD)' },
                  ],
                },
                {
                  key: 'scheme',
                  label: 'Skema / Template',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchable: false,
                  options: [
                    { value: 'ALL', label: 'Semua Skema' },
                    { value: 'WITH_OPEX', label: 'Potong OPEX' },
                    { value: 'WITH_BAGLOG', label: 'Cadangan Baglog' },
                    { value: 'WITH_ZAKAT', label: 'Potong Zakat' },
                    { value: 'WITH_PMD', label: 'Pengembalian Pokok PMD' },
                  ],
                },
              ]}
              values={{
                investor: snapInvestor,
                cycle: snapCycle,
                status: snapStatus,
                scheme: snapScheme,
              }}
              onApplyAll={({ values: next, dateFrom, dateTo }) => {
                setSnapInvestor(next.investor || 'ALL');
                setSnapCycle(next.cycle || 'ALL');
                setSnapStatus(next.status || 'ALL');
                setSnapScheme(next.scheme || 'ALL');
                setSnapDateFrom(dateFrom);
                setSnapDateTo(dateTo);
              }}
              onResetFilters={resetSnapshotFilters}
              showDateRange
              dateFrom={snapDateFrom}
              dateTo={snapDateTo}
              onDateRangeChange={({ dateFrom, dateTo }) => {
                setSnapDateFrom(dateFrom);
                setSnapDateTo(dateTo);
              }}
              resultCount={filteredSnapshots.length}
              totalCount={snapshots.length}
              countLabel="snapshot"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] text-[#54675B] dark:text-[#96B09F]">
                <tr>
                  <th className="px-4 py-3 font-semibold">Periode &amp; Investor</th>
                  <th className="px-4 py-3 font-semibold text-right">Omzet Basis</th>
                  <th className="px-4 py-3 font-semibold text-right">Bersih Investor</th>
                  <th className="px-4 py-3 font-semibold">Status &amp; Jurnal PMD</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                {filteredSnapshots.map((snap) => {
                  const st = STATUS_BADGE[snap.status] || STATUS_BADGE.DRAFT;
                  return (
                    <tr key={snap.id} className="hover:bg-[#FAFBF9] dark:hover:bg-[#13251B]/60">
                      <td className="px-4 py-3">
                        <div className="font-bold text-[#111C15] dark:text-white">
                          {snap.investorName}{' '}
                          <span className="font-mono text-[10.5px] text-[#0B5D2A] dark:text-[#86EFAC]">
                            ({snap.investorCode})
                          </span>
                        </div>
                        <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
                          {snap.periodLabel} · {formatPercent(snap.ownershipPct)}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-[#54675B] dark:text-[#96B09F]">
                        {formatIDR(snap.totalRevenue)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC]">
                        {formatIDR(snap.netPayableToInvestor)}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold ${st.cls}`}>
                          {st.label}
                        </span>
                        <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F] mt-0.5">
                          {snap.pmdTxNumber && <span className="font-mono mr-2">Ref: {snap.pmdTxNumber}</span>}
                          {snap.investorConfirmedAt && (
                            <span className="text-[#0B5D2A] dark:text-[#86EFAC] font-semibold">
                              ✓ Dikonfirmasi Investor
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <RippleButton
                            type="button"
                            variant="secondary"
                            onClick={() => {
                              setPreviewSnapshot(snap);
                              setEditingSig(false);
                            }}
                            className="px-2.5 py-1.5 text-xs"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Lembar Resmi
                          </RippleButton>

                          {role === 'management' && snap.status === 'DRAFT' && (
                            <RippleButton
                              type="button"
                              variant="amber"
                              onClick={() => handleLockDraftToReady(snap)}
                              className="px-2.5 py-1.5 text-xs"
                            >
                              <Lock className="w-3.5 h-3.5" />
                              Kunci
                            </RippleButton>
                          )}

                          {role === 'management' &&
                            snap.status === 'SIAP_DIBAGI' &&
                            onMarkProfitSharingPaidWithPmd && (
                              <RippleButton
                                type="button"
                                onClick={() => {
                                  setPayModalSnapshot(snap);
                                  setPayDate(getTodayWIB());
                                }}
                                className="px-2.5 py-1.5 text-xs"
                              >
                                <Banknote className="w-3.5 h-3.5" />
                                Bayar (PMD)
                              </RippleButton>
                            )}

                          {role === 'management' &&
                            snap.status === 'DRAFT' &&
                            onDeleteProfitSharingSnapshot && (
                              <button
                                type="button"
                                onClick={() => onDeleteProfitSharingSnapshot(snap.id)}
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
                                title="Hapus Draft"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredSnapshots.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-4">
                      <FilterEmptyState
                        title="Tidak ada Snapshot Tutup Buku ditemukan"
                        description={
                          snapshots.length === 0
                            ? 'Belum ada Snapshot Tutup Buku. Gunakan tab Kalkulator & Tutup Buku untuk membuat draft atau mengunci bagi hasil periode.'
                            : 'Tidak ada Snapshot Tutup Buku yang cocok dengan filter atau pencarian Anda.'
                        }
                        onReset={snapshots.length > 0 ? resetSnapshotFilters : undefined}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Pratinjau Lembar Waterfall Resmi + Tanda Tangan SVG Ringan + Ekspor */}
      <Modal
        open={Boolean(previewSnapshot)}
        onClose={() => {
          setPreviewSnapshot(null);
          setEditingSig(false);
        }}
        title="Lembar Perhitungan Profit Sharing Resmi"
        subtitle={previewSnapshot ? `${previewSnapshot.investorName} · ${previewSnapshot.periodLabel}` : ''}
        maxWidth="xl"
      >
        {previewSnapshot && (
          <div className="space-y-4">
            {/* Printable & PNG Capture Surface */}
            <div
              ref={sheetRef}
              className="rounded-2xl border border-[#DCE5E0] bg-white text-[#111C15] overflow-hidden"
            >
              {/* Kop Surat Template Dokumen */}
              <div
                className="p-5 bg-white flex flex-wrap items-center justify-between gap-4"
                style={{
                  borderBottom: documentTemplate.showDividerLine
                    ? `${documentTemplate.dividerStyle === 'double' ? '3px' : '2px'} ${documentTemplate.dividerStyle} ${documentTemplate.dividerColor}`
                    : '2px solid #0B5D2A',
                }}
              >
                <div
                  className={`flex items-center gap-3.5 ${
                    documentTemplate.logoPosition === 'right' ? 'flex-row-reverse' : ''
                  }`}
                >
                  {documentTemplate.showLogo && (
                    <img
                      src={resolvedLogoSrc}
                      alt={documentTemplate.companyName}
                      style={{
                        width: Math.min(58, documentTemplate.logoSizePx),
                        height: Math.min(58, documentTemplate.logoSizePx),
                      }}
                      className="object-contain rounded-xl bg-white p-1 border border-[#E2E8E5] shrink-0"
                    />
                  )}
                  <div>
                    <div
                      className="font-extrabold text-lg leading-tight"
                      style={{ color: documentTemplate.companyNameColor }}
                    >
                      {documentTemplate.companyName || data.tenant.farmName}
                    </div>
                    {documentTemplate.tagline && (
                      <div className="text-xs text-[#54675B]">{documentTemplate.tagline}</div>
                    )}
                    <div className="text-[11px] text-[#627569] mt-0.5">
                      {[documentTemplate.address || data.tenant.city, documentTemplate.phone]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-xs font-extrabold tracking-widest uppercase text-[#0B5D2A]">
                    LAPORAN PROFIT SHARING
                  </div>
                  <div className="text-xs font-semibold text-[#111C15] mt-0.5">
                    {previewSnapshot.periodLabel}
                  </div>
                  <div className="mt-1 inline-flex px-2.5 py-0.5 rounded-lg text-[10px] font-black border-2 border-[#0B5D2A] bg-emerald-50 text-[#0B5D2A]">
                    {STATUS_BADGE[previewSnapshot.status].label}
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl p-3">
                  <div>
                    <div className="text-[10px] text-[#627569]">Investor</div>
                    <div className="font-bold text-[#111C15]">{previewSnapshot.investorName}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#627569]">Kepemilikan</div>
                    <div className="font-mono font-bold text-[#111C15]">
                      {formatPercent(previewSnapshot.ownershipPct)} ({formatInteger(previewSnapshot.baglogCount)} bgl)
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#627569]">Rentang Data</div>
                    <div className="font-semibold text-[#111C15] tabular-nums">
                      {formatDateID(previewSnapshot.dateFrom)} – {formatDateID(previewSnapshot.dateTo)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#627569]">Ref. Kas PMD</div>
                    <div className="font-mono font-bold text-[#0B5D2A]">
                      {previewSnapshot.pmdTxNumber || 'Menunggu Transfer'}
                    </div>
                  </div>
                </div>

                <div className="border border-[#E2E8E5] rounded-xl overflow-hidden">
                  <table className="w-full">
                    {renderWaterfallRows(
                      {
                        totalRevenue: previewSnapshot.totalRevenue,
                        opexAmount: previewSnapshot.opexAmount,
                        baglogReserveAmount: previewSnapshot.baglogReserveAmount,
                        capexDepreciationAmount: previewSnapshot.capexDepreciationAmount,
                        zakatBeforeAmount: previewSnapshot.zakatBeforeAmount,
                        totalDeductionsBeforeSplit:
                          previewSnapshot.opexAmount +
                          previewSnapshot.baglogReserveAmount +
                          previewSnapshot.capexDepreciationAmount +
                          previewSnapshot.zakatBeforeAmount,
                        netDistributable: previewSnapshot.netDistributable,
                        investorPoolTotal: Math.round(
                          previewSnapshot.netDistributable *
                            (previewSnapshot.config.investorShareRate / 100)
                        ),
                        managerPoolTotal: previewSnapshot.managerShareAmount,
                        investorOwnershipPct: previewSnapshot.ownershipPct,
                        investorGrossShare: previewSnapshot.investorGrossShare,
                        zakatAfterAmount: previewSnapshot.zakatAfterAmount,
                        principalReturnAmount: previewSnapshot.principalReturnAmount,
                        netPayableToInvestor: previewSnapshot.netPayableToInvestor,
                        managerShareAmount: previewSnapshot.managerShareAmount,
                      },
                      previewSnapshot.config
                    )}
                  </table>
                </div>

                {previewSnapshot.notes && (
                  <div className="text-xs text-[#54675B]">
                    <strong>Catatan:</strong> {previewSnapshot.notes}
                  </div>
                )}

                {/* Signatures Row (SVG Path ringan + Timestamp WIB) */}
                <div className="grid grid-cols-2 gap-6 pt-4 border-t border-dashed border-[#DCE5E0] text-center text-xs">
                  <div className="flex flex-col items-center">
                    <div className="font-semibold text-[#54675B]">Manajemen / Pengelola</div>
                    <div className="h-16 flex items-center justify-center">
                      {previewSnapshot.signatureSvgPath ? (
                        <SignatureSvgPreview path={previewSnapshot.signatureSvgPath} className="w-40 h-14" />
                      ) : (
                        <span className="px-2.5 py-1 rounded-md border border-dashed border-[#CBD5CE] text-[10px] text-[#7A8D81]">
                          Stempel Elektronik FARMO HUB
                        </span>
                      )}
                    </div>
                    <div className="border-t border-[#CBD5CE] pt-1 font-bold text-[#111C15] min-w-[160px]">
                      {previewSnapshot.signerName || documentTemplate.companyName || data.tenant.farmName}
                    </div>
                    {previewSnapshot.signedAt && (
                      <div className="text-[9.5px] text-[#627569] mt-0.5 tabular-nums">
                        Ditandatangani {formatDateID(previewSnapshot.signedAt.slice(0, 10))} WIB
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col items-center">
                    <div className="font-semibold text-[#54675B]">Investor / Penerima</div>
                    <div className="h-16 flex items-center justify-center">
                      {previewSnapshot.investorSignatureSvgPath ? (
                        <SignatureSvgPreview
                          path={previewSnapshot.investorSignatureSvgPath}
                          className="w-40 h-14"
                        />
                      ) : previewSnapshot.investorConfirmedAt ? (
                        <span className="px-2.5 py-1 rounded-md border border-[#0B5D2A] bg-emerald-50 text-[10px] font-bold text-[#0B5D2A]">
                          ✓ Dikonfirmasi Elektronik
                        </span>
                      ) : (
                        <span className="text-[10px] italic text-[#94A89B]">Menunggu konfirmasi</span>
                      )}
                    </div>
                    <div className="border-t border-[#CBD5CE] pt-1 font-bold text-[#111C15] min-w-[160px]">
                      {previewSnapshot.investorName}
                    </div>
                    {previewSnapshot.investorConfirmedAt && (
                      <div className="text-[9.5px] text-[#0B5D2A] mt-0.5 tabular-nums">
                        Dikonfirmasi {formatDateID(previewSnapshot.investorConfirmedAt.slice(0, 10))} WIB
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#E2E8E5] flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#627569]">
                  <span>Dicetak otomatis oleh FARMO HUB — {data.tenant.farmName}</span>
                  <span className="font-semibold text-[#0B5D2A]">
                    {documentTemplate.footerText || 'Laporan Profit Sharing Resmi.'}
                  </span>
                </div>
              </div>
            </div>

            {/* Inline Digital Signature Pad Drawer */}
            {editingSig && (
              <div className="rounded-2xl border border-[#CBE0D3] bg-[#FAFDFB] dark:bg-[#0B1711] p-4 space-y-3">
                {role === 'management' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                      Nama Penandatangan (Pengelola / Manajemen)
                    </label>
                    <input
                      type="text"
                      value={signerNameDraft}
                      onChange={(e) => setSignerNameDraft(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                    />
                  </div>
                )}
                <DigitalSignaturePad
                  value={sigDraft}
                  onChange={setSigDraft}
                  label={
                    role === 'investor'
                      ? 'Tanda Tangan Konfirmasi Penerimaan Investor'
                      : 'Tanda Tangan Pengesahan Manajemen'
                  }
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={savingSig}
                    onClick={() => setEditingSig(false)}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold text-[#54675B]"
                  >
                    Batal
                  </button>
                  <RippleButton
                    type="button"
                    disabled={savingSig}
                    onClick={handleSaveSignature}
                    className="px-4 py-2 text-xs"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {savingSig ? 'Menyimpan...' : 'Simpan Tanda Tangan & Stempel WIB'}
                  </RippleButton>
                </div>
              </div>
            )}

            {/* Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                {(role === 'management' || role === 'investor') && !editingSig && (
                  <RippleButton
                    type="button"
                    variant="secondary"
                    onClick={() => {
                      setSigDraft(
                        role === 'investor'
                          ? previewSnapshot.investorSignatureSvgPath || ''
                          : previewSnapshot.signatureSvgPath || ''
                      );
                      setSignerNameDraft(
                        previewSnapshot.signerName || userName || documentTemplate.companyName
                      );
                      setEditingSig(true);
                    }}
                    className="px-3.5 py-2 text-xs"
                  >
                    <PenTool className="w-3.5 h-3.5 text-[#0B5D2A]" />
                    {role === 'investor' ? 'Konfirmasi & Tanda Tangan' : 'Tanda Tangan Digital'}
                  </RippleButton>
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => {
                    const msg = buildProfitSharingConfirmWaMessage({
                      farmName: documentTemplate.companyName || data.tenant.farmName,
                      snapshot: previewSnapshot,
                    });
                    setWaPreview({
                      title: 'Konfirmasi Penerimaan Profit Sharing via WA',
                      subtitle: `${previewSnapshot.investorName} · ${previewSnapshot.periodLabel}`,
                      recipientName: previewSnapshot.investorName,
                      phone: previewSnapshot.investorPhone || data.settings.adminWa || '',
                      message: msg,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-[#0B5D2A] border border-emerald-200 dark:bg-[#0B5D2A]/25 dark:text-[#86EFAC] dark:border-[#1E3A2A]"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Konfirmasi via WA
                </motion.button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <RippleButton
                  type="button"
                  variant="secondary"
                  onClick={() => handlePrintSnapshot(previewSnapshot)}
                  className="px-3 py-2 text-xs"
                >
                  <Printer className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  Cetak A4
                </RippleButton>
                <RippleButton
                  type="button"
                  variant="amber"
                  disabled={exportingPng}
                  onClick={() => handleDownloadSnapshotPng(previewSnapshot)}
                  className="px-3 py-2 text-xs"
                >
                  <ImageDown className="w-3.5 h-3.5" />
                  {exportingPng ? 'PNG...' : 'Download PNG'}
                </RippleButton>
                <RippleButton
                  type="button"
                  disabled={exportingPdf}
                  onClick={() => handleDownloadSnapshotPdf(previewSnapshot)}
                  className="px-3.5 py-2 text-xs"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  {exportingPdf ? 'PDF...' : 'Download PDF'}
                </RippleButton>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Konfirmasi Bayar & Catat Kas PMD Otomatis */}
      <Modal
        open={Boolean(payModalSnapshot)}
        onClose={() => {
          if (!payingPmd) setPayModalSnapshot(null);
        }}
        title="Bayar Bagi Hasil & Catat Kas (PMD)"
        subtitle={payModalSnapshot ? `${payModalSnapshot.investorName} · ${payModalSnapshot.periodLabel}` : ''}
        maxWidth="md"
      >
        {payModalSnapshot && (
          <div className="space-y-4">
            <div className="rounded-xl bg-emerald-50/70 dark:bg-[#0B5D2A]/15 border border-emerald-200 dark:border-[#1E3A2A] p-4">
              <div className="text-xs text-[#3C5043] dark:text-[#B8CEC0]">
                Nominal Pembayaran Bagi Hasil yang Dicatat sebagai PMD:
              </div>
              <div className="text-2xl font-black font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] mt-1">
                {formatIDR(payModalSnapshot.netPayableToInvestor)}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
                  Tanggal Transfer / Pembayaran
                </label>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
                  Metode Pembayaran
                </label>
                <SearchableDropdown
                  value={payMethod}
                  onChange={(v) => setPayMethod(v as PaymentMethod)}
                  searchPlaceholder="Cari metode..."
                  options={paymentMethodOptions}
                />
              </div>
            </div>

            <p className="text-[11px] text-[#54675B] dark:text-[#96B09F]">
              Proses atomic <code>writeBatch</code> akan mengubah status snapshot menjadi{' '}
              <strong>SUDAH DIBAYAR</strong> sekaligus membuat <strong>1 transaksi pengeluaran kode PMD</strong> di
              Daftar Transaksi sehingga Saldo Kas &amp; Jurnal Umum langsung seimbang.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={payingPmd}
                onClick={() => setPayModalSnapshot(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-[#54675B] hover:bg-[#F2F6F4]"
              >
                Batal
              </button>
              <RippleButton
                type="button"
                disabled={payingPmd}
                onClick={handleConfirmPayWithPmd}
                className="px-5 py-2.5 text-sm"
              >
                <CheckCircle2 className="w-4 h-4" />
                {payingPmd ? 'Mencatat Kas PMD...' : 'Konfirmasi Bayar & Catat PMD'}
              </RippleButton>
            </div>
          </div>
        )}
      </Modal>

      <WhatsAppPreviewModal payload={waPreview} onClose={() => setWaPreview(null)} />
    </div>
  );
}
