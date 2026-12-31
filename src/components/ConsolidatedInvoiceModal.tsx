import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Calendar,
  CalendarClock,
  Check,
  CheckSquare,
  FileDown,
  FileStack,
  Filter,
  ImageDown,
  ListChecks,
  Receipt,
  RotateCcw,
  Sparkles,
  Square,
  UserCheck,
} from 'lucide-react';
import type {
  ConsolidatedInvoice,
  InvoiceSettlementStatus,
  PaymentMethod,
  PaymentStatus,
  Transaction,
  WorkspaceData,
} from '../types';
import { formatDateID, formatIDR, formatNumber, getTodayWIB } from '../utils/format';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
  resolveSellerName,
  resolveUnitSymbol,
} from '../utils/masterResolver';
import { getPaymentStatusMeta } from '../utils/paymentStatusHelper';
import {
  addDaysToIsoDate,
  formatDateDDMMYYYY,
  getNextAvailableInvoiceNumber,
  mergeTransactionsIntoInvoiceItems,
} from '../services/invoiceService';
import { SPRING_TACTILE } from '../utils/motion';
import { Modal } from './Modal';
import { SearchableDropdown, type SearchableOption } from './SearchableDropdown';
import { RippleButton } from './RippleButton';
import { notify } from './ToastHost';

export type PostIssueAction = 'preview' | 'pdf' | 'png';

interface ConsolidatedInvoiceModalProps {
  open: boolean;
  data: WorkspaceData;
  userUid: string;
  onClose: () => void;
  onCreate: (invoice: ConsolidatedInvoice) => Promise<void>;
  onCreatedAction?: (invoice: ConsolidatedInvoice, action: PostIssueAction) => void;
}

type DatePreset = 'today' | 'last7' | 'thisMonth' | 'manual';
type DuePresetDays = 0 | 7 | 14 | 30;
type PreviewTab = 'source' | 'merged';

function getDaysAgoWIB(daysAgo: number): string {
  return addDaysToIsoDate(getTodayWIB(), -daysAgo);
}

function isTxUtangCategory(tx: Transaction): boolean {
  if (tx.txCode === 'UTG') return true;
  if (tx.invoiceStatus === 'UTANG') return true;
  const lower = (tx.paymentStatus || '').toLowerCase();
  return lower.includes('utang') && !lower.includes('piutang');
}

