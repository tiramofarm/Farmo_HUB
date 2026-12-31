import type {
  ConsolidatedInvoice,
  ConsolidatedInvoiceItem,
  InvoiceSettlementStatus,
  MasterItem,
  SellerItem,
  Transaction,
  UnitItem,
} from '../types';
import { formatDateID, generateInvoiceNumber, getTodayWIB } from '../utils/format';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
  deriveInvoiceSettlementStatus,
  resolveSellerName,
  resolveUnitSymbol,
} from '../utils/masterResolver';

const ROMAN_TO_MONTH: Record<string, string> = {
  I: '01',
  II: '02',
  III: '03',
  IV: '04',
  V: '05',
  VI: '06',
  VII: '07',
  VIII: '08',
  IX: '09',
  X: '10',
  XI: '11',
  XII: '12',
};

export interface NextInvoiceNumberResult {
  invoiceNumber: string;
  sequenceNumber: number;
  periodKey: string;
  reusedGap: boolean;
}

export interface InvoiceDueStatus {
  state: 'lunas' | 'overdue' | 'due_soon' | 'normal' | 'none';
  daysDiff: number;
  label: string;
  shortLabel: string;
}

export interface InvoiceMergeContext {
  masterItems: MasterItem[];
  units: UnitItem[];
  sellers: SellerItem[];
  fallbackCustomerId?: string;
}

/**
 * Gap-filling sequence generator: finds the smallest positive integer (>= 1)
 * not present in `existingNumbers`.
 * Example: [1, 2, 4, 5] -> 3 (recycles deleted #3).
 */
export function getNextSequenceNumber(existingNumbers: number[]): number {
  const sorted = Array.from(
    new Set(existingNumbers.filter((n) => Number.isInteger(n) && n > 0))
  ).sort((a, b) => a - b);

  let expected = 1;
  for (const num of sorted) {
    if (num === expected) {
      expected += 1;
    } else if (num > expected) {
      break;
    }
  }
  return expected;
}

export function getPeriodKey(isoDate?: string): string {
  const safe = (isoDate || getTodayWIB()).slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(safe)) {
    return safe.slice(0, 7);
  }
  return getTodayWIB().slice(0, 7);
}

