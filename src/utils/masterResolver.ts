import type {
  AttendanceLog,
  BaglogBatch,
  ConsolidatedInvoice,
  InventoryItem,
  InvoiceSettlementStatus,
  MasterItem,
  MasterKind,
  PreOrder,
  SellerItem,
  Transaction,
  UnitItem,
  WorkspaceData,
} from '../types';
import {
  findSettledPaymentStatusMaster,
  isGratisStatusLabel,
  normalizePaymentStatus,
} from './paymentStatusHelper';
import { normalizeMasterCode } from './masterCode';

export interface MasterDataIndex {
  byId: Map<string, MasterItem>;
  byKindCode: Map<string, MasterItem>;
  byKindName: Map<string, MasterItem>;
  allByKind: Record<MasterKind, MasterItem[]>;
  activeByKind: Record<MasterKind, MasterItem[]>;
}

const ALL_MASTER_KINDS: MasterKind[] = [
  'txType',
  'category',
  'salesType',
  'paymentMethod',
  'paymentStatus',
  'product',
  'asset',
  'owner',
  'cycle',
  'investor',
  'worker',
  'customer',
  'vendor',
  'coa',
  'accountMapping',
];

function kindCodeKey(kind: MasterKind, code: string): string {
  return `${kind}::${normalizeMasterCode(code)}`;
}

function kindNameKey(kind: MasterKind, name: string): string {
  return `${kind}::${name.trim().toLowerCase()}`;
}

export function buildMasterDataIndex(masterItems: MasterItem[]): MasterDataIndex {
  const byId = new Map<string, MasterItem>();
  const byKindCode = new Map<string, MasterItem>();
  const byKindName = new Map<string, MasterItem>();
  const allByKind = {} as Record<MasterKind, MasterItem[]>;
  const activeByKind = {} as Record<MasterKind, MasterItem[]>;

  for (const k of ALL_MASTER_KINDS) {
    allByKind[k] = [];
    activeByKind[k] = [];
  }

  for (const item of masterItems) {
    byId.set(item.id, item);
    if (item.code) {
      byKindCode.set(kindCodeKey(item.kind, item.codeNormalized || item.code), item);
    }
    if (item.name) {
      byKindName.set(kindNameKey(item.kind, item.name), item);
    }
    if (allByKind[item.kind]) {
      allByKind[item.kind].push(item);
      if (item.active) {
        activeByKind[item.kind].push(item);
      }
    }
  }

  return { byId, byKindCode, byKindName, allByKind, activeByKind };
}

export function findMasterItem(
  index: MasterDataIndex,
  kind: MasterKind,
  idOrCode?: string,
  fallbackName?: string
): MasterItem | undefined {
  if (idOrCode) {
    const byId = index.byId.get(idOrCode);
    if (byId && byId.kind === kind) return byId;
    const byCode = index.byKindCode.get(kindCodeKey(kind, idOrCode));
    if (byCode) return byCode;
  }
  if (fallbackName) {
    const byName = index.byKindName.get(kindNameKey(kind, fallbackName));
    if (byName) return byName;
  }
  return undefined;
}

export function resolveMasterName(
  index: MasterDataIndex,
  kind: MasterKind,
  idOrCode?: string,
  fallback = ''
): string {
  const found = findMasterItem(index, kind, idOrCode, fallback);
  return found ? found.name : fallback;
}

export function resolveCycleDisplay(
  index: MasterDataIndex,
  cycleIdOrCode: string
): { code: string; name: string; label: string; item?: MasterItem } {
  const item = findMasterItem(index, 'cycle', cycleIdOrCode, cycleIdOrCode);
  if (!item) {
    return { code: cycleIdOrCode, name: cycleIdOrCode, label: cycleIdOrCode };
  }
  return {
    code: item.code,
    name: item.name,
    label: `${item.code} — ${item.name}`,
    item,
  };
}

export function findUnitItem(
  units: UnitItem[],
  idOrCode?: string,
  fallbackText?: string
): UnitItem | undefined {
  if (!units || units.length === 0) return undefined;
  if (idOrCode) {
    const trimmed = idOrCode.trim();
    const norm = normalizeMasterCode(trimmed);
    const byIdOrCode = units.find(
      (u) =>
        u.id === trimmed ||
        normalizeMasterCode(u.codeNormalized || u.code) === norm
    );
    if (byIdOrCode) return byIdOrCode;
  }
  if (fallbackText) {
    const lower = fallbackText.trim().toLowerCase();
    if (lower) {
      const bySymbolOrName = units.find(
        (u) =>
          u.symbol.trim().toLowerCase() === lower ||
          u.name.trim().toLowerCase() === lower ||
          normalizeMasterCode(u.code) === normalizeMasterCode(fallbackText)
      );
      if (bySymbolOrName) return bySymbolOrName;
    }
  }
  return undefined;
}

