import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from '../lib/firebase';
import type {
  AuditLogEntry,
  ConsolidatedInvoice,
  InvoiceSettlementStatus,
  Receipt,
  ReceiptPaymentType,
  Role,
  Transaction,
} from '../types';
import { toTerbilangRupiah, generateNextReceiptNumber } from '../utils/terbilang';
import { preserveNumericPrecision } from '../utils/numberFormatHelper';

export type CanonicalPaymentStatus = 'BELUM_LUNAS' | 'SEBAGIAN' | 'LUNAS';
export type PaymentStatus = CanonicalPaymentStatus;

export interface BillingSyncTxPatch {
  id: string;
  paidAmount: number;
  paymentStatus: Transaction['paymentStatus'];
  paymentStatusId?: string;
  status?: string;
  paymentMethod: Transaction['paymentMethod'];
  paymentMethodId?: string;
  invoiceStatus?: InvoiceSettlementStatus;
  paidAt?: string;
}

const MAX_BATCH_OPS = 400; // Safe ceiling below Firestore's 500-op hard limit

type TenantSubcollection = 'invoices' | 'receipts' | 'transactions' | 'auditLogs';

/** Single canonical Firestore path helpers (strictly `tenants/{tenantId}`) */
export function tenantDocRef(database: Firestore, tenantId: string) {
  return doc(database, 'tenants', tenantId);
}

export function tenantColRef(
  database: Firestore,
  tenantId: string,
  subcollection: TenantSubcollection
) {
  return collection(database, 'tenants', tenantId, subcollection);
}

export function tenantSubDocRef(
  database: Firestore,
  tenantId: string,
  subcollection: TenantSubcollection,
  docId: string
) {
  return doc(database, 'tenants', tenantId, subcollection, docId);
}

/**
 * Recursively strips every key whose value is `undefined` and replaces non-finite numbers
 * so Firestore never throws `Unsupported field value: undefined` or NaN serialization errors.
 */
function sanitizeValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeValue(item))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    // Preserve Firestore FieldValue sentinels (e.g. serverTimestamp()) and Dates untouched
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const cleanObj: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      const sanitized = sanitizeValue(v);
      if (sanitized !== undefined) {
        cleanObj[k] = sanitized;
      }
    }
    return cleanObj;
  }
  return value;
}

export function sanitizePayload<T extends Record<string, unknown>>(
  obj: T
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined) continue;
    const sanitized = sanitizeValue(value);
    if (sanitized !== undefined) {
      clean[key] = sanitized;
    }
  }
  return clean;
}

export const sanitizeFirestorePayload = sanitizePayload;

/** Safe numeric coercion guarding against NaN, Infinity, null, or string inputs */
export function toSafeMoney(val: unknown, decimals = 3): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.max(0, preserveNumericPrecision(num, decimals));
}

/**
 * Deterministic payment status computation — strictly prevents any invoice/transaction
 * with totalAmount > 0 from ever being labeled "Gratis".
 */
export function computePaymentStatus(
  totalAmount: number,
  paidAmount: number
): CanonicalPaymentStatus {
  const total = toSafeMoney(totalAmount);
  const paid = toSafeMoney(paidAmount);
  if (total > 0 && paid >= total) return 'LUNAS';
  if (paid > 0) return 'SEBAGIAN';
  return 'BELUM_LUNAS';
}

/** Translates raw Firestore errors into clear, actionable Indonesian UI messages */
export function formatBillingSyncError(error: unknown, fallback = 'Gagal menyinkronkan data penagihan.'): string {
  const rawMessage = error instanceof Error ? error.message : String(error || '');
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const lower = `${code} ${rawMessage}`.toLowerCase();

  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return 'Akses ditolak oleh aturan keamanan database. Pastikan Anda login dengan peran Management / Pengelola yang aktif lalu coba lagi.';
  }
  if (lower.includes('not-found') || lower.includes('no document to update')) {
    return 'Sebagian dokumen referensi sudah tidak ditemukan di database. Muat ulang data lalu coba lagi.';
  }
  if (lower.includes('quota') || lower.includes('resource-exhausted')) {
    return 'Kuota harian Firestore Spark sementara tercapai. Coba kembali setelah reset kuota.';
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
    return 'Koneksi ke server database terganggu. Periksa jaringan internet Anda lalu coba lagi.';
  }
  if (rawMessage && !rawMessage.startsWith('{')) {
    return rawMessage;
  }
  return fallback;
}

type BatchWriteOperation =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown>; merge?: boolean }
  | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'delete'; ref: DocumentReference };

/**
 * Commits an arbitrary number of Firestore write operations safely in chunks of <= 400 ops
 * so large consolidated invoices never crash against Firestore's 500-op batch ceiling.
 */
