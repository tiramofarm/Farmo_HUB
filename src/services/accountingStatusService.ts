import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../lib/firebase';
import type {
  ConsolidatedInvoice,
  InvoiceSettlementStatus,
  MasterItem,
  Role,
  SellerItem,
  Transaction,
  UnitItem,
} from '../types';
import {
  computePaymentStatus,
  sanitizePayload,
  tenantDocRef,
  tenantSubDocRef,
  toSafeMoney,
  type CanonicalPaymentStatus,
} from './billingSyncService';
import {
  findSettledPaymentStatusMaster,
  normalizePaymentStatus,
  type NormalizedPaymentStatus,
} from '../utils/paymentStatusHelper';
import {
  getInvoiceAllSourceTransactionIds,
  rebuildConsolidatedInvoiceFromTransactions,
} from './invoiceService';

const MAX_BATCH_OPS = 400;

export type AccountingPaymentStatus = CanonicalPaymentStatus;

export interface UpdateTransactionPaymentStatusParams {
  tenantId: string;
  transaction: Transaction;
  targetStatus: AccountingPaymentStatus;
  paidAmount: number;
  paymentMethod?: string;
  paymentMethodId?: string;
  paymentStatusId?: string;
  paidAt?: string;
  notes?: string;
  attachmentUrl?: string;
  actorUid?: string;
  actorName: string;
  actorRole?: Role;
  reason?: string;
  /** Optional workspace context for accurate parent invoice recalculation */
  allTransactions?: Transaction[];
  allInvoices?: ConsolidatedInvoice[];
  masterItems?: MasterItem[];
  units?: UnitItem[];
  sellers?: SellerItem[];
}

export interface UpdateTransactionPaymentStatusResult {
  transactionId: string;
  status: NormalizedPaymentStatus;
  paymentStatus: string;
  paidAmount: number;
  remainingAmount: number;
  syncedInvoiceId?: string;
  syncedInvoiceNumber?: string;
  syncedInvoiceStatus?: InvoiceSettlementStatus;
  syncedAt: string;
}

export interface BatchTransactionStatusUpdateItem {
  transaction: Transaction;
  targetStatus: AccountingPaymentStatus;
  paidAmount: number;
  paymentMethod?: string;
  paymentMethodId?: string;
  paymentStatusId?: string;
  paidAt?: string;
  notes?: string;
}

export interface BatchUpdateTransactionsStatusParams {
  tenantId: string;
  items: BatchTransactionStatusUpdateItem[];
  actorUid?: string;
  actorName: string;
  actorRole?: Role;
  reason?: string;
  allTransactions?: Transaction[];
  allInvoices?: ConsolidatedInvoice[];
  masterItems?: MasterItem[];
  units?: UnitItem[];
  sellers?: SellerItem[];
}

export interface BatchUpdateTransactionsStatusResult {
  updatedCount: number;
  skippedCount: number;
  syncedInvoiceIds: string[];
  syncedAt: string;
}

/**
 * Deterministic canonical accounting payment status helper.
 * Strictly prevents any transaction with totalAmount > 0 from ever being labeled GRATIS.
 */
export function computeCanonicalAccountingStatus(
  totalAmount: number,
  paidAmount: number,
  requestedStatus?: AccountingPaymentStatus
): {
  canonicalStatus: NormalizedPaymentStatus;
  displayPaymentStatus: string;
  safePaidAmount: number;
  safeRemainingAmount: number;
} {
  const safeTotal = toSafeMoney(totalAmount);

  if (safeTotal === 0) {
    return {
      canonicalStatus: 'GRATIS',
      displayPaymentStatus: 'Lunas',
      safePaidAmount: 0,
      safeRemainingAmount: 0,
    };
  }

  let safePaid = Math.min(safeTotal, toSafeMoney(paidAmount));
  if (requestedStatus === 'LUNAS') {
    safePaid = safeTotal;
  } else if (requestedStatus === 'BELUM_LUNAS') {
    safePaid = 0;
  } else if (requestedStatus === 'SEBAGIAN') {
    if (safePaid >= safeTotal) {
      safePaid = safeTotal;
    }
  }

  const safeRemaining = Math.max(0, toSafeMoney(safeTotal - safePaid));
  const canonical: CanonicalPaymentStatus = computePaymentStatus(safeTotal, safePaid);
  const displayPaymentStatus =
    canonical === 'LUNAS'
      ? 'Lunas'
      : canonical === 'SEBAGIAN'
        ? 'Sebagian'
        : 'Belum Lunas';

  return {
    canonicalStatus: canonical,
    displayPaymentStatus,
    safePaidAmount: safePaid,
    safeRemainingAmount: safeRemaining,
  };
}