export function resolveUnitSymbol(
  units: UnitItem[],
  idOrCode?: string,
  fallbackText = ''
): string {
  const found = findUnitItem(units, idOrCode, fallbackText);
  return found ? found.symbol : fallbackText;
}

export function findSellerItem(
  sellers: SellerItem[],
  idOrCode?: string,
  fallbackName?: string
): SellerItem | undefined {
  if (!sellers || sellers.length === 0) return undefined;
  if (idOrCode) {
    const trimmed = idOrCode.trim();
    const norm = normalizeMasterCode(trimmed);
    const byIdOrCode = sellers.find(
      (s) =>
        s.id === trimmed ||
        normalizeMasterCode(s.codeNormalized || s.code) === norm
    );
    if (byIdOrCode) return byIdOrCode;
  }
  if (fallbackName) {
    const lower = fallbackName.trim().toLowerCase();
    if (lower) {
      const byName = sellers.find(
        (s) =>
          s.name.trim().toLowerCase() === lower ||
          normalizeMasterCode(s.code) === normalizeMasterCode(fallbackName)
      );
      if (byName) return byName;
    }
  }
  return undefined;
}

export function resolveSellerName(
  sellers: SellerItem[],
  idOrCode?: string,
  fallbackName = ''
): string {
  const found = findSellerItem(sellers, idOrCode, fallbackName);
  return found ? found.name : fallbackName;
}

export type SemanticPaymentState = 'settled' | 'partial' | 'unpaid';

/**
 * Classifies payment status semantically using Master Data `meta.stateGroup` first,
 * then falls back to standard Indonesian keywords so custom renamed statuses stay consistent.
 */
export function classifyPaymentStatus(
  paymentStatus: string,
  paymentStatusId?: string,
  index?: MasterDataIndex
): SemanticPaymentState {
  const rawLower = (paymentStatus || '').trim().toLowerCase();
  if (isGratisStatusLabel(rawLower)) {
    return 'settled';
  }
  if (index) {
    const item = findMasterItem(index, 'paymentStatus', paymentStatusId, paymentStatus);
    if (item && !isGratisStatusLabel(item.name)) {
      const group = String(item.meta?.stateGroup || '').toLowerCase();
      if (group === 'settled' || group === 'lunas' || group === 'paid') return 'settled';
      if (group === 'partial' || group === 'sebagian') return 'partial';
      if (group === 'unpaid' || group === 'belum lunas' || group === 'tempo') return 'unpaid';
    }
  }
  if (
    rawLower.includes('sebagian') ||
    rawLower.includes('partial') ||
    rawLower.includes('dp') ||
    rawLower.includes('cicil')
  ) {
    return 'partial';
  }
  if (
    rawLower.includes('belum') ||
    rawLower.includes('unpaid') ||
    rawLower.includes('tempo') ||
    rawLower.includes('piutang') ||
    rawLower.includes('utang') ||
    rawLower.includes('hutang')
  ) {
    return 'unpaid';
  }
  return 'settled';
}

/**
 * Derives canonical official invoice settlement status: LUNAS | PIUTANG | UTANG.
 */
export function deriveInvoiceSettlementStatus(
  inv: Pick<
    ConsolidatedInvoice,
    'settlementStatus' | 'remainingAmount' | 'totalAmount' | 'paymentStatus'
  >,
  linkedTxs?: Transaction[]
): InvoiceSettlementStatus {
  if (inv.remainingAmount <= 0 && inv.totalAmount > 0) {
    return 'LUNAS';
  }
  if (inv.settlementStatus === 'UTANG' || inv.settlementStatus === 'PIUTANG') {
    return inv.settlementStatus;
  }
  const statusLower = (inv.paymentStatus || '').toLowerCase();
  if (statusLower.includes('utang') && !statusLower.includes('piutang')) {
    return 'UTANG';
  }
  if (
    linkedTxs &&
    linkedTxs.length > 0 &&
    linkedTxs.every(
      (t) =>
        t.txCode === 'UTG' ||
        t.invoiceStatus === 'UTANG' ||
        ((t.paymentStatus || '').toLowerCase().includes('utang') &&
          !(t.paymentStatus || '').toLowerCase().includes('piutang'))
    )
  ) {
    return 'UTANG';
  }
  if (statusLower.includes('lunas') && !statusLower.includes('belum')) {
    return 'LUNAS';
  }
  return 'PIUTANG';
}