export function extractSequenceFromInvoiceNumber(invNum?: string): number | null {
  if (!invNum) return null;
  const match = invNum.trim().match(/^(\d{1,6})\/INV\//i);
  if (!match) return null;
  const parsed = parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function extractPeriodKeyFromInvoiceNumber(invNum?: string): string | null {
  if (!invNum) return null;
  const parts = invNum.trim().split('/');
  if (parts.length < 5) return null;
  const roman = parts[parts.length - 2]?.toUpperCase();
  const year = parts[parts.length - 1];
  const month = ROMAN_TO_MONTH[roman];
  if (!month || !/^\d{4}$/.test(year)) return null;
  return `${year}-${month}`;
}

/**
 * Scans ONLY active invoices in `tenants/{tenantId}/invoices` for the same
 * month & year (`YYYY-MM`) and picks the lowest available sequence number (gap-filling).
 */
export function getNextAvailableInvoiceNumber(
  existingInvoices: ConsolidatedInvoice[],
  issueDateIso: string,
  prefix = 'TF'
): NextInvoiceNumberResult {
  const targetPeriod = getPeriodKey(issueDateIso);
  const usedSequences: number[] = [];

  for (const inv of existingInvoices || []) {
    const invPeriod =
      inv.periodKey ||
      extractPeriodKeyFromInvoiceNumber(inv.invoiceNumber) ||
      getPeriodKey(inv.issueDate || inv.dateTo);
    if (invPeriod !== targetPeriod) continue;

    const seq =
      typeof inv.sequenceNumber === 'number' && inv.sequenceNumber > 0
        ? inv.sequenceNumber
        : extractSequenceFromInvoiceNumber(inv.invoiceNumber);
    if (seq && seq > 0) {
      usedSequences.push(seq);
    }
  }

  const nextSeq = getNextSequenceNumber(usedSequences);
  const maxExisting = usedSequences.length > 0 ? Math.max(...usedSequences) : 0;
  const reusedGap = maxExisting > 0 && nextSeq < maxExisting;
  const safePrefix = (prefix || 'TF').trim().toUpperCase() || 'TF';

  return {
    invoiceNumber: generateInvoiceNumber(nextSeq, issueDateIso, safePrefix),
    sequenceNumber: nextSeq,
    periodKey: targetPeriod,
    reusedGap,
  };
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const safe = (isoDate || getTodayWIB()).slice(0, 10);
  const parts = safe.split('-').map((p) => Number(p));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return getTodayWIB();
  }
  const utc = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  const y = utc.getUTCFullYear();
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const d = String(utc.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const parse = (s: string) => {
    const [y, m, d] = s.slice(0, 10).split('-').map(Number);
    return Date.UTC(y, (m || 1) - 1, d || 1);
  };
  return Math.round((parse(toIso) - parse(fromIso)) / 86_400_000);
}

export function formatDateDDMMYYYY(isoDate?: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

/**
 * Evaluates automatic due-date warning status relative to today WIB.
 */
export function evaluateInvoiceDueStatus(
  dueDate: string | undefined,
  settlementStatus: InvoiceSettlementStatus,
  todayIso: string = getTodayWIB()
): InvoiceDueStatus {
  if (settlementStatus === 'LUNAS') {
    return { state: 'lunas', daysDiff: 0, label: 'Lunas', shortLabel: 'Lunas' };
  }
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate.slice(0, 10))) {
    return { state: 'none', daysDiff: 0, label: 'Belum diatur', shortLabel: '-' };
  }

  const daysUntilDue = diffDaysIso(todayIso, dueDate.slice(0, 10));
  if (daysUntilDue < 0) {
    const overdueDays = Math.abs(daysUntilDue);
    return {
      state: 'overdue',
      daysDiff: overdueDays,
      label: `Jatuh Tempo (Lewat ${overdueDays} Hari)`,
      shortLabel: `Lewat ${overdueDays} hr`,
    };
  }
  if (daysUntilDue <= 3) {
    return {
      state: 'due_soon',
      daysDiff: daysUntilDue,
      label:
        daysUntilDue === 0
          ? 'Segera Jatuh Tempo (Hari Ini)'
          : `Segera Jatuh Tempo (${daysUntilDue} Hari)`,
      shortLabel: daysUntilDue === 0 ? 'Hari Ini' : `H-${daysUntilDue}`,
    };
  }
  return {
    state: 'normal',
    daysDiff: daysUntilDue,
    label: `Jatuh Tempo ${formatDateID(dueDate)}`,
    shortLabel: `H-${daysUntilDue}`,
  };
}

/**
 * Collects all unique source transaction IDs linked to a ConsolidatedInvoice
 * (union of top-level `sourceTransactionIds`, `transactionIds`, and line-level `sourceTransactionIds`).
 */
export function getInvoiceAllSourceTransactionIds(inv: ConsolidatedInvoice): string[] {
  const set = new Set<string>();
  (inv.sourceTransactionIds || []).forEach((id) => {
    if (id) set.add(id);
  });
  (inv.transactionIds || []).forEach((id) => {
    if (id) set.add(id);
  });
  (inv.items || []).forEach((line) => {
    if (line.txId) set.add(line.txId);
    (line.sourceTransactionIds || []).forEach((id) => {
      if (id) set.add(id);
    });
  });
  return Array.from(set);
}

/**
 * Composite auto-merge key:
 * `${tanggal}__${pelangganId}__${penjualId}__${jenisProdukId}`
 */
export function buildTransactionMergeKey(tx: Transaction, fallbackCustomerId = ''): string {
  const tanggal = (tx.date || '').slice(0, 10);
  const pelangganId = (tx.customerId || fallbackCustomerId || tx.counterparty || 'umum')
    .trim()
    .toLowerCase();
  const penjualId = (tx.penjualId || tx.sellerId || tx.sellerName || 'tanpa-penjual')
    .trim()
    .toLowerCase();
  const jenisProdukId = (
    tx.productId ||
    tx.salesTypeId ||
    tx.productName ||
    tx.salesChannel ||
    tx.category ||
    'produk'
  )
    .trim()
    .toLowerCase();
  return `${tanggal}__${pelangganId}__${penjualId}__${jenisProdukId}`;
}

/**
 * Groups transactions sharing identical (Tanggal + Pelanggan + Penjual + Jenis Produk/Penjualan)
 * into merged line items with summed quantity, summed subtotal, weighted unitPrice,
 * and complete `sourceTransactionIds` audit trail.
 */
export function mergeTransactionsIntoInvoiceItems(
  transactions: Transaction[],
  context: InvoiceMergeContext
): ConsolidatedInvoiceItem[] {
  const masterIndex = buildMasterDataIndex(context.masterItems || []);
  const units = context.units || [];
  const sellers = context.sellers || [];
  const kgUnit = resolveUnitSymbol(units, 'STN-001', 'Kg');

  const ordered = [...transactions].sort(
    (a, b) => a.date.localeCompare(b.date) || a.txNumber.localeCompare(b.txNumber)
  );

  const grouped = new Map<string, Transaction[]>();
  for (const tx of ordered) {
    const key = buildTransactionMergeKey(tx, context.fallbackCustomerId);
    const bucket = grouped.get(key);
    if (bucket) {
      bucket.push(tx);
    } else {
      grouped.set(key, [tx]);
    }
  }

  const mergedItems: ConsolidatedInvoiceItem[] = [];

  for (const [mergeKey, group] of grouped.entries()) {
    const first = group[0];
    const quantity = group.reduce((sum, t) => sum + (Number(t.quantity) || 0), 0);
    const subtotal = group.reduce((sum, t) => sum + (Number(t.total) || 0), 0);
    const paidAmount = group.reduce((sum, t) => {
      const grp = classifyPaymentStatus(t.paymentStatus, t.paymentStatusId, masterIndex);
      const eff = grp === 'settled' ? t.total : Math.min(t.total, Math.max(0, t.paidAmount || 0));
      return sum + eff;
    }, 0);

    // Weighted average unit price if prices differ across merged transactions
    const uniquePrices = new Set(group.map((t) => Math.round(t.unitPrice || 0)));
    const unitPrice =
      uniquePrices.size === 1
        ? first.unitPrice
        : quantity > 0
          ? Math.round(subtotal / quantity)
          : first.unitPrice;

    const unitSymbol = resolveUnitSymbol(units, first.satuanId, first.unit || kgUnit);
    const resolvedPenjualId = first.penjualId || first.sellerId || undefined;
    const resolvedSellerName =
      resolveSellerName(sellers, resolvedPenjualId, first.sellerName || '') || undefined;

    const sourceTransactionIds = group.map((t) => t.id);
    const sourceTxNumbers = group.map((t) => t.txNumber).filter(Boolean);

    const anyUtang = group.some((t) => {
      const lower = (t.paymentStatus || '').toLowerCase();
      return t.txCode === 'UTG' || (lower.includes('utang') && !lower.includes('piutang'));
    });

    const remaining = Math.max(0, subtotal - paidAmount);
    const groupPaymentStatus =
      remaining === 0 && subtotal > 0
        ? 'Lunas'
        : paidAmount > 0
          ? 'Sebagian'
          : anyUtang
            ? 'Utang'
            : first.paymentStatus || 'Belum Lunas';

    const productLabel =
      first.productName || first.salesChannel || first.category || 'Jamur Tiram';

    const description =
      group.length === 1
        ? first.description && first.description.trim() !== productLabel.trim()
          ? first.description.trim()
          : ''
        : '';

    mergedItems.push({
      txId: first.id,
      txNumber: first.txNumber,
      date: first.date,
      description,
      productName: productLabel,
      productId: first.productId || undefined,
      jenisProdukId: first.productId || first.salesTypeId || undefined,
      salesTypeId: first.salesTypeId || undefined,
      salesChannel: first.salesChannel || first.category || undefined,
      quantity: Math.round(quantity * 1000) / 1000,
      unit: unitSymbol,
      satuanId: first.satuanId || undefined,
      unitPrice,
      subtotal,
      paidAmount,
      paymentStatus: groupPaymentStatus,
      penjualId: resolvedPenjualId,
      sellerName: resolvedSellerName,
      mergeKey,
      sourceTransactionIds,
      sourceTxNumbers,
      mergedTxCount: group.length,
    });
  }

  return mergedItems;
}

/**
 * Detects an existing open/unpaid invoice matching a newly saved `PJL` transaction
 * on customer + date (within invoice period) + seller (if constrained), so the user
 * can auto-merge the new transaction into the existing invoice with one click.
 */
export function findMatchingOpenInvoiceForTransaction(
  invoices: ConsolidatedInvoice[],
  tx: Transaction
): ConsolidatedInvoice | null {
  if (!tx || tx.txCode !== 'PJL' || tx.invoiceId) return null;

  const txDate = (tx.date || '').slice(0, 10);
  const txCustId = (tx.customerId || '').trim();
  const txCustName = (tx.counterparty || '').trim().toLowerCase();
  const txSellerId = (tx.penjualId || tx.sellerId || '').trim();
  const txSellerName = (tx.sellerName || '').trim().toLowerCase();

  const candidates = (invoices || []).filter((inv) => {
    const status = deriveInvoiceSettlementStatus(inv);
    if (status === 'LUNAS') return false;

    const existingIds = getInvoiceAllSourceTransactionIds(inv);
    if (existingIds.includes(tx.id)) return false;

    const customerMatches =
      (txCustId && inv.pelangganId && txCustId === inv.pelangganId) ||
      (txCustName && inv.customerName.trim().toLowerCase() === txCustName);
    if (!customerMatches) return false;

    const dateInRange = txDate >= inv.dateFrom && txDate <= inv.dateTo;
    if (!dateInRange) return false;

    // If both invoice and transaction specify a seller, ensure seller matches
    if (txSellerId && inv.penjualIds && inv.penjualIds.length > 0) {
      if (!inv.penjualIds.includes(txSellerId)) return false;
    } else if (txSellerName && inv.sellerNames && inv.sellerNames.length > 0) {
      const normalized = inv.sellerNames.map((s) => s.trim().toLowerCase());
      if (!normalized.includes(txSellerName)) return false;
    }

    return true;
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
  return candidates[0];
}

/**
 * Rebuilds a ConsolidatedInvoice from its full set of live source transactions
 * (used both when appending/auto-merging a new PJL transaction AND when editing a linked tx).
 */
export function rebuildConsolidatedInvoiceFromTransactions(
  baseInvoice: ConsolidatedInvoice,
  sourceTransactions: Transaction[],
  context: InvoiceMergeContext
): ConsolidatedInvoice {
  const nowIso = new Date().toISOString();
  const masterIndex = buildMasterDataIndex(context.masterItems || []);
  const sellers = context.sellers || [];

  const mergedItems = mergeTransactionsIntoInvoiceItems(sourceTransactions, {
    ...context,
    fallbackCustomerId: baseInvoice.pelangganId,
  });

  const totalAmount = mergedItems.reduce((s, item) => s + item.subtotal, 0);
  const paidAmount = mergedItems.reduce((s, item) => s + item.paidAmount, 0);
  const remainingAmount = Math.max(0, totalAmount - paidAmount);

  const anyUtang = sourceTransactions.some((t) => {
    const lower = (t.paymentStatus || '').toLowerCase();
    return (
      t.txCode === 'UTG' ||
      t.invoiceStatus === 'UTANG' ||
      (lower.includes('utang') && !lower.includes('piutang'))
    );
  });

  const settlementStatus: InvoiceSettlementStatus =
    remainingAmount === 0 && totalAmount > 0
      ? 'LUNAS'
      : anyUtang || baseInvoice.settlementStatus === 'UTANG'
        ? 'UTANG'
        : 'PIUTANG';

  const paymentStatus: Transaction['paymentStatus'] =
    settlementStatus === 'LUNAS'
      ? 'Lunas'
      : settlementStatus === 'UTANG'
        ? paidAmount > 0
          ? 'Sebagian'
          : 'Utang'
        : paidAmount > 0
          ? 'Sebagian'
          : 'Belum Lunas';

  const penjualIdSet = new Set<string>(baseInvoice.penjualIds || []);
  const sellerNameSet = new Set<string>(baseInvoice.sellerNames || []);
  for (const tx of sourceTransactions) {
    const pid = tx.penjualId || tx.sellerId;
    if (pid) penjualIdSet.add(pid);
    const sName = resolveSellerName(sellers, pid, tx.sellerName || '');
    if (sName) sellerNameSet.add(sName);
  }

  const orderedDates = sourceTransactions
    .map((t) => t.date)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  const dateFrom =
    orderedDates.length > 0 && orderedDates[0] < baseInvoice.dateFrom
      ? orderedDates[0]
      : baseInvoice.dateFrom;
  const dateTo =
    orderedDates.length > 0 && orderedDates[orderedDates.length - 1] > baseInvoice.dateTo
      ? orderedDates[orderedDates.length - 1]
      : baseInvoice.dateTo;

  const allIds = Array.from(new Set(sourceTransactions.map((t) => t.id)));

  // Preserve master status classification if already settled
  const resolvedPaidAt =
    settlementStatus === 'LUNAS' ? baseInvoice.paidAt || nowIso : '';

  void masterIndex;

  return {
    ...baseInvoice,
    dateFrom,
    dateTo,
    transactionIds: allIds,
    sourceTransactionIds: allIds,
    penjualIds: Array.from(penjualIdSet),
    sellerNames: Array.from(sellerNameSet),
    items: mergedItems,
    totalAmount,
    paidAmount,
    remainingAmount,
    settlementStatus,
    paymentStatus,
    paidAt: resolvedPaidAt || undefined,
    updatedAt: nowIso,
  };
}