export function ConsolidatedInvoiceModal({
  open,
  data,
  userUid,
  onClose,
  onCreate,
  onCreatedAction,
}: ConsolidatedInvoiceModalProps) {
  const today = getTodayWIB();
  const [customerKey, setCustomerKey] = useState('');
  const [sellerFilter, setSellerFilter] = useState('ALL');
  const [datePreset, setDatePreset] = useState<DatePreset>('thisMonth');
  const [dateFrom, setDateFrom] = useState(() => `${today.slice(0, 7)}-01`);
  const [dateTo, setDateTo] = useState(today);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [issueDate, setIssueDate] = useState(today);
  const [dueDate, setDueDate] = useState(() => addDaysToIsoDate(today, 7));
  const [activeDuePreset, setActiveDuePreset] = useState<DuePresetDays | null>(7);
  const [previewTab, setPreviewTab] = useState<PreviewTab>('source');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Transfer');
  const [notes, setNotes] = useState('');
  const [savingAction, setSavingAction] = useState<PostIssueAction | null>(null);

  const masterIndex = useMemo(() => buildMasterDataIndex(data.masterItems), [data.masterItems]);
  const allUnits = useMemo(() => data.units || [], [data.units]);
  const allSellers = useMemo(() => data.sellers || [], [data.sellers]);
  const activeSellers = useMemo(() => allSellers.filter((s) => s.isActive), [allSellers]);
  const kgUnitSymbol = useMemo(() => resolveUnitSymbol(allUnits, 'STN-001', 'Kg'), [allUnits]);

  const customers = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'customer' && m.active),
    [data.masterItems]
  );

  const paymentMethods = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'paymentMethod' && m.active),
    [data.masterItems]
  );

  const paymentStatuses = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'paymentStatus' && m.active),
    [data.masterItems]
  );

  // Eligible tx codes for customer invoice: PJL (sales), PTG (receivable), UTG (customer return/obligation)
  const isInvoiceableTx = (t: Transaction) =>
    t.txCode === 'PJL' || t.txCode === 'PTG' || t.txCode === 'UTG';

  // Filter 1: Active Master Data Customers (max 3 visible items via SearchableDropdown)
  const customerOptions = useMemo<SearchableOption[]>(() => {
    const opts: SearchableOption[] = customers.map((c) => {
      const unbilledCount = data.transactions.filter(
        (t) =>
          isInvoiceableTx(t) &&
          !t.invoiceId &&
          (t.customerId === c.id ||
            t.counterparty.trim().toLowerCase() === c.name.trim().toLowerCase())
      ).length;
      const phone = String(c.meta.phone || c.meta.whatsapp || c.meta.telepon || '').trim();
      const param = String(c.meta.parameter || c.meta.channel || 'Pelanggan').trim();
      const detail = String(c.meta.detail || c.meta.description || '').trim();
      return {
        value: c.id,
        label: c.name,
        subtitle: [
          param,
          detail ? detail.slice(0, 42) : phone || (c.meta.city ? String(c.meta.city) : ''),
          unbilledCount > 0 ? `${unbilledCount} trx siap tagih` : '0 trx belum ditagih',
        ]
          .filter(Boolean)
          .join(' · '),
        badge: c.code,
        keywords: `${c.code} ${c.name} ${phone} ${param} ${detail}`,
      };
    });

    // Include legacy unbilled PJL counterparties if not yet registered in Master Data
    const knownNames = new Set(customers.map((c) => c.name.trim().toLowerCase()));
    const knownIds = new Set(customers.map((c) => c.id));
    const extraCounterparties = new Map<string, number>();

    data.transactions.forEach((t) => {
      if (t.txCode !== 'PJL' || t.invoiceId) return;
      if (t.customerId && knownIds.has(t.customerId)) return;
      const name = (t.counterparty || '').trim();
      if (!name || knownNames.has(name.toLowerCase())) return;
      extraCounterparties.set(name, (extraCounterparties.get(name) || 0) + 1);
    });

    extraCounterparties.forEach((count, name) => {
      opts.push({
        value: `custom:${name}`,
        label: name,
        subtitle: `Pelanggan Umum · ${count} trx siap tagih`,
        badge: 'UMUM',
      });
    });

    return opts;
  }, [customers, data.transactions]);

  // Filter 2: Master Data Penjual (`sellers`, strictly separate from Data Pekerja)
  const sellerFilterOptions = useMemo<SearchableOption[]>(() => {
    const opts: SearchableOption[] = [
      {
        value: 'ALL',
        label: 'Semua Penjual',
        subtitle: 'Tampilkan transaksi dari seluruh penjual aktif',
        badge: 'ALL',
      },
    ];
    activeSellers.forEach((s) => {
      opts.push({
        value: s.id,
        label: s.name,
        subtitle: [s.roleLabel || 'Penjual', s.phone || ''].filter(Boolean).join(' · '),
        badge: s.code,
        keywords: `${s.code} ${s.name} ${s.roleLabel || ''} ${s.phone || ''}`,
      });
    });
    return opts;
  }, [activeSellers]);

  // Filter 3: Payment Status Options
  const paymentStatusFilterOptions = useMemo<SearchableOption[]>(() => {
    const base: SearchableOption[] = [
      {
        value: 'ALL',
        label: 'Semua Status',
        subtitle: 'Tampilkan seluruh status pembayaran',
        badge: 'ALL',
      },
      {
        value: 'SEMANTIC:PIUTANG',
        label: 'Belum Lunas',
        subtitle: 'Tagihan tempo / piutang belum dibayar',
        badge: 'PIUTANG',
        keywords: 'belum lunas piutang tempo unpaid',
      },
      {
        value: 'SEMANTIC:SEBAGIAN',
        label: 'Sebagian',
        subtitle: 'Sudah dibayar sebagian / cicilan / DP',
        badge: 'DP',
        keywords: 'sebagian cicilan dp partial',
      },
      {
        value: 'SEMANTIC:LUNAS',
        label: 'Lunas',
        subtitle: 'Transaksi sudah dibayar penuh',
        badge: 'LUNAS',
        keywords: 'lunas settled paid',
      },
      {
        value: 'SEMANTIC:UTANG',
        label: 'Utang',
        subtitle: 'Transaksi kewajiban / retur / utang',
        badge: 'UTANG',
        keywords: 'utang hutang kewajiban retur',
      },
    ];

    const existingLabels = new Set(base.map((b) => b.label.toLowerCase()));
    paymentStatuses.forEach((ps) => {
      const lower = ps.name.trim().toLowerCase();
      if (
        !existingLabels.has(lower) &&
        !['lunas', 'belum lunas', 'belum lunas / piutang', 'sebagian', 'utang'].includes(lower)
      ) {
        base.push({
          value: `MASTER:${ps.id}`,
          label: ps.name,
          subtitle: `Master Status (${ps.code})`,
          badge: ps.code,
          keywords: `${ps.code} ${ps.name}`,
        });
      }
    });

    return base;
  }, [paymentStatuses]);

  const selectedCustomer = useMemo(() => {
    if (!customerKey) return null;
    if (customerKey.startsWith('custom:')) {
      const name = customerKey.slice(7);
      return { id: '', name, code: 'UMUM', phone: '', channel: 'Pelanggan Umum', parameter: '', detail: '' };
    }
    const found = customers.find((c) => c.id === customerKey);
    if (!found) return null;
    return {
      id: found.id,
      name: found.name,
      code: found.code,
      phone: String(found.meta.phone || found.meta.whatsapp || found.meta.telepon || '').trim(),
      channel: String(found.meta.channel || 'Pelanggan'),
      parameter: String(found.meta.parameter || found.meta.channel || '').trim(),
      detail: String(found.meta.detail || found.meta.description || '').trim(),
    };
  }, [customerKey, customers]);

  const applyDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset === 'today') {
      setDateFrom(today);
      setDateTo(today);
    } else if (preset === 'last7') {
      setDateFrom(getDaysAgoWIB(6));
      setDateTo(today);
    } else if (preset === 'thisMonth') {
      setDateFrom(`${today.slice(0, 7)}-01`);
      setDateTo(today);
    }
  };

  const applyDuePreset = (days: DuePresetDays) => {
    setActiveDuePreset(days);
    setDueDate(addDaysToIsoDate(issueDate || today, days));
  };

  const handleIssueDateChange = (nextIssue: string) => {
    setIssueDate(nextIssue);
    if (activeDuePreset !== null && nextIssue) {
      setDueDate(addDaysToIsoDate(nextIssue, activeDuePreset));
    }
  };

  const handleResetFilters = () => {
    setSellerFilter('ALL');
    setStatusFilter('ALL');
    setDatePreset('thisMonth');
    setDateFrom(`${today.slice(0, 7)}-01`);
    setDateTo(today);
    setPreviewTab('source');
    notify.info('Filter penerbitan invoice direset ke Bulan Ini · Semua Penjual · Semua Status.');
  };

  // Reset form cleanly when modal opens
  useEffect(() => {
    if (!open) return;
    const latestUnbilled = [...data.transactions]
      .filter((t) => isInvoiceableTx(t) && !t.invoiceId)
      .sort((a, b) => b.date.localeCompare(a.date))[0];

    if (latestUnbilled) {
      const matchedCust = customers.find(
        (c) =>
          c.id === latestUnbilled.customerId ||
          c.name.trim().toLowerCase() === (latestUnbilled.counterparty || '').trim().toLowerCase()
      );
      setCustomerKey(
        matchedCust
          ? matchedCust.id
          : latestUnbilled.counterparty
            ? `custom:${latestUnbilled.counterparty}`
            : customers[0]?.id || ''
      );
      const txMonthStart = `${latestUnbilled.date.slice(0, 7)}-01`;
      setDateFrom(txMonthStart);
      setDateTo(latestUnbilled.date >= today ? latestUnbilled.date : today);
      setDatePreset(latestUnbilled.date.slice(0, 7) === today.slice(0, 7) ? 'thisMonth' : 'manual');
    } else {
      setCustomerKey(customers[0]?.id || '');
      setDatePreset('thisMonth');
      setDateFrom(`${today.slice(0, 7)}-01`);
      setDateTo(today);
    }
    setSellerFilter('ALL');
    setStatusFilter('ALL');
    setIssueDate(today);
    setActiveDuePreset(7);
    setDueDate(addDaysToIsoDate(today, 7));
    setPreviewTab('source');
    setPaymentMethod(paymentMethods[0]?.name || 'Transfer');
    setNotes('');
  }, [open]);

  // Real-time 4-criteria filtered transactions + Anti Double-Billing (`!t.invoiceId`)
  const { eligibleTransactions, alreadyInvoicedCount } = useMemo(() => {
    if (!selectedCustomer || !dateFrom || !dateTo) {
      return { eligibleTransactions: [] as Transaction[], alreadyInvoicedCount: 0 };
    }
    const minD = dateFrom <= dateTo ? dateFrom : dateTo;
    const maxD = dateFrom <= dateTo ? dateTo : dateFrom;
    const targetNameLower = selectedCustomer.name.trim().toLowerCase();
    const selectedSellerObj =
      sellerFilter !== 'ALL' ? activeSellers.find((s) => s.id === sellerFilter) : undefined;

    const matchesStatusFilter = (tx: Transaction): boolean => {
      if (statusFilter === 'ALL') return true;
      const grp = classifyPaymentStatus(tx.paymentStatus, tx.paymentStatusId, masterIndex);
      const utangFlag = isTxUtangCategory(tx);
      if (statusFilter === 'SEMANTIC:LUNAS') return grp === 'settled';
      if (statusFilter === 'SEMANTIC:SEBAGIAN') return grp === 'partial';
      if (statusFilter === 'SEMANTIC:UTANG') return utangFlag && grp !== 'settled';
      if (statusFilter === 'SEMANTIC:PIUTANG') return grp === 'unpaid' && !utangFlag;
      if (statusFilter.startsWith('MASTER:')) {
        const masterId = statusFilter.slice(7);
        const masterItem = paymentStatuses.find((p) => p.id === masterId);
        return (
          tx.paymentStatusId === masterId ||
          (masterItem
            ? tx.paymentStatus.trim().toLowerCase() === masterItem.name.trim().toLowerCase()
            : false)
        );
      }
      return true;
    };

    const matchesSellerFilter = (tx: Transaction): boolean => {
      if (sellerFilter === 'ALL') return true;
      const txSid = tx.penjualId || tx.sellerId || '';
      if (txSid && txSid === sellerFilter) return true;
      if (selectedSellerObj) {
        const resolved = resolveSellerName(allSellers, txSid, tx.sellerName || '');
        return resolved.trim().toLowerCase() === selectedSellerObj.name.trim().toLowerCase();
      }
      return false;
    };

    const matchedCustomerRangeTx = data.transactions
      .filter((t) => {
        if (!isInvoiceableTx(t)) return false;
        if (t.date < minD || t.date > maxD) return false;
        const custMatch =
          (selectedCustomer.id && t.customerId === selectedCustomer.id) ||
          (t.counterparty || '').trim().toLowerCase() === targetNameLower;
        if (!custMatch) return false;
        if (!matchesSellerFilter(t)) return false;
        return matchesStatusFilter(t);
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.txNumber.localeCompare(b.txNumber));

    const eligible = matchedCustomerRangeTx.filter((t) => !t.invoiceId);
    const alreadyCount = matchedCustomerRangeTx.length - eligible.length;
    return { eligibleTransactions: eligible, alreadyInvoicedCount: alreadyCount };
  }, [
    data.transactions,
    selectedCustomer,
    sellerFilter,
    activeSellers,
    allSellers,
    dateFrom,
    dateTo,
    statusFilter,
    masterIndex,
    paymentStatuses,
  ]);

  // Auto-select all eligible transactions whenever filters change
  useEffect(() => {
    setSelectedIds(eligibleTransactions.map((t) => t.id));
  }, [eligibleTransactions]);

  const selectedTransactions = useMemo(() => {
    const idSet = new Set(selectedIds);
    return eligibleTransactions.filter((t) => idSet.has(t.id));
  }, [eligibleTransactions, selectedIds]);

  // Silent grouping by Tanggal + Pelanggan + Penjual + Jenis Produk/Penjualan
  const mergedPreviewItems = useMemo(
    () =>
      mergeTransactionsIntoInvoiceItems(selectedTransactions, {
        masterItems: data.masterItems,
        units: allUnits,
        sellers: allSellers,
        fallbackCustomerId: selectedCustomer?.id || '',
      }),
    [selectedTransactions, data.masterItems, allUnits, allSellers, selectedCustomer]
  );

  const allSelected =
    eligibleTransactions.length > 0 && selectedIds.length === eligibleTransactions.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(eligibleTransactions.map((t) => t.id));
    }
  };

  const toggleRow = (txId: string) => {
    setSelectedIds((prev) =>
      prev.includes(txId) ? prev.filter((id) => id !== txId) : [...prev, txId]
    );
  };

  // Live aggregated totals, unit quantities & automatic settlementStatus
  const summary = useMemo(() => {
    const totalAmount = mergedPreviewItems.reduce((s, item) => s + item.subtotal, 0);
    const paidAmount = mergedPreviewItems.reduce((s, item) => s + item.paidAmount, 0);
    const remainingAmount = Math.max(0, totalAmount - paidAmount);

    const hasUnpaidUtang = selectedTransactions.some((t) => {
      const grp = classifyPaymentStatus(t.paymentStatus, t.paymentStatusId, masterIndex);
      return grp !== 'settled' && isTxUtangCategory(t);
    });

    let settlementStatus: InvoiceSettlementStatus = 'PIUTANG';
    let paymentStatus: PaymentStatus = 'Belum Lunas';

    if (totalAmount > 0 && remainingAmount === 0) {
      settlementStatus = 'LUNAS';
      paymentStatus = 'Lunas';
    } else if (hasUnpaidUtang) {
      settlementStatus = 'UTANG';
      paymentStatus = paidAmount > 0 ? 'Sebagian' : 'Utang';
    } else {
      settlementStatus = 'PIUTANG';
      paymentStatus = paidAmount > 0 ? 'Sebagian' : 'Belum Lunas';
    }

    const qtyByUnit = new Map<string, number>();
    mergedPreviewItems.forEach((item) => {
      const symbol = resolveUnitSymbol(allUnits, item.satuanId, item.unit || kgUnitSymbol);
      qtyByUnit.set(symbol, (qtyByUnit.get(symbol) || 0) + (Number(item.quantity) || 0));
    });
    const qtySummaryLabel =
      qtyByUnit.size > 0
        ? Array.from(qtyByUnit.entries())
            .map(([unit, qty]) => `${formatNumber(qty, 1)} ${unit}`)
            .join(' · ')
        : `0 ${kgUnitSymbol}`;

    const sellerIdSet = new Set<string>();
    const sellerNameSet = new Set<string>();
    selectedTransactions.forEach((t) => {
      const sid = t.penjualId || t.sellerId || '';
      if (sid) sellerIdSet.add(sid);
      const sName = resolveSellerName(allSellers, sid, t.sellerName || '');
      if (sName) sellerNameSet.add(sName);
    });

    const dates = selectedTransactions.map((t) => t.date).sort();
    const minDate = dates[0] || (dateFrom <= dateTo ? dateFrom : dateTo) || today;
    const maxDate = dates[dates.length - 1] || (dateFrom <= dateTo ? dateTo : dateFrom) || today;

    return {
      totalAmount,
      paidAmount,
      remainingAmount,
      settlementStatus,
      paymentStatus,
      qtySummaryLabel,
      penjualIds: Array.from(sellerIdSet),
      sellerNames: Array.from(sellerNameSet),
      minDate,
      maxDate,
    };
  }, [
    mergedPreviewItems,
    selectedTransactions,
    masterIndex,
    allUnits,
    allSellers,
    kgUnitSymbol,
    dateFrom,
    dateTo,
    today,
  ]);

  // Gap-Filling Auto-Numbering (recycles deleted numbers in the same YYYY-MM period)
  const nextNumberInfo = useMemo(
    () =>
      getNextAvailableInvoiceNumber(
        data.invoices || [],
        issueDate || today,
        data.settings.invoicePrefix || 'TF'
      ),
    [data.invoices, issueDate, today, data.settings.invoicePrefix]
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

  const handleIssue = async (postAction: PostIssueAction) => {
    if (!selectedCustomer) {
      notify.error('Wajib pilih 1 pelanggan terlebih dahulu.');
      return;
    }
    if (selectedTransactions.length === 0 || mergedPreviewItems.length === 0) {
      notify.error('Pilih minimal 1 transaksi untuk diterbitkan menjadi Invoice.');
      return;
    }
    if (!issueDate || !dueDate) {
      notify.error('Tanggal terbit dan tanggal jatuh tempo wajib diisi.');
      return;
    }
    if (dueDate < issueDate) {
      notify.error('Tanggal jatuh tempo tidak boleh lebih awal dari tanggal terbit.');
      return;
    }

    setSavingAction(postAction);
    try {
      const now = new Date().toISOString();
      const sourceTxIds = selectedTransactions.map((t) => t.id);

      const invoice: ConsolidatedInvoice = {
        id: `inv-${Date.now().toString(36)}`,
        invoiceNumber: nextNumberInfo.invoiceNumber,
        sequenceNumber: nextNumberInfo.sequenceNumber,
        periodKey: nextNumberInfo.periodKey,
        pelangganId: selectedCustomer.id,
        customerName: selectedCustomer.name,
        customerPhone: selectedCustomer.phone || undefined,
        dateFrom: summary.minDate,
        dateTo: summary.maxDate,
        issueDate,
        dueDate,
        issuedAt: now,
        issuedBy: userUid || 'system',
        paidAt: summary.settlementStatus === 'LUNAS' ? now : undefined,
        transactionIds: sourceTxIds,
        sourceTransactionIds: sourceTxIds,
        penjualIds: summary.penjualIds,
        sellerNames: summary.sellerNames,
        items: mergedPreviewItems,
        totalAmount: summary.totalAmount,
        paidAmount: summary.paidAmount,
        remainingAmount: summary.remainingAmount,
        settlementStatus: summary.settlementStatus,
        paymentStatus: summary.paymentStatus,
        paymentMethod,
        notes: notes.trim().slice(0, 400),
        createdBy: userUid || 'system',
        createdAt: now,
        updatedAt: now,
      };

      await onCreate(invoice);
      onClose();
      onCreatedAction?.(invoice, postAction);
    } finally {
      setSavingAction(null);
    }
  };

  const statusBadgeClass =
    summary.settlementStatus === 'LUNAS'
      ? 'bg-[#E7F4EC] text-[#0B5D2A] border-[#BBE0C9] dark:bg-emerald-950/60 dark:text-[#86EFAC] dark:border-emerald-800/60'
      : summary.settlementStatus === 'UTANG'
        ? 'bg-[#FEF3F2] text-[#D92D20] border-[#FECDCA] dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60'
        : 'bg-[#FEF6EB] text-[#B76E1C] border-[#F6D5A9] dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60';

  const isBusy = savingAction !== null;

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isBusy) onClose();
      }}
      title="Terbitkan Invoice"
      subtitle="Filter pelanggan, penjual, status pembayaran & rentang tanggal untuk menerbitkan invoice resmi"
      maxWidth="2xl"
    >
      <div className="space-y-4">
        {/* 4-Criteria Real-Time Client-Side Filter Panel */}
        <div className="bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111C15] dark:text-white">
              <Filter className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC]" />
              Filter Penerbitan Invoice (100% Client-Side)
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC] bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] px-2.5 py-1 rounded-lg">
                <span>No. Otomatis: {nextNumberInfo.invoiceNumber}</span>
                {nextNumberInfo.reusedGap && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-emerald-100 dark:bg-[#0B5D2A]/40 text-[9.5px] font-sans font-bold text-[#0B5D2A] dark:text-[#86EFAC]">
                    <Sparkles className="w-2.5 h-2.5" />
                    Daur Ulang
                  </span>
                )}
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Filter
              </motion.button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
            {/* Filter 1: Pelanggan */}
            <div className="lg:col-span-4">
              <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
                1. Pelanggan (Wajib) <span className="text-[#D92D20]">*</span>
              </label>
              <SearchableDropdown
                value={customerKey}
                onChange={setCustomerKey}
                placeholder="Pilih 1 pelanggan aktif..."
                searchPlaceholder="Cari nama, kode, atau WA pelanggan..."
                emptyLabel="Belum ada pelanggan aktif di Master Data"
                options={customerOptions}
              />
            </div>

            {/* Filter 2: Penjual */}
            <div className="lg:col-span-3">
              <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
                2. Penjual (Master Penjual)
              </label>
              <SearchableDropdown
                value={sellerFilter}
                onChange={setSellerFilter}
                placeholder="Semua Penjual"
                searchPlaceholder="Cari nama/kode penjual..."
                options={sellerFilterOptions}
              />
            </div>

            {/* Filter 3: Status Pembayaran */}
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
                3. Status Bayar
              </label>
              <SearchableDropdown
                value={statusFilter}
                onChange={setStatusFilter}
                placeholder="Semua Status"
                searchPlaceholder="Cari status..."
                options={paymentStatusFilterOptions}
              />
            </div>

            {/* Filter 4: Rentang Tanggal */}
            <div className="lg:col-span-3 space-y-1.5">
              <div className="flex items-center justify-between gap-1">
                <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC]" />
                  4. Rentang Tanggal
                </label>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="date"
                  value={dateFrom}
                  aria-label="Dari Tanggal"
                  onChange={(e) => {
                    setDateFrom(e.target.value);
                    setDatePreset('manual');
                  }}
                  className="w-full px-2 py-2 text-[11px] font-mono tabular-nums bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
                <input
                  type="date"
                  value={dateTo}
                  aria-label="Sampai Tanggal"
                  onChange={(e) => {
                    setDateTo(e.target.value);
                    setDatePreset('manual');
                  }}
                  className="w-full px-2 py-2 text-[11px] font-mono tabular-nums bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
              </div>
            </div>
          </div>

          {/* Date Preset Quick Buttons + Target Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[#E2E8E5]/80 dark:border-[#1E3328]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'today', label: 'Hari Ini' },
                  { id: 'last7', label: '7 Hari Terakhir' },
                  { id: 'thisMonth', label: 'Bulan Ini' },
                  { id: 'manual', label: 'Pilih Manual' },
                ] as const
              ).map((preset) => (
                <motion.button
                  key={preset.id}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => applyDatePreset(preset.id)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                    datePreset === preset.id
                      ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                      : 'bg-white dark:bg-[#0F1F17] text-[#3C5043] dark:text-[#B8CEC0] border-[#DCE5E0] dark:border-[#1E3328] hover:border-[#0B5D2A]/50'
                  }`}
                >
                  {preset.label}
                </motion.button>
              ))}
              <span className="text-[10.5px] font-mono tabular-nums text-[#627569] dark:text-[#96B09F] ml-1">
                ({formatDateDDMMYYYY(dateFrom)} – {formatDateDDMMYYYY(dateTo)})
              </span>
            </div>
            {selectedCustomer && (
              <div className="text-[11px] text-[#54675B] dark:text-[#96B09F]">
                Target:{' '}
                <strong className="text-[#111C15] dark:text-white">{selectedCustomer.name}</strong>
                {selectedCustomer.phone ? ` · ${selectedCustomer.phone}` : ''}
              </div>
            )}
          </div>
        </div>

        {/* Issue Date & Due Date (`dueDate`) with Quick Preset Pills */}
        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
              Tanggal Terbit
            </label>
            <input
              type="date"
              value={issueDate}
              onChange={(e) => handleIssueDateChange(e.target.value)}
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
            />
          </div>
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1 inline-flex items-center gap-1">
              <CalendarClock className="w-3.5 h-3.5 text-[#D98A36]" />
              Tanggal Jatuh Tempo
            </label>
            <input
              type="date"
              value={dueDate}
              min={issueDate}
              onChange={(e) => {
                setDueDate(e.target.value);
                setActiveDuePreset(null);
              }}
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
            />
          </div>
          <div className="lg:col-span-6">
            <div className="text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1.5 flex items-center justify-between">
              <span>Preset Jatuh Tempo Cepat</span>
              <span className="font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC]">
                Jatuh Tempo: {formatDateID(dueDate)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { days: 0 as const, label: 'Hari Ini' },
                  { days: 7 as const, label: '+7 Hari' },
                  { days: 14 as const, label: '+14 Hari' },
                  { days: 30 as const, label: '+30 Hari' },
                ] as const
              ).map((preset) => (
                <motion.button
                  key={preset.days}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => applyDuePreset(preset.days)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-colors ${
                    activeDuePreset === preset.days
                      ? 'bg-[#D98A36] text-white border-[#D98A36]'
                      : 'bg-[#F6F8F7] dark:bg-[#0B1711] text-[#3C5043] dark:text-[#B8CEC0] border-[#DCE5E0] dark:border-[#1E3328] hover:border-[#D98A36]/60'
                  }`}
                >
                  {preset.label}
                </motion.button>
              ))}
            </div>
          </div>
        </div>

        {/* Anti Double-Billing Notice */}
        {alreadyInvoicedCount > 0 && (
          <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 text-xs text-amber-800 dark:text-amber-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>{alreadyInvoicedCount} transaksi</strong> pada filter aktif sudah masuk ke Invoice lain dan otomatis disembunyikan (anti double-billing).
            </span>
          </div>
        )}

        {/* Preview Container: Pilih Transaksi vs Daftar Item */}
        <div className="border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden bg-white dark:bg-[#0F1F17]">
          <div className="px-4 py-2.5 bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex p-0.5 rounded-xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328]">
                <button
                  type="button"
                  onClick={() => setPreviewTab('source')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                    previewTab === 'source'
                      ? 'bg-[#0B5D2A] text-white'
                      : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
                  }`}
                >
                  Pilih Transaksi ({selectedIds.length}/{eligibleTransactions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('merged')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                    previewTab === 'merged'
                      ? 'bg-[#0B5D2A] text-white'
                      : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
                  }`}
                >
                  <ListChecks className="w-3 h-3" />
                  Daftar Item ({mergedPreviewItems.length})
                </button>
              </div>

              {previewTab === 'source' && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  disabled={eligibleTransactions.length === 0}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111C15] dark:text-white disabled:opacity-40 ml-1"
                >
                  {allSelected ? (
                    <CheckSquare className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
                  ) : (
                    <Square className="w-4 h-4 text-[#627569]" />
                  )}
                  Pilih Semua
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#627569] dark:text-[#96B09F]">
                Status Otomatis:
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${statusBadgeClass}`}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                {summary.settlementStatus}
              </span>
            </div>
          </div>

          <div className="max-h-[240px] overflow-y-auto overscroll-contain sidebar-scroll">
            {eligibleTransactions.length === 0 ? (
              <div className="px-4 py-9 text-center space-y-1.5">
                <FileStack className="w-8 h-8 text-[#9BB0A3] mx-auto" />
                <div className="text-sm font-semibold text-[#3C5043] dark:text-[#D1E3D8]">
                  Tidak ada transaksi yang cocok &amp; belum masuk Invoice
                </div>
                <p className="text-xs text-[#627569] dark:text-[#96B09F] max-w-md mx-auto">
                  Ubah pilihan <strong>Pelanggan</strong>, <strong>Penjual</strong>, perlebar{' '}
                  <strong>Rentang Tanggal</strong>, atau klik <strong>Reset Filter</strong>.
                </p>
              </div>
            ) : previewTab === 'source' ? (
              <table className="w-full text-xs text-left">
                <thead className="bg-white dark:bg-[#0F1F17] border-b border-[#E2E8E5] dark:border-[#1E3328] text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] sticky top-0 z-10">
                  <tr>
                    <th className="px-3.5 py-2.5 w-10 text-center">Pilih</th>
                    <th className="px-3 py-2.5">Tanggal &amp; ID</th>
                    <th className="px-3 py-2.5">Produk &amp; Penjual</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-3 py-2.5 text-right">Dibayar</th>
                    <th className="px-3 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                  {eligibleTransactions.map((tx) => {
                    const checked = selectedIds.includes(tx.id);
                    const grp = classifyPaymentStatus(
                      tx.paymentStatus,
                      tx.paymentStatusId,
                      masterIndex
                    );
                    const utangFlag = isTxUtangCategory(tx);
                    const resolvedUnit = resolveUnitSymbol(
                      allUnits,
                      tx.satuanId,
                      tx.unit || kgUnitSymbol
                    );
                    const sellerLabel = resolveSellerName(
                      allSellers,
                      tx.penjualId || tx.sellerId,
                      tx.sellerName || ''
                    );
                    const effPaid =
                      grp === 'settled'
                        ? tx.total
                        : Math.min(tx.total, Math.max(0, tx.paidAmount || 0));

                    const statusMeta = getPaymentStatusMeta({
                      rawStatus: tx.status || tx.paymentStatus,
                      paidAmount: effPaid,
                      totalAmount: tx.total,
                      invoiceStatus: tx.invoiceStatus,
                    });
                    const badgeClass = utangFlag && statusMeta.code !== 'LUNAS'
                      ? 'bg-[#FEF3F2] text-[#D92D20] border-[#FECACA] dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
                      : statusMeta.badgeClass;

                    return (
                      <tr
                        key={tx.id}
                        onClick={() => toggleRow(tx.id)}
                        className={`cursor-pointer transition-colors ${
                          checked
                            ? 'bg-emerald-50/45 dark:bg-[#0B5D2A]/15'
                            : 'hover:bg-[#F9FBFA] dark:hover:bg-[#13261C]'
                        }`}
                      >
                        <td className="px-3.5 py-2.5 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-4.5 h-4.5 rounded-md border transition-colors ${
                              checked
                                ? 'bg-[#0B5D2A] border-[#0B5D2A] text-white'
                                : 'border-[#CBD5CE] dark:border-[#2A4235] bg-white dark:bg-[#0B1711]'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3" />}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-semibold text-[#111C15] dark:text-white tabular-nums">
                            {formatDateID(tx.date)}
                          </div>
                          <div className="font-mono text-[10px] text-[#627569] dark:text-[#96B09F]">
                            {tx.txNumber} · {tx.txCode}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#111C15] dark:text-white">
                            {tx.productName || tx.category}
                          </div>
                          <div className="text-[11px] text-[#627569] dark:text-[#96B09F] truncate max-w-[220px]">
                            {tx.description}
                          </div>
                          {sellerLabel && (
                            <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                              <UserCheck className="w-3 h-3" />
                              {sellerLabel}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#3C5043] dark:text-[#D1E3D8]">
                          {formatNumber(tx.quantity, 1)} {resolvedUnit}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap text-[#111C15] dark:text-white">
                          {formatIDR(tx.total)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#0B5D2A] dark:text-[#86EFAC]">
                          {formatIDR(effPaid)}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badgeClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                            {statusMeta.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              /* Daftar Item Preview Table */
              <table className="w-full text-xs text-left">
                <thead className="bg-white dark:bg-[#0F1F17] border-b border-[#E2E8E5] dark:border-[#1E3328] text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] sticky top-0 z-10">
                  <tr>
                    <th className="px-3.5 py-2.5 w-10 text-center">No</th>
                    <th className="px-3 py-2.5">Tanggal</th>
                    <th className="px-3 py-2.5">Produk &amp; Penjual</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Harga Satuan</th>
                    <th className="px-3 py-2.5 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                  {mergedPreviewItems.map((line, idx) => (
                    <tr key={line.mergeKey || line.txId || idx} className="bg-white dark:bg-[#0F1F17]">
                      <td className="px-3.5 py-2.5 text-center font-mono tabular-nums text-[#627569]">
                        {idx + 1}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-medium text-[#111C15] dark:text-white tabular-nums">
                        {formatDateID(line.date)}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#111C15] dark:text-white">
                          {line.productName}
                        </div>
                        {line.sellerName && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                            <UserCheck className="w-3 h-3" />
                            {line.sellerName}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap text-[#111C15] dark:text-white">
                        {formatNumber(line.quantity, 1)} {line.unit}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap text-[#3C5043] dark:text-[#D1E3D8]">
                        {formatIDR(line.unitPrice)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap text-[#0B5D2A] dark:text-[#86EFAC]">
                        {formatIDR(line.subtotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* Instant Summary Strip right below the preview table */}
          <div className="px-4 py-3 bg-[#F6F8F7] dark:bg-[#0B1711] border-t border-[#E2E8E5] dark:border-[#1E3328] grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div>
              <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">Jumlah Item</div>
              <div className="font-mono tabular-nums font-bold text-[#111C15] dark:text-white mt-0.5">
                {mergedPreviewItems.length} item
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">Total Kuantitas</div>
              <div className="font-mono tabular-nums font-bold text-[#111C15] dark:text-white mt-0.5 truncate">
                {summary.qtySummaryLabel}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">Total Tagihan</div>
              <div className="font-mono tabular-nums font-bold text-[#111C15] dark:text-white mt-0.5">
                {formatIDR(summary.totalAmount)}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">Sudah Dibayar</div>
              <div className="font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                {formatIDR(summary.paidAmount)}
              </div>
            </div>
            <div>
              <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">Sisa Tagihan</div>
              <div
                className={`font-mono tabular-nums font-extrabold mt-0.5 ${
                  summary.settlementStatus === 'LUNAS'
                    ? 'text-[#0B5D2A] dark:text-[#86EFAC]'
                    : summary.settlementStatus === 'UTANG'
                      ? 'text-[#D92D20] dark:text-rose-400'
                      : 'text-[#D98A36] dark:text-[#F3B562]'
                }`}
              >
                {formatIDR(summary.remainingAmount)}
              </div>
            </div>
          </div>
        </div>

        {/* Invoice Metadata: Payment Method, Sellers & Notes */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-end">
          <div className="lg:col-span-3">
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
              Metode Pembayaran
            </label>
            <SearchableDropdown
              size="sm"
              value={paymentMethod}
              onChange={(v) => setPaymentMethod(v as PaymentMethod)}
              searchPlaceholder="Cari metode..."
              options={paymentMethodOptions}
            />
          </div>
          <div className="lg:col-span-4">
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
              Penjual Tercatat (Master Data)
            </label>
            <div className="px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] text-xs font-semibold text-[#0B5D2A] dark:text-[#86EFAC] truncate">
              {summary.sellerNames.length > 0 ? summary.sellerNames.join(', ') : '—'}
            </div>
          </div>
          <div className="lg:col-span-5">
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
              Catatan Invoice (Opsional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Transfer ke BCA a.n. Farm sebelum jatuh tempo..."
              className="w-full px-3.5 py-2 text-xs bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
            />
          </div>
        </div>

        {/* Footer Actions: Terbitkan Invoice, Cetak / Download PDF, Download PNG */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-[#E2E8E5] dark:border-[#1E3328]">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold text-[#54675B] dark:text-[#96B09F] hover:bg-[#F2F6F4] dark:hover:bg-[#162B20] transition-colors"
          >
            Batal
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <RippleButton
              type="button"
              variant="amber"
              disabled={isBusy || selectedTransactions.length === 0 || !selectedCustomer}
              onClick={() => handleIssue('png')}
              className="px-3.5 py-2.5 text-xs"
            >
              <ImageDown className="w-4 h-4" />
              {savingAction === 'png' ? 'Membuat PNG...' : 'Terbitkan & Download PNG'}
            </RippleButton>

            <RippleButton
              type="button"
              variant="secondary"
              disabled={isBusy || selectedTransactions.length === 0 || !selectedCustomer}
              onClick={() => handleIssue('pdf')}
              className="px-3.5 py-2.5 text-xs"
            >
              <FileDown className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
              {savingAction === 'pdf' ? 'Membuat PDF...' : 'Terbitkan & Download PDF'}
            </RippleButton>

            <RippleButton
              type="button"
              disabled={isBusy || selectedTransactions.length === 0 || !selectedCustomer}
              onClick={() => handleIssue('preview')}
              className="px-4 py-2.5 text-xs"
            >
              <Receipt className="w-4 h-4" />
              {savingAction === 'preview'
                ? 'Menerbitkan...'
                : `Terbitkan Invoice (${mergedPreviewItems.length} Item)`}
            </RippleButton>
          </div>
        </div>
      </div>
    </Modal>
  );
}