async function commitOperationsInChunks(
  database: Firestore,
  operations: BatchWriteOperation[]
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
      } else if (op.type === 'update') {
        batch.update(op.ref, op.data);
      } else {
        batch.delete(op.ref);
      }
    }
    await batch.commit();
  }
}

/**
 * Verifies which transaction documents actually exist in Firestore before adding
 * `batch.update()` calls — completely prevents `not-found` batch crashes when a
 * source transaction was previously deleted.
 */
async function verifyExistingTransactions(
  database: Firestore,
  tenantId: string,
  txIds: string[]
): Promise<{ existingIds: string[]; existingIdSet: Set<string>; missingIds: string[] }> {
  const uniqueIds = Array.from(new Set(txIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return { existingIds: [], existingIdSet: new Set(), missingIds: [] };
  }

  const checks = await Promise.all(
    uniqueIds.map(async (txId) => {
      try {
        const snap = await getDoc(tenantSubDocRef(database, tenantId, 'transactions', txId));
        return { txId, exists: snap.exists() };
      } catch (err) {
        console.warn(`[billingSync] Gagal memeriksa transaksi ${txId}:`, err);
        return { txId, exists: false };
      }
    })
  );

  const existingIds: string[] = [];
  const missingIds: string[] = [];
  for (const item of checks) {
    if (item.exists) existingIds.push(item.txId);
    else missingIds.push(item.txId);
  }
  return { existingIds, existingIdSet: new Set(existingIds), missingIds };
}

function resolveActorUid(fallbackUid?: string): string {
  return auth?.currentUser?.uid || String(fallbackUid || '').trim();
}

function resolveActorRole(role?: Role): Role {
  if (role === 'management' || role === 'pengelola' || role === 'investor') return role;
  return 'management';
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
    console.warn(`[billingSync] touchMasterSyncSafely non-fatal warning on tenants/${tenantId}:`, err);
  }
}

function buildCompliantAuditPayload(params: {
  actorUid: string;
  actorName: string;
  actorRole?: Role;
  action: AuditLogEntry['action'];
  entityType: string;
  entityLabel: string;
  summary: string;
  status?: string;
}): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    timestamp: serverTimestamp(),
    actorUid: params.actorUid,
    actorName: (params.actorName || 'Admin').trim().slice(0, 120) || 'Admin',
    actorRole: resolveActorRole(params.actorRole),
    action: params.action,
    entityType: (params.entityType || 'Invoice').trim().slice(0, 64) || 'Invoice',
    entityLabel: (params.entityLabel || 'Dokumen').trim().slice(0, 160) || 'Dokumen',
    summary: (params.summary || '').trim().slice(0, 400),
  };
  if (params.status) {
    payload.status = String(params.status).trim().slice(0, 40);
  }
  return sanitizePayload(payload);
}

// ============================================================================
// 1. UBAH STATUS INVOICE & SINKRONKAN KE DAFTAR PENJUALAN (ANTI-CRASH)
// ============================================================================
export interface SyncInvoiceStatusParams {
  tenantId: string;
  invoiceId: string;
  newPaidAmount: number;
  actorName: string;
  actorUid?: string;
  actorRole?: Role;
  reason?: string;
  /** Optional rich overrides when invoked from SalesInvoicePage modal */
  invoiceSnapshot?: ConsolidatedInvoice;
  updatedTransactions?: BillingSyncTxPatch[];
  auditEntry?: AuditLogEntry;
}

export interface SyncInvoiceStatusResult {
  paymentStatus: CanonicalPaymentStatus;
  paidAmount: number;
  remainingAmount: number;
  syncedTransactionCount: number;
  missingTransactionCount: number;
  syncedAt: string;
}