/** Translates Firestore / validation errors into actionable Indonesian toast messages */
export function formatAccountingStatusError(
  error: unknown,
  fallback = 'Gagal memperbarui status pembayaran transaksi.'
): string {
  const rawMessage = error instanceof Error ? error.message : String(error || '');
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const lower = `${code} ${rawMessage}`.toLowerCase();

  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'Akses ditolak oleh aturan keamanan database. Pastikan Anda login dengan akun Founder atau Management yang aktif lalu coba lagi.';
  }
  if (lower.includes('not-found') || lower.includes('no document to update')) {
    return 'Dokumen transaksi atau referensi terkait tidak ditemukan di database. Muat ulang halaman lalu coba lagi.';
  }
  if (lower.includes('invalid-argument') || lower.includes('unsupported field value')) {
    return 'Format data pembayaran tidak valid. Periksa kembali nominal pembayaran dan tanggal lalu coba lagi.';
  }
  if (lower.includes('quota') || lower.includes('resource-exhausted')) {
    return 'Kuota harian Firestore Spark sementara tercapai. Silakan coba kembali setelah reset kuota.';
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
    return 'Koneksi ke server database terganggu. Periksa koneksi internet Anda lalu coba lagi.';
  }
  if (rawMessage && !rawMessage.startsWith('{')) {
    return rawMessage;
  }
  return fallback;
}

type BatchOp =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown>; merge?: boolean }
  | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> };

async function commitAccountingBatchInChunks(
  database: Firestore,
  operations: BatchOp[]
): Promise<void> {
  if (operations.length === 0) return;
  for (let i = 0; i < operations.length; i += MAX_BATCH_OPS) {
    const chunk = operations.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(database);
    for (const op of chunk) {
      if (op.type === 'set') {
        if (op.merge) {
          batch.set(op.ref, op.data, { merge: true });
        } else {
          batch.set(op.ref, op.data);
        }
      } else {
        batch.update(op.ref, op.data);
      }
    }
    await batch.commit();
  }
}

