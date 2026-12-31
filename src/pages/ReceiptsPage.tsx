import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileDown,
  FileText,
  ImageDown,
  Link2,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Printer,
  Receipt as ReceiptIcon,
  Search,
  Tag,
  Trash2,
  Wallet,
} from 'lucide-react';
import type {
  ConsolidatedInvoice,
  InvoiceSettlementStatus,
  PaymentMethod,
  Receipt,
  ReceiptPaymentType,
  Role,
  Transaction,
  WorkspaceData,
} from '../types';
import type { ReceiptInvoiceTxPatch } from '../services/dataService';
import { applyRounding, formatDateID, formatIDR, getTodayWIB, parseLocalizedDecimal } from '../utils/format';
import {
  buildReceiptWaMessage,
  generateNextReceiptNumber,
  toTerbilangRupiah,
} from '../utils/terbilang';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
} from '../utils/masterResolver';
import { getInvoiceAllSourceTransactionIds } from '../services/invoiceService';
import { normalizePublicImageUrl } from '../utils/templateDefaults';
import { useDataSync } from '../context/DataSyncContext';
import { Modal } from '../components/Modal';
import { RippleButton } from '../components/RippleButton';
import { SearchableDropdown, type SearchableOption } from '../components/SearchableDropdown';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { WhatsAppPreviewModal, type WhatsAppPreviewPayload } from '../components/WhatsAppPreviewModal';
import {
  CompactFilterToolbar,
  type CompactSortOption,
  type FilterFieldConfig,
} from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { isWithinDateRange } from '../utils/dateFilterHelper';
import { findSettledPaymentStatusMaster } from '../utils/paymentStatusHelper';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { notify } from '../components/ToastHost';
import { DURATION_UI, EASE_IOS, SPRING_TACTILE } from '../utils/motion';

const RECEIPT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'amount_desc', label: 'Nominal Tertinggi' },
  { value: 'amount_asc', label: 'Nominal Terendah' },
  { value: 'name_asc', label: 'Pelanggan (A–Z)' },
  { value: 'name_desc', label: 'Pelanggan (Z–A)' },
];

interface ReceiptsPageProps {
  data: WorkspaceData;
  role: Role;
  userUid?: string;
  initialInvoiceId?: string;
  onClearInitialInvoiceId?: () => void;
  onIssueReceiptAndSyncInvoice?: (
    receipt: Receipt,
    updatedInvoice: ConsolidatedInvoice,
    updatedTransactions: ReceiptInvoiceTxPatch[]
  ) => Promise<void>;
  onDeleteReceiptAndRollbackInvoice?: (
    receipt: Receipt,
    rolledBackInvoice: ConsolidatedInvoice | null,
    rolledBackTransactions: ReceiptInvoiceTxPatch[]
  ) => Promise<void>;
}

const PAYMENT_TYPE_LABELS: Record<ReceiptPaymentType, { label: string; cls: string }> = {
  PELUNASAN: {
    label: 'PELUNASAN',
    cls: 'bg-emerald-50 text-[#0B5D2A] border border-emerald-200 dark:bg-emerald-950/50 dark:text-[#86EFAC] dark:border-emerald-800/60',
  },
  DP: {
    label: 'UANG MUKA (DP)',
    cls: 'bg-amber-50 text-[#A86217] border border-amber-200 dark:bg-amber-950/50 dark:text-[#F3B562] dark:border-amber-800/60',
  },
  SEBAGIAN: {
    label: 'PEMBAYARAN SEBAGIAN',
    cls: 'bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
  },
};