export async function syncInvoiceStatusSafely(
  params: SyncInvoiceStatusParams
): Promise<SyncInvoiceStatusResult> {
  const {
    tenantId,
    invoiceId,
    newPaidAmount,
    actorName,
    actorUid,
    actorRole,
    reason,
    invoiceSnapshot,
    updatedTransactions,
    auditEntry,
  } = params;

  if (!tenantId || !invoiceId) {
    throw new Error('ID Workspace atau Invoice tidak valid.');
  }
  if (!isFirebaseConfigured || !db) {
    throw new Error('Database Firestore belum terhubung.');
  }

  const nowIso = new Date().toISOString();
  const invRef = tenantSubDocRef(db, tenantId, 'invoices', invoiceId);
  const invSnap = await getDoc(invRef);
  if (!invSnap.exists()) {
    throw new Error('Dokumen Invoice tidak ditemukan di database.');
  }

  const existingInv = invSnap.data() as Record<string, unknown>;
  const totalAmount = toSafeMoney(
    invoiceSnapshot?.totalAmount !== undefined ? invoiceSnapshot.totalAmount : existingInv.totalAmount
  );
  const requestedPaid = toSafeMoney(newPaidAmount);
  const isForcedLunas =
    invoiceSnapshot?.settlementStatus === 'LUNAS' || (totalAmount > 0 && requestedPaid >= totalAmount);
  const paidAmount = isForcedLunas ? totalAmount : Math.min(totalAmount, requestedPaid);
  const remainingAmount = Math.max(0, toSafeMoney(totalAmount - paidAmount));
  const paymentStatus = computePaymentStatus(totalAmount, paidAmount);
  const settlementStatus: InvoiceSettlementStatus =
    paymentStatus === 'LUNAS'
      ? 'LUNAS'
      : invoiceSnapshot?.settlementStatus === 'UTANG'
        ? 'UTANG'
        : 'PIUTANG';

  const nextPaidAt =
    paymentStatus === 'LUNAS'
      ? String(invoiceSnapshot?.paidAt || existingInv.paidAt || nowIso).slice(0, 64)
      : '';
  const safePaymentMethod =
    String(invoiceSnapshot?.paymentMethod || existingInv.paymentMethod || 'Transfer')
      .trim()
      .slice(0, 60) || 'Transfer';
  const invoiceNumber = String(invoiceSnapshot?.invoiceNumber || existingInv.invoiceNumber || '');

  // Collect deduplicated transaction IDs from both DB document and UI patches
  const rawTxIds = Array.from(
    new Set([
      ...(Array.isArray(existingInv.sourceTransactionIds) ? existingInv.sourceTransactionIds.map(String) : []),
      ...(Array.isArray(existingInv.transactionIds) ? existingInv.transactionIds.map(String) : []),
      ...(updatedTransactions || []).map((u) => u.id),
    ].filter(Boolean))
  );

  // Verify existence in Firestore to guarantee zero `not-found` batch crashes
  const { existingIds, existingIdSet, missingIds } = await verifyExistingTransactions(
    db,
    tenantId,
    rawTxIds
  );

  const patchById = new Map((updatedTransactions || []).map((u) => [u.id, u]));
  const operations: BatchWriteOperation[] = [];

  // 1. Update Invoice document
  const invoiceUpdatePayload: Record<string, unknown> = {
    settlementStatus,
    paidAmount,
    remainingAmount,
    paymentStatus:
      paymentStatus === 'LUNAS'
        ? 'LUNAS'
        : String(invoiceSnapshot?.paymentStatus || paymentStatus).trim().slice(0, 60) || paymentStatus,
    status: paymentStatus,
    paymentMethod: safePaymentMethod,
    paidAt: nextPaidAt,
    notes: String(invoiceSnapshot?.notes ?? existingInv.notes ?? '').slice(0, 400),
    updatedBy: (actorName || 'Admin').trim().slice(0, 128) || 'Admin',
    updatedAt: serverTimestamp(),
  };
  if (Array.isArray(invoiceSnapshot?.items) && invoiceSnapshot.items.length > 0) {
    invoiceUpdatePayload.items = invoiceSnapshot.items.map((item) =>
      sanitizePayload(item as unknown as Record<string, unknown>)
    );
  }
  operations.push({
    type: 'update',
    ref: invRef,
    data: sanitizePayload(invoiceUpdatePayload),
  });

  // 2. Update every verified existing source transaction
  for (const txId of existingIds) {
    const upd = patchById.get(txId);
    const txRef = tenantSubDocRef(db, tenantId, 'transactions', txId);

    if (upd) {
      const txPaid = toSafeMoney(upd.paidAmount);
      const txSettled =
        paymentStatus === 'LUNAS' ||
        upd.invoiceStatus === 'LUNAS' ||
        String(upd.status || '').toUpperCase() === 'LUNAS';
      const canonicalTxStatus: CanonicalPaymentStatus = txSettled
        ? 'LUNAS'
        : txPaid > 0
          ? 'SEBAGIAN'
          : 'BELUM_LUNAS';

      const txPatch: Record<string, unknown> = {
        paidAmount: txPaid,
        paymentStatus:
          (txSettled ? 'LUNAS' : String(upd.paymentStatus || canonicalTxStatus)).trim().slice(0, 60) ||
          canonicalTxStatus,
        status: canonicalTxStatus,
        paymentMethod: String(upd.paymentMethod || safePaymentMethod).trim().slice(0, 60) || safePaymentMethod,
        invoiceId,
        invoiceNumber: invoiceNumber.slice(0, 64),
        invoiceStatus: upd.invoiceStatus || settlementStatus,
        paidAt: String(upd.paidAt !== undefined ? upd.paidAt : nextPaidAt).slice(0, 64),
        updatedBy: (actorName || 'Admin').trim().slice(0, 128) || 'Admin',
        updatedAt: serverTimestamp(),
      };
      if (upd.paymentStatusId) txPatch.paymentStatusId = String(upd.paymentStatusId).slice(0, 128);
      if (upd.paymentMethodId) txPatch.paymentMethodId = String(upd.paymentMethodId).slice(0, 128);

      operations.push({
        type: 'update',
        ref: txRef,
        data: sanitizePayload(txPatch),
      });
    } else if (existingIdSet.has(txId)) {
      operations.push({
        type: 'update',
        ref: txRef,
        data: sanitizePayload({
          paymentStatus,
          status: paymentStatus,
          invoiceId,
          invoiceNumber: invoiceNumber.slice(0, 64),
          invoiceStatus: settlementStatus,
          paidAt: nextPaidAt,
          updatedAt: serverTimestamp(),
        }),
      });
    }
  }

  // 3. Audit trail log
  const activeUid = resolveActorUid(auditEntry?.actorUid || actorUid);
  if (activeUid) {
    const auditId =
      auditEntry?.id || `aud-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    operations.push({
      type: 'set',
      ref: tenantSubDocRef(db, tenantId, 'auditLogs', auditId),
      data: buildCompliantAuditPayload({
        actorUid: activeUid,
        actorName: auditEntry?.actorName || actorName || 'Admin',
        actorRole: auditEntry?.actorRole || actorRole,
        action: auditEntry?.action || 'UPDATE',
        entityType: auditEntry?.entityType || 'Invoice',
        entityLabel: auditEntry?.entityLabel || invoiceNumber || invoiceId,
        status: auditEntry?.status || paymentStatus,
        summary:
          auditEntry?.summary ||
          reason ||
          `Status Invoice ${invoiceNumber || invoiceId} diubah menjadi ${paymentStatus} (${existingIds.length} transaksi tersinkron${missingIds.length > 0 ? `, ${missingIds.length} transaksi terhapus dilewati` : ''}).`,
      }),
    });
  }

  await commitOperationsInChunks(db, operations);
  await touchMasterSyncSafely(db, tenantId);

  return {
    paymentStatus,
    paidAmount,
    remainingAmount,
    syncedTransactionCount: existingIds.length,
    missingTransactionCount: missingIds.length,
    syncedAt: nowIso,
  };
}

// ============================================================================
// 2. TERBITKAN KWITANSI & OTOMATIS UPDATE INVOICE + DAFTAR PENJUALAN (ANTI-CRASH)
// ============================================================================
export interface IssueReceiptAndSyncParams {
  tenantId: string;
  invoiceId: string;
  amountPaid: number;
  paymentDate: string; // YYYY-MM-DD
  paymentMethodId: string;
  paymentMethodName?: string;
  description?: string;
  attachmentUrl?: string;
  prefixCode?: string;
  actorName: string;
  actorUid?: string;
  actorRole?: Role;
  /** Optional rich prebuilt records when invoked from SalesInvoicePage / ReceiptsPage */
  receipt?: Receipt;
  updatedInvoice?: ConsolidatedInvoice;
  updatedTransactions?: BillingSyncTxPatch[];
  auditEntry?: AuditLogEntry;
}

export interface IssueReceiptAndSyncResult {
  receiptId: string;
  receiptNumber: string;
  newStatus: CanonicalPaymentStatus;
  newPaidAmount: number;
  newRemaining: number;
  syncedTransactionCount: number;
  missingTransactionCount: number;
  syncedAt: string;
}

export async function issueReceiptAndSyncSafely(
  params: IssueReceiptAndSyncParams
): Promise<IssueReceiptAndSyncResult> {
  const {
    tenantId,
    invoiceId,
    amountPaid,
    paymentDate,
    paymentMethodId,
    paymentMethodName,
    description,
    attachmentUrl,
    prefixCode = 'TF',
    actorName,
    actorUid,
    actorRole,
    receipt,
    updatedInvoice,
    updatedTransactions,
    auditEntry,
  } = params;

  if (!tenantId || !invoiceId) {
    throw new Error('ID Workspace atau Invoice tidak valid.');
  }
  const nominal = toSafeMoney(receipt?.amountPaid ?? amountPaid);
  if (nominal <= 0) {
    throw new Error('Nominal pembayaran kwitansi harus lebih dari Rp 0.');
  }
  const rawAttachment = String(receipt?.attachmentUrl ?? attachmentUrl ?? '').trim();
  if (rawAttachment && /^data:/i.test(rawAttachment)) {
    throw new Error('Lampiran base64 tidak diizinkan. Gunakan link Google Drive.');
  }
  if (!isFirebaseConfigured || !db) {
    throw new Error('Database Firestore belum terhubung.');
  }

  const nowIso = new Date().toISOString();
  const invRef = tenantSubDocRef(db, tenantId, 'invoices', invoiceId);
  const invSnap = await getDoc(invRef);
  if (!invSnap.exists()) {
    throw new Error('Invoice terkait tidak ditemukan di database.');
  }

  const existingInv = invSnap.data() as Record<string, unknown>;
  const totalAmount = toSafeMoney(
    updatedInvoice?.totalAmount !== undefined ? updatedInvoice.totalAmount : existingInv.totalAmount
  );
  const currentPaid = toSafeMoney(existingInv.paidAmount);
  const computedNextPaid =
    updatedInvoice?.paidAmount !== undefined
      ? Math.min(totalAmount, toSafeMoney(updatedInvoice.paidAmount))
      : Math.min(totalAmount, toSafeMoney(currentPaid + nominal));
  const isSettled =
    updatedInvoice?.settlementStatus === 'LUNAS' || (totalAmount > 0 && computedNextPaid >= totalAmount);
  const newPaidAmount = isSettled ? totalAmount : computedNextPaid;
  const newRemaining = Math.max(0, toSafeMoney(totalAmount - newPaidAmount));
  const newStatus = computePaymentStatus(totalAmount, newPaidAmount);
  const settlementStatus: InvoiceSettlementStatus =
    newStatus === 'LUNAS'
      ? 'LUNAS'
      : updatedInvoice?.settlementStatus === 'UTANG'
        ? 'UTANG'
        : 'PIUTANG';

  const safePaymentDate = /^\d{4}-\d{2}-\d{2}$/.test(receipt?.paymentDate || paymentDate || '')
    ? String(receipt?.paymentDate || paymentDate)
    : nowIso.slice(0, 10);
  const safePeriodKey = /^\d{4}-\d{2}$/.test(receipt?.periodKey || '')
    ? String(receipt?.periodKey)
    : safePaymentDate.slice(0, 7);

  // Determine gap-filling receipt number if not already supplied
  let sequenceNumber = receipt?.sequenceNumber ? Math.max(1, Math.min(999999, Math.floor(Number(receipt.sequenceNumber)))) : 0;
  let receiptNumber = String(receipt?.receiptNumber || '').trim();
  if (!receiptNumber || sequenceNumber < 1) {
    const receiptsCol = tenantColRef(db, tenantId, 'receipts');
    const existingSnap = await getDocs(
      query(receiptsCol, where('periodKey', '==', safePeriodKey), limit(500))
    );
    const existingReceipts: Receipt[] = existingSnap.docs.map((d) => {
      const r = d.data();
      return {
        id: d.id,
        receiptNumber: String(r.receiptNumber || ''),
        sequenceNumber: Number(r.sequenceNumber || 0),
        periodKey: String(r.periodKey || safePeriodKey),
        invoiceId: String(r.invoiceId || ''),
        invoiceNumber: String(r.invoiceNumber || ''),
        pelangganId: String(r.pelangganId || ''),
        penjualId: String(r.penjualId || ''),
        paymentDate: String(r.paymentDate || safePaymentDate),
        amountPaid: Number(r.amountPaid || 0),
        amountInWords: String(r.amountInWords || ''),
        paymentMethodId: String(r.paymentMethodId || ''),
        paymentType: 'PELUNASAN',
        description: '',
        createdBy: String(r.createdBy || ''),
        createdAt: nowIso,
      };
    });
    const nextNum = generateNextReceiptNumber(existingReceipts, safePaymentDate, prefixCode);
    sequenceNumber = nextNum.sequenceNumber;
    receiptNumber = nextNum.receiptNumber;
  }

  const paymentType: ReceiptPaymentType =
    receipt?.paymentType === 'DP' ||
    receipt?.paymentType === 'SEBAGIAN' ||
    receipt?.paymentType === 'PELUNASAN'
      ? receipt.paymentType
      : newStatus === 'LUNAS'
        ? 'PELUNASAN'
        : currentPaid === 0
          ? 'DP'
          : 'SEBAGIAN';

  const activeUid = resolveActorUid(receipt?.createdBy || auditEntry?.actorUid || actorUid);
  if (!activeUid) {
    throw new Error('Sesi autentikasi tidak aktif. Silakan login ulang sebelum menerbitkan Kwitansi.');
  }

  const invoiceNumber = String(updatedInvoice?.invoiceNumber || receipt?.invoiceNumber || existingInv.invoiceNumber || '');
  const customerName =
    String(receipt?.customerName || updatedInvoice?.customerName || existingInv.customerName || 'Pelanggan')
      .trim()
      .slice(0, 160) || 'Pelanggan';
  const existingPenjualIds = Array.isArray(existingInv.penjualIds) ? existingInv.penjualIds.map(String) : [];
  const existingSellerNames = Array.isArray(existingInv.sellerNames) ? existingInv.sellerNames.map(String) : [];
  const safeMethodName =
    String(
      receipt?.paymentMethodName ||
        paymentMethodName ||
        updatedInvoice?.paymentMethod ||
        existingInv.paymentMethod ||
        'Transfer'
    )
      .trim()
      .slice(0, 80) || 'Transfer';
  const nextPaidAt =
    newStatus === 'LUNAS'
      ? String(updatedInvoice?.paidAt || existingInv.paidAt || nowIso).slice(0, 64)
      : '';

  const receiptId =
    receipt?.id || `kwt-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const receiptRef = tenantSubDocRef(db, tenantId, 'receipts', receiptId);

  // Verify every linked source transaction exists in Firestore before updating
  const rawTxIds = Array.from(
    new Set([
      ...(Array.isArray(existingInv.sourceTransactionIds) ? existingInv.sourceTransactionIds.map(String) : []),
      ...(Array.isArray(existingInv.transactionIds) ? existingInv.transactionIds.map(String) : []),
      ...(updatedTransactions || []).map((u) => u.id),
    ].filter(Boolean))
  );
  const { existingIds, missingIds } = await verifyExistingTransactions(db, tenantId, rawTxIds);
  const patchById = new Map((updatedTransactions || []).map((u) => [u.id, u]));

  const operations: BatchWriteOperation[] = [];

  // 1. Create official Receipt document
  operations.push({
    type: 'set',
    ref: receiptRef,
    data: sanitizePayload({
      receiptNumber: receiptNumber.slice(0, 64),
      sequenceNumber,
      periodKey: safePeriodKey,
      invoiceId: invoiceId.slice(0, 128),
      invoiceNumber: invoiceNumber.slice(0, 64),
      pelangganId: String(receipt?.pelangganId || existingInv.pelangganId || '').slice(0, 128),
      customerName,
      penjualId: String(receipt?.penjualId || existingPenjualIds[0] || '').slice(0, 128),
      sellerName: String(receipt?.sellerName || existingSellerNames[0] || '').slice(0, 120),
      paymentDate: safePaymentDate,
      amountPaid: nominal,
      amountInWords: (String(receipt?.amountInWords || toTerbilangRupiah(nominal)).trim() || 'Nol Rupiah').slice(0, 320),
      paymentMethodId: String(receipt?.paymentMethodId || paymentMethodId || '').slice(0, 128),
      paymentMethodName: safeMethodName,
      paymentType,
      status: newStatus,
      description: String(
        receipt?.description || description || `Pembayaran Invoice ${invoiceNumber || invoiceId}`
      ).slice(0, 400),
      attachmentUrl: rawAttachment.slice(0, 500),
      createdBy: activeUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
  });

  // 2. Update Invoice status & totals atomically
  const invoiceUpdatePayload: Record<string, unknown> = {
    settlementStatus,
    paidAmount: newPaidAmount,
    remainingAmount: newRemaining,
    paymentStatus:
      newStatus === 'LUNAS'
        ? 'LUNAS'
        : String(updatedInvoice?.paymentStatus || newStatus).trim().slice(0, 60) || newStatus,
    status: newStatus,
    paymentMethod: safeMethodName.slice(0, 60),
    paidAt: nextPaidAt,
    lastReceiptId: receiptId.slice(0, 128),
    lastReceiptNumber: receiptNumber.slice(0, 64),
    notes: String(updatedInvoice?.notes ?? existingInv.notes ?? '').slice(0, 400),
    updatedBy: (actorName || 'Admin').trim().slice(0, 128) || 'Admin',
    updatedAt: serverTimestamp(),
  };
  if (Array.isArray(updatedInvoice?.items) && updatedInvoice.items.length > 0) {
    invoiceUpdatePayload.items = updatedInvoice.items.map((item) =>
      sanitizePayload(item as unknown as Record<string, unknown>)
    );
  }
  operations.push({
    type: 'update',
    ref: invRef,
    data: sanitizePayload(invoiceUpdatePayload),
  });

  // 3. Sync every verified existing source transaction
  for (const txId of existingIds) {
    const upd = patchById.get(txId);
    const txRef = tenantSubDocRef(db, tenantId, 'transactions', txId);

    if (upd) {
      const txPaid = toSafeMoney(upd.paidAmount);
      const txSettled =
        newStatus === 'LUNAS' ||
        upd.invoiceStatus === 'LUNAS' ||
        String(upd.status || '').toUpperCase() === 'LUNAS';
      const canonicalTxStatus: CanonicalPaymentStatus = txSettled
        ? 'LUNAS'
        : txPaid > 0
          ? 'SEBAGIAN'
          : 'BELUM_LUNAS';

      const txPatch: Record<string, unknown> = {
        paidAmount: txPaid,
        paymentStatus:
          (txSettled ? 'LUNAS' : String(upd.paymentStatus || canonicalTxStatus)).trim().slice(0, 60) ||
          canonicalTxStatus,
        status: canonicalTxStatus,
        paymentMethod: String(upd.paymentMethod || safeMethodName).trim().slice(0, 60) || safeMethodName.slice(0, 60),
        invoiceStatus: upd.invoiceStatus || settlementStatus,
        paidAt: String(upd.paidAt !== undefined ? upd.paidAt : nextPaidAt).slice(0, 64),
        lastReceiptId: receiptId.slice(0, 128),
        lastReceiptNumber: receiptNumber.slice(0, 64),
        updatedBy: (actorName || 'Admin').trim().slice(0, 128) || 'Admin',
        updatedAt: serverTimestamp(),
      };
      if (upd.paymentStatusId) txPatch.paymentStatusId = String(upd.paymentStatusId).slice(0, 128);
      if (upd.paymentMethodId) txPatch.paymentMethodId = String(upd.paymentMethodId).slice(0, 128);

      operations.push({
        type: 'update',
        ref: txRef,
        data: sanitizePayload(txPatch),
      });
    } else {
      operations.push({
        type: 'update',
        ref: txRef,
        data: sanitizePayload({
          paymentStatus: newStatus,
          status: newStatus,
          invoiceStatus: settlementStatus,
          paidAt: nextPaidAt,
          lastReceiptId: receiptId.slice(0, 128),
          lastReceiptNumber: receiptNumber.slice(0, 64),
          updatedAt: serverTimestamp(),
        }),
      });
    }
  }

  // 4. Audit log
  const auditId =
    auditEntry?.id || `aud-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  operations.push({
    type: 'set',
    ref: tenantSubDocRef(db, tenantId, 'auditLogs', auditId),
    data: buildCompliantAuditPayload({
      actorUid: activeUid,
      actorName: auditEntry?.actorName || actorName || 'Admin',
      actorRole: auditEntry?.actorRole || actorRole,
      action: auditEntry?.action || 'CREATE',
      entityType: auditEntry?.entityType || 'Kwitansi',
      entityLabel: auditEntry?.entityLabel || receiptNumber,
      status: auditEntry?.status || newStatus,
      summary:
        auditEntry?.summary ||
        `Kwitansi ${receiptNumber} (${paymentType}) diterbitkan Rp ${nominal.toLocaleString('id-ID')} untuk ${customerName} · Invoice ${invoiceNumber} → ${newStatus}.`,
    }),
  });

  await commitOperationsInChunks(db, operations);
  await touchMasterSyncSafely(db, tenantId);

  return {
    receiptId,
    receiptNumber,
    newStatus,
    newPaidAmount,
    newRemaining,
    syncedTransactionCount: existingIds.length,
    missingTransactionCount: missingIds.length,
    syncedAt: nowIso,
  };
}

// ============================================================================
// 3. HAPUS KWITANSI & ROLLBACK INVOICE + TRANSAKSI SECARA AMAN (ANTI-CRASH)
// ============================================================================
export async function deleteReceiptAndRollbackSafely(params: {
  tenantId: string;
  receiptId: string;
  rolledBackInvoice: ConsolidatedInvoice | null;
  rolledBackTransactions: BillingSyncTxPatch[];
  auditEntry?: AuditLogEntry;
}): Promise<string> {
  const { tenantId, receiptId, rolledBackInvoice, rolledBackTransactions, auditEntry } = params;
  if (!isFirebaseConfigured || !db) {
    throw new Error('Database Firestore belum terhubung.');
  }
  const nowIso = new Date().toISOString();
  const operations: BatchWriteOperation[] = [];

  operations.push({
    type: 'delete',
    ref: tenantSubDocRef(db, tenantId, 'receipts', receiptId),
  });

  const nextPaidAt =
    rolledBackInvoice && rolledBackInvoice.settlementStatus === 'LUNAS'
      ? String(rolledBackInvoice.paidAt || nowIso).slice(0, 64)
      : '';

  if (rolledBackInvoice) {
    const invRef = tenantSubDocRef(db, tenantId, 'invoices', rolledBackInvoice.id);
    const invSnap = await getDoc(invRef);
    if (invSnap.exists()) {
      const nextStatus = computePaymentStatus(
        rolledBackInvoice.totalAmount,
        rolledBackInvoice.paidAmount
      );
      operations.push({
        type: 'update',
        ref: invRef,
        data: sanitizePayload({
          settlementStatus: rolledBackInvoice.settlementStatus || 'PIUTANG',
          paidAmount: toSafeMoney(rolledBackInvoice.paidAmount),
          remainingAmount: toSafeMoney(rolledBackInvoice.remainingAmount),
          paymentStatus: (rolledBackInvoice.paymentStatus || nextStatus).trim().slice(0, 60) || nextStatus,
          status: nextStatus,
          paymentMethod: (rolledBackInvoice.paymentMethod || 'Transfer').trim().slice(0, 60) || 'Transfer',
          paidAt: nextPaidAt,
          lastReceiptId: '',
          lastReceiptNumber: '',
          items: (rolledBackInvoice.items || []).map((it) =>
            sanitizePayload(it as unknown as Record<string, unknown>)
          ),
          notes: String(rolledBackInvoice.notes || '').slice(0, 400),
          updatedAt: serverTimestamp(),
        }),
      });
    }
  }

  const { existingIdSet } = await verifyExistingTransactions(
    db,
    tenantId,
    rolledBackTransactions.map((u) => u.id)
  );

  for (const upd of rolledBackTransactions) {
    if (!existingIdSet.has(upd.id)) continue;
    const txPaid = toSafeMoney(upd.paidAmount);
    const isTxSettled =
      upd.invoiceStatus === 'LUNAS' || String(upd.paymentStatus || '').toUpperCase() === 'LUNAS';
    const canonicalTxStatus: CanonicalPaymentStatus = isTxSettled
      ? 'LUNAS'
      : txPaid > 0
        ? 'SEBAGIAN'
        : 'BELUM_LUNAS';

    const txPatch: Record<string, unknown> = {
      paidAmount: txPaid,
      paymentStatus: (upd.paymentStatus || canonicalTxStatus).trim().slice(0, 60) || canonicalTxStatus,
      status: canonicalTxStatus,
      paymentMethod:
        String(upd.paymentMethod || rolledBackInvoice?.paymentMethod || 'Transfer').trim().slice(0, 60) || 'Transfer',
      invoiceStatus: upd.invoiceStatus || rolledBackInvoice?.settlementStatus || 'PIUTANG',
      paidAt: String(upd.paidAt !== undefined ? upd.paidAt : nextPaidAt).slice(0, 64),
      lastReceiptId: '',
      lastReceiptNumber: '',
      updatedAt: serverTimestamp(),
    };
    if (upd.paymentStatusId) txPatch.paymentStatusId = String(upd.paymentStatusId).slice(0, 128);
    if (upd.paymentMethodId) txPatch.paymentMethodId = String(upd.paymentMethodId).slice(0, 128);

    operations.push({
      type: 'update',
      ref: tenantSubDocRef(db, tenantId, 'transactions', upd.id),
      data: sanitizePayload(txPatch),
    });
  }

  const activeUid = resolveActorUid(auditEntry?.actorUid);
  if (auditEntry && activeUid) {
    operations.push({
      type: 'set',
      ref: tenantSubDocRef(db, tenantId, 'auditLogs', auditEntry.id),
      data: buildCompliantAuditPayload({
        actorUid: activeUid,
        actorName: auditEntry.actorName,
        actorRole: auditEntry.actorRole,
        action: auditEntry.action,
        entityType: auditEntry.entityType || 'Kwitansi',
        entityLabel: auditEntry.entityLabel || receiptId,
        summary: auditEntry.summary,
      }),
    });
  }

  await commitOperationsInChunks(db, operations);
  await touchMasterSyncSafely(db, tenantId);
  return nowIso;
}

// ============================================================================
// 4. HAPUS INVOICE & LEPAS TRANSAKSI SUMBER YANG EKSIS SECARA AMAN (ANTI-CRASH)
// ============================================================================
export async function deleteInvoiceAndReleaseSafely(params: {
  tenantId: string;
  invoiceId: string;
  linkedTxIds: string[];
}): Promise<string> {
  const { tenantId, invoiceId, linkedTxIds } = params;
  if (!isFirebaseConfigured || !db) {
    throw new Error('Database Firestore belum terhubung.');
  }
  const nowIso = new Date().toISOString();
  const operations: BatchWriteOperation[] = [];

  operations.push({
    type: 'delete',
    ref: tenantSubDocRef(db, tenantId, 'invoices', invoiceId),
  });

  const { existingIds } = await verifyExistingTransactions(db, tenantId, linkedTxIds);
  for (const txId of existingIds) {
    operations.push({
      type: 'update',
      ref: tenantSubDocRef(db, tenantId, 'transactions', txId),
      data: {
        invoiceId: '',
        invoiceNumber: '',
        invoiceStatus: '',
        lastReceiptId: '',
        lastReceiptNumber: '',
        updatedAt: serverTimestamp(),
      },
    });
  }

  await commitOperationsInChunks(db, operations);
  await touchMasterSyncSafely(db, tenantId);
  return nowIso;
}
