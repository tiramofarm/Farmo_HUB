import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Coins,
  Landmark,
  Lock,
  MessageCircle,
  Plus,
  Scale,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Unlock,
  Wallet,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import type {
  ClosedAccountingPeriod,
  CycleSummary,
  GlobalFilterState,
  MasterItem,
  Role,
  TenantSettings,
  Transaction,
  WorkspaceData,
} from '../types';
import {
  buildGeneralJournal,
  buildGeneralLedger,
  computeAgingItems,
  computeCapexDepreciation,
  computeExecutiveKPIs,
  computeOpexSplit,
  filterByGlobal,
  formatGlobalFilterBadge,
  type AgingItem,
} from '../utils/accounting';
import { findUnitItem, resolveUnitSymbol } from '../utils/masterResolver';
import {
  formatDateID,
  formatIDR,
  formatNumber,
  generateTxNumber,
  getActiveNumberFormat,
  getDecimalPlaceholder,
  getTodayWIB,
  parseLocalizedDecimal,
  preserveNumericPrecision,
} from '../utils/format';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
  isTempoPaymentMethod,
} from '../utils/masterResolver';
import { EASE_IOS } from '../utils/motion';
import { GlobalFilterBar } from '../components/GlobalFilterBar';
import { RippleButton } from '../components/RippleButton';
import { CheckToggle } from '../components/CheckToggle';
import { Modal } from '../components/Modal';
import { notify } from '../components/ToastHost';
import { RowActionMenu } from '../components/RowActionMenu';
import { SearchableDropdown } from '../components/SearchableDropdown';
import { UniversalKpiModal, type UniversalKpiPayload } from '../components/UniversalKpiModal';
import { TransactionsPage } from './TransactionsPage';
import {
  QuickPaymentStatusModal,
  type QuickPaymentStatusSubmitPayload,
} from '../components/QuickPaymentStatusModal';
import { WhatsAppPreviewModal, type WhatsAppPreviewPayload } from '../components/WhatsAppPreviewModal';
import { buildInvoiceReminderMessage } from '../utils/whatsappTemplates';
import { AttachmentBadgeLink, DriveAttachmentField } from '../components/DriveAttachmentField';
import { CycleArchivePanel } from '../components/CycleArchivePanel';
import {
  buildMasterItemDocId,
  DuplicateMasterCodeError,
  findDuplicateMasterItem,
  generateNextMasterCode,
  normalizeMasterCode,
} from '../utils/masterCode';
import {
  compareDates,
  compareNatural,
  compareNumbers,
} from '../components/TableSortControl';
import {
  CompactFilterToolbar,
  type CompactSortOption,
  type FilterFieldConfig,
} from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { isWithinDateRange } from '../utils/dateFilterHelper';
import { getPaymentStatusMeta, normalizePaymentStatus } from '../utils/paymentStatusHelper';
import { useDataSync } from '../context/DataSyncContext';
import { ExcelToolbarMenu, PrintActionButton } from '../components/ExcelToolbarMenu';
import { exportDatasetToExcel } from '../utils/excelEngine';

const JOURNAL_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'amount_desc', label: 'Nominal Tertinggi' },
  { value: 'amount_asc', label: 'Nominal Terendah' },
  { value: 'txNumber_asc', label: 'Kode / Ref (A–Z)' },
];

const LEDGER_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_asc', label: 'Kronologis (Terlama → Terbaru)' },
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'debit_desc', label: 'Debit Tertinggi' },
  { value: 'credit_desc', label: 'Kredit Tertinggi' },
];

const AGING_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'remaining_desc', label: 'Sisa Tagihan Tertinggi' },
  { value: 'daysOutstanding_desc', label: 'Umur Tagihan Tertua' },
  { value: 'counterparty_asc', label: 'Pelanggan / Vendor (A–Z)' },
];

const CAPEX_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Beli Terbaru' },
  { value: 'date_asc', label: 'Tanggal Beli Terlama' },
  { value: 'acquisitionCost_desc', label: 'Nilai Perolehan Tertinggi' },
  { value: 'bookValue_desc', label: 'Nilai Buku Tertinggi' },
  { value: 'assetName_asc', label: 'Nama Aset (A–Z)' },
];

const OPEX_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'total_desc', label: 'Nominal Tertinggi' },
  { value: 'total_asc', label: 'Nominal Terendah' },
  { value: 'counterparty_asc', label: 'Vendor / Pihak (A–Z)' },
];

const REK_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'total_desc', label: 'Nominal Tertinggi' },
];

const PERIOD_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'periodKey_desc', label: 'Periode Terbaru' },
  { value: 'periodKey_asc', label: 'Periode Terlama' },
  { value: 'omset_desc', label: 'Omset Tertinggi' },
  { value: 'closingCashBalance_desc', label: 'Saldo Kas Akhir Tertinggi' },
];

interface AccountingPageProps {
  data: WorkspaceData;
  role: Role;
  filter: GlobalFilterState;
  onFilterChange: (next: GlobalFilterState) => void;
  userUid: string;
  initialTab?: string;
  initialSubView?: string;
  onNavigateRoute?: (route: string) => void;
  onSaveTransaction: (tx: Transaction, isNew: boolean) => Promise<void>;
  onUpdateTransactionStatus?: (payload: QuickPaymentStatusSubmitPayload) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
  onSaveMasterItem: (item: MasterItem, isNew: boolean) => Promise<void>;
  onDeleteMasterItem: (id: string) => Promise<void>;
  onSaveSettings: (next: TenantSettings) => Promise<void>;
  onArchiveCycleWithSummary?: (summary: CycleSummary, purgeRawLogs: boolean) => Promise<void>;
}

type AccountingTab =
  | 'ringkasan'
  | 'transaksi'
  | 'jurnal'
  | 'piutang'
  | 'utang'
  | 'rekonsiliasi'
  | 'capex'
  | 'opex'
  | 'periode'
  | 'pengaturan';

const MONTH_NAMES_ID: Record<string, string> = {
  '01': 'Januari',
  '02': 'Februari',
  '03': 'Maret',
  '04': 'April',
  '05': 'Mei',
  '06': 'Juni',
  '07': 'Juli',
  '08': 'Agustus',
  '09': 'September',
  '10': 'Oktober',
  '11': 'November',
  '12': 'Desember',
};

function formatPeriodLabel(periodKey: string): string {
  const [y, m] = periodKey.split('-');
  return `${MONTH_NAMES_ID[m] || m} ${y}`;
}