export function ReceiptsPage({
  data,
  role,
  userUid = '',
  initialInvoiceId,
  onClearInitialInvoiceId,
  onIssueReceiptAndSyncInvoice,
  onDeleteReceiptAndRollbackInvoice,
}: ReceiptsPageProps) {
  const { openPrintPreview, documentTemplate, userName, numberFormat, currencyPlaceholder } = useDataSync();
  const [search, setSearch] = useState('');
  const [customerFilter, setCustomerFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ReceiptPaymentType>('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortPreset, setSortPreset] = useState('date_desc');
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [previewReceipt, setPreviewReceipt] = useState<Receipt | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Receipt | null>(null);
  const [waPreview, setWaPreview] = useState<WhatsAppPreviewPayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Action Popup (•••) Portal state
  const [actionMenu, setActionMenu] = useState<{
    receipt: Receipt;
    top: number;
    left: number;
    origin: string;
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);
  const previewCardRef = useRef<HTMLDivElement | null>(null);

  // Form state for + Terbitkan Kwitansi
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => getTodayWIB());
  const [amountInput, setAmountInput] = useState('');
  const [paymentType, setPaymentType] = useState<ReceiptPaymentType>('PELUNASAN');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Transfer');
  const [description, setDescription] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');

  const receipts = useMemo(() => data.receipts || [], [data.receipts]);
  const invoices = useMemo(() => data.invoices || [], [data.invoices]);
  const masterIndex = useMemo(() => buildMasterDataIndex(data.masterItems), [data.masterItems]);

  const paymentMethods = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'paymentMethod' && m.active),
    [data.masterItems]
  );
  const paymentStatuses = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'paymentStatus' && m.active),
    [data.masterItems]
  );
  const customersById = useMemo(() => {
    const map = new Map<string, (typeof data.masterItems)[number]>();
    data.masterItems
      .filter((m) => m.kind === 'customer')
      .forEach((c) => {
        map.set(c.id, c);
        map.set(c.name.trim().toLowerCase(), c);
      });
    return map;
  }, [data.masterItems]);

  const invoicesById = useMemo(() => {
    const map = new Map<string, ConsolidatedInvoice>();
    invoices.forEach((inv) => map.set(inv.id, inv));
    return map;
  }, [invoices]);

  // Close Action Popup on outside click / Escape / scroll
  useEffect(() => {
    if (!actionMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (actionMenuRef.current && !actionMenuRef.current.contains(e.target as Node)) {
        setActionMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionMenu(null);
    };
    const onScroll = () => setActionMenu(null);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [actionMenu]);

  // Handle jump-to-issue from SalesInvoicePage
  useEffect(() => {
    if (!initialInvoiceId) return;
    const targetInv = invoicesById.get(initialInvoiceId);
    if (targetInv && role !== 'investor') {
      prepareFormForInvoice(targetInv);
      setIssueModalOpen(true);
    }
    onClearInitialInvoiceId?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialInvoiceId]);

  const resolveCustomerInfo = (pelangganId: string, customerName: string) => {
    const item =
      customersById.get(pelangganId) ||
      customersById.get((customerName || '').trim().toLowerCase());
    return {
      parameter: String(item?.meta.parameter || item?.meta.channel || '').trim(),
      detail: String(item?.meta.detail || item?.meta.description || '').trim(),
      phone: String(item?.meta.phone || item?.meta.whatsapp || '').trim(),
    };
  };

  const prepareFormForInvoice = (inv: ConsolidatedInvoice) => {
    setSelectedInvoiceId(inv.id);
    const today = getTodayWIB();
    setPaymentDate(today);
    const remaining = Math.max(0, inv.remainingAmount);
    const defaultAmt = remaining > 0 ? remaining : inv.totalAmount;
    setAmountInput(String(defaultAmt));
    setPaymentType(remaining <= 0 || defaultAmt >= remaining ? 'PELUNASAN' : inv.paidAmount === 0 ? 'DP' : 'SEBAGIAN');
    setPaymentMethod(inv.paymentMethod || paymentMethods[0]?.name || 'Transfer');
    setDescription(
      remaining > 0
        ? `Pembayaran Invoice ${inv.invoiceNumber} (${inv.customerName})`
        : `Bukti Pelunasan Invoice ${inv.invoiceNumber} (${inv.customerName})`
    );
    setAttachmentUrl('');
  };

  const openNewReceiptModal = () => {
    const unpaidFirst = invoices.find((inv) => inv.remainingAmount > 0) || invoices[0];
    if (unpaidFirst) {
      prepareFormForInvoice(unpaidFirst);
    } else {
      setSelectedInvoiceId('');
      setPaymentDate(getTodayWIB());
      setAmountInput('');
      setPaymentType('PELUNASAN');
      setPaymentMethod(paymentMethods[0]?.name || 'Transfer');
      setDescription('');
      setAttachmentUrl('');
    }
    setIssueModalOpen(true);
  };

  const selectedInvoice = selectedInvoiceId ? invoicesById.get(selectedInvoiceId) || null : null;
  const parsedAmount = Math.max(
    0,
    applyRounding(
      parseLocalizedDecimal(amountInput, 0),
      numberFormat.currencyDecimals,
      numberFormat.roundingMode
    )
  );
  const liveTerbilang = useMemo(
    () => toTerbilangRupiah(parsedAmount),
    [parsedAmount, numberFormat.currencyDecimals, numberFormat.roundingMode]
  );
  const generatedNumber = useMemo(
    () => generateNextReceiptNumber(receipts, paymentDate, documentTemplate.companyName || data.tenant.farmName),
    [receipts, paymentDate, documentTemplate.companyName, data.tenant.farmName]
  );

  // Sync paymentType automatically when amount changes relative to selectedInvoice remaining
  const handleAmountChange = (val: string) => {
    setAmountInput(val);
    if (!selectedInvoice) return;
    const num = Math.max(
      0,
      applyRounding(
        parseLocalizedDecimal(val, 0),
        numberFormat.currencyDecimals,
        numberFormat.roundingMode
      )
    );
    const remaining = Math.max(0, selectedInvoice.remainingAmount);
    if (remaining > 0) {
      if (num >= remaining) {
        setPaymentType('PELUNASAN');
      } else if (selectedInvoice.paidAmount === 0) {
        setPaymentType('DP');
      } else {
        setPaymentType('SEBAGIAN');
      }
    }
  };

  // Options for Invoice <SearchableDropdown />
  const invoiceOptions = useMemo<SearchableOption[]>(() => {
    const sorted = [...invoices].sort((a, b) => {
      // Unpaid first
      const aUnpaid = a.remainingAmount > 0 ? 0 : 1;
      const bUnpaid = b.remainingAmount > 0 ? 0 : 1;
      if (aUnpaid !== bUnpaid) return aUnpaid - bUnpaid;
      return (b.issueDate || b.dateTo || '').localeCompare(a.issueDate || a.dateTo || '');
    });
    return sorted.map((inv) => {
      const cust = resolveCustomerInfo(inv.pelangganId, inv.customerName);
      return {
        value: inv.id,
        label: `${inv.invoiceNumber} — ${inv.customerName}`,
        subtitle: [
          inv.remainingAmount > 0
            ? `Sisa: ${formatIDR(inv.remainingAmount)} (Total ${formatIDR(inv.totalAmount)})`
            : `LUNAS · Total ${formatIDR(inv.totalAmount)}`,
          cust.parameter ? `Param: ${cust.parameter}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        badge: inv.remainingAmount > 0 ? 'PIUTANG' : 'LUNAS',
        keywords: `${inv.invoiceNumber} ${inv.customerName} ${cust.parameter} ${cust.detail}`,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invoices, customersById]);

  const paymentMethodOptions = useMemo<SearchableOption[]>(() => {
    const list = paymentMethods.length > 0 ? paymentMethods : [];
    if (list.length === 0) {
      return [
        { value: 'Transfer', label: 'Transfer Bank' },
        { value: 'Cash', label: 'Tunai / Cash' },
        { value: 'QRIS', label: 'QRIS' },
      ];
    }
    return list.map((m) => ({
      value: m.name,
      label: m.name,
      badge: m.code,
    }));
  }, [paymentMethods]);

  // Build updated Invoice + linked PJL transaction patches for a given nextTotalPaid
  const buildInvoiceSyncPayload = (
    inv: ConsolidatedInvoice,
    nextTotalPaid: number,
    methodName: PaymentMethod
  ): {
    updatedInvoice: ConsolidatedInvoice;
    updatedTransactions: ReceiptInvoiceTxPatch[];
  } => {
    const nowIso = new Date().toISOString();
    const clampedPaid = Math.max(0, Math.min(inv.totalAmount, Math.round(nextTotalPaid)));
    const nextRemaining = Math.max(0, inv.totalAmount - clampedPaid);
    const nextSettlement: InvoiceSettlementStatus =
      nextRemaining <= 0 && inv.totalAmount > 0
        ? 'LUNAS'
        : inv.settlementStatus === 'UTANG'
          ? 'UTANG'
          : 'PIUTANG';
    const nextPaidAt = nextSettlement === 'LUNAS' ? inv.paidAt || nowIso : '';

    const settledMaster = findSettledPaymentStatusMaster(paymentStatuses);
    const partialMaster = paymentStatuses.find(
      (s) => classifyPaymentStatus(s.name, s.id, masterIndex) === 'partial'
    );
    const unpaidMaster = paymentStatuses.find(
      (s) =>
        classifyPaymentStatus(s.name, s.id, masterIndex) === 'unpaid' &&
        !s.name.toLowerCase().includes('utang') &&
        !s.name.toLowerCase().includes('hutang')
    );
    const methodMaster = paymentMethods.find(
      (m) => m.name.toLowerCase() === methodName.toLowerCase()
    );

    const nextInvoicePaymentStatus =
      nextSettlement === 'LUNAS'
        ? 'LUNAS'
        : clampedPaid > 0
          ? partialMaster?.name || 'Sebagian'
          : unpaidMaster?.name || 'Belum Lunas';

    const linkedTxMap = new Map(data.transactions.map((t) => [t.id, t]));
    const allSourceIds = getInvoiceAllSourceTransactionIds(inv);
    const orderedSourceTxs = allSourceIds
      .map((id) => linkedTxMap.get(id))
      .filter((t): t is Transaction => Boolean(t))
      .sort((a, b) => a.date.localeCompare(b.date) || a.txNumber.localeCompare(b.txNumber));

    let pool = clampedPaid;
    const txAllocMap = new Map<string, { paid: number; status: string }>();
    const updatedTransactions: ReceiptInvoiceTxPatch[] = [];

    for (const sourceTx of orderedSourceTxs) {
      const txTotal = sourceTx.total;
      const alloc = nextSettlement === 'LUNAS' ? txTotal : Math.min(txTotal, Math.max(0, pool));
      pool = Math.max(0, pool - alloc);

      let txStatus: string;
      let txStatusId: string | undefined;
      if (nextSettlement === 'LUNAS' || (alloc >= txTotal && txTotal > 0)) {
        txStatus = 'LUNAS';
        txStatusId = settledMaster?.id;
      } else if (alloc > 0) {
        txStatus = partialMaster?.name || 'Sebagian';
        txStatusId = partialMaster?.id;
      } else {
        txStatus = unpaidMaster?.name || 'Belum Lunas';
        txStatusId = unpaidMaster?.id;
      }

      txAllocMap.set(sourceTx.id, { paid: alloc, status: txStatus });
      updatedTransactions.push({
        id: sourceTx.id,
        paidAmount: alloc,
        paymentStatus: txStatus,
        paymentStatusId: txStatusId || sourceTx.paymentStatusId,
        paymentMethod: methodMaster?.name || methodName,
        paymentMethodId: methodMaster?.id || sourceTx.paymentMethodId,
        invoiceStatus: nextSettlement,
        paidAt: nextSettlement === 'LUNAS' ? nextPaidAt : '',
      });
    }

    const updatedItems = inv.items.map((line) => {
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
          : nextSettlement === 'LUNAS'
            ? line.subtotal
            : Math.min(line.subtotal, line.paidAmount);
      const lineStatus =
        nextSettlement === 'LUNAS' || (linePaid >= line.subtotal && line.subtotal > 0)
          ? settledMaster?.name || 'Lunas'
          : linePaid > 0
            ? partialMaster?.name || 'Sebagian'
            : unpaidMaster?.name || 'Belum Lunas';

      return { ...line, paidAmount: linePaid, paymentStatus: lineStatus };
    });

    const updatedInvoice: ConsolidatedInvoice = {
      ...inv,
      paidAmount: clampedPaid,
      remainingAmount: nextRemaining,
      paymentStatus: nextInvoicePaymentStatus,
      settlementStatus: nextSettlement,
      paymentMethod: methodMaster?.name || methodName,
      paidAt: nextPaidAt || undefined,
      items: updatedItems,
      updatedAt: nowIso,
    };

    return { updatedInvoice, updatedTransactions };
  };

  const handleSubmitReceipt = async () => {
    if (saving || !onIssueReceiptAndSyncInvoice) return;
    if (!selectedInvoice) {
      notify.error('Pilih Invoice referensi terlebih dahulu.');
      return;
    }
    if (parsedAmount <= 0) {
      notify.error('Nominal pembayaran harus lebih dari Rp 0.');
      return;
    }
    const trimmedUrl = attachmentUrl.trim();
    if (trimmedUrl && /^data:/i.test(trimmedUrl)) {
      notify.error('Lampiran base64 tidak diizinkan. Gunakan link Google Drive.');
      return;
    }
    if (trimmedUrl && !/^https?:\/\//i.test(trimmedUrl)) {
      notify.error('Link bukti transfer harus diawali https:// (misal link Google Drive).');
      return;
    }

    const nowIso = new Date().toISOString();
    const methodMaster = paymentMethods.find(
      (m) => m.name.toLowerCase() === paymentMethod.toLowerCase()
    );
    const nextTotalPaid =
      selectedInvoice.remainingAmount > 0
        ? Math.min(selectedInvoice.totalAmount, selectedInvoice.paidAmount + parsedAmount)
        : selectedInvoice.paidAmount;

    const { updatedInvoice, updatedTransactions } = buildInvoiceSyncPayload(
      selectedInvoice,
      nextTotalPaid,
      paymentMethod
    );

    const newReceipt: Receipt = {
      id: `kwt-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      receiptNumber: generatedNumber.receiptNumber,
      sequenceNumber: generatedNumber.sequenceNumber,
      periodKey: generatedNumber.periodKey,
      invoiceId: selectedInvoice.id,
      invoiceNumber: selectedInvoice.invoiceNumber,
      pelangganId: selectedInvoice.pelangganId || '',
      customerName: selectedInvoice.customerName,
      penjualId: selectedInvoice.penjualIds?.[0] || '',
      sellerName: selectedInvoice.sellerNames?.[0] || '',
      paymentDate,
      amountPaid: parsedAmount,
      amountInWords: liveTerbilang,
      paymentMethodId: methodMaster?.id || '',
      paymentMethodName: methodMaster?.name || paymentMethod,
      paymentType,
      description:
        description.trim() ||
        `Pembayaran ${paymentType === 'PELUNASAN' ? 'Pelunasan' : paymentType === 'DP' ? 'Uang Muka (DP)' : 'Sebagian'} Invoice ${selectedInvoice.invoiceNumber}`,
      attachmentUrl: trimmedUrl || undefined,
      createdBy: userUid || 'system',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    setSaving(true);
    try {
      await onIssueReceiptAndSyncInvoice(newReceipt, updatedInvoice, updatedTransactions);
      setIssueModalOpen(false);
      setPreviewReceipt(newReceipt);
    } catch (err) {
      console.error('[ReceiptsPage] Gagal menerbitkan kwitansi:', err);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (deleting || !deleteTarget || !onDeleteReceiptAndRollbackInvoice) return;
    const inv = invoicesById.get(deleteTarget.invoiceId) || null;

    let rolledBackInvoice: ConsolidatedInvoice | null = null;
    let rolledBackTxs: ReceiptInvoiceTxPatch[] = [];

    if (inv) {
      const nextPaid = Math.max(0, inv.paidAmount - deleteTarget.amountPaid);
      const syncPayload = buildInvoiceSyncPayload(inv, nextPaid, inv.paymentMethod);
      rolledBackInvoice = syncPayload.updatedInvoice;
      rolledBackTxs = syncPayload.updatedTransactions;
    }

    setDeleting(true);
    try {
      await onDeleteReceiptAndRollbackInvoice(deleteTarget, rolledBackInvoice, rolledBackTxs);
      if (previewReceipt?.id === deleteTarget.id) setPreviewReceipt(null);
      setDeleteTarget(null);
    } catch (err) {
      console.error('[ReceiptsPage] Gagal menghapus kwitansi:', err);
    } finally {
      setDeleting(false);
    }
  };

  const customerFilterOptions = useMemo<SearchableOption[]>(() => {
    const names = new Set<string>();
    data.masterItems
      .filter((m) => m.kind === 'customer' && m.active)
      .forEach((m) => {
        if (m.name.trim()) names.add(m.name.trim());
      });
    receipts.forEach((r) => {
      if (r.customerName?.trim()) names.add(r.customerName.trim());
    });
    return [
      { value: 'ALL', label: 'Semua Pelanggan' },
      ...Array.from(names)
        .sort((a, b) => a.localeCompare(b))
        .map((n) => ({ value: n, label: n })),
    ];
  }, [data.masterItems, receipts]);

  const receiptFilterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'customer',
        label: 'Pelanggan',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari pelanggan...',
        span: 2,
        options: customerFilterOptions,
      },
      {
        key: 'paymentType',
        label: 'Jenis Pembayaran',
        type: 'select',
        defaultValue: 'ALL',
        placeholder: 'Semua Jenis',
        searchable: false,
        options: [
          { value: 'ALL', label: 'Semua Jenis' },
          { value: 'PELUNASAN', label: 'Pelunasan (Lunas)' },
          { value: 'DP', label: 'Uang Muka (DP)' },
          { value: 'SEBAGIAN', label: 'Sebagian' },
        ],
      },
      {
        key: 'paymentMethod',
        label: 'Metode Pembayaran',
        type: 'select',
        defaultValue: 'ALL',
        placeholder: 'Semua Metode',
        options: [
          { value: 'ALL', label: 'Semua Metode' },
          ...paymentMethodOptions,
        ],
      },
    ],
    [paymentMethodOptions, customerFilterOptions]
  );

  const filteredReceipts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = receipts.filter((r) => {
      if (
        customerFilter !== 'ALL' &&
        (r.customerName || '').trim().toLowerCase() !== customerFilter.toLowerCase()
      ) {
        return false;
      }
      if (typeFilter !== 'ALL' && r.paymentType !== typeFilter) return false;
      if (
        methodFilter !== 'ALL' &&
        (r.paymentMethodName || '').toLowerCase() !== methodFilter.toLowerCase()
      ) {
        return false;
      }
      if (!isWithinDateRange(r.paymentDate, dateFrom, dateTo)) return false;
      if (!q) return true;
      return (
        r.receiptNumber.toLowerCase().includes(q) ||
        r.invoiceNumber.toLowerCase().includes(q) ||
        (r.customerName || '').toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.paymentMethodName || '').toLowerCase().includes(q)
      );
    });
    return list.sort((a, b) => {
      switch (sortPreset) {
        case 'date_asc':
          return (a.paymentDate || '').localeCompare(b.paymentDate || '');
        case 'amount_desc':
          return b.amountPaid - a.amountPaid;
        case 'amount_asc':
          return a.amountPaid - b.amountPaid;
        case 'name_asc':
          return (a.customerName || '').localeCompare(b.customerName || '');
        case 'name_desc':
          return (b.customerName || '').localeCompare(a.customerName || '');
        default:
          return (
            (b.paymentDate || '').localeCompare(a.paymentDate || '') ||
            (b.createdAt || '').localeCompare(a.createdAt || '')
          );
      }
    });
  }, [receipts, search, customerFilter, typeFilter, methodFilter, dateFrom, dateTo, sortPreset]);

  // KPIs — dynamically synced with active filters
  const kpis = useMemo(() => {
    let totalAmount = 0;
    let pelunasanCount = 0;
    let pelunasanAmount = 0;
    let partialCount = 0;
    let partialAmount = 0;

    for (const r of filteredReceipts) {
      totalAmount += r.amountPaid;
      if (r.paymentType === 'PELUNASAN') {
        pelunasanCount += 1;
        pelunasanAmount += r.amountPaid;
      } else {
        partialCount += 1;
        partialAmount += r.amountPaid;
      }
    }
    return {
      totalCount: filteredReceipts.length,
      totalAmount,
      pelunasanCount,
      pelunasanAmount,
      partialCount,
      partialAmount,
    };
  }, [filteredReceipts]);

  const resetReceiptFilters = () => {
    setCustomerFilter('ALL');
    setTypeFilter('ALL');
    setMethodFilter('ALL');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setSortPreset('date_desc');
  };

  const openActionPopup = (e: React.MouseEvent<HTMLButtonElement>, receipt: Receipt) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 228;
    const menuHeight = role === 'management' ? 280 : 230;
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < menuHeight + 16 && rect.top > menuHeight;
    const top = openUp ? Math.max(12, rect.top - menuHeight - 6) : rect.bottom + 6;
    const left = Math.max(12, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12));
    setActionMenu({
      receipt,
      top,
      left,
      origin: openUp ? 'bottom right' : 'top right',
    });
  };

  // Print A5/A4 via existing PrintPreviewModal (inherits Template Dokumen Kop/Logo/Footer)
  const handlePrintReceipt = (receipt: Receipt, paperSize: 'A5' | 'A4' = 'A5') => {
    const linkedInv = invoicesById.get(receipt.invoiceId);
    const customerName = receipt.customerName || 'Pelanggan';
    const cust = resolveCustomerInfo(receipt.pelangganId, customerName);
    const remainingAfter = linkedInv ? Math.max(0, linkedInv.remainingAmount) : 0;
    const tone = receipt.paymentType === 'PELUNASAN' ? 'green' : 'amber';

    openPrintPreview({
      title: 'KWITANSI PEMBAYARAN RESMI',
      subtitle: `${receipt.receiptNumber} · Ref. ${receipt.invoiceNumber}`,
      periodLabel: `Tanggal Bayar: ${formatDateID(receipt.paymentDate)}`,
      mode: 'detail',
      paperSize,
      orientation: paperSize === 'A5' ? 'landscape' : 'portrait',
      statusStamp: {
        label: receipt.paymentType === 'PELUNASAN' ? 'LUNAS' : receipt.paymentType,
        tone,
      },
      detailFields: [
        { label: 'Nomor Kwitansi', value: receipt.receiptNumber, mono: true },
        { label: 'Referensi Invoice', value: receipt.invoiceNumber || '-', mono: true },
        {
          label: 'Telah Terima Dari',
          value: cust.parameter ? `${customerName} (${cust.parameter})` : customerName,
        },
        ...(cust.detail ? [{ label: 'Detail Pelanggan', value: cust.detail }] : []),
        { label: 'Tanggal Pembayaran', value: formatDateID(receipt.paymentDate) },
        {
          label: 'Jenis & Metode Bayar',
          value: `${PAYMENT_TYPE_LABELS[receipt.paymentType].label} · ${receipt.paymentMethodName || 'Cash'}`,
        },
        { label: 'Terbilang', value: `"${receipt.amountInWords || toTerbilangRupiah(receipt.amountPaid)}"` },
      ],
      columns: [
        { key: 'desc', label: 'Untuk Pembayaran / Keterangan' },
        { key: 'amount', label: 'Nominal Diterima', align: 'right', numeric: true },
      ],
      rows: [
        {
          desc: receipt.description || `Pembayaran Invoice ${receipt.invoiceNumber}`,
          amount: formatIDR(receipt.amountPaid),
        },
      ],
      totals: [
        { label: 'Nominal Diterima', value: formatIDR(receipt.amountPaid), emphasis: 'positive' },
        ...(linkedInv
          ? [
              { label: 'Total Tagihan Invoice', value: formatIDR(linkedInv.totalAmount) },
              {
                label: 'Sisa Tagihan Invoice',
                value: formatIDR(remainingAfter),
                emphasis: remainingAfter > 0 ? ('accent' as const) : ('positive' as const),
              },
            ]
          : []),
      ],
      notes: [
        receipt.attachmentUrl ? `Bukti Transfer: ${receipt.attachmentUrl}` : '',
        documentTemplate.footerText || 'Kwitansi ini sah sebagai bukti pembayaran resmi.',
      ]
        .filter(Boolean)
        .join('\n'),
      signatures: {
        leftTitle: 'Penyetor / Pelanggan',
        leftName: customerName,
        rightTitle: 'Penerima / Kasir',
        rightName: documentTemplate.companyName || data.tenant.farmName || userName,
      },
    });
  };

  // Download PNG via html2canvas (scale 3) from Preview Card
  const handleDownloadPng = async (receipt: Receipt) => {
    if (!previewCardRef.current) {
      setPreviewReceipt(receipt);
      notify.info('Membuka pratinjau kwitansi — klik Download PNG pada pratinjau.');
      return;
    }
    setExportingPng(true);
    try {
      const canvas = await html2canvas(previewCardRef.current, {
        scale: 3,
        useCORS: true,
        backgroundColor: '#FFFFFF',
        logging: false,
      });
      const safeNo = receipt.receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '-');
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png', 1.0);
      link.download = `Kwitansi_${safeNo}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      notify.success(`Kwitansi PNG (${receipt.receiptNumber}) berhasil diunduh!`);
    } catch {
      notify.error('Gagal mengekspor Kwitansi ke PNG.');
    } finally {
      setExportingPng(false);
    }
  };

  // Download PDF A5 Landscape via jsPDF directly (client-side, Spark free)
  const handleDownloadPdf = async (receipt: Receipt) => {
    setExportingPdf(true);
    try {
      const linkedInv = invoicesById.get(receipt.invoiceId);
      const customerName = receipt.customerName || 'Pelanggan';
      const cust = resolveCustomerInfo(receipt.pelangganId, customerName);
      const remainingAfter = linkedInv ? Math.max(0, linkedInv.remainingAmount) : 0;

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a5' });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const margin = 12;

      // Kop Dokumen
      doc.setFillColor(11, 61, 44);
      doc.rect(0, 0, pageW, 24, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.text(documentTemplate.companyName || data.tenant.farmName || 'FARMO HUB', margin, 11);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(215, 232, 222);
      const subKop = [documentTemplate.address || data.tenant.city, documentTemplate.phone]
        .filter(Boolean)
        .join(' · ');
      if (subKop) doc.text(subKop.slice(0, 80), margin, 17);

      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.text('KWITANSI PEMBAYARAN', pageW - margin, 11, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(243, 181, 98);
      doc.text(receipt.receiptNumber, pageW - margin, 17, { align: 'right' });

      // Body rows
      let y = 33;
      const drawRow = (label: string, val: string, bold = false) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(84, 103, 91);
        doc.text(label, margin, y);
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        doc.setTextColor(17, 28, 21);
        const wrapped = doc.splitTextToSize(val, pageW - margin * 2 - 44);
        doc.text(wrapped, margin + 42, y);
        y += Math.max(6.5, wrapped.length * 4.5 + 2);
      };

      drawRow(
        'Telah Terima Dari',
        cust.parameter ? `${customerName} (${cust.parameter})` : customerName,
        true
      );
      if (cust.detail) {
        drawRow('Detail Pelanggan', cust.detail);
      }
      drawRow('Uang Sejumlah', `"${receipt.amountInWords || toTerbilangRupiah(receipt.amountPaid)}"`, true);
      drawRow('Untuk Pembayaran', receipt.description || `Pembayaran Invoice ${receipt.invoiceNumber}`);
      drawRow(
        'Ref. Invoice / Metode',
        `${receipt.invoiceNumber} · ${PAYMENT_TYPE_LABELS[receipt.paymentType].label} (${receipt.paymentMethodName || 'Cash'})`
      );
      if (linkedInv) {
        drawRow(
          'Status Sisa Tagihan',
          remainingAfter > 0
            ? `Sisa Tagihan Invoice: ${formatIDR(remainingAfter)}`
            : 'LUNAS (Sisa Rp 0)',
          true
        );
      }

      // Highlight Nominal Box
      const boxY = Math.min(pageH - 42, y + 3);
      doc.setFillColor(237, 245, 240);
      doc.setDrawColor(11, 93, 42);
      doc.setLineWidth(0.5);
      doc.roundedRect(margin, boxY, 82, 16, 2.5, 2.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(84, 103, 91);
      doc.text('NOMINAL DITERIMA:', margin + 4, boxY + 5.5);
      doc.setFontSize(13);
      doc.setTextColor(11, 93, 42);
      doc.text(formatIDR(receipt.amountPaid), margin + 4, boxY + 12.5);

      // Right Signature Block
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(60, 72, 65);
      doc.text(
        `${data.tenant.city || 'Indonesia'}, ${formatDateID(receipt.paymentDate)}`,
        pageW - margin,
        boxY + 2,
        { align: 'right' }
      );
      doc.text('Penerima,', pageW - margin - 18, boxY + 7, { align: 'center' });
      doc.setDrawColor(180, 192, 185);
      doc.line(pageW - margin - 38, boxY + 21, pageW - margin, boxY + 21);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(17, 28, 21);
      doc.text(
        documentTemplate.companyName || data.tenant.farmName || userName,
        pageW - margin - 19,
        boxY + 25.5,
        { align: 'center' }
      );

      // Footer
      doc.setDrawColor(226, 232, 229);
      doc.line(margin, pageH - 10, pageW - margin, pageH - 10);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(110, 125, 115);
      doc.text(
        documentTemplate.footerText || `Dicetak resmi oleh FARMO HUB — ${data.tenant.farmName}`,
        margin,
        pageH - 5.5
      );

      const safeNo = receipt.receiptNumber.replace(/[^a-zA-Z0-9_-]/g, '_');
      doc.save(`Kwitansi_${safeNo}.pdf`);
      notify.success(`Kwitansi PDF (${receipt.receiptNumber}) berhasil diunduh.`);
    } catch {
      notify.error('Gagal membuat PDF Kwitansi.');
    } finally {
      setExportingPdf(false);
    }
  };

  const openWaForReceipt = (receipt: Receipt) => {
    const linkedInv = invoicesById.get(receipt.invoiceId);
    const customerName = receipt.customerName || 'Pelanggan';
    const cust = resolveCustomerInfo(receipt.pelangganId, customerName);
    const msg = buildReceiptWaMessage({
      farmName: documentTemplate.companyName || data.tenant.farmName || 'FARMO HUB',
      receipt,
      customerName,
      paymentMethodName: receipt.paymentMethodName || 'Cash',
      remainingAfterReceipt: linkedInv ? Math.max(0, linkedInv.remainingAmount) : 0,
    });
    setWaPreview({
      title: 'Kirim Kwitansi Resmi via WhatsApp',
      subtitle: `${receipt.receiptNumber} · ${customerName}`,
      recipientName: customerName,
      phone: cust.phone || linkedInv?.customerPhone || '',
      message: msg,
    });
  };

  const resolvedLogoSrc = normalizePublicImageUrl(documentTemplate.logoUrl);

  return (
    <div className="space-y-5">
      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4">
          <div className="text-xs text-[#627569] dark:text-[#96B09F] flex items-center gap-1.5">
            <ReceiptIcon className="w-3.5 h-3.5 text-[#0B5D2A]" />
            Total Kwitansi Terbit
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#111C15] dark:text-white mt-1">
            {kpis.totalCount}
          </div>
          <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
            Penomoran otomatis gap-filling
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4">
          <div className="text-xs text-[#627569] dark:text-[#96B09F] flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-[#0B5D2A]" />
            Total Dana Diterima
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] mt-1">
            {formatIDR(kpis.totalAmount)}
          </div>
          <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
            Tersinkron ke Kas &amp; Piutang
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4">
          <div className="text-xs text-[#627569] dark:text-[#96B09F] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D2A]" />
            Pelunasan Penuh
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#111C15] dark:text-white mt-1">
            {formatIDR(kpis.pelunasanAmount)}
          </div>
          <div className="text-[11px] text-[#0B5D2A] dark:text-[#86EFAC] font-medium mt-0.5">
            {kpis.pelunasanCount} kwitansi pelunasan
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4">
          <div className="text-xs text-[#627569] dark:text-[#96B09F] flex items-center gap-1.5">
            <Banknote className="w-3.5 h-3.5 text-[#D98A36]" />
            DP / Pembayaran Sebagian
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#A86217] dark:text-[#F3B562] mt-1">
            {formatIDR(kpis.partialAmount)}
          </div>
          <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
            {kpis.partialCount} kwitansi termin / DP
          </div>
        </div>
      </div>

      {/* Main Receipts Register Card */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8E5] dark:border-[#1E3328] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#111C15] dark:text-white flex items-center gap-2">
              <ReceiptIcon className="w-4 h-4 text-[#0B5D2A]" />
              Buku Kwitansi Pembayaran Resmi
            </h2>
            <p className="text-xs text-[#627569] dark:text-[#96B09F] mt-0.5">
              Terhubung otomatis 2 arah dengan Invoice, Transaksi PJL, Piutang, Saldo Kas &amp; Template Dokumen
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ExcelToolbarMenu
              allowImport={false}
              filteredCount={filteredReceipts.length}
              onExportFiltered={() =>
                exportDatasetToExcel(
                  'Daftar_Kwitansi_Resmi',
                  'Kwitansi',
                  filteredReceipts.map((r) => ({
                    No_Kwitansi: r.receiptNumber,
                    Tanggal_Bayar: r.paymentDate,
                    No_Invoice: r.invoiceNumber,
                    Pelanggan: r.customerName || '',
                    Tipe: r.paymentType,
                    Metode: r.paymentMethodName || 'Cash',
                    Nominal_Rp: r.amountPaid,
                    Terbilang: r.amountInWords,
                    Keterangan: r.description,
                    Link_Bukti: r.attachmentUrl || '',
                  }))
                )
              }
            />
            {role !== 'investor' && onIssueReceiptAndSyncInvoice && (
              <RippleButton
                type="button"
                onClick={openNewReceiptModal}
                className="px-4 py-2 text-xs"
              >
                <Plus className="w-4 h-4" />
                Terbitkan Kwitansi
              </RippleButton>
            )}
          </div>
        </div>

        {/* Compact Filter Toolbar */}
        <div className="p-3 bg-[#FAFBF9] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328]">
          <CompactFilterToolbar
            ariaLabel="Filter Daftar Kwitansi"
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Cari no. kwitansi, no. invoice, pelanggan, metode..."
            sortOptions={RECEIPT_SORT_OPTIONS}
            sortValue={sortPreset}
            defaultSortValue="date_desc"
            onSortChange={setSortPreset}
            filters={receiptFilterFields}
            values={{
              customer: customerFilter,
              paymentType: typeFilter,
              paymentMethod: methodFilter,
            }}
            onApplyAll={({ values: next, dateFrom: df, dateTo: dt }) => {
              setCustomerFilter(next.customer || 'ALL');
              setTypeFilter((next.paymentType as 'ALL' | ReceiptPaymentType) || 'ALL');
              setMethodFilter(next.paymentMethod || 'ALL');
              setDateFrom(df);
              setDateTo(dt);
            }}
            onResetFilters={resetReceiptFilters}
            showDateRange
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDateRangeChange={({ dateFrom: df, dateTo: dt }) => {
              setDateFrom(df);
              setDateTo(dt);
            }}
            resultCount={filteredReceipts.length}
            totalCount={receipts.length}
            countLabel="kwitansi"
            className="border-0 shadow-none bg-transparent dark:bg-transparent px-1 py-0"
          />
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] text-[#54675B] dark:text-[#96B09F]">
              <tr>
                <th className="px-4 py-3 font-semibold">No. Kwitansi &amp; Tgl</th>
                <th className="px-4 py-3 font-semibold">Pelanggan &amp; Ref. Invoice</th>
                <th className="px-4 py-3 font-semibold">Jenis &amp; Metode</th>
                <th className="px-4 py-3 font-semibold text-right">Nominal Diterima</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
              {filteredReceipts.map((r) => {
                const badge = PAYMENT_TYPE_LABELS[r.paymentType] || PAYMENT_TYPE_LABELS.PELUNASAN;
                const cust = resolveCustomerInfo(r.pelangganId, r.customerName || '');
                const isMenuOpen = actionMenu?.receipt.id === r.id;
                return (
                  <tr
                    key={r.id}
                    className="hover:bg-[#FAFBF9] dark:hover:bg-[#13251B]/60 transition-colors"
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setPreviewReceipt(r)}
                        className="font-mono font-bold text-[#0B5D2A] dark:text-[#86EFAC] hover:underline text-left"
                      >
                        {r.receiptNumber}
                      </button>
                      <div className="text-[11px] text-[#627569] dark:text-[#96B09F] tabular-nums mt-0.5">
                        {formatDateID(r.paymentDate)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#111C15] dark:text-white">
                          {r.customerName}
                        </span>
                        {cust.parameter && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[#EDF3EF] dark:bg-[#15291E] text-[#0B5D2A] dark:text-[#86EFAC]">
                            <Tag className="w-2.5 h-2.5" />
                            {cust.parameter}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#627569] dark:text-[#96B09F] flex flex-wrap items-center gap-x-2 mt-0.5">
                        <span className="font-mono font-semibold text-[#3C5043] dark:text-[#B8CEC0]">
                          Ref: {r.invoiceNumber || '-'}
                        </span>
                        <span className="truncate max-w-[260px]">{r.description}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
                        {r.paymentMethodName || 'Cash'}
                        {r.attachmentUrl && (
                          <a
                            href={r.attachmentUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ml-2 inline-flex items-center gap-0.5 text-[#0B5D2A] hover:underline"
                          >
                            <Link2 className="w-3 h-3" />
                            Bukti
                          </a>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC] text-sm">
                        {formatIDR(r.amountPaid)}
                      </div>
                      <div className="text-[10px] italic text-[#627569] dark:text-[#96B09F] max-w-[220px] truncate ml-auto">
                        {r.amountInWords || toTerbilangRupiah(r.amountPaid)}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewReceipt(r)}
                          className="p-1.5 rounded-lg text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20]"
                          title="Pratinjau Kwitansi"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          transition={SPRING_TACTILE}
                          onClick={(e) => openActionPopup(e, r)}
                          aria-label={`Menu aksi untuk ${r.receiptNumber}`}
                          aria-expanded={isMenuOpen}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            isMenuOpen
                              ? 'border-[#0B5D2A] bg-emerald-50 text-[#0B5D2A] dark:bg-[#0B5D2A]/25 dark:text-[#86EFAC]'
                              : 'border-[#E2E8E5] dark:border-[#1E3328] text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20]'
                          }`}
                          title="Aksi Kwitansi"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </motion.button>
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredReceipts.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-4">
                    <FilterEmptyState
                      title="Tidak ada Kwitansi ditemukan"
                      description={
                        receipts.length === 0
                          ? 'Belum ada Kwitansi terbit. Klik "+ Terbitkan Kwitansi" atau tandai Invoice sebagai Lunas / Sebagian untuk menerbitkan kwitansi otomatis.'
                          : 'Tidak ada Kwitansi yang sesuai dengan pencarian atau filter Anda.'
                      }
                      onReset={receipts.length > 0 ? resetReceiptFilters : undefined}
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Portal Action Popup (•••) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {actionMenu && (
              <motion.div
                ref={actionMenuRef}
                initial={{ opacity: 0, scale: 0.94, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: -4 }}
                transition={{ duration: DURATION_UI, ease: EASE_IOS }}
                style={{
                  position: 'fixed',
                  top: actionMenu.top,
                  left: actionMenu.left,
                  transformOrigin: actionMenu.origin,
                  zIndex: 80,
                }}
                className="w-[228px] rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] shadow-xl p-1.5 text-xs"
              >
                <div className="px-2.5 py-1.5 border-b border-[#EDF2EF] dark:border-[#1B2F24] mb-1">
                  <div className="font-mono font-bold text-[#0B5D2A] dark:text-[#86EFAC] truncate">
                    {actionMenu.receipt.receiptNumber}
                  </div>
                  <div className="text-[10px] text-[#627569] dark:text-[#96B09F] truncate">
                    {actionMenu.receipt.customerName} · {formatIDR(actionMenu.receipt.amountPaid)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenu.receipt;
                    setActionMenu(null);
                    setPreviewReceipt(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20]"
                >
                  <Eye className="w-3.5 h-3.5 text-[#54675B]" />
                  <span>Pratinjau Kwitansi</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenu.receipt;
                    setActionMenu(null);
                    handlePrintReceipt(target, 'A5');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20]"
                >
                  <Printer className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  <span>Cetak Resmi (A5)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenu.receipt;
                    setActionMenu(null);
                    handlePrintReceipt(target, 'A4');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20]"
                >
                  <FileText className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  <span>Cetak Resmi (A4)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenu.receipt;
                    setActionMenu(null);
                    void handleDownloadPdf(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20]"
                >
                  <FileDown className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  <span>Download PDF (A5)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenu.receipt;
                    setActionMenu(null);
                    openWaForReceipt(target);
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left font-semibold text-[#0B5D2A] dark:text-[#86EFAC] hover:bg-emerald-50 dark:hover:bg-[#0B5D2A]/25"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Kirim Kwitansi via WA</span>
                </button>

                {actionMenu.receipt.attachmentUrl && (
                  <a
                    href={actionMenu.receipt.attachmentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setActionMenu(null)}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[#111C15] dark:text-white hover:bg-[#F3F7F5] dark:hover:bg-[#162B20]"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#D98A36]" />
                    <span>Buka Link Bukti Drive</span>
                  </a>
                )}

                {role === 'management' && onDeleteReceiptAndRollbackInvoice && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = actionMenu.receipt;
                      setActionMenu(null);
                      setDeleteTarget(target);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left font-semibold text-[#D92D20] dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/35 mt-1 border-t border-[#EDF2EF] dark:border-[#1B2F24] pt-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus &amp; Rollback Invoice</span>
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Modal: + Terbitkan Kwitansi */}
      <Modal
        open={issueModalOpen}
        onClose={() => {
          if (!saving) setIssueModalOpen(false);
        }}
        title="Terbitkan Kwitansi Pembayaran Baru"
        subtitle="Otomatis menyinkronkan Invoice, Transaksi PJL, Piutang & Saldo Kas"
        maxWidth="lg"
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <div className="text-[#627569] dark:text-[#96B09F]">Nomor Kwitansi Otomatis (Gap-Filling)</div>
              <div className="font-mono font-bold text-sm text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                {generatedNumber.receiptNumber}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[#627569] dark:text-[#96B09F]">Periode</div>
              <div className="font-mono font-semibold text-[#111C15] dark:text-white mt-0.5">
                {generatedNumber.periodKey}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
              Pilih Invoice Referensi <span className="text-rose-600">*</span>
            </label>
            <SearchableDropdown
              value={selectedInvoiceId}
              onChange={(id) => {
                const inv = invoicesById.get(id);
                if (inv) prepareFormForInvoice(inv);
              }}
              placeholder="Pilih invoice pelanggan..."
              searchPlaceholder="Cari nomor invoice atau pelanggan..."
              options={invoiceOptions}
            />
            {selectedInvoice && (() => {
              const cust = resolveCustomerInfo(selectedInvoice.pelangganId, selectedInvoice.customerName);
              return (
                <div className="mt-2 rounded-xl border border-[#DCE5E0] dark:border-[#1E3328] bg-[#FAFDFB] dark:bg-[#0B1711] p-3 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-semibold text-[#111C15] dark:text-white">
                      <span>{selectedInvoice.customerName}</span>
                      {cust.parameter && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#EDF3EF] dark:bg-[#15291E] text-[#0B5D2A] dark:text-[#86EFAC]">
                          <Tag className="w-2.5 h-2.5" />
                          {cust.parameter}
                        </span>
                      )}
                    </div>
                    <span className="font-mono tabular-nums text-[11px] font-bold text-[#A86217] dark:text-[#F3B562]">
                      Sisa Tagihan: {formatIDR(selectedInvoice.remainingAmount)}
                    </span>
                  </div>
                  {cust.detail && (
                    <div className="text-[11px] text-[#54675B] dark:text-[#96B09F]">
                      Detail Pelanggan: {cust.detail}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-4 text-[11px] text-[#627569] dark:text-[#96B09F] tabular-nums">
                    <span>Total Invoice: {formatIDR(selectedInvoice.totalAmount)}</span>
                    <span>Sudah Dibayar: {formatIDR(selectedInvoice.paidAmount)}</span>
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
                Tanggal Pembayaran
              </label>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0]">
                  Nominal Diterima (Rp) <span className="text-rose-600">*</span>
                </label>
                {selectedInvoice && selectedInvoice.remainingAmount > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        handleAmountChange(
                          String(
                            applyRounding(
                              selectedInvoice.remainingAmount / 2,
                              numberFormat.currencyDecimals,
                              numberFormat.roundingMode
                            )
                          )
                        )
                      }
                      className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#F2F6F4] dark:bg-[#13261C] text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15]"
                    >
                      50%
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAmountChange(String(selectedInvoice.remainingAmount))}
                      className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 dark:bg-[#0B5D2A]/25 text-[#0B5D2A] dark:text-[#86EFAC]"
                    >
                      Lunasi Sisa
                    </button>
                  </div>
                )}
              </div>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                value={amountInput}
                onChange={(e) => handleAmountChange(e.target.value)}
                placeholder={currencyPlaceholder}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
          </div>

          {/* Live Terbilang Rupiah */}
          <div className="rounded-xl bg-emerald-50/70 dark:bg-[#0B5D2A]/15 border border-emerald-200/80 dark:border-[#1E3328] px-3.5 py-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
              Terbilang Otomatis
            </div>
            <div className="text-xs font-semibold italic text-[#111C15] dark:text-white mt-0.5">
              "{liveTerbilang}"
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
                Jenis Pembayaran
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(['DP', 'SEBAGIAN', 'PELUNASAN'] as const).map((t) => (
                  <motion.button
                    key={t}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={() => setPaymentType(t)}
                    className={`px-2 py-2 rounded-xl text-[11px] font-bold border transition-colors ${
                      paymentType === t
                        ? 'border-[#0B5D2A] bg-[#0B5D2A] text-white'
                        : 'border-[#DCE5E0] dark:border-[#1E3328] text-[#54675B] dark:text-[#96B09F]'
                    }`}
                  >
                    {t}
                  </motion.button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
                Metode Pembayaran
              </label>
              <SearchableDropdown
                value={paymentMethod}
                onChange={(v) => setPaymentMethod(v as PaymentMethod)}
                searchPlaceholder="Cari metode..."
                options={paymentMethodOptions}
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
              Untuk Pembayaran / Keterangan
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contoh: Pelunasan Invoice INV/2026/001 pengiriman jamur tiram"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
              Link Bukti Transfer (Opsional · URL Google Drive)
            </label>
            <input
              type="url"
              value={attachmentUrl}
              onChange={(e) => setAttachmentUrl(e.target.value)}
              placeholder="https://drive.google.com/file/d/..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
            />
            <p className="text-[10.5px] text-[#627569] dark:text-[#96B09F] mt-1">
              Hemat kuota Spark: simpan link Google Drive (bukan upload file gambar ke database).
            </p>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#E2E8E5] dark:border-[#1E3328]">
            <button
              type="button"
              disabled={saving}
              onClick={() => setIssueModalOpen(false)}
              className="px-4 py-2 rounded-xl text-sm font-semibold text-[#54675B] hover:bg-[#F2F6F4]"
            >
              Batal
            </button>
            <RippleButton
              type="button"
              disabled={saving || !selectedInvoice || parsedAmount <= 0}
              onClick={handleSubmitReceipt}
              className="px-5 py-2.5 text-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              {saving ? 'Menerbitkan...' : 'Terbitkan Kwitansi & Sinkron'}
            </RippleButton>
          </div>
        </div>
      </Modal>

      {/* Modal: Pratinjau Kwitansi Resmi (Template Dokumen Kop/Logo/Footer) */}
      <Modal
        open={Boolean(previewReceipt)}
        onClose={() => setPreviewReceipt(null)}
        title="Pratinjau Kwitansi Pembayaran Resmi"
        subtitle={previewReceipt?.receiptNumber || ''}
        maxWidth="xl"
      >
        {previewReceipt && (() => {
          const linkedInv = invoicesById.get(previewReceipt.invoiceId);
          const cust = resolveCustomerInfo(previewReceipt.pelangganId, previewReceipt.customerName || '');
          const remainingAfter = linkedInv ? Math.max(0, linkedInv.remainingAmount) : 0;

          return (
            <div className="space-y-4">
              {/* Printable & PNG Capture Surface */}
              <div
                ref={previewCardRef}
                className="rounded-2xl border border-[#DCE5E0] bg-white text-[#111C15] overflow-hidden shadow-xs"
              >
                {/* Kop Surat from Template Dokumen */}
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
                          width: Math.min(60, documentTemplate.logoSizePx),
                          height: Math.min(60, documentTemplate.logoSizePx),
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
                        {[
                          documentTemplate.address || data.tenant.city,
                          documentTemplate.phone,
                          documentTemplate.email,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-xs font-extrabold tracking-[0.14em] uppercase text-[#0B5D2A]">
                      KWITANSI PEMBAYARAN
                    </div>
                    <div className="font-mono text-sm font-bold text-[#111C15] mt-0.5">
                      {previewReceipt.receiptNumber}
                    </div>
                    <div className="mt-1.5 inline-flex items-center px-2.5 py-0.5 rounded-lg border-2 border-[#0B5D2A] bg-emerald-50 text-[#0B5D2A] text-[10px] font-black tracking-widest">
                      {previewReceipt.paymentType === 'PELUNASAN' ? 'LUNAS' : previewReceipt.paymentType}
                    </div>
                  </div>
                </div>

                {/* Body */}
                <div className="p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-y-2.5 gap-x-4 text-sm">
                    <div className="text-xs font-semibold text-[#54675B]">Telah Terima Dari</div>
                    <div className="font-bold text-[#111C15] flex flex-wrap items-center gap-2">
                      <span>{previewReceipt.customerName}</span>
                      {cust.parameter && (
                        <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#EDF3EF] text-[#0B5D2A]">
                          {cust.parameter}
                        </span>
                      )}
                    </div>

                    {cust.detail && (
                      <>
                        <div className="text-xs font-semibold text-[#54675B]">Detail Pelanggan</div>
                        <div className="text-xs text-[#3C5043]">{cust.detail}</div>
                      </>
                    )}

                    <div className="text-xs font-semibold text-[#54675B]">Uang Sejumlah</div>
                    <div className="rounded-xl bg-[#F4F8F5] border border-[#DCE5E0] px-3.5 py-2 text-xs font-bold italic text-[#0B5D2A]">
                      "{previewReceipt.amountInWords || toTerbilangRupiah(previewReceipt.amountPaid)}"
                    </div>

                    <div className="text-xs font-semibold text-[#54675B]">Untuk Pembayaran</div>
                    <div className="text-sm text-[#111C15]">
                      {previewReceipt.description || `Pembayaran Invoice ${previewReceipt.invoiceNumber}`}
                    </div>

                    <div className="text-xs font-semibold text-[#54675B]">Referensi Invoice</div>
                    <div className="text-xs text-[#3C5043] flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-mono font-bold text-[#111C15]">
                        {previewReceipt.invoiceNumber || '-'}
                      </span>
                      <span>· Metode: {previewReceipt.paymentMethodName || 'Cash'}</span>
                      <span>· Tgl Bayar: {formatDateID(previewReceipt.paymentDate)}</span>
                    </div>

                    {linkedInv && (
                      <>
                        <div className="text-xs font-semibold text-[#54675B]">Status Tagihan Invoice</div>
                        <div className="text-xs font-semibold tabular-nums">
                          {remainingAfter > 0 ? (
                            <span className="text-[#A86217]">
                              Sisa Tagihan: {formatIDR(remainingAfter)} (dari Total {formatIDR(linkedInv.totalAmount)})
                            </span>
                          ) : (
                            <span className="text-[#0B5D2A]">
                              LUNAS PENUH (Total Invoice {formatIDR(linkedInv.totalAmount)})
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {/* Nominal Box & Signature Row */}
                  <div className="pt-4 border-t border-dashed border-[#DCE5E0] flex flex-wrap items-end justify-between gap-6">
                    <div className="rounded-2xl border-2 border-[#0B5D2A] bg-emerald-50/70 px-5 py-3.5 min-w-[230px]">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#3C5043]">
                        Nominal Diterima
                      </div>
                      <div className="text-2xl font-black font-mono tabular-nums text-[#0B5D2A] mt-0.5">
                        {formatIDR(previewReceipt.amountPaid)}
                      </div>
                    </div>

                    <div className="text-center text-xs min-w-[180px]">
                      <div className="text-[#54675B]">
                        {data.tenant.city || 'Indonesia'}, {formatDateID(previewReceipt.paymentDate)}
                      </div>
                      <div className="font-semibold text-[#3C5043] mt-0.5">Penerima,</div>
                      <div className="h-12" />
                      <div className="border-t border-[#CBD5CE] pt-1 font-bold text-[#111C15]">
                        ( {documentTemplate.companyName || data.tenant.farmName || userName} )
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#E2E8E5] flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#627569]">
                    <span>Dicetak resmi oleh FARMO HUB — {data.tenant.farmName}</span>
                    <span className="font-semibold text-[#0B5D2A]">
                      {documentTemplate.footerText || 'Bukti pembayaran sah.'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => openWaForReceipt(previewReceipt)}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-emerald-50 hover:bg-emerald-100 text-[#0B5D2A] border border-emerald-200 dark:bg-[#0B5D2A]/25 dark:text-[#86EFAC] dark:border-[#1E3A2A]"
                >
                  <MessageCircle className="w-4 h-4" />
                  Kirim via WhatsApp
                </motion.button>

                <div className="flex flex-wrap items-center gap-2">
                  <RippleButton
                    type="button"
                    variant="secondary"
                    onClick={() => handlePrintReceipt(previewReceipt, 'A5')}
                    className="px-3.5 py-2 text-xs sm:text-sm"
                  >
                    <Printer className="w-4 h-4 text-[#0B5D2A]" />
                    Cetak A5 / A4
                  </RippleButton>
                  <RippleButton
                    type="button"
                    variant="amber"
                    disabled={exportingPng}
                    onClick={() => handleDownloadPng(previewReceipt)}
                    className="px-3.5 py-2 text-xs sm:text-sm"
                  >
                    <ImageDown className="w-4 h-4" />
                    {exportingPng ? 'Membuat PNG...' : 'Download PNG'}
                  </RippleButton>
                  <RippleButton
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => handleDownloadPdf(previewReceipt)}
                    className="px-4 py-2 text-xs sm:text-sm"
                  >
                    <FileDown className="w-4 h-4" />
                    {exportingPdf ? 'Membuat PDF...' : 'Download PDF'}
                  </RippleButton>
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Modal: Konfirmasi Hapus & Rollback Invoice */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        title="Hapus Kwitansi & Rollback Pembayaran?"
        subtitle={deleteTarget?.receiptNumber || ''}
        maxWidth="md"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 text-xs text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                Menghapus kwitansi <strong className="font-mono">{deleteTarget.receiptNumber}</strong> senilai{' '}
                <strong className="font-mono">{formatIDR(deleteTarget.amountPaid)}</strong> akan otomatis{' '}
                <strong>mengurangi nominal terbayar pada Invoice {deleteTarget.invoiceNumber}</strong> &amp; transaksi PJL terkait, mengembalikan status Piutang secara akurat, dan mendaur ulang nomor urut kwitansi di periode yang sama.
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-[#54675B] hover:bg-[#F2F6F4]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4" />
                {deleting ? 'Memproses Rollback...' : 'Ya, Hapus & Rollback'}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <WhatsAppPreviewModal payload={waPreview} onClose={() => setWaPreview(null)} />
    </div>
  );
}
