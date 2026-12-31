import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileDown,
  FileStack,
  FileText,
  ImageDown,
  Layers,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Sprout,
  Trash2,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import type {
  ConsolidatedInvoice,
  InvoiceSettlementStatus,
  PaymentMethod,
  Receipt as ReceiptDoc,
  Role,
  Transaction,
  WorkspaceData,
} from '../types';
import type { ReceiptInvoiceTxPatch } from '../services/dataService';
import {
  applyRounding,
  formatDateID,
  formatIDR,
  formatNumber,
  formatQty,
  generateInvoiceNumber,
  getTodayWIB,
  parseLocalizedDecimal,
} from '../utils/format';
import { generateNextReceiptNumber, toTerbilangRupiah } from '../utils/terbilang';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
  deriveInvoiceSettlementStatus,
  resolveSellerName,
  resolveUnitSymbol,
} from '../utils/masterResolver';
import {
  findSettledPaymentStatusMaster,
  getPaymentStatusMeta,
  normalizePaymentStatus,
} from '../utils/paymentStatusHelper';
import {
  generateConsolidatedInvoicePDF,
  generateConsolidatedInvoicePNG,
  generateSalesInvoicePDF,
  generateSalesInvoicePNG,
} from '../utils/exportTools';
import { BrandLogo } from '../components/BrandLogo';
import { ConsolidatedInvoiceModal, type PostIssueAction } from '../components/ConsolidatedInvoiceModal';
import { Modal } from '../components/Modal';
import { RippleButton } from '../components/RippleButton';
import { SearchableDropdown, type SearchableOption } from '../components/SearchableDropdown';
import {
  CompactFilterToolbar,
  type CompactSortOption,
  type FilterFieldConfig,
} from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { isWithinDateRange } from '../utils/dateFilterHelper';
import { UniversalKpiModal, type UniversalKpiPayload } from '../components/UniversalKpiModal';
import { notify } from '../components/ToastHost';
import {
  compareDates,
  compareNatural,
  compareNumbers,
} from '../components/TableSortControl';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { useDataSync } from '../context/DataSyncContext';
import {
  normalizePublicImageUrl,
  sanitizeInvoiceItemDescription,
} from '../utils/templateDefaults';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { createTransactionsImportSchema } from '../utils/excelModuleSchemas';
import { DURATION_UI, EASE_IOS, SPRING_TACTILE } from '../utils/motion';
import { WhatsAppPreviewModal, type WhatsAppPreviewPayload } from '../components/WhatsAppPreviewModal';
import { buildInvoiceReminderMessage } from '../utils/whatsappTemplates';
import {
  evaluateInvoiceDueStatus,
  getInvoiceAllSourceTransactionIds,
} from '../services/invoiceService';
import {
  buildInvoiceQrisWaLink,
  convertStaticToDynamicQRIS,
  DEFAULT_QRIS_BANK_LABEL,
} from '../utils/qrisHelper';

const CONSOLIDATED_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'issueDate_desc', label: 'Tanggal Terbit Terbaru' },
  { value: 'issueDate_asc', label: 'Tanggal Terbit Terlama' },
  { value: 'dueDate_asc', label: 'Jatuh Tempo Terdekat' },
  { value: 'totalAmount_desc', label: 'Total Tagihan Tertinggi' },
  { value: 'remainingAmount_desc', label: 'Sisa Tagihan Tertinggi' },
  { value: 'customerName_asc', label: 'Pelanggan (A–Z)' },
  { value: 'invoiceNumber_asc', label: 'No. Invoice (Urut Naik)' },
];

const SALES_TX_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'total_desc', label: 'Nominal Tertinggi' },
  { value: 'total_asc', label: 'Nominal Terendah' },
  { value: 'counterparty_asc', label: 'Pelanggan (A–Z)' },
  { value: 'invoiceNumber_asc', label: 'Kode / Invoice (A–Z)' },
];

interface SalesInvoicePageProps {
  data: WorkspaceData;
  role: Role;
  userUid?: string;
  onNavigateRoute?: (route: string) => void;
  onCreateConsolidatedInvoice?: (invoice: ConsolidatedInvoice) => Promise<void>;
  onUpdateConsolidatedInvoicePayment?: (
    invoice: ConsolidatedInvoice,
    updatedTransactions: Array<{
      id: string;
      paidAmount: number;
      paymentStatus: Transaction['paymentStatus'];
      paymentStatusId?: string;
      paymentMethod: Transaction['paymentMethod'];
      paymentMethodId?: string;
      invoiceStatus?: InvoiceSettlementStatus;
      paidAt?: string;
    }>
  ) => Promise<void>;
  onDeleteConsolidatedInvoice?: (invoiceId: string, linkedTxIds: string[]) => Promise<void>;
  onIssueReceiptAndSyncInvoice?: (
    receipt: ReceiptDoc,
    updatedInvoice: ConsolidatedInvoice,
    updatedTransactions: ReceiptInvoiceTxPatch[]
  ) => Promise<void>;
  onOpenReceiptForInvoice?: (invoiceId: string) => void;
}

function formatPeriodLabel(dateFrom: string, dateTo: string): string {
  if (!dateTo || dateFrom === dateTo) return formatDateID(dateFrom);
  return `${formatDateID(dateFrom)} – ${formatDateID(dateTo)}`;
}

function getInvoiceStatusMeta(status: InvoiceSettlementStatus) {
  if (status === 'LUNAS') {
    return {
      label: 'LUNAS',
      tone: 'green' as const,
      badgeClass:
        'bg-emerald-50 text-[#0B5D2A] border border-emerald-200/90 dark:bg-emerald-950/50 dark:text-[#86EFAC] dark:border-emerald-800/60',
      stampClass: 'border-[#0B5D2A] bg-emerald-50 text-[#0B5D2A]',
      dotClass: 'bg-[#0B5D2A] dark:bg-[#86EFAC]',
      desc: 'Tagihan lunas penuh · Jurnal pelunasan & saldo kas tersinkron',
    };
  }
  if (status === 'UTANG') {
    return {
      label: 'UTANG',
      tone: 'red' as const,
      badgeClass:
        'bg-rose-50 text-[#D92D20] border border-rose-200/90 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60',
      stampClass: 'border-[#D92D20] bg-rose-50 text-[#D92D20]',
      dotClass: 'bg-[#D92D20] dark:bg-rose-400',
      desc: 'Tercatat sebagai kewajiban / utang · Sinkron ke Akuntansi → Utang',
    };
  }
  return {
    label: 'PIUTANG',
    tone: 'amber' as const,
    badgeClass:
      'bg-amber-50 text-[#A86217] border border-amber-200/90 dark:bg-amber-950/50 dark:text-[#F3B562] dark:border-amber-800/60',
    stampClass: 'border-[#D98A36] bg-amber-50 text-[#A86217]',
    dotClass: 'bg-[#D98A36] dark:bg-[#F3B562]',
    desc: 'Menunggu pelunasan pelanggan · Sinkron ke Akuntansi → Piutang',
  };
}