export function isTempoPaymentMethod(
  paymentMethod: string,
  paymentMethodId?: string,
  index?: MasterDataIndex
): boolean {
  if (index) {
    const item = findMasterItem(index, 'paymentMethod', paymentMethodId, paymentMethod);
    const channelType = String(item?.meta?.channelType || '').toLowerCase();
    if (channelType.includes('kredit') || channelType.includes('termin') || channelType.includes('tempo')) {
      return true;
    }
  }
  const lower = (paymentMethod || '').trim().toLowerCase();
  return lower.includes('tempo') || lower.includes('kredit') || lower.includes('termin');
}

/**
 * Hydrates a single Transaction so every human-readable label reflects the latest Master Data
 * while keeping legacy records intact if their original Master Data item was deactivated or not linked.
 */
export function resolveTransactionWithMaster(
  tx: Transaction,
  index: MasterDataIndex,
  units: UnitItem[] = [],
  sellers: SellerItem[] = []
): Transaction {
  const categoryItem = findMasterItem(index, 'category', tx.categoryId, tx.category);
  const salesItem = tx.salesTypeId || tx.salesChannel
    ? findMasterItem(index, 'salesType', tx.salesTypeId, tx.salesChannel)
    : undefined;
  const ownerItem = tx.ownerId
    ? findMasterItem(index, 'owner', tx.ownerId)
    : tx.ownerName
      ? findMasterItem(index, 'owner', undefined, tx.ownerName)
      : undefined;
  const sellerLookupId = tx.penjualId || tx.sellerId;
  const sellerItem = findSellerItem(sellers, sellerLookupId, tx.sellerName);
  const investorItem = tx.investorId
    ? findMasterItem(index, 'investor', tx.investorId)
    : undefined;
  const workerItem = tx.workerId
    ? findMasterItem(index, 'worker', tx.workerId)
    : undefined;
  const customerItem = tx.customerId
    ? findMasterItem(index, 'customer', tx.customerId)
    : undefined;
  const vendorItem = tx.vendorId
    ? findMasterItem(index, 'vendor', tx.vendorId)
    : undefined;
  const assetItem = tx.assetId
    ? findMasterItem(index, 'asset', tx.assetId)
    : tx.txCode === 'CPX' && tx.productName
      ? findMasterItem(index, 'asset', tx.productId, tx.productName)
      : undefined;
  const productItem = tx.productId
    ? findMasterItem(index, 'product', tx.productId)
    : tx.txCode === 'PJL' && tx.productName
      ? findMasterItem(index, 'product', undefined, tx.productName)
      : undefined;
  const methodItem = findMasterItem(index, 'paymentMethod', tx.paymentMethodId, tx.paymentMethod);
  const statusItem = findMasterItem(index, 'paymentStatus', tx.paymentStatusId, tx.paymentStatus);

  // Resolve counterparty priority: explicit customer/vendor/investor/worker ID -> fallback text
  let resolvedCounterparty = tx.counterparty;
  if (customerItem) resolvedCounterparty = customerItem.name;
  else if (vendorItem) resolvedCounterparty = vendorItem.name;
  else if ((tx.txCode === 'MDL' || tx.txCode === 'PMD') && investorItem) {
    resolvedCounterparty = investorItem.name;
  } else if ((tx.txCode === 'KSB' || (tx.txCode === 'OPX' && tx.workerId)) && workerItem) {
    resolvedCounterparty = workerItem.name;
  }

  // Resolve productName priority: explicit assetId (CAPEX) or productId -> fallback text
  let resolvedProductName = tx.productName;
  if (tx.txCode === 'CPX' && assetItem) {
    resolvedProductName = assetItem.name;
  } else if (productItem) {
    resolvedProductName = productItem.name;
  }

  // Resolve ownerName: explicit ownerId, or investor name on MDL/PMD
  let resolvedOwnerName = tx.ownerName;
  if (ownerItem) {
    resolvedOwnerName = ownerItem.name;
  } else if ((tx.txCode === 'MDL' || tx.txCode === 'PMD') && investorItem) {
    resolvedOwnerName = investorItem.name;
  }

  const unitItem = findUnitItem(units, tx.satuanId, tx.unit);

  // Heal any historical/corrupted status where total > 0 was accidentally stamped "Gratis"
  let resolvedPaymentStatus = statusItem ? statusItem.name : tx.paymentStatus;
  let resolvedPaymentStatusId = tx.paymentStatusId || statusItem?.id;
  if (tx.total > 0) {
    const normalized = normalizePaymentStatus({
      status: tx.invoiceStatus === 'LUNAS' ? 'LUNAS' : resolvedPaymentStatus,
      totalAmount: tx.total,
      paidAmount: tx.paidAmount,
      remainingAmount: Math.max(0, tx.total - tx.paidAmount),
    });
    if (isGratisStatusLabel(resolvedPaymentStatus) || normalized === 'LUNAS') {
      const safeSettled = findSettledPaymentStatusMaster(index.allByKind.paymentStatus || []);
      if (normalized === 'LUNAS') {
        resolvedPaymentStatus = safeSettled?.name || 'Lunas';
        resolvedPaymentStatusId = safeSettled?.id || (isGratisStatusLabel(statusItem?.name) ? undefined : resolvedPaymentStatusId);
      } else if (isGratisStatusLabel(resolvedPaymentStatus)) {
        resolvedPaymentStatus = normalized === 'SEBAGIAN' ? 'Sebagian' : 'Belum Lunas';
        resolvedPaymentStatusId = undefined;
      }
    }
  }

  return {
    ...tx,
    categoryId: tx.categoryId || categoryItem?.id,
    category: categoryItem ? categoryItem.name : tx.category,
    salesTypeId: tx.salesTypeId || salesItem?.id,
    salesChannel: salesItem ? salesItem.name : tx.salesChannel,
    ownerId: tx.ownerId || ownerItem?.id,
    ownerName: resolvedOwnerName,
    penjualId: tx.penjualId || sellerItem?.id || (sellerLookupId && sellerItem ? sellerItem.id : undefined),
    sellerId: tx.penjualId || tx.sellerId || sellerItem?.id,
    sellerName: sellerItem ? sellerItem.name : tx.sellerName,
    counterparty: resolvedCounterparty,
    productId: tx.productId || productItem?.id,
    assetId: tx.assetId || assetItem?.id,
    productName: resolvedProductName,
    satuanId: tx.satuanId || unitItem?.id,
    unit: unitItem ? unitItem.symbol : tx.unit,
    paymentMethodId: tx.paymentMethodId || methodItem?.id,
    paymentMethod: methodItem ? methodItem.name : tx.paymentMethod,
    paymentStatusId: resolvedPaymentStatusId,
    paymentStatus: resolvedPaymentStatus,
  };
}