async function touchMasterSyncSafely(database: Firestore, tenantId: string): Promise<void> {
  try {
    const batch = writeBatch(database);
    batch.update(tenantDocRef(database, tenantId), {
      lastMasterSyncAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    console.warn(`[accountingStatus] touchMasterSyncSafely warning on tenants/${tenantId}:`, err);
  }
}

function resolvePaymentStatusMasterId(
  canonicalStatus: NormalizedPaymentStatus,
  masterItems?: MasterItem[],
  explicitId?: string
): string | undefined {
  if (explicitId) return explicitId;
  if (!masterItems || masterItems.length === 0) return undefined;
  const statuses = masterItems.filter((m) => m.kind === 'paymentStatus');
  if (canonicalStatus === 'LUNAS') {
    return findSettledPaymentStatusMaster(statuses)?.id;
  }
  if (canonicalStatus === 'SEBAGIAN') {
    return statuses.find((s) => {
      const n = s.name.trim().toLowerCase();
      return n.includes('sebagian') || n.includes('dp') || n.includes('cicil');
    })?.id;
  }
  if (canonicalStatus === 'BELUM_LUNAS') {
    return statuses.find((s) => {
      const n = s.name.trim().toLowerCase();
      return n.includes('belum') || n.includes('piutang') || n.includes('tempo');
    })?.id;
  }
  return undefined;
}

function resolveActorUid(fallbackUid?: string): string {
  return auth?.currentUser?.uid || String(fallbackUid || '').trim();
}

function resolveActorRole(role?: Role): Role {
  if (role === 'management' || role === 'pengelola' || role === 'investor') return role;
  return 'management';
}

function resolveSafeAttachmentUrl(raw?: string): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  if (/^data:/i.test(trimmed)) {
    throw new Error('Lampiran base64 tidak diizinkan (Spark Only). Gunakan tautan Google Drive.');
  }
  return trimmed.slice(0, 600);
}

/**
 * Single Source of Truth for updating payment status on ANY Accounting transaction
 * (Daftar Transaksi, Piutang, Utang, OPEX, CAPEX, Penjualan & Invoice).
 *
 * Anti-crash guarantees:
 * 1. Verifies target transaction exists via getDoc() before updating.
 * 2. Verifies linked invoice (if any) exists via getDoc() before updating (zero `not-found` batch crashes).
 * 3. Recursively strips `undefined` & coerces all money fields safely.
 * 4. Synchronizes BOTH `status` and `paymentStatus` (+ `paidAmount`, `remainingAmount`, `paidAt`, `updatedBy`).
 * 5. Commits transaction + linked invoice + audit log atomically in <= 400-op chunks.
 */
export async function updateTransactionPaymentStatusSafely(
  params: UpdateTransactionPaymentStatusParams
): Promise<UpdateTransactionPaymentStatusResult> {
  const {
    tenantId,
    transaction,
    targetStatus,
    paidAmount,
    paymentMethod,
    paymentMethodId,
    paymentStatusId,
    paidAt,
    notes,
    attachmentUrl,
    actorUid,
    actorName,
    actorRole,
    reason,
    allTransactions = [],
    allInvoices = [],
    masterItems = [],
    units = [],
    sellers = [],
  } = params;

  if (!tenantId || !transaction?.id) {
    throw new Error('ID Workspace atau Transaksi tidak valid.');
  }

  const safeAttachment = resolveSafeAttachmentUrl(attachmentUrl);
  const nowIso = new Date().toISOString();
  const safeActorName = (actorName || 'Admin').trim().slice(0, 128) || 'Admin';

  const {
    canonicalStatus,
    displayPaymentStatus,
    safePaidAmount,
    safeRemainingAmount,
  } = computeCanonicalAccountingStatus(transaction.total, paidAmount, targetStatus);

  const nextPaymentStatusId = resolvePaymentStatusMasterId(
    canonicalStatus,
    masterItems,
    paymentStatusId
  );
  const nextPaymentMethod =
    String(paymentMethod || transaction.paymentMethod || 'Transfer').trim().slice(0, 60) ||
    'Transfer';
  const nextPaidAt =
    canonicalStatus === 'LUNAS'
      ? String(paidAt || transaction.paidAt || nowIso).slice(0, 64)
      : canonicalStatus === 'SEBAGIAN'
        ? String(paidAt || transaction.paidAt || nowIso.slice(0, 10)).slice(0, 64)
        : '';
  const nextNotes =
    notes !== undefined ? String(notes).slice(0, 400) : String(transaction.notes || '').slice(0, 400);

  // Determine linked parent invoice if present
  const linkedInvoiceId = String(transaction.invoiceId || '').trim();
  const matchedInvoice = linkedInvoiceId
    ? allInvoices.find((inv) => inv.id === linkedInvoiceId)
    : undefined;

  let rebuiltInvoice: ConsolidatedInvoice | null = null;
  let nextTxInvoiceStatus: InvoiceSettlementStatus | undefined = transaction.invoiceStatus;

  if (matchedInvoice) {
    const txMap = new Map(allTransactions.map((t) => [t.id, t]));
    const updatedLiveTx: Transaction = {
      ...transaction,
      paidAmount: safePaidAmount,
      remainingAmount: safeRemainingAmount,
      paymentStatus: displayPaymentStatus,
      paymentStatusId: nextPaymentStatusId || transaction.paymentStatusId,
      status: canonicalStatus,
      paymentMethod: nextPaymentMethod,
      paymentMethodId: paymentMethodId || transaction.paymentMethodId,
      paidAt: nextPaidAt,
      notes: nextNotes,
      attachmentUrl: safeAttachment !== undefined ? safeAttachment : transaction.attachmentUrl,
      updatedBy: safeActorName,
      updatedAt: nowIso,
    };
    txMap.set(transaction.id, updatedLiveTx);

    const allSourceIds = Array.from(
      new Set([...getInvoiceAllSourceTransactionIds(matchedInvoice), transaction.id])
    );
    const liveSourceTxs = allSourceIds
      .map((id) => txMap.get(id))
      .filter((t): t is Transaction => Boolean(t));

    rebuiltInvoice = rebuildConsolidatedInvoiceFromTransactions(matchedInvoice, liveSourceTxs, {
      masterItems,
      units,
      sellers,
      fallbackCustomerId: matchedInvoice.pelangganId,
    });
    nextTxInvoiceStatus = rebuiltInvoice.settlementStatus;
  } else if (linkedInvoiceId) {
    nextTxInvoiceStatus =
      canonicalStatus === 'LUNAS'
        ? 'LUNAS'
        : transaction.txCode === 'UTG'
          ? 'UTANG'
          : 'PIUTANG';
  }

  // Local preview mode fallback (when Firebase is not configured)
  if (!isFirebaseConfigured || !db) {
    return {
      transactionId: transaction.id,
      status: canonicalStatus,
      paymentStatus: displayPaymentStatus,
      paidAmount: safePaidAmount,
      remainingAmount: safeRemainingAmount,
      syncedInvoiceId: rebuiltInvoice?.id,
      syncedInvoiceNumber: rebuiltInvoice?.invoiceNumber,
      syncedInvoiceStatus: rebuiltInvoice?.settlementStatus,
      syncedAt: nowIso,
    };
  }

  const txRef = tenantSubDocRef(db, tenantId, 'transactions', transaction.id);
  const txSnap = await getDoc(txRef);
  if (!txSnap.exists()) {
    throw new Error(`Transaksi ${transaction.txNumber || transaction.id} tidak ditemukan di database.`);
  }

  const operations: BatchOp[] = [];

  // 1. Update Transaction document
  const txPatch: Record<string, unknown> = {
    paidAmount: safePaidAmount,
    remainingAmount: safeRemainingAmount,
    paymentStatus: displayPaymentStatus,
    status: canonicalStatus,
    paymentMethod: nextPaymentMethod,
    paidAt: nextPaidAt,
    notes: nextNotes,
    updatedBy: safeActorName,
    updatedAt: serverTimestamp(),
  };
  if (nextPaymentStatusId) txPatch.paymentStatusId = String(nextPaymentStatusId).slice(0, 128);
  if (paymentMethodId) txPatch.paymentMethodId = String(paymentMethodId).slice(0, 128);
  if (nextTxInvoiceStatus) txPatch.invoiceStatus = nextTxInvoiceStatus;
  if (safeAttachment !== undefined) txPatch.attachmentUrl = safeAttachment;

  operations.push({
    type: 'update',
    ref: txRef,
    data: sanitizePayload(txPatch),
  });

  // 2. Verify and update linked Invoice document safely (zero not-found crash)
  let verifiedSyncedInvoiceId: string | undefined;
  let verifiedSyncedInvoiceNumber: string | undefined;
  let verifiedSyncedInvoiceStatus: InvoiceSettlementStatus | undefined;

  if (linkedInvoiceId) {
    const invRef = tenantSubDocRef(db, tenantId, 'invoices', linkedInvoiceId);
    const invSnap = await getDoc(invRef);
    if (invSnap.exists()) {
      if (rebuiltInvoice) {
        const invCanonical = normalizePaymentStatus({
          status: rebuiltInvoice.settlementStatus === 'LUNAS' ? 'LUNAS' : rebuiltInvoice.paymentStatus,
          totalAmount: rebuiltInvoice.totalAmount,
          paidAmount: rebuiltInvoice.paidAmount,
          remainingAmount: rebuiltInvoice.remainingAmount,
        });
        const invDisplayStatus =
          invCanonical === 'LUNAS'
            ? 'LUNAS'
            : String(rebuiltInvoice.paymentStatus || invCanonical).trim().slice(0, 60) || invCanonical;
        const invPayload: Record<string, unknown> = {
          settlementStatus: rebuiltInvoice.settlementStatus,
          totalAmount: toSafeMoney(rebuiltInvoice.totalAmount),
          paidAmount: toSafeMoney(rebuiltInvoice.paidAmount),
          remainingAmount: toSafeMoney(rebuiltInvoice.remainingAmount),
          paymentStatus: invDisplayStatus,
          status: invCanonical,
          paymentMethod:
            String(rebuiltInvoice.paymentMethod || nextPaymentMethod).trim().slice(0, 60) ||
            nextPaymentMethod,
          paidAt:
            invCanonical === 'LUNAS'
              ? String(rebuiltInvoice.paidAt || nextPaidAt || nowIso).slice(0, 64)
              : '',
          updatedBy: safeActorName,
          updatedAt: serverTimestamp(),
        };
        if (Array.isArray(rebuiltInvoice.items) && rebuiltInvoice.items.length > 0) {
          invPayload.items = rebuiltInvoice.items.map((it) =>
            sanitizePayload(it as unknown as Record<string, unknown>)
          );
        }
        operations.push({
          type: 'update',
          ref: invRef,
          data: sanitizePayload(invPayload),
        });
        verifiedSyncedInvoiceId = rebuiltInvoice.id;
        verifiedSyncedInvoiceNumber = rebuiltInvoice.invoiceNumber;
        verifiedSyncedInvoiceStatus = rebuiltInvoice.settlementStatus;
      } else {
        const existingInv = invSnap.data() as Record<string, unknown>;
        const invTotal = toSafeMoney(existingInv.totalAmount);
        const invPaid =
          canonicalStatus === 'LUNAS'
            ? invTotal
            : Math.min(invTotal, toSafeMoney(safePaidAmount));
        const invRem = Math.max(0, toSafeMoney(invTotal - invPaid));
        const invCanon = computePaymentStatus(invTotal, invPaid);
        const invSettlement: InvoiceSettlementStatus =
          invCanon === 'LUNAS'
            ? 'LUNAS'
            : String(existingInv.settlementStatus || '').toUpperCase() === 'UTANG'
              ? 'UTANG'
              : 'PIUTANG';
        operations.push({
          type: 'update',
          ref: invRef,
          data: sanitizePayload({
            settlementStatus: invSettlement,
            paidAmount: invPaid,
            remainingAmount: invRem,
            paymentStatus: invCanon === 'LUNAS' ? 'LUNAS' : invCanon,
            status: invCanon,
            paidAt: invCanon === 'LUNAS' ? nextPaidAt || nowIso : '',
            updatedBy: safeActorName,
            updatedAt: serverTimestamp(),
          }),
        });
        verifiedSyncedInvoiceId = linkedInvoiceId;
        verifiedSyncedInvoiceNumber = String(existingInv.invoiceNumber || transaction.invoiceNumber || '');
        verifiedSyncedInvoiceStatus = invSettlement;
      }
    } else {
      console.warn(
        `[accountingStatus] Linked invoice ${linkedInvoiceId} sudah terhapus, melewati update invoice.`
      );
    }
  }

  // 3. Append compliant audit log entry atomically
  const activeUid = resolveActorUid(actorUid);
  if (activeUid) {
    const auditId = `aud-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const auditRef = doc(db, 'tenants', tenantId, 'auditLogs', auditId);
    const prevStatusLabel = String(transaction.status || transaction.paymentStatus || 'Belum Lunas');
    const summaryText =
      reason ||
      `Ubah status pembayaran ${transaction.txCode} ${transaction.txNumber} (${transaction.counterparty || transaction.description}): ${prevStatusLabel} → ${canonicalStatus} (dibayar Rp ${safePaidAmount.toLocaleString('id-ID')}, sisa Rp ${safeRemainingAmount.toLocaleString('id-ID')})${
        verifiedSyncedInvoiceNumber
          ? ` · Auto-sync Invoice ${verifiedSyncedInvoiceNumber} (${verifiedSyncedInvoiceStatus})`
          : ''
      }`;
    operations.push({
      type: 'set',
      ref: auditRef,
      data: sanitizePayload({
        timestamp: serverTimestamp(),
        actorUid: activeUid,
        actorName: safeActorName.slice(0, 120),
        actorRole: resolveActorRole(actorRole),
        action: 'UPDATE',
        entityType: 'Transaksi',
        entityLabel: `${transaction.txCode} ${transaction.txNumber}`.slice(0, 160),
        status: canonicalStatus,
        summary: summaryText.slice(0, 400),
      }),
    });
  }

  await commitAccountingBatchInChunks(db, operations);
  await touchMasterSyncSafely(db, tenantId);

  return {
    transactionId: transaction.id,
    status: canonicalStatus,
    paymentStatus: displayPaymentStatus,
    paidAmount: safePaidAmount,
    remainingAmount: safeRemainingAmount,
    syncedInvoiceId: verifiedSyncedInvoiceId,
    syncedInvoiceNumber: verifiedSyncedInvoiceNumber,
    syncedInvoiceStatus: verifiedSyncedInvoiceStatus,
    syncedAt: nowIso,
  };
}

/**
 * Bulk-updates payment status for multiple transactions safely in atomic <= 400-op chunks.
 * Verifies every transaction and linked invoice via getDoc() before committing.
 */
export async function batchUpdateTransactionsPaymentStatusSafely(
  params: BatchUpdateTransactionsStatusParams
): Promise<BatchUpdateTransactionsStatusResult> {
  const {
    tenantId,
    items,
    actorUid,
    actorName,
    actorRole,
    reason,
    allTransactions = [],
    allInvoices = [],
    masterItems = [],
    units = [],
    sellers = [],
  } = params;

  const nowIso = new Date().toISOString();
  if (!tenantId || items.length === 0) {
    return { updatedCount: 0, skippedCount: 0, syncedInvoiceIds: [], syncedAt: nowIso };
  }

  if (!isFirebaseConfigured || !db) {
    return {
      updatedCount: items.length,
      skippedCount: 0,
      syncedInvoiceIds: Array.from(
        new Set(items.map((i) => i.transaction.invoiceId || '').filter(Boolean))
      ),
      syncedAt: nowIso,
    };
  }

  const database = db;
  const safeActorName = (actorName || 'Admin').trim().slice(0, 128) || 'Admin';
  const checks = await Promise.all(
    items.map(async (item) => {
      try {
        const snap = await getDoc(
          tenantSubDocRef(database, tenantId, 'transactions', item.transaction.id)
        );
        return { item, exists: snap.exists() };
      } catch {
        return { item, exists: false };
      }
    })
  );

  const operations: BatchOp[] = [];
  const affectedInvoiceIds = new Set<string>();
  const txMap = new Map(allTransactions.map((t) => [t.id, t]));
  let updatedCount = 0;
  let skippedCount = 0;

  for (const { item, exists } of checks) {
    if (!exists) {
      skippedCount += 1;
      continue;
    }
    const {
      canonicalStatus,
      displayPaymentStatus,
      safePaidAmount,
      safeRemainingAmount,
    } = computeCanonicalAccountingStatus(
      item.transaction.total,
      item.paidAmount,
      item.targetStatus
    );

    const nextPaymentStatusId = resolvePaymentStatusMasterId(
      canonicalStatus,
      masterItems,
      item.paymentStatusId
    );
    const nextPaymentMethod =
      String(item.paymentMethod || item.transaction.paymentMethod || 'Transfer').trim().slice(0, 60) ||
      'Transfer';
    const nextPaidAt =
      canonicalStatus === 'LUNAS'
        ? String(item.paidAt || item.transaction.paidAt || nowIso).slice(0, 64)
        : canonicalStatus === 'SEBAGIAN'
          ? String(item.paidAt || item.transaction.paidAt || nowIso.slice(0, 10)).slice(0, 64)
          : '';

    const txPatch: Record<string, unknown> = {
      paidAmount: safePaidAmount,
      remainingAmount: safeRemainingAmount,
      paymentStatus: displayPaymentStatus,
      status: canonicalStatus,
      paymentMethod: nextPaymentMethod,
      paidAt: nextPaidAt,
      updatedBy: safeActorName,
      updatedAt: serverTimestamp(),
    };
    if (nextPaymentStatusId) txPatch.paymentStatusId = String(nextPaymentStatusId).slice(0, 128);
    if (item.paymentMethodId) txPatch.paymentMethodId = String(item.paymentMethodId).slice(0, 128);
    if (item.notes !== undefined) txPatch.notes = String(item.notes).slice(0, 400);

    operations.push({
      type: 'update',
      ref: tenantSubDocRef(db, tenantId, 'transactions', item.transaction.id),
      data: sanitizePayload(txPatch),
    });

    txMap.set(item.transaction.id, {
      ...item.transaction,
      paidAmount: safePaidAmount,
      remainingAmount: safeRemainingAmount,
      paymentStatus: displayPaymentStatus,
      status: canonicalStatus,
      paymentMethod: nextPaymentMethod,
      paidAt: nextPaidAt,
      updatedBy: safeActorName,
      updatedAt: nowIso,
    });

    if (item.transaction.invoiceId) {
      affectedInvoiceIds.add(item.transaction.invoiceId);
    }
    updatedCount += 1;
  }

  // Recalculate & safely update all affected existing invoices
  const syncedInvoiceIds: string[] = [];
  for (const invId of affectedInvoiceIds) {
    const invRef = tenantSubDocRef(db, tenantId, 'invoices', invId);
    const invSnap = await getDoc(invRef);
    if (!invSnap.exists()) continue;
    const baseInv = allInvoices.find((inv) => inv.id === invId);
    if (!baseInv) continue;

    const sourceIds = getInvoiceAllSourceTransactionIds(baseInv);
    const liveSourceTxs = sourceIds
      .map((id) => txMap.get(id))
      .filter((t): t is Transaction => Boolean(t));

    const rebuilt = rebuildConsolidatedInvoiceFromTransactions(baseInv, liveSourceTxs, {
      masterItems,
      units,
      sellers,
      fallbackCustomerId: baseInv.pelangganId,
    });
    const invCanon = normalizePaymentStatus({
      status: rebuilt.settlementStatus === 'LUNAS' ? 'LUNAS' : rebuilt.paymentStatus,
      totalAmount: rebuilt.totalAmount,
      paidAmount: rebuilt.paidAmount,
      remainingAmount: rebuilt.remainingAmount,
    });
    operations.push({
      type: 'update',
      ref: invRef,
      data: sanitizePayload({
        settlementStatus: rebuilt.settlementStatus,
        totalAmount: toSafeMoney(rebuilt.totalAmount),
        paidAmount: toSafeMoney(rebuilt.paidAmount),
        remainingAmount: toSafeMoney(rebuilt.remainingAmount),
        paymentStatus: invCanon === 'LUNAS' ? 'LUNAS' : rebuilt.paymentStatus || invCanon,
        status: invCanon,
        paidAt: invCanon === 'LUNAS' ? rebuilt.paidAt || nowIso : '',
        items: rebuilt.items.map((it) => sanitizePayload(it as unknown as Record<string, unknown>)),
        updatedBy: safeActorName,
        updatedAt: serverTimestamp(),
      }),
    });
    syncedInvoiceIds.push(invId);
  }

  const activeUid = resolveActorUid(actorUid);
  if (activeUid && updatedCount > 0) {
    const auditId = `aud-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    operations.push({
      type: 'set',
      ref: doc(db, 'tenants', tenantId, 'auditLogs', auditId),
      data: sanitizePayload({
        timestamp: serverTimestamp(),
        actorUid: activeUid,
        actorName: safeActorName.slice(0, 120),
        actorRole: resolveActorRole(actorRole),
        action: 'UPDATE',
        entityType: 'Transaksi (Massal)',
        entityLabel: `${updatedCount} transaksi`,
        summary: (
          reason ||
          `Pembaruan status pembayaran massal untuk ${updatedCount} transaksi${
            syncedInvoiceIds.length > 0 ? ` & ${syncedInvoiceIds.length} invoice terkait` : ''
          }.`
        ).slice(0, 400),
      }),
    });
  }

  await commitAccountingBatchInChunks(db, operations);
  await touchMasterSyncSafely(db, tenantId);

  return {
    updatedCount,
    skippedCount,
    syncedInvoiceIds,
    syncedAt: nowIso,
  };
}
