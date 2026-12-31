import type { MasterItem, MasterKind, SellerItem, UnitItem } from '../types';

/**
 * Standar prefix penomoran otomatis untuk seluruh sub-menu Master Data FamoHUB.
 * Format: PREFIX-NNN (padding 3 digit: 001, 002, 003, dst.)
 */
export const MASTER_CODE_PREFIX: Record<MasterKind, string> = {
  txType: 'JTX',
  category: 'KAT',
  salesType: 'JPN',
  paymentMethod: 'MTD',
  paymentStatus: 'STS',
  asset: 'AST',
  owner: 'PML',
  investor: 'INV',
  cycle: 'SKL',
  worker: 'PKJ',
  customer: 'PLG',
  vendor: 'VND',
  product: 'PRD',
  coa: 'COA',
  accountMapping: 'MAP',
};

export const MASTER_CODE_LABELS: Record<MasterKind, string> = {
  txType: 'Jenis Transaksi',
  category: 'Kategori / Jenis',
  salesType: 'Jenis Penjualan & Harga Standar',
  paymentMethod: 'Metode Pembayaran',
  paymentStatus: 'Status Pembayaran',
  asset: 'Daftar Aset (CAPEX)',
  owner: 'Data Pemilik',
  investor: 'Investor',
  cycle: 'Siklus Produksi',
  worker: 'Data Pekerja',
  customer: 'Data Pelanggan',
  vendor: 'Data Vendor',
  product: 'Data Produk',
  coa: 'Chart of Accounts (COA)',
  accountMapping: 'Mapping Akun',
};

/**
 * Normalisasi kode Master Data agar pengecekan duplikat konsisten:
 * "plg-001", "PLG-001", dan "PLG-001 " dianggap sama ("PLG-001").
 */
export function normalizeMasterCode(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toUpperCase();
}

/**
 * Buat document ID aman & deterministik untuk pencegahan race condition di Firestore
 * (hanya karakter [a-zA-Z0-9_-] sesuai aturan isValidId di firestore.rules).
 */
export function buildMasterItemDocId(kind: MasterKind, rawCode: string): string {
  const normalized = normalizeMasterCode(rawCode);
  const safeSlug = normalized.replace(/[^A-Z0-9_-]/g, '_').slice(0, 80);
  if (!safeSlug) {
    return `${kind}-${Date.now().toString(36)}`;
  }
  return `${kind}-${safeSlug}`;
}

/**
 * Ekstrak prefix kustom jika pengguna mengganti prefix pada field Kode
 * (contoh: "VIP-001" -> "VIP", "SIKLUS-2" -> "SIKLUS", "CUST-" -> "CUST").
 */
export function extractCustomPrefix(rawCode: string): string | null {
  const normalized = normalizeMasterCode(rawCode);
  const match = normalized.match(/^([A-Z0-9]{2,12})-/);
  return match ? match[1] : null;
}

/**
 * Hitung kode otomatis berikutnya (maxNumber + 1) dengan padding minimal 3 digit.
 * Tidak pernah mengisi ulang nomor yang sudah terhapus di tengah (mis. PLG-004 dihapus,
 * tetap lanjut dari tertinggi PLG-009 -> PLG-010).
 */