export function AccountingPage({
  data,
  role,
  filter,
  onFilterChange,
  userUid,
  initialTab,
  initialSubView,
  onNavigateRoute,
  onSaveTransaction,
  onUpdateTransactionStatus,
  onDeleteTransaction,
  onSaveMasterItem,
  onDeleteMasterItem,
  onSaveSettings,
  onArchiveCycleWithSummary,
}: AccountingPageProps) {
  const { openPrintPreview, userName } = useDataSync();
  const isManagement = role === 'management';
  const [kpiModal, setKpiModal] = useState<UniversalKpiPayload | null>(null);
  const [quickStatusTx, setQuickStatusTx] = useState<Transaction | null>(null);

  const allowedTabs = useMemo<AccountingTab[]>(() => {
    const all: Array<{ key: AccountingTab; managementOnly?: boolean }> = [
      { key: 'ringkasan' },
      { key: 'transaksi', managementOnly: true },
      { key: 'jurnal' },
      { key: 'piutang' },
      { key: 'utang' },
      { key: 'rekonsiliasi' },
      { key: 'capex' },
      { key: 'opex' },
      { key: 'periode' },
      { key: 'pengaturan', managementOnly: true },
    ];
    return all.filter((t) => (t.managementOnly ? isManagement : true)).map((t) => t.key);
  }, [isManagement]);

  const [tab, setTab] = useState<AccountingTab>((initialTab as AccountingTab) || 'ringkasan');

  // Sub-view state for Jurnal & Buku Besar (controlled via Sidebar routes)
  const [journalView, setJournalView] = useState<'jurnal' | 'buku_besar'>(
    initialSubView === 'buku-besar' || initialSubView === 'neraca-saldo' ? 'buku_besar' : 'jurnal'
  );
  const [journalCodeFilter, setJournalCodeFilter] = useState<string>('ALL');
  const [journalSearch, setJournalSearch] = useState('');
  const [journalDateFrom, setJournalDateFrom] = useState('');
  const [journalDateTo, setJournalDateTo] = useState('');
  const [journalSortPreset, setJournalSortPreset] = useState('date_desc');

  const [selectedCoaCode, setSelectedCoaCode] = useState<string>('1101');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerDateFrom, setLedgerDateFrom] = useState('');
  const [ledgerDateTo, setLedgerDateTo] = useState('');
  const [ledgerSortPreset, setLedgerSortPreset] = useState('date_asc');

  // Piutang & Utang compact toolbar filter states
  const [arSearch, setArSearch] = useState('');
  const [arBucket, setArBucket] = useState('ALL');
  const [arDateFrom, setArDateFrom] = useState('');
  const [arDateTo, setArDateTo] = useState('');
  const [arSortPreset, setArSortPreset] = useState('date_desc');

  const [apSearch, setApSearch] = useState('');
  const [apBucket, setApBucket] = useState('ALL');
  const [apDateFrom, setApDateFrom] = useState('');
  const [apDateTo, setApDateTo] = useState('');
  const [apSortPreset, setApSortPreset] = useState('date_desc');

  // CAPEX, OPEX, REK, Periode compact filter states
  const [capexSearch, setCapexSearch] = useState('');
  const [capexCatFilter, setCapexCatFilter] = useState('ALL');
  const [capexDateFrom, setCapexDateFrom] = useState('');
  const [capexDateTo, setCapexDateTo] = useState('');
  const [capexSortPreset, setCapexSortPreset] = useState('date_desc');

  const [opexSearch, setOpexSearch] = useState('');
  const [opexGroupFilter, setOpexGroupFilter] = useState('ALL');
  const [opexStatusFilter, setOpexStatusFilter] = useState('ALL');
  const [opexDateFrom, setOpexDateFrom] = useState('');
  const [opexDateTo, setOpexDateTo] = useState('');
  const [opexSortPreset, setOpexSortPreset] = useState('date_desc');

  const [rekSearch, setRekSearch] = useState('');
  const [rekDirFilter, setRekDirFilter] = useState('ALL');
  const [rekDateFrom, setRekDateFrom] = useState('');
  const [rekDateTo, setRekDateTo] = useState('');
  const [rekSortPreset, setRekSortPreset] = useState('date_desc');

  const [periodSearch, setPeriodSearch] = useState('');
  const [periodLockFilter, setPeriodLockFilter] = useState('ALL');
  const [periodSortPreset, setPeriodSortPreset] = useState('periodKey_desc');

  useEffect(() => {
    if (initialTab && allowedTabs.includes(initialTab as AccountingTab)) {
      setTab(initialTab as AccountingTab);
    }
  }, [initialTab, allowedTabs]);

  useEffect(() => {
    if (initialSubView === 'buku-besar' || initialSubView === 'neraca-saldo') {
      setJournalView('buku_besar');
    } else if (initialSubView === 'jurnal') {
      setJournalView('jurnal');
    }
  }, [initialSubView]);

  useEffect(() => {
    if (!allowedTabs.includes(tab)) {
      setTab('ringkasan');
    }
  }, [allowedTabs, tab]);

  // Opening cash state
  const [openingInput, setOpeningInput] = useState(String(data.settings.openingCashBalance));
  const [savingCash, setSavingCash] = useState(false);

  // Quick REK adjustment state
  const [rekDate, setRekDate] = useState(getTodayWIB());
  const [rekDirection, setRekDirection] = useState<'in' | 'out'>('in');
  const [rekAmount, setRekAmount] = useState('');
  const [rekDesc, setRekDesc] = useState('');
  const [savingRek, setSavingRek] = useState(false);

  // Settlement modal state (for Piutang & Utang)
  const [settleTarget, setSettleTarget] = useState<{
    kind: 'receivable' | 'payable';
    item: AgingItem;
  } | null>(null);
  const [settleAmount, setSettleAmount] = useState('');
  const [settleDate, setSettleDate] = useState(getTodayWIB());
  const [settleNote, setSettleNote] = useState('');
  const [settleAttachment, setSettleAttachment] = useState('');
  const [savingSettle, setSavingSettle] = useState(false);
  const [waPiutangPreview, setWaPiutangPreview] = useState<WhatsAppPreviewPayload | null>(null);

  // Period close modal state
  const [closingCandidate, setClosingCandidate] = useState<{
    periodKey: string;
    label: string;
    txCount: number;
    openingCashBalance: number;
    closingCashBalance: number;
    netProfit: number;
  } | null>(null);
  const [savingPeriod, setSavingPeriod] = useState(false);

  // Accounting settings form state
  const [zakatInput, setZakatInput] = useState(String(data.settings.zakatRate));
  const [depMethod, setDepMethod] = useState<'Garis Lurus' | 'Saldo Menurun'>(
    data.settings.depreciationMethod || 'Garis Lurus'
  );
  const [includeDep, setIncludeDep] = useState(Boolean(data.settings.includeDepreciationInProfit));
  const [savingParams, setSavingParams] = useState(false);

  // COA & Mapping CRUD Modal state
  const [coaModalOpen, setCoaModalOpen] = useState(false);
  const [editingCoa, setEditingCoa] = useState<MasterItem | null>(null);
  const [coaCode, setCoaCode] = useState('');
  const [coaName, setCoaName] = useState('');
  const [coaType, setCoaType] = useState('Aset');
  const [coaNormal, setCoaNormal] = useState<'Debit' | 'Kredit'>('Debit');

  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [editingMap, setEditingMap] = useState<MasterItem | null>(null);
  const [mapCode, setMapCode] = useState('PJL');
  const [mapName, setMapName] = useState('');
  const [mapDebitCode, setMapDebitCode] = useState('1101');
  const [mapCreditCode, setMapCreditCode] = useState('4101');
  const [savingMaster, setSavingMaster] = useState(false);

  useEffect(() => {
    setOpeningInput(String(data.settings.openingCashBalance));
    setZakatInput(String(data.settings.zakatRate));
    setDepMethod(data.settings.depreciationMethod || 'Garis Lurus');
    setIncludeDep(Boolean(data.settings.includeDepreciationInProfit));
  }, [data.settings]);

  // Global filter metadata
  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle' && m.active),
    [data.masterItems]
  );

  const years = useMemo(() => {
    const set = new Set<string>();
    data.transactions.forEach((t) => set.add(t.date.slice(0, 4)));
    data.productionLogs.forEach((p) => set.add(p.date.slice(0, 4)));
    return Array.from(set).sort().reverse();
  }, [data.transactions, data.productionLogs]);

  // Synchronized filtered datasets
  const filteredTx = useMemo(
    () => filterByGlobal(data.transactions, filter),
    [data.transactions, filter]
  );
  const filteredProd = useMemo(
    () => filterByGlobal(data.productionLogs, filter),
    [data.productionLogs, filter]
  );
  const filteredAtt = useMemo(
    () => filterByGlobal(data.attendanceLogs, filter),
    [data.attendanceLogs, filter]
  );

  const effectiveEndDate = useMemo(() => {
    if (filter.endDate) return filter.endDate;
    if (filter.year !== 'ALL' && filter.month !== 'ALL') {
      const lastDay = new Date(Number(filter.year), Number(filter.month), 0).getDate();
      return `${filter.year}-${filter.month}-${String(lastDay).padStart(2, '0')}`;
    }
    if (filter.year !== 'ALL') return `${filter.year}-12-31`;
    return undefined;
  }, [filter.endDate, filter.year, filter.month]);

  // Core Accounting Engines (Single Source of Truth)
  const kpis = useMemo(
    () =>
      computeExecutiveKPIs(
        filteredTx,
        filteredProd,
        data.masterItems,
        data.settings,
        filter.cycleId,
        filteredAtt,
        data.transactions,
        effectiveEndDate
      ),
    [
      filteredTx,
      filteredProd,
      filteredAtt,
      data.masterItems,
      data.settings,
      data.transactions,
      filter.cycleId,
      effectiveEndDate,
    ]
  );

  const journal = useMemo(
    () => buildGeneralJournal(filteredTx, data.masterItems),
    [filteredTx, data.masterItems]
  );

  const allCoaList = useMemo(
    () =>
      data.masterItems
        .filter((m) => m.kind === 'coa')
        .sort((a, b) => a.code.localeCompare(b.code)),
    [data.masterItems]
  );

  const coaList = useMemo(
    () => allCoaList.filter((m) => m.active),
    [allCoaList]
  );

  const allMappingList = useMemo(
    () =>
      data.masterItems
        .filter((m) => m.kind === 'accountMapping')
        .sort((a, b) => a.code.localeCompare(b.code)),
    [data.masterItems]
  );

  const periodBadge = useMemo(
    () => formatGlobalFilterBadge(filter, cycles),
    [filter, cycles]
  );

  const ledger = useMemo(
    () =>
      buildGeneralLedger(
        journal.entries,
        data.masterItems,
        selectedCoaCode,
        data.settings.openingCashBalance || 0
      ),
    [journal.entries, data.masterItems, selectedCoaCode, data.settings.openingCashBalance]
  );

  const opex = useMemo(
    () => computeOpexSplit(filteredTx, data.masterItems),
    [filteredTx, data.masterItems]
  );
  const capex = useMemo(
    () =>
      computeCapexDepreciation(
        filteredTx,
        data.masterItems,
        effectiveEndDate,
        data.settings.depreciationMethod || 'Garis Lurus'
      ),
    [filteredTx, data.masterItems, effectiveEndDate, data.settings.depreciationMethod]
  );

  const receivables = useMemo(
    () => computeAgingItems(filteredTx, 'receivable', effectiveEndDate, data.masterItems),
    [filteredTx, effectiveEndDate, data.masterItems]
  );
  const payables = useMemo(
    () => computeAgingItems(filteredTx, 'payable', effectiveEndDate, data.masterItems),
    [filteredTx, effectiveEndDate, data.masterItems]
  );

  const capitalAgreedTotal = useMemo(
    () =>
      data.masterItems
        .filter((m) => m.kind === 'investor' && m.active)
        .reduce((s, m) => s + Number(m.meta.agreedCapital || 0), 0),
    [data.masterItems]
  );
  const capitalDiff = kpis.totalCapitalIn - capitalAgreedTotal;

  // Balance Sheet Summary
  const balanceSheet = useMemo(() => {
    const totalAssets = kpis.cashBalance + receivables.totalRemaining + capex.totalBookValue;
    const totalLiabilities = payables.totalRemaining;
    const equityCapital = kpis.netCapital;
    const equityProfit = kpis.netProfit;
    const openingEquity = kpis.openingCash;
    const equityAdjustment = totalAssets - totalLiabilities - equityCapital - equityProfit - openingEquity;
    const totalEquity = equityCapital + equityProfit + openingEquity + equityAdjustment;
    return {
      totalAssets,
      totalLiabilities,
      equityCapital,
      equityProfit,
      openingEquity,
      equityAdjustment,
      totalEquity,
    };
  }, [kpis, receivables.totalRemaining, payables.totalRemaining, capex.totalBookValue]);

  // Accounting Periods (monthly roll-up from all transactions)
  const closedPeriods = useMemo<ClosedAccountingPeriod[]>(
    () =>
      [...(data.settings.closedPeriods || [])].sort((a, b) =>
        b.periodKey.localeCompare(a.periodKey)
      ),
    [data.settings.closedPeriods]
  );

  const periodRows = useMemo(() => {
    const monthKeys = new Set<string>();
    data.transactions.forEach((t) => {
      if (t.date.length >= 7) monthKeys.add(t.date.slice(0, 7));
    });
    closedPeriods.forEach((cp) => monthKeys.add(cp.periodKey));
    if (monthKeys.size === 0) {
      monthKeys.add(getTodayWIB().slice(0, 7));
    }

    const sortedKeys = Array.from(monthKeys).sort();
    let runningCash = data.settings.openingCashBalance || 0;

    return sortedKeys
      .map((periodKey) => {
        const monthTxs = data.transactions.filter((t) => t.date.startsWith(periodKey));
        const openingCash = runningCash;
        let cashIn = 0;
        let cashOut = 0;
        let omset = 0;
        let opexTotal = 0;
        let capexTotal = 0;

        const masterIndex = buildMasterDataIndex(data.masterItems);
        for (const tx of monthTxs) {
          const isSettled =
            classifyPaymentStatus(tx.paymentStatus, tx.paymentStatusId, masterIndex) ===
            'settled';
          const paid = isSettled ? tx.total : tx.paidAmount;
          if (tx.txCode === 'PJL') {
            omset += tx.total;
            cashIn += paid;
          } else if (tx.txCode === 'MDL' || tx.txCode === 'PTG') {
            cashIn += paid;
          } else if (tx.txCode === 'UTG') {
            if (!isTempoPaymentMethod(tx.paymentMethod, tx.paymentMethodId, masterIndex)) {
              cashIn += paid;
            }
          } else if (tx.txCode === 'OPX') {
            opexTotal += tx.total;
            cashOut += paid;
          } else if (tx.txCode === 'CPX') {
            capexTotal += tx.total;
            cashOut += paid;
          } else if (tx.txCode === 'PMD' || tx.txCode === 'KSB') {
            cashOut += paid;
          } else if (tx.txCode === 'REK') {
            if (tx.total >= 0) cashIn += tx.total;
            else cashOut += Math.abs(tx.total);
          }
        }

        const closingCash = openingCash + cashIn - cashOut;
        runningCash = closingCash;
        const closedRecord = closedPeriods.find((cp) => cp.periodKey === periodKey) || null;

        return {
          periodKey,
          label: formatPeriodLabel(periodKey),
          txCount: monthTxs.length,
          omset,
          expenses: opexTotal + capexTotal,
          netProfit: omset - opexTotal,
          openingCashBalance: openingCash,
          closingCashBalance: closingCash,
          closedRecord,
        };
      })
      .reverse();
  }, [data.transactions, data.masterItems, data.settings.openingCashBalance, closedPeriods]);

  const filteredJournalEntries = useMemo(() => {
    const q = journalSearch.trim().toLowerCase();
    const base = journal.entries.filter((e) => {
      if (journalCodeFilter !== 'ALL' && e.txCode !== journalCodeFilter) return false;
      if (!isWithinDateRange(e.date, journalDateFrom, journalDateTo)) return false;
      if (q) {
        const hit =
          e.txNumber.toLowerCase().includes(q) ||
          e.accountCode.toLowerCase().includes(q) ||
          e.accountName.toLowerCase().includes(q) ||
          e.description.toLowerCase().includes(q) ||
          e.txCode.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    // Group debit/credit rows per transaction so double-entry pairs stay intact when sorting
    const groups: Array<{
      key: string;
      date: string;
      txNumber: string;
      description: string;
      amount: number;
      rows: typeof base;
    }> = [];
    const map = new Map<string, (typeof groups)[number]>();

    for (const row of base) {
      const k = row.txId || row.txNumber || row.id;
      let grp = map.get(k);
      if (!grp) {
        grp = {
          key: k,
          date: row.date,
          txNumber: row.txNumber,
          description: row.description,
          amount: Math.max(row.debit, row.credit),
          rows: [],
        };
        map.set(k, grp);
        groups.push(grp);
      } else {
        grp.amount = Math.max(grp.amount, row.debit, row.credit);
      }
      grp.rows.push(row);
    }

    groups.sort((a, b) => {
      switch (journalSortPreset) {
        case 'date_asc':
          return compareDates(a.date, b.date);
        case 'amount_desc':
          return compareNumbers(b.amount, a.amount);
        case 'amount_asc':
          return compareNumbers(a.amount, b.amount);
        case 'txNumber_asc':
          return compareNatural(a.txNumber, b.txNumber);
        case 'date_desc':
        default:
          return compareDates(b.date, a.date);
      }
    });

    return groups.flatMap((g) => g.rows);
  }, [journal.entries, journalCodeFilter, journalSearch, journalDateFrom, journalDateTo, journalSortPreset]);

  const filteredLedgerRows = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    const list = ledger.rows.filter((r) => {
      if (!isWithinDateRange(r.date, ledgerDateFrom, ledgerDateTo)) return false;
      if (q) {
        return (
          r.txNumber.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (ledgerSortPreset) {
        case 'date_desc':
          return compareDates(b.date, a.date);
        case 'debit_desc':
          return compareNumbers(b.debit, a.debit);
        case 'credit_desc':
          return compareNumbers(b.credit, a.credit);
        case 'date_asc':
        default:
          return compareDates(a.date, b.date);
      }
    });
  }, [ledger.rows, ledgerSearch, ledgerDateFrom, ledgerDateTo, ledgerSortPreset]);

  const capexCategories = useMemo(
    () => Array.from(new Set(capex.rows.map((r) => r.category).filter(Boolean))),
    [capex.rows]
  );

  const sortedCapexRows = useMemo(() => {
    const q = capexSearch.trim().toLowerCase();
    const list = capex.rows.filter((r) => {
      if (capexCatFilter !== 'ALL' && r.category !== capexCatFilter) return false;
      if (!isWithinDateRange(r.date, capexDateFrom, capexDateTo)) return false;
      if (q) {
        return (
          r.assetName.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (capexSortPreset) {
        case 'date_asc':
          return compareDates(a.date, b.date);
        case 'acquisitionCost_desc':
          return compareNumbers(b.acquisitionCost, a.acquisitionCost);
        case 'bookValue_desc':
          return compareNumbers(b.bookValue, a.bookValue);
        case 'assetName_asc':
          return compareNatural(a.assetName, b.assetName);
        case 'date_desc':
        default:
          return compareDates(b.date, a.date);
      }
    });
  }, [capex.rows, capexSearch, capexCatFilter, capexDateFrom, capexDateTo, capexSortPreset]);

  const sortedOpexTxs = useMemo(() => {
    const q = opexSearch.trim().toLowerCase();
    const list = opex.opexTxs.filter((t) => {
      const isBaglog = t.category.toLowerCase().includes('baglog');
      if (opexGroupFilter === 'BAGLOG' && !isBaglog) return false;
      if (opexGroupFilter === 'UMUM' && isBaglog) return false;
      if (opexStatusFilter !== 'ALL') {
        const norm = normalizePaymentStatus({
          paymentStatus: t.paymentStatus,
          status: t.status,
          totalAmount: t.total,
          paidAmount: t.paidAmount,
        });
        if (norm !== opexStatusFilter) return false;
      }
      if (!isWithinDateRange(t.date, opexDateFrom, opexDateTo)) return false;
      if (q) {
        return (
          t.counterparty.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.txNumber.toLowerCase().includes(q) ||
          t.cycleId.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (opexSortPreset) {
        case 'date_asc':
          return compareDates(a.date, b.date);
        case 'total_desc':
          return compareNumbers(b.total, a.total);
        case 'total_asc':
          return compareNumbers(a.total, b.total);
        case 'counterparty_asc':
          return compareNatural(a.counterparty, b.counterparty);
        case 'date_desc':
        default:
          return compareDates(b.date, a.date);
      }
    });
  }, [opex.opexTxs, opexSearch, opexGroupFilter, opexStatusFilter, opexDateFrom, opexDateTo, opexSortPreset]);

  const filteredCapexSummary = useMemo(() => {
    let totalAcquisition = 0;
    let totalMonthlyDepreciation = 0;
    let totalAccumulated = 0;
    let totalBookValue = 0;
    for (const r of sortedCapexRows) {
      totalAcquisition += r.acquisitionCost;
      totalMonthlyDepreciation += r.monthlyDepreciation;
      totalAccumulated += r.accumulatedDepreciation;
      totalBookValue += r.bookValue;
    }
    return {
      totalAcquisition,
      totalMonthlyDepreciation,
      totalAccumulated,
      totalBookValue,
    };
  }, [sortedCapexRows]);

  const filteredOpexSummary = useMemo(() => {
    let totalBaglog = 0;
    let baglogCount = 0;
    let totalUmum = 0;
    let umumCount = 0;
    for (const t of sortedOpexTxs) {
      if (t.category.toLowerCase().includes('baglog')) {
        totalBaglog += t.total;
        baglogCount += 1;
      } else {
        totalUmum += t.total;
        umumCount += 1;
      }
    }
    return {
      totalBaglog,
      baglogCount,
      totalUmum,
      umumCount,
      totalOpex: totalBaglog + totalUmum,
    };
  }, [sortedOpexTxs]);

  const rekTxsAll = useMemo(
    () => filteredTx.filter((t) => t.txCode === 'REK'),
    [filteredTx]
  );

  const filteredRekTxs = useMemo(() => {
    const q = rekSearch.trim().toLowerCase();
    const list = rekTxsAll.filter((t) => {
      if (rekDirFilter === 'in' && t.total < 0) return false;
      if (rekDirFilter === 'out' && t.total >= 0) return false;
      if (!isWithinDateRange(t.date, rekDateFrom, rekDateTo)) return false;
      if (q) {
        return (
          t.txNumber.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.counterparty.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (rekSortPreset) {
        case 'date_asc':
          return compareDates(a.date, b.date);
        case 'total_desc':
          return compareNumbers(Math.abs(b.total), Math.abs(a.total));
        case 'date_desc':
        default:
          return compareDates(b.date, a.date);
      }
    });
  }, [rekTxsAll, rekSearch, rekDirFilter, rekDateFrom, rekDateTo, rekSortPreset]);

  const sortedPeriodRows = useMemo(() => {
    const q = periodSearch.trim().toLowerCase();
    const list = periodRows.filter((p) => {
      if (periodLockFilter === 'LOCKED' && !p.closedRecord) return false;
      if (periodLockFilter === 'OPEN' && p.closedRecord) return false;
      if (q) {
        return (
          p.label.toLowerCase().includes(q) ||
          p.periodKey.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (periodSortPreset) {
        case 'periodKey_asc':
          return compareNatural(a.periodKey, b.periodKey);
        case 'omset_desc':
          return compareNumbers(b.omset, a.omset);
        case 'closingCashBalance_desc': {
          const aCash = a.closedRecord ? a.closedRecord.closingCashBalance : a.closingCashBalance;
          const bCash = b.closedRecord ? b.closedRecord.closingCashBalance : b.closingCashBalance;
          return compareNumbers(bCash, aCash);
        }
        case 'periodKey_desc':
        default:
          return compareNatural(b.periodKey, a.periodKey);
      }
    });
  }, [periodRows, periodSearch, periodLockFilter, periodSortPreset]);

  // Handlers
  const handleLockOpeningCash = async (lock: boolean) => {
    if (!isManagement) return;
    setSavingCash(true);
    try {
      await onSaveSettings({
        ...data.settings,
        openingCashBalance: preserveNumericPrecision(parseLocalizedDecimal(openingInput, 0), 4),
        openingCashLocked: lock,
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setSavingCash(false);
    }
  };

  const handleSaveRekAdjustment = async (e: FormEvent) => {
    e.preventDefault();
    if (!isManagement) return;
    const rawAmount = Math.abs(preserveNumericPrecision(parseLocalizedDecimal(rekAmount, 0), 4));
    if (rawAmount <= 0 || !rekDesc.trim()) {
      notify.error('Masukkan nominal penyesuaian (> 0) dan keterangan rekonsiliasi.');
      return;
    }
    setSavingRek(true);
    try {
      const signedTotal = rekDirection === 'in' ? rawAmount : -rawAmount;
      const now = new Date().toISOString();
      const rekCount = data.transactions.filter((t) => t.txCode === 'REK').length + 1;
      const paketUnit = findUnitItem(data.units || [], 'STN-006', 'Paket');
      const tx: Transaction = {
        id: `trx-rek-${Date.now().toString(36)}`,
        txNumber: generateTxNumber('REK', rekCount, rekDate),
        date: rekDate,
        txCode: 'REK',
        category: 'Penyesuaian Rekonsiliasi',
        salesChannel: '',
        ownerName: 'Management',
        investorId: '',
        workerId: '',
        counterparty: 'Internal / Bank',
        description: rekDesc.trim().slice(0, 240),
        productName: 'Penyesuaian Kas',
        quantity: 1,
        satuanId: paketUnit?.id || 'STN-006',
        unit: paketUnit?.symbol || resolveUnitSymbol(data.units || [], 'STN-006', 'Paket'),
        unitPrice: signedTotal,
        total: signedTotal,
        paidAmount: signedTotal,
        paymentStatus: 'Lunas',
        paymentMethod: 'Transfer',
        cycleId: cycles[0]?.code || 'SIKLUS-1',
        notes: `Rekonsiliasi ${rekDirection === 'in' ? 'Penambahan Kas' : 'Pengurangan Kas'}`,
        invoiceNumber: '',
        createdBy: userUid,
        createdAt: now,
        updatedAt: now,
      };
      await onSaveTransaction(tx, true);
      setRekAmount('');
      setRekDesc('');
    } finally {
      setSavingRek(false);
    }
  };

  const openSettleModal = (kind: 'receivable' | 'payable', item: AgingItem) => {
    setSettleTarget({ kind, item });
    setSettleAmount(String(item.remaining));
    setSettleDate(getTodayWIB());
    setSettleNote('');
    setSettleAttachment(item.tx.attachmentUrl || '');
  };

  const openPiutangWaPreview = (item: AgingItem) => {
    const custName = (item.tx.counterparty || 'Pelanggan').trim();
    const matchedCust = data.masterItems.find(
      (m) =>
        m.kind === 'customer' &&
        (m.name.trim().toLowerCase() === custName.toLowerCase() ||
          m.code.trim().toLowerCase() === custName.toLowerCase())
    );
    const phone = String(matchedCust?.meta?.phone || matchedCust?.meta?.whatsapp || '');
    const message = buildInvoiceReminderMessage({
      settings: data.settings,
      farmName: data.tenant.farmName || 'FARMO HUB',
      customerName: custName,
      invoiceNumber: item.tx.invoiceNumber || item.tx.txNumber,
      period: formatDateID(item.tx.date),
      itemsSummary: item.tx.description || item.tx.category,
      totalAmount: item.tx.total,
      paidAmount: item.paid,
      remainingAmount: item.remaining,
      statusLabel: 'PIUTANG',
    });
    setWaPiutangPreview({
      title: 'Tagih Piutang via WhatsApp',
      subtitle: `${item.tx.invoiceNumber || item.tx.txNumber} · ${custName}`,
      recipientName: custName,
      phone,
      message,
    });
  };

  const handleConfirmSettle = async (e: FormEvent) => {
    e.preventDefault();
    if (!isManagement || !settleTarget || savingSettle) return;
    const payNow = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(settleAmount, 0), 4));
    if (payNow <= 0) {
      notify.error('Nominal pelunasan harus lebih besar dari 0.');
      return;
    }
    setSavingSettle(true);
    try {
      const { tx, paid } = settleTarget.item;
      const nextPaid = Math.min(tx.total, paid + payNow);
      const isNowSettled = nextPaid >= tx.total;
      const logEntry = `[Pelunasan ${formatDateID(settleDate)}: ${formatIDR(payNow)}${
        settleNote.trim() ? ` - ${settleNote.trim()}` : ''
      }]`;
      const combinedNotes = [tx.notes, logEntry].filter(Boolean).join(' ').slice(0, 400);

      if (onUpdateTransactionStatus) {
        await onUpdateTransactionStatus({
          transaction: tx,
          targetStatus: isNowSettled ? 'LUNAS' : 'SEBAGIAN',
          paidAmount: nextPaid,
          paymentMethod: tx.paymentMethod || 'Transfer',
          paymentMethodId: tx.paymentMethodId,
          paidAt: settleDate,
          notes: combinedNotes,
          attachmentUrl: settleAttachment.trim() || tx.attachmentUrl || undefined,
          reason: `Pelunasan ${settleTarget.kind === 'receivable' ? 'Piutang' : 'Utang'} ${tx.txNumber} sebesar ${formatIDR(payNow)} (${isNowSettled ? 'LUNAS' : 'SEBAGIAN'})`,
        });
      } else {
        const nextStatus: Transaction['paymentStatus'] = isNowSettled ? 'Lunas' : 'Sebagian';
        const updatedTx: Transaction = {
          ...tx,
          paidAmount: nextPaid,
          remainingAmount: Math.max(0, tx.total - nextPaid),
          paymentStatus: nextStatus,
          status: isNowSettled ? 'LUNAS' : 'SEBAGIAN',
          paidAt: isNowSettled ? settleDate : tx.paidAt,
          notes: combinedNotes,
          attachmentUrl: settleAttachment.trim() || tx.attachmentUrl || undefined,
          updatedAt: new Date().toISOString(),
        };
        await onSaveTransaction(updatedTx, false);
      }
      setSettleTarget(null);
    } finally {
      setSavingSettle(false);
    }
  };

  const handleConfirmClosePeriod = async () => {
    if (!isManagement || !closingCandidate) return;
    setSavingPeriod(true);
    try {
      const now = new Date().toISOString();
      const newClosed: ClosedAccountingPeriod = {
        id: `period-${closingCandidate.periodKey}`,
        periodKey: closingCandidate.periodKey,
        label: closingCandidate.label,
        closedAt: now,
        closedBy: userUid,
        openingCashBalance: closingCandidate.openingCashBalance,
        closingCashBalance: closingCandidate.closingCashBalance,
        netProfit: closingCandidate.netProfit,
        txCount: closingCandidate.txCount,
      };
      const existing = (data.settings.closedPeriods || []).filter(
        (p) => p.periodKey !== closingCandidate.periodKey
      );
      await onSaveSettings({
        ...data.settings,
        closedPeriods: [...existing, newClosed],
        updatedAt: now,
      });
      setClosingCandidate(null);
    } finally {
      setSavingPeriod(false);
    }
  };

  const handleUnlockPeriod = async (periodKey: string) => {
    if (!isManagement) return;
    setSavingPeriod(true);
    try {
      const nextList = (data.settings.closedPeriods || []).filter(
        (p) => p.periodKey !== periodKey
      );
      await onSaveSettings({
        ...data.settings,
        closedPeriods: nextList,
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setSavingPeriod(false);
    }
  };

  const handleSaveAccountingParams = async (e: FormEvent) => {
    e.preventDefault();
    if (!isManagement) return;
    setSavingParams(true);
    try {
      await onSaveSettings({
        ...data.settings,
        zakatRate: Math.max(0, Math.min(100, preserveNumericPrecision(parseLocalizedDecimal(zakatInput, 0), 3))),
        depreciationMethod: depMethod,
        includeDepreciationInProfit: includeDep,
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setSavingParams(false);
    }
  };

  const coaCodeInputRef = useRef<HTMLInputElement>(null);

  const normalizedCoaCode = useMemo(() => normalizeMasterCode(coaCode), [coaCode]);
  const coaDuplicateConflict = useMemo(
    () => findDuplicateMasterItem('coa', coaCode, data.masterItems, editingCoa?.id),
    [coaCode, data.masterItems, editingCoa?.id]
  );
  const nextAutoCoaCode = useMemo(
    () => generateNextMasterCode('coa', data.masterItems),
    [data.masterItems]
  );
  const mapDuplicateConflict = useMemo(
    () => findDuplicateMasterItem('accountMapping', mapCode, data.masterItems, editingMap?.id),
    [mapCode, data.masterItems, editingMap?.id]
  );

  const openCoaModal = (item?: MasterItem) => {
    if (item) {
      setEditingCoa(item);
      setCoaCode(item.code);
      setCoaName(item.name);
      setCoaType(String(item.meta.type || item.meta.accountType || 'Aset'));
      setCoaNormal(item.meta.normalBalance === 'Kredit' ? 'Kredit' : 'Debit');
    } else {
      setEditingCoa(null);
      setCoaCode(generateNextMasterCode('coa', data.masterItems));
      setCoaName('');
      setCoaType('Aset');
      setCoaNormal('Debit');
    }
    setCoaModalOpen(true);
  };

  const handleSaveCoa = async (e: FormEvent) => {
    e.preventDefault();
    if (!isManagement) return;
    const cleanCode = normalizeMasterCode(coaCode).slice(0, 64);
    if (!cleanCode) {
      notify.error('Kode Akun COA wajib diisi.');
      coaCodeInputRef.current?.focus();
      return;
    }
    const conflict = findDuplicateMasterItem('coa', cleanCode, data.masterItems, editingCoa?.id);
    if (conflict) {
      setCoaCode(cleanCode);
      notify.error('Gagal menyimpan: kode sudah digunakan!');
      window.requestAnimationFrame(() => {
        coaCodeInputRef.current?.focus();
        coaCodeInputRef.current?.select();
      });
      return;
    }
    if (!coaName.trim()) {
      notify.error('Nama Akun COA wajib diisi.');
      return;
    }
    setSavingMaster(true);
    try {
      const now = new Date().toISOString();
      const item: MasterItem = {
        id: editingCoa?.id || buildMasterItemDocId('coa', cleanCode),
        kind: 'coa',
        code: cleanCode,
        codeNormalized: cleanCode,
        name: coaName.trim(),
        active: editingCoa ? editingCoa.active : true,
        meta: {
          type: coaType,
          accountType: coaType,
          normalBalance: coaNormal,
        },
        createdAt: editingCoa?.createdAt || now,
        updatedAt: now,
      };
      await onSaveMasterItem(item, !editingCoa);
      setCoaModalOpen(false);
    } catch (err) {
      if (err instanceof DuplicateMasterCodeError) {
        window.requestAnimationFrame(() => {
          coaCodeInputRef.current?.focus();
          coaCodeInputRef.current?.select();
        });
      }
    } finally {
      setSavingMaster(false);
    }
  };

  const openMapModal = (item?: MasterItem) => {
    if (item) {
      setEditingMap(item);
      setMapCode(item.code);
      setMapName(item.name);
      setMapDebitCode(String(item.meta.debitCode || '1101'));
      setMapCreditCode(String(item.meta.creditCode || '4101'));
    } else {
      setEditingMap(null);
      setMapCode(generateNextMasterCode('accountMapping', data.masterItems));
      setMapName('');
      setMapDebitCode('1101');
      setMapCreditCode('4101');
    }
    setMapModalOpen(true);
  };

  const handleSaveMapping = async (e: FormEvent) => {
    e.preventDefault();
    if (!isManagement) return;
    const cleanCode = normalizeMasterCode(mapCode).slice(0, 64);
    if (!cleanCode || !mapName.trim()) {
      notify.error('Kode transaksi dan nama mapping wajib diisi.');
      return;
    }
    const conflict = findDuplicateMasterItem('accountMapping', cleanCode, data.masterItems, editingMap?.id);
    if (conflict) {
      notify.error('Gagal menyimpan: kode sudah digunakan!');
      return;
    }
    setSavingMaster(true);
    try {
      const now = new Date().toISOString();
      const item: MasterItem = {
        id: editingMap?.id || buildMasterItemDocId('accountMapping', cleanCode),
        kind: 'accountMapping',
        code: cleanCode,
        codeNormalized: cleanCode,
        name: mapName.trim(),
        active: editingMap ? editingMap.active : true,
        meta: {
          ...(editingMap?.meta || {}),
          debitCode: mapDebitCode,
          creditCode: mapCreditCode,
        },
        createdAt: editingMap?.createdAt || now,
        updatedAt: now,
      };
      await onSaveMasterItem(item, !editingMap);
      setMapModalOpen(false);
    } catch {
      // Keep modal open on error
    } finally {
      setSavingMaster(false);
    }
  };

  const openAccountingKpi = (kind: 'assets' | 'liabilities' | 'equity' | 'netProfit') => {
    const mapTxRow = (t: Transaction) => ({
      id: t.id,
      date: formatDateID(t.date),
      code: `${t.txCode} · ${t.txNumber}`,
      description: `${t.counterparty} — ${t.description}`,
      nominal: formatIDR(t.total),
      rawAmount: t.total,
      details: [
        { label: 'Kategori', value: t.category },
        { label: 'Status', value: t.paymentStatus },
        { label: 'Metode', value: t.paymentMethod },
        { label: 'Siklus', value: t.cycleId },
      ],
    });

    if (kind === 'assets') {
      setKpiModal({
        title: 'Total Aset Tercatat',
        icon: Landmark,
        periodBadge,
        heroValue: formatIDR(balanceSheet.totalAssets),
        heroTone: 'green',
        statusLine: 'Akumulasi posisi Kas & Bank, Piutang belum tertagih, dan Nilai Buku Aset Tetap (CAPEX).',
        breakdown: [
          { label: 'Saldo Kas & Bank Aktif', sign: '+', value: formatIDR(kpis.cashBalance), tone: 'green' },
          { label: 'Piutang Usaha & Kasbon Belum Lunas', sign: '+', value: formatIDR(receivables.totalRemaining) },
          { label: 'Nilai Buku Aset Tetap (CAPEX)', sign: '+', value: formatIDR(capex.totalBookValue) },
          { label: 'Total Aset (Aktiva)', sign: '=', value: formatIDR(balanceSheet.totalAssets), emphasis: true, tone: 'green' },
        ],
        records: [
          ...capex.rows.map((r) => ({
            id: `cpx-${r.txId}`,
            date: formatDateID(r.date),
            code: 'ASET CAPEX',
            description: `${r.assetName} (${r.category})`,
            nominal: formatIDR(r.bookValue),
            nominalTone: 'green' as const,
            rawAmount: r.bookValue,
            details: [
              { label: 'Nilai Perolehan', value: formatIDR(r.acquisitionCost) },
              { label: 'Akumulasi Susut', value: formatIDR(r.accumulatedDepreciation) },
              { label: 'Umur Terpakai', value: `${r.monthsElapsed} / ${r.usefulLifeMonths} bln` },
            ],
          })),
          ...receivables.items.map((r) => ({
            id: `ar-${r.tx.id}`,
            date: formatDateID(r.tx.date),
            code: `PIUTANG · ${r.tx.txNumber}`,
            description: `${r.tx.counterparty} — ${r.tx.description}`,
            nominal: formatIDR(r.remaining),
            nominalTone: 'amber' as const,
            rawAmount: r.remaining,
            details: [
              { label: 'Total Tagihan', value: formatIDR(r.tx.total) },
              { label: 'Sudah Dibayar', value: formatIDR(r.paid) },
              { label: 'Umur Piutang', value: `${r.daysOutstanding} hari (${r.bucket})` },
            ],
          })),
        ],
        relatedRoute: '/akuntansi/capex',
        relatedLabel: 'Buka Daftar Aset CAPEX',
        exportFileName: 'FamoHUB_Total_Aset',
      });
    } else if (kind === 'liabilities') {
      setKpiModal({
        title: 'Total Kewajiban (Utang)',
        icon: Wallet,
        periodBadge,
        heroValue: formatIDR(balanceSheet.totalLiabilities),
        heroTone: balanceSheet.totalLiabilities > 0 ? 'amber' : 'green',
        statusLine: `${payables.items.length} faktur utang vendor & kewajiban yang masih perlu dilunasi.`,
        inverseTrend: true,
        breakdown: [
          { label: 'Umur 0–7 Hari', sign: '+', value: formatIDR(payables.buckets['0–7 Hari']) },
          { label: 'Umur 8–30 Hari', sign: '+', value: formatIDR(payables.buckets['8–30 Hari']) },
          { label: 'Umur 31–60 Hari', sign: '+', value: formatIDR(payables.buckets['31–60 Hari']), tone: payables.buckets['31–60 Hari'] > 0 ? 'amber' : 'neutral' },
          { label: 'Umur >60 Hari (Prioritas)', sign: '+', value: formatIDR(payables.buckets['>60 Hari']), tone: payables.buckets['>60 Hari'] > 0 ? 'red' : 'neutral' },
          { label: 'Total Kewajiban Belum Lunas', sign: '=', value: formatIDR(balanceSheet.totalLiabilities), emphasis: true, tone: 'amber' },
        ],
        records: payables.items.map((p) => ({
          id: p.tx.id,
          date: formatDateID(p.tx.date),
          code: `${p.tx.txCode} · ${p.tx.txNumber}`,
          description: `${p.tx.counterparty} — ${p.tx.description}`,
          nominal: formatIDR(p.remaining),
          nominalTone: p.bucket === '>60 Hari' ? 'red' : 'amber',
          rawAmount: p.remaining,
          details: [
            { label: 'Total Tagihan', value: formatIDR(p.tx.total) },
            { label: 'Sudah Dibayar', value: formatIDR(p.paid) },
            { label: 'Umur Utang', value: `${p.daysOutstanding} hari (${p.bucket})` },
          ],
        })),
        relatedRoute: '/akuntansi/utang',
        relatedLabel: 'Kelola Pelunasan Utang',
        exportFileName: 'FamoHUB_Total_Kewajiban',
      });
    } else if (kind === 'equity') {
      const capTxs = filteredTx.filter((t) => t.txCode === 'MDL' || t.txCode === 'PMD');
      setKpiModal({
        title: 'Ekuitas Bersih',
        icon: Coins,
        periodBadge,
        heroValue: formatIDR(balanceSheet.totalEquity),
        heroTone: balanceSheet.totalEquity >= 0 ? 'green' : 'red',
        statusLine: 'Kekayaan bersih usaha berdasarkan persamaan Aset − Kewajiban.',
        breakdown: [
          { label: 'Modal Disetor Bersih (MDL − PMD)', sign: '+', value: formatIDR(balanceSheet.equityCapital) },
          { label: 'Laba / Rugi Berjalan', sign: balanceSheet.equityProfit >= 0 ? '+' : '−', value: formatIDR(Math.abs(balanceSheet.equityProfit)), tone: balanceSheet.equityProfit >= 0 ? 'green' : 'red' },
          { label: 'Saldo Awal & Penyesuaian Ekuitas', sign: '+', value: formatIDR(balanceSheet.openingEquity + balanceSheet.equityAdjustment) },
          { label: 'Total Ekuitas Bersih', sign: '=', value: formatIDR(balanceSheet.totalEquity), emphasis: true, tone: 'green' },
        ],
        records: capTxs.map((t) => ({
          ...mapTxRow(t),
          nominalTone: t.txCode === 'MDL' ? 'green' : 'amber',
        })),
        relatedRoute: '/akuntansi/rekonsiliasi',
        relatedLabel: 'Buka Audit Rekonsiliasi',
        exportFileName: 'FamoHUB_Ekuitas_Bersih',
      });
    } else {
      const plTxs = filteredTx.filter((t) => t.txCode === 'PJL' || t.txCode === 'OPX');
      setKpiModal({
        title: 'Laba / Rugi Bersih',
        icon: TrendingUp,
        periodBadge,
        heroValue: formatIDR(kpis.netProfit),
        heroTone: kpis.netProfit >= 0 ? 'green' : 'red',
        statusLine: data.settings.includeDepreciationInProfit
          ? 'Sudah memperhitungkan penyusutan aset tetap (CAPEX).'
          : 'Dihitung dari pendapatan usaha dikurangi beban operasional (OPEX).',
        breakdown: [
          { label: 'Omset Produk Utama (Tiramo)', sign: '+', value: formatIDR(kpis.revenueTiramo), tone: 'green' },
          { label: 'Pendapatan Titip Jual', sign: '+', value: formatIDR(kpis.revenueTitip) },
          { label: 'OPEX Baglog', sign: '−', value: formatIDR(kpis.opexBaglog), tone: 'red' },
          { label: 'OPEX Umum (Upah & Rutin)', sign: '−', value: formatIDR(kpis.opexUmum), tone: 'red' },
          { label: 'Penyusutan CAPEX Terapkan', sign: '−', value: formatIDR(kpis.depreciationApplied), tone: 'amber' },
          { label: 'Laba / Rugi Bersih', sign: '=', value: formatIDR(kpis.netProfit), emphasis: true, tone: kpis.netProfit >= 0 ? 'green' : 'red' },
        ],
        records: plTxs.map((t) => ({
          ...mapTxRow(t),
          nominalTone: t.txCode === 'PJL' ? 'green' : 'red',
        })),
        relatedRoute: '/akuntansi/opex',
        relatedLabel: 'Audit Beban OPEX',
        exportFileName: 'FamoHUB_Laba_Rugi_Bersih',
      });
    }
  };

  const renderAgingSection = (
    kind: 'receivable' | 'payable',
    aging: ReturnType<typeof computeAgingItems>
  ) => {
    const isReceivable = kind === 'receivable';
    const searchVal = isReceivable ? arSearch : apSearch;
    const setSearchVal = isReceivable ? setArSearch : setApSearch;
    const bucketVal = isReceivable ? arBucket : apBucket;
    const setBucketVal = isReceivable ? setArBucket : setApBucket;
    const dFrom = isReceivable ? arDateFrom : apDateFrom;
    const dTo = isReceivable ? arDateTo : apDateTo;
    const setDFrom = isReceivable ? setArDateFrom : setApDateFrom;
    const setDTo = isReceivable ? setArDateTo : setApDateTo;
    const sortVal = isReceivable ? arSortPreset : apSortPreset;
    const setSortVal = isReceivable ? setArSortPreset : setApSortPreset;

    const q = searchVal.trim().toLowerCase();
    const filteredItems = aging.items.filter((it) => {
      if (bucketVal !== 'ALL' && it.bucket !== bucketVal) return false;
      if (!isWithinDateRange(it.tx.date, dFrom, dTo)) return false;
      if (q) {
        return (
          it.tx.counterparty.toLowerCase().includes(q) ||
          it.tx.txNumber.toLowerCase().includes(q) ||
          it.tx.description.toLowerCase().includes(q) ||
          (it.tx.invoiceNumber || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    const filteredBuckets: Record<'0–7 Hari' | '8–30 Hari' | '31–60 Hari' | '>60 Hari', number> = {
      '0–7 Hari': 0,
      '8–30 Hari': 0,
      '31–60 Hari': 0,
      '>60 Hari': 0,
    };
    let filteredTotalRemaining = 0;
    for (const it of filteredItems) {
      filteredTotalRemaining += it.remaining;
      if (it.bucket in filteredBuckets) {
        filteredBuckets[it.bucket as keyof typeof filteredBuckets] += it.remaining;
      }
    }

    const resetAgingFilters = () => {
      setSearchVal('');
      setBucketVal('ALL');
      setDFrom('');
      setDTo('');
    };

    const sortedItems = [...filteredItems].sort((a, b) => {
      switch (sortVal) {
        case 'date_asc':
          return compareDates(a.tx.date, b.tx.date);
        case 'remaining_desc':
          return compareNumbers(b.remaining, a.remaining);
        case 'daysOutstanding_desc':
          return compareNumbers(b.daysOutstanding, a.daysOutstanding);
        case 'counterparty_asc':
          return compareNatural(a.tx.counterparty, b.tx.counterparty);
        case 'date_desc':
        default:
          return compareDates(b.tx.date, a.tx.date);
      }
    });

    const agingFilterFields: FilterFieldConfig[] = [
      {
        key: 'bucket',
        label: 'Kategori Umur Tagihan',
        type: 'select',
        defaultValue: 'ALL',
        searchable: false,
        span: 2,
        options: [
          { value: 'ALL', label: 'Semua Umur Tagihan' },
          { value: '0–7 Hari', label: '0–7 Hari' },
          { value: '8–30 Hari', label: '8–30 Hari' },
          { value: '31–60 Hari', label: '31–60 Hari' },
          { value: '>60 Hari', label: '>60 Hari' },
        ],
      },
    ];

    return (
      <div className="space-y-5">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 col-span-2 lg:col-span-1">
            <div className="text-xs text-[#54675B]">
              {isReceivable ? 'Total Piutang Aktif' : 'Total Utang Aktif'}
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#0B5D2A] mt-1">
              {formatIDR(filteredTotalRemaining)}
            </div>
            <div className="text-[11px] text-[#627569] mt-1">{filteredItems.length} faktur belum lunas</div>
          </div>
          {(['0–7 Hari', '8–30 Hari', '31–60 Hari', '>60 Hari'] as const).map((bucket) => (
            <div key={bucket} className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
              <div className="text-xs text-[#54675B]">Umur {bucket}</div>
              <div
                className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                  bucket === '>60 Hari' && filteredBuckets[bucket] > 0
                    ? 'text-red-600'
                    : bucket === '31–60 Hari' && filteredBuckets[bucket] > 0
                      ? 'text-[#D98A36]'
                      : 'text-[#111C15]'
                }`}
              >
                {formatIDR(filteredBuckets[bucket])}
              </div>
            </div>
          ))}
        </div>

        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8E5] space-y-3">
            <div>
              <h2 className="text-sm font-bold text-[#111C15]">
                {isReceivable
                  ? 'Daftar Piutang Pelanggan & Kasbon Belum Lunas'
                  : 'Daftar Utang Vendor & Kewajiban Belum Lunas'}
              </h2>
              <p className="text-xs text-[#627569]">
                Otomatis terhubung dengan Transaksi Keuangan & Saldo Kas.
              </p>
            </div>
            <CompactFilterToolbar
              search={searchVal}
              onSearchChange={setSearchVal}
              searchPlaceholder={
                isReceivable
                  ? 'Cari pelanggan, no. transaksi, atau invoice...'
                  : 'Cari vendor, no. transaksi, atau keterangan...'
              }
              sortOptions={AGING_COMPACT_SORT_OPTIONS}
              sortValue={sortVal}
              defaultSortValue="date_desc"
              onSortChange={setSortVal}
              filters={agingFilterFields}
              values={{ bucket: bucketVal }}
              onApplyAll={({ values: next, dateFrom, dateTo }) => {
                setBucketVal(next.bucket || 'ALL');
                setDFrom(dateFrom);
                setDTo(dateTo);
              }}
              onResetFilters={resetAgingFilters}
              showDateRange
              dateFrom={dFrom}
              dateTo={dTo}
              onDateRangeChange={({ dateFrom, dateTo }) => {
                setDFrom(dateFrom);
                setDTo(dateTo);
              }}
              resultCount={sortedItems.length}
              totalCount={aging.items.length}
              countLabel="faktur"
              rightSlot={
                <ExcelToolbarMenu
                  onExportFiltered={() =>
                    exportDatasetToExcel(
                      isReceivable ? 'Daftar_Piutang' : 'Daftar_Utang',
                      isReceivable ? 'Piutang' : 'Utang',
                      sortedItems.map((it) => ({
                        Tanggal: it.tx.date,
                        'No Transaksi': it.tx.txNumber,
                        Kode: it.tx.txCode,
                        'Pelanggan / Vendor': it.tx.counterparty,
                        Deskripsi: it.tx.description,
                        'Total Tagihan (Rp)': Number(it.tx.total) || 0,
                        'Sudah Dibayar (Rp)': Number(it.paid) || 0,
                        'Sisa Tagihan (Rp)': Number(it.remaining) || 0,
                        'Umur (Hari)': it.daysOutstanding,
                        Kategori_Umur: it.bucket,
                        Status: getPaymentStatusMeta({
                          paymentStatus: it.tx.paymentStatus,
                          status: it.tx.status,
                          totalAmount: it.tx.total,
                          paidAmount: it.paid,
                        }).label,
                      }))
                    )
                  }
                  filteredCount={sortedItems.length}
                  totalCount={aging.items.length}
                  onPrint={() =>
                    openPrintPreview({
                      title: isReceivable
                        ? 'Laporan Daftar Piutang Pelanggan & Kasbon'
                        : 'Laporan Daftar Utang Vendor & Kewajiban',
                      subtitle: `${sortedItems.length} faktur belum lunas`,
                      periodLabel: periodBadge,
                      paperSize: 'A4',
                      orientation: 'landscape',
                      mode: 'table',
                      summaryCards: [
                        {
                          label: isReceivable ? 'Total Piutang Aktif' : 'Total Utang Aktif',
                          value: formatIDR(aging.totalRemaining),
                          emphasis: isReceivable ? 'positive' : 'accent',
                        },
                        { label: 'Umur 0–7 Hari', value: formatIDR(aging.buckets['0–7 Hari']) },
                        { label: 'Umur 8–30 Hari', value: formatIDR(aging.buckets['8–30 Hari']) },
                        {
                          label: 'Umur >60 Hari',
                          value: formatIDR(aging.buckets['>60 Hari']),
                          emphasis: aging.buckets['>60 Hari'] > 0 ? 'negative' : 'normal',
                        },
                      ],
                      columns: [
                        { key: 'date', label: 'Tanggal' },
                        { key: 'txNumber', label: 'No. Ref' },
                        { key: 'party', label: isReceivable ? 'Pelanggan' : 'Vendor' },
                        { key: 'desc', label: 'Deskripsi' },
                        { key: 'total', label: 'Total (Rp)', align: 'right', numeric: true },
                        { key: 'paid', label: 'Dibayar (Rp)', align: 'right', numeric: true },
                        { key: 'remaining', label: 'Sisa (Rp)', align: 'right', numeric: true },
                        { key: 'age', label: 'Umur', align: 'right' },
                      ],
                      rows: sortedItems.map((it) => ({
                        date: formatDateID(it.tx.date),
                        txNumber: it.tx.txNumber,
                        party: it.tx.counterparty,
                        desc: it.tx.description,
                        total: formatIDR(it.tx.total),
                        paid: formatIDR(it.paid),
                        remaining: formatIDR(it.remaining),
                        age: `${it.daysOutstanding} hr (${it.bucket})`,
                      })),
                      totals: [
                        {
                          label: isReceivable ? 'Total Sisa Piutang' : 'Total Sisa Utang',
                          value: formatIDR(aging.totalRemaining),
                          emphasis: isReceivable ? 'positive' : 'accent',
                        },
                      ],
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
                  <th className="px-4 py-3">Tanggal & Ref</th>
                  <th className="px-4 py-3">{isReceivable ? 'Pelanggan / Pihak' : 'Vendor / Pihak'}</th>
                  <th className="px-4 py-3">Umur</th>
                  <th className="px-4 py-3 text-right">Total Tagihan</th>
                  <th className="px-4 py-3 text-right">Sudah Dibayar</th>
                  <th className="px-4 py-3 text-right">Sisa</th>
                  {isManagement && <th className="px-4 py-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5]">
                {sortedItems.map((item) => (
                  <tr key={item.tx.id} className="hover:bg-[#F9FBFA]">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="text-xs font-medium text-[#111C15]">
                        {formatDateID(item.tx.date)}
                      </div>
                      <div className="text-[11px] font-mono text-[#6B7E72]">
                        {item.tx.txCode} · {item.tx.txNumber}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#111C15] dark:text-white text-xs">
                          {item.tx.counterparty}
                        </span>
                        <AttachmentBadgeLink url={item.tx.attachmentUrl} label="Bukti" />
                      </div>
                      <div className="text-xs text-[#627569] truncate max-w-xs">
                        {item.tx.description}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-semibold font-mono tabular-nums ${
                          item.bucket === '>60 Hari'
                            ? 'text-red-600'
                            : item.bucket === '31–60 Hari'
                              ? 'text-[#D98A36]'
                              : 'text-[#3C5043]'
                        }`}
                      >
                        {item.daysOutstanding} hr
                      </span>
                      <div className="text-[11px] text-[#6B7E72]">{item.bucket}</div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                      {formatIDR(item.tx.total)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#54675B]">
                      {formatIDR(item.paid)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-bold text-[#111C15]">
                      {formatIDR(item.remaining)}
                    </td>
                    {isManagement && (
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          {isReceivable && (
                            <button
                              type="button"
                              onClick={() => openPiutangWaPreview(item)}
                              title="Kirim pengingat tagihan via WhatsApp"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-[#0B5D2A]/25 dark:hover:bg-[#0B5D2A]/40 text-[#0B5D2A] dark:text-[#86EFAC] border border-emerald-200/80 dark:border-[#1E3A2A] transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              Tagih WA
                            </button>
                          )}
                          <RippleButton
                            type="button"
                            variant="secondary"
                            onClick={() => openSettleModal(kind, item)}
                            className="px-3 py-1.5 text-xs"
                          >
                            Catat Pelunasan
                          </RippleButton>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {sortedItems.length === 0 && (
                  <tr>
                    <td colSpan={isManagement ? 7 : 6} className="px-4 py-4">
                      <FilterEmptyState
                        title={
                          aging.items.length === 0
                            ? isReceivable
                              ? 'Seluruh piutang sudah lunas'
                              : 'Tidak ada utang usaha aktif'
                            : 'Tidak ada faktur yang sesuai filter'
                        }
                        description={
                          aging.items.length === 0
                            ? isReceivable
                              ? 'Seluruh piutang pada periode filter ini sudah lunas.'
                              : 'Tidak ada utang usaha yang belum lunas pada periode filter ini.'
                            : 'Coba ubah rentang tanggal, kategori umur, atau reset filter untuk melihat semua data.'
                        }
                        onReset={aging.items.length > 0 ? resetAgingFilters : undefined}
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Synchronized Global Filter + Trial Balance status */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex-1 min-w-0">
          <GlobalFilterBar
            filter={filter}
            onChange={onFilterChange}
            cycles={cycles}
            years={years}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto shrink-0">
          <div className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-[#E2E8E5] text-xs font-medium text-[#3C5043]">
            {journal.isBalanced ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D2A]" />
                <span>Neraca Saldo: SEIMBANG</span>
              </>
            ) : (
              <>
                <ShieldAlert className="w-3.5 h-3.5 text-red-600" />
                <span className="text-red-600">Neraca Saldo: SELISIH</span>
              </>
            )}
          </div>
          {tab === 'ringkasan' && (
            <ExcelToolbarMenu
              onExportFiltered={() =>
                exportDatasetToExcel('Laporan_Keuangan_Ringkasan', 'Laporan_Keuangan', [
                  { Seksi: 'NERACA - ASET', Pos: 'Kas & Bank', 'Nominal (Rp)': kpis.cashBalance },
                  {
                    Seksi: 'NERACA - ASET',
                    Pos: 'Piutang Usaha & Kasbon',
                    'Nominal (Rp)': receivables.totalRemaining,
                  },
                  {
                    Seksi: 'NERACA - ASET',
                    Pos: 'Nilai Buku Aset Tetap (CAPEX)',
                    'Nominal (Rp)': capex.totalBookValue,
                  },
                  {
                    Seksi: 'NERACA - ASET',
                    Pos: 'TOTAL ASET',
                    'Nominal (Rp)': balanceSheet.totalAssets,
                  },
                  {
                    Seksi: 'NERACA - KEWAJIBAN & EKUITAS',
                    Pos: 'Utang Usaha & Pinjaman',
                    'Nominal (Rp)': balanceSheet.totalLiabilities,
                  },
                  {
                    Seksi: 'NERACA - KEWAJIBAN & EKUITAS',
                    Pos: 'Modal Disetor Bersih',
                    'Nominal (Rp)': balanceSheet.equityCapital,
                  },
                  {
                    Seksi: 'NERACA - KEWAJIBAN & EKUITAS',
                    Pos: 'Laba / Rugi Berjalan',
                    'Nominal (Rp)': balanceSheet.equityProfit,
                  },
                  {
                    Seksi: 'NERACA - KEWAJIBAN & EKUITAS',
                    Pos: 'TOTAL KEWAJIBAN + EKUITAS',
                    'Nominal (Rp)': balanceSheet.totalLiabilities + balanceSheet.totalEquity,
                  },
                  {
                    Seksi: 'LABA RUGI',
                    Pos: 'Omset Produk Utama (Tiramo)',
                    'Nominal (Rp)': kpis.revenueTiramo,
                  },
                  {
                    Seksi: 'LABA RUGI',
                    Pos: 'Pendapatan Titip Jual',
                    'Nominal (Rp)': kpis.revenueTitip,
                  },
                  { Seksi: 'LABA RUGI', Pos: 'OPEX Baglog', 'Nominal (Rp)': -kpis.opexBaglog },
                  {
                    Seksi: 'LABA RUGI',
                    Pos: 'OPEX Umum (Upah & Rutin)',
                    'Nominal (Rp)': -kpis.opexUmum,
                  },
                  {
                    Seksi: 'LABA RUGI',
                    Pos: 'Penyusutan CAPEX Terapkan',
                    'Nominal (Rp)': -kpis.depreciationApplied,
                  },
                  {
                    Seksi: 'LABA RUGI',
                    Pos: 'LABA / RUGI BERSIH',
                    'Nominal (Rp)': kpis.netProfit,
                  },
                  { Seksi: 'ARUS KAS', Pos: 'Saldo Kas Awal', 'Nominal (Rp)': kpis.openingCash },
                  { Seksi: 'ARUS KAS', Pos: 'Total Arus Kas Masuk', 'Nominal (Rp)': kpis.totalCashIn },
                  {
                    Seksi: 'ARUS KAS',
                    Pos: 'Total Arus Kas Keluar',
                    'Nominal (Rp)': -kpis.totalCashOut,
                  },
                  { Seksi: 'ARUS KAS', Pos: 'Saldo Kas Akhir', 'Nominal (Rp)': kpis.cashBalance },
                ])
              }
              onPrint={() =>
                openPrintPreview({
                  title: 'Laporan Keuangan Resmi (Neraca, Laba Rugi & Arus Kas)',
                  subtitle: `Status Neraca Saldo: ${journal.isBalanced ? 'SEIMBANG' : 'SELISIH'}`,
                  periodLabel: periodBadge,
                  paperSize: 'A4',
                  orientation: 'portrait',
                  mode: 'table',
                  summaryCards: [
                    { label: 'Total Aset', value: formatIDR(balanceSheet.totalAssets), emphasis: 'positive' },
                    { label: 'Total Kewajiban', value: formatIDR(balanceSheet.totalLiabilities), emphasis: 'accent' },
                    { label: 'Ekuitas Bersih', value: formatIDR(balanceSheet.totalEquity) },
                    {
                      label: 'Laba / Rugi Bersih',
                      value: formatIDR(kpis.netProfit),
                      emphasis: kpis.netProfit >= 0 ? 'positive' : 'negative',
                    },
                  ],
                  columns: [
                    { key: 'section', label: 'Kelompok Laporan', width: '28%' },
                    { key: 'account', label: 'Pos Akuntansi', width: '48%' },
                    { key: 'amount', label: 'Nominal (Rp)', align: 'right', numeric: true, width: '24%' },
                  ],
                  rows: [
                    { section: 'NERACA — ASET', account: 'Kas & Bank', amount: formatIDR(kpis.cashBalance) },
                    { section: 'NERACA — ASET', account: 'Piutang Usaha & Kasbon', amount: formatIDR(receivables.totalRemaining) },
                    { section: 'NERACA — ASET', account: 'Nilai Buku Aset Tetap (CAPEX)', amount: formatIDR(capex.totalBookValue) },
                    { section: 'NERACA — ASET', account: 'TOTAL ASET (AKTIVA)', amount: formatIDR(balanceSheet.totalAssets) },
                    { section: 'NERACA — KEWAJIBAN', account: 'Utang Usaha & Pinjaman', amount: formatIDR(balanceSheet.totalLiabilities) },
                    { section: 'NERACA — EKUITAS', account: 'Modal Disetor Bersih', amount: formatIDR(balanceSheet.equityCapital) },
                    { section: 'NERACA — EKUITAS', account: 'Laba / Rugi Berjalan', amount: formatIDR(balanceSheet.equityProfit) },
                    { section: 'NERACA — EKUITAS', account: 'Saldo Awal & Penyesuaian', amount: formatIDR(balanceSheet.openingEquity + balanceSheet.equityAdjustment) },
                    { section: 'LABA RUGI — PENDAPATAN', account: 'Omset Produk Utama (Tiramo)', amount: formatIDR(kpis.revenueTiramo) },
                    { section: 'LABA RUGI — PENDAPATAN', account: 'Pendapatan Titip Jual', amount: formatIDR(kpis.revenueTitip) },
                    { section: 'LABA RUGI — BEBAN', account: 'OPEX Baglog', amount: `− ${formatIDR(kpis.opexBaglog)}` },
                    { section: 'LABA RUGI — BEBAN', account: 'OPEX Umum (Upah & Rutin)', amount: `− ${formatIDR(kpis.opexUmum)}` },
                    { section: 'LABA RUGI — BEBAN', account: 'Penyusutan CAPEX Terapkan', amount: `− ${formatIDR(kpis.depreciationApplied)}` },
                    { section: 'ARUS KAS', account: 'Saldo Kas Awal', amount: formatIDR(kpis.openingCash) },
                    { section: 'ARUS KAS', account: 'Total Kas Masuk', amount: formatIDR(kpis.totalCashIn) },
                    { section: 'ARUS KAS', account: 'Total Kas Keluar', amount: `− ${formatIDR(kpis.totalCashOut)}` },
                  ],
                  totals: [
                    { label: 'Saldo Kas Akhir', value: formatIDR(kpis.cashBalance), emphasis: 'positive' },
                    {
                      label: 'Laba / Rugi Bersih Periode',
                      value: formatIDR(kpis.netProfit),
                      emphasis: kpis.netProfit >= 0 ? 'positive' : 'negative',
                    },
                  ],
                  signatures: {
                    leftTitle: 'Disusun Oleh',
                    leftName: userName,
                    rightTitle: 'Disetujui Oleh (Owner / Management)',
                  },
                })
              }
            />
          )}
        </div>
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.22, ease: EASE_IOS }}
        >
          {/* 1. RINGKASAN AKUNTANSI */}
          {tab === 'ringkasan' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => openAccountingKpi('assets')}
                  className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-5 transition-all"
                >
                  <div className="flex items-center justify-between">
                    <span className="type-caption text-[#54675B]">Total Aset Tercatat</span>
                    <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
                  </div>
                  <div className="type-kpi-value font-mono text-[#0B5D2A] mt-1.5">
                    {formatIDR(balanceSheet.totalAssets)}
                  </div>
                  <div className="text-[11px] text-[#627569] mt-1">
                    Kas + Piutang + Nilai Buku Aset
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openAccountingKpi('liabilities')}
                  className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-5 transition-all"
                >
                  <div className="flex items-center justify-between">
                    <span className="type-caption text-[#54675B]">Total Kewajiban (Utang)</span>
                    <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
                  </div>
                  <div className="type-kpi-value font-mono text-[#D98A36] mt-1.5">
                    {formatIDR(balanceSheet.totalLiabilities)}
                  </div>
                  <div className="text-[11px] text-[#627569] mt-1">
                    {payables.items.length} kewajiban belum lunas
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openAccountingKpi('equity')}
                  className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-5 transition-all"
                >
                  <div className="flex items-center justify-between">
                    <span className="type-caption text-[#54675B]">Ekuitas Bersih</span>
                    <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
                  </div>
                  <div className="type-kpi-value font-mono text-[#111C15] mt-1.5">
                    {formatIDR(balanceSheet.totalEquity)}
                  </div>
                  <div className="text-[11px] text-[#627569] mt-1">
                    Modal bersih + Laba berjalan
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openAccountingKpi('netProfit')}
                  className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B3D2C]/40 hover:shadow-md rounded-2xl p-5 transition-all"
                >
                  <div className="flex items-center justify-between">
                    <span className="type-caption text-[#54675B]">Laba / Rugi Bersih</span>
                    <ArrowUpRight className="w-4 h-4 text-[#8A9D91] group-hover:text-[#0B3D2C] transition-colors" />
                  </div>
                  <div
                    className={`type-kpi-value font-mono mt-1.5 ${
                      kpis.netProfit >= 0 ? 'text-[#0B5D2A]' : 'text-red-600'
                    }`}
                  >
                    {formatIDR(kpis.netProfit)}
                  </div>
                  <div className="text-[11px] text-[#627569] mt-1">
                    {data.settings.includeDepreciationInProfit
                      ? 'Termasuk penyusutan CAPEX'
                      : 'Tanpa penyusutan CAPEX'}
                  </div>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Neraca Singkat */}
                <div className="lg:col-span-7 bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-5">
                  <div className="flex items-center justify-between border-b border-[#E2E8E5] pb-3">
                    <div>
                      <h2 className="text-base font-bold text-[#111C15]">Neraca Singkat</h2>
                      <p className="text-xs text-[#627569]">
                        Posisi Aset, Kewajiban & Ekuitas mengikuti Global Filter aktif
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#0B5D2A]">
                      Aset = Kewajiban + Ekuitas
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-sm">
                    <div className="space-y-2.5">
                      <div className="text-xs font-bold text-[#0B5D2A] uppercase tracking-wider">
                        Aset (Aktiva)
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                        <span className="text-[#54675B]">Kas & Bank</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {formatIDR(kpis.cashBalance)}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                        <span className="text-[#54675B]">Piutang Usaha & Kasbon</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {formatIDR(receivables.totalRemaining)}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                        <span className="text-[#54675B]">Nilai Buku Aset Tetap (CAPEX)</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {formatIDR(capex.totalBookValue)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-2 font-bold text-[#111C15]">
                        <span>Total Aset</span>
                        <span className="font-mono tabular-nums text-[#0B5D2A]">
                          {formatIDR(balanceSheet.totalAssets)}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      <div className="text-xs font-bold text-[#A86217] uppercase tracking-wider">
                        Kewajiban & Ekuitas
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                        <span className="text-[#54675B]">Utang Usaha & Pinjaman</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {formatIDR(balanceSheet.totalLiabilities)}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                        <span className="text-[#54675B]">Modal Disetor Bersih</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {formatIDR(balanceSheet.equityCapital)}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                        <span className="text-[#54675B]">Laba / Rugi Berjalan</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {formatIDR(balanceSheet.equityProfit)}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                        <span className="text-[#54675B]">Saldo Awal & Penyesuaian</span>
                        <span className="font-mono tabular-nums font-semibold">
                          {formatIDR(balanceSheet.openingEquity + balanceSheet.equityAdjustment)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-2 font-bold text-[#111C15]">
                        <span>Total Kewajiban + Ekuitas</span>
                        <span className="font-mono tabular-nums text-[#0B5D2A]">
                          {formatIDR(balanceSheet.totalLiabilities + balanceSheet.totalEquity)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Laporan Laba Rugi Ringkas */}
                <div className="lg:col-span-5 bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-4">
                  <div className="border-b border-[#E2E8E5] pb-3">
                    <h2 className="text-base font-bold text-[#111C15]">Laba Rugi Ringkas</h2>
                    <p className="text-xs text-[#627569]">
                      Rekap pendapatan usaha dan beban operasional periode aktif
                    </p>
                  </div>
                  <div className="space-y-2.5 text-sm">
                    <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                      <span className="text-[#54675B]">Omset Produk Utama (Tiramo)</span>
                      <span className="font-mono tabular-nums font-semibold text-[#0B5D2A]">
                        {formatIDR(kpis.revenueTiramo)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                      <span className="text-[#54675B]">Pendapatan Titip Jual</span>
                      <span className="font-mono tabular-nums font-semibold">
                        {formatIDR(kpis.revenueTitip)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                      <span className="text-[#54675B]">OPEX Baglog</span>
                      <span className="font-mono tabular-nums text-red-600">
                        − {formatIDR(kpis.opexBaglog)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                      <span className="text-[#54675B]">OPEX Umum (Upah & Rutin)</span>
                      <span className="font-mono tabular-nums text-red-600">
                        − {formatIDR(kpis.opexUmum)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[#F0F4F1]">
                      <span className="text-[#54675B]">
                        Penyusutan CAPEX{' '}
                        <span className="text-[11px] text-[#7A8D81]">
                          ({data.settings.includeDepreciationInProfit ? 'Aktif' : 'Non-aktif'})
                        </span>
                      </span>
                      <span className="font-mono tabular-nums text-[#A86217]">
                        − {formatIDR(kpis.depreciationApplied)}
                      </span>
                    </div>
                    <div className="flex justify-between pt-2 text-base font-bold">
                      <span className="text-[#111C15]">Laba / Rugi Bersih</span>
                      <span
                        className={`font-mono tabular-nums ${
                          kpis.netProfit >= 0 ? 'text-[#0B5D2A]' : 'text-red-600'
                        }`}
                      >
                        {formatIDR(kpis.netProfit)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 2. TRANSAKSI KEUANGAN (MANAGEMENT ONLY) */}
          {tab === 'transaksi' && isManagement && (
            <div className="space-y-4">
              {closedPeriods.length > 0 && (
                <div className="bg-[#FDF8F1] border border-[#F0D9B5] rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs text-[#8C5011]">
                  <Lock className="w-4 h-4 shrink-0 text-[#D98A36]" />
                  <span>
                    Periode terkunci ({closedPeriods.map((p) => p.label).join(', ')}): transaksi
                    pada bulan tersebut tidak dapat diubah atau dihapus demi integritas tutup buku.
                  </span>
                </div>
              )}
              <TransactionsPage
                data={data}
                role={role}
                userUid={userUid}
                onSave={onSaveTransaction}
                onUpdateStatus={onUpdateTransactionStatus}
                onDelete={onDeleteTransaction}
              />
            </div>
          )}

          {/* 3. JURNAL DAN BUKU BESAR */}
          {tab === 'jurnal' && (
            <div className="space-y-4">
              {journalView === 'jurnal' ? (
                <CompactFilterToolbar
                  search={journalSearch}
                  onSearchChange={setJournalSearch}
                  searchPlaceholder="Cari ref transaksi, kode/nama akun COA, atau keterangan..."
                  sortOptions={JOURNAL_COMPACT_SORT_OPTIONS}
                  sortValue={journalSortPreset}
                  defaultSortValue="date_desc"
                  onSortChange={setJournalSortPreset}
                  filters={[
                    {
                      key: 'txCode',
                      label: 'Kode Transaksi',
                      type: 'select',
                      defaultValue: 'ALL',
                      searchPlaceholder: 'Cari kode jurnal...',
                      span: 2,
                      options: [
                        { value: 'ALL', label: `Semua Kode (${journal.entries.length} baris)` },
                        ...['PJL', 'OPX', 'CPX', 'MDL', 'PMD', 'UTG', 'PTG', 'KSB', 'REK'].map((c) => ({
                          value: c,
                          label: `Kode ${c}`,
                          badge: c,
                        })),
                      ],
                    },
                  ]}
                  values={{ txCode: journalCodeFilter }}
                  onApplyAll={({ values: next, dateFrom, dateTo }) => {
                    setJournalCodeFilter(next.txCode || 'ALL');
                    setJournalDateFrom(dateFrom);
                    setJournalDateTo(dateTo);
                  }}
                  onResetFilters={() => {
                    setJournalSearch('');
                    setJournalCodeFilter('ALL');
                    setJournalDateFrom('');
                    setJournalDateTo('');
                  }}
                  showDateRange
                  dateFrom={journalDateFrom}
                  dateTo={journalDateTo}
                  onDateRangeChange={({ dateFrom, dateTo }) => {
                    setJournalDateFrom(dateFrom);
                    setJournalDateTo(dateTo);
                  }}
                  resultCount={filteredJournalEntries.length}
                  totalCount={journal.entries.length}
                  countLabel="baris jurnal"
                  rightSlot={
                    <ExcelToolbarMenu
                      onExportFiltered={() =>
                        exportDatasetToExcel(
                          'Jurnal_Umum',
                          'Jurnal_Umum',
                          filteredJournalEntries.map((e) => ({
                            Tanggal: e.date,
                            'Ref Transaksi': e.txNumber,
                            'Kode Transaksi': e.txCode,
                            'Kode Akun': e.accountCode,
                            'Nama Akun': e.accountName,
                            Keterangan: e.description,
                            'Debit (Rp)': Number(e.debit) || 0,
                            'Kredit (Rp)': Number(e.credit) || 0,
                          }))
                        )
                      }
                      filteredCount={filteredJournalEntries.length}
                      totalCount={journal.entries.length}
                      onPrint={() =>
                        openPrintPreview({
                          title: 'Laporan Jurnal Umum (Double-Entry)',
                          subtitle: `Status Neraca Saldo: ${journal.isBalanced ? 'SEIMBANG' : 'SELISIH'}`,
                          periodLabel:
                            journalCodeFilter === 'ALL'
                              ? periodBadge
                              : `${periodBadge} • Kode ${journalCodeFilter}`,
                          paperSize: 'A4',
                          orientation: 'landscape',
                          mode: 'table',
                          summaryCards: [
                            { label: 'Jumlah Baris Jurnal', value: `${filteredJournalEntries.length} baris` },
                            { label: 'Total Debit', value: formatIDR(journal.totalDebit), emphasis: 'positive' },
                            { label: 'Total Kredit', value: formatIDR(journal.totalCredit) },
                            {
                              label: 'Status Neraca Saldo',
                              value: journal.isBalanced ? 'SEIMBANG' : 'SELISIH',
                              emphasis: journal.isBalanced ? 'positive' : 'negative',
                            },
                          ],
                          columns: [
                            { key: 'date', label: 'Tanggal', width: '11%' },
                            { key: 'ref', label: 'Ref Transaksi', width: '14%' },
                            { key: 'account', label: 'Kode & Nama Akun (COA)', width: '25%' },
                            { key: 'desc', label: 'Keterangan', width: '26%' },
                            { key: 'debit', label: 'Debit (Rp)', align: 'right', numeric: true, width: '12%' },
                            { key: 'credit', label: 'Kredit (Rp)', align: 'right', numeric: true, width: '12%' },
                          ],
                          rows: filteredJournalEntries.map((e) => ({
                            date: formatDateID(e.date),
                            ref: e.txNumber,
                            account: `${e.credit > 0 ? '    ' : ''}${e.accountCode} — ${e.accountName}`,
                            desc: e.description,
                            debit: e.debit > 0 ? formatIDR(e.debit) : '-',
                            credit: e.credit > 0 ? formatIDR(e.credit) : '-',
                          })),
                          totals: [
                            { label: 'Total Debit', value: formatIDR(journal.totalDebit), emphasis: 'positive' },
                            { label: 'Total Kredit', value: formatIDR(journal.totalCredit), emphasis: 'positive' },
                          ],
                          signatures: {
                            leftTitle: 'Dibuat Oleh',
                            leftName: userName,
                            rightTitle: 'Diperiksa Oleh',
                          },
                        })
                      }
                    />
                  }
                />
              ) : (
                <CompactFilterToolbar
                  search={ledgerSearch}
                  onSearchChange={setLedgerSearch}
                  searchPlaceholder="Cari ref transaksi atau keterangan mutasi akun..."
                  sortOptions={LEDGER_COMPACT_SORT_OPTIONS}
                  sortValue={ledgerSortPreset}
                  defaultSortValue="date_asc"
                  onSortChange={setLedgerSortPreset}
                  filters={[
                    {
                      key: 'coa',
                      label: 'Akun Buku Besar (COA)',
                      type: 'select',
                      defaultValue: '1101',
                      searchPlaceholder: 'Cari kode / nama COA...',
                      span: 2,
                      options: coaList.map((c) => ({
                        value: c.code,
                        label: `${c.code} — ${c.name}`,
                        subtitle: `${String(c.meta.type || 'Aset')} (${String(c.meta.normalBalance || 'Debit')})`,
                      })),
                    },
                  ]}
                  values={{ coa: selectedCoaCode }}
                  onApplyAll={({ values: next, dateFrom, dateTo }) => {
                    if (next.coa) setSelectedCoaCode(next.coa);
                    setLedgerDateFrom(dateFrom);
                    setLedgerDateTo(dateTo);
                  }}
                  onResetFilters={() => {
                    setLedgerSearch('');
                    setSelectedCoaCode('1101');
                    setLedgerDateFrom('');
                    setLedgerDateTo('');
                  }}
                  showDateRange
                  dateFrom={ledgerDateFrom}
                  dateTo={ledgerDateTo}
                  onDateRangeChange={({ dateFrom, dateTo }) => {
                    setLedgerDateFrom(dateFrom);
                    setLedgerDateTo(dateTo);
                  }}
                  resultCount={filteredLedgerRows.length}
                  totalCount={ledger.rows.length}
                  countLabel="mutasi"
                  rightSlot={
                    <ExcelToolbarMenu
                      onExportFiltered={() =>
                        exportDatasetToExcel(
                          `Buku_Besar_${selectedCoaCode}`,
                          `COA_${selectedCoaCode}`,
                          filteredLedgerRows.map((r) => ({
                            Tanggal: r.date,
                            'Ref Transaksi': r.txNumber,
                            Keterangan: r.description,
                            'Debit (Rp)': Number(r.debit) || 0,
                            'Kredit (Rp)': Number(r.credit) || 0,
                            'Saldo Berjalan (Rp)': Number(r.runningBalance) || 0,
                          }))
                        )
                      }
                      filteredCount={filteredLedgerRows.length}
                      totalCount={ledger.rows.length}
                      onPrint={() => {
                        const coaInfo = coaList.find((c) => c.code === selectedCoaCode);
                        openPrintPreview({
                          title: `Buku Besar Akun ${selectedCoaCode}`,
                          subtitle: coaInfo ? `${coaInfo.code} — ${coaInfo.name}` : selectedCoaCode,
                          periodLabel: periodBadge,
                          paperSize: 'A4',
                          orientation: 'portrait',
                          mode: 'table',
                          summaryCards: [
                            { label: 'Saldo Awal', value: formatIDR(ledger.openingBalance) },
                            { label: 'Mutasi Debit', value: formatIDR(ledger.totalDebit), emphasis: 'positive' },
                            { label: 'Mutasi Kredit', value: formatIDR(ledger.totalCredit), emphasis: 'accent' },
                            { label: 'Saldo Akhir', value: formatIDR(ledger.endingBalance), emphasis: 'positive' },
                          ],
                          columns: [
                            { key: 'date', label: 'Tanggal' },
                            { key: 'ref', label: 'Ref Transaksi' },
                            { key: 'desc', label: 'Keterangan' },
                            { key: 'debit', label: 'Debit (Rp)', align: 'right', numeric: true },
                            { key: 'credit', label: 'Kredit (Rp)', align: 'right', numeric: true },
                            { key: 'balance', label: 'Saldo Berjalan', align: 'right', numeric: true },
                          ],
                          rows: [
                            ...(ledger.openingBalance !== 0
                              ? [
                                  {
                                    date: '—',
                                    ref: 'SALDO AWAL',
                                    desc: `Saldo awal akun ${selectedCoaCode}`,
                                    debit: '-',
                                    credit: '-',
                                    balance: formatIDR(ledger.openingBalance),
                                  },
                                ]
                              : []),
                            ...filteredLedgerRows.map((r) => ({
                              date: formatDateID(r.date),
                              ref: r.txNumber,
                              desc: r.description,
                              debit: r.debit > 0 ? formatIDR(r.debit) : '-',
                              credit: r.credit > 0 ? formatIDR(r.credit) : '-',
                              balance: formatIDR(r.runningBalance),
                            })),
                          ],
                          totals: [
                            { label: 'Saldo Akhir Akun', value: formatIDR(ledger.endingBalance), emphasis: 'positive' },
                          ],
                          signatures: {
                            leftTitle: 'Dibuat Oleh',
                            leftName: userName,
                            rightTitle: 'Disetujui Oleh',
                          },
                        });
                      }}
                    />
                  }
                />
              )}

              {journalView === 'jurnal' ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                      <div className="text-xs text-[#54675B]">Total Debit</div>
                      <div className="text-xl font-bold font-mono tabular-nums text-[#111C15] mt-1">
                        {formatIDR(journal.totalDebit)}
                      </div>
                    </div>
                    <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                      <div className="text-xs text-[#54675B]">Total Kredit</div>
                      <div className="text-xl font-bold font-mono tabular-nums text-[#111C15] mt-1">
                        {formatIDR(journal.totalCredit)}
                      </div>
                    </div>
                    <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 flex items-center justify-between">
                      <div>
                        <div className="text-xs text-[#54675B]">Status Neraca Saldo</div>
                        <div
                          className={`text-xl font-bold mt-1 ${
                            journal.isBalanced ? 'text-[#0B5D2A]' : 'text-red-600'
                          }`}
                        >
                          {journal.isBalanced ? 'SEIMBANG' : 'SELISIH'}
                        </div>
                      </div>
                      {journal.isBalanced ? (
                        <CheckCircle2 className="w-7 h-7 text-[#0B5D2A]" />
                      ) : (
                        <ShieldAlert className="w-7 h-7 text-red-600" />
                      )}
                    </div>
                  </div>

                  <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                          <tr>
                            <th className="px-4 py-3">Tanggal</th>
                            <th className="px-4 py-3">Ref Transaksi</th>
                            <th className="px-4 py-3">Kode & Nama Akun (COA)</th>
                            <th className="px-4 py-3">Keterangan</th>
                            <th className="px-4 py-3 text-right">Debit</th>
                            <th className="px-4 py-3 text-right">Kredit</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8E5]">
                          {filteredJournalEntries.map((e) => (
                            <tr key={e.id} className="hover:bg-[#F9FBFA]">
                              <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                                {formatDateID(e.date)}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-xs text-[#54675B] whitespace-nowrap">
                                {e.txNumber}
                              </td>
                              <td
                                className={`px-4 py-2.5 text-xs ${
                                  e.credit > 0
                                    ? 'pl-8 text-[#54675B]'
                                    : 'font-semibold text-[#111C15]'
                                }`}
                              >
                                <span className="font-mono text-[#0B5D2A] mr-2">
                                  {e.accountCode}
                                </span>
                                {e.accountName}
                              </td>
                              <td className="px-4 py-2.5 text-xs text-[#54675B] max-w-xs truncate">
                                {e.description}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">
                                {e.debit > 0 ? formatIDR(e.debit) : '-'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">
                                {e.credit > 0 ? formatIDR(e.credit) : '-'}
                              </td>
                            </tr>
                          ))}
                          {filteredJournalEntries.length === 0 && (
                            <tr>
                              <td colSpan={6} className="px-4 py-4">
                                <FilterEmptyState
                                  title="Tidak ada entri jurnal ditemukan"
                                  description="Belum ada entri jurnal yang cocok dengan filter aktif."
                                  onReset={
                                    journal.entries.length > 0
                                      ? () => {
                                          setJournalSearch('');
                                          setJournalCodeFilter('ALL');
                                          setJournalDateFrom('');
                                          setJournalDateTo('');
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
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                      <div className="text-xs text-[#54675B]">Saldo Awal Akun</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-[#111C15] mt-1">
                        {formatIDR(ledger.openingBalance)}
                      </div>
                      <div className="text-[11px] text-[#627569]">
                        Saldo normal: {ledger.normalBalance}
                      </div>
                    </div>
                    <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                      <div className="text-xs text-[#54675B]">Total Mutasi Debit</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-[#0B5D2A] mt-1">
                        {formatIDR(ledger.totalDebit)}
                      </div>
                    </div>
                    <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                      <div className="text-xs text-[#54675B]">Total Mutasi Kredit</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-[#D98A36] mt-1">
                        {formatIDR(ledger.totalCredit)}
                      </div>
                    </div>
                    <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                      <div className="text-xs text-[#54675B]">Saldo Akhir Akun</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-[#0B5D2A] mt-1">
                        {formatIDR(ledger.endingBalance)}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                          <tr>
                            <th className="px-4 py-3">Tanggal</th>
                            <th className="px-4 py-3">Ref Transaksi</th>
                            <th className="px-4 py-3">Keterangan</th>
                            <th className="px-4 py-3 text-right">Debit</th>
                            <th className="px-4 py-3 text-right">Kredit</th>
                            <th className="px-4 py-3 text-right">Saldo Berjalan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8E5]">
                          {ledger.openingBalance !== 0 && (
                            <tr className="bg-[#F9FBFA] text-xs font-medium text-[#54675B]">
                              <td className="px-4 py-2.5">—</td>
                              <td className="px-4 py-2.5 font-mono">SALDO AWAL</td>
                              <td className="px-4 py-2.5">Saldo awal pembukuan akun {selectedCoaCode}</td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">-</td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums">-</td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-[#111C15]">
                                {formatIDR(ledger.openingBalance)}
                              </td>
                            </tr>
                          )}
                          {filteredLedgerRows.map((r) => (
                            <tr key={r.id} className="hover:bg-[#F9FBFA]">
                              <td className="px-4 py-2.5 whitespace-nowrap text-xs">
                                {formatDateID(r.date)}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-xs text-[#54675B] whitespace-nowrap">
                                {r.txNumber}
                              </td>
                              <td className="px-4 py-2.5 text-xs text-[#111C15] max-w-sm truncate">
                                {r.description}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">
                                {r.debit > 0 ? formatIDR(r.debit) : '-'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs">
                                {r.credit > 0 ? formatIDR(r.credit) : '-'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs font-bold text-[#0B5D2A]">
                                {formatIDR(r.runningBalance)}
                              </td>
                            </tr>
                          ))}
                          {filteredLedgerRows.length === 0 && (
                            <tr>
                              <td colSpan={6} className="px-4 py-4">
                                <FilterEmptyState
                                  title="Tidak ada mutasi buku besar ditemukan"
                                  description={`Belum ada mutasi pada akun ${selectedCoaCode} yang cocok dengan filter aktif.`}
                                  onReset={
                                    ledger.rows.length > 0
                                      ? () => {
                                          setLedgerSearch('');
                                          setLedgerDateFrom('');
                                          setLedgerDateTo('');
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
                </>
              )}
            </div>
          )}

          {/* 4. PIUTANG */}
          {tab === 'piutang' && renderAgingSection('receivable', receivables)}

          {/* 5. UTANG */}
          {tab === 'utang' && renderAgingSection('payable', payables)}

          {/* 6. REKONSILIASI */}
          {tab === 'rekonsiliasi' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-7 bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5">
                      <Scale className="w-5 h-5 text-[#0B5D2A]" />
                      <h2 className="text-base font-bold text-[#111C15]">
                        Audit Keseimbangan Kas, Modal & Jurnal
                      </h2>
                    </div>
                    <PrintActionButton
                      label="Cetak Rekonsiliasi"
                      onClick={() =>
                        openPrintPreview({
                          title: 'Laporan Rekonsiliasi Kas, Modal & Jurnal',
                          subtitle: 'Audit Keseimbangan Pembukuan & Saldo Kas',
                          periodLabel: periodBadge,
                          paperSize: 'A4',
                          orientation: 'portrait',
                          mode: 'table',
                          summaryCards: [
                            { label: 'Saldo Awal Kas', value: formatIDR(kpis.openingCash) },
                            { label: 'Kas Masuk', value: formatIDR(kpis.totalCashIn), emphasis: 'positive' },
                            { label: 'Kas Keluar', value: formatIDR(kpis.totalCashOut), emphasis: 'accent' },
                            { label: 'Saldo Kas Akhir', value: formatIDR(kpis.cashBalance), emphasis: 'positive' },
                          ],
                          columns: [
                            { key: 'check', label: 'Pemeriksaan Audit' },
                            { key: 'detail', label: 'Rincian Perbandingan' },
                            { key: 'result', label: 'Hasil / Saldo', align: 'right', numeric: true },
                          ],
                          rows: [
                            {
                              check: '1. Neraca Saldo Jurnal Umum',
                              detail: `Debit ${formatIDR(journal.totalDebit)} vs Kredit ${formatIDR(journal.totalCredit)}`,
                              result: journal.isBalanced ? 'SEIMBANG' : 'SELISIH',
                            },
                            {
                              check: '2. Keseimbangan Arus Kas',
                              detail: `Awal ${formatIDR(kpis.openingCash)} + Masuk ${formatIDR(kpis.totalCashIn)} − Keluar ${formatIDR(kpis.totalCashOut)}`,
                              result: formatIDR(kpis.cashBalance),
                            },
                            {
                              check: '3. Modal Masuk Bruto vs Kesepakatan',
                              detail: `Aktual ${formatIDR(kpis.totalCapitalIn)} vs Disepakati ${formatIDR(capitalAgreedTotal)}`,
                              result: capitalDiff === 0 ? 'SEIMBANG' : `SELISIH ${formatIDR(capitalDiff)}`,
                            },
                          ],
                          signatures: {
                            leftTitle: 'Diaudit Oleh',
                            leftName: userName,
                            rightTitle: 'Disetujui Oleh',
                          },
                        })
                      }
                    />
                  </div>

                  <div className="divide-y divide-[#E2E8E5] text-sm">
                    <div className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="font-semibold text-[#111C15]">1. Neraca Saldo Jurnal Umum</div>
                        <div className="text-xs text-[#627569]">
                          Debit {formatIDR(journal.totalDebit)} vs Kredit{' '}
                          {formatIDR(journal.totalCredit)}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-bold ${
                          journal.isBalanced ? 'text-[#0B5D2A]' : 'text-red-600'
                        }`}
                      >
                        {journal.isBalanced ? 'SEIMBANG' : 'SELISIH'}
                      </span>
                    </div>

                    <div className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="font-semibold text-[#111C15]">2. Keseimbangan Arus Kas</div>
                        <div className="text-xs text-[#627569]">
                          Saldo Awal ({formatIDR(kpis.openingCash)}) + Masuk (
                          {formatIDR(kpis.totalCashIn)}) − Keluar ({formatIDR(kpis.totalCashOut)})
                        </div>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-[#0B5D2A]">
                        {formatIDR(kpis.cashBalance)}
                      </span>
                    </div>

                    <div className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="font-semibold text-[#111C15]">
                          3. Modal Masuk Bruto vs Kesepakatan
                        </div>
                        <div className="text-xs text-[#627569]">
                          Aktual {formatIDR(kpis.totalCapitalIn)} vs Disepakati{' '}
                          {formatIDR(capitalAgreedTotal)}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-bold ${
                          capitalDiff === 0 ? 'text-[#0B5D2A]' : 'text-[#A86217]'
                        }`}
                      >
                        {capitalDiff === 0 ? 'SEIMBANG' : `SELISIH ${formatIDR(capitalDiff)}`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-5 bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[#111C15]">Saldo Awal Kas Terkunci</h2>
                    {data.settings.openingCashLocked && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B5D2A]">
                        <Lock className="w-3.5 h-3.5" />
                        Terkunci
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#627569] leading-relaxed">
                    Tetapkan saldo kas awal saat memulai pembukuan FamoHUB. Setelah dikunci, saldo
                    awal tidak dapat diubah untuk menjaga integritas audit tutup buku.
                  </p>
                  <div>
                    <label className="block text-xs font-medium text-[#47584D] mb-1.5">
                      Saldo Kas Awal (IDR)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      disabled={!isManagement || data.settings.openingCashLocked}
                      value={openingInput}
                      onChange={(e) => setOpeningInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl disabled:bg-[#F6F8F7] disabled:text-[#627569]"
                    />
                  </div>

                  {isManagement && !data.settings.openingCashLocked && (
                    <div className="flex gap-2">
                      <RippleButton
                        type="button"
                        variant="secondary"
                        disabled={savingCash}
                        onClick={() => handleLockOpeningCash(false)}
                        className="flex-1 py-2.5 text-xs"
                      >
                        Simpan Draft
                      </RippleButton>
                      <RippleButton
                        type="button"
                        variant="primary"
                        disabled={savingCash}
                        onClick={() => handleLockOpeningCash(true)}
                        className="flex-1 py-2.5 text-xs"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Kunci Saldo Awal
                      </RippleButton>
                    </div>
                  )}
                </div>
              </div>

              {isManagement && (
                <form
                  onSubmit={handleSaveRekAdjustment}
                  className="bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-4"
                >
                  <div>
                    <h2 className="text-base font-bold text-[#111C15]">
                      Catat Penyesuaian Rekonsiliasi Cepat (Kode REK)
                    </h2>
                    <p className="text-xs text-[#627569]">
                      Gunakan untuk mencocokkan selisih bunga bank, biaya admin bank, atau pembulatan
                      kas fisik.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-medium text-[#47584D] mb-1">Tanggal</label>
                      <input
                        type="date"
                        required
                        value={rekDate}
                        onChange={(e) => setRekDate(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-[#E2E8E5] rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#47584D] mb-1">Arah Kas</label>
                      <SearchableDropdown
                        value={rekDirection}
                        onChange={(v) => setRekDirection(v as 'in' | 'out')}
                        searchPlaceholder="Cari arah kas..."
                        options={[
                          { value: 'in', label: 'Penambahan Kas (+)' },
                          { value: 'out', label: 'Pengurangan Kas (−)' },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#47584D] mb-1">
                        Nominal (IDR)
                      </label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        required
                        value={rekAmount}
                        onChange={(e) => setRekAmount(e.target.value)}
                        placeholder={getDecimalPlaceholder(getActiveNumberFormat().currencyDecimals)}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#47584D] mb-1">
                        Keterangan Audit
                      </label>
                      <input
                        type="text"
                        required
                        value={rekDesc}
                        onChange={(e) => setRekDesc(e.target.value)}
                        placeholder="Contoh: Biaya admin bulanan bank"
                        className="w-full px-3 py-2 text-sm border border-[#E2E8E5] rounded-xl"
                      />
                    </div>
                    <RippleButton
                      type="submit"
                      disabled={savingRek}
                      className="w-full py-2.5 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {savingRek ? 'Menyimpan...' : 'Catat REK'}
                    </RippleButton>
                  </div>
                </form>
              )}

              <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-[#E2E8E5] space-y-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#111C15]">
                      Riwayat Jurnal Penyesuaian &amp; Rekonsiliasi (REK)
                    </h2>
                    <p className="text-xs text-[#627569]">
                      Catatan selisih kas fisik, bunga bank, dan biaya administrasi pada periode aktif.
                    </p>
                  </div>
                  <CompactFilterToolbar
                    search={rekSearch}
                    onSearchChange={setRekSearch}
                    searchPlaceholder="Cari no. REK atau keterangan audit..."
                    sortOptions={REK_COMPACT_SORT_OPTIONS}
                    sortValue={rekSortPreset}
                    defaultSortValue="date_desc"
                    onSortChange={setRekSortPreset}
                    filters={[
                      {
                        key: 'dir',
                        label: 'Arah Penyesuaian Kas',
                        type: 'select',
                        defaultValue: 'ALL',
                        searchable: false,
                        span: 2,
                        options: [
                          { value: 'ALL', label: 'Semua Arah Kas' },
                          { value: 'in', label: 'Penambahan Kas (+)' },
                          { value: 'out', label: 'Pengurangan Kas (−)' },
                        ],
                      },
                    ]}
                    values={{ dir: rekDirFilter }}
                    onApplyAll={({ values: next, dateFrom, dateTo }) => {
                      setRekDirFilter(next.dir || 'ALL');
                      setRekDateFrom(dateFrom);
                      setRekDateTo(dateTo);
                    }}
                    onResetFilters={() => {
                      setRekSearch('');
                      setRekDirFilter('ALL');
                      setRekDateFrom('');
                      setRekDateTo('');
                    }}
                    showDateRange
                    dateFrom={rekDateFrom}
                    dateTo={rekDateTo}
                    onDateRangeChange={({ dateFrom, dateTo }) => {
                      setRekDateFrom(dateFrom);
                      setRekDateTo(dateTo);
                    }}
                    resultCount={filteredRekTxs.length}
                    totalCount={rekTxsAll.length}
                    countLabel="entri REK"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                      <tr>
                        <th className="px-4 py-3">Tanggal</th>
                        <th className="px-4 py-3">No. Ref</th>
                        <th className="px-4 py-3">Keterangan Audit</th>
                        <th className="px-4 py-3 text-right">Nominal Penyesuaian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E5]">
                      {filteredRekTxs.map((r) => (
                        <tr key={r.id} className="hover:bg-[#F9FBFA]">
                          <td className="px-4 py-2.5 whitespace-nowrap text-xs">{formatDateID(r.date)}</td>
                          <td className="px-4 py-2.5 font-mono text-xs text-[#54675B] whitespace-nowrap">{r.txNumber}</td>
                          <td className="px-4 py-2.5 text-xs text-[#111C15]">{r.description}</td>
                          <td
                            className={`px-4 py-2.5 text-right font-mono tabular-nums text-xs font-semibold ${
                              r.total >= 0 ? 'text-[#0B5D2A]' : 'text-[#D92D20]'
                            }`}
                          >
                            {r.total >= 0 ? '+' : '−'} {formatIDR(Math.abs(r.total))}
                          </td>
                        </tr>
                      ))}
                      {filteredRekTxs.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-4 py-4">
                            <FilterEmptyState
                              title="Tidak ada catatan rekonsiliasi (REK)"
                              description="Belum ada catatan penyesuaian REK yang cocok dengan filter ini."
                              onReset={
                                rekTxsAll.length > 0
                                  ? () => {
                                      setRekSearch('');
                                      setRekDirFilter('ALL');
                                      setRekDateFrom('');
                                      setRekDateTo('');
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

          {/* 7. CAPEX & PENYUSUTAN */}
          {tab === 'capex' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                  <div className="text-xs text-[#54675B]">Total Nilai Perolehan</div>
                  <div className="text-xl font-bold font-mono tabular-nums mt-1">
                    {formatIDR(filteredCapexSummary.totalAcquisition)}
                  </div>
                  <div className="text-[11px] text-[#627569] mt-0.5">
                    Metode: {data.settings.depreciationMethod || 'Garis Lurus'}
                  </div>
                </div>
                <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                  <div className="text-xs text-[#54675B]">Penyusutan / Bulan</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-[#D98A36] mt-1">
                    {formatIDR(filteredCapexSummary.totalMonthlyDepreciation)}
                  </div>
                </div>
                <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                  <div className="text-xs text-[#54675B]">Akumulasi Penyusutan</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-[#A86217] mt-1">
                    {formatIDR(filteredCapexSummary.totalAccumulated)}
                  </div>
                </div>
                <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
                  <div className="text-xs text-[#54675B]">Total Nilai Buku Aset</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-[#0B5D2A] mt-1">
                    {formatIDR(filteredCapexSummary.totalBookValue)}
                  </div>
                </div>
              </div>

              <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-[#E2E8E5] space-y-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#111C15]">
                      Daftar Aset Tetap & Penyusutan (CAPEX)
                    </h2>
                    <p className="text-xs text-[#627569]">
                      {sortedCapexRows.length} aset tercatat · Metode {data.settings.depreciationMethod || 'Garis Lurus'}
                    </p>
                  </div>
                  <CompactFilterToolbar
                    search={capexSearch}
                    onSearchChange={setCapexSearch}
                    searchPlaceholder="Cari nama aset atau kategori CAPEX..."
                    sortOptions={CAPEX_COMPACT_SORT_OPTIONS}
                    sortValue={capexSortPreset}
                    defaultSortValue="date_desc"
                    onSortChange={setCapexSortPreset}
                    filters={[
                      {
                        key: 'category',
                        label: 'Kategori Aset',
                        type: 'select',
                        defaultValue: 'ALL',
                        searchPlaceholder: 'Cari kategori aset...',
                        span: 2,
                        options: [
                          { value: 'ALL', label: 'Semua Kategori Aset' },
                          ...capexCategories.map((c) => ({ value: c, label: c })),
                        ],
                      },
                    ]}
                    values={{ category: capexCatFilter }}
                    onApplyAll={({ values: next, dateFrom, dateTo }) => {
                      setCapexCatFilter(next.category || 'ALL');
                      setCapexDateFrom(dateFrom);
                      setCapexDateTo(dateTo);
                    }}
                    onResetFilters={() => {
                      setCapexSearch('');
                      setCapexCatFilter('ALL');
                      setCapexDateFrom('');
                      setCapexDateTo('');
                    }}
                    showDateRange
                    dateFrom={capexDateFrom}
                    dateTo={capexDateTo}
                    onDateRangeChange={({ dateFrom, dateTo }) => {
                      setCapexDateFrom(dateFrom);
                      setCapexDateTo(dateTo);
                    }}
                    resultCount={sortedCapexRows.length}
                    totalCount={capex.rows.length}
                    countLabel="aset"
                    rightSlot={
                      <ExcelToolbarMenu
                        onExportFiltered={() =>
                          exportDatasetToExcel(
                            'Daftar_Aset_CAPEX',
                            'CAPEX',
                            sortedCapexRows.map((r) => ({
                              'Tanggal Beli': r.date,
                              'Nama Aset': r.assetName,
                              Kategori: r.category,
                              'Nilai Perolehan (Rp)': Number(r.acquisitionCost) || 0,
                              'Umur Terpakai (Bln)': r.monthsElapsed,
                              'Umur Ekonomis (Bln)': r.usefulLifeMonths,
                              'Penyusutan/Bln (Rp)': Number(r.monthlyDepreciation) || 0,
                              'Akumulasi Susut (Rp)': Number(r.accumulatedDepreciation) || 0,
                              'Nilai Buku (Rp)': Number(r.bookValue) || 0,
                            }))
                          )
                        }
                        filteredCount={sortedCapexRows.length}
                        totalCount={capex.rows.length}
                        onPrint={() =>
                          openPrintPreview({
                            title: 'Laporan Daftar Aset Tetap & Penyusutan (CAPEX)',
                            subtitle: `Metode: ${data.settings.depreciationMethod || 'Garis Lurus'}`,
                            periodLabel: periodBadge,
                            paperSize: 'A4',
                            orientation: 'landscape',
                            mode: 'table',
                            summaryCards: [
                              { label: 'Nilai Perolehan', value: formatIDR(capex.totalAcquisition) },
                              { label: 'Susut / Bulan', value: formatIDR(capex.totalMonthlyDepreciation), emphasis: 'accent' },
                              { label: 'Akumulasi Susut', value: formatIDR(capex.totalAccumulated) },
                              { label: 'Total Nilai Buku', value: formatIDR(capex.totalBookValue), emphasis: 'positive' },
                            ],
                            columns: [
                              { key: 'date', label: 'Tgl Beli' },
                              { key: 'asset', label: 'Nama Aset & Kategori' },
                              { key: 'cost', label: 'Perolehan (Rp)', align: 'right', numeric: true },
                              { key: 'life', label: 'Umur (Bln)', align: 'right' },
                              { key: 'monthly', label: 'Susut/Bln (Rp)', align: 'right', numeric: true },
                              { key: 'accum', label: 'Akumulasi (Rp)', align: 'right', numeric: true },
                              { key: 'book', label: 'Nilai Buku (Rp)', align: 'right', numeric: true },
                            ],
                            rows: sortedCapexRows.map((r) => ({
                              date: formatDateID(r.date),
                              asset: `${r.assetName} (${r.category})`,
                              cost: formatIDR(r.acquisitionCost),
                              life: `${r.monthsElapsed} / ${r.usefulLifeMonths} bln`,
                              monthly: formatIDR(r.monthlyDepreciation),
                              accum: formatIDR(r.accumulatedDepreciation),
                              book: formatIDR(r.bookValue),
                            })),
                            totals: [
                              { label: 'Total Nilai Perolehan', value: formatIDR(capex.totalAcquisition) },
                              { label: 'Total Nilai Buku Aset', value: formatIDR(capex.totalBookValue), emphasis: 'positive' },
                            ],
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
                        <th className="px-4 py-3">Tgl Beli</th>
                        <th className="px-4 py-3">Nama Aset & Kategori</th>
                        <th className="px-4 py-3 text-right">Perolehan</th>
                        <th className="px-4 py-3 text-right">Umur (Bln)</th>
                        <th className="px-4 py-3 text-right">Susut / Bln</th>
                        <th className="px-4 py-3 text-right">Akumulasi</th>
                        <th className="px-4 py-3 text-right">Nilai Buku</th>
                        <th className="px-4 py-3">Status Bayar</th>
                        {isManagement && onUpdateTransactionStatus && (
                          <th className="px-4 py-3 text-right">Aksi</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E5]">
                      {sortedCapexRows.map((r) => {
                        const sourceTx = data.transactions.find((t) => t.id === r.txId);
                        const payMeta = sourceTx
                          ? getPaymentStatusMeta({
                              status: sourceTx.status,
                              paymentStatus: sourceTx.paymentStatus,
                              invoiceStatus: sourceTx.invoiceStatus,
                              totalAmount: sourceTx.total,
                              paidAmount: sourceTx.paidAmount,
                              remainingAmount: sourceTx.remainingAmount,
                            })
                          : null;
                        return (
                          <tr key={r.txId} className="hover:bg-[#F9FBFA]">
                            <td className="px-4 py-3 whitespace-nowrap text-xs">
                              {formatDateID(r.date)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-semibold text-[#111C15]">{r.assetName}</div>
                              <div className="text-xs text-[#627569]">{r.category}</div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              {formatIDR(r.acquisitionCost)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                              {r.monthsElapsed} / {r.usefulLifeMonths} bln
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-[#D98A36]">
                              {formatIDR(r.monthlyDepreciation)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-[#A86217]">
                              {formatIDR(r.accumulatedDepreciation)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#0B5D2A]">
                              {formatIDR(r.bookValue)}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              {payMeta ? (
                                <span
                                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${payMeta.badgeClass}`}
                                >
                                  <span className={`w-1.5 h-1.5 rounded-full ${payMeta.dotClass}`} />
                                  {payMeta.label}
                                </span>
                              ) : (
                                <span className="text-xs text-[#6B7E72]">-</span>
                              )}
                            </td>
                            {isManagement && onUpdateTransactionStatus && (
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                {sourceTx && (
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.96 }}
                                    transition={{ type: 'spring', stiffness: 450, damping: 28 }}
                                    onClick={() => setQuickStatusTx(sourceTx)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#0B5D2A] text-[11px] font-semibold transition-colors cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Ubah Status
                                  </motion.button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                      {sortedCapexRows.length === 0 && (
                        <tr>
                          <td
                            colSpan={isManagement && onUpdateTransactionStatus ? 9 : 8}
                            className="px-4 py-4"
                          >
                            <FilterEmptyState
                              title="Tidak ada aset CAPEX ditemukan"
                              description={
                                capex.rows.length === 0
                                  ? 'Belum ada belanja CAPEX tercatat pada periode ini.'
                                  : 'Tidak ada aset CAPEX yang cocok dengan filter aktif.'
                              }
                              onReset={
                                capex.rows.length > 0
                                  ? () => {
                                      setCapexSearch('');
                                      setCapexCatFilter('ALL');
                                      setCapexDateFrom('');
                                      setCapexDateTo('');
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

          {/* 8. OPEX */}
          {tab === 'opex' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
                  <div className="text-xs text-[#54675B]">OPEX Baglog (Khusus Pemodal)</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#0B5D2A] mt-1">
                    {formatIDR(filteredOpexSummary.totalBaglog)}
                  </div>
                  <div className="text-xs text-[#6B7E72] mt-1">
                    {filteredOpexSummary.baglogCount} transaksi
                  </div>
                </div>
                <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
                  <div className="text-xs text-[#54675B]">OPEX Umum (Non-Baglog)</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#D98A36] mt-1">
                    {formatIDR(filteredOpexSummary.totalUmum)}
                  </div>
                  <div className="text-xs text-[#6B7E72] mt-1">
                    Upah, listrik, kemasan, perawatan ({filteredOpexSummary.umumCount} transaksi)
                  </div>
                </div>
                <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
                  <div className="text-xs text-[#54675B]">Total Seluruh OPEX</div>
                  <div className="text-2xl font-bold font-mono tabular-nums text-[#111C15] mt-1">
                    {formatIDR(filteredOpexSummary.totalOpex)}
                  </div>
                  <div className="text-xs text-[#6B7E72] mt-1">
                    Porsi Baglog:{' '}
                    {filteredOpexSummary.totalOpex > 0
                      ? ((filteredOpexSummary.totalBaglog / filteredOpexSummary.totalOpex) * 100).toFixed(1)
                      : '0'}
                    %
                  </div>
                </div>
              </div>

              <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-[#E2E8E5] space-y-3">
                  <div>
                    <h2 className="text-sm font-bold text-[#111C15]">
                      Rincian Transaksi Beban Operasional (OPEX)
                    </h2>
                    <p className="text-xs text-[#627569]">
                      {sortedOpexTxs.length} transaksi OPEX pada periode filter aktif
                    </p>
                  </div>
                  <CompactFilterToolbar
                    search={opexSearch}
                    onSearchChange={setOpexSearch}
                    searchPlaceholder="Cari vendor, kategori, deskripsi, atau siklus..."
                    sortOptions={OPEX_COMPACT_SORT_OPTIONS}
                    sortValue={opexSortPreset}
                    defaultSortValue="date_desc"
                    onSortChange={setOpexSortPreset}
                    filters={[
                      {
                        key: 'group',
                        label: 'Grup Alokasi OPEX',
                        type: 'select',
                        defaultValue: 'ALL',
                        searchable: false,
                        options: [
                          { value: 'ALL', label: 'Semua Grup OPEX' },
                          { value: 'BAGLOG', label: 'OPEX Baglog' },
                          { value: 'UMUM', label: 'OPEX Umum' },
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
                          { value: 'LUNAS', label: 'Lunas' },
                          { value: 'SEBAGIAN', label: 'Sebagian' },
                          { value: 'BELUM_LUNAS', label: 'Belum Lunas' },
                        ],
                      },
                    ]}
                    values={{ group: opexGroupFilter, status: opexStatusFilter }}
                    onApplyAll={({ values: next, dateFrom, dateTo }) => {
                      setOpexGroupFilter(next.group || 'ALL');
                      setOpexStatusFilter(next.status || 'ALL');
                      setOpexDateFrom(dateFrom);
                      setOpexDateTo(dateTo);
                    }}
                    onResetFilters={() => {
                      setOpexSearch('');
                      setOpexGroupFilter('ALL');
                      setOpexStatusFilter('ALL');
                      setOpexDateFrom('');
                      setOpexDateTo('');
                    }}
                    showDateRange
                    dateFrom={opexDateFrom}
                    dateTo={opexDateTo}
                    onDateRangeChange={({ dateFrom, dateTo }) => {
                      setOpexDateFrom(dateFrom);
                      setOpexDateTo(dateTo);
                    }}
                    resultCount={sortedOpexTxs.length}
                    totalCount={opex.opexTxs.length}
                    countLabel="transaksi OPEX"
                    rightSlot={
                      <ExcelToolbarMenu
                        onExportFiltered={() =>
                          exportDatasetToExcel(
                            'Laporan_OPEX',
                            'OPEX',
                            sortedOpexTxs.map((t) => ({
                              Tanggal: t.date,
                              'No Transaksi': t.txNumber,
                              Kategori: t.category,
                              'Vendor / Pihak': t.counterparty,
                              Deskripsi: t.description,
                              Siklus: t.cycleId,
                              'Total (Rp)': Number(t.total) || 0,
                              'Status Bayar': getPaymentStatusMeta({
                                paymentStatus: t.paymentStatus,
                                status: t.status,
                                totalAmount: t.total,
                                paidAmount: t.paidAmount,
                              }).label,
                              Metode: t.paymentMethod,
                            }))
                          )
                        }
                        filteredCount={sortedOpexTxs.length}
                        totalCount={opex.opexTxs.length}
                        onPrint={() =>
                          openPrintPreview({
                            title: 'Laporan Beban Operasional (OPEX)',
                            subtitle: `${sortedOpexTxs.length} transaksi OPEX pada periode filter aktif`,
                            periodLabel: periodBadge,
                            paperSize: 'A4',
                            orientation: 'landscape',
                            mode: 'table',
                            summaryCards: [
                              { label: 'OPEX Baglog', value: formatIDR(opex.totalBaglog), emphasis: 'positive' },
                              { label: 'OPEX Umum', value: formatIDR(opex.totalUmum), emphasis: 'accent' },
                              { label: 'Total OPEX', value: formatIDR(opex.totalOpex) },
                            ],
                            columns: [
                              { key: 'date', label: 'Tanggal' },
                              { key: 'ref', label: 'No. Transaksi' },
                              { key: 'cat', label: 'Kategori' },
                              { key: 'party', label: 'Vendor / Pihak' },
                              { key: 'desc', label: 'Deskripsi' },
                              { key: 'total', label: 'Total (Rp)', align: 'right', numeric: true },
                              { key: 'status', label: 'Status' },
                            ],
                            rows: sortedOpexTxs.map((t) => ({
                              date: formatDateID(t.date),
                              ref: t.txNumber,
                              cat: t.category,
                              party: t.counterparty,
                              desc: t.description,
                              total: formatIDR(t.total),
                              status: getPaymentStatusMeta({
                                paymentStatus: t.paymentStatus,
                                status: t.status,
                                totalAmount: t.total,
                                paidAmount: t.paidAmount,
                              }).label,
                            })),
                            totals: [
                              { label: 'Total OPEX Baglog', value: formatIDR(opex.totalBaglog) },
                              { label: 'Total OPEX Umum', value: formatIDR(opex.totalUmum) },
                              { label: 'Total Seluruh OPEX', value: formatIDR(opex.totalOpex), emphasis: 'accent' },
                            ],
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
                        <th className="px-4 py-3">Tanggal</th>
                        <th className="px-4 py-3">Grup Alokasi</th>
                        <th className="px-4 py-3">Kategori</th>
                        <th className="px-4 py-3">Vendor / Deskripsi</th>
                        <th className="px-4 py-3">Siklus</th>
                        <th className="px-4 py-3 text-right">Total</th>
                        <th className="px-4 py-3">Status Bayar</th>
                        {isManagement && onUpdateTransactionStatus && (
                          <th className="px-4 py-3 text-right">Aksi</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E5]">
                      {sortedOpexTxs.map((t) => {
                        const isBaglog = t.category.toLowerCase().includes('baglog');
                        const payMeta = getPaymentStatusMeta({
                          status: t.status,
                          paymentStatus: t.paymentStatus,
                          invoiceStatus: t.invoiceStatus,
                          totalAmount: t.total,
                          paidAmount: t.paidAmount,
                          remainingAmount: t.remainingAmount,
                        });
                        return (
                          <tr key={t.id} className="hover:bg-[#F9FBFA]">
                            <td className="px-4 py-3 whitespace-nowrap text-xs">
                              {formatDateID(t.date)}
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold">
                              <span className={isBaglog ? 'text-[#0B5D2A]' : 'text-[#A86217]'}>
                                {isBaglog ? 'OPEX Baglog' : 'OPEX Umum'}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-xs font-medium">{t.category}</td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-[#111C15] text-xs">
                                {t.counterparty}
                              </div>
                              <div className="text-xs text-[#627569]">{t.description}</div>
                            </td>
                            <td className="px-4 py-3 font-mono text-xs">{t.cycleId}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-xs">
                              {formatIDR(t.total)}
                            </td>
                            <td className="px-4 py-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${payMeta.badgeClass}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${payMeta.dotClass}`} />
                                {payMeta.label}
                              </span>
                            </td>
                            {isManagement && onUpdateTransactionStatus && (
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.96 }}
                                  transition={{ type: 'spring', stiffness: 450, damping: 28 }}
                                  onClick={() => setQuickStatusTx(t)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[#0B5D2A] text-[11px] font-semibold transition-colors cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Ubah Status
                                </motion.button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                      {sortedOpexTxs.length === 0 && (
                        <tr>
                          <td
                            colSpan={isManagement && onUpdateTransactionStatus ? 8 : 7}
                            className="px-4 py-4"
                          >
                            <FilterEmptyState
                              title="Tidak ada transaksi OPEX ditemukan"
                              description={
                                opex.opexTxs.length === 0
                                  ? 'Belum ada transaksi OPEX tercatat pada periode ini.'
                                  : 'Tidak ada transaksi OPEX yang cocok dengan filter aktif.'
                              }
                              onReset={
                                opex.opexTxs.length > 0
                                  ? () => {
                                      setOpexSearch('');
                                      setOpexGroupFilter('ALL');
                                      setOpexStatusFilter('ALL');
                                      setOpexDateFrom('');
                                      setOpexDateTo('');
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

          {/* 9. PERIODE AKUNTANSI (TUTUP BUKU / LOCK PERIODE) */}
          {tab === 'periode' && (
            <div className="space-y-5">
              <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-[#E2E8E5] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h2 className="text-base font-bold text-[#111C15]">
                        Daftar Periode Pembukuan & Tutup Buku
                      </h2>
                      <p className="text-xs text-[#627569]">
                        Mengunci periode (Tutup Buku) mencegah perubahan/penghapusan transaksi historis
                        serta mencatat saldo kas penutup sebagai dasar periode berikutnya.
                      </p>
                    </div>
                    <div className="text-xs font-mono font-semibold text-[#0B5D2A] shrink-0">
                      {closedPeriods.length} Periode Terkunci
                    </div>
                  </div>
                  <CompactFilterToolbar
                    search={periodSearch}
                    onSearchChange={setPeriodSearch}
                    searchPlaceholder="Cari nama bulan atau kode periode (YYYY-MM)..."
                    sortOptions={PERIOD_COMPACT_SORT_OPTIONS}
                    sortValue={periodSortPreset}
                    defaultSortValue="periodKey_desc"
                    onSortChange={setPeriodSortPreset}
                    filters={[
                      {
                        key: 'lock',
                        label: 'Status Kunci Periode',
                        type: 'select',
                        defaultValue: 'ALL',
                        searchable: false,
                        span: 2,
                        options: [
                          { value: 'ALL', label: 'Semua Status' },
                          { value: 'LOCKED', label: 'Terkunci (Tutup Buku)' },
                          { value: 'OPEN', label: 'Terbuka (Aktif)' },
                        ],
                      },
                    ]}
                    values={{ lock: periodLockFilter }}
                    onApplyFilters={(next) => setPeriodLockFilter(next.lock || 'ALL')}
                    onResetFilters={() => setPeriodLockFilter('ALL')}
                    resultCount={sortedPeriodRows.length}
                    totalCount={periodRows.length}
                    countLabel="periode"
                    rightSlot={
                      <ExcelToolbarMenu
                        onExportFiltered={() =>
                          exportDatasetToExcel(
                            'Periode_Akuntansi',
                            'Periode',
                            sortedPeriodRows.map((p) => ({
                              Periode: p.label,
                              'Kode Bulan': p.periodKey,
                              'Jumlah Entri': p.txCount,
                              'Omset (Rp)': Number(p.omset) || 0,
                              'Pengeluaran (Rp)': Number(p.expenses) || 0,
                              'Saldo Kas Akhir (Rp)': Number(
                                p.closedRecord ? p.closedRecord.closingCashBalance : p.closingCashBalance
                              ),
                              Status: p.closedRecord ? 'Terkunci' : 'Terbuka',
                            }))
                          )
                        }
                        filteredCount={sortedPeriodRows.length}
                        totalCount={periodRows.length}
                        onPrint={() =>
                          openPrintPreview({
                            title: 'Laporan Daftar Periode Pembukuan & Tutup Buku',
                            subtitle: `${closedPeriods.length} periode terkunci dari ${sortedPeriodRows.length} periode`,
                            periodLabel: periodBadge,
                            paperSize: 'A4',
                            orientation: 'portrait',
                            mode: 'table',
                            columns: [
                              { key: 'period', label: 'Periode' },
                              { key: 'count', label: 'Entri', align: 'right', numeric: true },
                              { key: 'omset', label: 'Omset (Rp)', align: 'right', numeric: true },
                              { key: 'exp', label: 'Pengeluaran (Rp)', align: 'right', numeric: true },
                              { key: 'cash', label: 'Saldo Kas Akhir (Rp)', align: 'right', numeric: true },
                              { key: 'status', label: 'Status' },
                            ],
                            rows: sortedPeriodRows.map((p) => ({
                              period: `${p.label} (${p.periodKey})`,
                              count: formatNumber(p.txCount, 0),
                              omset: formatIDR(p.omset),
                              exp: formatIDR(p.expenses),
                              cash: formatIDR(
                                p.closedRecord ? p.closedRecord.closingCashBalance : p.closingCashBalance
                              ),
                              status: p.closedRecord ? 'Terkunci' : 'Terbuka',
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
                        <th className="px-4 py-3">Periode</th>
                        <th className="px-4 py-3 text-right">Entri</th>
                        <th className="px-4 py-3 text-right">Omset</th>
                        <th className="px-4 py-3 text-right">Pengeluaran</th>
                        <th className="px-4 py-3 text-right">Saldo Kas Akhir</th>
                        <th className="px-4 py-3">Status</th>
                        {isManagement && <th className="px-4 py-3 text-right">Aksi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E5]">
                      {sortedPeriodRows.map((p) => (
                        <tr key={p.periodKey} className="hover:bg-[#F9FBFA]">
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="font-semibold text-[#111C15] text-xs">{p.label}</div>
                            <div className="text-[11px] font-mono text-[#6B7E72]">{p.periodKey}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                            {formatNumber(p.txCount, 0)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#0B5D2A]">
                            {formatIDR(p.omset)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-xs text-[#A86217]">
                            {formatIDR(p.expenses)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-xs font-bold text-[#111C15]">
                            {formatIDR(
                              p.closedRecord
                                ? p.closedRecord.closingCashBalance
                                : p.closingCashBalance
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {p.closedRecord ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B5D2A]">
                                <Lock className="w-3.5 h-3.5" />
                                Terkunci
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-[#627569]">Terbuka</span>
                            )}
                          </td>
                          {isManagement && (
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {p.closedRecord ? (
                                <button
                                  type="button"
                                  disabled={savingPeriod}
                                  onClick={() => handleUnlockPeriod(p.periodKey)}
                                  className="inline-flex items-center gap-1 text-xs font-medium text-[#627569] hover:text-[#111C15] px-2.5 py-1.5 rounded-lg hover:bg-[#F2F6F4]"
                                >
                                  <Unlock className="w-3.5 h-3.5" />
                                  Buka Kunci
                                </button>
                              ) : (
                                <RippleButton
                                  type="button"
                                  variant="primary"
                                  onClick={() =>
                                    setClosingCandidate({
                                      periodKey: p.periodKey,
                                      label: p.label,
                                      txCount: p.txCount,
                                      openingCashBalance: p.openingCashBalance,
                                      closingCashBalance: p.closingCashBalance,
                                      netProfit: p.netProfit,
                                    })
                                  }
                                  className="px-3 py-1.5 text-xs"
                                >
                                  <Lock className="w-3.5 h-3.5" />
                                  Tutup Buku
                                </RippleButton>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <CycleArchivePanel
                data={data}
                userUid={userUid}
                canArchive={isManagement}
                onArchiveCycleWithSummary={onArchiveCycleWithSummary}
              />
            </div>
          )}

          {/* 10. PENGATURAN AKUNTANSI (MANAGEMENT ONLY) */}
          {tab === 'pengaturan' && isManagement && (
            <div className="space-y-6">
              {/* Accounting Parameters */}
              <form
                onSubmit={handleSaveAccountingParams}
                className="bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-5"
              >
                <div>
                  <h2 className="text-base font-bold text-[#111C15]">
                    Parameter Akuntansi & Penyusutan
                  </h2>
                  <p className="text-xs text-[#627569]">
                    Pengaturan ini langsung memperbarui perhitungan Laba/Rugi di Dashboard,
                    Statistik, dan Akuntansi.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#47584D] mb-1.5">
                      Tarif Zakat Usaha (%)
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      max="100"
                      placeholder={getDecimalPlaceholder(getActiveNumberFormat().percentDecimals)}
                      value={zakatInput}
                      onChange={(e) => setZakatInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#47584D] mb-1.5">
                      Metode Penyusutan CAPEX
                    </label>
                    <SearchableDropdown
                      value={depMethod}
                      onChange={(v) => setDepMethod(v as 'Garis Lurus' | 'Saldo Menurun')}
                      searchPlaceholder="Cari metode penyusutan..."
                      options={[
                        { value: 'Garis Lurus', label: 'Garis Lurus (Straight-Line)' },
                        { value: 'Saldo Menurun', label: 'Saldo Menurun (Declining Balance)' },
                      ]}
                    />
                  </div>
                  <div className="flex items-center">
                    <CheckToggle
                      checked={includeDep}
                      onChange={setIncludeDep}
                      label="Kurangkan Penyusutan dari Laba Bersih"
                      description="Aktifkan agar akumulasi penyusutan CAPEX otomatis mengurangi Laba/Rugi."
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-2 border-t border-[#E2E8E5]">
                  <RippleButton
                    type="submit"
                    disabled={savingParams}
                    className="px-5 py-2.5 text-xs"
                  >
                    {savingParams ? 'Menyimpan...' : 'Simpan Parameter Akuntansi'}
                  </RippleButton>
                </div>
              </form>

              {/* COA & Account Mapping */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* COA CRUD */}
                <div className="lg:col-span-6 bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#E2E8E5] flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#111C15]">Chart of Accounts (COA)</h3>
                      <p className="text-xs text-[#627569]">{coaList.length} akun aktif</p>
                    </div>
                    <RippleButton
                      type="button"
                      onClick={() => openCoaModal()}
                      className="px-3 py-1.5 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah Akun
                    </RippleButton>
                  </div>
                  <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] font-semibold text-[#54675B] sticky top-0">
                        <tr>
                          <th className="px-4 py-2.5">Kode</th>
                          <th className="px-4 py-2.5">Nama Akun</th>
                          <th className="px-4 py-2.5">Kelompok</th>
                          <th className="px-4 py-2.5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8E5]">
                        {allCoaList.map((c) => (
                          <tr key={c.id} className={`hover:bg-[#F9FBFA] ${!c.active ? 'opacity-60' : ''}`}>
                            <td className="px-4 py-2.5 font-mono font-bold text-[#0B5D2A]">
                              {c.code}
                            </td>
                            <td className="px-4 py-2.5 font-medium text-[#111C15]">
                              {c.name}
                              {!c.active && (
                                <span className="ml-2 text-[10px] font-semibold text-[#A86217]">
                                  (Nonaktif)
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 text-[#627569]">
                              {String(c.meta.type || 'Aset')} ({String(c.meta.normalBalance || 'Debit')})
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <RowActionMenu
                                itemLabel={`Akun ${c.code} — ${c.name}`}
                                isActive={c.active}
                                onEdit={() => openCoaModal(c)}
                                onToggleActive={() =>
                                  onSaveMasterItem(
                                    { ...c, active: !c.active, updatedAt: new Date().toISOString() },
                                    false
                                  )
                                }
                                onDelete={() => onDeleteMasterItem(c.id)}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Account Mapping CRUD */}
                <div className="lg:col-span-6 bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-[#E2E8E5] flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-[#111C15]">
                        Mapping Akun Transaksi (Debit / Kredit)
                      </h3>
                      <p className="text-xs text-[#627569]">
                        Aturan otomatis pembentukan Jurnal Umum dari 9 kode transaksi
                      </p>
                    </div>
                    <RippleButton
                      type="button"
                      variant="secondary"
                      onClick={() => openMapModal()}
                      className="px-3 py-1.5 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Tambah Mapping
                    </RippleButton>
                  </div>
                  <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] font-semibold text-[#54675B] sticky top-0">
                        <tr>
                          <th className="px-4 py-2.5">Kode</th>
                          <th className="px-4 py-2.5">Transaksi</th>
                          <th className="px-4 py-2.5">Debit → Kredit</th>
                          <th className="px-4 py-2.5 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8E5]">
                        {allMappingList.map((m) => (
                          <tr key={m.id} className={`hover:bg-[#F9FBFA] ${!m.active ? 'opacity-60' : ''}`}>
                            <td className="px-4 py-2.5 font-mono font-bold text-[#D98A36]">
                              {m.code}
                            </td>
                            <td className="px-4 py-2.5 font-medium text-[#111C15]">
                              {m.name}
                              {!m.active && (
                                <span className="ml-2 text-[10px] font-semibold text-[#A86217]">
                                  (Nonaktif)
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-2.5 font-mono text-[#3C5043]">
                              D: {String(m.meta.debitCode || '-')} · K:{' '}
                              {String(m.meta.creditCode || '-')}
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <RowActionMenu
                                itemLabel={`Mapping ${m.code} — ${m.name}`}
                                isActive={m.active}
                                onEdit={() => openMapModal(m)}
                                onToggleActive={() =>
                                  onSaveMasterItem(
                                    { ...m, active: !m.active, updatedAt: new Date().toISOString() },
                                    false
                                  )
                                }
                                onDelete={() => onDeleteMasterItem(m.id)}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Settlement Modal (Piutang / Utang) */}
      <Modal
        open={Boolean(settleTarget)}
        onClose={() => setSettleTarget(null)}
        title={
          settleTarget?.kind === 'receivable'
            ? 'Catat Pelunasan Piutang'
            : 'Catat Pelunasan Utang'
        }
        subtitle={
          settleTarget
            ? `${settleTarget.item.tx.txNumber} · ${settleTarget.item.tx.counterparty}`
            : undefined
        }
        maxWidth="md"
      >
        {settleTarget && (
          <form onSubmit={handleConfirmSettle} className="space-y-4">
            <div className="bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl p-4 grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-[#627569]">Total Tagihan</div>
                <div className="font-mono tabular-nums font-bold text-[#111C15] mt-0.5">
                  {formatIDR(settleTarget.item.tx.total)}
                </div>
              </div>
              <div>
                <div className="text-[#627569]">Sisa Belum Lunas</div>
                <div className="font-mono tabular-nums font-bold text-[#0B5D2A] mt-0.5">
                  {formatIDR(settleTarget.item.remaining)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  Tanggal Pelunasan
                </label>
                <input
                  type="date"
                  required
                  value={settleDate}
                  onChange={(e) => setSettleDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E2E8E5] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  Nominal Dibayar Sekarang (IDR)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  max={settleTarget.item.remaining}
                  required
                  placeholder={getDecimalPlaceholder(getActiveNumberFormat().currencyDecimals)}
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Catatan / Referensi Transfer (Opsional)
              </label>
              <input
                type="text"
                value={settleNote}
                onChange={(e) => setSettleNote(e.target.value)}
                placeholder="Contoh: Transfer BCA tahap 2"
                className="w-full px-3 py-2 text-sm border border-[#E2E8E5] rounded-xl"
              />
            </div>

            <DriveAttachmentField
              value={settleAttachment}
              onChange={setSettleAttachment}
              driveFolderUrl={data.settings.driveFolderUrl}
              label="Bukti Transfer Pelunasan (Google Drive / Foto)"
              compact
            />

            <div className="flex justify-end gap-2 pt-2">
              <RippleButton
                type="button"
                variant="secondary"
                onClick={() => setSettleTarget(null)}
                className="px-4 py-2 text-xs"
              >
                Batal
              </RippleButton>
              <RippleButton
                type="submit"
                disabled={savingSettle}
                className="px-5 py-2 text-xs"
              >
                {savingSettle ? 'Menyimpan...' : 'Simpan Pelunasan'}
              </RippleButton>
            </div>
          </form>
        )}
      </Modal>

      {/* Period Close Confirmation Modal */}
      <Modal
        open={Boolean(closingCandidate)}
        onClose={() => setClosingCandidate(null)}
        title="Konfirmasi Tutup Buku / Kunci Periode"
        subtitle={closingCandidate ? `Periode ${closingCandidate.label}` : undefined}
        maxWidth="md"
      >
        {closingCandidate && (
          <div className="space-y-4">
            <p className="text-xs text-[#54675B] leading-relaxed">
              Setelah periode <strong>{closingCandidate.label}</strong> dikunci, seluruh transaksi
              pada bulan tersebut terlindungi dari pengeditan atau penghapusan yang tidak disengaja.
              Saldo kas akhir akan dicatat sebagai snapshot penutup periode.
            </p>
            <div className="bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#627569]">Jumlah Transaksi</span>
                <span className="font-mono tabular-nums font-semibold">
                  {closingCandidate.txCount} entri
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#627569]">Saldo Kas Awal Periode</span>
                <span className="font-mono tabular-nums font-semibold">
                  {formatIDR(closingCandidate.openingCashBalance)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#627569]">Laba/Rugi Periode</span>
                <span className="font-mono tabular-nums font-semibold">
                  {formatIDR(closingCandidate.netProfit)}
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E2E8E5] font-bold text-[#0B5D2A]">
                <span>Saldo Kas Akhir (Carry-Over)</span>
                <span className="font-mono tabular-nums">
                  {formatIDR(closingCandidate.closingCashBalance)}
                </span>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <RippleButton
                type="button"
                variant="secondary"
                onClick={() => setClosingCandidate(null)}
                className="px-4 py-2 text-xs"
              >
                Batal
              </RippleButton>
              <RippleButton
                type="button"
                disabled={savingPeriod}
                onClick={handleConfirmClosePeriod}
                className="px-5 py-2 text-xs"
              >
                <Lock className="w-3.5 h-3.5" />
                {savingPeriod ? 'Mengunci...' : 'Kunci & Tutup Buku'}
              </RippleButton>
            </div>
          </div>
        )}
      </Modal>

      {/* COA CRUD Modal */}
      <Modal
        open={coaModalOpen}
        onClose={() => setCoaModalOpen(false)}
        title={editingCoa ? 'Ubah Akun COA' : 'Tambah Akun COA Baru'}
        maxWidth="md"
      >
        <form
          onSubmit={handleSaveCoa}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && coaDuplicateConflict) {
              e.preventDefault();
              notify.error('Gagal menyimpan: kode sudah digunakan!');
              window.requestAnimationFrame(() => {
                coaCodeInputRef.current?.focus();
                coaCodeInputRef.current?.select();
              });
            }
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-medium text-[#47584D]">Kode Akun</label>
                  {!editingCoa && (
                    <button
                      type="button"
                      onClick={() => {
                        setCoaCode(nextAutoCoaCode);
                        window.requestAnimationFrame(() => coaCodeInputRef.current?.focus());
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D2A] hover:underline"
                    >
                      <Sparkles className="w-3 h-3" />
                      Auto ({nextAutoCoaCode})
                    </button>
                  )}
                </div>
                <input
                  ref={coaCodeInputRef}
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(coaDuplicateConflict)}
                  value={coaCode}
                  onChange={(e) => setCoaCode(e.target.value.toUpperCase())}
                  onBlur={() => setCoaCode((prev) => normalizeMasterCode(prev))}
                  placeholder={nextAutoCoaCode}
                  className={`w-full px-3 py-2 text-sm font-mono uppercase rounded-xl border transition-colors focus:outline-none focus:ring-2 ${
                    coaDuplicateConflict
                      ? 'border-[#D92D20] bg-red-50/40 text-[#B42318] focus:ring-red-200 focus:border-[#D92D20]'
                      : 'border-[#E2E8E5] bg-white text-[#111C15] focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]'
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Kelompok</label>
                <SearchableDropdown
                  value={coaType}
                  onChange={setCoaType}
                  searchPlaceholder="Cari kelompok akun..."
                  options={['Aset', 'Kewajiban', 'Ekuitas', 'Pendapatan', 'Beban'].map((t) => ({
                    value: t,
                    label: t,
                  }))}
                />
              </div>
            </div>
            {coaDuplicateConflict && (
              <div
                role="alert"
                className="rounded-xl border border-[#F2B8B5] bg-[#FEF3F2] px-3.5 py-2.5 text-xs text-[#B42318] space-y-2"
              >
                <p className="leading-relaxed font-medium">
                  ⚠️ Kode{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white/80 border border-[#F2B8B5] font-mono font-bold text-[#D92D20]">
                    {normalizedCoaCode}
                  </code>{' '}
                  sudah digunakan oleh{' '}
                  <strong className="font-bold text-[#7A271A]">{coaDuplicateConflict.name}</strong>.
                  Silakan gunakan kode lain atau klik{' '}
                  <strong className="font-semibold">Gunakan Kode Otomatis</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setCoaCode(nextAutoCoaCode);
                    window.requestAnimationFrame(() => coaCodeInputRef.current?.focus());
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#D92D20]/30 text-[11px] font-semibold text-[#B42318] hover:bg-red-50 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D92D20]" />
                  Gunakan Kode Otomatis ({nextAutoCoaCode})
                </button>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">Nama Akun</label>
            <input
              type="text"
              required
              value={coaName}
              onChange={(e) => setCoaName(e.target.value)}
              placeholder="Contoh: Bank BCA Operasional"
              className="w-full px-3 py-2 text-sm border border-[#E2E8E5] rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">Saldo Normal</label>
            <SearchableDropdown
              value={coaNormal}
              onChange={(v) => setCoaNormal(v as 'Debit' | 'Kredit')}
              searchPlaceholder="Cari saldo normal..."
              options={[
                { value: 'Debit', label: 'Debit' },
                { value: 'Kredit', label: 'Kredit' },
              ]}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <RippleButton
              type="button"
              variant="secondary"
              onClick={() => setCoaModalOpen(false)}
              className="px-4 py-2 text-xs"
            >
              Batal
            </RippleButton>
            <RippleButton
              type="submit"
              disabled={Boolean(coaDuplicateConflict) || !normalizedCoaCode || savingMaster}
              className="px-5 py-2 text-xs"
            >
              {savingMaster ? 'Menyimpan...' : 'Simpan Akun'}
            </RippleButton>
          </div>
        </form>
      </Modal>

      {/* Mapping Akun CRUD Modal */}
      <Modal
        open={mapModalOpen}
        onClose={() => setMapModalOpen(false)}
        title={editingMap ? 'Ubah Mapping Akun' : 'Tambah Mapping Akun'}
        maxWidth="md"
      >
        <form
          onSubmit={handleSaveMapping}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && mapDuplicateConflict) {
              e.preventDefault();
              notify.error('Gagal menyimpan: kode sudah digunakan!');
            }
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">
                  Kode Transaksi / Mapping
                </label>
                <input
                  type="text"
                  required
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(mapDuplicateConflict)}
                  value={mapCode}
                  onChange={(e) => setMapCode(e.target.value.toUpperCase())}
                  onBlur={() => setMapCode((prev) => normalizeMasterCode(prev))}
                  placeholder="Contoh: MAP-001 atau PJL"
                  className={`w-full px-3 py-2 text-sm font-mono uppercase rounded-xl border transition-colors focus:outline-none focus:ring-2 ${
                    mapDuplicateConflict
                      ? 'border-[#D92D20] bg-red-50/40 text-[#B42318] focus:ring-red-200 focus:border-[#D92D20]'
                      : 'border-[#E2E8E5] bg-white text-[#111C15] focus:ring-[#0B5D2A]/20 focus:border-[#0B5D2A]'
                  }`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#47584D] mb-1">Nama Aturan</label>
                <input
                  type="text"
                  required
                  value={mapName}
                  onChange={(e) => setMapName(e.target.value)}
                  placeholder="Penjualan Tunai"
                  className="w-full px-3 py-2 text-sm border border-[#E2E8E5] rounded-xl"
                />
              </div>
            </div>
            {mapDuplicateConflict && (
              <div
                role="alert"
                className="rounded-xl border border-[#F2B8B5] bg-[#FEF3F2] px-3.5 py-2.5 text-xs text-[#B42318] space-y-2"
              >
                <p className="leading-relaxed font-medium">
                  ⚠️ Kode{' '}
                  <code className="px-1.5 py-0.5 rounded bg-white/80 border border-[#F2B8B5] font-mono font-bold text-[#D92D20]">
                    {normalizeMasterCode(mapCode)}
                  </code>{' '}
                  sudah digunakan oleh{' '}
                  <strong className="font-bold text-[#7A271A]">{mapDuplicateConflict.name}</strong>.
                  Silakan gunakan kode lain atau klik{' '}
                  <strong className="font-semibold">Gunakan Kode Otomatis</strong>.
                </p>
                <button
                  type="button"
                  onClick={() => setMapCode(generateNextMasterCode('accountMapping', data.masterItems))}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-[#D92D20]/30 text-[11px] font-semibold text-[#B42318] hover:bg-red-50 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D92D20]" />
                  Gunakan Kode Otomatis ({generateNextMasterCode('accountMapping', data.masterItems)})
                </button>
              </div>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Akun Debit</label>
              <SearchableDropdown
                value={mapDebitCode}
                onChange={setMapDebitCode}
                searchPlaceholder="Cari akun debit..."
                options={coaList.map((c) => ({
                  value: c.code,
                  label: `${c.code} — ${c.name}`,
                }))}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Akun Kredit</label>
              <SearchableDropdown
                value={mapCreditCode}
                onChange={setMapCreditCode}
                searchPlaceholder="Cari akun kredit..."
                options={coaList.map((c) => ({
                  value: c.code,
                  label: `${c.code} — ${c.name}`,
                }))}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <RippleButton
              type="button"
              variant="secondary"
              onClick={() => setMapModalOpen(false)}
              className="px-4 py-2 text-xs"
            >
              Batal
            </RippleButton>
            <RippleButton
              type="submit"
              disabled={Boolean(mapDuplicateConflict) || !normalizeMasterCode(mapCode) || savingMaster}
              className="px-5 py-2 text-xs"
            >
              {savingMaster ? 'Menyimpan...' : 'Simpan Mapping'}
            </RippleButton>
          </div>
        </form>
      </Modal>

      <UniversalKpiModal
        payload={kpiModal}
        onClose={() => setKpiModal(null)}
        onNavigateRoute={onNavigateRoute}
      />

      <WhatsAppPreviewModal
        payload={waPiutangPreview}
        onClose={() => setWaPiutangPreview(null)}
      />

      {onUpdateTransactionStatus && (
        <QuickPaymentStatusModal
          transaction={quickStatusTx}
          open={Boolean(quickStatusTx)}
          paymentMethods={data.masterItems}
          driveFolderUrl={data.settings.driveFolderUrl}
          onClose={() => setQuickStatusTx(null)}
          onSubmit={onUpdateTransactionStatus}
        />
      )}
    </div>
  );
}