/**
 * Resolves the full WorkspaceData reactively from Master Data (Single Source of Truth).
 * - Renaming any Master Data entity immediately updates historical transactions, attendance,
 *   baglog batches, pre-orders, invoices, charts, and search index.
 * - Inactive Master Data items remain resolvable for historical records while staying hidden
 *   from new-entry dropdowns (`index.activeByKind`).
 * - Paid attendance logs preserve `rateSnapshot` & `totalWage` so historical payroll is immutable.
 */
export function resolveWorkspaceWithMasterData(raw: WorkspaceData): WorkspaceData {
  const units = raw.units || [];
  const sellers = raw.sellers || [];
  const masterItems = raw.masterItems.map((m) => {
    if (m.kind !== 'product') return m;
    const unitRef = findUnitItem(
      units,
      typeof m.meta.satuanId === 'string' ? m.meta.satuanId : undefined,
      typeof m.meta.unit === 'string' ? m.meta.unit : undefined
    );
    if (!unitRef) return m;
    return {
      ...m,
      meta: {
        ...m.meta,
        satuanId: (typeof m.meta.satuanId === 'string' && m.meta.satuanId) || unitRef.id,
        unit: unitRef.symbol,
      },
    };
  });
  const index = buildMasterDataIndex(masterItems);

  const transactions = raw.transactions.map((tx) =>
    resolveTransactionWithMaster(tx, index, units, sellers)
  );

  // Track cumulative wage payments per worker to determine historical paid attendance logs
  const paidByWorker = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.txCode === 'OPX' && tx.workerId && tx.paidAmount > 0) {
      paidByWorker.set(tx.workerId, (paidByWorker.get(tx.workerId) || 0) + tx.paidAmount);
    }
  }

  // Sort attendance oldest-first per worker to apply FIFO paid detection while preserving original order
  const paidLogIds = new Set<string>();
  const logsByWorker = new Map<string, AttendanceLog[]>();
  for (const log of raw.attendanceLogs) {
    if (log.paid) {
      paidLogIds.add(log.id);
      continue;
    }
    const list = logsByWorker.get(log.workerId) || [];
    list.push(log);
    logsByWorker.set(log.workerId, list);
  }
  for (const [workerId, logs] of logsByWorker.entries()) {
    let remainingPaid = paidByWorker.get(workerId) || 0;
    const sorted = [...logs].sort((a, b) => a.date.localeCompare(b.date));
    for (const log of sorted) {
      if (remainingPaid >= log.totalWage && log.totalWage > 0) {
        paidLogIds.add(log.id);
        remainingPaid -= log.totalWage;
      }
    }
  }

  const attendanceLogs: AttendanceLog[] = raw.attendanceLogs.map((att) => {
    const workerItem = findMasterItem(index, 'worker', att.workerId, att.workerName);
    const isHistoricalPaid = Boolean(att.paid || paidLogIds.has(att.id));
    // Historical paid logs ALWAYS keep rateSnapshot & totalWage immutable.
    // Unpaid logs reflect updated worker master rate & wageScheme automatically!
    if (!isHistoricalPaid && workerItem) {
      const liveScheme = workerItem.meta.wageScheme === 'Per KG' ? 'Per KG' : 'Harian';
      const liveRate = Number(workerItem.meta.rate ?? att.rateSnapshot);
      const liveWage =
        liveScheme === 'Harian'
          ? Math.round((att.workDays || 0) * liveRate)
          : Math.round((att.harvestKg || 0) * liveRate);
      return {
        ...att,
        workerName: workerItem.name,
        wageScheme: liveScheme,
        rateSnapshot: liveRate,
        totalWage: liveWage > 0 ? liveWage : att.totalWage,
        paid: false,
      };
    }

    return {
      ...att,
      workerName: workerItem ? workerItem.name : att.workerName,
      paid: isHistoricalPaid,
    };
  });

  const baglogBatches: BaglogBatch[] = raw.baglogBatches.map((batch) => {
    const vendor = findMasterItem(index, 'vendor', batch.supplierId, batch.supplier);
    return {
      ...batch,
      supplierId: batch.supplierId || vendor?.id,
      supplier: vendor ? vendor.name : batch.supplier,
    };
  });

  const preOrders: PreOrder[] = raw.preOrders.map((po) => {
    const customer = findMasterItem(index, 'customer', po.customerId, po.customerName);
    return {
      ...po,
      customerId: po.customerId || customer?.id,
      customerName: customer ? customer.name : po.customerName,
    };
  });

  const inventoryItems: InventoryItem[] = (raw.inventoryItems || []).map((inv) => {
    const unitRef = findUnitItem(units, inv.satuanId, inv.unit);
    return {
      ...inv,
      satuanId: inv.satuanId || unitRef?.id,
      unit: unitRef ? unitRef.symbol : inv.unit,
    };
  });

  const txById = new Map(transactions.map((t) => [t.id, t]));
  const invoices: ConsolidatedInvoice[] = (raw.invoices || []).map((inv) => {
    const customerItem = findMasterItem(index, 'customer', inv.pelangganId, inv.customerName);
    const resolvedItems = (inv.items || []).map((line) => {
      const sourceIds =
        Array.isArray(line.sourceTransactionIds) && line.sourceTransactionIds.length > 0
          ? line.sourceTransactionIds
          : line.txId
            ? [line.txId]
            : [];
      const liveGroup = sourceIds
        .map((id) => txById.get(id))
        .filter((t): t is Transaction => Boolean(t));
      const liveTx = liveGroup[0] || txById.get(line.txId);
      const unitRef = findUnitItem(units, liveTx?.satuanId || line.satuanId, liveTx?.unit || line.unit);
      const productRef = findMasterItem(
        index,
        'product',
        liveTx?.productId || line.productId || line.jenisProdukId,
        liveTx?.productName || line.productName
      );
      const salesTypeRef = findMasterItem(
        index,
        'salesType',
        liveTx?.salesTypeId || line.salesTypeId,
        liveTx?.salesChannel || line.salesChannel
      );
      const sellerRef = findSellerItem(
        sellers,
        liveTx?.penjualId || liveTx?.sellerId || line.penjualId,
        liveTx?.sellerName || line.sellerName
      );
      const livePaidSum =
        liveGroup.length > 0
          ? liveGroup.reduce((sum, t) => sum + (t.paidAmount || 0), 0)
          : line.paidAmount;

      return {
        ...line,
        productId: liveTx?.productId || line.productId || productRef?.id,
        productName: productRef
          ? productRef.name
          : salesTypeRef && !line.productId && !liveTx?.productId
            ? salesTypeRef.name
            : liveTx?.productName || line.productName,
        salesTypeId: liveTx?.salesTypeId || line.salesTypeId || salesTypeRef?.id,
        salesChannel: salesTypeRef ? salesTypeRef.name : liveTx?.salesChannel || line.salesChannel,
        satuanId: liveTx?.satuanId || line.satuanId || unitRef?.id,
        unit: unitRef ? unitRef.symbol : liveTx?.unit || line.unit,
        penjualId: liveTx?.penjualId || line.penjualId || sellerRef?.id,
        sellerName: sellerRef ? sellerRef.name : liveTx?.sellerName || line.sellerName,
        paidAmount: livePaidSum,
        paymentStatus: liveGroup.length === 1 && liveTx ? liveTx.paymentStatus : line.paymentStatus,
        sourceTransactionIds: sourceIds.length > 0 ? sourceIds : line.sourceTransactionIds,
        mergedTxCount: line.mergedTxCount || sourceIds.length || 1,
      };
    });

    const sellerNameSet = new Set<string>();
    const penjualIdSet = new Set<string>(inv.penjualIds || []);
    for (const id of penjualIdSet) {
      const s = findSellerItem(sellers, id);
      if (s) sellerNameSet.add(s.name);
    }
    for (const line of resolvedItems) {
      if (line.penjualId) penjualIdSet.add(line.penjualId);
      if (line.sellerName) sellerNameSet.add(line.sellerName);
    }
    if (sellerNameSet.size === 0 && Array.isArray(inv.sellerNames)) {
      inv.sellerNames.forEach((n) => {
        if (n) sellerNameSet.add(resolveSellerName(sellers, undefined, n));
      });
    }

    const methodRef = findMasterItem(index, 'paymentMethod', undefined, inv.paymentMethod);
    const statusRef = findMasterItem(index, 'paymentStatus', undefined, inv.paymentStatus);
    const allSourceIds = Array.from(
      new Set([...(inv.sourceTransactionIds || []), ...(inv.transactionIds || [])])
    );
    const linkedLiveTxs = allSourceIds
      .map((id) => txById.get(id))
      .filter((t): t is Transaction => Boolean(t));

    const customerPhone =
      String(customerItem?.meta?.phone || customerItem?.meta?.whatsapp || customerItem?.meta?.telepon || '').trim() ||
      inv.customerPhone ||
      undefined;

    const resolvedSettlementStatus = deriveInvoiceSettlementStatus(
      {
        settlementStatus: inv.settlementStatus,
        remainingAmount: inv.remainingAmount,
        totalAmount: inv.totalAmount,
        paymentStatus: statusRef ? statusRef.name : inv.paymentStatus,
      },
      linkedLiveTxs
    );

    const safeSettledMaster = findSettledPaymentStatusMaster(index.allByKind.paymentStatus || []);
    let resolvedInvPaymentStatus = statusRef ? statusRef.name : inv.paymentStatus;
    if (inv.totalAmount > 0 && (resolvedSettlementStatus === 'LUNAS' || isGratisStatusLabel(resolvedInvPaymentStatus))) {
      resolvedInvPaymentStatus =
        resolvedSettlementStatus === 'LUNAS'
          ? safeSettledMaster?.name || 'Lunas'
          : inv.paidAmount > 0
            ? 'Sebagian'
            : 'Belum Lunas';
    }

    return {
      ...inv,
      pelangganId: inv.pelangganId || customerItem?.id || '',
      customerName: customerItem ? customerItem.name : inv.customerName,
      customerPhone,
      transactionIds: allSourceIds,
      sourceTransactionIds: allSourceIds,
      penjualIds: Array.from(penjualIdSet),
      sellerNames: Array.from(sellerNameSet),
      items: resolvedItems,
      settlementStatus: resolvedSettlementStatus,
      paymentMethod: methodRef ? methodRef.name : inv.paymentMethod,
      paymentStatus: resolvedInvPaymentStatus,
    };
  });

  return {
    ...raw,
    masterItems,
    units,
    sellers,
    invoices,
    transactions,
    attendanceLogs,
    baglogBatches,
    preOrders,
    inventoryItems,
  };
}

