import type {
  AttendanceLog,
  ClimateLog,
  ClosedAccountingPeriod,
  GlobalFilterState,
  JournalEntry,
  MasterItem,
  ProductionLog,
  TenantSettings,
  Transaction,
} from '../types';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
  findMasterItem,
  isTempoPaymentMethod,
} from './masterResolver';

export function filterByGlobal<T extends { date: string; cycleId: string }>(
  items: T[],
  filter: GlobalFilterState
): T[] {
  return items.filter((item) => {
    if (filter.year !== 'ALL' && !item.date.startsWith(filter.year)) return false;
    if (filter.month !== 'ALL' && item.date.slice(5, 7) !== filter.month) return false;
    if (filter.cycleId !== 'ALL' && item.cycleId !== filter.cycleId) return false;
    if (filter.startDate && item.date < filter.startDate) return false;
    if (filter.endDate && item.date > filter.endDate) return false;
    return true;
  });
}

const MONTH_SHORT_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

export function formatGlobalFilterBadge(
  filter: GlobalFilterState,
  cycles: MasterItem[] = []
): string {
  const mode = filter.mode;
  if (mode === 'hari' && (filter.day || filter.startDate)) {
    const d = filter.day || filter.startDate;
    const [y, m, dd] = d.split('-');
    return `Hari · ${dd} ${MONTH_SHORT_ID[Math.max(0, Number(m) - 1)] || m} ${y}`;
  }
  if (mode === 'minggu' && filter.startDate && filter.endDate) {
    const [, sm, sd] = filter.startDate.split('-');
    const [ey, em, ed] = filter.endDate.split('-');
    return `Minggu ${filter.week?.split('-W')[1] || ''} · ${sd} ${MONTH_SHORT_ID[Math.max(0, Number(sm) - 1)] || sm}–${ed} ${MONTH_SHORT_ID[Math.max(0, Number(em) - 1)] || em} ${ey}`.trim();
  }
  const parts: string[] = [];
  if (filter.cycleId !== 'ALL') {
    const c = cycles.find((m) => m.code === filter.cycleId);
    parts.push(c ? c.name : filter.cycleId);
  }
  if (filter.startDate || filter.endDate) {
    const start = filter.startDate || 'Awal';
    const end = filter.endDate || 'Kini';
    parts.push(`${start} s.d. ${end}`);
  } else if (filter.year !== 'ALL' && filter.month !== 'ALL') {
    const mIdx = Math.max(0, Math.min(11, Number(filter.month) - 1));
    parts.push(`${MONTH_SHORT_ID[mIdx]} ${filter.year}`);
  } else if (filter.year !== 'ALL') {
    parts.push(`Tahun ${filter.year}`);
  } else if (filter.month !== 'ALL') {
    const mIdx = Math.max(0, Math.min(11, Number(filter.month) - 1));
    parts.push(`Bulan ${MONTH_SHORT_ID[mIdx]}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Semua Periode';
}

export function isDateInClosedPeriod(
  date: string,
  closedPeriods?: ClosedAccountingPeriod[]
): ClosedAccountingPeriod | null {
  if (!date || !closedPeriods || closedPeriods.length === 0) return null;
  const key = date.slice(0, 7);
  return closedPeriods.find((p) => p.periodKey === key) || null;
}

// ============================================================================
// 1. DOUBLE-ENTRY GENERAL JOURNAL & GENERAL LEDGER ENGINE
// ============================================================================
/**
 * Determines whether a transaction is posted into the General Journal.
 * Inactive or draft transactions (or zero-value entries) are treated as Draft / Belum Diposting.
 */
export function isTransactionPosted(tx: Transaction): boolean {
  if (tx.isActive === false) return false;
  if (tx.postingStatus === 'draft') return false;
  return Boolean(tx.total && tx.total > 0);
}

function isUtangLiabilityTx(tx: Transaction): boolean {
  if (tx.txCode === 'UTG') return true;
  if (tx.invoiceStatus === 'UTANG') return true;
  const lower = (tx.paymentStatus || '').toLowerCase();
  return lower.includes('utang') && !lower.includes('piutang');
}

export function buildGeneralJournal(
  transactions: Transaction[],
  masterItems: MasterItem[]
): {
  entries: JournalEntry[];
  totalDebit: number;
  totalCredit: number;
  isBalanced: boolean;
} {
  const masterIndex = buildMasterDataIndex(masterItems);
  const coaMap = new Map<string, string>();
  const mappingMap = new Map<string, MasterItem>();

  masterItems.forEach((m) => {
    if (m.kind === 'coa') coaMap.set(m.code, m.name);
    if (m.kind === 'accountMapping') mappingMap.set(m.code, m);
  });

  const getCoaName = (code: string) => coaMap.get(code) || `Akun ${code}`;
  const entries: JournalEntry[] = [];

  for (const tx of transactions) {
    if (!isTransactionPosted(tx)) continue;
    const map = mappingMap.get(tx.txCode);
    const payState = classifyPaymentStatus(tx.paymentStatus, tx.paymentStatusId, masterIndex);
    const isUtang = isUtangLiabilityTx(tx);
    const hasInvoiceSettlement = Boolean(tx.invoiceId && tx.paidAt && payState === 'settled');

    let debitCode = String(map?.meta.debitCode || '1101');
    let creditCode = String(map?.meta.creditCode || '4101');

    if (tx.txCode === 'PJL') {
      const isPaid = payState === 'settled';
      if (isUtang && !isPaid) {
        debitCode = String(map?.meta.debitCreditUnpaid || '1102');
        creditCode = '2101';
      } else if (hasInvoiceSettlement) {
        // Post accrual on tx.date, followed by explicit Jurnal Pelunasan on paidAt
        debitCode = String(map?.meta.debitCreditUnpaid || '1102');
        creditCode = String(map?.meta.creditCode || '4101');
      } else {
        debitCode = isPaid
          ? String(map?.meta.debitCode || '1101')
          : String(map?.meta.debitCreditUnpaid || '1102');
        creditCode = String(map?.meta.creditCode || '4101');
      }
    } else if (tx.txCode === 'UTG') {
      debitCode = String(map?.meta.debitCode || '1101');
      creditCode = String(map?.meta.creditCode || '2101');
    } else if (tx.txCode === 'OPX') {
      const catItem = findMasterItem(masterIndex, 'category', tx.categoryId, tx.category);
      const catLower = (catItem?.name || tx.category).toLowerCase();
      const isBaglog =
        String(catItem?.meta.opexGroup || '').toLowerCase() === 'baglog' ||
        catLower.includes('baglog');
      if (isBaglog) {
        debitCode = String(map?.meta.baglogDebitCode || '5101');
      } else if (tx.workerId || catLower.includes('upah') || catLower.includes('gaji')) {
        debitCode = String(map?.meta.wageDebitCode || '5103');
      } else {
        debitCode = String(map?.meta.debitCode || '5102');
      }
      creditCode =
        payState === 'unpaid' || hasInvoiceSettlement
          ? '2101'
          : String(map?.meta.creditCode || '1101');
    } else if (tx.txCode === 'CPX') {
      debitCode = String(map?.meta.debitCode || '1201');
      creditCode =
        payState === 'unpaid' || hasInvoiceSettlement
          ? '2101'
          : String(map?.meta.creditCode || '1101');
    }

    entries.push({
      id: `${tx.id}-D`,
      txId: tx.id,
      txNumber: tx.txNumber,
      date: tx.date,
      txCode: tx.txCode,
      cycleId: tx.cycleId,
      accountCode: debitCode,
      accountName: getCoaName(debitCode),
      description: tx.description,
      debit: tx.total,
      credit: 0,
    });

    entries.push({
      id: `${tx.id}-K`,
      txId: tx.id,
      txNumber: tx.txNumber,
      date: tx.date,
      txCode: tx.txCode,
      cycleId: tx.cycleId,
      accountCode: creditCode,
      accountName: getCoaName(creditCode),
      description: tx.description,
      debit: 0,
      credit: tx.total,
    });

    // Automatic Jurnal Pelunasan Invoice (balanced Cash/Bank <-> Piutang/Utang settlement)
    if (hasInvoiceSettlement) {
      const settleDate = tx.paidAt!.slice(0, 10) || tx.date;
      const settleDesc = `Pelunasan Invoice ${tx.invoiceNumber || tx.txNumber} (${tx.paymentMethod || 'Transfer'}) — ${tx.counterparty}`;
      if (tx.txCode === 'PJL' || tx.txCode === 'PTG') {
        const cashCode = String(map?.meta.debitCode || '1101');
        const arCode = String(map?.meta.debitCreditUnpaid || '1102');
        entries.push({
          id: `${tx.id}-SET-D`,
          txId: tx.id,
          txNumber: tx.invoiceNumber || tx.txNumber,
          date: settleDate,
          txCode: tx.txCode,
          cycleId: tx.cycleId,
          accountCode: cashCode,
          accountName: getCoaName(cashCode),
          description: settleDesc,
          debit: tx.total,
          credit: 0,
        });
        entries.push({
          id: `${tx.id}-SET-K`,
          txId: tx.id,
          txNumber: tx.invoiceNumber || tx.txNumber,
          date: settleDate,
          txCode: tx.txCode,
          cycleId: tx.cycleId,
          accountCode: arCode,
          accountName: getCoaName(arCode),
          description: settleDesc,
          debit: 0,
          credit: tx.total,
        });
      } else if (tx.txCode === 'UTG' || tx.txCode === 'OPX' || tx.txCode === 'CPX') {
        entries.push({
          id: `${tx.id}-SET-D`,
          txId: tx.id,
          txNumber: tx.invoiceNumber || tx.txNumber,
          date: settleDate,
          txCode: tx.txCode,
          cycleId: tx.cycleId,
          accountCode: '2101',
          accountName: getCoaName('2101'),
          description: settleDesc,
          debit: tx.total,
          credit: 0,
        });
        entries.push({
          id: `${tx.id}-SET-K`,
          txId: tx.id,
          txNumber: tx.invoiceNumber || tx.txNumber,
          date: settleDate,
          txCode: tx.txCode,
          cycleId: tx.cycleId,
          accountCode: '1101',
          accountName: getCoaName('1101'),
          description: settleDesc,
          debit: 0,
          credit: tx.total,
        });
      }
    }
  }

  entries.sort((a, b) =>
    a.date === b.date ? a.id.localeCompare(b.id) : b.date.localeCompare(a.date)
  );

  const totalDebit = entries.reduce((sum, e) => sum + e.debit, 0);
  const totalCredit = entries.reduce((sum, e) => sum + e.credit, 0);

  return {
    entries,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
  };
}

export interface LedgerRow extends JournalEntry {
  runningBalance: number;
}

export function buildGeneralLedger(
  entries: JournalEntry[],
  masterItems: MasterItem[],
  accountCode: string,
  openingCashBalance: number
): {
  rows: LedgerRow[];
  openingBalance: number;
  totalDebit: number;
  totalCredit: number;
  endingBalance: number;
  normalBalance: 'Debit' | 'Kredit';
} {
  const coa = masterItems.find((m) => m.kind === 'coa' && m.code === accountCode);
  const normalBalance: 'Debit' | 'Kredit' =
    coa?.meta.normalBalance === 'Kredit' ? 'Kredit' : 'Debit';
  const openingBalance = accountCode === '1101' ? openingCashBalance : 0;

  const matching = entries
    .filter((e) => e.accountCode === accountCode)
    .sort((a, b) => (a.date === b.date ? a.id.localeCompare(b.id) : a.date.localeCompare(b.date)));

  let running = openingBalance;
  const rows: LedgerRow[] = matching.map((e) => {
    running =
      normalBalance === 'Debit' ? running + e.debit - e.credit : running + e.credit - e.debit;
    return { ...e, runningBalance: running };
  });

  return {
    rows,
    openingBalance,
    totalDebit: rows.reduce((s, r) => s + r.debit, 0),
    totalCredit: rows.reduce((s, r) => s + r.credit, 0),
    endingBalance: running,
    normalBalance,
  };
}

// ============================================================================
// 2. OPEX & CAPEX DEPRECIATION ENGINE
// ============================================================================
export interface CapexRow {
  txId: string;
  txNumber: string;
  date: string;
  assetName: string;
  category: string;
  cycleId: string;
  acquisitionCost: number;
  usefulLifeMonths: number;
  monthlyDepreciation: number;
  monthsElapsed: number;
  accumulatedDepreciation: number;
  bookValue: number;
}

export function computeOpexSplit(
  transactions: Transaction[],
  masterItems: MasterItem[] = []
) {
  const masterIndex = masterItems.length > 0 ? buildMasterDataIndex(masterItems) : undefined;
  const isBaglogTx = (t: Transaction) => {
    if (masterIndex) {
      const cat = findMasterItem(masterIndex, 'category', t.categoryId, t.category);
      if (String(cat?.meta.opexGroup || '').toLowerCase() === 'baglog') return true;
    }
    return t.category.toLowerCase().includes('baglog');
  };

  const opexTxs = transactions.filter((t) => t.txCode === 'OPX');
  const opexBaglog = opexTxs.filter(isBaglogTx);
  const opexUmum = opexTxs.filter((t) => !isBaglogTx(t));

  const totalBaglog = opexBaglog.reduce((s, t) => s + t.total, 0);
  const totalUmum = opexUmum.reduce((s, t) => s + t.total, 0);
  return {
    opexTxs,
    opexBaglog,
    opexUmum,
    totalBaglog,
    totalUmum,
    totalOpex: totalBaglog + totalUmum,
  };
}

export function computeCapexDepreciation(
  transactions: Transaction[],
  masterItems: MasterItem[],
  referenceDateIso?: string,
  method: 'Garis Lurus' | 'Saldo Menurun' = 'Garis Lurus'
): {
  rows: CapexRow[];
  totalAcquisition: number;
  totalMonthlyDepreciation: number;
  totalAccumulated: number;
  totalBookValue: number;
} {
  const masterIndex = buildMasterDataIndex(masterItems);
  const refDate = referenceDateIso ? new Date(`${referenceDateIso}T00:00:00`) : new Date();

  const rows: CapexRow[] = transactions
    .filter((t) => t.txCode === 'CPX')
    .map((tx) => {
      const matchedAsset = findMasterItem(
        masterIndex,
        'asset',
        tx.assetId || tx.productId,
        tx.productName
      );
      const matchedCat = findMasterItem(
        masterIndex,
        'category',
        tx.categoryId,
        tx.category
      );
      const usefulLifeMonths = Number(
        matchedAsset?.meta.usefulLifeMonths || matchedCat?.meta.usefulLifeMonths || 36
      );

      const start = new Date(`${tx.date}T00:00:00`);
      const rawMonths =
        (refDate.getFullYear() - start.getFullYear()) * 12 +
        (refDate.getMonth() - start.getMonth()) +
        1;
      const monthsElapsed = Math.max(0, Math.min(usefulLifeMonths, rawMonths));

      let monthlyDepreciation = usefulLifeMonths > 0 ? tx.total / usefulLifeMonths : 0;
      let accumulatedDepreciation = Math.min(tx.total, monthlyDepreciation * monthsElapsed);

      if (method === 'Saldo Menurun' && usefulLifeMonths > 0) {
        const monthlyRate = Math.min(0.25, 2 / usefulLifeMonths);
        let remaining = tx.total;
        let lastDep = 0;
        for (let m = 0; m < monthsElapsed; m++) {
          lastDep = remaining * monthlyRate;
          remaining = Math.max(0, remaining - lastDep);
        }
        monthlyDepreciation = lastDep || tx.total * monthlyRate;
        accumulatedDepreciation = tx.total - remaining;
      }

      const bookValue = Math.max(0, tx.total - accumulatedDepreciation);

      return {
        txId: tx.id,
        txNumber: tx.txNumber,
        date: tx.date,
        assetName: matchedAsset?.name || tx.productName || tx.description,
        category: matchedCat?.name || tx.category,
        cycleId: tx.cycleId,
        acquisitionCost: tx.total,
        usefulLifeMonths,
        monthlyDepreciation,
        monthsElapsed,
        accumulatedDepreciation,
        bookValue,
      };
    });

  return {
    rows,
    totalAcquisition: rows.reduce((s, r) => s + r.acquisitionCost, 0),
    totalMonthlyDepreciation: rows.reduce((s, r) => s + r.monthlyDepreciation, 0),
    totalAccumulated: rows.reduce((s, r) => s + r.accumulatedDepreciation, 0),
    totalBookValue: rows.reduce((s, r) => s + r.bookValue, 0),
  };
}

// ============================================================================
// 3. EXECUTIVE KPI & RECONCILIATION ENGINE (SINGLE SOURCE OF TRUTH)
// ============================================================================
export interface ExecutiveKPIs {
  cashBalance: number;
  openingCash: number;
  totalCashIn: number;
  totalCashOut: number;
  totalRevenue: number;
  revenueTiramo: number;
  revenueTitip: number;
  freeKg: number;
  soldKg: number;
  salesTxCount: number;
  totalOpex: number;
  opexBaglog: number;
  opexUmum: number;
  totalCapex: number;
  totalExpenses: number; // OPEX + CAPEX
  depreciationAccumulated: number;
  depreciationApplied: number;
  netProfit: number;
  totalHarvestKg: number;
  activeBaglogCount: number;
  gramPerBaglog: number;
  totalReceivables: number;
  totalPayables: number;
  totalCapitalIn: number;
  totalCapitalReturned: number;
  netCapital: number;
  totalWagesEarned: number;
  totalWagesPaid: number;
  totalWagesCombined: number;
}

export function computeExecutiveKPIs(
  transactions: Transaction[],
  productionLogs: ProductionLog[],
  masterItems: MasterItem[],
  settings: TenantSettings,
  cycleIdFilter: string,
  attendanceLogs: AttendanceLog[] = [],
  allTransactionsForCash?: Transaction[],
  endDateCutoff?: string
): ExecutiveKPIs {
  const masterIndex = buildMasterDataIndex(masterItems);
  const openingCash = settings.openingCashBalance || 0;

  let totalRevenue = 0;
  let revenueTiramo = 0;
  let revenueTitip = 0;
  let freeKg = 0;
  let soldKg = 0;
  let salesTxCount = 0;
  let totalReceivables = 0;
  let totalPayables = 0;
  let totalCapitalIn = 0;
  let totalCapitalReturned = 0;
  let totalWagesPaid = 0;

  for (const tx of transactions) {
    const payState = classifyPaymentStatus(tx.paymentStatus, tx.paymentStatusId, masterIndex);
    const paid = payState === 'settled' ? tx.total : tx.paidAmount;
    const unpaid = Math.max(0, tx.total - paid);

    switch (tx.txCode) {
      case 'PJL': {
        totalRevenue += tx.total;
        if (unpaid > 0) {
          if (isUtangLiabilityTx(tx)) totalPayables += unpaid;
          else totalReceivables += unpaid;
        }

        const salesItem = findMasterItem(masterIndex, 'salesType', tx.salesTypeId, tx.salesChannel);
        const revGroup = String(salesItem?.meta.revenueGroup || '').toLowerCase();
        const isFree =
          revGroup === 'gratis' ||
          tx.salesChannel.toLowerCase().includes('gratis') ||
          tx.category.toLowerCase().includes('gratis') ||
          tx.total === 0;
        const isTitip =
          revGroup === 'titip jual' ||
          tx.salesChannel.toLowerCase().includes('titip') ||
          tx.category.toLowerCase().includes('titip');

        if (isFree) {
          freeKg += tx.quantity;
        } else {
          soldKg += tx.quantity;
          salesTxCount += 1;
          if (isTitip) revenueTitip += tx.total;
          else revenueTiramo += tx.total;
        }
        break;
      }
      case 'MDL':
        totalCapitalIn += tx.total;
        break;
      case 'UTG':
        totalPayables += unpaid > 0 ? unpaid : payState === 'unpaid' ? tx.total : 0;
        break;
      case 'PTG':
        totalReceivables += unpaid > 0 ? unpaid : payState === 'unpaid' ? tx.total : 0;
        break;
      case 'OPX':
        if (tx.workerId || tx.category.toLowerCase().includes('upah') || tx.category.toLowerCase().includes('gaji')) {
          totalWagesPaid += paid;
        }
        if (unpaid > 0) totalPayables += unpaid;
        break;
      case 'CPX':
        if (unpaid > 0) totalPayables += unpaid;
        break;
      case 'PMD':
        totalCapitalReturned += tx.total;
        break;
      case 'KSB':
        totalReceivables += unpaid;
        break;
      case 'REK':
        break;
    }
  }

  // Cash balance respects Periode Akhir cutoff if provided
  const cashSourceTxs = allTransactionsForCash
    ? allTransactionsForCash.filter((t) => {
        if (cycleIdFilter !== 'ALL' && t.cycleId !== cycleIdFilter) return false;
        if (endDateCutoff && t.date > endDateCutoff) return false;
        return true;
      })
    : transactions;

  let totalCashIn = 0;
  let totalCashOut = 0;
  for (const tx of cashSourceTxs) {
    const payState = classifyPaymentStatus(tx.paymentStatus, tx.paymentStatusId, masterIndex);
    const paid = payState === 'settled' ? tx.total : tx.paidAmount;
    const isTempo = isTempoPaymentMethod(tx.paymentMethod, tx.paymentMethodId, masterIndex);
    switch (tx.txCode) {
      case 'PJL':
      case 'MDL':
      case 'PTG':
        totalCashIn += paid;
        break;
      case 'UTG':
        totalCashIn += !isTempo ? paid : 0;
        break;
      case 'OPX':
      case 'CPX':
      case 'PMD':
      case 'KSB':
        totalCashOut += paid;
        break;
      case 'REK':
        if (tx.total >= 0) totalCashIn += tx.total;
        else totalCashOut += Math.abs(tx.total);
        break;
    }
  }

  const opex = computeOpexSplit(transactions, masterItems);
  const totalCapex = transactions
    .filter((t) => t.txCode === 'CPX')
    .reduce((s, t) => s + t.total, 0);

  const capexDep = computeCapexDepreciation(
    transactions,
    masterItems,
    endDateCutoff || undefined,
    settings.depreciationMethod || 'Garis Lurus'
  );

  const totalHarvestKg = productionLogs.reduce((s, p) => s + p.harvestKg, 0);

  const allCycles = masterItems.filter((m) => m.kind === 'cycle');
  const activeCycles = allCycles.filter((m) => m.active);
  const selectedCycle = findMasterItem(masterIndex, 'cycle', cycleIdFilter, cycleIdFilter);
  const activeBaglogCount =
    cycleIdFilter !== 'ALL'
      ? Number(selectedCycle?.meta.baglogCount || 10000)
      : activeCycles.reduce((s, c) => s + Number(c.meta.baglogCount || 0), 0) || 10000;

  const gramPerBaglog = activeBaglogCount > 0 ? (totalHarvestKg * 1000) / activeBaglogCount : 0;
  const depreciationApplied = settings.includeDepreciationInProfit ? capexDep.totalAccumulated : 0;
  const netProfit = revenueTiramo + revenueTitip - opex.totalOpex - depreciationApplied;
  const cashBalance = openingCash + totalCashIn - totalCashOut;
  const totalWagesEarned = attendanceLogs.reduce((s, a) => s + a.totalWage, 0);
  const totalWagesCombined = Math.max(totalWagesEarned, totalWagesPaid);

  return {
    cashBalance,
    openingCash,
    totalCashIn,
    totalCashOut,
    totalRevenue,
    revenueTiramo,
    revenueTitip,
    freeKg,
    soldKg,
    salesTxCount,
    totalOpex: opex.totalOpex,
    opexBaglog: opex.totalBaglog,
    opexUmum: opex.totalUmum,
    totalCapex,
    totalExpenses: opex.totalOpex + totalCapex,
    depreciationAccumulated: capexDep.totalAccumulated,
    depreciationApplied,
    netProfit,
    totalHarvestKg,
    activeBaglogCount,
    gramPerBaglog,
    totalReceivables,
    totalPayables,
    totalCapitalIn,
    totalCapitalReturned,
    netCapital: totalCapitalIn - totalCapitalReturned,
    totalWagesEarned,
    totalWagesPaid,
    totalWagesCombined,
  };
}

// ============================================================================
// 4. RECEIVABLES & PAYABLES AGING ENGINE
// ============================================================================
export interface AgingItem {
  tx: Transaction;
  paid: number;
  remaining: number;
  daysOutstanding: number;
  bucket: '0–7 Hari' | '8–30 Hari' | '31–60 Hari' | '>60 Hari';
}

export function computeAgingItems(
  transactions: Transaction[],
  kind: 'receivable' | 'payable',
  refDateIso?: string,
  masterItems: MasterItem[] = []
): {
  items: AgingItem[];
  totalRemaining: number;
  buckets: Record<'0–7 Hari' | '8–30 Hari' | '31–60 Hari' | '>60 Hari', number>;
} {
  const masterIndex = masterItems.length > 0 ? buildMasterDataIndex(masterItems) : undefined;
  const refTime = refDateIso ? new Date(`${refDateIso}T00:00:00`).getTime() : Date.now();
  const buckets: Record<'0–7 Hari' | '8–30 Hari' | '31–60 Hari' | '>60 Hari', number> = {
    '0–7 Hari': 0,
    '8–30 Hari': 0,
    '31–60 Hari': 0,
    '>60 Hari': 0,
  };

  const items: AgingItem[] = [];

  for (const tx of transactions) {
    const utangFlag = isUtangLiabilityTx(tx);
    const isMatch =
      kind === 'receivable'
        ? ['PJL', 'PTG', 'KSB'].includes(tx.txCode) && !utangFlag
        : ['UTG', 'OPX', 'CPX'].includes(tx.txCode) || utangFlag;
    if (!isMatch) continue;

    const payState = classifyPaymentStatus(tx.paymentStatus, tx.paymentStatusId, masterIndex);
    const paid = payState === 'settled' ? tx.total : tx.paidAmount;
    const remaining = Math.max(0, tx.total - paid);
    if (remaining <= 0) continue;

    const txTime = new Date(`${tx.date}T00:00:00`).getTime();
    const daysOutstanding = Math.max(0, Math.floor((refTime - txTime) / (1000 * 60 * 60 * 24)));

    let bucket: AgingItem['bucket'] = '0–7 Hari';
    if (daysOutstanding > 60) bucket = '>60 Hari';
    else if (daysOutstanding > 30) bucket = '31–60 Hari';
    else if (daysOutstanding > 7) bucket = '8–30 Hari';

    buckets[bucket] += remaining;
    items.push({ tx, paid, remaining, daysOutstanding, bucket });
  }

  items.sort((a, b) => b.daysOutstanding - a.daysOutstanding);

  return {
    items,
    totalRemaining: items.reduce((s, i) => s + i.remaining, 0),
    buckets,
  };
}

// ============================================================================
// 5. PROFIT SHARING ENGINE (PEMODAL & PENGELOLA)
// ============================================================================
export interface InvestorShareRow {
  investorId: string;
  code: string;
  name: string;
  baglogCount: number;
  agreedCapital: number;
  ownershipPct: number;
  allocationWeight: number;
  opexAllocationPct: number;
  actualCapital: number;
  capitalVariance: number;
  allocatedOpexUmum: number;
  allocatedOpexBaglog: number;
  allocatedCapex: number;
  estimatedProfitShare: number;
  roiPct: number;
}

export function computeProfitSharing(
  transactions: Transaction[],
  masterItems: MasterItem[],
  settings: TenantSettings
) {
  const investors = masterItems.filter((m) => m.kind === 'investor' && m.active);
  const totalAgreed = investors.reduce((s, i) => s + Number(i.meta.agreedCapital || 0), 0);
  const totalBaglog = investors.reduce((s, i) => s + Number(i.meta.baglogCount || 0), 0);
  const totalExplicitPct = investors.reduce((s, i) => s + Number(i.meta.ownershipPct || 0), 0);
  const totalWeight = investors.reduce(
    (s, i) => s + Number(i.meta.allocationWeight || i.meta.baglogCount || 0),
    0
  );

  const revenue = transactions.filter((t) => t.txCode === 'PJL').reduce((s, t) => s + t.total, 0);
  const opex = computeOpexSplit(transactions, masterItems);
  const totalCapex = transactions
    .filter((t) => t.txCode === 'CPX')
    .reduce((s, t) => s + t.total, 0);
  const grossProfit = revenue - opex.totalOpex;
  const zakatAmount = grossProfit > 0 ? grossProfit * (settings.zakatRate / 100) : 0;
  const netDistributable = grossProfit - zakatAmount;
  const investorPool =
    netDistributable > 0 ? netDistributable * (settings.investorShareRate / 100) : 0;
  const managerPool =
    netDistributable > 0 ? netDistributable * (settings.managerShareRate / 100) : 0;

  const rows: InvestorShareRow[] = investors.map((inv) => {
    const baglogCount = Number(inv.meta.baglogCount || 0);
    const agreedCapital = Number(inv.meta.agreedCapital || 0);
    const explicitPct = Number(inv.meta.ownershipPct || 0);
    const allocationWeight = Number(inv.meta.allocationWeight || baglogCount || 0);

    let ownershipPct = 0;
    if (totalExplicitPct > 0 && explicitPct > 0) {
      ownershipPct = (explicitPct / totalExplicitPct) * 100;
    } else if (totalAgreed > 0) {
      ownershipPct = (agreedCapital / totalAgreed) * 100;
    } else if (totalBaglog > 0) {
      ownershipPct = (baglogCount / totalBaglog) * 100;
    }

    const opexAllocationPct =
      totalWeight > 0 ? (allocationWeight / totalWeight) * 100 : ownershipPct;

    const actualCapital = transactions
      .filter(
        (t) =>
          t.txCode === 'MDL' &&
          (t.investorId === inv.id ||
            t.investorId === inv.code ||
            t.ownerName.toLowerCase() === inv.name.toLowerCase() ||
            t.counterparty.toLowerCase() === inv.name.toLowerCase())
      )
      .reduce((s, t) => s + t.total, 0);

    const capitalVariance = actualCapital - agreedCapital;
    const allocatedOpexUmum = opex.totalUmum * (opexAllocationPct / 100);
    const allocatedOpexBaglog = opex.totalBaglog * (ownershipPct / 100);
    const allocatedCapex = totalCapex * (ownershipPct / 100);
    const estimatedProfitShare = investorPool * (ownershipPct / 100);
    const roiPct = agreedCapital > 0 ? (estimatedProfitShare / agreedCapital) * 100 : 0;

    return {
      investorId: inv.id,
      code: inv.code,
      name: inv.name,
      baglogCount,
      agreedCapital,
      ownershipPct,
      allocationWeight,
      opexAllocationPct,
      actualCapital,
      capitalVariance,
      allocatedOpexUmum,
      allocatedOpexBaglog,
      allocatedCapex,
      estimatedProfitShare,
      roiPct,
    };
  });

  return {
    revenue,
    opexBaglog: opex.totalBaglog,
    opexUmum: opex.totalUmum,
    totalOpex: opex.totalOpex,
    totalCapex,
    grossProfit,
    zakatRate: settings.zakatRate,
    zakatAmount,
    netDistributable,
    investorShareRate: settings.investorShareRate,
    managerShareRate: settings.managerShareRate,
    investorPool,
    managerPool,
    totalAgreedCapital: totalAgreed,
    totalActualCapital: rows.reduce((s, r) => s + r.actualCapital, 0),
    rows,
  };
}

// ============================================================================
// 6. CLIMATE EVALUATION & PRODUCTION CUMULATIVE STATS
// ============================================================================
export function evaluateClimateLog(log: ClimateLog, settings: TenantSettings) {
  const avgTemp = (log.temp07 + log.temp12 + log.temp15) / 3;
  const avgRh = (log.rh07 + log.rh12 + log.rh15) / 3;

  const warnings: string[] = [];
  if (avgTemp > settings.tempMax || log.temp12 > settings.tempMax + 1) warnings.push('Terlalu Panas');
  if (avgTemp < settings.tempMin) warnings.push('Terlalu Dingin');
  if (avgRh < settings.rhMin) warnings.push('Terlalu Kering');
  if (avgRh > settings.rhMax) warnings.push('Terlalu Lembap');

  const status = warnings.length === 0 ? 'Ideal' : warnings.join(' · ');
  return {
    avgTemp,
    avgRh,
    status,
    isWarning: warnings.length > 0,
  };
}

export interface ProductionRowEnriched extends ProductionLog {
  soldKg: number;
  freeKg: number;
  cumulativeStockKg: number;
  gramPerBaglog: number;
  cumulativeGramPerBaglog: number;
}

export function computeProductionMonitor(
  logs: ProductionLog[],
  transactions: Transaction[],
  baglogCount: number
): ProductionRowEnriched[] {
  const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date));
  const safeBaglog = baglogCount > 0 ? baglogCount : 10000;

  let cumHarvest = 0;
  let cumSold = 0;
  let cumFree = 0;

  const salesByDate = new Map<string, { sold: number; free: number }>();
  for (const tx of transactions) {
    if (tx.txCode !== 'PJL') continue;
    const curr = salesByDate.get(tx.date) || { sold: 0, free: 0 };
    const isFree = tx.total === 0 || tx.salesChannel.toLowerCase().includes('gratis');
    if (isFree) curr.free += tx.quantity;
    else curr.sold += tx.quantity;
    salesByDate.set(tx.date, curr);
  }

  return sorted.map((log) => {
    const daySale = salesByDate.get(log.date) || { sold: 0, free: 0 };
    cumHarvest += log.harvestKg;
    cumSold += daySale.sold;
    cumFree += daySale.free;

    return {
      ...log,
      soldKg: daySale.sold,
      freeKg: daySale.free,
      cumulativeStockKg: Math.max(0, cumHarvest - cumSold - cumFree),
      gramPerBaglog: (log.harvestKg * 1000) / safeBaglog,
      cumulativeGramPerBaglog: (cumHarvest * 1000) / safeBaglog,
    };
  });
}

// ============================================================================
// 7. WORKER ATTENDANCE & WAGE RECONCILIATION
// ============================================================================
export interface WorkerWageSummary {
  workerId: string;
  workerName: string;
  wageScheme: string;
  rate: number;
  totalDays: number;
  totalKg: number;
  totalEarned: number;
  totalPaid: number;
  remaining: number;
  status: 'LUNAS' | 'SEBAGIAN' | 'BELUM';
}

export function computeWorkerWageSummaries(
  attendanceLogs: AttendanceLog[],
  transactions: Transaction[],
  masterItems: MasterItem[]
): WorkerWageSummary[] {
  const masterIndex = buildMasterDataIndex(masterItems);
  const allWorkers = masterItems.filter((m) => m.kind === 'worker');

  // Include active workers + inactive workers that still have historical attendance/payroll
  const workers = allWorkers.filter(
    (w) =>
      w.active ||
      attendanceLogs.some((a) => a.workerId === w.id) ||
      transactions.some((t) => t.workerId === w.id)
  );

  return workers.map((w) => {
    const logs = attendanceLogs.filter(
      (a) => a.workerId === w.id || a.workerName.toLowerCase() === w.name.toLowerCase()
    );
    const totalDays = logs.reduce((s, a) => s + a.workDays, 0);
    const totalKg = logs.reduce((s, a) => s + a.harvestKg, 0);
    const totalEarned = logs.reduce((s, a) => s + a.totalWage, 0);

    const totalPaid = transactions
      .filter(
        (t) =>
          t.txCode === 'OPX' &&
          (t.workerId === w.id ||
            (t.category.toLowerCase().includes('upah') &&
              (t.counterparty.toLowerCase() === w.name.toLowerCase() ||
                t.description.toLowerCase().includes(w.name.toLowerCase()))))
      )
      .reduce((s, t) => {
        const payState = classifyPaymentStatus(t.paymentStatus, t.paymentStatusId, masterIndex);
        return s + (payState === 'settled' ? t.total : t.paidAmount);
      }, 0);

    const remaining = Math.max(0, totalEarned - totalPaid);
    let status: 'LUNAS' | 'SEBAGIAN' | 'BELUM' = 'BELUM';
    if (totalEarned === 0 || remaining === 0) status = 'LUNAS';
    else if (totalPaid > 0) status = 'SEBAGIAN';

    return {
      workerId: w.id,
      workerName: w.name,
      wageScheme: String(w.meta.wageScheme || 'Harian'),
      rate: Number(w.meta.rate || 0),
      totalDays,
      totalKg,
      totalEarned,
      totalPaid,
      remaining,
      status,
    };
  });
}

// ============================================================================
// 8. DESCRIPTIVE STATISTICS & PEARSON CORRELATION ENGINE
// ============================================================================
export interface DescriptiveStats {
  min: number;
  max: number;
  avg: number;
  median: number;
  stdDev: number;
  sum: number;
  count: number;
}

export function computeDescriptiveStats(values: number[]): DescriptiveStats {
  if (values.length === 0) {
    return { min: 0, max: 0, avg: 0, median: 0, stdDev: 0, sum: 0, count: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((a, b) => a + b, 0);
  const avg = sum / values.length;
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance =
    values.reduce((acc, v) => acc + Math.pow(v - avg, 2), 0) / values.length;
  const stdDev = Math.sqrt(variance);

  return {
    min: sorted[0],
    max: sorted[sorted.length - 1],
    avg,
    median,
    stdDev,
    sum,
    count: values.length,
  };
}

export function computePearsonCorrelation(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return null;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  if (den === 0) return 0;
  return Math.max(-1, Math.min(1, num / den));
}