export function SalesInvoicePage({
  data,
  role,
  userUid = '',
  onNavigateRoute,
  onCreateConsolidatedInvoice,
  onUpdateConsolidatedInvoicePayment,
  onDeleteConsolidatedInvoice,
  onIssueReceiptAndSyncInvoice,
  onOpenReceiptForInvoice,
}: SalesInvoicePageProps) {
  const [channelFilter, setChannelFilter] = useState('ALL');
  const [txStatusFilter, setTxStatusFilter] = useState('ALL');
  const [txCustomerFilter, setTxCustomerFilter] = useState('ALL');
  const [txSellerFilter, setTxSellerFilter] = useState('ALL');
  const [txMethodFilter, setTxMethodFilter] = useState('ALL');
  const [txDateFrom, setTxDateFrom] = useState('');
  const [txDateTo, setTxDateTo] = useState('');
  const [txSortPreset, setTxSortPreset] = useState('date_desc');
  const [search, setSearch] = useState('');

  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState<'ALL' | InvoiceSettlementStatus>('ALL');
  const [invoiceCustomerFilter, setInvoiceCustomerFilter] = useState('ALL');
  const [invoiceSellerFilter, setInvoiceSellerFilter] = useState('ALL');
  const [invoiceMethodFilter, setInvoiceMethodFilter] = useState('ALL');
  const [invoiceDateFrom, setInvoiceDateFrom] = useState('');
  const [invoiceDateTo, setInvoiceDateTo] = useState('');
  const [invoiceSortPreset, setInvoiceSortPreset] = useState('issueDate_desc');

  const [previewTx, setPreviewTx] = useState<Transaction | null>(null);
  const [previewConsolidated, setPreviewConsolidated] = useState<ConsolidatedInvoice | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);

  // Action Popup (•••) Portal State for Consolidated Invoices
  const [actionMenuState, setActionMenuState] = useState<{
    inv: ConsolidatedInvoice;
    top: number;
    left: number;
    origin: string;
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);

  // Status & Payment Sync Modal state for Consolidated Invoice
  const [paymentModalInv, setPaymentModalInv] = useState<ConsolidatedInvoice | null>(null);
  const [targetSettlementStatus, setTargetSettlementStatus] =
    useState<InvoiceSettlementStatus>('LUNAS');
  const [paidAmountInput, setPaidAmountInput] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Transfer');
  const [savingPayment, setSavingPayment] = useState(false);

  // Safe Delete Confirmation Modal state
  const [deleteTargetInv, setDeleteTargetInv] = useState<ConsolidatedInvoice | null>(null);
  const [deletingInv, setDeletingInv] = useState(false);

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingPngId, setDownloadingPngId] = useState<string | null>(null);
  const [kpiModal, setKpiModal] = useState<UniversalKpiPayload | null>(null);
  const [waPreview, setWaPreview] = useState<WhatsAppPreviewPayload | null>(null);
  const {
    openPrintPreview,
    userName,
    invoiceTemplate,
    documentTemplate,
    paymentQris,
    numberFormat,
    currencyPlaceholder,
  } = useDataSync();

  useEffect(() => {
    if (!actionMenuState) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (actionMenuRef.current && !actionMenuRef.current.contains(e.target as Node)) {
        setActionMenuState(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionMenuState(null);
    };
    const handleScrollOrResize = () => setActionMenuState(null);

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [actionMenuState]);

  const salesImportSchema = useMemo(
    () => createTransactionsImportSchema(data, role, userUid, true),
    [data, role, userUid]
  );

  const masterIndex = useMemo(() => buildMasterDataIndex(data.masterItems), [data.masterItems]);
  const allUnits = useMemo(() => data.units || [], [data.units]);
  const allSellers = useMemo(() => data.sellers || [], [data.sellers]);
  const kgUnitSymbol = useMemo(() => resolveUnitSymbol(allUnits, 'STN-001', 'Kg'), [allUnits]);

  const paymentMethods = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'paymentMethod' && m.active),
    [data.masterItems]
  );
  const paymentStatuses = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'paymentStatus' && m.active),
    [data.masterItems]
  );

  const paymentMethodOptions = useMemo<SearchableOption[]>(() => {
    if (paymentMethods.length > 0) {
      return paymentMethods.map((m) => ({
        value: m.name,
        label: m.name,
        badge: String(m.meta.channelType || m.code),
      }));
    }
    return [
      { value: 'Transfer', label: 'Transfer' },
      { value: 'Cash', label: 'Cash' },
      { value: 'Tempo', label: 'Tempo' },
    ];
  }, [paymentMethods]);

  const salesTx = useMemo(
    () =>
      data.transactions
        .filter((t) => t.txCode === 'PJL')
        .sort((a, b) => b.date.localeCompare(a.date)),
    [data.transactions]
  );

  const consolidatedInvoices = useMemo(
    () =>
      [...(data.invoices || [])].sort(
        (a, b) =>
          (b.issueDate || b.dateTo || '').localeCompare(a.issueDate || a.dateTo || '') ||
          b.createdAt.localeCompare(a.createdAt)
      ),
    [data.invoices]
  );

  const consolidatedById = useMemo(() => {
    const map = new Map<string, ConsolidatedInvoice>();
    consolidatedInvoices.forEach((inv) => map.set(inv.id, inv));
    return map;
  }, [consolidatedInvoices]);

  const customerMetaById = useMemo(() => {
    const map = new Map<string, { phone: string; parameter: string; detail: string }>();
    data.masterItems
      .filter((m) => m.kind === 'customer')
      .forEach((c) => {
        const info = {
          phone: String(c.meta?.phone || c.meta?.whatsapp || c.meta?.telepon || '').trim(),
          parameter: String(c.meta?.parameter || c.meta?.channel || '').trim(),
          detail: String(c.meta?.detail || c.meta?.description || '').trim(),
        };
        map.set(c.id, info);
        map.set(c.name.trim().toLowerCase(), info);
      });
    return map;
  }, [data.masterItems]);

  const resolveInvoiceSettlement = (inv: ConsolidatedInvoice): InvoiceSettlementStatus =>
    deriveInvoiceSettlementStatus(inv);

  const resolveInvoiceCustomerInfo = (inv: ConsolidatedInvoice) => {
    const found =
      (inv.pelangganId ? customerMetaById.get(inv.pelangganId) : undefined) ||
      customerMetaById.get(inv.customerName.trim().toLowerCase());
    return {
      phone: inv.customerPhone || found?.phone || '',
      parameter: found?.parameter || '',
      detail: found?.detail || '',
    };
  };

  const resolveInvoiceCustomerPhone = (inv: ConsolidatedInvoice): string =>
    resolveInvoiceCustomerInfo(inv).phone;

  const invoiceStatusCounts = useMemo(() => {
    const counts = { ALL: consolidatedInvoices.length, PIUTANG: 0, UTANG: 0, LUNAS: 0 };
    consolidatedInvoices.forEach((inv) => {
      const st = deriveInvoiceSettlementStatus(inv);
      counts[st] += 1;
    });
    return counts;
  }, [consolidatedInvoices]);

  const filteredConsolidated = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    const list = consolidatedInvoices.filter((inv) => {
      const st = deriveInvoiceSettlementStatus(inv);
      if (invoiceStatusFilter !== 'ALL' && st !== invoiceStatusFilter) return false;
      if (
        invoiceCustomerFilter !== 'ALL' &&
        (inv.customerName || '').trim().toLowerCase() !== invoiceCustomerFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        invoiceSellerFilter !== 'ALL' &&
        !(inv.sellerNames || []).some((s) => s.trim().toLowerCase() === invoiceSellerFilter.toLowerCase())
      ) {
        return false;
      }
      if (
        invoiceMethodFilter !== 'ALL' &&
        (inv.paymentMethod || '').trim().toLowerCase() !== invoiceMethodFilter.toLowerCase()
      ) {
        return false;
      }
      const issue = inv.issueDate || inv.dateTo || '';
      if (!isWithinDateRange(issue, invoiceDateFrom, invoiceDateTo)) return false;
      if (q) {
        const hit =
          inv.invoiceNumber.toLowerCase().includes(q) ||
          inv.customerName.toLowerCase().includes(q) ||
          (inv.customerPhone || '').toLowerCase().includes(q) ||
          inv.sellerNames.some((s) => s.toLowerCase().includes(q)) ||
          inv.paymentStatus.toLowerCase().includes(q) ||
          st.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (invoiceSortPreset) {
        case 'issueDate_asc':
          return (
            compareDates(a.issueDate || a.dateTo, b.issueDate || b.dateTo) ||
            compareDates(a.createdAt, b.createdAt)
          );
        case 'dueDate_asc':
          return compareDates(
            a.dueDate || a.issueDate || a.dateTo,
            b.dueDate || b.issueDate || b.dateTo
          );
        case 'totalAmount_desc':
          return compareNumbers(b.totalAmount, a.totalAmount);
        case 'remainingAmount_desc':
          return compareNumbers(b.remainingAmount, a.remainingAmount);
        case 'customerName_asc':
          return compareNatural(a.customerName, b.customerName);
        case 'invoiceNumber_asc':
          return compareNatural(a.invoiceNumber, b.invoiceNumber);
        case 'issueDate_desc':
        default:
          return (
            compareDates(b.issueDate || b.dateTo, a.issueDate || a.dateTo) ||
            compareDates(b.createdAt, a.createdAt)
          );
      }
    });
  }, [
    consolidatedInvoices,
    invoiceStatusFilter,
    invoiceCustomerFilter,
    invoiceSellerFilter,
    invoiceMethodFilter,
    invoiceDateFrom,
    invoiceDateTo,
    invoiceSearch,
    invoiceSortPreset,
  ]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = salesTx.filter((t) => {
      if (channelFilter !== 'ALL' && (t.salesChannel || t.category) !== channelFilter) return false;
      if (
        txCustomerFilter !== 'ALL' &&
        (t.counterparty || '').trim().toLowerCase() !== txCustomerFilter.toLowerCase()
      ) {
        return false;
      }
      if (txSellerFilter !== 'ALL') {
        const sellerName = resolveSellerName(allSellers, t.penjualId || t.sellerId, t.sellerName);
        if (sellerName.trim().toLowerCase() !== txSellerFilter.toLowerCase()) return false;
      }
      if (
        txMethodFilter !== 'ALL' &&
        (t.paymentMethod || '').trim().toLowerCase() !== txMethodFilter.toLowerCase()
      ) {
        return false;
      }
      if (txStatusFilter !== 'ALL') {
        const norm = normalizePaymentStatus({
          paymentStatus: t.paymentStatus,
          status: t.status,
          invoiceStatus: t.invoiceStatus,
          totalAmount: t.total,
          paidAmount: t.paidAmount,
        });
        if (norm !== txStatusFilter) return false;
      }
      if (!isWithinDateRange(t.date, txDateFrom, txDateTo)) return false;
      if (q) {
        const sellerName = resolveSellerName(allSellers, t.penjualId || t.sellerId, t.sellerName);
        return (
          t.counterparty.toLowerCase().includes(q) ||
          t.invoiceNumber.toLowerCase().includes(q) ||
          t.txNumber.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.productName.toLowerCase().includes(q) ||
          sellerName.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (txSortPreset) {
        case 'date_asc':
          return compareDates(a.date, b.date) || compareDates(a.createdAt, b.createdAt);
        case 'total_desc':
          return compareNumbers(b.total, a.total);
        case 'total_asc':
          return compareNumbers(a.total, b.total);
        case 'counterparty_asc':
          return compareNatural(a.counterparty, b.counterparty);
        case 'invoiceNumber_asc':
          return compareNatural(a.invoiceNumber || a.txNumber, b.invoiceNumber || b.txNumber);
        case 'date_desc':
        default:
          return compareDates(b.date, a.date) || compareDates(b.createdAt, a.createdAt);
      }
    });
  }, [
    salesTx,
    channelFilter,
    txCustomerFilter,
    txSellerFilter,
    txMethodFilter,
    txStatusFilter,
    txDateFrom,
    txDateTo,
    search,
    allSellers,
    txSortPreset,
  ]);

  const metrics = useMemo(() => {
    let omzetTiramo = 0;
    let omzetTitip = 0;
    let kgTerjual = 0;
    let kgGratis = 0;
    let piutang = 0;

    for (const t of filtered) {
      const isFree =
        t.total === 0 ||
        t.salesChannel.toLowerCase().includes('gratis') ||
        t.category.toLowerCase().includes('gratis');
      const isTitip =
        t.salesChannel.toLowerCase().includes('titip') ||
        t.category.toLowerCase().includes('titip');

      if (isFree) {
        kgGratis += t.quantity;
      } else {
        kgTerjual += t.quantity;
        if (isTitip) omzetTitip += t.total;
        else omzetTiramo += t.total;
      }

      const normStatus = normalizePaymentStatus({
        paymentStatus: t.paymentStatus,
        status: t.status,
        invoiceStatus: t.invoiceStatus,
        totalAmount: t.total,
        paidAmount: t.paidAmount,
      });
      const paid = normStatus === 'LUNAS' ? t.total : t.paidAmount;
      piutang += Math.max(0, t.total - paid);
    }

    return {
      omzetTiramo,
      omzetTitip,
      totalOmzet: omzetTiramo + omzetTitip,
      kgTerjual,
      kgGratis,
      piutang,
      avgPrice: kgTerjual > 0 ? (omzetTiramo + omzetTitip) / kgTerjual : 0,
    };
  }, [filtered]);

  const channels = useMemo(() => {
    const s = new Set<string>();
    salesTx.forEach((t) => {
      const ch = (t.salesChannel || t.category || '').trim();
      if (ch) s.add(ch);
    });
    return Array.from(s).sort((a, b) => a.localeCompare(b));
  }, [salesTx]);

  const customerFilterOptions = useMemo<SearchableOption[]>(() => {
    const names = new Set<string>();
    data.masterItems
      .filter((m) => m.kind === 'customer' && m.active)
      .forEach((m) => {
        if (m.name.trim()) names.add(m.name.trim());
      });
    salesTx.forEach((t) => {
      if (t.counterparty?.trim()) names.add(t.counterparty.trim());
    });
    consolidatedInvoices.forEach((inv) => {
      if (inv.customerName?.trim()) names.add(inv.customerName.trim());
    });
    return [
      { value: 'ALL', label: 'Semua Pelanggan' },
      ...Array.from(names)
        .sort((a, b) => a.localeCompare(b))
        .map((n) => ({ value: n, label: n })),
    ];
  }, [data.masterItems, salesTx, consolidatedInvoices]);

  const sellerFilterOptions = useMemo<SearchableOption[]>(() => {
    const names = new Set<string>();
    allSellers
      .filter((s) => s.isActive !== false)
      .forEach((s) => {
        if (s.name.trim()) names.add(s.name.trim());
      });
    salesTx.forEach((t) => {
      const s = resolveSellerName(allSellers, t.penjualId || t.sellerId, t.sellerName);
      if (s && s !== '—') names.add(s.trim());
    });
    consolidatedInvoices.forEach((inv) => {
      (inv.sellerNames || []).forEach((s) => {
        if (s.trim()) names.add(s.trim());
      });
    });
    return [
      { value: 'ALL', label: 'Semua Penjual' },
      ...Array.from(names)
        .sort((a, b) => a.localeCompare(b))
        .map((n) => ({ value: n, label: n })),
    ];
  }, [allSellers, salesTx, consolidatedInvoices]);

  const invoiceFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'customer',
        label: 'Pelanggan',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari pelanggan...',
        options: customerFilterOptions,
      },
      {
        key: 'seller',
        label: 'Penjual',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari penjual...',
        options: sellerFilterOptions,
      },
      {
        key: 'status',
        label: 'Status Invoice',
        type: 'select',
        defaultValue: 'ALL',
        searchable: false,
        options: [
          { value: 'ALL', label: `Semua Status (${invoiceStatusCounts.ALL})` },
          { value: 'LUNAS', label: `Lunas (${invoiceStatusCounts.LUNAS})` },
          { value: 'PIUTANG', label: `Piutang (${invoiceStatusCounts.PIUTANG})` },
          { value: 'UTANG', label: `Utang (${invoiceStatusCounts.UTANG})` },
        ],
      },
      {
        key: 'method',
        label: 'Metode Pembayaran',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari metode...',
        options: [{ value: 'ALL', label: 'Semua Metode' }, ...paymentMethodOptions],
      },
    ],
    [invoiceStatusCounts, customerFilterOptions, sellerFilterOptions, paymentMethodOptions]
  );

  const salesTxFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'customer',
        label: 'Pelanggan',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari pelanggan...',
        options: customerFilterOptions,
      },
      {
        key: 'seller',
        label: 'Penjual',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari penjual...',
        options: sellerFilterOptions,
      },
      {
        key: 'channel',
        label: 'Saluran Penjualan',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari saluran...',
        options: [
          { value: 'ALL', label: 'Semua Saluran' },
          ...channels.map((ch) => ({ value: ch, label: ch })),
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
          { value: 'BELUM_LUNAS', label: 'Piutang / Belum Lunas' },
          { value: 'GRATIS', label: 'Gratis (Rp 0)' },
        ],
      },
      {
        key: 'method',
        label: 'Metode Pembayaran',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari metode...',
        span: 2,
        options: [{ value: 'ALL', label: 'Semua Metode' }, ...paymentMethodOptions],
      },
    ],
    [channels, customerFilterOptions, sellerFilterOptions, paymentMethodOptions]
  );

  const resetInvoiceFilters = () => {
    setInvoiceSearch('');
    setInvoiceStatusFilter('ALL');
    setInvoiceCustomerFilter('ALL');
    setInvoiceSellerFilter('ALL');
    setInvoiceMethodFilter('ALL');
    setInvoiceDateFrom('');
    setInvoiceDateTo('');
  };

  const resetSalesTxFilters = () => {
    setSearch('');
    setChannelFilter('ALL');
    setTxCustomerFilter('ALL');
    setTxSellerFilter('ALL');
    setTxMethodFilter('ALL');
    setTxStatusFilter('ALL');
    setTxDateFrom('');
    setTxDateTo('');
  };

  const unbilledCount = useMemo(
    () => salesTx.filter((t) => !t.invoiceId).length,
    [salesTx]
  );

  // Download Handlers — Single Transaction Invoice
  const handleDownloadPdf = async (tx: Transaction, idx: number) => {
    setDownloadingId(tx.id);
    try {
      await generateSalesInvoicePDF(tx, data, idx + 1);
      notify.success('Invoice PDF berhasil dibuat dan diunduh.');
    } catch {
      notify.error('Gagal membuat Invoice PDF.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadPng = async (tx: Transaction, idx: number) => {
    setDownloadingPngId(tx.id);
    try {
      const fileName = await generateSalesInvoicePNG(tx, data, idx + 1);
      notify.success(`Invoice PNG (${fileName}) berhasil diunduh!`);
    } catch {
      notify.error('Gagal membuat gambar Invoice PNG.');
    } finally {
      setDownloadingPngId(null);
    }
  };

  // Download Handlers — Official Invoice
  const handleDownloadConsolidatedPdf = async (inv: ConsolidatedInvoice) => {
    setDownloadingId(inv.id);
    try {
      await generateConsolidatedInvoicePDF(
        inv,
        data,
        invoiceTemplate,
        documentTemplate,
        paymentQris
      );
      notify.success(`Invoice PDF (${inv.invoiceNumber}) berhasil diunduh.`);
    } catch {
      notify.error('Gagal membuat PDF Invoice.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadConsolidatedPng = async (inv: ConsolidatedInvoice) => {
    setDownloadingPngId(inv.id);
    try {
      const fileName = await generateConsolidatedInvoicePNG(
        inv,
        data,
        invoiceTemplate,
        documentTemplate,
        paymentQris
      );
      notify.success(`Invoice PNG (${fileName}) berhasil diunduh!`);
    } catch {
      notify.error('Gagal membuat PNG Invoice.');
    } finally {
      setDownloadingPngId(null);
    }
  };

  const openConsolidatedDetailPrint = (inv: ConsolidatedInvoice) => {
    const st = resolveInvoiceSettlement(inv);
    const meta = getInvoiceStatusMeta(st);
    const phone = resolveInvoiceCustomerPhone(inv);
    const dueInfo = evaluateInvoiceDueStatus(inv.dueDate, st);
    const dueDisplay = inv.dueDate
      ? invoiceTemplate.showDueDateWarningBadge &&
        (dueInfo.state === 'overdue' || dueInfo.state === 'due_soon')
        ? `${formatDateID(inv.dueDate)} (${dueInfo.label})`
        : formatDateID(inv.dueDate)
      : '-';
    const paymentInfo = invoiceTemplate.paymentInfoText.trim() || data.settings.bankAccount;
    let printQrisBlock:
      | {
          payload: string;
          amount: number;
          merchantName: string;
          bankLabel: string;
          status: 'UNPAID' | 'LUNAS';
        }
      | undefined;

    if (st === 'LUNAS') {
      printQrisBlock = {
        payload: '',
        amount: 0,
        merchantName: paymentQris.merchantName || data.tenant.farmName,
        bankLabel: paymentQris.bankLabel || DEFAULT_QRIS_BANK_LABEL,
        status: 'LUNAS',
      };
    } else if (inv.remainingAmount > 0 && paymentQris.isActive && paymentQris.rawQrisString) {
      try {
        printQrisBlock = {
          payload: convertStaticToDynamicQRIS(paymentQris.rawQrisString, inv.remainingAmount),
          amount: inv.remainingAmount,
          merchantName: paymentQris.merchantName || data.tenant.farmName,
          bankLabel: paymentQris.bankLabel || DEFAULT_QRIS_BANK_LABEL,
          status: 'UNPAID',
        };
      } catch {
        printQrisBlock = undefined;
      }
    }

    openPrintPreview({
      title: invoiceTemplate.invoiceTitle || 'INVOICE PENJUALAN',
      subtitle: `${inv.invoiceNumber} · ${inv.customerName}`,
      periodLabel: `Periode: ${formatPeriodLabel(inv.dateFrom, inv.dateTo)}`,
      mode: 'detail',
      paperSize: invoiceTemplate.pdfPaperSize || 'A4',
      orientation: invoiceTemplate.pdfOrientation || 'portrait',
      statusStamp: invoiceTemplate.showPaymentStatusBadge
        ? { label: meta.label, tone: meta.tone }
        : undefined,
      detailFields: [
        { label: 'Nomor Invoice', value: inv.invoiceNumber, mono: true },
        { label: 'Tanggal Terbit', value: formatDateID(inv.issueDate || inv.dateTo) },
        ...(invoiceTemplate.showDueDate
          ? [{ label: 'Tanggal Jatuh Tempo', value: dueDisplay }]
          : []),
        {
          label: invoiceTemplate.billToLabel || 'Tagihan Kepada',
          value: phone ? `${inv.customerName} (${phone})` : inv.customerName,
        },
        ...(invoiceTemplate.showSellerName
          ? [{ label: 'Penjual / Petugas', value: inv.sellerNames.join(', ') || '-' }]
          : []),
        { label: 'Status Invoice', value: `${meta.label} (${inv.paymentStatus})` },
        { label: 'Metode Pembayaran', value: inv.paymentMethod },
      ],
      columns: [
        { key: 'date', label: 'Tanggal' },
        { key: 'item', label: 'Produk / Deskripsi' },
        { key: 'qty', label: 'Qty', align: 'right', numeric: true },
        { key: 'price', label: 'Harga/Unit', align: 'right', numeric: true },
        { key: 'subtotal', label: 'Subtotal', align: 'right', numeric: true },
      ],
      rows: inv.items.map((item) => {
        const cleanDesc = sanitizeInvoiceItemDescription(item.description);
        return {
          date: formatDateID(item.date),
          item: cleanDesc ? `${item.productName} — ${cleanDesc}` : item.productName || '-',
          qty: `${formatNumber(item.quantity, 1)} ${resolveUnitSymbol(allUnits, item.satuanId, item.unit || kgUnitSymbol)}`,
          price: formatIDR(item.unitPrice),
          subtotal: formatIDR(item.subtotal),
        };
      }),
      totals: [
        { label: 'Total Tagihan', value: formatIDR(inv.totalAmount) },
        { label: 'Sudah Dibayarkan', value: formatIDR(inv.paidAmount), emphasis: 'positive' },
        {
          label: 'Sisa Tagihan',
          value: formatIDR(inv.remainingAmount),
          emphasis: inv.remainingAmount > 0 ? 'accent' : 'positive',
        },
      ],
      qrisBlock: printQrisBlock,
      notes: [
        invoiceTemplate.showPaymentInfo && paymentInfo ? `Transfer ke: ${paymentInfo}` : '',
        inv.notes || '',
        invoiceTemplate.termsAndConditions.trim()
          ? `Syarat & Ketentuan: ${invoiceTemplate.termsAndConditions.trim()}`
          : '',
        invoiceTemplate.footerNote || 'Terima kasih atas kepercayaan Anda.',
      ]
        .filter(Boolean)
        .join('\n'),
      signatures: invoiceTemplate.showSignature
        ? {
            leftTitle: invoiceTemplate.signatureLabelLeft || 'Penerima',
            leftName: inv.customerName,
            rightTitle: invoiceTemplate.signatureLabelRight || 'Hormat Kami,',
            rightName: documentTemplate.companyName || data.tenant.farmName || userName,
          }
        : undefined,
    });
  };

  const openSingleSaleDetailPrint = (tx: Transaction, invNum: string) => {
    const sellerLabel = resolveSellerName(allSellers, tx.penjualId || tx.sellerId, tx.sellerName || '');
    const remaining = Math.max(0, tx.total - tx.paidAmount);
    openPrintPreview({
      title: 'INVOICE PENJUALAN',
      subtitle: `${invNum} · ${tx.counterparty}`,
      periodLabel: `Tanggal: ${formatDateID(tx.date)}`,
      mode: 'detail',
      paperSize: 'A5',
      orientation: 'portrait',
      detailFields: [
        { label: 'Nomor Invoice', value: invNum, mono: true },
        { label: 'No. Transaksi', value: tx.txNumber, mono: true },
        { label: 'Pelanggan', value: tx.counterparty },
        { label: 'Penjual / Sales', value: sellerLabel || '-' },
        { label: 'Saluran Penjualan', value: tx.salesChannel || tx.category },
        {
          label: 'Status / Metode',
          value: `${getPaymentStatusMeta({
            paymentStatus: tx.paymentStatus,
            status: tx.status,
            invoiceStatus: tx.invoiceStatus,
            totalAmount: tx.total,
            paidAmount: tx.paidAmount,
          }).label} · ${tx.paymentMethod}`,
        },
      ],
      columns: [
        { key: 'item', label: 'Produk / Keterangan' },
        { key: 'qty', label: 'Qty', align: 'right', numeric: true },
        { key: 'price', label: 'Harga/Unit', align: 'right', numeric: true },
        { key: 'total', label: 'Subtotal', align: 'right', numeric: true },
      ],
      rows: [
        {
          item: `${tx.productName}${tx.description ? ` — ${tx.description}` : ''}`,
          qty: `${formatNumber(tx.quantity, 1)} ${tx.unit}`,
          price: formatIDR(tx.unitPrice),
          total: formatIDR(tx.total),
        },
      ],
      totals: [
        { label: 'Total Tagihan', value: formatIDR(tx.total) },
        { label: 'Dibayar', value: formatIDR(tx.paidAmount), emphasis: 'positive' },
        {
          label: 'Sisa Tagihan',
          value: formatIDR(remaining),
          emphasis: remaining > 0 ? 'accent' : 'positive',
        },
      ],
      notes: tx.notes || 'Bukti transaksi penjualan resmi FARMO HUB.',
      signatures: {
        leftTitle: 'Penjual / Kasir',
        leftName: sellerLabel || userName,
        rightTitle: 'Pembeli',
        rightName: tx.counterparty,
      },
    });
  };

  // Status & Payment Sync Modal Handlers (PIUTANG ↔ UTANG ↔ LUNAS)
  const openPaymentModal = (inv: ConsolidatedInvoice) => {
    const currentStatus = resolveInvoiceSettlement(inv);
    setPaymentModalInv(inv);
    // Default quick target: if unpaid (PIUTANG/UTANG) default to LUNAS so 1-click settles it; if already LUNAS keep LUNAS so user consciously picks PIUTANG/UTANG
    const nextDefault: InvoiceSettlementStatus = currentStatus === 'LUNAS' ? 'LUNAS' : 'LUNAS';
    setTargetSettlementStatus(nextDefault);
    setPaidAmountInput(String(nextDefault === 'LUNAS' ? inv.totalAmount : inv.paidAmount));
    setPayMethod(inv.paymentMethod || paymentMethods[0]?.name || 'Transfer');
  };

  const handleSelectTargetStatus = (nextStatus: InvoiceSettlementStatus) => {
    if (!paymentModalInv) return;
    setTargetSettlementStatus(nextStatus);
    if (nextStatus === 'LUNAS') {
      setPaidAmountInput(String(paymentModalInv.totalAmount));
    } else {
      // If currently settled at full total, default to 0 so user can set unpaid or partial DP
      const currentPaid = paymentModalInv.paidAmount;
      const suggested =
        currentPaid >= paymentModalInv.totalAmount ? 0 : Math.max(0, currentPaid);
      setPaidAmountInput(String(suggested));
    }
  };

  const handleConfirmInvoicePayment = async () => {
    if (savingPayment || !paymentModalInv || !onUpdateConsolidatedInvoicePayment) return;
    const inv = paymentModalInv;
    const nowIso = new Date().toISOString();

    let nextTotalPaid = inv.totalAmount;
    if (targetSettlementStatus !== 'LUNAS') {
      const parsed = Math.max(
        0,
        applyRounding(
          parseLocalizedDecimal(paidAmountInput, 0),
          numberFormat.currencyDecimals,
          numberFormat.roundingMode
        )
      );
      if (inv.totalAmount > 0 && parsed >= inv.totalAmount) {
        notify.error('Nominal sudah mencapai total penuh. Pilih status LUNAS untuk melunasi penuh.');
        return;
      }
      nextTotalPaid = Math.min(inv.totalAmount, parsed);
    }

    const nextRemaining = Math.max(0, inv.totalAmount - nextTotalPaid);
    const nextPaidAt = targetSettlementStatus === 'LUNAS' ? inv.paidAt || nowIso : '';

    const settledMaster = findSettledPaymentStatusMaster(paymentStatuses);
    const partialMaster = paymentStatuses.find(
      (s) => classifyPaymentStatus(s.name, s.id, masterIndex) === 'partial'
    );
    const utangMaster = paymentStatuses.find((s) => {
      const n = s.name.toLowerCase();
      return n.includes('utang') || n.includes('hutang');
    });
    const unpaidMaster = paymentStatuses.find(
      (s) =>
        classifyPaymentStatus(s.name, s.id, masterIndex) === 'unpaid' &&
        !s.name.toLowerCase().includes('utang') &&
        !s.name.toLowerCase().includes('hutang')
    );
    const methodMaster = paymentMethods.find(
      (m) => m.name.toLowerCase() === payMethod.toLowerCase()
    );

    const nextInvoicePaymentStatus =
      targetSettlementStatus === 'LUNAS'
        ? 'LUNAS'
        : targetSettlementStatus === 'UTANG'
          ? nextTotalPaid > 0
            ? partialMaster?.name || 'Sebagian'
            : utangMaster?.name || 'Utang'
          : nextTotalPaid > 0
            ? partialMaster?.name || 'Sebagian'
            : unpaidMaster?.name || 'Belum Lunas';

    // Distribute total paid amount chronologically across ALL linked source transactions (supports Auto-Merged items)
    const linkedTxMap = new Map(data.transactions.map((t) => [t.id, t]));
    const allSourceIds = getInvoiceAllSourceTransactionIds(inv);
    const orderedSourceTxs = allSourceIds
      .map((id) => linkedTxMap.get(id))
      .filter((t): t is Transaction => Boolean(t))
      .sort((a, b) => a.date.localeCompare(b.date) || a.txNumber.localeCompare(b.txNumber));

    let pool = nextTotalPaid;
    const txAllocMap = new Map<string, { paid: number; status: string }>();
    const updatedTransactions: Array<{
      id: string;
      paidAmount: number;
      paymentStatus: Transaction['paymentStatus'];
      paymentStatusId?: string;
      paymentMethod: Transaction['paymentMethod'];
      paymentMethodId?: string;
      invoiceStatus?: InvoiceSettlementStatus;
      paidAt?: string;
    }> = [];

    for (const sourceTx of orderedSourceTxs) {
      const txTotal = sourceTx.total;
      const alloc =
        targetSettlementStatus === 'LUNAS'
          ? txTotal
          : Math.min(txTotal, Math.max(0, pool));
      pool = Math.max(0, pool - alloc);

      let txStatus: string;
      let txStatusId: string | undefined;

      if (targetSettlementStatus === 'LUNAS') {
        txStatus = 'LUNAS';
        txStatusId = settledMaster?.id;
      } else if (targetSettlementStatus === 'UTANG') {
        if (alloc >= txTotal && txTotal > 0) {
          txStatus = 'LUNAS';
          txStatusId = settledMaster?.id;
        } else if (alloc > 0) {
          txStatus = partialMaster?.name || 'Sebagian';
          txStatusId = partialMaster?.id;
        } else {
          txStatus = utangMaster?.name || 'Utang';
          txStatusId = utangMaster?.id;
        }
      } else {
        if (alloc >= txTotal && txTotal > 0) {
          txStatus = 'LUNAS';
          txStatusId = settledMaster?.id;
        } else if (alloc > 0) {
          txStatus = partialMaster?.name || 'Sebagian';
          txStatusId = partialMaster?.id;
        } else {
          txStatus = unpaidMaster?.name || 'Belum Lunas';
          txStatusId = unpaidMaster?.id;
        }
      }

      txAllocMap.set(sourceTx.id, { paid: alloc, status: txStatus });
      updatedTransactions.push({
        id: sourceTx.id,
        paidAmount: alloc,
        paymentStatus: txStatus,
        paymentStatusId: txStatusId || sourceTx.paymentStatusId,
        paymentMethod: methodMaster?.name || payMethod,
        paymentMethodId: methodMaster?.id || sourceTx.paymentMethodId,
        invoiceStatus: targetSettlementStatus,
        paidAt: targetSettlementStatus === 'LUNAS' ? nextPaidAt : '',
      });
    }

    const updatedItems = [...inv.items]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((line) => {
        const lineIds =
          Array.isArray(line.sourceTransactionIds) && line.sourceTransactionIds.length > 0
            ? line.sourceTransactionIds
            : line.txId
              ? [line.txId]
              : [];
        const matchedAllocs = lineIds
          .map((id) => txAllocMap.get(id))
          .filter((a): a is { paid: number; status: string } => Boolean(a));
        const linePaid =
          matchedAllocs.length > 0
            ? matchedAllocs.reduce((sum, a) => sum + a.paid, 0)
            : targetSettlementStatus === 'LUNAS'
              ? line.subtotal
              : Math.min(line.subtotal, line.paidAmount);
        const lineStatus =
          targetSettlementStatus === 'LUNAS' || (linePaid >= line.subtotal && line.subtotal > 0)
            ? settledMaster?.name || 'Lunas'
            : linePaid > 0
              ? partialMaster?.name || 'Sebagian'
              : targetSettlementStatus === 'UTANG'
                ? utangMaster?.name || 'Utang'
                : unpaidMaster?.name || 'Belum Lunas';

        return {
          ...line,
          paidAmount: linePaid,
          paymentStatus: lineStatus,
        };
      });

    const updatedInvoice: ConsolidatedInvoice = {
      ...inv,
      paidAmount: nextTotalPaid,
      remainingAmount: nextRemaining,
      paymentStatus: nextInvoicePaymentStatus,
      settlementStatus: targetSettlementStatus,
      paymentMethod: methodMaster?.name || payMethod,
      paidAt: nextPaidAt,
      items: updatedItems,
      updatedAt: nowIso,
    };

    setSavingPayment(true);
    try {
      const paymentDelta = Math.max(0, nextTotalPaid - inv.paidAmount);
      if (paymentDelta > 0 && onIssueReceiptAndSyncInvoice) {
        const todayIso = getTodayWIB();
        const nextRecNum = generateNextReceiptNumber(
          data.receipts || [],
          todayIso,
          documentTemplate.companyName || data.tenant.farmName
        );
        const recType =
          targetSettlementStatus === 'LUNAS'
            ? 'PELUNASAN'
            : inv.paidAmount === 0
              ? 'DP'
              : 'SEBAGIAN';
        const autoReceipt: ReceiptDoc = {
          id: `kwt-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
          receiptNumber: nextRecNum.receiptNumber,
          sequenceNumber: nextRecNum.sequenceNumber,
          periodKey: nextRecNum.periodKey,
          invoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          pelangganId: inv.pelangganId || '',
          customerName: inv.customerName,
          penjualId: inv.penjualIds?.[0] || '',
          sellerName: inv.sellerNames?.[0] || '',
          paymentDate: todayIso,
          amountPaid: paymentDelta,
          amountInWords: toTerbilangRupiah(paymentDelta),
          paymentMethodId: methodMaster?.id || '',
          paymentMethodName: methodMaster?.name || payMethod,
          paymentType: recType,
          description:
            recType === 'PELUNASAN'
              ? `Pelunasan Invoice ${inv.invoiceNumber} (${inv.customerName})`
              : recType === 'DP'
                ? `Uang Muka (DP) Invoice ${inv.invoiceNumber} (${inv.customerName})`
                : `Pembayaran Sebagian Invoice ${inv.invoiceNumber} (${inv.customerName})`,
          createdBy: userUid || 'system',
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        await onIssueReceiptAndSyncInvoice(autoReceipt, updatedInvoice, updatedTransactions);
      } else {
        await onUpdateConsolidatedInvoicePayment(updatedInvoice, updatedTransactions);
      }
      setPaymentModalInv(null);
      if (previewConsolidated?.id === updatedInvoice.id) {
        setPreviewConsolidated(updatedInvoice);
      }
    } catch (err) {
      console.error('[SalesInvoicePage] Gagal menyinkronkan status invoice:', err);
    } finally {
      setSavingPayment(false);
    }
  };

  const openActionPopup = (e: React.MouseEvent<HTMLButtonElement>, inv: ConsolidatedInvoice) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 232;
    const menuHeight = role === 'management' ? 310 : role === 'pengelola' ? 270 : 195;
    const openUpward = window.innerHeight - rect.bottom < menuHeight + 16 && rect.top > menuHeight;
    const top = openUpward ? Math.max(12, rect.top - menuHeight - 6) : rect.bottom + 6;
    const left = Math.max(12, Math.min(window.innerWidth - menuWidth - 12, rect.right - menuWidth));
    setActionMenuState({
      inv,
      top,
      left,
      origin: openUpward ? 'bottom right' : 'top right',
    });
  };

  const handleConfirmDeleteInvoice = async () => {
    if (!deleteTargetInv || !onDeleteConsolidatedInvoice) return;
    setDeletingInv(true);
    try {
      const allLinked = getInvoiceAllSourceTransactionIds(deleteTargetInv);
      await onDeleteConsolidatedInvoice(deleteTargetInv.id, allLinked);
      if (previewConsolidated?.id === deleteTargetInv.id) {
        setPreviewConsolidated(null);
      }
      setDeleteTargetInv(null);
    } finally {
      setDeletingInv(false);
    }
  };

  const renderStatusPill = (
    tx: Pick<Transaction, 'paymentStatus' | 'status' | 'invoiceStatus' | 'total' | 'paidAmount'>
  ) => {
    const meta = getPaymentStatusMeta({
      paymentStatus: tx.paymentStatus,
      status: tx.status,
      invoiceStatus: tx.invoiceStatus,
      totalAmount: tx.total,
      paidAmount: tx.paidAmount,
    });
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${meta.badgeClass}`}
      >
        <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
        {meta.label}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Action Strip: Consolidated Invoice Builder CTA */}
      {role !== 'investor' && onCreateConsolidatedInvoice && (
        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-[#0B5D2A]/25 text-[#0B5D2A] dark:text-[#86EFAC] flex items-center justify-center shrink-0">
              <FileStack className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[#111C15] dark:text-white">
                Terbitkan &amp; Cetak Invoice Penjualan (Per Pelanggan &amp; Rentang Waktu)
              </div>
              <div className="text-xs text-[#627569] dark:text-[#96B09F]">
                {consolidatedInvoices.length} invoice diterbitkan · {unbilledCount} transaksi PJL siap ditagih · Sinkron otomatis Piutang / Utang / Lunas
              </div>
            </div>
          </div>

          <RippleButton
            type="button"
            onClick={() => setBuilderOpen(true)}
            className="px-4 py-2.5 text-sm shrink-0"
          >
            <Plus className="w-4 h-4" />
            Terbitkan / Cetak Invoice Baru
          </RippleButton>
        </div>
      )}

      {/* Separated Revenue KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() =>
            setKpiModal({
              title: 'Omzet Tiramo (Langsung)',
              icon: Banknote,
              periodBadge: 'Semua Invoice',
              heroValue: formatIDR(metrics.omzetTiramo),
              heroTone: 'green',
              statusLine: 'Penjualan langsung Bandar, Ecer & Resto/Kafe',
              breakdown: [
                { label: 'Omzet Tiramo (Langsung)', sign: '+', value: formatIDR(metrics.omzetTiramo), tone: 'green' },
                { label: 'Omzet Titip Jual (Dipisah)', sign: '', value: formatIDR(metrics.omzetTitip) },
                { label: 'Total Omzet Langsung', sign: '=', value: formatIDR(metrics.omzetTiramo), emphasis: true, tone: 'green' },
              ],
              records: salesTx
                .filter((t) => t.total > 0 && !t.salesChannel.toLowerCase().includes('titip'))
                .map((t) => ({
                  id: t.id,
                  date: formatDateID(t.date),
                  code: t.invoiceNumber || t.txNumber,
                  description: `${t.counterparty || 'Umum'} · ${t.salesChannel}`,
                  nominal: formatIDR(t.total),
                  nominalTone: 'green',
                  rawAmount: t.total,
                })),
              relatedRoute: '/akuntansi/daftar-transaksi',
              relatedLabel: 'Lihat Daftar Transaksi',
              exportFileName: 'FamoHUB_Omzet_Tiramo_Langsung',
            })
          }
          className="group text-left bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption text-[#54675B] dark:text-[#96B09F]">Omzet Tiramo (Langsung)</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="type-kpi-value text-[#0B5D2A] dark:text-[#86EFAC] mt-1">
            {formatIDR(metrics.omzetTiramo)}
          </div>
          <div className="type-caption text-[#6B7E72] dark:text-[#96B09F] mt-1">Bandar, Ecer &amp; Resto/Kafe</div>
        </button>

        <button
          type="button"
          onClick={() =>
            setKpiModal({
              title: 'Omzet Titip Jual',
              icon: Receipt,
              periodBadge: 'Semua Invoice',
              heroValue: formatIDR(metrics.omzetTitip),
              heroTone: 'green',
              statusLine: 'Penjualan konsinyasi minimarket & mitra',
              breakdown: [
                { label: 'Total Penjualan Konsinyasi / Titip Jual', sign: '=', value: formatIDR(metrics.omzetTitip), emphasis: true, tone: 'green' },
              ],
              records: salesTx
                .filter((t) => t.salesChannel.toLowerCase().includes('titip') || t.category.toLowerCase().includes('titip'))
                .map((t) => ({
                  id: t.id,
                  date: formatDateID(t.date),
                  code: t.invoiceNumber || t.txNumber,
                  description: `${t.counterparty || 'Mitra Konsinyasi'} · ${formatNumber(t.quantity, 1)} ${t.unit || kgUnitSymbol}`,
                  nominal: formatIDR(t.total),
                  nominalTone: 'green',
                  rawAmount: t.total,
                })),
              relatedRoute: '/akuntansi/daftar-transaksi',
              relatedLabel: 'Lihat Daftar Transaksi',
              exportFileName: 'FamoHUB_Omzet_Titip_Jual',
            })
          }
          className="group text-left bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption text-[#54675B] dark:text-[#96B09F]">Omzet Titip Jual</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="type-kpi-value text-[#15803D] dark:text-[#86EFAC] mt-1">
            {formatIDR(metrics.omzetTitip)}
          </div>
          <div className="type-caption text-[#6B7E72] dark:text-[#96B09F] mt-1">Konsinyasi minimarket &amp; mitra</div>
        </button>

        <button
          type="button"
          onClick={() =>
            setKpiModal({
              title: 'Volume Terjual & Sampel Gratis',
              icon: Sprout,
              periodBadge: 'Semua Invoice',
              heroValue: `${formatNumber(metrics.kgTerjual, 1)} ${kgUnitSymbol}`,
              heroTone: 'neutral',
              statusLine: `Gratis / Sampel: ${formatNumber(metrics.kgGratis, 1)} ${kgUnitSymbol} · Rata-rata ${formatIDR(metrics.avgPrice)}/${kgUnitSymbol}`,
              breakdown: [
                { label: 'Volume Terjual Berbayar', sign: '+', value: `${formatNumber(metrics.kgTerjual, 1)} ${kgUnitSymbol}`, tone: 'green' },
                { label: 'Volume Gratis / Sampel', sign: '+', value: `${formatNumber(metrics.kgGratis, 1)} ${kgUnitSymbol}` },
                { label: 'Total Distribusi Keluar', sign: '=', value: `${formatNumber(metrics.kgTerjual + metrics.kgGratis, 1)} ${kgUnitSymbol}`, emphasis: true },
              ],
              records: salesTx.map((t) => ({
                id: t.id,
                date: formatDateID(t.date),
                code: t.invoiceNumber || t.txNumber,
                description: `${t.counterparty || 'Umum'} · ${t.salesChannel}`,
                nominal: `${formatNumber(t.quantity, 1)} ${t.unit || kgUnitSymbol}`,
                nominalTone: t.total > 0 ? 'green' : 'neutral',
                rawAmount: t.quantity,
              })),
              relatedRoute: '/statistik/penjualan',
              relatedLabel: 'Buka Analisis Penjualan',
              exportFileName: 'FamoHUB_Volume_Terjual',
            })
          }
          className="group text-left bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption text-[#54675B] dark:text-[#96B09F]">Volume Terjual · Gratis</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="type-kpi-value text-[#111C15] dark:text-white mt-1">
            {formatNumber(metrics.kgTerjual, 1)} {kgUnitSymbol}
          </div>
          <div className="type-caption text-[#6B7E72] dark:text-[#96B09F] mt-1">
            Gratis / Sampel: {formatNumber(metrics.kgGratis, 1)} {kgUnitSymbol} · Rata-rata{' '}
            {formatIDR(metrics.avgPrice)}/{kgUnitSymbol}
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setKpiModal({
              title: 'Piutang Penjualan',
              icon: Wallet,
              periodBadge: 'Semua Invoice',
              heroValue: formatIDR(metrics.piutang),
              heroTone: 'amber',
              inverseTrend: true,
              statusLine: 'Total tagihan tempo pelanggan yang menunggu pelunasan',
              breakdown: [
                { label: 'Total Nilai Penjualan', sign: '+', value: formatIDR(metrics.omzetTiramo + metrics.omzetTitip) },
                { label: 'Sudah Diterima (Lunas/DP)', sign: '−', value: formatIDR(Math.max(0, metrics.omzetTiramo + metrics.omzetTitip - metrics.piutang)), tone: 'green' },
                { label: 'Sisa Piutang Penjualan', sign: '=', value: formatIDR(metrics.piutang), emphasis: true, tone: 'amber' },
              ],
              records: salesTx
                .filter((t) => Math.max(0, t.total - t.paidAmount) > 0)
                .map((t) => ({
                  id: t.id,
                  date: formatDateID(t.date),
                  code: t.invoiceNumber || t.txNumber,
                  description: `${t.counterparty || 'Umum'} · Status ${t.paymentStatus}`,
                  nominal: formatIDR(Math.max(0, t.total - t.paidAmount)),
                  nominalTone: 'amber',
                  rawAmount: Math.max(0, t.total - t.paidAmount),
                })),
              relatedRoute: '/akuntansi/piutang',
              relatedLabel: 'Kelola Piutang & Pelunasan',
              exportFileName: 'FamoHUB_Piutang_Penjualan',
            })
          }
          className="group text-left bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption text-[#54675B] dark:text-[#96B09F]">Piutang Penjualan</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="type-kpi-value text-[#A86217] dark:text-[#F3B562] mt-1">
            {formatIDR(metrics.piutang)}
          </div>
          <div className="type-caption text-[#6B7E72] dark:text-[#96B09F] mt-1">Menunggu pelunasan tempo</div>
        </button>
      </div>

      {/* Consolidated Invoices List */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E2E8E5] dark:border-[#1E3328] space-y-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
            <div>
              <h3 className="text-sm font-bold text-[#111C15] dark:text-white">
                Daftar Invoice Resmi ({consolidatedInvoices.length})
              </h3>
              <p className="text-[11px] text-[#627569] dark:text-[#96B09F]">
                Status PIUTANG / UTANG / LUNAS tersinkronisasi 2 arah dengan Daftar Transaksi, Akuntansi &amp; Dashboard KPI
              </p>
            </div>
          </div>

          <CompactFilterToolbar
            search={invoiceSearch}
            onSearchChange={setInvoiceSearch}
            searchPlaceholder="Cari no. invoice, pelanggan, penjual, atau status..."
            sortOptions={CONSOLIDATED_COMPACT_SORT_OPTIONS}
            sortValue={invoiceSortPreset}
            defaultSortValue="issueDate_desc"
            onSortChange={setInvoiceSortPreset}
            filters={invoiceFilterFields}
            values={{
              customer: invoiceCustomerFilter,
              seller: invoiceSellerFilter,
              status: invoiceStatusFilter,
              method: invoiceMethodFilter,
            }}
            onApplyAll={({ values: next, dateFrom, dateTo }) => {
              setInvoiceCustomerFilter(next.customer || 'ALL');
              setInvoiceSellerFilter(next.seller || 'ALL');
              setInvoiceStatusFilter((next.status as 'ALL' | InvoiceSettlementStatus) || 'ALL');
              setInvoiceMethodFilter(next.method || 'ALL');
              setInvoiceDateFrom(dateFrom);
              setInvoiceDateTo(dateTo);
            }}
            onResetFilters={resetInvoiceFilters}
            showDateRange
            dateFrom={invoiceDateFrom}
            dateTo={invoiceDateTo}
            onDateRangeChange={({ dateFrom, dateTo }) => {
              setInvoiceDateFrom(dateFrom);
              setInvoiceDateTo(dateTo);
            }}
            resultCount={filteredConsolidated.length}
            totalCount={consolidatedInvoices.length}
            countLabel="invoice"
            rightSlot={
              <ExcelToolbarMenu
                allowImport={false}
                filteredCount={filteredConsolidated.length}
                totalCount={consolidatedInvoices.length}
                onExportFiltered={() =>
                  exportDatasetToExcel(
                    'Invoice_Resmi',
                    'Invoice_Resmi',
                    filteredConsolidated.map((inv) => {
                      const st = resolveInvoiceSettlement(inv);
                      const due = evaluateInvoiceDueStatus(inv.dueDate, st);
                      return {
                        No_Invoice: inv.invoiceNumber,
                        Tanggal_Terbit: inv.issueDate || inv.dateTo,
                        Tanggal_Jatuh_Tempo: inv.dueDate || '-',
                        Status_Jatuh_Tempo: due.label,
                        Periode_Dari: inv.dateFrom,
                        Periode_Sampai: inv.dateTo,
                        Pelanggan: inv.customerName,
                        Kontak_WA: resolveInvoiceCustomerPhone(inv),
                        Penjual: inv.sellerNames.join(', '),
                        Baris_Item: inv.items.length,
                        Jumlah_Transaksi: getInvoiceAllSourceTransactionIds(inv).length,
                        Total_Tagihan: inv.totalAmount,
                        Sudah_Dibayar: inv.paidAmount,
                        Sisa_Tagihan: inv.remainingAmount,
                        Status_Invoice: st,
                        Status_Pembayaran: getPaymentStatusMeta({
                          paymentStatus: inv.paymentStatus,
                          invoiceStatus: st,
                          totalAmount: inv.totalAmount,
                          paidAmount: inv.paidAmount,
                        }).label,
                        Metode_Bayar: inv.paymentMethod,
                        Catatan: inv.notes || '',
                      };
                    })
                  )
                }
                onPrint={() => {
                  const totTagihan = filteredConsolidated.reduce((s, i) => s + i.totalAmount, 0);
                  const totSisa = filteredConsolidated.reduce((s, i) => s + i.remainingAmount, 0);
                  openPrintPreview({
                    title: 'Laporan Daftar Invoice Penjualan',
                    subtitle:
                      invoiceStatusFilter === 'ALL'
                        ? 'Rekapitulasi seluruh invoice per pelanggan dan rentang periode'
                        : `Filter Status Invoice: ${invoiceStatusFilter}`,
                    periodLabel: `${filteredConsolidated.length} Invoice`,
                    mode: 'table',
                    paperSize: 'A4',
                    orientation: 'landscape',
                    summaryCards: [
                      { label: 'Jumlah Invoice', value: `${filteredConsolidated.length} Dokumen` },
                      { label: 'Total Tagihan', value: formatIDR(totTagihan), emphasis: 'positive' },
                      {
                        label: 'Total Sisa Tagihan',
                        value: formatIDR(totSisa),
                        emphasis: totSisa > 0 ? 'accent' : 'positive',
                      },
                    ],
                    columns: [
                      { key: 'inv', label: 'No. Invoice' },
                      { key: 'date', label: 'Terbit' },
                      { key: 'customer', label: 'Pelanggan' },
                      { key: 'period', label: 'Periode' },
                      { key: 'total', label: 'Total', align: 'right', numeric: true },
                      { key: 'rem', label: 'Sisa', align: 'right', numeric: true },
                      { key: 'status', label: 'Status' },
                    ],
                    rows: filteredConsolidated.map((inv) => ({
                      inv: inv.invoiceNumber,
                      date: formatDateID(inv.issueDate || inv.dateTo),
                      customer: inv.customerName,
                      period: formatPeriodLabel(inv.dateFrom, inv.dateTo),
                      total: formatIDR(inv.totalAmount),
                      rem: formatIDR(inv.remainingAmount),
                      status: resolveInvoiceSettlement(inv),
                    })),
                    totals: [
                      { label: 'Total Nilai Invoice', value: formatIDR(totTagihan), emphasis: 'positive' },
                      { label: 'Total Sisa Belum Lunas', value: formatIDR(totSisa), emphasis: 'accent' },
                    ],
                  });
                }}
              />
            }
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] text-xs font-semibold text-[#54675B] dark:text-[#96B09F]">
              <tr>
                <th className="px-4 py-3">Nomor &amp; Terbit</th>
                <th className="px-4 py-3">Pelanggan &amp; Periode</th>
                <th className="px-4 py-3">Penjual · Item</th>
                <th className="px-4 py-3 text-right">Total Tagihan</th>
                <th className="px-4 py-3 text-right">Sisa Tagihan</th>
                <th className="px-4 py-3">Status Invoice</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
              {filteredConsolidated.map((inv) => {
                const st = resolveInvoiceSettlement(inv);
                const meta = getInvoiceStatusMeta(st);
                const dueInfo = evaluateInvoiceDueStatus(inv.dueDate, st);
                const customerPhone = resolveInvoiceCustomerPhone(inv);
                const isMenuOpen = actionMenuState?.inv.id === inv.id;

                return (
                  <tr
                    key={inv.id}
                    className="hover:bg-[#F9FBFA] dark:hover:bg-[#13261C] transition-colors"
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setPreviewConsolidated(inv)}
                        className="font-mono text-xs font-bold text-[#0B5D2A] dark:text-[#86EFAC] hover:underline text-left"
                      >
                        {inv.invoiceNumber}
                      </button>
                      <div className="text-[11px] text-[#627569] dark:text-[#96B09F] tabular-nums">
                        Terbit: {formatDateID(inv.issueDate || inv.dateTo)}
                      </div>
                      {inv.dueDate && (
                        <div className="text-[10.5px] text-[#54675B] dark:text-[#96B09F] inline-flex items-center gap-1 tabular-nums mt-0.5">
                          <CalendarClock className="w-3 h-3 text-[#D98A36]" />
                          Tempo: {formatDateID(inv.dueDate)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#111C15] dark:text-white">
                          {inv.customerName}
                        </span>
                        {resolveInvoiceCustomerInfo(inv).parameter && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#EDF3EF] dark:bg-[#15291E] text-[#0B5D2A] dark:text-[#86EFAC]">
                            {resolveInvoiceCustomerInfo(inv).parameter}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#627569] dark:text-[#96B09F] flex flex-wrap items-center gap-x-2">
                        <span>Periode: {formatPeriodLabel(inv.dateFrom, inv.dateTo)}</span>
                        {customerPhone && (
                          <span className="inline-flex items-center gap-0.5 text-[#0B5D2A] dark:text-[#86EFAC]">
                            <Phone className="w-2.5 h-2.5" />
                            {customerPhone}
                          </span>
                        )}
                      </div>
                      {resolveInvoiceCustomerInfo(inv).detail && (
                        <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F] truncate max-w-[260px] mt-0.5">
                          {resolveInvoiceCustomerInfo(inv).detail}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium text-[#111C15] dark:text-[#D1E3D8]">
                        {inv.items.length} item
                      </div>
                      <div className="text-[11px] text-[#627569] dark:text-[#96B09F] truncate max-w-[200px]">
                        {inv.sellerNames.length > 0 ? inv.sellerNames.join(', ') : '—'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#111C15] dark:text-white whitespace-nowrap">
                      {formatIDR(inv.totalAmount)}
                      <div className="text-[10px] font-normal text-[#627569] dark:text-[#96B09F]">
                        Dibayar: {formatIDR(inv.paidAmount)}
                      </div>
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                        st === 'UTANG'
                          ? 'text-[#D92D20] dark:text-rose-400'
                          : inv.remainingAmount > 0
                            ? 'text-[#A86217] dark:text-[#F3B562]'
                            : 'text-[#0B5D2A] dark:text-[#86EFAC]'
                      }`}
                    >
                      {formatIDR(inv.remainingAmount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex flex-col items-start gap-1">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${meta.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.label}
                        </span>
                        {dueInfo.state === 'overdue' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-[#D92D20] border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60">
                            <CalendarClock className="w-2.5 h-2.5" />
                            {dueInfo.label}
                          </span>
                        )}
                        {dueInfo.state === 'due_soon' && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-[#A86217] border border-amber-200 dark:bg-amber-950/50 dark:text-[#F3B562] dark:border-amber-800/60">
                            <CalendarClock className="w-2.5 h-2.5" />
                            {dueInfo.label}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#627569] dark:text-[#96B09F] mt-0.5 pl-1">
                        {inv.paymentMethod}
                        {st === 'LUNAS' && inv.paidAt ? ` · Lunas ${formatDateID(inv.paidAt.slice(0, 10))}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewConsolidated(inv)}
                          className="p-1.5 rounded-lg text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20]"
                          title="Pratinjau Invoice"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {role !== 'investor' && onUpdateConsolidatedInvoicePayment && st !== 'LUNAS' && (
                          <RippleButton
                            type="button"
                            variant="secondary"
                            onClick={() => openPaymentModal(inv)}
                            title="Ubah Status / Catat Pelunasan"
                            className="px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D2A]" />
                            Pelunasan
                          </RippleButton>
                        )}
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.94 }}
                          transition={SPRING_TACTILE}
                          onClick={(e) => openActionPopup(e, inv)}
                          aria-label={`Menu aksi untuk ${inv.invoiceNumber}`}
                          aria-expanded={isMenuOpen}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            isMenuOpen
                              ? 'border-[#0B5D2A] bg-emerald-50 text-[#0B5D2A] dark:bg-[#0B5D2A]/25 dark:text-[#86EFAC]'
                              : 'border-[#E2E8E5] dark:border-[#1E3328] text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20]'
                          }`}
                          title="Aksi Invoice"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </motion.button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredConsolidated.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-4">
                    <FilterEmptyState
                      title="Tidak ada Invoice ditemukan"
                      description={
                        consolidatedInvoices.length === 0
                          ? 'Belum ada Invoice resmi. Klik "+ Terbitkan / Cetak Invoice Baru" untuk membuat invoice per pelanggan & rentang waktu.'
                          : 'Tidak ada Invoice yang cocok dengan filter atau pencarian Anda.'
                      }
                      onReset={consolidatedInvoices.length > 0 ? resetInvoiceFilters : undefined}
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Portal Action Popup (•••) for Consolidated Invoice Rows */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {actionMenuState && (
              <motion.div
                ref={actionMenuRef}
                initial={{ opacity: 0, scale: 0.94, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: -4 }}
                transition={{ duration: DURATION_UI, ease: EASE_IOS }}
                style={{
                  position: 'fixed',
                  top: actionMenuState.top,
                  left: actionMenuState.left,
                  transformOrigin: actionMenuState.origin,
                  zIndex: 80,
                }}
                className="w-[232px] rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] shadow-xl p-1.5 text-xs"
              >
                <div className="px-2.5 py-1.5 border-b border-[#EDF2EF] dark:border-[#1B2F24] mb-1">
                  <div className="font-mono font-bold text-[#0B5D2A] dark:text-[#86EFAC] truncate">
                    {actionMenuState.inv.invoiceNumber}
                  </div>
                  <div className="text-[10px] text-[#627569] dark:text-[#96B09F] truncate">
                    {actionMenuState.inv.customerName} · {resolveInvoiceSettlement(actionMenuState.inv)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenuState.inv;
                    setActionMenuState(null);
                    setPreviewConsolidated(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20] transition-colors"
                >
                  <Eye className="w-3.5 h-3.5 text-[#54675B]" />
                  <span>Pratinjau Invoice</span>
                </button>

                {role !== 'investor' && onUpdateConsolidatedInvoicePayment && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionMenuState.inv;
                      setActionMenuState(null);
                      openPaymentModal(target);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left font-semibold text-[#0B5D2A] dark:text-[#86EFAC] hover:bg-emerald-50 dark:hover:bg-[#0B5D2A]/25 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Ubah Status / Pelunasan</span>
                  </button>
                )}

                {role !== 'investor' && onOpenReceiptForInvoice && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = actionMenuState.inv.id;
                      setActionMenuState(null);
                      onOpenReceiptForInvoice(targetId);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left font-semibold text-[#0B5D2A] dark:text-[#86EFAC] hover:bg-emerald-50 dark:hover:bg-[#0B5D2A]/25 transition-colors"
                  >
                    <Receipt className="w-3.5 h-3.5" />
                    <span>+ Terbitkan Kwitansi</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenuState.inv;
                    setActionMenuState(null);
                    openConsolidatedDetailPrint(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20] transition-colors"
                >
                  <Printer className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  <span>Cetak / Print Resmi (A4)</span>
                </button>

                <button
                  type="button"
                  disabled={downloadingId === actionMenuState.inv.id}
                  onClick={() => {
                    const target = actionMenuState.inv;
                    setActionMenuState(null);
                    void handleDownloadConsolidatedPdf(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20] transition-colors disabled:opacity-50"
                >
                  <FileDown className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  <span>Download PDF</span>
                </button>

                <button
                  type="button"
                  disabled={downloadingPngId === actionMenuState.inv.id}
                  onClick={() => {
                    const target = actionMenuState.inv;
                    setActionMenuState(null);
                    void handleDownloadConsolidatedPng(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20] transition-colors disabled:opacity-50"
                >
                  <ImageDown className="w-3.5 h-3.5 text-[#D98A36]" />
                  <span>Download PNG (WA)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenuState.inv;
                    const status = resolveInvoiceSettlement(target);
                    const dueInfo = evaluateInvoiceDueStatus(target.dueDate, status);
                    const dueLabel = target.dueDate
                      ? dueInfo.state === 'overdue'
                        ? `${formatDateID(target.dueDate)} (${dueInfo.label})`
                        : formatDateID(target.dueDate)
                      : '-';
                    const phone = resolveInvoiceCustomerPhone(target);
                    const sourceCount = getInvoiceAllSourceTransactionIds(target).length;
                    const message = buildInvoiceReminderMessage({
                      settings: data.settings,
                      farmName: data.tenant.farmName || 'FARMO HUB',
                      customerName: target.customerName,
                      invoiceNumber: target.invoiceNumber,
                      period: formatPeriodLabel(target.dateFrom, target.dateTo),
                      dueDateLabel: dueLabel,
                      itemsSummary: `${target.items.length} baris item (${sourceCount} transaksi)`,
                      totalAmount: target.totalAmount,
                      paidAmount: target.paidAmount,
                      remainingAmount: target.remainingAmount,
                      statusLabel: status,
                    });
                    setActionMenuState(null);
                    setWaPreview({
                      title: 'Kirim Tagihan Invoice via WhatsApp',
                      subtitle: `${target.invoiceNumber} · ${target.customerName}`,
                      recipientName: target.customerName,
                      phone,
                      message,
                    });
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left font-semibold text-[#0B5D2A] dark:text-[#86EFAC] hover:bg-emerald-50 dark:hover:bg-[#0B5D2A]/25 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Kirim Tagihan via WA</span>
                </button>

                {role === 'management' && onDeleteConsolidatedInvoice && (
                  <>
                    <div className="my-1 border-t border-[#EDF2EF] dark:border-[#1B2F24]" />
                    <button
                      type="button"
                      onClick={() => {
                        const target = actionMenuState.inv;
                        setActionMenuState(null);
                        setDeleteTargetInv(target);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus Invoice</span>
                    </button>
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Individual Sales Transactions Table + PDF/PNG Generator */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E2E8E5] dark:border-[#1E3328]">
          <CompactFilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Cari nomor invoice, pelanggan, produk, atau penjual..."
            sortOptions={SALES_TX_COMPACT_SORT_OPTIONS}
            sortValue={txSortPreset}
            defaultSortValue="date_desc"
            onSortChange={setTxSortPreset}
            filters={salesTxFilterFields}
            values={{
              customer: txCustomerFilter,
              seller: txSellerFilter,
              channel: channelFilter,
              status: txStatusFilter,
              method: txMethodFilter,
            }}
            onApplyAll={({ values: next, dateFrom, dateTo }) => {
              setTxCustomerFilter(next.customer || 'ALL');
              setTxSellerFilter(next.seller || 'ALL');
              setChannelFilter(next.channel || 'ALL');
              setTxStatusFilter(next.status || 'ALL');
              setTxMethodFilter(next.method || 'ALL');
              setTxDateFrom(dateFrom);
              setTxDateTo(dateTo);
            }}
            onResetFilters={resetSalesTxFilters}
            showDateRange
            dateFrom={txDateFrom}
            dateTo={txDateTo}
            onDateRangeChange={({ dateFrom, dateTo }) => {
              setTxDateFrom(dateFrom);
              setTxDateTo(dateTo);
            }}
            resultCount={filtered.length}
            totalCount={salesTx.length}
            countLabel="transaksi"
            rightSlot={
              <ExcelToolbarMenu
                importSchema={salesImportSchema}
                allowImport={role !== 'investor'}
                filteredCount={filtered.length}
                totalCount={salesTx.length}
                onExportFiltered={() =>
                  exportDatasetToExcel(
                    'Penjualan_Terfilter',
                    'Penjualan',
                    filtered.map((t) => ({
                      Tanggal: t.date,
                      No_Invoice: t.invoiceNumber || t.txNumber,
                      No_Transaksi: t.txNumber,
                      Siklus: t.cycleId,
                      Pelanggan: t.counterparty,
                      Penjual: resolveSellerName(allSellers, t.penjualId || t.sellerId, t.sellerName || ''),
                      Saluran: t.salesChannel || t.category,
                      Produk: t.productName,
                      Qty: t.quantity,
                      Satuan: t.unit,
                      Harga_Satuan: t.unitPrice,
                      Total: t.total,
                      Dibayar: t.paidAmount,
                      Status: getPaymentStatusMeta({
                        paymentStatus: t.paymentStatus,
                        status: t.status,
                        invoiceStatus: t.invoiceStatus,
                        totalAmount: t.total,
                        paidAmount: t.paidAmount,
                      }).label,
                      Metode: t.paymentMethod,
                    }))
                  )
                }
                onExportAll={() =>
                  exportDatasetToExcel(
                    'Penjualan_Semua',
                    'Semua_Penjualan',
                    salesTx.map((t) => ({
                      Tanggal: t.date,
                      No_Invoice: t.invoiceNumber || t.txNumber,
                      No_Transaksi: t.txNumber,
                      Siklus: t.cycleId,
                      Pelanggan: t.counterparty,
                      Penjual: resolveSellerName(allSellers, t.penjualId || t.sellerId, t.sellerName || ''),
                      Saluran: t.salesChannel || t.category,
                      Produk: t.productName,
                      Qty: t.quantity,
                      Satuan: t.unit,
                      Harga_Satuan: t.unitPrice,
                      Total: t.total,
                      Dibayar: t.paidAmount,
                      Status: getPaymentStatusMeta({
                        paymentStatus: t.paymentStatus,
                        status: t.status,
                        invoiceStatus: t.invoiceStatus,
                        totalAmount: t.total,
                        paidAmount: t.paidAmount,
                      }).label,
                      Metode: t.paymentMethod,
                    }))
                  )
                }
                onPrint={() => {
                  const totalFilteredSales = filtered.reduce((s, t) => s + t.total, 0);
                  const totalFilteredKg = filtered.reduce((s, t) => s + t.quantity, 0);
                  openPrintPreview({
                    title: 'Laporan Penjualan & Invoice',
                    subtitle:
                      channelFilter === 'ALL'
                        ? 'Seluruh saluran penjualan (Bandar, Ecer, Resto, Titip Jual)'
                        : `Filter Saluran: ${channelFilter}`,
                    periodLabel: `${filtered.length} Transaksi Penjualan`,
                    mode: 'table',
                    paperSize: 'A4',
                    orientation: 'landscape',
                    summaryCards: [
                      { label: 'Total Omzet Terfilter', value: formatIDR(totalFilteredSales), emphasis: 'positive' },
                      { label: 'Total Volume', value: `${formatNumber(totalFilteredKg, 1)} ${kgUnitSymbol}` },
                      { label: 'Piutang Berjalan', value: formatIDR(metrics.piutang), emphasis: 'accent' },
                    ],
                    columns: [
                      { key: 'date', label: 'Tanggal' },
                      { key: 'inv', label: 'Invoice' },
                      { key: 'customer', label: 'Pelanggan' },
                      { key: 'seller', label: 'Penjual' },
                      { key: 'channel', label: 'Saluran' },
                      { key: 'qty', label: 'Qty', align: 'right', numeric: true },
                      { key: 'total', label: 'Total', align: 'right', numeric: true },
                      { key: 'status', label: 'Status' },
                    ],
                    rows: filtered.map((t, i) => ({
                      date: formatDateID(t.date),
                      inv: t.invoiceNumber || generateInvoiceNumber(i + 1, t.date, data.settings.invoicePrefix),
                      customer: t.counterparty,
                      seller: resolveSellerName(allSellers, t.penjualId || t.sellerId, t.sellerName || '') || '-',
                      channel: t.salesChannel || t.category,
                      qty: `${formatNumber(t.quantity, 1)} ${t.unit}`,
                      total: formatIDR(t.total),
                      status: getPaymentStatusMeta({
                        paymentStatus: t.paymentStatus,
                        status: t.status,
                        invoiceStatus: t.invoiceStatus,
                        totalAmount: t.total,
                        paidAmount: t.paidAmount,
                      }).label,
                    })),
                    totals: [
                      { label: 'Total Nilai Penjualan', value: formatIDR(totalFilteredSales), emphasis: 'positive' },
                    ],
                  });
                }}
              />
            }
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] text-xs font-semibold text-[#54675B] dark:text-[#96B09F]">
              <tr>
                <th className="px-4 py-3">Tanggal & Invoice</th>
                <th className="px-4 py-3">Pelanggan & Penjual</th>
                <th className="px-4 py-3">Saluran · Grup</th>
                <th className="px-4 py-3 text-right">Qty</th>
                <th className="px-4 py-3 text-right">Harga/Unit</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
              {filtered.map((tx, idx) => {
                const invNum =
                  tx.invoiceNumber ||
                  generateInvoiceNumber(idx + 1, tx.date, data.settings.invoicePrefix);
                const sellerLabel = resolveSellerName(
                  allSellers,
                  tx.penjualId || tx.sellerId,
                  tx.sellerName || ''
                );
                const linkedConsolidated = tx.invoiceId
                  ? consolidatedById.get(tx.invoiceId) || null
                  : null;

                return (
                  <tr
                    key={tx.id}
                    className="hover:bg-[#F9FBFA] dark:hover:bg-[#13261C] transition-colors"
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="font-medium text-[#111C15] dark:text-white">
                        {formatDateID(tx.date)}
                      </div>
                      <div className="text-[11px] font-mono text-[#0B5D2A] dark:text-[#86EFAC]">
                        {invNum}
                      </div>
                      {linkedConsolidated && (
                        <button
                          type="button"
                          onClick={() => setPreviewConsolidated(linkedConsolidated)}
                          className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-[#0B5D2A]/25 text-[10px] font-semibold text-[#0B5D2A] dark:text-[#86EFAC] hover:underline"
                        >
                          <FileStack className="w-3 h-3" />
                          Tergabung di Invoice
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#111C15] dark:text-white">
                        {tx.counterparty}
                      </div>
                      <div className="text-xs text-[#627569] dark:text-[#96B09F] truncate max-w-xs">
                        {tx.productName}
                      </div>
                      {sellerLabel && (
                        <div className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                          <UserCheck className="w-3 h-3" />
                          {sellerLabel}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#3C5043] dark:text-[#D1E3D8]">
                      {tx.salesChannel || '-'} · {tx.category}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-[#111C15] dark:text-white">
                      {formatNumber(tx.quantity, 1)} {tx.unit}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums whitespace-nowrap text-[#111C15] dark:text-white">
                      {formatIDR(tx.unitPrice)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B5D2A] dark:text-[#86EFAC] whitespace-nowrap">
                      {formatIDR(tx.total)}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold whitespace-nowrap">
                      {renderStatusPill(tx)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openSingleSaleDetailPrint(tx, invNum)}
                          className="p-1.5 rounded-lg text-[#0B5D2A] dark:text-[#86EFAC] hover:bg-[#F2F6F4] dark:hover:bg-[#162B20]"
                          title="Cetak Invoice Resmi"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                        {role !== 'investor' && (
                          <>
                            <button
                              type="button"
                              onClick={() => setPreviewTx(tx)}
                              className="p-1.5 rounded-lg text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20]"
                              title="Pratinjau Invoice"
                            >
                              <FileText className="w-4 h-4" />
                            </button>
                            <RippleButton
                              type="button"
                              variant="secondary"
                              disabled={downloadingPngId === tx.id}
                              onClick={() => handleDownloadPng(tx, idx)}
                              title="Unduh Gambar PNG untuk WhatsApp"
                              className="px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap"
                            >
                              <ImageDown className="w-3.5 h-3.5 text-[#D98A36]" />
                              {downloadingPngId === tx.id ? '...' : 'PNG'}
                            </RippleButton>
                            <RippleButton
                              type="button"
                              disabled={downloadingId === tx.id}
                              onClick={() => handleDownloadPdf(tx, idx)}
                              className="px-2.5 py-1.5 rounded-lg text-xs whitespace-nowrap"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                              {downloadingId === tx.id ? '...' : 'PDF'}
                            </RippleButton>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-4">
                    <FilterEmptyState
                      title="Tidak ada transaksi penjualan ditemukan"
                      description={
                        salesTx.length === 0
                          ? 'Belum ada transaksi penjualan tercatat.'
                          : 'Tidak ada transaksi penjualan yang sesuai dengan filter atau pencarian Anda.'
                      }
                      onReset={salesTx.length > 0 ? resetSalesTxFilters : undefined}
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Consolidated Invoice Builder Modal */}
      {onCreateConsolidatedInvoice && (
        <ConsolidatedInvoiceModal
          open={builderOpen}
          data={data}
          userUid={userUid}
          onClose={() => setBuilderOpen(false)}
          onCreate={onCreateConsolidatedInvoice}
          onCreatedAction={(created, action: PostIssueAction) => {
            setPreviewConsolidated(created);
            if (action === 'pdf') {
              void handleDownloadConsolidatedPdf(created);
            } else if (action === 'png') {
              void handleDownloadConsolidatedPng(created);
            }
          }}
        />
      )}

      {/* Consolidated Invoice Preview Modal */}
      <Modal
        open={Boolean(previewConsolidated)}
        onClose={() => setPreviewConsolidated(null)}
        title="Pratinjau Invoice Resmi"
        subtitle={previewConsolidated?.invoiceNumber || ''}
        maxWidth="xl"
      >
        {previewConsolidated && (() => {
          const previewStatus = resolveInvoiceSettlement(previewConsolidated);
          const previewMeta = getInvoiceStatusMeta(previewStatus);
          const previewDue = evaluateInvoiceDueStatus(previewConsolidated.dueDate, previewStatus);
          const previewPhone = resolveInvoiceCustomerPhone(previewConsolidated);
          const isLightHeader =
            invoiceTemplate.headerStyle === 'light-classic' ||
            invoiceTemplate.headerStyle === 'minimal';
          const isMinimalHeader = invoiceTemplate.headerStyle === 'minimal';
          const resolvedPaymentText =
            invoiceTemplate.paymentInfoText.trim() || data.settings.bankAccount || '-';
          const resolvedLogoSrc = normalizePublicImageUrl(documentTemplate.logoUrl);

          return (
            <div className="space-y-5">
              <div className="relative invoice-print-surface rounded-2xl border border-[#E2E8E5] overflow-hidden bg-white">
                {/* Watermark LUNAS */}
                {invoiceTemplate.showWatermark && previewStatus === 'LUNAS' && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10"
                  >
                    <div
                      className="text-6xl font-black tracking-[0.25em] uppercase -rotate-24 border-4 px-6 py-2 rounded-2xl opacity-15"
                      style={{
                        color: invoiceTemplate.accentColor,
                        borderColor: invoiceTemplate.accentColor,
                      }}
                    >
                      LUNAS
                    </div>
                  </div>
                )}

                {invoiceTemplate.useDocumentTemplateKop ? (
                  <div
                    className="p-5 bg-white flex flex-wrap items-center justify-between gap-4"
                    style={{
                      borderBottom: documentTemplate.showDividerLine
                        ? `${documentTemplate.dividerStyle === 'double' ? '3px' : '2px'} ${documentTemplate.dividerStyle} ${documentTemplate.dividerColor}`
                        : '1px solid #E2E8E5',
                    }}
                  >
                    <div
                      className={`flex items-center gap-3.5 ${
                        documentTemplate.logoPosition === 'right' ? 'flex-row-reverse' : ''
                      }`}
                    >
                      {invoiceTemplate.showLogo && documentTemplate.showLogo && (
                        <img
                          src={resolvedLogoSrc}
                          alt={documentTemplate.companyName}
                          style={{
                            width: Math.min(64, documentTemplate.logoSizePx),
                            height: Math.min(64, documentTemplate.logoSizePx),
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
                        {invoiceTemplate.showAddressInHeader && (
                          <div className="text-[11px] text-[#627569] mt-0.5">
                            {[
                              documentTemplate.address,
                              documentTemplate.phone,
                              documentTemplate.email,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {invoiceTemplate.showPaymentStatusBadge && (
                        <div
                          className={`px-3 py-1.5 rounded-xl border-2 font-extrabold text-xs tracking-widest uppercase ${previewMeta.stampClass}`}
                        >
                          {previewMeta.label}
                        </div>
                      )}
                      <div className="text-right">
                        <div
                          className="text-[11px] font-bold tracking-wider uppercase"
                          style={{ color: invoiceTemplate.accentColor }}
                        >
                          {invoiceTemplate.invoiceTitle}
                        </div>
                        <div className="font-mono text-sm font-bold text-[#111C15] mt-0.5">
                          {previewConsolidated.invoiceNumber}
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className="p-5 flex flex-wrap items-center justify-between gap-4"
                    style={{
                      backgroundColor: isLightHeader ? '#FFFFFF' : invoiceTemplate.headerBgColor,
                      color: isLightHeader ? '#111C15' : '#FFFFFF',
                      borderBottom: isMinimalHeader
                        ? `2px solid ${invoiceTemplate.accentColor}`
                        : isLightHeader
                          ? '1px solid #E2E8E5'
                          : 'none',
                    }}
                  >
                    <div className="flex items-center gap-3">
                      {invoiceTemplate.showLogo && <BrandLogo size="lg" framed />}
                      <div>
                        <div className="font-bold text-lg">
                          FARMO{' '}
                          <span style={{ color: invoiceTemplate.secondaryAccentColor }}>HUB</span>
                        </div>
                        <div
                          className="text-xs font-semibold"
                          style={{
                            color: isLightHeader
                              ? invoiceTemplate.accentColor
                              : invoiceTemplate.secondaryAccentColor,
                          }}
                        >
                          {data.tenant.farmName}
                        </div>
                        {invoiceTemplate.showAddressInHeader && (
                          <div
                            className="text-[11px]"
                            style={{
                              color: isLightHeader ? '#627569' : 'rgba(255,255,255,0.72)',
                            }}
                          >
                            {data.settings.farmAddress || data.tenant.city}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {invoiceTemplate.showPaymentStatusBadge && (
                        <div
                          className={`px-3 py-1.5 rounded-xl border-2 font-extrabold text-xs tracking-widest uppercase ${previewMeta.stampClass}`}
                        >
                          {previewMeta.label}
                        </div>
                      )}
                      <div className="text-right">
                        <div
                          className="text-[11px] font-bold tracking-wider uppercase"
                          style={{
                            color: isLightHeader
                              ? invoiceTemplate.accentColor
                              : 'rgba(255,255,255,0.68)',
                          }}
                        >
                          {invoiceTemplate.invoiceTitle}
                        </div>
                        <div className="font-mono text-sm font-bold mt-0.5">
                          {previewConsolidated.invoiceNumber}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                <div className="relative z-20 p-5 space-y-4 bg-white text-[#111C15]">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div className="space-y-0.5">
                      <div className="text-xs text-[#627569]">
                        {invoiceTemplate.billToLabel || 'Tagihan Kepada'}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-[#111C15] text-base">
                          {previewConsolidated.customerName}
                        </span>
                        {resolveInvoiceCustomerInfo(previewConsolidated).parameter && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#EDF3EF] text-[#0B5D2A]">
                            {resolveInvoiceCustomerInfo(previewConsolidated).parameter}
                          </span>
                        )}
                      </div>
                      {resolveInvoiceCustomerInfo(previewConsolidated).detail && (
                        <div className="text-[11px] text-[#54675B]">
                          {resolveInvoiceCustomerInfo(previewConsolidated).detail}
                        </div>
                      )}
                      {previewPhone && (
                        <div
                          className="text-xs font-medium flex items-center gap-1"
                          style={{ color: invoiceTemplate.accentColor }}
                        >
                          <Phone className="w-3 h-3" />
                          {previewPhone}
                        </div>
                      )}
                      <div className="text-xs text-[#54675B]">
                        Periode:{' '}
                        {formatPeriodLabel(previewConsolidated.dateFrom, previewConsolidated.dateTo)}
                      </div>
                      {invoiceTemplate.showSellerName && (
                        <div className="text-xs text-[#54675B]">
                          Penjual:{' '}
                          <span
                            className="font-semibold"
                            style={{ color: invoiceTemplate.accentColor }}
                          >
                            {previewConsolidated.sellerNames.length > 0
                              ? previewConsolidated.sellerNames.join(', ')
                              : '—'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="sm:text-right space-y-0.5">
                      <div className="text-xs text-[#627569]">
                        Tanggal Terbit{invoiceTemplate.showDueDate ? ' & Jatuh Tempo' : ''}
                      </div>
                      <div className="font-semibold text-[#111C15] tabular-nums">
                        Terbit: {formatDateID(previewConsolidated.issueDate || previewConsolidated.dateTo)}
                      </div>
                      {invoiceTemplate.showDueDate && previewConsolidated.dueDate && (
                        <div
                          className={`text-xs font-bold tabular-nums ${
                            previewDue.state === 'overdue'
                              ? 'text-[#D92D20]'
                              : previewDue.state === 'due_soon'
                                ? 'text-[#A86217]'
                                : 'text-[#111C15]'
                          }`}
                        >
                          Jatuh Tempo: {formatDateID(previewConsolidated.dueDate)}
                        </div>
                      )}
                      {invoiceTemplate.showDueDate &&
                        invoiceTemplate.showDueDateWarningBadge &&
                        (previewDue.state === 'overdue' || previewDue.state === 'due_soon') && (
                          <div className="pt-0.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                previewDue.state === 'overdue'
                                  ? 'bg-rose-50 text-[#D92D20] border-rose-200'
                                  : 'bg-amber-50 text-[#A86217] border-amber-200'
                              }`}
                            >
                              <CalendarClock className="w-3 h-3" />
                              {previewDue.label}
                            </span>
                          </div>
                        )}
                      <div
                        className="text-xs font-semibold"
                        style={{ color: invoiceTemplate.accentColor }}
                      >
                        {previewMeta.label} ({previewConsolidated.paymentStatus}) ·{' '}
                        {previewConsolidated.paymentMethod}
                      </div>
                      {previewStatus === 'LUNAS' && previewConsolidated.paidAt && (
                        <div className="text-[11px]" style={{ color: invoiceTemplate.accentColor }}>
                          Lunas pada: {formatDateID(previewConsolidated.paidAt.slice(0, 10))}
                        </div>
                      )}
                      <div className="text-[11px] text-[#627569]">
                        {previewConsolidated.items.length} item
                      </div>
                    </div>
                  </div>

                  <div className="border border-[#E2E8E5] rounded-2xl overflow-hidden overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ backgroundColor: invoiceTemplate.accentColor, color: '#FFFFFF' }}>
                          <th className="px-3 py-2.5 text-center w-10 font-semibold">No</th>
                          <th className="px-3 py-2.5 text-left font-semibold">Tanggal</th>
                          <th className="px-3 py-2.5 text-left font-semibold">Produk / Deskripsi</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Qty</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Harga Satuan</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Subtotal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8E5]">
                        {previewConsolidated.items.map((line, i) => {
                          const cleanDesc = sanitizeInvoiceItemDescription(line.description);
                          return (
                            <tr key={line.mergeKey || line.txId || i} className="bg-white">
                              <td className="px-3 py-2.5 text-center font-semibold text-[#627569]">
                                {i + 1}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap text-[#3C5043] tabular-nums">
                                {formatDateID(line.date)}
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="font-semibold text-[#111C15]">
                                  {line.productName}
                                </div>
                                {cleanDesc && (
                                  <div className="text-[11px] text-[#627569]">{cleanDesc}</div>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#111C15]">
                                {formatQty(line.quantity)}{' '}
                                {resolveUnitSymbol(allUnits, line.satuanId, line.unit || kgUnitSymbol)}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#111C15]">
                                {formatIDR(line.unitPrice)}
                              </td>
                              <td
                                className="px-3 py-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap"
                                style={{ color: invoiceTemplate.accentColor }}
                              >
                                {formatIDR(line.subtotal)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                    <div className="text-xs text-[#627569] space-y-1">
                      {invoiceTemplate.showPaymentInfo && (
                        <div>
                          Transfer:{' '}
                          <span className="font-medium text-[#111C15] whitespace-pre-line">
                            {resolvedPaymentText}
                          </span>
                        </div>
                      )}
                      {previewConsolidated.notes && (
                        <div>
                          Catatan:{' '}
                          <span className="text-[#111C15]">{previewConsolidated.notes}</span>
                        </div>
                      )}
                      {invoiceTemplate.termsAndConditions.trim() && (
                        <div className="text-[11px] text-[#627569] whitespace-pre-line">
                          Syarat &amp; Ketentuan: {invoiceTemplate.termsAndConditions}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl bg-[#F6F8F7] border border-[#E2E8E5] p-3.5 space-y-1.5 text-xs">
                      <div className="flex justify-between text-[#54675B]">
                        <span>Total Tagihan</span>
                        <span className="font-mono tabular-nums font-semibold text-[#111C15]">
                          {formatIDR(previewConsolidated.totalAmount)}
                        </span>
                      </div>
                      <div className="flex justify-between text-[#54675B]">
                        <span>Sudah Dibayar</span>
                        <span
                          className="font-mono tabular-nums font-semibold"
                          style={{ color: invoiceTemplate.accentColor }}
                        >
                          {formatIDR(previewConsolidated.paidAmount)}
                        </span>
                      </div>
                      <div
                        className="flex justify-between pt-1.5 border-t border-[#DCE5E0] font-bold text-sm"
                        style={{ color: invoiceTemplate.accentColor }}
                      >
                        <span>Sisa Tagihan</span>
                        <span className="font-mono tabular-nums">
                          {formatIDR(previewConsolidated.remainingAmount)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Dynamic QRIS Payment Block (Auto-Hidden & Replaced with LUNAS Stamp when Paid) */}
                  {(() => {
                    if (previewStatus === 'LUNAS') {
                      return (
                        <div className="rounded-xl border-2 border-[#0B5D2A] bg-emerald-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <CheckCircle2 className="w-5 h-5 text-[#0B5D2A] shrink-0" />
                            <div>
                              <div className="text-xs font-extrabold uppercase tracking-wider text-[#0B5D2A]">
                                LUNAS · Pembayaran Terverifikasi
                              </div>
                              <div className="text-[11px] text-[#3C5043]">
                                Seluruh tagihan invoice ini telah lunas dan tersinkron ke Piutang &amp; Kas.
                              </div>
                            </div>
                          </div>
                          <span className="px-3 py-1 rounded-lg border-2 border-[#0B5D2A] text-xs font-black tracking-[0.14em] text-[#0B5D2A]">
                            LUNAS
                          </span>
                        </div>
                      );
                    }

                    if (
                      previewConsolidated.remainingAmount > 0 &&
                      paymentQris.isActive &&
                      paymentQris.rawQrisString
                    ) {
                      let dynamicQris = '';
                      try {
                        dynamicQris = convertStaticToDynamicQRIS(
                          paymentQris.rawQrisString,
                          previewConsolidated.remainingAmount
                        );
                      } catch {
                        dynamicQris = '';
                      }
                      if (!dynamicQris) return null;

                      const qrisConfirmWaUrl = buildInvoiceQrisWaLink({
                        whatsappNumber: paymentQris.whatsappNumber || data.settings.adminWa || '',
                        invoiceNumber: previewConsolidated.invoiceNumber,
                        customerName: previewConsolidated.customerName,
                        remainingAmount: previewConsolidated.remainingAmount,
                        date: previewConsolidated.issueDate || previewConsolidated.dateTo,
                        farmName: data.tenant.farmName,
                      });

                      return (
                        <div className="rounded-2xl border border-[#CBE0D3] bg-[#FAFDFB] p-4 flex flex-col sm:flex-row items-center gap-4">
                          <div className="bg-white p-2.5 rounded-xl border border-[#DCE5E0] shadow-xs shrink-0">
                            <QRCodeCanvas
                              value={dynamicQris}
                              size={140}
                              level="M"
                              includeMargin={false}
                              bgColor="#FFFFFF"
                              fgColor="#111C15"
                            />
                          </div>
                          <div className="flex-1 min-w-0 text-center sm:text-left space-y-1.5">
                            <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B5D2A]">
                              <QrCode className="w-3.5 h-3.5" />
                              Pembayaran QRIS Dinamis
                            </div>
                            <div className="text-sm font-extrabold text-[#111C15] tabular-nums">
                              Scan QRIS · Nominal Terkunci:{' '}
                              <span style={{ color: invoiceTemplate.accentColor }}>
                                {formatIDR(previewConsolidated.remainingAmount)}
                              </span>
                            </div>
                            <div className="text-xs text-[#47584D]">
                              Merchant:{' '}
                              <strong>
                                {paymentQris.merchantName || data.tenant.farmName}
                              </strong>{' '}
                              · {paymentQris.bankLabel || DEFAULT_QRIS_BANK_LABEL}
                            </div>
                            <p className="text-[11px] text-[#627569] leading-relaxed">
                              Pindai menggunakan Mobile Banking atau E-Wallet. Nominal sisa tagihan
                              terkunci otomatis sesuai jumlah invoice.
                            </p>
                            <div className="pt-1.5">
                              <motion.a
                                whileTap={{ scale: 0.96 }}
                                transition={SPRING_TACTILE}
                                href={qrisConfirmWaUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#0B5D2A] hover:bg-[#0B3D2C] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                Saya Sudah Bayar · Konfirmasi via WA
                              </motion.a>
                            </div>
                          </div>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {invoiceTemplate.showSignature && (
                    <div className="grid grid-cols-2 gap-8 pt-4 border-t border-dashed border-[#DCE5E0] text-center text-xs">
                      <div>
                        <div className="font-semibold text-[#54675B]">
                          {invoiceTemplate.signatureLabelLeft || 'Penerima'}
                        </div>
                        <div className="h-12" />
                        <div className="border-t border-[#CBD5CE] pt-1 font-semibold text-[#111C15]">
                          ( {previewConsolidated.customerName} )
                        </div>
                      </div>
                      <div>
                        <div className="font-semibold text-[#54675B]">
                          {invoiceTemplate.signatureLabelRight || 'Hormat Kami,'}
                        </div>
                        <div className="h-12" />
                        <div className="border-t border-[#CBD5CE] pt-1 font-semibold text-[#111C15]">
                          ( {documentTemplate.companyName || data.tenant.farmName} )
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-[#E2E8E5] flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#627569]">
                    <span>Dicetak otomatis oleh FARMO HUB — {data.tenant.farmName}</span>
                    <span
                      className="font-semibold"
                      style={{ color: invoiceTemplate.accentColor }}
                    >
                      {invoiceTemplate.footerNote || 'Terima kasih atas kepercayaan Anda.'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {role !== 'investor' &&
                    onUpdateConsolidatedInvoicePayment &&
                    previewStatus !== 'LUNAS' && (
                      <RippleButton
                        type="button"
                        onClick={() => openPaymentModal(previewConsolidated)}
                        className="px-3.5 py-2.5 text-xs sm:text-sm"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Tandai Lunas
                      </RippleButton>
                    )}
                  {role !== 'investor' && onUpdateConsolidatedInvoicePayment && (
                    <RippleButton
                      type="button"
                      variant="secondary"
                      onClick={() => openPaymentModal(previewConsolidated)}
                      className="px-3.5 py-2.5 text-xs sm:text-sm"
                    >
                      <RefreshCw className="w-4 h-4 text-[#0B5D2A]" />
                      Ubah Status / Pelunasan
                    </RippleButton>
                  )}
                  {role !== 'investor' && onOpenReceiptForInvoice && (
                    <RippleButton
                      type="button"
                      variant="secondary"
                      onClick={() => {
                        const targetId = previewConsolidated.id;
                        setPreviewConsolidated(null);
                        onOpenReceiptForInvoice(targetId);
                      }}
                      className="px-3.5 py-2.5 text-xs sm:text-sm"
                    >
                      <Receipt className="w-4 h-4 text-[#0B5D2A]" />
                      + Kwitansi
                    </RippleButton>
                  )}
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={() => {
                      const dueLabel = previewConsolidated.dueDate
                        ? previewDue.state === 'overdue'
                          ? `${formatDateID(previewConsolidated.dueDate)} (${previewDue.label})`
                          : formatDateID(previewConsolidated.dueDate)
                        : '-';
                      const message = buildInvoiceReminderMessage({
                        settings: data.settings,
                        farmName: data.tenant.farmName || 'FARMO HUB',
                        customerName: previewConsolidated.customerName,
                        invoiceNumber: previewConsolidated.invoiceNumber,
                        period: formatPeriodLabel(previewConsolidated.dateFrom, previewConsolidated.dateTo),
                        dueDateLabel: dueLabel,
                        itemsSummary: `${previewConsolidated.items.length} item`,
                        totalAmount: previewConsolidated.totalAmount,
                        paidAmount: previewConsolidated.paidAmount,
                        remainingAmount: previewConsolidated.remainingAmount,
                        statusLabel: previewStatus,
                      });
                      setWaPreview({
                        title: 'Kirim Tagihan Invoice via WhatsApp',
                        subtitle: `${previewConsolidated.invoiceNumber} · ${previewConsolidated.customerName}`,
                        recipientName: previewConsolidated.customerName,
                        phone: previewPhone,
                        message,
                      });
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-50 hover:bg-emerald-100 text-[#0B5D2A] border border-emerald-200/90 dark:bg-[#0B5D2A]/25 dark:hover:bg-[#0B5D2A]/35 dark:text-[#86EFAC] dark:border-[#1E3A2A] transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Kirim Tagihan via WA
                  </motion.button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <RippleButton
                    type="button"
                    variant="secondary"
                    onClick={() => openConsolidatedDetailPrint(previewConsolidated)}
                    className="px-3.5 py-2.5 text-xs sm:text-sm"
                  >
                    <Printer className="w-4 h-4 text-[#0B5D2A]" />
                    Cetak A4
                  </RippleButton>
                  <RippleButton
                    type="button"
                    variant="amber"
                    disabled={downloadingPngId === previewConsolidated.id}
                    onClick={() => handleDownloadConsolidatedPng(previewConsolidated)}
                    className="px-3.5 py-2.5 text-xs sm:text-sm"
                  >
                    <ImageDown className="w-4 h-4" />
                    {downloadingPngId === previewConsolidated.id ? 'Membuat PNG...' : 'PNG'}
                  </RippleButton>
                  <RippleButton
                    type="button"
                    disabled={downloadingId === previewConsolidated.id}
                    onClick={() => handleDownloadConsolidatedPdf(previewConsolidated)}
                    className="px-4 py-2.5 text-xs sm:text-sm"
                  >
                    <FileDown className="w-4 h-4" />
                    {downloadingId === previewConsolidated.id ? 'Membuat PDF...' : 'Download PDF'}
                  </RippleButton>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Bi-Directional Status & Payment Sync Modal (PIUTANG / UTANG / LUNAS) */}
      <Modal
        open={Boolean(paymentModalInv)}
        onClose={() => {
          if (!savingPayment) setPaymentModalInv(null);
        }}
        title="Ubah Status & Pelunasan Invoice"
        subtitle={
          paymentModalInv
            ? `${paymentModalInv.invoiceNumber} · ${paymentModalInv.customerName}`
            : ''
        }
        maxWidth="md"
      >
        {paymentModalInv && (() => {
          const parsedPaid =
            targetSettlementStatus === 'LUNAS'
              ? paymentModalInv.totalAmount
              : Math.min(
                  paymentModalInv.totalAmount,
                  Math.max(
                    0,
                    applyRounding(
                      parseLocalizedDecimal(paidAmountInput, 0),
                      numberFormat.currencyDecimals,
                      numberFormat.roundingMode
                    )
                  )
                );
          const previewRemaining = Math.max(0, paymentModalInv.totalAmount - parsedPaid);

          return (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2.5 bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] rounded-xl p-3.5 text-xs">
                <div>
                  <div className="text-[#627569] dark:text-[#96B09F]">Total Tagihan</div>
                  <div className="font-mono tabular-nums font-bold text-[#111C15] dark:text-white mt-0.5">
                    {formatIDR(paymentModalInv.totalAmount)}
                  </div>
                </div>
                <div>
                  <div className="text-[#627569] dark:text-[#96B09F]">Akan Dibayar</div>
                  <div className="font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                    {formatIDR(parsedPaid)}
                  </div>
                </div>
                <div>
                  <div className="text-[#627569] dark:text-[#96B09F]">Sisa Tagihan</div>
                  <div
                    className={`font-mono tabular-nums font-bold mt-0.5 ${
                      targetSettlementStatus === 'UTANG'
                        ? 'text-[#D92D20] dark:text-rose-400'
                        : previewRemaining > 0
                          ? 'text-[#A86217] dark:text-[#F3B562]'
                          : 'text-[#0B5D2A] dark:text-[#86EFAC]'
                    }`}
                  >
                    {formatIDR(previewRemaining)}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0]">
                  Pilih Status Invoice (Sinkron 2 Arah)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'PIUTANG' as const,
                        title: 'PIUTANG',
                        sub: 'Tagihan tempo',
                        activeCls:
                          'border-[#D98A36] bg-amber-50/80 dark:bg-amber-950/35 text-[#A86217] dark:text-[#F3B562]',
                      },
                      {
                        id: 'UTANG' as const,
                        title: 'UTANG',
                        sub: 'Kewajiban / utang',
                        activeCls:
                          'border-[#D92D20] bg-rose-50/80 dark:bg-rose-950/35 text-[#D92D20] dark:text-rose-300',
                      },
                      {
                        id: 'LUNAS' as const,
                        title: 'LUNAS',
                        sub: 'Bayar penuh 100%',
                        activeCls:
                          'border-[#0B5D2A] bg-emerald-50/80 dark:bg-[#0B5D2A]/25 text-[#0B5D2A] dark:text-[#86EFAC]',
                      },
                    ]
                  ).map((opt) => (
                    <motion.button
                      key={opt.id}
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_TACTILE}
                      onClick={() => handleSelectTargetStatus(opt.id)}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        targetSettlementStatus === opt.id
                          ? opt.activeCls
                          : 'border-[#E2E8E5] dark:border-[#1E3328] text-[#54675B] dark:text-[#96B09F] hover:border-[#B9CBC0]'
                      }`}
                    >
                      <div className="text-xs font-extrabold tracking-wide">{opt.title}</div>
                      <div className="text-[10px] opacity-85 mt-0.5">{opt.sub}</div>
                    </motion.button>
                  ))}
                </div>
              </div>

              {targetSettlementStatus !== 'LUNAS' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0]">
                      Total Sudah Dibayar / Cicilan DP (Rp)
                    </label>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setPaidAmountInput('0')}
                        className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#F2F6F4] dark:bg-[#13261C] text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15]"
                      >
                        Rp 0
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPaidAmountInput(
                            String(
                              applyRounding(
                                paymentModalInv.totalAmount / 2,
                                numberFormat.currencyDecimals,
                                numberFormat.roundingMode
                              )
                            )
                          )
                        }
                        className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#F2F6F4] dark:bg-[#13261C] text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15]"
                      >
                        50% DP
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={0}
                    max={Math.max(0, paymentModalInv.totalAmount)}
                    placeholder={currencyPlaceholder}
                    value={paidAmountInput}
                    onChange={(e) => setPaidAmountInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                  />
                </div>
              )}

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

              <div className="text-[11px] text-[#54675B] dark:text-[#96B09F] bg-emerald-50/50 dark:bg-[#0B5D2A]/15 border border-emerald-200/60 dark:border-[#1E3328] rounded-xl p-3 space-y-1">
                <div className="font-semibold text-[#111C15] dark:text-white">
                  Dampak Sinkronisasi Otomatis ({paymentModalInv.transactionIds.length} Transaksi):
                </div>
                <div>
                  {targetSettlementStatus === 'LUNAS'
                    ? 'Seluruh transaksi terkait ditandai Lunas, Piutang/Utang turun menjadi Rp 0, Jurnal Pelunasan otomatis tercatat seimbang, dan Saldo Kas + KPI Dashboard langsung terbarui.'
                    : targetSettlementStatus === 'UTANG'
                      ? 'Seluruh transaksi terkait diarahkan ke Akuntansi → Utang dengan sisa kewajiban sesuai nominal, dan KPI Utang Dashboard otomatis diperbarui.'
                      : 'Seluruh transaksi terkait diarahkan ke Akuntansi → Piutang dengan sisa tagihan pelanggan sesuai nominal, dan KPI Piutang Dashboard otomatis diperbarui.'}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  disabled={savingPayment}
                  onClick={() => setPaymentModalInv(null)}
                  className="px-4 py-2 rounded-xl text-sm font-semibold text-[#54675B] hover:bg-[#F2F6F4]"
                >
                  Batal
                </button>
                <RippleButton
                  type="button"
                  disabled={savingPayment}
                  onClick={handleConfirmInvoicePayment}
                  className="px-5 py-2.5 text-sm"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {savingPayment ? 'Menyinkronkan...' : `Simpan Status ${targetSettlementStatus}`}
                </RippleButton>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Safe Delete Confirmation Modal for Consolidated Invoice */}
      <Modal
        open={Boolean(deleteTargetInv)}
        onClose={() => {
          if (!deletingInv) setDeleteTargetInv(null);
        }}
        title="Hapus Invoice?"
        subtitle={deleteTargetInv?.invoiceNumber || ''}
        maxWidth="md"
      >
        {deleteTargetInv && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-xs text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                Menghapus dokumen invoice <strong>{deleteTargetInv.invoiceNumber}</strong> tidak akan menghapus catatan penjualan sumber. Sebanyak{' '}
                <strong>{getInvoiceAllSourceTransactionIds(deleteTargetInv).length} transaksi penjualan</strong> akan dilepas tautannya, dan nomor urut{' '}
                <strong className="font-mono">{deleteTargetInv.invoiceNumber}</strong> otomatis siap <strong>didaur ulang (gap-filling)</strong> saat menerbitkan invoice baru di bulan yang sama.
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingInv}
                onClick={() => setDeleteTargetInv(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-[#54675B] hover:bg-[#F2F6F4]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deletingInv}
                onClick={handleConfirmDeleteInvoice}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {deletingInv ? 'Menghapus...' : 'Ya, Hapus Invoice'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Single Transaction Invoice Preview Modal */}
      <Modal
        open={Boolean(previewTx)}
        onClose={() => setPreviewTx(null)}
        title="Pratinjau Invoice Penjualan"
        subtitle={previewTx?.invoiceNumber || ''}
        maxWidth="lg"
      >
        {previewTx && (
          <div className="space-y-5">
            <div className="invoice-print-surface rounded-2xl border border-[#E2E8E5] overflow-hidden">
              <div className="bg-[#07110B] text-white p-5 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <BrandLogo size="lg" framed />
                  <div>
                    <div className="font-bold text-lg text-white">
                      FARMO <span className="text-[#D98A36]">HUB</span>
                    </div>
                    <div className="text-xs text-[#F3B562]">{data.tenant.farmName}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-white/60">NOMOR INVOICE</div>
                  <div className="font-mono text-sm font-bold text-white">
                    {previewTx.invoiceNumber ||
                      generateInvoiceNumber(1, previewTx.date, data.settings.invoicePrefix)}
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-4 bg-white text-[#111C15]">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <div className="text-xs text-[#627569]">Kepada</div>
                    <div className="font-bold text-[#111C15]">{previewTx.counterparty}</div>
                    <div className="text-xs text-[#54675B]">{previewTx.salesChannel}</div>
                    {resolveSellerName(
                      allSellers,
                      previewTx.penjualId || previewTx.sellerId,
                      previewTx.sellerName
                    ) && (
                      <div className="text-xs text-[#0B5D2A] font-medium mt-0.5">
                        Penjual:{' '}
                        {resolveSellerName(
                          allSellers,
                          previewTx.penjualId || previewTx.sellerId,
                          previewTx.sellerName
                        )}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-[#627569]">Tanggal & Status</div>
                    <div className="font-semibold text-[#111C15]">{formatDateID(previewTx.date)}</div>
                    <div className="text-xs text-[#0B5D2A] font-semibold">
                      {previewTx.paymentStatus} · {previewTx.paymentMethod}
                    </div>
                  </div>
                </div>

                <div className="border border-[#E2E8E5] rounded-2xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className="bg-[#F6F8F7] text-xs text-[#54675B]">
                      <tr>
                        <th className="px-4 py-2.5 text-left">Item</th>
                        <th className="px-4 py-2.5 text-right">Qty</th>
                        <th className="px-4 py-2.5 text-right">Harga</th>
                        <th className="px-4 py-2.5 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="border-t border-[#E2E8E5] bg-white">
                        <td className="px-4 py-3">
                          <div className="font-medium text-[#111C15]">{previewTx.productName}</div>
                          <div className="text-xs text-[#627569]">{previewTx.description}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#111C15]">
                          {formatQty(previewTx.quantity)}{' '}
                          {resolveUnitSymbol(allUnits, previewTx.satuanId, previewTx.unit || kgUnitSymbol)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-[#111C15]">
                          {formatIDR(previewTx.unitPrice)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-[#0B5D2A]">
                          {formatIDR(previewTx.total)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="text-xs text-[#627569]">
                  Transfer:{' '}
                  <span className="font-medium text-[#111C15]">{data.settings.bankAccount}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <RippleButton
                type="button"
                variant="amber"
                disabled={downloadingPngId === previewTx.id}
                onClick={() => handleDownloadPng(previewTx, 0)}
                className="px-4 py-2.5 text-sm"
              >
                <ImageDown className="w-4 h-4" />
                {downloadingPngId === previewTx.id ? 'Membuat PNG...' : 'Download PNG'}
              </RippleButton>
              <RippleButton
                type="button"
                disabled={downloadingId === previewTx.id}
                onClick={() => handleDownloadPdf(previewTx, 0)}
                className="px-5 py-2.5 text-sm"
              >
                <FileDown className="w-4 h-4" />
                {downloadingId === previewTx.id ? 'Membuat PDF...' : 'Unduh Invoice PDF'}
              </RippleButton>
            </div>
          </div>
        )}
      </Modal>

      <UniversalKpiModal
        payload={kpiModal}
        onClose={() => setKpiModal(null)}
        onNavigateRoute={onNavigateRoute}
      />

      <WhatsAppPreviewModal payload={waPreview} onClose={() => setWaPreview(null)} />
    </div>
  );
}