export interface MasterUsageReport {
  inUse: boolean;
  count: number;
  summary: string;
  details: string[];
}

/**
 * Comprehensive Safe Delete check across all workspace collections (ID, code, and legacy name).
 */
export function checkMasterItemUsage(
  item: MasterItem,
  data: WorkspaceData
): MasterUsageReport {
  const details: string[] = [];
  let count = 0;

  const id = item.id;
  const code = item.code;
  const normCode = normalizeMasterCode(item.codeNormalized || item.code);
  const nameLower = item.name.trim().toLowerCase();

  const matchesText = (val?: string) =>
    Boolean(val && val.trim().toLowerCase() === nameLower);
  const matchesCode = (val?: string) =>
    Boolean(val && normalizeMasterCode(val) === normCode);

  if (item.kind === 'txType') {
    const txHits = data.transactions.filter((t) => matchesCode(t.txCode)).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi (${code})`);
    }
  } else if (item.kind === 'category') {
    const txHits = data.transactions.filter(
      (t) => t.categoryId === id || matchesText(t.category)
    ).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi`);
    }
  } else if (item.kind === 'salesType') {
    const txHits = data.transactions.filter(
      (t) => t.salesTypeId === id || matchesText(t.salesChannel)
    ).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi penjualan`);
    }
  } else if (item.kind === 'paymentMethod') {
    const txHits = data.transactions.filter(
      (t) => t.paymentMethodId === id || matchesText(t.paymentMethod)
    ).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi`);
    }
  } else if (item.kind === 'paymentStatus') {
    const txHits = data.transactions.filter(
      (t) => t.paymentStatusId === id || matchesText(t.paymentStatus)
    ).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi`);
    }
  } else if (item.kind === 'owner') {
    const txHits = data.transactions.filter(
      (t) => t.ownerId === id || matchesText(t.ownerName)
    ).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi`);
    }
  } else if (item.kind === 'product') {
    const txHits = data.transactions.filter(
      (t) => t.productId === id || matchesText(t.productName)
    ).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi`);
    }
  } else if (item.kind === 'asset') {
    const txHits = data.transactions.filter(
      (t) => t.assetId === id || (t.txCode === 'CPX' && matchesText(t.productName))
    ).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi CAPEX`);
    }
  } else if (item.kind === 'cycle') {
    const txHits = data.transactions.filter((t) => matchesCode(t.cycleId) || t.cycleId === id).length;
    const prodHits = data.productionLogs.filter((p) => matchesCode(p.cycleId) || p.cycleId === id).length;
    const clmHits = data.climateLogs.filter((c) => matchesCode(c.cycleId) || c.cycleId === id).length;
    const attHits = data.attendanceLogs.filter((a) => matchesCode(a.cycleId) || a.cycleId === id).length;
    const batchHits = data.baglogBatches.filter((b) => matchesCode(b.cycleId) || b.cycleId === id).length;
    if (txHits > 0) { count += txHits; details.push(`${txHits} transaksi`); }
    if (prodHits > 0) { count += prodHits; details.push(`${prodHits} log panen`); }
    if (clmHits > 0) { count += clmHits; details.push(`${clmHits} log iklim`); }
    if (attHits > 0) { count += attHits; details.push(`${attHits} absensi`); }
    if (batchHits > 0) { count += batchHits; details.push(`${batchHits} batch baglog`); }
  } else if (item.kind === 'investor') {
    const txHits = data.transactions.filter(
      (t) => t.investorId === id || matchesCode(t.investorId)
    ).length;
    const memHits = data.members.filter((m) => m.investorId === id).length;
    if (txHits > 0) { count += txHits; details.push(`${txHits} transaksi modal/bagi hasil`); }
    if (memHits > 0) { count += memHits; details.push(`${memHits} akun anggota`); }
  } else if (item.kind === 'worker') {
    const attHits = data.attendanceLogs.filter(
      (a) => a.workerId === id || matchesText(a.workerName)
    ).length;
    const txHits = data.transactions.filter((t) => t.workerId === id).length;
    if (attHits > 0) { count += attHits; details.push(`${attHits} log absensi`); }
    if (txHits > 0) { count += txHits; details.push(`${txHits} transaksi upah/kasbon`); }
  } else if (item.kind === 'customer') {
    const txHits = data.transactions.filter(
      (t) => t.customerId === id || (['PJL', 'PTG'].includes(t.txCode) && matchesText(t.counterparty))
    ).length;
    const poHits = data.preOrders.filter(
      (p) => p.customerId === id || matchesText(p.customerName)
    ).length;
    const invHits = (data.invoices || []).filter(
      (inv) => inv.pelangganId === id || matchesText(inv.customerName)
    ).length;
    if (txHits > 0) { count += txHits; details.push(`${txHits} transaksi penjualan/piutang`); }
    if (poHits > 0) { count += poHits; details.push(`${poHits} pre-order`); }
    if (invHits > 0) { count += invHits; details.push(`${invHits} invoice gabungan`); }
  } else if (item.kind === 'vendor') {
    const txHits = data.transactions.filter(
      (t) => t.vendorId === id || (['OPX', 'CPX', 'UTG'].includes(t.txCode) && matchesText(t.counterparty))
    ).length;
    const batchHits = data.baglogBatches.filter(
      (b) => b.supplierId === id || matchesText(b.supplier)
    ).length;
    if (txHits > 0) { count += txHits; details.push(`${txHits} transaksi belanja/utang`); }
    if (batchHits > 0) { count += batchHits; details.push(`${batchHits} batch baglog`); }
  } else if (item.kind === 'coa') {
    const mapHits = data.masterItems.filter(
      (m) =>
        m.kind === 'accountMapping' &&
        (String(m.meta.debitCode || '') === code ||
          String(m.meta.creditCode || '') === code ||
          String(m.meta.baglogDebitCode || '') === code ||
          String(m.meta.wageDebitCode || '') === code ||
          String(m.meta.debitCreditUnpaid || '') === code)
    ).length;
    if (mapHits > 0) {
      count += mapHits;
      details.push(`${mapHits} aturan mapping akun`);
    }
  } else if (item.kind === 'accountMapping') {
    const txHits = data.transactions.filter((t) => matchesCode(t.txCode)).length;
    if (txHits > 0) {
      count += txHits;
      details.push(`${txHits} transaksi jurnal (${code})`);
    }
  }

  return {
    inUse: count > 0,
    count,
    details,
    summary:
      count > 0
        ? `Data "${item.name}" masih digunakan di ${details.join(', ')}. Gunakan Nonaktifkan agar riwayat tetap aman.`
        : '',
  };
}