export function generateNextMasterCode(
  kind: MasterKind,
  allMasterItems: MasterItem[],
  customPrefix?: string | null
): string {
  const defaultPrefix = MASTER_CODE_PREFIX[kind] || 'MST';
  const cleanedCustom = customPrefix
    ? customPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
    : '';
  const activePrefix = cleanedCustom || defaultPrefix;
  const isDefaultPrefix = activePrefix === defaultPrefix;

  const sameKindItems = allMasterItems.filter((item) => item.kind === kind);
  const usedNormalized = new Set(sameKindItems.map((item) => normalizeMasterCode(item.code)));

  let maxNum = 0;

  for (const item of sameKindItems) {
    const norm = normalizeMasterCode(item.code);
    if (isDefaultPrefix) {
      // Cocokkan pola PREFIX-angka maupun kode lama di koleksi yang sama (mis. PLG-04, PKR-03, SIKLUS-2)
      const trailingMatch = norm.match(/^[A-Z0-9]+-(\d+)$/);
      if (trailingMatch) {
        const parsed = Number.parseInt(trailingMatch[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    } else {
      // Untuk prefix kustom pilihan user, cari angka tertinggi pada prefix tersebut
      const escapedPrefix = activePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const customMatch = norm.match(new RegExp(`^${escapedPrefix}-(\\d+)$`));
      if (customMatch) {
        const parsed = Number.parseInt(customMatch[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
  }

  let nextNum = maxNum + 1;
  let candidate = `${activePrefix}-${String(nextNum).padStart(3, '0')}`;
  while (usedNormalized.has(candidate)) {
    nextNum += 1;
    candidate = `${activePrefix}-${String(nextNum).padStart(3, '0')}`;
  }

  return candidate;
}

/**
 * Cek duplikasi kode pada koleksi Master Data terkait (case-insensitive & trim-safe).
 * Pada mode Edit, baris dengan ID yang sama (excludeId) otomatis dikecualikan.
 */
export function findDuplicateMasterItem(
  kind: MasterKind,
  rawCode: string,
  allMasterItems: MasterItem[],
  excludeId?: string | null
): MasterItem | null {
  const normalized = normalizeMasterCode(rawCode);
  if (!normalized) return null;

  return (
    allMasterItems.find((item) => {
      if (item.kind !== kind) return false;
      if (excludeId && item.id === excludeId) return false;
      const itemNorm = item.codeNormalized
        ? normalizeMasterCode(item.codeNormalized)
        : normalizeMasterCode(item.code);
      return itemNorm === normalized;
    }) || null
  );
}

export const UNIT_CODE_PREFIX = 'STN';

export function buildUnitDocId(rawCode: string): string {
  const normalized = normalizeMasterCode(rawCode);
  const safeSlug = normalized.replace(/[^A-Z0-9_-]/g, '_').slice(0, 80);
  if (!safeSlug) {
    return `${UNIT_CODE_PREFIX}-${Date.now().toString(36).toUpperCase()}`;
  }
  return safeSlug;
}

export function generateNextUnitCode(
  units: UnitItem[],
  customPrefix?: string | null
): string {
  const cleanedCustom = customPrefix
    ? customPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
    : '';
  const activePrefix = cleanedCustom || UNIT_CODE_PREFIX;
  const isDefaultPrefix = activePrefix === UNIT_CODE_PREFIX;

  const usedNormalized = new Set(units.map((u) => normalizeMasterCode(u.codeNormalized || u.code)));
  let maxNum = 0;

  for (const unit of units) {
    const norm = normalizeMasterCode(unit.codeNormalized || unit.code);
    if (isDefaultPrefix) {
      const trailingMatch = norm.match(/^[A-Z0-9]+-(\d+)$/);
      if (trailingMatch) {
        const parsed = Number.parseInt(trailingMatch[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    } else {
      const escapedPrefix = activePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const customMatch = norm.match(new RegExp(`^${escapedPrefix}-(\\d+)$`));
      if (customMatch) {
        const parsed = Number.parseInt(customMatch[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
  }

  let nextNum = maxNum + 1;
  let candidate = `${activePrefix}-${String(nextNum).padStart(3, '0')}`;
  while (usedNormalized.has(candidate)) {
    nextNum += 1;
    candidate = `${activePrefix}-${String(nextNum).padStart(3, '0')}`;
  }
  return candidate;
}

export function findDuplicateUnit(
  rawCode: string,
  units: UnitItem[],
  excludeId?: string | null
): UnitItem | null {
  const normalized = normalizeMasterCode(rawCode);
  if (!normalized) return null;

  return (
    units.find((u) => {
      if (excludeId && u.id === excludeId) return false;
      const itemNorm = u.codeNormalized
        ? normalizeMasterCode(u.codeNormalized)
        : normalizeMasterCode(u.code);
      return itemNorm === normalized;
    }) || null
  );
}

export const SELLER_CODE_PREFIX = 'PNJ';

export function buildSellerDocId(rawCode: string): string {
  const normalized = normalizeMasterCode(rawCode);
  const safeSlug = normalized.replace(/[^A-Z0-9_-]/g, '_').slice(0, 80);
  if (!safeSlug) {
    return `${SELLER_CODE_PREFIX}-${Date.now().toString(36).toUpperCase()}`;
  }
  return safeSlug;
}

export function generateNextSellerCode(
  sellers: SellerItem[],
  customPrefix?: string | null
): string {
  const cleanedCustom = customPrefix
    ? customPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
    : '';
  const activePrefix = cleanedCustom || SELLER_CODE_PREFIX;
  const isDefaultPrefix = activePrefix === SELLER_CODE_PREFIX;

  const usedNormalized = new Set(sellers.map((s) => normalizeMasterCode(s.codeNormalized || s.code)));
  let maxNum = 0;

  for (const seller of sellers) {
    const norm = normalizeMasterCode(seller.codeNormalized || seller.code);
    if (isDefaultPrefix) {
      const trailingMatch = norm.match(/^[A-Z0-9]+-(\d+)$/);
      if (trailingMatch) {
        const parsed = Number.parseInt(trailingMatch[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    } else {
      const escapedPrefix = activePrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const customMatch = norm.match(new RegExp(`^${escapedPrefix}-(\\d+)$`));
      if (customMatch) {
        const parsed = Number.parseInt(customMatch[1], 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
      }
    }
  }

  let nextNum = maxNum + 1;
  let candidate = `${activePrefix}-${String(nextNum).padStart(3, '0')}`;
  while (usedNormalized.has(candidate)) {
    nextNum += 1;
    candidate = `${activePrefix}-${String(nextNum).padStart(3, '0')}`;
  }
  return candidate;
}

export function findDuplicateSeller(
  rawCode: string,
  sellers: SellerItem[],
  excludeId?: string | null
): SellerItem | null {
  const normalized = normalizeMasterCode(rawCode);
  if (!normalized) return null;

  return (
    sellers.find((s) => {
      if (excludeId && s.id === excludeId) return false;
      const itemNorm = s.codeNormalized
        ? normalizeMasterCode(s.codeNormalized)
        : normalizeMasterCode(s.code);
      return itemNorm === normalized;
    }) || null
  );
}

/**
 * Error khusus saat duplikasi kode terdeteksi di lapisan penyimpanan / Firestore.
 */
export class DuplicateMasterCodeError extends Error {
  readonly code: string;
  readonly conflictName: string;

  constructor(code: string, conflictName: string) {
    super(`Gagal menyimpan: kode "${code}" sudah digunakan oleh ${conflictName}.`);
    this.name = 'DuplicateMasterCodeError';
    this.code = code;
    this.conflictName = conflictName;
  }
}