/**
 * Safe Delete check for Satuan (UnitItem) across transactions, products, and inventory items.
 */
export function checkUnitUsage(unit: UnitItem, data: WorkspaceData): MasterUsageReport {
  const details: string[] = [];
  let count = 0;

  const normCode = normalizeMasterCode(unit.codeNormalized || unit.code);
  const symbolLower = unit.symbol.trim().toLowerCase();
  const nameLower = unit.name.trim().toLowerCase();

  const matchesUnitRef = (satuanId?: string, text?: string): boolean => {
    if (satuanId) {
      if (satuanId === unit.id || normalizeMasterCode(satuanId) === normCode) return true;
      return false;
    }
    const clean = (text || '').trim().toLowerCase();
    return Boolean(clean && (clean === symbolLower || clean === nameLower));
  };

  const txHits = data.transactions.filter((t) => matchesUnitRef(t.satuanId, t.unit)).length;
  if (txHits > 0) {
    count += txHits;
    details.push(`${txHits} transaksi`);
  }

  const productHits = data.masterItems.filter(
    (m) =>
      m.kind === 'product' &&
      matchesUnitRef(
        typeof m.meta.satuanId === 'string' ? m.meta.satuanId : undefined,
        typeof m.meta.unit === 'string' ? m.meta.unit : undefined
      )
  ).length;
  if (productHits > 0) {
    count += productHits;
    details.push(`${productHits} produk`);
  }

  const invHits = (data.inventoryItems || []).filter((inv) =>
    matchesUnitRef(inv.satuanId, inv.unit)
  ).length;
  if (invHits > 0) {
    count += invHits;
    details.push(`${invHits} item inventaris`);
  }

  const invoiceHits = (data.invoices || []).filter((inv) =>
    (inv.items || []).some((line) => matchesUnitRef(line.satuanId, line.unit))
  ).length;
  if (invoiceHits > 0) {
    count += invoiceHits;
    details.push(`${invoiceHits} invoice gabungan`);
  }

  return {
    inUse: count > 0,
    count,
    details,
    summary:
      count > 0
        ? `Satuan "${unit.name} (${unit.symbol})" masih digunakan di ${details.join(', ')}. Gunakan Nonaktifkan agar riwayat tetap aman.`
        : '',
  };
}

/**
 * Safe Delete check for Penjual (SellerItem) across transactions and consolidated invoices.
 */
export function checkSellerUsage(seller: SellerItem, data: WorkspaceData): MasterUsageReport {
  const details: string[] = [];
  let count = 0;

  const normCode = normalizeMasterCode(seller.codeNormalized || seller.code);
  const nameLower = seller.name.trim().toLowerCase();

  const matchesSellerRef = (idOrCode?: string, fallbackName?: string): boolean => {
    if (idOrCode) {
      if (idOrCode === seller.id || normalizeMasterCode(idOrCode) === normCode) return true;
    }
    if (fallbackName && fallbackName.trim().toLowerCase() === nameLower) return true;
    return false;
  };

  const txHits = data.transactions.filter((t) =>
    matchesSellerRef(t.penjualId || t.sellerId, t.sellerName)
  ).length;
  if (txHits > 0) {
    count += txHits;
    details.push(`${txHits} transaksi penjualan`);
  }

  const invoiceHits = (data.invoices || []).filter(
    (inv) =>
      (inv.penjualIds || []).some((id) => matchesSellerRef(id)) ||
      (inv.items || []).some((line) => matchesSellerRef(line.penjualId, line.sellerName))
  ).length;
  if (invoiceHits > 0) {
    count += invoiceHits;
    details.push(`${invoiceHits} invoice gabungan`);
  }

  return {
    inUse: count > 0,
    count,
    details,
    summary:
      count > 0
        ? `Penjual "${seller.name}" masih tercatat di ${details.join(', ')}. Gunakan Nonaktifkan agar riwayat tetap aman.`
        : '',
  };
}
