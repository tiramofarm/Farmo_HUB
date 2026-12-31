import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { FOUNDER_EMAIL, isFounderUser } from '../lib/constants';
import {
  auth,
  db,
  handleFirestoreError,
  isFirebaseConfigured,
  OperationType,
  PRIMARY_TENANT_ID,
  SUPER_ADMIN_EMAIL,
} from '../lib/firebase';
import {
  ALL_MODULE_FLAGS,
  DEFAULT_PARTNER_MODULES,
  type AttendanceLog,
  type AuditLogEntry,
  type AuthUserProfile,
  type BaglogBatch,
  type BaglogProductionBatch,
  type ClimateLog,
  type ConsolidatedInvoice,
  type ContaminationLog,
  type CycleSummary,
  type DocumentTemplateSettings,
  type InventoryItem,
  type InvoiceSettlementStatus,
  type InvoiceTemplateSettings,
  type LandingContentConfig,
  type LandingContentSection,
  type LandingHighlightItem,
  type LandingPageConfig,
  type LandingPaketSaasSection,
  type LandingSaasPlanItem,
  type MasterItem,
  type ModuleFlagKey,
  type NumberFormatSettings,
  type PartnerAnnouncement,
  type PartnerReadOnlyOverview,
  type PreOrder,
  type ProcessedProductBatch,
  type ProductionLog,
  type ProfitSharingSnapshot,
  type ProfitSharingWaterfallConfig,
  type QrisPaymentConfig,
  type Receipt,
  type ReceiptPaymentType,
  type Registration,
  type Role,
  type SellerItem,
  type SopTask,
  type SystemAnnouncement,
  type SystemAnnouncementType,
  type SystemGlobalConfig,
  type Tenant,
  type TenantMember,
  type TenantPlan,
  type TenantSettings,
  type TenantStatus,
  type Transaction,
  type TxCode,
  type UnitCategory,
  type UnitItem,
  type UserWorkspace,
  type WorkspaceData,
} from '../types';
import { slugifyFarmName } from '../utils/format';
import {
  createDefaultAnnouncements,
  createDefaultSellers,
  createDefaultSettings,
  createDefaultUnits,
  createSampleWorkspaceData,
  createTemplateMasterItems,
} from '../utils/seedData';
import {
  buildMasterItemDocId,
  buildSellerDocId,
  buildUnitDocId,
  DuplicateMasterCodeError,
  normalizeMasterCode,
} from '../utils/masterCode';
import {
  clearMasterCache,
  readMasterCache,
  writeMasterCache,
} from '../context/DataSyncContext';
import {
  isBase64DataUrl,
  mergeDocumentTemplate,
  mergeInvoiceTemplate,
} from '../utils/templateDefaults';
import {
  deleteInvoiceAndReleaseSafely,
  deleteReceiptAndRollbackSafely,
  issueReceiptAndSyncSafely,
  syncInvoiceStatusSafely,
} from './billingSyncService';
import { sanitizeQrisConfig, validateQrisPayload } from '../utils/qrisHelper';
import {
  preserveNumericPrecision,
  sanitizeNumberFormatSettings,
  setActiveNumberFormat,
  writeCachedNumberFormat,
} from '../utils/numberFormatHelper';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val !== undefined) out[key] = val;
  }
  return out;
}

async function touchTenantMasterSync(tenantId: string): Promise<string> {
  const iso = new Date().toISOString();
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    if (ws) {
      ws.tenant.lastMasterSyncAt = iso;
      ws.tenant.updatedAt = iso;
      writeLocalStore(store);
      writeMasterCache(tenantId, iso, ws.masterItems, ws.units, ws.sellers);
    }
    return iso;
  }
  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      lastMasterSyncAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking sync timestamp bump so master writes never fail for secondary constraints
  }
  return iso;
}

const STORAGE_KEY = 'famohub_local_store_v2';
const ANNOUNCEMENTS_STORAGE_KEY = 'famohub_announcements_v1';

interface LocalStore {
  registrations: Record<string, Registration>;
  userWorkspaces: Record<string, UserWorkspace>;
  workspaces: Record<string, WorkspaceData>;
}

function isoFromField(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

const SYSTEM_CONFIG_STORAGE_KEY = 'famohub_system_config_global_v1';
const SYSTEM_ANNOUNCEMENTS_STORAGE_KEY = 'famohub_system_announcements_v1';
const LANDING_CONTENT_STORAGE_KEY = 'famohub_system_landing_content_v1';

export const DEFAULT_SYSTEM_GLOBAL_CONFIG: SystemGlobalConfig = {
  maintenanceMode: false,
  maintenanceMessage:
    'Sistem FARMO HUB sedang dalam pemeliharaan berkala untuk meningkatkan performa dan keamanan data budidaya Anda.',
  estimatedEnd: '',
  updatedAt: new Date().toISOString(),
};

export const DEFAULT_LANDING_CONTENT: LandingContentConfig = {
  ekosistem: {
    tabLabel: 'Ekosistem',
    badge: 'Arsitektur Multi-Tenant',
    title: 'Ekosistem Multi-Tenant FARMO HUB',
    subtitle: 'Satu platform SaaS terisolasi untuk petani, pengelola lapangan, dan pemodal',
    highlights: [
      {
        title: 'Isolasi Data Per Farm',
        description:
          'Setiap farm jamur tiram memiliki workspace Cloud Firestore sendiri dengan Master Data, COA, dan siklus terpisah.',
      },
      {
        title: '3 Peran RBAC Terstruktur',
        description:
          'Management (kontrol penuh), Pengelola Kumbung (operasional & penjualan harian), dan Investor (transparansi read-only & bagi hasil).',
      },
      {
        title: 'Pencarian Cepat & Ekspor Excel/PDF/PNG',
        description:
          'Pencarian fuzzy Cmd/Ctrl+K, cetak Invoice PDF & PNG berlogo, serta ekspor laporan multi-sheet langsung di browser.',
      },
    ],
  },
  operasional: {
    tabLabel: 'Operasional',
    badge: 'Smart Farm & Lapangan',
    title: 'Operasional Kumbung Real-Time',
    subtitle: 'Kendali panen harian, iklim mikro, dan produktivitas pekerja lapangan',
    highlights: [
      {
        title: 'Monitor Produksi & Gram per Baglog',
        description:
          'Catat panen aktual (KG), stok kumulatif otomatis, serta perbandingan hasil terhadap target gram per baglog per siklus.',
      },
      {
        title: 'Monitor Suhu (°C) & Kelembapan (RH)',
        description:
          'Pencatatan 3 jadwal rutin (07.00, 12.00, 15.00 WIB) dengan peringatan ambang batas panas, kering, atau terlalu lembap.',
      },
      {
        title: 'Absensi, Label QR Rak & Upah Pekerja',
        description:
          'Mendukung skema upah Harian maupun Borongan per KG, lengkap dengan scan QR rak baglog dan pelunasan langsung ke OPEX.',
      },
    ],
  },
  akuntansi: {
    tabLabel: 'Akuntansi',
    badge: 'Double-Entry Otomatis',
    title: 'Akuntansi Double-Entry & Profit Sharing',
    subtitle: '10 sub-modul pembukuan terintegrasi otomatis dari satu pusat input transaksi',
    highlights: [
      {
        title: '9 Kode Transaksi → Jurnal & Buku Besar',
        description:
          'PJL, OPX, CPX, MDL, PMD, UTG, PTG, KSB, dan REK otomatis membentuk Jurnal Umum seimbang serta Buku Besar per akun COA.',
      },
      {
        title: 'Aging Piutang/Utang, CAPEX & Tutup Buku',
        description:
          'Pantau umur piutang/utang (0–60+ hari), penyusutan aset tetap otomatis, rekonsiliasi kas, dan penguncian periode bulanan.',
      },
      {
        title: 'Profit Sharing Pemodal & Simulasi 1 Tahun',
        description:
          'Pemisahan OPEX Baglog vs Umum, perhitungan zakat usaha 2,5%, porsi bagi hasil pemodal/pengelola, dan proyeksi ROI.',
      },
    ],
  },
  paketSaas: {
    tabLabel: 'Paket SaaS',
    badge: 'Model Kemitraan Transparan',
    title: 'Paket SaaS Petani Mitra — Mulai 100% Gratis',
    subtitle: 'Arsitektur hemat kuota untuk budidaya jamur tiram skala rumahan hingga industri',
    plans: [
      {
        name: 'Mitra Gratis',
        priceLabel: 'Gratis / Mitra',
        description: 'Cocok untuk kumbung pemula yang mulai mendigitalkan panen dan penjualan harian.',
        features: [
          'Hingga 3 akun tim (Owner & Pengelola)',
          'Dashboard Eksekutif, Produksi & Penjualan',
          'Master Data standar & cetak Invoice PDF/PNG',
          'Aktivasi cepat via WhatsApp Admin',
        ],
      },
      {
        name: 'Starter',
        priceLabel: 'Rp 99.000/bln',
        description: 'Untuk farm berkembang dengan kontrol akuntansi lengkap dan multi-kumbung.',
        features: [
          'Hingga 5 akun tim & peran RBAC',
          'Akuntansi Double-Entry, Jurnal & Laba Rugi',
          'Monitor Suhu/RH, Batch QR & Import Excel',
          'Backup JSON & arsip siklus otomatis',
        ],
      },
      {
        name: 'Professional',
        priceLabel: 'Rp 249.000/bln',
        description: 'Solusi ERP penuh untuk kemitraan investor dan proyeksi bisnis terukur.',
        features: [
          'Hingga 10+ akun (termasuk akses Investor)',
          'Seluruh 10 modul termasuk BI Simulasi & FARMO AI',
          'Perhitungan Zakat & Profit Sharing Pemodal',
          'Dukungan onboarding & pendampingan prioritas',
        ],
      },
    ],
  },
  updatedAt: new Date().toISOString(),
  updatedBy: 'system',
};

function sanitizeModuleFlags(raw: unknown): ModuleFlagKey[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid = new Set<string>(ALL_MODULE_FLAGS);
  return raw.filter((k): k is ModuleFlagKey => typeof k === 'string' && valid.has(k));
}

function mapTenantDoc(tenantId: string, tData: Record<string, unknown> | undefined): Tenant {
  if (!tData) {
    return {
      id: tenantId,
      farmName: tenantId,
      ownerUid: '',
      ownerName: '',
      city: '',
      baglogCapacity: 0,
      whatsapp: '',
      status: 'active',
      enabledModules: ALL_MODULE_FLAGS,
      plan: 'FREE_MITRA',
      validUntil: '',
      maxMembers: tenantId === PRIMARY_TENANT_ID ? null : 3,
      currentMemberCount: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }
  const rawStatus = String(tData.status || 'active');
  const status: TenantStatus =
    rawStatus === 'suspended' || rawStatus === 'expired' ? rawStatus : 'active';
  const rawPlan = String(tData.plan || 'FREE_MITRA');
  const plan: TenantPlan =
    rawPlan === 'STARTER' || rawPlan === 'PRO' ? rawPlan : 'FREE_MITRA';
  const resolvedMaxMembers: number | null =
    tenantId === PRIMARY_TENANT_ID
      ? null
      : tData.maxMembers === null
        ? null
        : typeof tData.maxMembers === 'number' && Number.isFinite(tData.maxMembers) && tData.maxMembers >= 1
          ? Math.round(tData.maxMembers)
          : plan === 'PRO'
            ? 10
            : 3;
  return {
    id: String(tData.id || tenantId),
    farmName: String(tData.farmName || tenantId),
    ownerUid: String(tData.ownerUid || ''),
    ownerName: String(tData.ownerName || ''),
    city: String(tData.city || ''),
    baglogCapacity: Number(tData.baglogCapacity || 0),
    whatsapp: String(tData.whatsapp || ''),
    status,
    enabledModules: sanitizeModuleFlags(tData.enabledModules),
    plan,
    validUntil: typeof tData.validUntil === 'string' ? tData.validUntil : '',
    maxMembers: resolvedMaxMembers,
    currentMemberCount:
      typeof tData.currentMemberCount === 'number' && Number.isFinite(tData.currentMemberCount)
        ? Math.max(0, Math.round(tData.currentMemberCount))
        : undefined,
    lastActiveAt: tData.lastActiveAt ? isoFromField(tData.lastActiveAt) : undefined,
    lastMasterSyncAt: tData.lastMasterSyncAt ? isoFromField(tData.lastMasterSyncAt) : undefined,
    createdAt: isoFromField(tData.createdAt),
    updatedAt: isoFromField(tData.updatedAt),
  };
}

function createInitialLocalStore(): LocalStore {
  const now = new Date().toISOString();
  const primaryTenant: Tenant = {
    id: PRIMARY_TENANT_ID,
    farmName: 'Tiramo Farm Pusat',
    ownerUid: 'super-admin-tiramo',
    ownerName: 'H. Ahmad Fauzi',
    city: 'Bandung Barat',
    baglogCapacity: 10000,
    whatsapp: '6281234567890',
    status: 'active',
    enabledModules: ALL_MODULE_FLAGS,
    plan: 'PRO',
    validUntil: '',
    maxMembers: null,
    currentMemberCount: 1,
    lastActiveAt: now,
    createdAt: now,
    updatedAt: now,
  };

  const ownerMember: TenantMember = {
    uid: 'super-admin-tiramo',
    email: SUPER_ADMIN_EMAIL,
    displayName: 'H. Ahmad Fauzi (Super Admin)',
    role: 'management',
    investorId: 'inv-01',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };

  const primaryWorkspace = createSampleWorkspaceData(primaryTenant, ownerMember);

  const samplePendingReg: Registration = {
    uid: 'mitra-pending-01',
    email: 'jamur.merapi@example.com',
    farmName: 'Kumbung Merapi Sejahtera',
    ownerName: 'Hendra Wijaya',
    city: 'Sleman, Yogyakarta',
    baglogCapacity: 6500,
    whatsapp: '6285711223344',
    status: 'pending',
    tenantId: '',
    rejectionReason: '',
    createdAt: now,
    updatedAt: now,
  };

  const sampleActiveReg: Registration = {
    uid: 'mitra-active-01',
    email: 'lembang.tiram@example.com',
    farmName: 'Tiram Lestari Lembang',
    ownerName: 'Yusuf Maulana',
    city: 'Lembang, Bandung Barat',
    baglogCapacity: 8000,
    whatsapp: '6281399887766',
    status: 'active',
    tenantId: 'tiram-lestari-lembang',
    rejectionReason: '',
    createdAt: now,
    updatedAt: now,
  };

  return {
    registrations: {
      [samplePendingReg.uid]: samplePendingReg,
      [sampleActiveReg.uid]: sampleActiveReg,
    },
    userWorkspaces: {
      'super-admin-tiramo': {
        uid: 'super-admin-tiramo',
        email: SUPER_ADMIN_EMAIL,
        tenantId: PRIMARY_TENANT_ID,
        farmName: primaryTenant.farmName,
        role: 'management',
        investorId: 'inv-01',
        status: 'active',
        updatedAt: now,
      },
      'demo-pengelola-01': {
        uid: 'demo-pengelola-01',
        email: 'pengelola@tiramofarm.id',
        tenantId: PRIMARY_TENANT_ID,
        farmName: primaryTenant.farmName,
        role: 'pengelola',
        investorId: '',
        status: 'active',
        updatedAt: now,
      },
      'demo-investor-01': {
        uid: 'demo-investor-01',
        email: 'budi.investor@example.com',
        tenantId: PRIMARY_TENANT_ID,
        farmName: primaryTenant.farmName,
        role: 'investor',
        investorId: 'inv-02',
        status: 'active',
        updatedAt: now,
      },
    },
    workspaces: {
      [PRIMARY_TENANT_ID]: primaryWorkspace,
    },
  };
}

function readLocalStore(): LocalStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const init = createInitialLocalStore();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(init));
      return init;
    }
    const parsed = JSON.parse(raw) as LocalStore;
    // Backfill paymentMethod, paymentStatus, owner templates & codeNormalized for existing local stores
    const templates = createTemplateMasterItems();
    const backfillKinds: Array<MasterItem['kind']> = ['paymentMethod', 'paymentStatus', 'owner'];
    let mutated = false;
    for (const ws of Object.values(parsed.workspaces || {})) {
      if (!Array.isArray(ws.masterItems)) continue;
      for (const item of ws.masterItems) {
        if (!item.codeNormalized && item.code) {
          item.codeNormalized = normalizeMasterCode(item.code);
          mutated = true;
        }
      }
      for (const k of backfillKinds) {
        if (!ws.masterItems.some((m) => m.kind === k)) {
          ws.masterItems.push(...templates.filter((t) => t.kind === k));
          mutated = true;
        }
      }
      if (!Array.isArray(ws.units)) {
        ws.units = createDefaultUnits();
        mutated = true;
      } else {
        for (const u of ws.units) {
          if (!u.codeNormalized && u.code) {
            u.codeNormalized = normalizeMasterCode(u.code);
            mutated = true;
          }
        }
      }
      if (!Array.isArray(ws.sellers)) {
        ws.sellers = createDefaultSellers();
        mutated = true;
      } else {
        for (const s of ws.sellers) {
          if (!s.codeNormalized && s.code) {
            s.codeNormalized = normalizeMasterCode(s.code);
            mutated = true;
          }
        }
      }
      if (!Array.isArray(ws.invoices)) {
        ws.invoices = [];
        mutated = true;
      }
    }
    if (mutated) {
      writeLocalStore(parsed);
    }
    return parsed;
  } catch {
    return createInitialLocalStore();
  }
}

function writeLocalStore(store: LocalStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota issues in preview mode
  }
}

export function isSuperAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === FOUNDER_EMAIL);
}

// ============================================================================
// PUBLIC LANDING PAGE CONFIG (platform_config/landing_page — SPARK ONLY)
// ============================================================================
const LANDING_CONFIG_STORAGE_KEY = 'famohub_landing_page_config_v2';
const LANDING_CONFIG_EVENT = 'famohub:landing-config-updated';

export const DEFAULT_LANDING_PAGE_CONFIG: LandingPageConfig = {
  heroImageUrl: '/src/assets/images/brown_oyster_mushroom_hero_1798470918649.jpg',
  heroImageAlt: 'Budidaya Jamur Tiram Cokelat Segar FARMO HUB',
  heroTitle: 'FARMO HUB',
  heroSubtitle: 'Integrated Mushroom Management System',
  heroTagline: 'Manage Smarter. Grow Better.',
  overlayOpacity: 0.45,
  updatedAt: '',
  updatedBy: '',
};

function sanitizeLandingPageConfig(raw?: Partial<LandingPageConfig> | Record<string, unknown> | null): LandingPageConfig {
  if (!raw) return { ...DEFAULT_LANDING_PAGE_CONFIG };
  const rawOpacity = Number(raw.overlayOpacity);
  const clampedOpacity = Number.isFinite(rawOpacity)
    ? Math.max(0, Math.min(0.9, Math.round(rawOpacity * 100) / 100))
    : DEFAULT_LANDING_PAGE_CONFIG.overlayOpacity;

  const url =
    typeof raw.heroImageUrl === 'string' && raw.heroImageUrl.trim().length > 0
      ? raw.heroImageUrl.trim().slice(0, 450000)
      : DEFAULT_LANDING_PAGE_CONFIG.heroImageUrl;

  return {
    heroImageUrl: url,
    heroImageAlt:
      typeof raw.heroImageAlt === 'string' && raw.heroImageAlt.trim().length > 0
        ? raw.heroImageAlt.trim().slice(0, 180)
        : DEFAULT_LANDING_PAGE_CONFIG.heroImageAlt,
    heroTitle:
      typeof raw.heroTitle === 'string' && raw.heroTitle.trim().length > 0
        ? raw.heroTitle.trim().slice(0, 80)
        : DEFAULT_LANDING_PAGE_CONFIG.heroTitle,
    heroSubtitle:
      typeof raw.heroSubtitle === 'string'
        ? raw.heroSubtitle.trim().slice(0, 160)
        : DEFAULT_LANDING_PAGE_CONFIG.heroSubtitle,
    heroTagline:
      typeof raw.heroTagline === 'string'
        ? raw.heroTagline.trim().slice(0, 160)
        : DEFAULT_LANDING_PAGE_CONFIG.heroTagline,
    overlayOpacity: clampedOpacity,
    updatedAt: raw.updatedAt ? isoFromField(raw.updatedAt) : '',
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy.slice(0, 128) : '',
  };
}

function readLocalLandingConfig(): LandingPageConfig {
  try {
    const raw = localStorage.getItem(LANDING_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LANDING_PAGE_CONFIG };
    return sanitizeLandingPageConfig(JSON.parse(raw) as Partial<LandingPageConfig>);
  } catch {
    return { ...DEFAULT_LANDING_PAGE_CONFIG };
  }
}

function writeLocalLandingConfig(cfg: LandingPageConfig) {
  try {
    localStorage.setItem(LANDING_CONFIG_STORAGE_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent(LANDING_CONFIG_EVENT, { detail: cfg }));
  } catch {
    // Ignore quota limits in local preview mode
  }
}

export async function loadLandingPageConfig(): Promise<LandingPageConfig> {
  if (!isFirebaseConfigured || !db) {
    return readLocalLandingConfig();
  }
  try {
    const snap = await getDoc(doc(db, 'platform_config', 'landing_page'));
    if (!snap.exists()) return { ...DEFAULT_LANDING_PAGE_CONFIG };
    return sanitizeLandingPageConfig(snap.data());
  } catch {
    return { ...DEFAULT_LANDING_PAGE_CONFIG };
  }
}

export function subscribeLandingPageConfig(
  onChange: (cfg: LandingPageConfig) => void
): () => void {
  if (!isFirebaseConfigured || !db) {
    onChange(readLocalLandingConfig());
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<LandingPageConfig>).detail;
      onChange(detail ? sanitizeLandingPageConfig(detail) : readLocalLandingConfig());
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === LANDING_CONFIG_STORAGE_KEY) {
        onChange(readLocalLandingConfig());
      }
    };
    window.addEventListener(LANDING_CONFIG_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(LANDING_CONFIG_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }

  const ref = doc(db, 'platform_config', 'landing_page');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onChange({ ...DEFAULT_LANDING_PAGE_CONFIG });
      } else {
        onChange(sanitizeLandingPageConfig(snap.data()));
      }
    },
    () => {
      onChange({ ...DEFAULT_LANDING_PAGE_CONFIG });
    }
  );
}

export async function saveLandingPageConfig(
  payload: Omit<LandingPageConfig, 'updatedAt' | 'updatedBy'>,
  userUid: string
): Promise<LandingPageConfig> {
  const sanitized = sanitizeLandingPageConfig({
    ...payload,
    updatedAt: new Date().toISOString(),
    updatedBy: userUid,
  });

  if (sanitized.heroImageUrl.length > 450000) {
    throw new Error('Ukuran gambar terlalu besar untuk Firestore Spark (maks ~350 KB setelah kompresi).');
  }

  if (!isFirebaseConfigured || !db) {
    writeLocalLandingConfig(sanitized);
    return sanitized;
  }

  try {
    await setDoc(doc(db, 'platform_config', 'landing_page'), {
      heroImageUrl: sanitized.heroImageUrl,
      heroImageAlt: sanitized.heroImageAlt,
      heroTitle: sanitized.heroTitle,
      heroSubtitle: sanitized.heroSubtitle,
      heroTagline: sanitized.heroTagline,
      overlayOpacity: sanitized.overlayOpacity,
      updatedAt: serverTimestamp(),
      updatedBy: userUid,
    });
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platform_config/landing_page');
  }
}

export async function resetLandingPageConfig(userUid: string): Promise<LandingPageConfig> {
  return saveLandingPageConfig(
    {
      heroImageUrl: DEFAULT_LANDING_PAGE_CONFIG.heroImageUrl,
      heroImageAlt: DEFAULT_LANDING_PAGE_CONFIG.heroImageAlt,
      heroTitle: DEFAULT_LANDING_PAGE_CONFIG.heroTitle,
      heroSubtitle: DEFAULT_LANDING_PAGE_CONFIG.heroSubtitle,
      heroTagline: DEFAULT_LANDING_PAGE_CONFIG.heroTagline,
      overlayOpacity: DEFAULT_LANDING_PAGE_CONFIG.overlayOpacity,
    },
    userUid
  );
}

// ============================================================================
// AUTH RESOLUTION: WORKSPACE OR REGISTRATION (100% CLIENT-SIDE FIRESTORE)
// ============================================================================
export async function resolveUserAccess(user: AuthUserProfile): Promise<{
  workspaceLink: UserWorkspace | null;
  registration: Registration | null;
}> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    if (isFounderUser(user)) {
      const link = store.userWorkspaces['super-admin-tiramo'];
      return { workspaceLink: link, registration: null };
    }
    const existingLink =
      store.userWorkspaces[user.uid] ||
      Object.values(store.userWorkspaces).find(
        (w) => w.email.toLowerCase() === user.email.toLowerCase()
      ) ||
      null;
    const reg = store.registrations[user.uid] || null;
    if (!existingLink && reg && reg.status === 'active' && reg.tenantId) {
      return {
        workspaceLink: {
          uid: user.uid,
          email: user.email,
          tenantId: reg.tenantId,
          farmName: reg.farmName,
          role: 'management',
          investorId: '',
          status: 'active',
          updatedAt: reg.updatedAt,
        },
        registration: reg,
      };
    }
    return { workspaceLink: existingLink, registration: reg };
  }

  try {
    // 1. FOUNDER STRICT ANTI-LOCKOUT BOOTSTRAP (verified tiramofarm@gmail.com ONLY)
    if (isFounderUser(user)) {
      const adminWorkspace = await ensureSuperAdminPrimaryTenant(user);
      return { workspaceLink: adminWorkspace, registration: null };
    }

    // 2. DIRECT WORKSPACE INDEX (tenants/*/members -> userWorkspaces/{uid})
    const wsRef = doc(db, 'userWorkspaces', user.uid);
    const wsSnap = await getDoc(wsRef);

    if (wsSnap.exists()) {
      const d = wsSnap.data();
      if (d.status === 'active') {
        return {
          workspaceLink: {
            uid: d.uid || user.uid,
            email: d.email || user.email,
            tenantId: d.tenantId,
            farmName: d.farmName || d.tenantId,
            role: (d.role as Role) || 'pengelola',
            investorId: d.investorId || '',
            status: d.status,
            updatedAt: isoFromField(d.updatedAt),
          },
          registration: null,
        };
      }
    }

    // 3. CHECK PARTNER REGISTRATION DOCUMENT (registrations/{uid})
    const regSnap = await getDoc(doc(db, 'registrations', user.uid));
    if (regSnap.exists()) {
      const r = regSnap.data();
      const registration: Registration = {
        uid: r.uid || user.uid,
        email: r.email || user.email,
        farmName: r.farmName || '',
        ownerName: r.ownerName || user.displayName,
        city: r.city || '',
        baglogCapacity: Number(r.baglogCapacity || 0),
        whatsapp: r.whatsapp || '',
        status: r.status || 'pending',
        tenantId: r.tenantId || '',
        rejectionReason: r.rejectionReason || '',
        createdAt: isoFromField(r.createdAt),
        updatedAt: isoFromField(r.updatedAt),
      };

      // If approved (active) and has tenantId, resolve directly into Dashboard
      if (registration.status === 'active' && registration.tenantId) {
        let resolvedRole: Role = 'management';
        let resolvedInvestorId = '';
        try {
          const memberSnap = await getDoc(
            doc(db, 'tenants', registration.tenantId, 'members', user.uid)
          );
          if (memberSnap.exists()) {
            const m = memberSnap.data();
            resolvedRole = (m.role as Role) || 'management';
            resolvedInvestorId = m.investorId || '';
          }
        } catch {
          // Proceed with management role for approved farm owner
        }
        return {
          workspaceLink: {
            uid: user.uid,
            email: user.email,
            tenantId: registration.tenantId,
            farmName: registration.farmName || registration.tenantId,
            role: resolvedRole,
            investorId: resolvedInvestorId,
            status: 'active',
            updatedAt: registration.updatedAt,
          },
          registration,
        };
      }

      // Pending or Rejected: route to appropriate status screen
      return { workspaceLink: null, registration };
    }

    // 4. FALLBACK: CHECK MEMBERSHIP DIRECTLY IN PRIMARY TENANT OR ANY TENANT (tenants/*/members/{uid})
    try {
      const primaryMemberSnap = await getDoc(
        doc(db, 'tenants', PRIMARY_TENANT_ID, 'members', user.uid)
      );
      if (primaryMemberSnap.exists() && primaryMemberSnap.data().status === 'active') {
        const m = primaryMemberSnap.data();
        const tenantSnap = await getDoc(doc(db, 'tenants', PRIMARY_TENANT_ID));
        const farmName = tenantSnap.exists()
          ? String(tenantSnap.data().farmName || 'Tiramo Farm Pusat')
          : 'Tiramo Farm Pusat';
        return {
          workspaceLink: {
            uid: user.uid,
            email: m.email || user.email,
            tenantId: PRIMARY_TENANT_ID,
            farmName,
            role: (m.role as Role) || 'pengelola',
            investorId: m.investorId || '',
            status: 'active',
            updatedAt: isoFromField(m.updatedAt),
          },
          registration: null,
        };
      }
    } catch {
      // Non-member of primary tenant; continue to collectionGroup check
    }

    try {
      const memberGroupSnap = await getDocs(
        query(
          collectionGroup(db, 'members'),
          where('uid', '==', user.uid),
          limit(5)
        )
      );
      const activeMemberDoc = memberGroupSnap.docs.find((d) => d.data().status === 'active');
      if (activeMemberDoc) {
        const m = activeMemberDoc.data();
        const parentTenantRef = activeMemberDoc.ref.parent.parent;
        const foundTenantId = parentTenantRef?.id || PRIMARY_TENANT_ID;
        let foundFarmName = foundTenantId;
        try {
          if (parentTenantRef) {
            const tSnap = await getDoc(parentTenantRef);
            if (tSnap.exists()) {
              foundFarmName = String(tSnap.data().farmName || foundTenantId);
            }
          }
        } catch {
          // Use tenantId fallback
        }
        return {
          workspaceLink: {
            uid: user.uid,
            email: m.email || user.email,
            tenantId: foundTenantId,
            farmName: foundFarmName,
            role: (m.role as Role) || 'pengelola',
            investorId: m.investorId || '',
            status: 'active',
            updatedAt: isoFromField(m.updatedAt),
          },
          registration: null,
        };
      }
    } catch {
      // Collection group index or rule not enabled yet; proceed to onboarding
    }

    // 5. NEW USER: Route smoothly to Partner Registration form (do not logout / error)
    return { workspaceLink: null, registration: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `userWorkspaces/${user.uid}`);
  }
}

async function ensureSuperAdminPrimaryTenant(user: AuthUserProfile): Promise<UserWorkspace> {
  if (!db) {
    return {
      uid: user.uid,
      email: user.email,
      tenantId: PRIMARY_TENANT_ID,
      farmName: 'Tiramo Farm Pusat',
      role: 'management',
      investorId: 'inv-01',
      status: 'active',
      updatedAt: new Date().toISOString(),
    };
  }

  const tenantRef = doc(db, 'tenants', PRIMARY_TENANT_ID);
  const memberRef = doc(db, 'tenants', PRIMARY_TENANT_ID, 'members', user.uid);
  const userWsRef = doc(db, 'userWorkspaces', user.uid);

  const [tenantSnap, memberSnap, userWsSnap] = await Promise.all([
    getDoc(tenantRef),
    getDoc(memberRef),
    getDoc(userWsRef),
  ]);

  let farmName = 'Tiramo Farm Pusat';

  if (!tenantSnap.exists()) {
    await bootstrapPrimaryTenant(user);
  } else {
    farmName = String(tenantSnap.data().farmName || 'Tiramo Farm Pusat');

    // Auto-create or sync Super Admin profile in tenants/tiramo-farm/members/{uid} using merge: true
    if (!memberSnap.exists()) {
      await setDoc(
        memberRef,
        {
          uid: user.uid,
          email: user.email,
          displayName: user.displayName || 'Super Admin',
          role: 'management',
          investorId: 'inv-01',
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      const mData = memberSnap.data();
      if (mData.role !== 'management' || mData.status !== 'active') {
        await setDoc(
          memberRef,
          {
            displayName: user.displayName || mData.displayName || 'Super Admin',
            role: 'management',
            status: 'active',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }

    // Ensure userWorkspaces/{uid} index is also created/active for Super Admin
    if (!userWsSnap.exists()) {
      await setDoc(
        userWsRef,
        {
          uid: user.uid,
          email: user.email,
          tenantId: PRIMARY_TENANT_ID,
          farmName,
          role: 'management',
          investorId: 'inv-01',
          status: 'active',
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  }

  return {
    uid: user.uid,
    email: user.email,
    tenantId: PRIMARY_TENANT_ID,
    farmName,
    role: 'management',
    investorId: 'inv-01',
    status: 'active',
    updatedAt: new Date().toISOString(),
  };
}

async function bootstrapPrimaryTenant(user: AuthUserProfile) {
  if (!db) return;
  const tenantRef = doc(db, 'tenants', PRIMARY_TENANT_ID);

  const now = new Date().toISOString();
  const sample = createSampleWorkspaceData(
    {
      id: PRIMARY_TENANT_ID,
      farmName: 'Tiramo Farm Pusat',
      ownerUid: user.uid,
      ownerName: user.displayName || 'Super Admin',
      city: 'Bandung Barat',
      baglogCapacity: 10000,
      whatsapp: '6281234567890',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || 'Super Admin',
      role: 'management',
      investorId: 'inv-01',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    }
  );

  const batch = writeBatch(db);
  batch.set(
    tenantRef,
    {
      id: sample.tenant.id,
      farmName: sample.tenant.farmName,
      ownerUid: user.uid,
      ownerName: sample.tenant.ownerName,
      city: sample.tenant.city,
      baglogCapacity: sample.tenant.baglogCapacity,
      whatsapp: sample.tenant.whatsapp,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(
    doc(db, 'tenants', PRIMARY_TENANT_ID, 'members', user.uid),
    {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || 'Super Admin',
      role: 'management',
      investorId: 'inv-01',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(
    doc(db, 'userWorkspaces', user.uid),
    {
      uid: user.uid,
      email: user.email,
      tenantId: PRIMARY_TENANT_ID,
      farmName: sample.tenant.farmName,
      role: 'management',
      investorId: 'inv-01',
      status: 'active',
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  batch.set(
    doc(db, 'tenants', PRIMARY_TENANT_ID, 'settings', 'default'),
    {
      ...sample.settings,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  for (const m of sample.masterItems) {
    const normCode = normalizeMasterCode(m.code);
    batch.set(doc(db, 'tenants', PRIMARY_TENANT_ID, 'masterItems', m.id), {
      kind: m.kind,
      code: normCode,
      codeNormalized: normCode,
      name: m.name,
      active: m.active,
      meta: m.meta,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const u of sample.units) {
    const normCode = normalizeMasterCode(u.code);
    batch.set(doc(db, 'tenants', PRIMARY_TENANT_ID, 'units', u.id), {
      code: normCode,
      codeNormalized: normCode,
      name: u.name,
      symbol: u.symbol,
      category: u.category || 'Lainnya',
      isActive: u.isActive,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  for (const s of sample.sellers) {
    const normCode = normalizeMasterCode(s.code);
    batch.set(doc(db, 'tenants', PRIMARY_TENANT_ID, 'sellers', s.id), {
      code: normCode,
      codeNormalized: normCode,
      name: s.name,
      phone: s.phone || '',
      roleLabel: s.roleLabel || 'Sales Lapangan',
      isActive: s.isActive,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

// ============================================================================
// REGISTRATION & SUPER ADMIN PARTNER MANAGEMENT
// ============================================================================
export async function submitPartnerRegistration(
  user: AuthUserProfile,
  payload: {
    farmName: string;
    ownerName: string;
    city: string;
    baglogCapacity: number;
    whatsapp: string;
  }
): Promise<Registration> {
  const now = new Date().toISOString();
  const reg: Registration = {
    uid: user.uid,
    email: user.email,
    farmName: payload.farmName.trim().slice(0, 120),
    ownerName: payload.ownerName.trim().slice(0, 120),
    city: payload.city.trim().slice(0, 100),
    baglogCapacity: Math.max(0, Number(payload.baglogCapacity) || 0),
    whatsapp: payload.whatsapp.trim().slice(0, 25),
    status: 'pending',
    tenantId: '',
    rejectionReason: '',
    createdAt: now,
    updatedAt: now,
  };

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    store.registrations[user.uid] = reg;
    writeLocalStore(store);
    return reg;
  }

  try {
    await setDoc(doc(db, 'registrations', user.uid), {
      ...reg,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reg;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `registrations/${user.uid}`);
  }
}

export async function listRegistrations(): Promise<Registration[]> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    return Object.values(store.registrations).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  try {
    const q = query(collection(db, 'registrations'), orderBy('createdAt', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const r = d.data();
      return {
        uid: r.uid,
        email: r.email,
        farmName: r.farmName,
        ownerName: r.ownerName,
        city: r.city,
        baglogCapacity: Number(r.baglogCapacity || 0),
        whatsapp: r.whatsapp,
        status: r.status,
        tenantId: r.tenantId || '',
        rejectionReason: r.rejectionReason || '',
        createdAt: isoFromField(r.createdAt),
        updatedAt: isoFromField(r.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'registrations');
  }
}

export async function approvePartnerRegistration(reg: Registration): Promise<string> {
  const tenantId = slugifyFarmName(reg.farmName);
  const now = new Date().toISOString();
  const templateMasters = createTemplateMasterItems();
  const defaultUnits = createDefaultUnits();
  const defaultSellers = createDefaultSellers();
  const defaultSettings = createDefaultSettings();

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const updatedReg: Registration = {
      ...reg,
      status: 'active',
      tenantId,
      rejectionReason: '',
      updatedAt: now,
    };
    store.registrations[reg.uid] = updatedReg;
    store.userWorkspaces[reg.uid] = {
      uid: reg.uid,
      email: reg.email,
      tenantId,
      farmName: reg.farmName,
      role: 'management',
      investorId: '',
      status: 'active',
      updatedAt: now,
    };
    const newTenant: Tenant = {
      id: tenantId,
      farmName: reg.farmName,
      ownerUid: reg.uid,
      ownerName: reg.ownerName,
      city: reg.city,
      baglogCapacity: reg.baglogCapacity,
      whatsapp: reg.whatsapp,
      status: 'active',
      enabledModules: [...DEFAULT_PARTNER_MODULES],
      plan: 'FREE_MITRA',
      validUntil: '',
      maxMembers: 3,
      currentMemberCount: 1,
      createdAt: now,
      updatedAt: now,
    };
    const newMember: TenantMember = {
      uid: reg.uid,
      email: reg.email,
      displayName: reg.ownerName,
      role: 'management',
      investorId: '',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    store.workspaces[tenantId] = {
      tenant: newTenant,
      settings: { ...defaultSettings, openingCashBalance: 0, farmAddress: reg.city },
      members: [newMember],
      masterItems: templateMasters,
      units: defaultUnits,
      sellers: defaultSellers,
      invoices: [],
      receipts: [],
      profitSharingSnapshots: [],
      transactions: [],
      productionLogs: [],
      climateLogs: [],
      attendanceLogs: [],
      baglogBatches: [],
      contaminationLogs: [],
      sopTasks: [],
      preOrders: [],
      baglogProduction: [],
      processedProducts: [],
      inventoryItems: [],
      auditLogs: [],
    };
    writeLocalStore(store);
    return tenantId;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'registrations', reg.uid), {
      status: 'active',
      tenantId,
      rejectionReason: '',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'tenants', tenantId), {
      id: tenantId,
      farmName: reg.farmName,
      ownerUid: reg.uid,
      ownerName: reg.ownerName,
      city: reg.city,
      baglogCapacity: reg.baglogCapacity,
      whatsapp: reg.whatsapp,
      status: 'active',
      enabledModules: [...DEFAULT_PARTNER_MODULES],
      plan: 'FREE_MITRA',
      validUntil: '',
      maxMembers: 3,
      currentMemberCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'tenants', tenantId, 'members', reg.uid), {
      uid: reg.uid,
      email: reg.email,
      displayName: reg.ownerName,
      role: 'management',
      investorId: '',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'userWorkspaces', reg.uid), {
      uid: reg.uid,
      email: reg.email,
      tenantId,
      farmName: reg.farmName,
      role: 'management',
      investorId: '',
      status: 'active',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'tenants', tenantId, 'settings', 'default'), {
      ...defaultSettings,
      openingCashBalance: 0,
      farmAddress: reg.city,
      updatedAt: serverTimestamp(),
    });
    for (const m of templateMasters) {
      const normCode = normalizeMasterCode(m.code);
      batch.set(doc(db, 'tenants', tenantId, 'masterItems', m.id), {
        kind: m.kind,
        code: normCode,
        codeNormalized: normCode,
        name: m.name,
        active: m.active,
        meta: m.meta,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const u of defaultUnits) {
      const normCode = normalizeMasterCode(u.code);
      batch.set(doc(db, 'tenants', tenantId, 'units', u.id), {
        code: normCode,
        codeNormalized: normCode,
        name: u.name,
        symbol: u.symbol,
        category: u.category || 'Lainnya',
        isActive: u.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const s of defaultSellers) {
      const normCode = normalizeMasterCode(s.code);
      batch.set(doc(db, 'tenants', tenantId, 'sellers', s.id), {
        code: normCode,
        codeNormalized: normCode,
        name: s.name,
        phone: s.phone || '',
        roleLabel: s.roleLabel || 'Sales Lapangan',
        isActive: s.isActive,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return tenantId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}`);
  }
}

export async function rejectPartnerRegistration(uid: string, reason: string): Promise<void> {
  const safeReason = reason.trim().slice(0, 300);
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    if (store.registrations[uid]) {
      store.registrations[uid] = {
        ...store.registrations[uid],
        status: 'rejected',
        rejectionReason: safeReason,
        updatedAt: new Date().toISOString(),
      };
      writeLocalStore(store);
    }
    return;
  }

  try {
    await updateDoc(doc(db, 'registrations', uid), {
      status: 'rejected',
      rejectionReason: safeReason,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `registrations/${uid}`);
  }
}

export async function deletePartnerRegistration(uid: string): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    delete store.registrations[uid];
    writeLocalStore(store);
    return;
  }

  try {
    await deleteDoc(doc(db, 'registrations', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `registrations/${uid}`);
  }
}

// ============================================================================
// WORKSPACE LOAD (QUOTA-EFFICIENT ONE-TIME getDocs)
// ============================================================================
export async function loadWorkspaceData(
  tenantId: string,
  role: Role,
  currentInvestorId?: string
): Promise<WorkspaceData> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const cloned = JSON.parse(JSON.stringify(ws)) as WorkspaceData;
    cloned.units = Array.isArray(cloned.units) ? cloned.units : createDefaultUnits();
    cloned.sellers = Array.isArray(cloned.sellers) ? cloned.sellers : createDefaultSellers();
    cloned.invoices = Array.isArray(cloned.invoices) ? cloned.invoices : [];
    cloned.receipts = Array.isArray(cloned.receipts) ? cloned.receipts : [];
    cloned.profitSharingSnapshots = Array.isArray(cloned.profitSharingSnapshots)
      ? cloned.profitSharingSnapshots
      : [];
    cloned.baglogBatches = cloned.baglogBatches || [];
    cloned.contaminationLogs = cloned.contaminationLogs || [];
    cloned.sopTasks = cloned.sopTasks || [];
    cloned.preOrders = cloned.preOrders || [];
    cloned.baglogProduction = cloned.baglogProduction || [];
    cloned.processedProducts = cloned.processedProducts || [];
    cloned.inventoryItems = cloned.inventoryItems || [];
    cloned.auditLogs = cloned.auditLogs || [];
    cloned.cycleSummaries = cloned.cycleSummaries || [];
    cloned.settings.optionalModules = cloned.settings.optionalModules || {
      baglogProduction: true,
      processedProducts: true,
      inventoryMaintenance: true,
    };
    cloned.invoiceTemplate = mergeInvoiceTemplate(cloned.invoiceTemplate, cloned.settings);
    cloned.documentTemplate = mergeDocumentTemplate(
      cloned.documentTemplate,
      cloned.tenant,
      cloned.settings
    );
    cloned.paymentQris = sanitizeQrisConfig(
      cloned.paymentQris,
      cloned.tenant.farmName,
      cloned.settings.adminWa
    );
    cloned.numberFormat = sanitizeNumberFormatSettings(cloned.numberFormat);
    setActiveNumberFormat(cloned.numberFormat, tenantId);
    return cloned;
  }

  try {
    const [tenantSnap, settingsSnap, prodSnap, climateSnap, batchSnap, contamSnap, poSnap] =
      await Promise.all([
        getDoc(doc(db, 'tenants', tenantId)),
        getDoc(doc(db, 'tenants', tenantId, 'settings', 'default')),
        getDocs(query(collection(db, 'tenants', tenantId, 'productionLogs'), limit(500))),
        getDocs(query(collection(db, 'tenants', tenantId, 'climateLogs'), limit(500))),
        getDocs(query(collection(db, 'tenants', tenantId, 'baglogBatches'), limit(200))),
        getDocs(query(collection(db, 'tenants', tenantId, 'contaminationLogs'), limit(300))),
        getDocs(query(collection(db, 'tenants', tenantId, 'preOrders'), limit(200))),
      ]);

    const tDataEarly = tenantSnap.data();
    const remoteMasterSyncAt = tDataEarly?.lastMasterSyncAt
      ? isoFromField(tDataEarly.lastMasterSyncAt)
      : '';
    const cachedMaster = readMasterCache(tenantId);
    const canUseMasterCache = Boolean(
      cachedMaster &&
        remoteMasterSyncAt &&
        cachedMaster.lastMasterSyncAt === remoteMasterSyncAt &&
        cachedMaster.masterItems.length > 0 &&
        Array.isArray(cachedMaster.units) &&
        Array.isArray(cachedMaster.sellers)
    );
    const canUseTemplateCache = Boolean(
      canUseMasterCache &&
        cachedMaster?.invoiceTemplate &&
        cachedMaster?.documentTemplate &&
        cachedMaster?.paymentQris &&
        cachedMaster?.numberFormat
    );

    const [masterSnap, unitsSnap, sellersSnap, invTplSnap, docTplSnap, qrisSnap, numFmtSnap] =
      await Promise.all([
        canUseMasterCache
          ? Promise.resolve(null)
          : getDocs(query(collection(db, 'tenants', tenantId, 'masterItems'), limit(500))),
        canUseMasterCache
          ? Promise.resolve(null)
          : getDocs(query(collection(db, 'tenants', tenantId, 'units'), limit(200))),
        canUseMasterCache
          ? Promise.resolve(null)
          : getDocs(query(collection(db, 'tenants', tenantId, 'sellers'), limit(200))),
        canUseTemplateCache
          ? Promise.resolve(null)
          : getDoc(doc(db, 'tenants', tenantId, 'settings', 'invoiceTemplate')).catch(() => null),
        canUseTemplateCache
          ? Promise.resolve(null)
          : getDoc(doc(db, 'tenants', tenantId, 'settings', 'documentTemplate')).catch(() => null),
        canUseTemplateCache
          ? Promise.resolve(null)
          : getDoc(doc(db, 'tenants', tenantId, 'settings', 'payment_qris')).catch(() => null),
        canUseTemplateCache
          ? Promise.resolve(null)
          : getDoc(doc(db, 'tenants', tenantId, 'settings', 'numberFormat')).catch(() => null),
      ]);

    const txQuery =
      role === 'pengelola'
        ? query(
            collection(db, 'tenants', tenantId, 'transactions'),
            where('txCode', 'in', ['PJL', 'OPX']),
            limit(500)
          )
        : query(collection(db, 'tenants', tenantId, 'transactions'), limit(500));

    const psSnapshotsQuery =
      role === 'investor'
        ? currentInvestorId
          ? query(
              collection(db, 'tenants', tenantId, 'profitSharingSnapshots'),
              where('investorId', '==', currentInvestorId),
              limit(150)
            )
          : null
        : query(collection(db, 'tenants', tenantId, 'profitSharingSnapshots'), limit(200));

    const [
      txSnap,
      invoicesSnap,
      receiptsSnap,
      psSnapshotsSnap,
      cycleSummariesSnap,
      membersSnap,
      attendanceSnap,
      sopSnap,
      baglogProdSnap,
      processedSnap,
      inventorySnap,
      auditSnap,
    ] = await Promise.all([
      getDocs(txQuery),
      getDocs(query(collection(db, 'tenants', tenantId, 'invoices'), limit(300))),
      getDocs(query(collection(db, 'tenants', tenantId, 'receipts'), limit(300))).catch(() => null),
      psSnapshotsQuery ? getDocs(psSnapshotsQuery).catch(() => null) : Promise.resolve(null),
      getDocs(query(collection(db, 'tenants', tenantId, 'cycleSummaries'), limit(100))).catch(() => null),
      role === 'management'
        ? getDocs(query(collection(db, 'tenants', tenantId, 'members'), limit(100)))
        : Promise.resolve(null),
      role !== 'investor'
        ? getDocs(query(collection(db, 'tenants', tenantId, 'attendanceLogs'), limit(500)))
        : Promise.resolve(null),
      role !== 'investor'
        ? getDocs(query(collection(db, 'tenants', tenantId, 'sopTasks'), limit(100)))
        : Promise.resolve(null),
      role !== 'investor'
        ? getDocs(query(collection(db, 'tenants', tenantId, 'baglogProduction'), limit(150)))
        : Promise.resolve(null),
      role !== 'investor'
        ? getDocs(query(collection(db, 'tenants', tenantId, 'processedProducts'), limit(150)))
        : Promise.resolve(null),
      role !== 'investor'
        ? getDocs(query(collection(db, 'tenants', tenantId, 'inventoryItems'), limit(200)))
        : Promise.resolve(null),
      role === 'management'
        ? getDocs(query(collection(db, 'tenants', tenantId, 'auditLogs'), orderBy('timestamp', 'desc'), limit(200)))
        : Promise.resolve(null),
    ]);

    const tData = tenantSnap.data() as Record<string, unknown> | undefined;
    const tenant: Tenant = mapTenantDoc(tenantId, tData);

    const sData = settingsSnap.data();
    const settings: TenantSettings = sData
      ? {
          tempMin: Number(sData.tempMin ?? 24),
          tempMax: Number(sData.tempMax ?? 29),
          rhMin: Number(sData.rhMin ?? 80),
          rhMax: Number(sData.rhMax ?? 92),
          zakatRate: Number(sData.zakatRate ?? 2.5),
          investorShareRate: Number(sData.investorShareRate ?? 60),
          managerShareRate: Number(sData.managerShareRate ?? 40),
          adminWa: String(sData.adminWa || ''),
          invoicePrefix: String(sData.invoicePrefix || 'TF'),
          farmAddress: String(sData.farmAddress || ''),
          bankAccount: String(sData.bankAccount || ''),
          openingCashBalance: Number(sData.openingCashBalance ?? 0),
          openingCashLocked: Boolean(sData.openingCashLocked),
          includeDepreciationInProfit: Boolean(sData.includeDepreciationInProfit),
          depreciationMethod:
            sData.depreciationMethod === 'Saldo Menurun' ? 'Saldo Menurun' : 'Garis Lurus',
          closedPeriods: Array.isArray(sData.closedPeriods) ? sData.closedPeriods : [],
          optionalModules: sData.optionalModules
            ? {
                baglogProduction: Boolean(sData.optionalModules.baglogProduction),
                processedProducts: Boolean(sData.optionalModules.processedProducts),
                inventoryMaintenance: Boolean(sData.optionalModules.inventoryMaintenance),
              }
            : {
                baglogProduction: true,
                processedProducts: true,
                inventoryMaintenance: true,
              },
          waTemplates: sData.waTemplates
            ? {
                invoiceReminder: sData.waTemplates.invoiceReminder
                  ? String(sData.waTemplates.invoiceReminder)
                  : undefined,
                workerPayroll: sData.waTemplates.workerPayroll
                  ? String(sData.waTemplates.workerPayroll)
                  : undefined,
                investorSummary: sData.waTemplates.investorSummary
                  ? String(sData.waTemplates.investorSummary)
                  : undefined,
              }
            : undefined,
          driveFolderUrl: sData.driveFolderUrl ? String(sData.driveFolderUrl) : undefined,
          archivedCycleIds: Array.isArray(sData.archivedCycleIds)
            ? sData.archivedCycleIds.map(String)
            : [],
          updatedAt: isoFromField(sData.updatedAt),
        }
      : createDefaultSettings();

    const masterItems: MasterItem[] = canUseMasterCache && cachedMaster
      ? cachedMaster.masterItems
      : (masterSnap?.docs || []).map((d) => {
          const x = d.data();
          const rawCode = String(x.code || '');
          return {
            id: d.id,
            kind: x.kind,
            code: rawCode,
            codeNormalized: x.codeNormalized ? String(x.codeNormalized) : normalizeMasterCode(rawCode),
            name: x.name,
            active: Boolean(x.active),
            meta: x.meta || {},
            createdAt: isoFromField(x.createdAt),
            updatedAt: isoFromField(x.updatedAt),
          };
        });

    let units: UnitItem[] = canUseMasterCache && cachedMaster?.units
      ? cachedMaster.units
      : (unitsSnap?.docs || [])
          .map((d) => {
            const x = d.data();
            const rawCode = String(x.code || d.id);
            return {
              id: d.id,
              code: rawCode,
              codeNormalized: x.codeNormalized ? String(x.codeNormalized) : normalizeMasterCode(rawCode),
              name: String(x.name || ''),
              symbol: String(x.symbol || ''),
              category: (x.category ? String(x.category) : 'Lainnya') as UnitCategory,
              isActive: x.isActive !== false,
              createdAt: isoFromField(x.createdAt),
              updatedAt: isoFromField(x.updatedAt),
            };
          })
          .sort((a, b) => a.code.localeCompare(b.code));

    if (!canUseMasterCache && units.length === 0) {
      const seededUnits = createDefaultUnits();
      units = seededUnits;
      if (role === 'management') {
        try {
          const seedBatch = writeBatch(db);
          for (const u of seededUnits) {
            const normCode = normalizeMasterCode(u.code);
            seedBatch.set(doc(db, 'tenants', tenantId, 'units', u.id), {
              code: normCode,
              codeNormalized: normCode,
              name: u.name,
              symbol: u.symbol,
              category: u.category || 'Lainnya',
              isActive: u.isActive,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await seedBatch.commit();
        } catch {
          // Non-blocking auto-seed for legacy tenants
        }
      }
    }

    let sellers: SellerItem[] = canUseMasterCache && cachedMaster?.sellers
      ? cachedMaster.sellers
      : (sellersSnap?.docs || [])
          .map((d) => {
            const x = d.data();
            const rawCode = String(x.code || d.id);
            return {
              id: d.id,
              code: rawCode,
              codeNormalized: x.codeNormalized ? String(x.codeNormalized) : normalizeMasterCode(rawCode),
              name: String(x.name || ''),
              phone: x.phone ? String(x.phone) : '',
              roleLabel: x.roleLabel ? String(x.roleLabel) : 'Sales Lapangan',
              isActive: x.isActive !== false,
              createdAt: isoFromField(x.createdAt),
              updatedAt: isoFromField(x.updatedAt),
            };
          })
          .sort((a, b) => a.code.localeCompare(b.code));

    if (!canUseMasterCache && sellers.length === 0) {
      const seededSellers = createDefaultSellers();
      sellers = seededSellers;
      if (role === 'management') {
        try {
          const seedBatch = writeBatch(db);
          for (const s of seededSellers) {
            const normCode = normalizeMasterCode(s.code);
            seedBatch.set(doc(db, 'tenants', tenantId, 'sellers', s.id), {
              code: normCode,
              codeNormalized: normCode,
              name: s.name,
              phone: s.phone || '',
              roleLabel: s.roleLabel || 'Sales Lapangan',
              isActive: s.isActive,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await seedBatch.commit();
        } catch {
          // Non-blocking auto-seed for legacy tenants
        }
      }
    }

    const rawInvTpl = canUseTemplateCache
      ? cachedMaster?.invoiceTemplate
      : invTplSnap?.exists()
        ? {
            ...(invTplSnap.data() as Record<string, unknown>),
            updatedAt: isoFromField(invTplSnap.data().updatedAt),
          }
        : undefined;
    const rawDocTpl = canUseTemplateCache
      ? cachedMaster?.documentTemplate
      : docTplSnap?.exists()
        ? {
            ...(docTplSnap.data() as Record<string, unknown>),
            updatedAt: isoFromField(docTplSnap.data().updatedAt),
          }
        : undefined;

    const rawPaymentQris = canUseTemplateCache
      ? cachedMaster?.paymentQris
      : qrisSnap?.exists()
        ? {
            ...(qrisSnap.data() as Record<string, unknown>),
            updatedAt: isoFromField(qrisSnap.data().updatedAt),
          }
        : undefined;

    const rawNumberFormat = canUseTemplateCache
      ? cachedMaster?.numberFormat
      : numFmtSnap?.exists()
        ? {
            ...(numFmtSnap.data() as Record<string, unknown>),
            updatedAt: isoFromField(numFmtSnap.data().updatedAt),
          }
        : undefined;

    const invoiceTemplate = mergeInvoiceTemplate(
      rawInvTpl as Partial<InvoiceTemplateSettings> | undefined,
      settings
    );
    const documentTemplate = mergeDocumentTemplate(
      rawDocTpl as Partial<DocumentTemplateSettings> | undefined,
      tenant,
      settings
    );
    const paymentQris = sanitizeQrisConfig(
      rawPaymentQris as Partial<QrisPaymentConfig> | undefined,
      tenant.farmName,
      settings.adminWa
    );
    const numberFormat = sanitizeNumberFormatSettings(
      rawNumberFormat as Partial<NumberFormatSettings> | undefined
    );
    setActiveNumberFormat(numberFormat, tenantId);

    if ((!canUseMasterCache || !canUseTemplateCache) && remoteMasterSyncAt) {
      writeMasterCache(
        tenantId,
        remoteMasterSyncAt,
        masterItems,
        units,
        sellers,
        invoiceTemplate,
        documentTemplate,
        paymentQris,
        numberFormat
      );
    }

    const invoices: ConsolidatedInvoice[] = (invoicesSnap?.docs || [])
      .map((d) => {
        const x = d.data();
        const totalAmount = Number(x.totalAmount || 0);
        const paidAmount = Number(x.paidAmount || 0);
        const remainingAmount = Number(
          x.remainingAmount !== undefined ? x.remainingAmount : Math.max(0, totalAmount - paidAmount)
        );
        const rawSettlement = String(x.settlementStatus || '').toUpperCase();
        const paymentStatus = x.paymentStatus || 'Belum Lunas';
        const derivedSettlement: InvoiceSettlementStatus =
          rawSettlement === 'LUNAS' || rawSettlement === 'PIUTANG' || rawSettlement === 'UTANG'
            ? (rawSettlement as InvoiceSettlementStatus)
            : remainingAmount <= 0 && totalAmount > 0
              ? 'LUNAS'
              : String(paymentStatus).toLowerCase().includes('utang') &&
                  !String(paymentStatus).toLowerCase().includes('piutang')
                ? 'UTANG'
                : 'PIUTANG';

        return {
          id: d.id,
          invoiceNumber: String(x.invoiceNumber || ''),
          sequenceNumber: typeof x.sequenceNumber === 'number' ? x.sequenceNumber : undefined,
          periodKey: x.periodKey ? String(x.periodKey) : undefined,
          pelangganId: String(x.pelangganId || ''),
          customerName: String(x.customerName || ''),
          customerPhone: x.customerPhone ? String(x.customerPhone) : undefined,
          dateFrom: String(x.dateFrom || ''),
          dateTo: String(x.dateTo || ''),
          issueDate: String(x.issueDate || ''),
          dueDate: x.dueDate ? String(x.dueDate) : undefined,
          issuedAt: x.issuedAt ? isoFromField(x.issuedAt) : undefined,
          issuedBy: x.issuedBy ? String(x.issuedBy) : undefined,
          paidAt: x.paidAt ? isoFromField(x.paidAt) : undefined,
          transactionIds: Array.isArray(x.transactionIds) ? x.transactionIds.map(String) : [],
          sourceTransactionIds: Array.isArray(x.sourceTransactionIds)
            ? x.sourceTransactionIds.map(String)
            : undefined,
          penjualIds: Array.isArray(x.penjualIds) ? x.penjualIds.map(String) : [],
          sellerNames: Array.isArray(x.sellerNames) ? x.sellerNames.map(String) : [],
          items: Array.isArray(x.items) ? x.items : [],
          totalAmount,
          paidAmount,
          remainingAmount,
          settlementStatus: derivedSettlement,
          paymentStatus,
          status: x.status ? String(x.status) : undefined,
          paymentMethod: x.paymentMethod || 'Tempo',
          lastReceiptId: x.lastReceiptId ? String(x.lastReceiptId) : undefined,
          lastReceiptNumber: x.lastReceiptNumber ? String(x.lastReceiptNumber) : undefined,
          notes: String(x.notes || ''),
          createdBy: String(x.createdBy || ''),
          updatedBy: x.updatedBy ? String(x.updatedBy) : undefined,
          createdAt: isoFromField(x.createdAt),
          updatedAt: isoFromField(x.updatedAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const receipts: Receipt[] = (receiptsSnap?.docs || [])
      .map((d) => {
        const x = d.data();
        const rawType = String(x.paymentType || 'PELUNASAN').toUpperCase();
        const paymentType: ReceiptPaymentType =
          rawType === 'DP' || rawType === 'SEBAGIAN' || rawType === 'PELUNASAN'
            ? (rawType as ReceiptPaymentType)
            : 'PELUNASAN';
        return {
          id: d.id,
          receiptNumber: String(x.receiptNumber || ''),
          sequenceNumber: Number(x.sequenceNumber || 1),
          periodKey: String(x.periodKey || ''),
          invoiceId: String(x.invoiceId || ''),
          invoiceNumber: String(x.invoiceNumber || ''),
          pelangganId: String(x.pelangganId || ''),
          customerName: x.customerName ? String(x.customerName) : undefined,
          penjualId: String(x.penjualId || ''),
          sellerName: x.sellerName ? String(x.sellerName) : undefined,
          paymentDate: String(x.paymentDate || ''),
          amountPaid: Number(x.amountPaid || 0),
          amountInWords: String(x.amountInWords || ''),
          paymentMethodId: String(x.paymentMethodId || ''),
          paymentMethodName: x.paymentMethodName ? String(x.paymentMethodName) : undefined,
          paymentType,
          status: x.status ? String(x.status) : undefined,
          description: String(x.description || ''),
          attachmentUrl: x.attachmentUrl ? String(x.attachmentUrl) : undefined,
          createdBy: String(x.createdBy || ''),
          createdAt: isoFromField(x.createdAt),
          updatedAt: x.updatedAt ? isoFromField(x.updatedAt) : undefined,
        };
      })
      .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.createdAt.localeCompare(a.createdAt));

    const profitSharingSnapshots: ProfitSharingSnapshot[] = (psSnapshotsSnap?.docs || [])
      .map((d) => {
        const x = d.data();
        const rawStatus = String(x.status || 'DRAFT').toUpperCase();
        const status: ProfitSharingSnapshot['status'] =
          rawStatus === 'SIAP_DIBAGI' || rawStatus === 'SUDAH_DIBAYAR' ? rawStatus : 'DRAFT';
        const rawCfg = (x.config && typeof x.config === 'object' ? x.config : {}) as Partial<ProfitSharingWaterfallConfig>;
        const config: ProfitSharingWaterfallConfig = {
          deductOpex: rawCfg.deductOpex !== false,
          deductBaglogReserve: Boolean(rawCfg.deductBaglogReserve),
          baglogReserveMode: rawCfg.baglogReserveMode === 'per_baglog' ? 'per_baglog' : 'percent',
          baglogReservePercent: Number(rawCfg.baglogReservePercent ?? 0),
          baglogReservePerBaglog: Number(rawCfg.baglogReservePerBaglog ?? 0),
          baglogReserveCountOverride:
            rawCfg.baglogReserveCountOverride !== undefined
              ? Number(rawCfg.baglogReserveCountOverride)
              : undefined,
          deductCapexDepreciation: Boolean(rawCfg.deductCapexDepreciation),
          deductZakat: Boolean(rawCfg.deductZakat),
          zakatRate: Number(rawCfg.zakatRate ?? 2.5),
          zakatTiming: rawCfg.zakatTiming === 'after_split' ? 'after_split' : 'before_split',
          includePrincipalReturn: Boolean(rawCfg.includePrincipalReturn),
          principalReturnAmount: Number(rawCfg.principalReturnAmount ?? 0),
          investorShareRate: Number(rawCfg.investorShareRate ?? 50),
          managerShareRate: Number(rawCfg.managerShareRate ?? 50),
        };
        return {
          id: d.id,
          periodLabel: String(x.periodLabel || ''),
          cycleId: String(x.cycleId || 'ALL'),
          dateFrom: String(x.dateFrom || ''),
          dateTo: String(x.dateTo || ''),
          investorId: String(x.investorId || ''),
          investorCode: String(x.investorCode || ''),
          investorName: String(x.investorName || ''),
          investorPhone: x.investorPhone ? String(x.investorPhone) : undefined,
          ownershipPct: Number(x.ownershipPct || 0),
          baglogCount: Number(x.baglogCount || 0),
          status,
          config,
          totalRevenue: Number(x.totalRevenue || 0),
          opexAmount: Number(x.opexAmount || 0),
          baglogReserveAmount: Number(x.baglogReserveAmount || 0),
          capexDepreciationAmount: Number(x.capexDepreciationAmount || 0),
          zakatBeforeAmount: Number(x.zakatBeforeAmount || 0),
          netDistributable: Number(x.netDistributable || 0),
          investorGrossShare: Number(x.investorGrossShare || 0),
          zakatAfterAmount: Number(x.zakatAfterAmount || 0),
          principalReturnAmount: Number(x.principalReturnAmount || 0),
          netPayableToInvestor: Number(x.netPayableToInvestor || 0),
          managerShareAmount: Number(x.managerShareAmount || 0),
          pmdTransactionId: x.pmdTransactionId ? String(x.pmdTransactionId) : undefined,
          pmdTxNumber: x.pmdTxNumber ? String(x.pmdTxNumber) : undefined,
          paidAt: x.paidAt ? isoFromField(x.paidAt) : undefined,
          notes: String(x.notes || ''),
          signatureSvgPath: x.signatureSvgPath ? String(x.signatureSvgPath) : undefined,
          signerName: x.signerName ? String(x.signerName) : undefined,
          signedAt: x.signedAt ? isoFromField(x.signedAt) : undefined,
          investorConfirmedAt: x.investorConfirmedAt ? isoFromField(x.investorConfirmedAt) : undefined,
          investorSignatureSvgPath: x.investorSignatureSvgPath
            ? String(x.investorSignatureSvgPath)
            : undefined,
          createdBy: String(x.createdBy || ''),
          createdAt: isoFromField(x.createdAt),
          updatedAt: isoFromField(x.updatedAt),
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

    const transactions: Transaction[] = txSnap.docs.map((d) => {
      const x = d.data();
      const rawInvStatus = String(x.invoiceStatus || '').toUpperCase();
      const invoiceStatus: InvoiceSettlementStatus | undefined =
        rawInvStatus === 'LUNAS' || rawInvStatus === 'PIUTANG' || rawInvStatus === 'UTANG'
          ? (rawInvStatus as InvoiceSettlementStatus)
          : undefined;

      return {
        id: d.id,
        txNumber: x.txNumber,
        date: x.date,
        txCode: x.txCode,
        category: x.category,
        categoryId: x.categoryId ? String(x.categoryId) : undefined,
        salesChannel: x.salesChannel || '',
        salesTypeId: x.salesTypeId ? String(x.salesTypeId) : undefined,
        ownerName: x.ownerName || '',
        ownerId: x.ownerId ? String(x.ownerId) : undefined,
        penjualId: x.penjualId ? String(x.penjualId) : x.sellerId ? String(x.sellerId) : undefined,
        sellerId: x.sellerId ? String(x.sellerId) : x.penjualId ? String(x.penjualId) : undefined,
        sellerName: x.sellerName ? String(x.sellerName) : undefined,
        investorId: x.investorId || '',
        workerId: x.workerId || '',
        counterparty: x.counterparty || '',
        customerId: x.customerId ? String(x.customerId) : undefined,
        vendorId: x.vendorId ? String(x.vendorId) : undefined,
        description: x.description,
        productName: x.productName || '',
        productId: x.productId ? String(x.productId) : undefined,
        assetId: x.assetId ? String(x.assetId) : undefined,
        quantity: Number(x.quantity || 0),
        unit: x.unit || '',
        satuanId: x.satuanId ? String(x.satuanId) : undefined,
        unitPrice: Number(x.unitPrice || 0),
        total: Number(x.total || 0),
        paidAmount: Number(x.paidAmount || 0),
        remainingAmount:
          x.remainingAmount !== undefined && x.remainingAmount !== null
            ? Number(x.remainingAmount)
            : Math.max(0, Number(x.total || 0) - Number(x.paidAmount || 0)),
        paymentStatus: x.paymentStatus,
        paymentStatusId: x.paymentStatusId ? String(x.paymentStatusId) : undefined,
        status: x.status ? String(x.status) : undefined,
        paymentMethod: x.paymentMethod,
        paymentMethodId: x.paymentMethodId ? String(x.paymentMethodId) : undefined,
        cycleId: x.cycleId,
        notes: x.notes || '',
        invoiceNumber: x.invoiceNumber || '',
        invoiceId: x.invoiceId ? String(x.invoiceId) : undefined,
        invoiceStatus,
        lastReceiptId: x.lastReceiptId ? String(x.lastReceiptId) : undefined,
        lastReceiptNumber: x.lastReceiptNumber ? String(x.lastReceiptNumber) : undefined,
        paidAt: x.paidAt ? isoFromField(x.paidAt) : undefined,
        attachmentUrl: x.attachmentUrl ? String(x.attachmentUrl) : undefined,
        isActive: typeof x.isActive === 'boolean' ? x.isActive : undefined,
        postingStatus:
          x.postingStatus === 'posted' || x.postingStatus === 'draft'
            ? x.postingStatus
            : undefined,
        createdBy: x.createdBy,
        updatedBy: x.updatedBy ? String(x.updatedBy) : undefined,
        createdAt: isoFromField(x.createdAt),
        updatedAt: isoFromField(x.updatedAt),
      };
    });

    const productionLogs: ProductionLog[] = prodSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        date: x.date,
        cycleId: x.cycleId,
        harvestKg: Number(x.harvestKg || 0),
        gradeAKg: x.gradeAKg !== undefined ? Number(x.gradeAKg) : undefined,
        gradeBKg: x.gradeBKg !== undefined ? Number(x.gradeBKg) : undefined,
        gradeBsKg: x.gradeBsKg !== undefined ? Number(x.gradeBsKg) : undefined,
        shrinkageKg: x.shrinkageKg !== undefined ? Number(x.shrinkageKg) : undefined,
        notes: x.notes || '',
        createdBy: x.createdBy,
        createdAt: isoFromField(x.createdAt),
        updatedAt: isoFromField(x.updatedAt),
      };
    });

    const climateLogs: ClimateLog[] = climateSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        date: x.date,
        cycleId: x.cycleId,
        temp07: Number(x.temp07 || 0),
        rh07: Number(x.rh07 || 0),
        temp12: Number(x.temp12 || 0),
        rh12: Number(x.rh12 || 0),
        temp15: Number(x.temp15 || 0),
        rh15: Number(x.rh15 || 0),
        notes: x.notes || '',
        createdBy: x.createdBy,
        createdAt: isoFromField(x.createdAt),
        updatedAt: isoFromField(x.updatedAt),
      };
    });

    const attendanceLogs: AttendanceLog[] = attendanceSnap
      ? attendanceSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            date: x.date,
            cycleId: x.cycleId,
            workerId: x.workerId,
            workerName: x.workerName,
            wageScheme: x.wageScheme,
            rateSnapshot: Number(x.rateSnapshot || 0),
            workDays: Number(x.workDays || 0),
            harvestKg: Number(x.harvestKg || 0),
            totalWage: Number(x.totalWage || 0),
            paid: typeof x.paid === 'boolean' ? x.paid : undefined,
            notes: x.notes || '',
            createdBy: x.createdBy,
            createdAt: isoFromField(x.createdAt),
            updatedAt: isoFromField(x.updatedAt),
          };
        })
      : [];

    const members: TenantMember[] = membersSnap
      ? membersSnap.docs.map((d) => {
          const x = d.data();
          return {
            uid: x.uid,
            email: x.email,
            displayName: x.displayName,
            role: x.role,
            investorId: x.investorId || '',
            status: x.status,
            createdAt: isoFromField(x.createdAt),
            updatedAt: isoFromField(x.updatedAt),
          };
        })
      : [];

    const baglogBatches: BaglogBatch[] = batchSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        code: String(x.code || ''),
        cycleId: String(x.cycleId || ''),
        supplier: String(x.supplier || ''),
        supplierId: x.supplierId ? String(x.supplierId) : undefined,
        rackCode: String(x.rackCode || ''),
        baglogCount: Number(x.baglogCount || 0),
        startDate: String(x.startDate || ''),
        estimatedAfkirDate: String(x.estimatedAfkirDate || ''),
        flushNumber: Number(x.flushNumber || 1),
        contaminatedCount: Number(x.contaminatedCount || 0),
        status: (x.status || 'produktif') as BaglogBatch['status'],
        notes: String(x.notes || ''),
        createdBy: String(x.createdBy || ''),
        createdAt: isoFromField(x.createdAt),
        updatedAt: isoFromField(x.updatedAt),
      };
    });

    const contaminationLogs: ContaminationLog[] = contamSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        date: String(x.date || ''),
        batchId: String(x.batchId || ''),
        batchCode: String(x.batchCode || ''),
        rackCode: String(x.rackCode || ''),
        cause: (x.cause || 'Lainnya') as ContaminationLog['cause'],
        count: Number(x.count || 0),
        actionTaken: String(x.actionTaken || ''),
        attachmentUrl: x.attachmentUrl ? String(x.attachmentUrl) : undefined,
        createdBy: String(x.createdBy || ''),
        createdAt: isoFromField(x.createdAt),
      };
    });

    const sopTasks: SopTask[] = sopSnap
      ? sopSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            title: String(x.title || ''),
            category: (x.category || 'Shift') as SopTask['category'],
            scheduleTime: String(x.scheduleTime || ''),
            assignedTo: String(x.assignedTo || ''),
            completedDates: Array.isArray(x.completedDates) ? x.completedDates.map(String) : [],
            active: x.active !== false,
            notes: String(x.notes || ''),
            createdAt: isoFromField(x.createdAt),
            updatedAt: isoFromField(x.updatedAt),
          };
        })
      : [];

    const preOrders: PreOrder[] = poSnap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        deliveryDate: String(x.deliveryDate || ''),
        customerId: x.customerId ? String(x.customerId) : undefined,
        customerName: String(x.customerName || ''),
        grade: (x.grade || 'Grade A') as PreOrder['grade'],
        qtyKg: Number(x.qtyKg || 0),
        unitPrice: Number(x.unitPrice || 0),
        status: (x.status || 'terjadwal') as PreOrder['status'],
        notes: String(x.notes || ''),
        createdBy: String(x.createdBy || ''),
        createdAt: isoFromField(x.createdAt),
        updatedAt: isoFromField(x.updatedAt),
      };
    });

    const baglogProduction: BaglogProductionBatch[] = baglogProdSnap
      ? baglogProdSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            date: String(x.date || ''),
            batchCode: String(x.batchCode || ''),
            qtyBaglog: Number(x.qtyBaglog || 0),
            sawdustKg: Number(x.sawdustKg || 0),
            branKg: Number(x.branKg || 0),
            limeKg: Number(x.limeKg || 0),
            spawnBottles: Number(x.spawnBottles || 0),
            totalCost: Number(x.totalCost || 0),
            hppPerBaglog: Number(x.hppPerBaglog || 0),
            stage: (x.stage || 'Press') as BaglogProductionBatch['stage'],
            notes: String(x.notes || ''),
            createdAt: isoFromField(x.createdAt),
            updatedAt: isoFromField(x.updatedAt),
          };
        })
      : [];

    const processedProducts: ProcessedProductBatch[] = processedSnap
      ? processedSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            date: String(x.date || ''),
            batchCode: String(x.batchCode || ''),
            productName: String(x.productName || ''),
            inputFreshKg: Number(x.inputFreshKg || 0),
            outputPackCount: Number(x.outputPackCount || 0),
            packWeightGram: Number(x.packWeightGram || 0),
            expiryDate: String(x.expiryDate || ''),
            hppTotal: Number(x.hppTotal || 0),
            sellingPricePerPack: Number(x.sellingPricePerPack || 0),
            notes: String(x.notes || ''),
            createdAt: isoFromField(x.createdAt),
            updatedAt: isoFromField(x.updatedAt),
          };
        })
      : [];

    const inventoryItems: InventoryItem[] = inventorySnap
      ? inventorySnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            code: String(x.code || ''),
            name: String(x.name || ''),
            category: (x.category || 'Bahan Habis Pakai') as InventoryItem['category'],
            stockQty: Number(x.stockQty || 0),
            unit: String(x.unit || ''),
            satuanId: x.satuanId ? String(x.satuanId) : undefined,
            minStockQty: Number(x.minStockQty || 0),
            lastServiceDate: String(x.lastServiceDate || ''),
            nextServiceDate: String(x.nextServiceDate || ''),
            notes: String(x.notes || ''),
            updatedAt: isoFromField(x.updatedAt),
          };
        })
      : [];

    const auditLogs: AuditLogEntry[] = auditSnap
      ? auditSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            timestamp: isoFromField(x.timestamp),
            actorUid: String(x.actorUid || ''),
            actorName: String(x.actorName || ''),
            actorRole: (x.actorRole || 'management') as Role,
            action: (x.action || 'UPDATE') as AuditLogEntry['action'],
            entityType: String(x.entityType || ''),
            entityLabel: String(x.entityLabel || ''),
            summary: String(x.summary || ''),
            status: x.status ? String(x.status) : undefined,
            beforeSnapshot: x.beforeSnapshot ? String(x.beforeSnapshot) : undefined,
            afterSnapshot: x.afterSnapshot ? String(x.afterSnapshot) : undefined,
          };
        })
      : [];

    const cycleSummaries: CycleSummary[] = cycleSummariesSnap
      ? cycleSummariesSnap.docs.map((d) => {
          const x = d.data();
          return {
            id: d.id,
            cycleId: String(x.cycleId || d.id),
            cycleName: String(x.cycleName || x.cycleId || d.id),
            archivedAt: isoFromField(x.archivedAt),
            archivedBy: String(x.archivedBy || ''),
            purgedRawLogs: Boolean(x.purgedRawLogs),
            dateFrom: String(x.dateFrom || ''),
            dateTo: String(x.dateTo || ''),
            totalHarvestKg: Number(x.totalHarvestKg || 0),
            totalRevenue: Number(x.totalRevenue || 0),
            totalOpex: Number(x.totalOpex || 0),
            totalCapex: Number(x.totalCapex || 0),
            netProfit: Number(x.netProfit || 0),
            avgTemp: Number(x.avgTemp || 0),
            avgRh: Number(x.avgRh || 0),
            txCount: Number(x.txCount || 0),
            productionLogCount: Number(x.productionLogCount || 0),
            climateLogCount: Number(x.climateLogCount || 0),
            attendanceLogCount: Number(x.attendanceLogCount || 0),
            batchCount: Number(x.batchCount || 0),
            totalWage: Number(x.totalWage || 0),
            notes: x.notes ? String(x.notes) : undefined,
          };
        })
      : [];

    return {
      tenant,
      settings,
      invoiceTemplate,
      documentTemplate,
      paymentQris,
      numberFormat,
      members,
      masterItems,
      units,
      sellers,
      invoices,
      receipts,
      profitSharingSnapshots,
      transactions,
      productionLogs,
      climateLogs,
      attendanceLogs,
      baglogBatches,
      contaminationLogs,
      sopTasks,
      preOrders,
      baglogProduction,
      processedProducts,
      inventoryItems,
      auditLogs,
      cycleSummaries,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}`);
  }
}

// ============================================================================
// CRUD MUTATIONS (TRANSACTIONS, PRODUCTION, CLIMATE, ATTENDANCE, MASTER, SETTINGS, MEMBERS)
// ============================================================================
export async function saveTransaction(
  tenantId: string,
  tx: Transaction,
  isNew: boolean
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    if (isNew) ws.transactions = [tx, ...ws.transactions];
    else ws.transactions = ws.transactions.map((t) => (t.id === tx.id ? tx : t));
    writeLocalStore(store);
    return;
  }

  const ref = doc(db, 'tenants', tenantId, 'transactions', tx.id);
  const { id: _id, createdAt: _c, updatedAt: _u, createdBy: _cb, ...rest } = tx;
  const safeTotal = Number.isFinite(Number(tx.total)) ? Number(tx.total) : 0;
  const safePaid = Number.isFinite(Number(tx.paidAmount)) ? Number(tx.paidAmount) : 0;
  const safeRemaining =
    tx.txCode === 'REK'
      ? 0
      : Math.max(0, Number.isFinite(Number(tx.remainingAmount)) ? Number(tx.remainingAmount) : safeTotal - safePaid);
  const cleanPayload = stripUndefined({
    ...(rest as unknown as Record<string, unknown>),
    total: safeTotal,
    paidAmount: safePaid,
    remainingAmount: safeRemaining,
    updatedBy:
      (tx.updatedBy || auth?.currentUser?.displayName || auth?.currentUser?.email || 'Admin')
        .toString()
        .slice(0, 128),
  });
  const activeUid = auth?.currentUser?.uid || tx.createdBy;
  try {
    if (isNew) {
      await setDoc(ref, {
        ...cleanPayload,
        createdBy: activeUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...cleanPayload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/transactions/${tx.id}`
    );
  }
}

export async function deleteTransaction(tenantId: string, txId: string): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.transactions = ws.transactions.filter((t) => t.id !== txId);
    writeLocalStore(store);
    return;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'transactions', txId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/transactions/${txId}`);
  }
}

export async function saveProductionLog(
  tenantId: string,
  log: ProductionLog,
  isNew: boolean
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    if (isNew) ws.productionLogs = [log, ...ws.productionLogs];
    else ws.productionLogs = ws.productionLogs.map((p) => (p.id === log.id ? log : p));
    writeLocalStore(store);
    return;
  }
  const ref = doc(db, 'tenants', tenantId, 'productionLogs', log.id);
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = log;
  try {
    if (isNew) {
      await setDoc(ref, { ...rest, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, { ...rest, updatedAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/productionLogs/${log.id}`
    );
  }
}

export async function deleteProductionLog(tenantId: string, logId: string): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.productionLogs = ws.productionLogs.filter((p) => p.id !== logId);
    writeLocalStore(store);
    return;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'productionLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/productionLogs/${logId}`);
  }
}

export async function saveClimateLog(
  tenantId: string,
  log: ClimateLog,
  isNew: boolean
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    if (isNew) ws.climateLogs = [log, ...ws.climateLogs];
    else ws.climateLogs = ws.climateLogs.map((c) => (c.id === log.id ? log : c));
    writeLocalStore(store);
    return;
  }
  const ref = doc(db, 'tenants', tenantId, 'climateLogs', log.id);
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = log;
  try {
    if (isNew) {
      await setDoc(ref, { ...rest, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, { ...rest, updatedAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/climateLogs/${log.id}`
    );
  }
}

export async function deleteClimateLog(tenantId: string, logId: string): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.climateLogs = ws.climateLogs.filter((c) => c.id !== logId);
    writeLocalStore(store);
    return;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'climateLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/climateLogs/${logId}`);
  }
}

export async function saveAttendanceLog(
  tenantId: string,
  log: AttendanceLog,
  isNew: boolean
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    if (isNew) ws.attendanceLogs = [log, ...ws.attendanceLogs];
    else ws.attendanceLogs = ws.attendanceLogs.map((a) => (a.id === log.id ? log : a));
    writeLocalStore(store);
    return;
  }
  const ref = doc(db, 'tenants', tenantId, 'attendanceLogs', log.id);
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = log;
  const cleanPayload = stripUndefined(rest as unknown as Record<string, unknown>);
  try {
    if (isNew) {
      await setDoc(ref, { ...cleanPayload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      await updateDoc(ref, { ...cleanPayload, updatedAt: serverTimestamp() });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/attendanceLogs/${log.id}`
    );
  }
}

export async function deleteAttendanceLog(tenantId: string, logId: string): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.attendanceLogs = ws.attendanceLogs.filter((a) => a.id !== logId);
    writeLocalStore(store);
    return;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'attendanceLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/attendanceLogs/${logId}`);
  }
}

export async function saveMasterItem(
  tenantId: string,
  item: MasterItem,
  isNew: boolean
): Promise<{ item: MasterItem; syncAt: string }> {
  const normalizedCode = normalizeMasterCode(item.code).slice(0, 64);
  if (!normalizedCode) {
    throw new Error('Kode Master Data wajib diisi.');
  }

  const nowIso = new Date().toISOString();
  const targetId = isNew ? buildMasterItemDocId(item.kind, normalizedCode) : item.id;
  const normalizedItem: MasterItem = {
    ...item,
    id: targetId,
    code: normalizedCode,
    codeNormalized: normalizedCode,
    name: item.name.trim().slice(0, 160),
    createdAt: isNew ? nowIso : item.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const conflict = ws.masterItems.find(
      (m) =>
        m.kind === normalizedItem.kind &&
        m.id !== targetId &&
        normalizeMasterCode(m.codeNormalized || m.code) === normalizedCode
    );
    if (conflict) {
      throw new DuplicateMasterCodeError(normalizedCode, conflict.name);
    }
    if (isNew) ws.masterItems = [...ws.masterItems, normalizedItem];
    else ws.masterItems = ws.masterItems.map((m) => (m.id === targetId ? normalizedItem : m));
    ws.tenant.lastMasterSyncAt = nowIso;
    ws.tenant.updatedAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(tenantId, nowIso, ws.masterItems, ws.units, ws.sellers);
    return { item: normalizedItem, syncAt: nowIso };
  }

  const colRef = collection(db, 'tenants', tenantId, 'masterItems');
  const ref = doc(db, 'tenants', tenantId, 'masterItems', targetId);

  try {
    // Lapis 2A: Cek eksistensi kode ternormalisasi pada koleksi Master Data terkait (single-field index on kind)
    const kindSnap = await getDocs(query(colRef, where('kind', '==', normalizedItem.kind), limit(500)));
    const duplicateDoc = kindSnap.docs.find((d) => {
      if (d.id === targetId) return false;
      const docData = d.data();
      const existingNorm = normalizeMasterCode(String(docData.codeNormalized || docData.code || ''));
      return existingNorm === normalizedCode;
    });
    if (duplicateDoc) {
      const conflictName = String(duplicateDoc.data().name || normalizedCode);
      throw new DuplicateMasterCodeError(normalizedCode, conflictName);
    }

    // Lapis 2B: Transaksi atomik dengan deterministic docId (cegah race condition saat create bersamaan)
    await runTransaction(db, async (tx) => {
      const currentSnap = await tx.get(ref);
      if (isNew) {
        if (currentSnap.exists()) {
          const conflictName = String(currentSnap.data()?.name || normalizedCode);
          throw new DuplicateMasterCodeError(normalizedCode, conflictName);
        }
        tx.set(ref, {
          kind: normalizedItem.kind,
          code: normalizedItem.code,
          codeNormalized: normalizedCode,
          name: normalizedItem.name,
          active: normalizedItem.active,
          meta: normalizedItem.meta,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(ref, {
          code: normalizedItem.code,
          codeNormalized: normalizedCode,
          name: normalizedItem.name,
          active: normalizedItem.active,
          meta: normalizedItem.meta,
          updatedAt: serverTimestamp(),
        });
      }
    });
    const syncAt = await touchTenantMasterSync(tenantId);
    return { item: normalizedItem, syncAt };
  } catch (error) {
    if (error instanceof DuplicateMasterCodeError) {
      throw error;
    }
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/masterItems/${targetId}`
    );
  }
}

export async function deleteMasterItem(tenantId: string, itemId: string): Promise<string> {
  if (!isFirebaseConfigured || !db) {
    const nowIso = new Date().toISOString();
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.masterItems = ws.masterItems.filter((m) => m.id !== itemId);
    ws.tenant.lastMasterSyncAt = nowIso;
    ws.tenant.updatedAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(tenantId, nowIso, ws.masterItems, ws.units, ws.sellers);
    return nowIso;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'masterItems', itemId));
    return await touchTenantMasterSync(tenantId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/masterItems/${itemId}`);
  }
}

export async function saveUnitItem(
  tenantId: string,
  unit: UnitItem,
  isNew: boolean
): Promise<{ unit: UnitItem; syncAt: string }> {
  const normalizedCode = normalizeMasterCode(unit.code).slice(0, 64);
  if (!normalizedCode) {
    throw new Error('Kode Satuan wajib diisi.');
  }

  const nowIso = new Date().toISOString();
  const targetId = isNew ? buildUnitDocId(normalizedCode) : unit.id;
  const normalizedUnit: UnitItem = {
    ...unit,
    id: targetId,
    code: normalizedCode,
    codeNormalized: normalizedCode,
    name: unit.name.trim().slice(0, 120),
    symbol: unit.symbol.trim().slice(0, 30),
    category: unit.category || 'Lainnya',
    isActive: Boolean(unit.isActive),
    createdAt: isNew ? nowIso : unit.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.units = Array.isArray(ws.units) ? ws.units : createDefaultUnits();
    const conflict = ws.units.find(
      (u) =>
        u.id !== targetId &&
        normalizeMasterCode(u.codeNormalized || u.code) === normalizedCode
    );
    if (conflict) {
      throw new DuplicateMasterCodeError(normalizedCode, conflict.name);
    }
    if (isNew) ws.units = [...ws.units, normalizedUnit];
    else ws.units = ws.units.map((u) => (u.id === targetId ? normalizedUnit : u));
    ws.tenant.lastMasterSyncAt = nowIso;
    ws.tenant.updatedAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(tenantId, nowIso, ws.masterItems, ws.units, ws.sellers);
    return { unit: normalizedUnit, syncAt: nowIso };
  }

  const colRef = collection(db, 'tenants', tenantId, 'units');
  const ref = doc(db, 'tenants', tenantId, 'units', targetId);

  try {
    const existingSnap = await getDocs(query(colRef, limit(200)));
    const duplicateDoc = existingSnap.docs.find((d) => {
      if (d.id === targetId) return false;
      const docData = d.data();
      const existingNorm = normalizeMasterCode(String(docData.codeNormalized || docData.code || ''));
      return existingNorm === normalizedCode;
    });
    if (duplicateDoc) {
      const conflictName = String(duplicateDoc.data().name || normalizedCode);
      throw new DuplicateMasterCodeError(normalizedCode, conflictName);
    }

    await runTransaction(db, async (tx) => {
      const currentSnap = await tx.get(ref);
      if (isNew) {
        if (currentSnap.exists()) {
          const conflictName = String(currentSnap.data()?.name || normalizedCode);
          throw new DuplicateMasterCodeError(normalizedCode, conflictName);
        }
        tx.set(ref, {
          code: normalizedUnit.code,
          codeNormalized: normalizedCode,
          name: normalizedUnit.name,
          symbol: normalizedUnit.symbol,
          category: normalizedUnit.category || 'Lainnya',
          isActive: normalizedUnit.isActive,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(ref, {
          code: normalizedUnit.code,
          codeNormalized: normalizedCode,
          name: normalizedUnit.name,
          symbol: normalizedUnit.symbol,
          category: normalizedUnit.category || 'Lainnya',
          isActive: normalizedUnit.isActive,
          updatedAt: serverTimestamp(),
        });
      }
    });

    const syncAt = await touchTenantMasterSync(tenantId);
    return { unit: normalizedUnit, syncAt };
  } catch (error) {
    if (error instanceof DuplicateMasterCodeError) {
      throw error;
    }
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/units/${targetId}`
    );
  }
}

export async function deleteUnitItem(tenantId: string, unitId: string): Promise<string> {
  if (!isFirebaseConfigured || !db) {
    const nowIso = new Date().toISOString();
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.units = (ws.units || []).filter((u) => u.id !== unitId);
    ws.tenant.lastMasterSyncAt = nowIso;
    ws.tenant.updatedAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(tenantId, nowIso, ws.masterItems, ws.units, ws.sellers);
    return nowIso;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'units', unitId));
    return await touchTenantMasterSync(tenantId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/units/${unitId}`);
  }
}

export async function saveSellerItem(
  tenantId: string,
  seller: SellerItem,
  isNew: boolean
): Promise<{ seller: SellerItem; syncAt: string }> {
  const normalizedCode = normalizeMasterCode(seller.code).slice(0, 64);
  if (!normalizedCode) {
    throw new Error('Kode Penjual wajib diisi.');
  }

  const nowIso = new Date().toISOString();
  const targetId = isNew ? buildSellerDocId(normalizedCode) : seller.id;
  const normalizedSeller: SellerItem = {
    ...seller,
    id: targetId,
    code: normalizedCode,
    codeNormalized: normalizedCode,
    name: seller.name.trim().slice(0, 120),
    phone: (seller.phone || '').trim().slice(0, 30),
    roleLabel: (seller.roleLabel || 'Sales Lapangan').trim().slice(0, 60),
    isActive: Boolean(seller.isActive),
    createdAt: isNew ? nowIso : seller.createdAt || nowIso,
    updatedAt: nowIso,
  };

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.sellers = Array.isArray(ws.sellers) ? ws.sellers : createDefaultSellers();
    const conflict = ws.sellers.find(
      (s) =>
        s.id !== targetId &&
        normalizeMasterCode(s.codeNormalized || s.code) === normalizedCode
    );
    if (conflict) {
      throw new DuplicateMasterCodeError(normalizedCode, conflict.name);
    }
    if (isNew) ws.sellers = [...ws.sellers, normalizedSeller];
    else ws.sellers = ws.sellers.map((s) => (s.id === targetId ? normalizedSeller : s));
    ws.tenant.lastMasterSyncAt = nowIso;
    ws.tenant.updatedAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(tenantId, nowIso, ws.masterItems, ws.units, ws.sellers);
    return { seller: normalizedSeller, syncAt: nowIso };
  }

  const colRef = collection(db, 'tenants', tenantId, 'sellers');
  const ref = doc(db, 'tenants', tenantId, 'sellers', targetId);

  try {
    const existingSnap = await getDocs(query(colRef, limit(200)));
    const duplicateDoc = existingSnap.docs.find((d) => {
      if (d.id === targetId) return false;
      const docData = d.data();
      const existingNorm = normalizeMasterCode(String(docData.codeNormalized || docData.code || ''));
      return existingNorm === normalizedCode;
    });
    if (duplicateDoc) {
      const conflictName = String(duplicateDoc.data().name || normalizedCode);
      throw new DuplicateMasterCodeError(normalizedCode, conflictName);
    }

    await runTransaction(db, async (tx) => {
      const currentSnap = await tx.get(ref);
      if (isNew) {
        if (currentSnap.exists()) {
          const conflictName = String(currentSnap.data()?.name || normalizedCode);
          throw new DuplicateMasterCodeError(normalizedCode, conflictName);
        }
        tx.set(ref, {
          code: normalizedSeller.code,
          codeNormalized: normalizedCode,
          name: normalizedSeller.name,
          phone: normalizedSeller.phone || '',
          roleLabel: normalizedSeller.roleLabel || 'Sales Lapangan',
          isActive: normalizedSeller.isActive,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(ref, {
          code: normalizedSeller.code,
          codeNormalized: normalizedCode,
          name: normalizedSeller.name,
          phone: normalizedSeller.phone || '',
          roleLabel: normalizedSeller.roleLabel || 'Sales Lapangan',
          isActive: normalizedSeller.isActive,
          updatedAt: serverTimestamp(),
        });
      }
    });

    const syncAt = await touchTenantMasterSync(tenantId);
    return { seller: normalizedSeller, syncAt };
  } catch (error) {
    if (error instanceof DuplicateMasterCodeError) {
      throw error;
    }
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/sellers/${targetId}`
    );
  }
}

export async function deleteSellerItem(tenantId: string, sellerId: string): Promise<string> {
  if (!isFirebaseConfigured || !db) {
    const nowIso = new Date().toISOString();
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.sellers = (ws.sellers || []).filter((s) => s.id !== sellerId);
    ws.tenant.lastMasterSyncAt = nowIso;
    ws.tenant.updatedAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(tenantId, nowIso, ws.masterItems, ws.units, ws.sellers);
    return nowIso;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'sellers', sellerId));
    return await touchTenantMasterSync(tenantId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/sellers/${sellerId}`);
  }
}

export async function createConsolidatedInvoice(
  tenantId: string,
  invoice: ConsolidatedInvoice
): Promise<string> {
  const nowIso = new Date().toISOString();
  const mergedTxIds = Array.from(
    new Set([...(invoice.sourceTransactionIds || []), ...(invoice.transactionIds || [])])
  );
  const stampedInvoice: ConsolidatedInvoice = {
    ...invoice,
    transactionIds: mergedTxIds,
    sourceTransactionIds: mergedTxIds,
    issuedAt: invoice.issuedAt || nowIso,
    issuedBy: invoice.issuedBy || invoice.createdBy,
    paidAt: invoice.settlementStatus === 'LUNAS' ? invoice.paidAt || nowIso : undefined,
    updatedAt: nowIso,
  };

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.invoices = [stampedInvoice, ...(ws.invoices || []).filter((i) => i.id !== stampedInvoice.id)];
    const txIdSet = new Set(mergedTxIds);
    ws.transactions = ws.transactions.map((t) =>
      txIdSet.has(t.id)
        ? {
            ...t,
            invoiceId: stampedInvoice.id,
            invoiceNumber: stampedInvoice.invoiceNumber,
            invoiceStatus: stampedInvoice.settlementStatus,
            paidAt: stampedInvoice.settlementStatus === 'LUNAS' ? stampedInvoice.paidAt : t.paidAt,
            updatedAt: nowIso,
          }
        : t
    );
    ws.tenant = { ...ws.tenant, lastMasterSyncAt: nowIso, updatedAt: nowIso };
    writeLocalStore(store);
    return nowIso;
  }

  try {
    const batch = writeBatch(db);
    const invRef = doc(db, 'tenants', tenantId, 'invoices', stampedInvoice.id);
    const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = stampedInvoice;
    const activeUid = auth?.currentUser?.uid || stampedInvoice.createdBy;
    batch.set(invRef, {
      ...stripUndefined(rest as unknown as Record<string, unknown>),
      createdBy: activeUid,
      issuedBy: stampedInvoice.issuedBy || activeUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    for (const txId of mergedTxIds) {
      const txPatch: Record<string, unknown> = {
        invoiceId: stampedInvoice.id,
        invoiceNumber: stampedInvoice.invoiceNumber,
        invoiceStatus: stampedInvoice.settlementStatus,
        updatedAt: serverTimestamp(),
      };
      if (stampedInvoice.settlementStatus === 'LUNAS' && stampedInvoice.paidAt) {
        txPatch.paidAt = stampedInvoice.paidAt;
      }
      batch.update(doc(db, 'tenants', tenantId, 'transactions', txId), txPatch);
    }
    await batch.commit();
    void touchTenantMasterSync(tenantId);
    return nowIso;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tenants/${tenantId}/invoices/${invoice.id}`);
    return nowIso;
  }
}

export async function appendTransactionToConsolidatedInvoice(
  tenantId: string,
  updatedInvoice: ConsolidatedInvoice,
  newTxId: string
): Promise<string> {
  const nowIso = new Date().toISOString();
  const mergedTxIds = Array.from(
    new Set([
      ...(updatedInvoice.sourceTransactionIds || []),
      ...(updatedInvoice.transactionIds || []),
      newTxId,
    ])
  );
  const nextPaidAt =
    updatedInvoice.settlementStatus === 'LUNAS' ? updatedInvoice.paidAt || nowIso : '';

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.invoices = (ws.invoices || []).map((inv) =>
      inv.id === updatedInvoice.id
        ? {
            ...updatedInvoice,
            transactionIds: mergedTxIds,
            sourceTransactionIds: mergedTxIds,
            paidAt: nextPaidAt || undefined,
            updatedAt: nowIso,
          }
        : inv
    );
    ws.transactions = ws.transactions.map((t) =>
      t.id === newTxId
        ? {
            ...t,
            invoiceId: updatedInvoice.id,
            invoiceNumber: updatedInvoice.invoiceNumber,
            invoiceStatus: updatedInvoice.settlementStatus,
            paidAt: updatedInvoice.settlementStatus === 'LUNAS' ? nextPaidAt || undefined : t.paidAt,
            updatedAt: nowIso,
          }
        : t
    );
    ws.tenant = { ...ws.tenant, lastMasterSyncAt: nowIso, updatedAt: nowIso };
    writeLocalStore(store);
    return nowIso;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'invoices', updatedInvoice.id), {
      dateFrom: updatedInvoice.dateFrom,
      dateTo: updatedInvoice.dateTo,
      transactionIds: mergedTxIds,
      sourceTransactionIds: mergedTxIds,
      penjualIds: updatedInvoice.penjualIds,
      sellerNames: updatedInvoice.sellerNames,
      items: updatedInvoice.items,
      totalAmount: updatedInvoice.totalAmount,
      paidAmount: updatedInvoice.paidAmount,
      remainingAmount: updatedInvoice.remainingAmount,
      settlementStatus: updatedInvoice.settlementStatus,
      paymentStatus: updatedInvoice.paymentStatus,
      paidAt: nextPaidAt,
      updatedAt: serverTimestamp(),
    });
    const txPatch: Record<string, unknown> = {
      invoiceId: updatedInvoice.id,
      invoiceNumber: updatedInvoice.invoiceNumber,
      invoiceStatus: updatedInvoice.settlementStatus,
      updatedAt: serverTimestamp(),
    };
    if (updatedInvoice.settlementStatus === 'LUNAS' && nextPaidAt) {
      txPatch.paidAt = nextPaidAt;
    }
    batch.update(doc(db, 'tenants', tenantId, 'transactions', newTxId), txPatch);
    await batch.commit();
    void touchTenantMasterSync(tenantId);
    return nowIso;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `tenants/${tenantId}/invoices/${updatedInvoice.id}`
    );
    return nowIso;
  }
}

export async function recordConsolidatedInvoicePayment(
  tenantId: string,
  invoice: ConsolidatedInvoice,
  updatedTransactions: Array<{
    id: string;
    paidAmount: number;
    paymentStatus: Transaction['paymentStatus'];
    paymentStatusId?: string;
    status?: string;
    paymentMethod: Transaction['paymentMethod'];
    paymentMethodId?: string;
    invoiceStatus?: InvoiceSettlementStatus;
    paidAt?: string;
  }>,
  auditEntry?: AuditLogEntry
): Promise<string> {
  const nowIso = new Date().toISOString();
  const isSettled = invoice.settlementStatus === 'LUNAS' || (invoice.totalAmount > 0 && invoice.remainingAmount <= 0);
  const nextPaidAt = isSettled ? invoice.paidAt || nowIso : '';
  const canonicalInvoicePaymentStatus = isSettled ? 'LUNAS' : invoice.paymentStatus;

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.invoices = (ws.invoices || []).map((inv) =>
      inv.id === invoice.id
        ? {
            ...invoice,
            paymentStatus: canonicalInvoicePaymentStatus,
            paidAmount: isSettled ? invoice.totalAmount : invoice.paidAmount,
            remainingAmount: isSettled ? 0 : invoice.remainingAmount,
            paidAt: nextPaidAt || undefined,
            updatedAt: nowIso,
          }
        : inv
    );
    const txUpdateMap = new Map(updatedTransactions.map((u) => [u.id, u]));
    ws.transactions = ws.transactions.map((t) => {
      const upd = txUpdateMap.get(t.id);
      if (!upd) return t;
      const txSettled = isSettled || (t.total > 0 && upd.paidAmount >= t.total);
      return {
        ...t,
        paidAmount: upd.paidAmount,
        paymentStatus: txSettled ? 'LUNAS' : upd.paymentStatus,
        status: txSettled ? 'LUNAS' : upd.status || (upd.paidAmount > 0 ? 'SEBAGIAN' : 'BELUM_LUNAS'),
        paymentStatusId: upd.paymentStatusId || t.paymentStatusId,
        paymentMethod: upd.paymentMethod,
        paymentMethodId: upd.paymentMethodId || t.paymentMethodId,
        invoiceStatus: upd.invoiceStatus || invoice.settlementStatus,
        paidAt: upd.paidAt !== undefined ? upd.paidAt || undefined : nextPaidAt || undefined,
        updatedAt: nowIso,
      };
    });
    if (auditEntry) {
      ws.auditLogs = [{ ...auditEntry, timestamp: nowIso }, ...(ws.auditLogs || [])].slice(0, 300);
    }
    ws.tenant = { ...ws.tenant, lastMasterSyncAt: nowIso, updatedAt: nowIso };
    writeLocalStore(store);
    return nowIso;
  }

  try {
    const result = await syncInvoiceStatusSafely({
      tenantId,
      invoiceId: invoice.id,
      newPaidAmount: isSettled ? invoice.totalAmount : invoice.paidAmount,
      actorName: auditEntry?.actorName || 'Admin',
      actorUid: auditEntry?.actorUid,
      actorRole: auditEntry?.actorRole,
      invoiceSnapshot: invoice,
      updatedTransactions,
      auditEntry,
    });
    return result.syncedAt;
  } catch (error) {
    console.error('[dataService] recordConsolidatedInvoicePayment failed:', error);
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}/invoices/${invoice.id}`);
    return nowIso;
  }
}

export async function syncParentInvoiceFromTransaction(
  tenantId: string,
  invoice: ConsolidatedInvoice
): Promise<string> {
  const nowIso = new Date().toISOString();
  const nextPaidAt = invoice.settlementStatus === 'LUNAS' ? invoice.paidAt || nowIso : '';

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.invoices = (ws.invoices || []).map((inv) =>
      inv.id === invoice.id
        ? { ...invoice, paidAt: nextPaidAt || undefined, updatedAt: nowIso }
        : inv
    );
    ws.tenant = { ...ws.tenant, lastMasterSyncAt: nowIso, updatedAt: nowIso };
    writeLocalStore(store);
    return nowIso;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'tenants', tenantId, 'invoices', invoice.id), {
      settlementStatus: invoice.settlementStatus,
      totalAmount: invoice.totalAmount,
      paidAmount: invoice.paidAmount,
      remainingAmount: invoice.remainingAmount,
      paymentStatus: invoice.paymentStatus,
      paidAt: nextPaidAt,
      items: invoice.items,
      penjualIds: invoice.penjualIds,
      sellerNames: invoice.sellerNames,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    void touchTenantMasterSync(tenantId);
    return nowIso;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}/invoices/${invoice.id}`);
    return nowIso;
  }
}

export async function deleteConsolidatedInvoice(
  tenantId: string,
  invoiceId: string,
  linkedTxIds: string[]
): Promise<string> {
  const nowIso = new Date().toISOString();
  const uniqueTxIds = Array.from(new Set(linkedTxIds.filter(Boolean)));
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.invoices = (ws.invoices || []).filter((inv) => inv.id !== invoiceId);
    const idSet = new Set(uniqueTxIds);
    ws.transactions = ws.transactions.map((t) =>
      idSet.has(t.id) || t.invoiceId === invoiceId
        ? { ...t, invoiceId: '', invoiceNumber: '', invoiceStatus: undefined, updatedAt: nowIso }
        : t
    );
    ws.tenant = { ...ws.tenant, lastMasterSyncAt: nowIso, updatedAt: nowIso };
    writeLocalStore(store);
    return nowIso;
  }

  try {
    return await deleteInvoiceAndReleaseSafely({
      tenantId,
      invoiceId,
      linkedTxIds: uniqueTxIds,
    });
  } catch (error) {
    console.error('[dataService] deleteConsolidatedInvoice failed:', error);
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/invoices/${invoiceId}`);
    return nowIso;
  }
}

export async function saveTenantSettings(
  tenantId: string,
  settings: TenantSettings
): Promise<string> {
  if (!isFirebaseConfigured || !db) {
    const nowIso = new Date().toISOString();
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.settings = { ...settings, updatedAt: nowIso };
    ws.tenant.lastMasterSyncAt = nowIso;
    writeLocalStore(store);
    return nowIso;
  }
  const { updatedAt: _u, ...rest } = settings;
  const cleanSettings = stripUndefined(rest as unknown as Record<string, unknown>);
  if (cleanSettings.waTemplates && typeof cleanSettings.waTemplates === 'object') {
    cleanSettings.waTemplates = stripUndefined(
      cleanSettings.waTemplates as Record<string, unknown>
    );
  }
  try {
    await setDoc(doc(db, 'tenants', tenantId, 'settings', 'default'), {
      ...cleanSettings,
      updatedAt: serverTimestamp(),
    });
    return await touchTenantMasterSync(tenantId);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/settings/default`);
  }
}

// ============================================================================
// RECEIPTS (KWITANSI) & PROFIT SHARING SNAPSHOTS — ATOMIC WRITEBATCH (v3.0)
// ============================================================================

export interface ReceiptInvoiceTxPatch {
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

export async function issueReceiptAndSyncInvoice(
  tenantId: string,
  receipt: Receipt,
  updatedInvoice: ConsolidatedInvoice,
  updatedTransactions: ReceiptInvoiceTxPatch[],
  auditEntry?: AuditLogEntry
): Promise<string> {
  if (receipt.attachmentUrl && /^data:/i.test(receipt.attachmentUrl.trim())) {
    throw new Error('Lampiran base64 tidak diizinkan. Gunakan link Google Drive.');
  }
  const nowIso = new Date().toISOString();
  const isSettled =
    updatedInvoice.settlementStatus === 'LUNAS' ||
    (updatedInvoice.totalAmount > 0 && updatedInvoice.remainingAmount <= 0);
  const nextPaidAt = isSettled ? updatedInvoice.paidAt || nowIso : '';
  const canonicalInvoicePaymentStatus = isSettled ? 'LUNAS' : updatedInvoice.paymentStatus;

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.receipts = [
      { ...receipt, createdAt: nowIso, updatedAt: nowIso },
      ...(ws.receipts || []).filter((r) => r.id !== receipt.id),
    ];
    ws.invoices = (ws.invoices || []).map((inv) =>
      inv.id === updatedInvoice.id
        ? {
            ...updatedInvoice,
            settlementStatus: isSettled ? 'LUNAS' : updatedInvoice.settlementStatus,
            paymentStatus: canonicalInvoicePaymentStatus,
            paidAmount: isSettled ? updatedInvoice.totalAmount : updatedInvoice.paidAmount,
            remainingAmount: isSettled ? 0 : updatedInvoice.remainingAmount,
            paidAt: nextPaidAt || undefined,
            updatedAt: nowIso,
          }
        : inv
    );
    const txMap = new Map(updatedTransactions.map((u) => [u.id, u]));
    ws.transactions = ws.transactions.map((t) => {
      const upd = txMap.get(t.id);
      if (!upd) return t;
      const txSettled = isSettled || (t.total > 0 && upd.paidAmount >= t.total);
      return {
        ...t,
        paidAmount: upd.paidAmount,
        paymentStatus: txSettled ? 'LUNAS' : upd.paymentStatus,
        status: txSettled ? 'LUNAS' : upd.status || (upd.paidAmount > 0 ? 'SEBAGIAN' : 'BELUM_LUNAS'),
        paymentStatusId: upd.paymentStatusId || t.paymentStatusId,
        paymentMethod: upd.paymentMethod,
        paymentMethodId: upd.paymentMethodId || t.paymentMethodId,
        invoiceStatus: upd.invoiceStatus || updatedInvoice.settlementStatus,
        paidAt: upd.paidAt !== undefined ? upd.paidAt || undefined : nextPaidAt || undefined,
        updatedAt: nowIso,
      };
    });
    if (auditEntry) {
      ws.auditLogs = [{ ...auditEntry, timestamp: nowIso }, ...(ws.auditLogs || [])].slice(0, 300);
    }
    ws.tenant = { ...ws.tenant, lastMasterSyncAt: nowIso, updatedAt: nowIso };
    writeLocalStore(store);
    return nowIso;
  }

  try {
    const result = await issueReceiptAndSyncSafely({
      tenantId,
      invoiceId: updatedInvoice.id,
      amountPaid: receipt.amountPaid,
      paymentDate: receipt.paymentDate,
      paymentMethodId: receipt.paymentMethodId || '',
      paymentMethodName: receipt.paymentMethodName || updatedInvoice.paymentMethod,
      description: receipt.description,
      attachmentUrl: receipt.attachmentUrl,
      actorName: auditEntry?.actorName || 'Admin',
      actorUid: auditEntry?.actorUid || receipt.createdBy,
      actorRole: auditEntry?.actorRole,
      receipt,
      updatedInvoice,
      updatedTransactions,
      auditEntry,
    });
    return result.syncedAt;
  } catch (error) {
    console.error('[dataService] issueReceiptAndSyncInvoice failed:', error);
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/receipts/${receipt.id}`);
    return nowIso;
  }
}

export async function deleteReceiptAndRollbackInvoice(
  tenantId: string,
  receiptId: string,
  rolledBackInvoice: ConsolidatedInvoice | null,
  rolledBackTransactions: ReceiptInvoiceTxPatch[],
  auditEntry?: AuditLogEntry
): Promise<string> {
  const nowIso = new Date().toISOString();
  const nextPaidAt =
    rolledBackInvoice && rolledBackInvoice.settlementStatus === 'LUNAS'
      ? rolledBackInvoice.paidAt || nowIso
      : '';

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.receipts = (ws.receipts || []).filter((r) => r.id !== receiptId);
    if (rolledBackInvoice) {
      ws.invoices = (ws.invoices || []).map((inv) =>
        inv.id === rolledBackInvoice.id
          ? { ...rolledBackInvoice, paidAt: nextPaidAt || undefined, updatedAt: nowIso }
          : inv
      );
    }
    const txMap = new Map(rolledBackTransactions.map((u) => [u.id, u]));
    ws.transactions = ws.transactions.map((t) => {
      const upd = txMap.get(t.id);
      if (!upd) return t;
      return {
        ...t,
        paidAmount: upd.paidAmount,
        paymentStatus: upd.paymentStatus,
        paymentStatusId: upd.paymentStatusId || t.paymentStatusId,
        paymentMethod: upd.paymentMethod,
        paymentMethodId: upd.paymentMethodId || t.paymentMethodId,
        invoiceStatus: upd.invoiceStatus || rolledBackInvoice?.settlementStatus,
        paidAt: upd.paidAt !== undefined ? upd.paidAt || undefined : nextPaidAt || undefined,
        updatedAt: nowIso,
      };
    });
    if (auditEntry) {
      ws.auditLogs = [{ ...auditEntry, timestamp: nowIso }, ...(ws.auditLogs || [])].slice(0, 300);
    }
    ws.tenant = { ...ws.tenant, lastMasterSyncAt: nowIso, updatedAt: nowIso };
    writeLocalStore(store);
    return nowIso;
  }

  try {
    return await deleteReceiptAndRollbackSafely({
      tenantId,
      receiptId,
      rolledBackInvoice,
      rolledBackTransactions,
      auditEntry,
    });
  } catch (error) {
    console.error('[dataService] deleteReceiptAndRollbackInvoice failed:', error);
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/receipts/${receiptId}`);
    return nowIso;
  }
}

function buildProfitSharingSnapshotPayload(snapshot: ProfitSharingSnapshot) {
  const safeSig = (snapshot.signatureSvgPath || '').slice(0, 8000);
  const safeInvSig = (snapshot.investorSignatureSvgPath || '').slice(0, 8000);
  if (/^data:/i.test(safeSig) || /^data:/i.test(safeInvSig)) {
    throw new Error('Tanda tangan harus berupa vektor SVG ringan, bukan gambar base64.');
  }
  const cleanConfig: Record<string, unknown> = {
    deductOpex: Boolean(snapshot.config.deductOpex),
    deductBaglogReserve: Boolean(snapshot.config.deductBaglogReserve),
    baglogReserveMode: snapshot.config.baglogReserveMode === 'per_baglog' ? 'per_baglog' : 'percent',
    baglogReservePercent: Number(snapshot.config.baglogReservePercent || 0),
    baglogReservePerBaglog: Number(snapshot.config.baglogReservePerBaglog || 0),
    deductCapexDepreciation: Boolean(snapshot.config.deductCapexDepreciation),
    deductZakat: Boolean(snapshot.config.deductZakat),
    zakatRate: Number(snapshot.config.zakatRate || 0),
    zakatTiming: snapshot.config.zakatTiming === 'after_split' ? 'after_split' : 'before_split',
    includePrincipalReturn: Boolean(snapshot.config.includePrincipalReturn),
    principalReturnAmount: Math.max(0, preserveNumericPrecision(snapshot.config.principalReturnAmount || 0, 3)),
    investorShareRate: Number(snapshot.config.investorShareRate || 50),
    managerShareRate: Number(snapshot.config.managerShareRate || 50),
  };
  if (snapshot.config.baglogReserveCountOverride !== undefined) {
    cleanConfig.baglogReserveCountOverride = Math.max(0, Math.round(snapshot.config.baglogReserveCountOverride));
  }
  return {
    periodLabel: snapshot.periodLabel.slice(0, 120),
    cycleId: snapshot.cycleId.slice(0, 64),
    dateFrom: snapshot.dateFrom.slice(0, 10),
    dateTo: snapshot.dateTo.slice(0, 10),
    investorId: snapshot.investorId.slice(0, 128),
    investorCode: snapshot.investorCode.slice(0, 64),
    investorName: snapshot.investorName.slice(0, 160),
    investorPhone: (snapshot.investorPhone || '').slice(0, 30),
    ownershipPct: Number(snapshot.ownershipPct || 0),
    baglogCount: Math.max(0, Math.round(snapshot.baglogCount || 0)),
    status: snapshot.status,
    config: cleanConfig,
    totalRevenue: Math.max(0, preserveNumericPrecision(snapshot.totalRevenue || 0, 3)),
    opexAmount: Math.max(0, preserveNumericPrecision(snapshot.opexAmount || 0, 3)),
    baglogReserveAmount: Math.max(0, preserveNumericPrecision(snapshot.baglogReserveAmount || 0, 3)),
    capexDepreciationAmount: Math.max(0, preserveNumericPrecision(snapshot.capexDepreciationAmount || 0, 3)),
    zakatBeforeAmount: Math.max(0, preserveNumericPrecision(snapshot.zakatBeforeAmount || 0, 3)),
    netDistributable: Math.max(0, preserveNumericPrecision(snapshot.netDistributable || 0, 3)),
    investorGrossShare: Math.max(0, preserveNumericPrecision(snapshot.investorGrossShare || 0, 3)),
    zakatAfterAmount: Math.max(0, preserveNumericPrecision(snapshot.zakatAfterAmount || 0, 3)),
    principalReturnAmount: Math.max(0, preserveNumericPrecision(snapshot.principalReturnAmount || 0, 3)),
    netPayableToInvestor: Math.max(0, preserveNumericPrecision(snapshot.netPayableToInvestor || 0, 3)),
    managerShareAmount: Math.max(0, preserveNumericPrecision(snapshot.managerShareAmount || 0, 3)),
    pmdTransactionId: (snapshot.pmdTransactionId || '').slice(0, 128),
    pmdTxNumber: (snapshot.pmdTxNumber || '').slice(0, 64),
    paidAt: (snapshot.paidAt || '').slice(0, 64),
    notes: (snapshot.notes || '').slice(0, 500),
    signatureSvgPath: safeSig,
    signerName: (snapshot.signerName || '').slice(0, 120),
    signedAt: (snapshot.signedAt || '').slice(0, 64),
    investorConfirmedAt: (snapshot.investorConfirmedAt || '').slice(0, 64),
    investorSignatureSvgPath: safeInvSig,
    createdBy: snapshot.createdBy,
  };
}

export async function saveProfitSharingSnapshot(
  tenantId: string,
  snapshot: ProfitSharingSnapshot,
  isNew: boolean
): Promise<string> {
  const nowIso = new Date().toISOString();
  const payload = buildProfitSharingSnapshotPayload(snapshot);

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const nextDoc: ProfitSharingSnapshot = {
      ...snapshot,
      createdAt: isNew ? nowIso : snapshot.createdAt || nowIso,
      updatedAt: nowIso,
    };
    ws.profitSharingSnapshots = [
      nextDoc,
      ...(ws.profitSharingSnapshots || []).filter((s) => s.id !== snapshot.id),
    ];
    writeLocalStore(store);
    return nowIso;
  }

  try {
    const ref = doc(db, 'tenants', tenantId, 'profitSharingSnapshots', snapshot.id);
    if (isNew) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const { createdBy: _cb, ...updatable } = payload;
      await updateDoc(ref, {
        ...updatable,
        updatedAt: serverTimestamp(),
      });
    }
    return nowIso;
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/profitSharingSnapshots/${snapshot.id}`
    );
    return nowIso;
  }
}

export async function deleteProfitSharingSnapshot(
  tenantId: string,
  snapshotId: string
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.profitSharingSnapshots = (ws.profitSharingSnapshots || []).filter((s) => s.id !== snapshotId);
    writeLocalStore(store);
    return;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'profitSharingSnapshots', snapshotId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `tenants/${tenantId}/profitSharingSnapshots/${snapshotId}`
    );
  }
}

/**
 * Atomic writeBatch: Ubah status Profit Sharing Snapshot -> SUDAH_DIBAYAR
 * sekaligus otomatis buat 1 transaksi pengeluaran kode PMD di koleksi transactions + Audit Trail.
 */
export async function markProfitSharingPaidWithPmd(
  tenantId: string,
  snapshot: ProfitSharingSnapshot,
  pmdTx: Transaction,
  auditEntry?: AuditLogEntry
): Promise<string> {
  const nowIso = new Date().toISOString();
  const updatedSnapshot: ProfitSharingSnapshot = {
    ...snapshot,
    status: 'SUDAH_DIBAYAR',
    pmdTransactionId: pmdTx.id,
    pmdTxNumber: pmdTx.txNumber,
    paidAt: nowIso,
    updatedAt: nowIso,
  };
  const snapshotPayload = buildProfitSharingSnapshotPayload(updatedSnapshot);

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.profitSharingSnapshots = (ws.profitSharingSnapshots || []).map((s) =>
      s.id === snapshot.id ? updatedSnapshot : s
    );
    ws.transactions = [
      { ...pmdTx, createdAt: nowIso, updatedAt: nowIso },
      ...ws.transactions.filter((t) => t.id !== pmdTx.id),
    ];
    if (auditEntry) {
      ws.auditLogs = [{ ...auditEntry, timestamp: nowIso }, ...(ws.auditLogs || [])].slice(0, 300);
    }
    ws.tenant = { ...ws.tenant, lastMasterSyncAt: nowIso, updatedAt: nowIso };
    writeLocalStore(store);
    return nowIso;
  }

  try {
    const batch = writeBatch(db);
    const { createdBy: _cb, ...updatableSnapshot } = snapshotPayload;
    batch.update(doc(db, 'tenants', tenantId, 'profitSharingSnapshots', snapshot.id), {
      ...updatableSnapshot,
      updatedAt: serverTimestamp(),
    });

    const { id: _txId, createdAt: _txC, updatedAt: _txU, ...txRest } = pmdTx;
    batch.set(doc(db, 'tenants', tenantId, 'transactions', pmdTx.id), {
      ...stripUndefined(txRest as unknown as Record<string, unknown>),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (auditEntry) {
      batch.set(doc(db, 'tenants', tenantId, 'auditLogs', auditEntry.id), {
        timestamp: serverTimestamp(),
        actorUid: auditEntry.actorUid,
        actorName: auditEntry.actorName,
        actorRole: auditEntry.actorRole,
        action: auditEntry.action,
        entityType: auditEntry.entityType,
        entityLabel: auditEntry.entityLabel,
        summary: auditEntry.summary,
      });
    }

    batch.update(doc(db, 'tenants', tenantId), {
      lastMasterSyncAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return nowIso;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `tenants/${tenantId}/profitSharingSnapshots/${snapshot.id}`
    );
    return nowIso;
  }
}

export async function saveInvestorConfirmationOnSnapshot(
  tenantId: string,
  snapshotId: string,
  patch: { investorSignatureSvgPath: string; investorConfirmedAt: string }
): Promise<string> {
  const safePath = (patch.investorSignatureSvgPath || '').slice(0, 8000);
  if (/^data:/i.test(safePath)) {
    throw new Error('Tanda tangan harus berupa path SVG ringan.');
  }
  const nowIso = new Date().toISOString();

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.profitSharingSnapshots = (ws.profitSharingSnapshots || []).map((s) =>
      s.id === snapshotId
        ? {
            ...s,
            investorSignatureSvgPath: safePath,
            investorConfirmedAt: patch.investorConfirmedAt || nowIso,
            updatedAt: nowIso,
          }
        : s
    );
    writeLocalStore(store);
    return nowIso;
  }

  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'profitSharingSnapshots', snapshotId), {
      investorSignatureSvgPath: safePath,
      investorConfirmedAt: (patch.investorConfirmedAt || nowIso).slice(0, 64),
      updatedAt: serverTimestamp(),
    });
    return nowIso;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `tenants/${tenantId}/profitSharingSnapshots/${snapshotId}`
    );
    return nowIso;
  }
}

export async function saveInvoiceTemplate(
  tenantId: string,
  template: InvoiceTemplateSettings,
  userUid: string
): Promise<string> {
  const sanitized = mergeInvoiceTemplate(template);
  const { updatedAt: _u, updatedBy: _ub, ...payload } = sanitized;
  if (!isFirebaseConfigured || !db) {
    const nowIso = new Date().toISOString();
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.invoiceTemplate = { ...payload, updatedAt: nowIso, updatedBy: userUid || 'system' };
    ws.tenant.lastMasterSyncAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(
      tenantId,
      nowIso,
      ws.masterItems,
      ws.units,
      ws.sellers,
      ws.invoiceTemplate,
      ws.documentTemplate
    );
    return nowIso;
  }
  try {
    await setDoc(doc(db, 'tenants', tenantId, 'settings', 'invoiceTemplate'), {
      ...payload,
      updatedBy: userUid || 'system',
      updatedAt: serverTimestamp(),
    });
    return await touchTenantMasterSync(tenantId);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `tenants/${tenantId}/settings/invoiceTemplate`
    );
  }
}

export async function saveDocumentTemplate(
  tenantId: string,
  template: DocumentTemplateSettings,
  userUid: string
): Promise<string> {
  if (isBase64DataUrl(template.logoUrl)) {
    throw new Error(
      'Logo base64 tidak diizinkan demi hemat kuota Firestore Spark. Gunakan logo default (/logo.png) atau URL publik / Google Drive.'
    );
  }
  const sanitized = mergeDocumentTemplate(template);
  const { updatedAt: _u, updatedBy: _ub, ...payload } = sanitized;
  if (!isFirebaseConfigured || !db) {
    const nowIso = new Date().toISOString();
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.documentTemplate = { ...payload, updatedAt: nowIso, updatedBy: userUid || 'system' };
    ws.tenant.lastMasterSyncAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(
      tenantId,
      nowIso,
      ws.masterItems,
      ws.units,
      ws.sellers,
      ws.invoiceTemplate,
      ws.documentTemplate
    );
    return nowIso;
  }
  try {
    await setDoc(doc(db, 'tenants', tenantId, 'settings', 'documentTemplate'), {
      ...payload,
      websiteOrSocial: payload.websiteOrSocial || '',
      updatedBy: userUid || 'system',
      updatedAt: serverTimestamp(),
    });
    return await touchTenantMasterSync(tenantId);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `tenants/${tenantId}/settings/documentTemplate`
    );
  }
}

const BILLING_QRIS_STORAGE_KEY = 'famohub_platform_billing_qris_v1';

/**
 * Menyimpan konfigurasi QRIS Statis Workspace Kumbung (hanya teks EMVCo, tanpa upload gambar/base64)
 * ke tenants/{tenantId}/settings/payment_qris.
 */
export async function saveWorkspacePaymentQris(
  tenantId: string,
  config: QrisPaymentConfig,
  userUid: string
): Promise<string> {
  if (/^data:/i.test((config.rawQrisString || '').trim())) {
    throw new Error('Gambar base64 tidak diizinkan. Simpan hanya teks EMVCo QRIS.');
  }
  const sanitized = sanitizeQrisConfig(config);
  if (sanitized.rawQrisString) {
    const check = validateQrisPayload(sanitized.rawQrisString);
    if (!check.valid) {
      throw new Error(check.reason || 'Format string EMVCo QRIS tidak valid.');
    }
  } else if (sanitized.isActive) {
    throw new Error('Upload atau tempel string QRIS terlebih dahulu sebelum mengaktifkan QRIS.');
  }

  const nowIso = new Date().toISOString();
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.paymentQris = {
      ...sanitized,
      merchantCity: sanitized.merchantCity || '',
      updatedAt: nowIso,
      updatedBy: userUid || 'system',
    };
    ws.tenant.lastMasterSyncAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(
      tenantId,
      nowIso,
      ws.masterItems,
      ws.units,
      ws.sellers,
      ws.invoiceTemplate,
      ws.documentTemplate,
      ws.paymentQris
    );
    return nowIso;
  }

  try {
    await setDoc(doc(db, 'tenants', tenantId, 'settings', 'payment_qris'), {
      rawQrisString: sanitized.rawQrisString,
      merchantName: sanitized.merchantName || 'FARM MERCHANT',
      merchantCity: sanitized.merchantCity || '',
      whatsappNumber: sanitized.whatsappNumber,
      bankLabel: sanitized.bankLabel || "Bank Mandiri (Livin' Merchant)",
      isActive: sanitized.isActive,
      updatedBy: userUid || 'system',
      updatedAt: serverTimestamp(),
    });
    return await touchTenantMasterSync(tenantId);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `tenants/${tenantId}/settings/payment_qris`
    );
  }
}

/**
 * Menyimpan pengaturan Presisi Desimal & Pembulatan Angka ke tenants/{tenantId}/settings/numberFormat
 * dan memperbarui cache localStorage serta state aktif client-side secara instan.
 */
export async function saveNumberFormatSettings(
  tenantId: string,
  settings: NumberFormatSettings,
  userUid: string
): Promise<string> {
  const sanitized = sanitizeNumberFormatSettings(settings);
  const nowIso = new Date().toISOString();
  const stamped: NumberFormatSettings = {
    ...sanitized,
    updatedAt: nowIso,
    updatedBy: userUid || 'system',
  };

  setActiveNumberFormat(stamped, tenantId);
  writeCachedNumberFormat(tenantId, stamped);

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.numberFormat = stamped;
    ws.tenant.lastMasterSyncAt = nowIso;
    writeLocalStore(store);
    writeMasterCache(
      tenantId,
      nowIso,
      ws.masterItems,
      ws.units,
      ws.sellers,
      ws.invoiceTemplate,
      ws.documentTemplate,
      ws.paymentQris,
      stamped
    );
    return nowIso;
  }

  try {
    await setDoc(doc(db, 'tenants', tenantId, 'settings', 'numberFormat'), {
      currencyDecimals: sanitized.currencyDecimals,
      quantityDecimals: sanitized.quantityDecimals,
      percentDecimals: sanitized.percentDecimals,
      roundingMode: sanitized.roundingMode,
      updatedBy: userUid || 'system',
      updatedAt: serverTimestamp(),
    });
    return await touchTenantMasterSync(tenantId);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `tenants/${tenantId}/settings/numberFormat`
    );
  }
}

function readLocalBillingQris(): QrisPaymentConfig {
  try {
    const raw = localStorage.getItem(BILLING_QRIS_STORAGE_KEY);
    if (!raw) return sanitizeQrisConfig(null, 'FARMO HUB');
    return sanitizeQrisConfig(JSON.parse(raw) as Partial<QrisPaymentConfig>, 'FARMO HUB');
  } catch {
    return sanitizeQrisConfig(null, 'FARMO HUB');
  }
}

function writeLocalBillingQris(cfg: QrisPaymentConfig): void {
  try {
    localStorage.setItem(BILLING_QRIS_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Memuat konfigurasi QRIS Tagihan Mitra (Control Mitra) dari platform_config/billing_qris.
 * Terpisah 100% dari QRIS Workspace Kumbung.
 */
export async function loadPlatformBillingQris(): Promise<QrisPaymentConfig> {
  if (!isFirebaseConfigured || !db) {
    return readLocalBillingQris();
  }
  try {
    const snap = await getDoc(doc(db, 'platform_config', 'billing_qris'));
    if (!snap.exists()) {
      return sanitizeQrisConfig(null, 'FARMO HUB');
    }
    const raw = snap.data() as Record<string, unknown>;
    const cfg = sanitizeQrisConfig(
      {
        ...raw,
        updatedAt: isoFromField(raw.updatedAt),
      } as Partial<QrisPaymentConfig>,
      'FARMO HUB'
    );
    writeLocalBillingQris(cfg);
    return cfg;
  } catch {
    return readLocalBillingQris();
  }
}

/**
 * Menyimpan konfigurasi QRIS Tagihan Mitra (eksklusif Super Admin / Founder)
 * ke platform_config/billing_qris (hanya string EMVCo teks, tanpa gambar/base64).
 */
export async function savePlatformBillingQris(
  config: QrisPaymentConfig,
  userUid: string
): Promise<QrisPaymentConfig> {
  if (/^data:/i.test((config.rawQrisString || '').trim())) {
    throw new Error('Gambar base64 tidak diizinkan. Simpan hanya teks EMVCo QRIS.');
  }
  const sanitized = sanitizeQrisConfig(config, 'FARMO HUB');
  if (sanitized.rawQrisString) {
    const check = validateQrisPayload(sanitized.rawQrisString);
    if (!check.valid) {
      throw new Error(check.reason || 'Format string EMVCo QRIS tidak valid.');
    }
  } else if (sanitized.isActive) {
    throw new Error('Upload atau tempel string QRIS terlebih dahulu sebelum mengaktifkan QRIS.');
  }

  const nowIso = new Date().toISOString();
  const next: QrisPaymentConfig = {
    ...sanitized,
    merchantName: sanitized.merchantName || 'FARMO HUB',
    merchantCity: sanitized.merchantCity || '',
    updatedBy: userUid || 'system',
    updatedAt: nowIso,
  };

  if (!isFirebaseConfigured || !db) {
    writeLocalBillingQris(next);
    return next;
  }

  try {
    await setDoc(doc(db, 'platform_config', 'billing_qris'), {
      rawQrisString: next.rawQrisString,
      merchantName: next.merchantName,
      merchantCity: next.merchantCity || '',
      whatsappNumber: next.whatsappNumber,
      bankLabel: next.bankLabel || "Bank Mandiri (Livin' Merchant)",
      isActive: next.isActive,
      updatedBy: userUid || 'system',
      updatedAt: serverTimestamp(),
    });
    writeLocalBillingQris(next);
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'platform_config/billing_qris');
  }
}

export async function saveTenantMember(
  tenantId: string,
  farmName: string,
  member: TenantMember,
  isNew: boolean,
  isFounderActor = false
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const existingMember = ws.members.find((m) => m.uid === member.uid);
    const activeCount = ws.members.filter((m) => m.status === 'active').length;
    const isAddingActiveSlot =
      member.status === 'active' && (isNew || (existingMember && existingMember.status !== 'active'));
    const maxQuota = ws.tenant.maxMembers;
    if (
      !isFounderActor &&
      tenantId !== PRIMARY_TENANT_ID &&
      typeof maxQuota === 'number' &&
      maxQuota > 0 &&
      isAddingActiveSlot &&
      activeCount >= maxQuota
    ) {
      throw new Error(
        `Kuota anggota workspace Anda sudah penuh (${activeCount}/${maxQuota}). Hubungi Admin/Founder FARMO HUB via WhatsApp untuk menambah kuota.`
      );
    }

    if (isNew) ws.members = [...ws.members, member];
    else ws.members = ws.members.map((m) => (m.uid === member.uid ? member : m));
    ws.tenant = {
      ...ws.tenant,
      currentMemberCount: ws.members.filter((m) => m.status === 'active').length,
      updatedAt: new Date().toISOString(),
    };
    store.userWorkspaces[member.uid] = {
      uid: member.uid,
      email: member.email,
      tenantId,
      farmName,
      role: member.role,
      investorId: member.investorId,
      status: member.status === 'active' ? 'active' : 'suspended',
      updatedAt: new Date().toISOString(),
    };
    writeLocalStore(store);
    return;
  }

  try {
    const [tenantSnap, membersSnap] = await Promise.all([
      getDoc(doc(db, 'tenants', tenantId)),
      getDocs(query(collection(db, 'tenants', tenantId, 'members'), limit(500))),
    ]);
    const tenantData = tenantSnap.exists()
      ? mapTenantDoc(tenantId, tenantSnap.data() as Record<string, unknown>)
      : null;
    const existingDoc = membersSnap.docs.find((d) => d.id === member.uid);
    const prevWasActive = existingDoc ? existingDoc.data().status === 'active' : false;
    const currentActiveCount = membersSnap.docs.filter((d) => d.data().status === 'active').length;
    const isAddingActiveSlot = member.status === 'active' && (isNew || !prevWasActive);

    const callerIsFounder =
      isFounderActor || isFounderUser(auth?.currentUser) || tenantId === PRIMARY_TENANT_ID;
    const maxQuota = tenantData?.maxMembers;
    if (
      !callerIsFounder &&
      typeof maxQuota === 'number' &&
      maxQuota > 0 &&
      isAddingActiveSlot &&
      currentActiveCount >= maxQuota
    ) {
      throw new Error(
        `Kuota anggota workspace Anda sudah penuh (${currentActiveCount}/${maxQuota}). Hubungi Admin/Founder FARMO HUB via WhatsApp untuk menambah kuota.`
      );
    }

    const nextActiveCount = Math.max(
      0,
      currentActiveCount + (member.status === 'active' ? 1 : 0) - (prevWasActive ? 1 : 0)
    );

    const batch = writeBatch(db);
    const memberRef = doc(db, 'tenants', tenantId, 'members', member.uid);
    if (isNew) {
      batch.set(memberRef, {
        uid: member.uid,
        email: member.email,
        displayName: member.displayName,
        role: member.role,
        investorId: member.investorId,
        status: member.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(memberRef, {
        displayName: member.displayName,
        role: member.role,
        investorId: member.investorId,
        status: member.status,
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'userWorkspaces', member.uid), {
      uid: member.uid,
      email: member.email,
      tenantId,
      farmName,
      role: member.role,
      investorId: member.investorId,
      status: member.status === 'active' ? 'active' : 'suspended',
      updatedAt: serverTimestamp(),
    });
    if (tenantSnap.exists()) {
      batch.update(doc(db, 'tenants', tenantId), {
        currentMemberCount: nextActiveCount,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message.includes('Kuota anggota workspace')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/members/${member.uid}`);
  }
}

export async function deleteTenantMember(tenantId: string, memberUid: string): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.members = ws.members.filter((m) => m.uid !== memberUid);
    ws.tenant = {
      ...ws.tenant,
      currentMemberCount: ws.members.filter((m) => m.status === 'active').length,
      updatedAt: new Date().toISOString(),
    };
    delete store.userWorkspaces[memberUid];
    writeLocalStore(store);
    return;
  }
  try {
    const membersSnap = await getDocs(query(collection(db, 'tenants', tenantId, 'members'), limit(500)));
    const nextActiveCount = membersSnap.docs.filter(
      (d) => d.id !== memberUid && d.data().status === 'active'
    ).length;

    const batch = writeBatch(db);
    batch.delete(doc(db, 'tenants', tenantId, 'members', memberUid));
    batch.delete(doc(db, 'userWorkspaces', memberUid));
    batch.update(doc(db, 'tenants', tenantId), {
      currentMemberCount: nextActiveCount,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/members/${memberUid}`);
  }
}

export async function restoreWorkspaceJSON(
  tenantId: string,
  payload: WorkspaceData
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    store.workspaces[tenantId] = {
      ...payload,
      units: Array.isArray(payload.units) && payload.units.length > 0 ? payload.units : createDefaultUnits(),
      sellers: Array.isArray(payload.sellers) && payload.sellers.length > 0 ? payload.sellers : createDefaultSellers(),
      invoices: Array.isArray(payload.invoices) ? payload.invoices : [],
      receipts: Array.isArray(payload.receipts) ? payload.receipts : [],
      profitSharingSnapshots: Array.isArray(payload.profitSharingSnapshots)
        ? payload.profitSharingSnapshots
        : [],
      tenant: { ...payload.tenant, id: tenantId },
    };
    writeLocalStore(store);
    return;
  }

  try {
    const batch = writeBatch(db);
    const { updatedAt: _u, ...settingsRest } = payload.settings;
    batch.set(doc(db, 'tenants', tenantId, 'settings', 'default'), {
      ...settingsRest,
      updatedAt: serverTimestamp(),
    });
    for (const m of payload.masterItems.slice(0, 140)) {
      const normCode = normalizeMasterCode(m.code);
      batch.set(doc(db, 'tenants', tenantId, 'masterItems', m.id), {
        kind: m.kind,
        code: normCode,
        codeNormalized: normCode,
        name: m.name,
        active: m.active,
        meta: m.meta,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const restoreUnits = Array.isArray(payload.units) && payload.units.length > 0
      ? payload.units
      : createDefaultUnits();
    for (const u of restoreUnits.slice(0, 80)) {
      const normCode = normalizeMasterCode(u.code);
      batch.set(doc(db, 'tenants', tenantId, 'units', u.id), {
        code: normCode,
        codeNormalized: normCode,
        name: u.name,
        symbol: u.symbol,
        category: u.category || 'Lainnya',
        isActive: u.isActive !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const restoreSellers = Array.isArray(payload.sellers) && payload.sellers.length > 0
      ? payload.sellers
      : createDefaultSellers();
    for (const s of restoreSellers.slice(0, 80)) {
      const normCode = normalizeMasterCode(s.code);
      batch.set(doc(db, 'tenants', tenantId, 'sellers', s.id), {
        code: normCode,
        codeNormalized: normCode,
        name: s.name,
        phone: s.phone || '',
        roleLabel: s.roleLabel || 'Sales Lapangan',
        isActive: s.isActive !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const t of payload.transactions.slice(0, 150)) {
      const { id: _id, createdAt: _c, updatedAt: _tu, ...rest } = t;
      batch.set(doc(db, 'tenants', tenantId, 'transactions', t.id), {
        ...stripUndefined(rest as unknown as Record<string, unknown>),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/restore`);
  }
}

export type ResetWorkspaceMode = 'operational' | 'total';

export interface ResetProgressState {
  stageLabel: string;
  processed: number;
  total: number;
  percent: number;
}

export interface ResetActorInfo {
  uid: string;
  name: string;
  role: Role;
}

function formatWIBDateTime(date: Date = new Date()): string {
  try {
    const formatted = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${formatted} WIB`;
  } catch {
    return `${date.toISOString().replace('T', ' ').slice(0, 16)} WIB`;
  }
}

const OPERATIONAL_RESET_COLLECTIONS: Array<{
  key: keyof WorkspaceData;
  firestoreCol: string;
  label: string;
}> = [
  { key: 'transactions', firestoreCol: 'transactions', label: 'Transaksi Keuangan' },
  { key: 'invoices', firestoreCol: 'invoices', label: 'Invoice Gabungan' },
  { key: 'receipts', firestoreCol: 'receipts', label: 'Kwitansi Pembayaran' },
  {
    key: 'profitSharingSnapshots',
    firestoreCol: 'profitSharingSnapshots',
    label: 'Snapshot Bagi Hasil',
  },
  { key: 'productionLogs', firestoreCol: 'productionLogs', label: 'Monitor Produksi' },
  { key: 'climateLogs', firestoreCol: 'climateLogs', label: 'Monitor Suhu & RH' },
  { key: 'attendanceLogs', firestoreCol: 'attendanceLogs', label: 'Absensi & Upah' },
  { key: 'baglogBatches', firestoreCol: 'baglogBatches', label: 'Batch Baglog' },
  { key: 'contaminationLogs', firestoreCol: 'contaminationLogs', label: 'Log Kontaminasi' },
  { key: 'sopTasks', firestoreCol: 'sopTasks', label: 'SOP Checklist' },
  { key: 'preOrders', firestoreCol: 'preOrders', label: 'Pre-Order' },
  { key: 'baglogProduction', firestoreCol: 'baglogProduction', label: 'Produksi Baglog Mandiri' },
  { key: 'processedProducts', firestoreCol: 'processedProducts', label: 'Produk Olahan' },
  { key: 'inventoryItems', firestoreCol: 'inventoryItems', label: 'Inventory & Gudang' },
  { key: 'auditLogs', firestoreCol: 'auditLogs', label: 'Audit Trail' },
];

export async function resetWorkspaceData(
  tenantId: string,
  mode: ResetWorkspaceMode,
  actor: ResetActorInfo,
  onProgress?: (progress: ResetProgressState) => void
): Promise<{ deletedCount: number; reseededCount: number }> {
  const BATCH_CHUNK_SIZE = 400;
  const targets =
    mode === 'total'
      ? [
          ...OPERATIONAL_RESET_COLLECTIONS,
          { key: 'masterItems' as keyof WorkspaceData, firestoreCol: 'masterItems', label: 'Master Data' },
          { key: 'units' as keyof WorkspaceData, firestoreCol: 'units', label: 'Master Data Satuan' },
          { key: 'sellers' as keyof WorkspaceData, firestoreCol: 'sellers', label: 'Master Data Penjual' },
        ]
      : OPERATIONAL_RESET_COLLECTIONS;

  const resetTimestamp = new Date();
  const wibTime = formatWIBDateTime(resetTimestamp);
  const auditSummary = `Workspace direset (${
    mode === 'total' ? 'Reset Total + Re-seed Template Default' : 'Reset Operasional & Keuangan'
  }) oleh ${actor.name} pada ${wibTime}`;

  const freshAuditEntry: AuditLogEntry = {
    id: `aud_reset_${Date.now()}`,
    timestamp: resetTimestamp.toISOString(),
    actorUid: actor.uid,
    actorName: actor.name,
    actorRole: actor.role,
    action: 'ARCHIVE',
    entityType: 'Workspace Reset',
    entityLabel: tenantId,
    summary: auditSummary,
  };

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    if (!ws) return { deletedCount: 0, reseededCount: 0 };

    // Count total documents across target collections for real progress feedback
    const totalDocs = targets.reduce((sum, t) => {
      const arr = ws[t.key];
      return sum + (Array.isArray(arr) ? arr.length : 0);
    }, 0);
    const effectiveTotal = Math.max(1, totalDocs + (mode === 'total' ? 1 : 0));
    let processed = 0;

    for (const target of targets) {
      const arr = ws[target.key];
      const count = Array.isArray(arr) ? arr.length : 0;
      onProgress?.({
        stageLabel: `Menghapus ${target.label}...`,
        processed,
        total: effectiveTotal,
        percent: Math.min(95, Math.round((processed / effectiveTotal) * 100)),
      });
      await new Promise((r) => window.setTimeout(r, 45));
      (ws as unknown as Record<string, unknown>)[target.key] = [];
      processed += count;
    }

    // Clear accounting periods & opening cash lock while preserving members & tenant profile
    ws.settings =
      mode === 'total'
        ? {
            ...createDefaultSettings(),
            openingCashBalance: 0,
            openingCashLocked: false,
            closedPeriods: [],
            updatedAt: resetTimestamp.toISOString(),
          }
        : {
            ...ws.settings,
            openingCashBalance: 0,
            openingCashLocked: false,
            closedPeriods: [],
            updatedAt: resetTimestamp.toISOString(),
          };

    let reseededCount = 0;
    if (mode === 'total') {
      onProgress?.({
        stageLabel: 'Menanam ulang template default Master Data...',
        processed,
        total: effectiveTotal,
        percent: 94,
      });
      await new Promise((r) => window.setTimeout(r, 90));
      const templateMasters = createTemplateMasterItems();
      const defaultUnits = createDefaultUnits();
      const defaultSellers = createDefaultSellers();
      ws.masterItems = templateMasters;
      ws.units = defaultUnits;
      ws.sellers = defaultSellers;
      reseededCount = templateMasters.length + defaultUnits.length + defaultSellers.length;
    }

    // Clear session caches safely without wiping workspace store
    try {
      sessionStorage.clear();
    } catch {
      // Ignore storage access errors in restricted iframes
    }

    ws.auditLogs = [freshAuditEntry];
    writeLocalStore(store);

    onProgress?.({
      stageLabel: 'Reset workspace selesai.',
      processed: effectiveTotal,
      total: effectiveTotal,
      percent: 100,
    });

    return { deletedCount: totalDocs, reseededCount };
  }

  // Real Firebase Firestore Spark Mode — chunked writeBatch (<= 400 ops per commit)
  try {
    let deletedCount = 0;
    let reseededCount = 0;

    // 1. Pre-scan counts per collection to display accurate (processed/total) progress
    const snapsByCol: Array<{
      firestoreCol: string;
      label: string;
      refs: Array<ReturnType<typeof doc>>;
    }> = [];
    let grandTotal = 0;

    onProgress?.({
      stageLabel: 'Memindai dokumen workspace...',
      processed: 0,
      total: 1,
      percent: 4,
    });

    for (const target of targets) {
      const colRef = collection(db, 'tenants', tenantId, target.firestoreCol);
      const snap = await getDocs(colRef);
      const refs = snap.docs.map((d) => d.ref);
      snapsByCol.push({ firestoreCol: target.firestoreCol, label: target.label, refs });
      grandTotal += refs.length;
    }

    const templateMasters = mode === 'total' ? createTemplateMasterItems() : [];
    const defaultUnits = mode === 'total' ? createDefaultUnits() : [];
    const defaultSellers = mode === 'total' ? createDefaultSellers() : [];
    const totalOps = Math.max(
      1,
      grandTotal + templateMasters.length + defaultUnits.length + defaultSellers.length + 2
    );
    let processed = 0;

    // 2. Delete all collected documents in safe chunks of <= 400 ops
    for (const entry of snapsByCol) {
      for (let i = 0; i < entry.refs.length; i += BATCH_CHUNK_SIZE) {
        const chunk = entry.refs.slice(i, i + BATCH_CHUNK_SIZE);
        onProgress?.({
          stageLabel: `Menghapus ${entry.label}...`,
          processed,
          total: totalOps,
          percent: Math.min(92, Math.round((processed / totalOps) * 100)),
        });
        const batch = writeBatch(db);
        chunk.forEach((ref) => batch.delete(ref));
        await batch.commit();
        processed += chunk.length;
        deletedCount += chunk.length;
      }
    }

    // 3. Reset settings (clear Periode Akuntansi & opening cash lock, never touch members or tenant doc)
    onProgress?.({
      stageLabel: 'Mengatur ulang Periode Akuntansi...',
      processed,
      total: totalOps,
      percent: Math.min(95, Math.round((processed / totalOps) * 100)),
    });
    const settingsRef = doc(db, 'tenants', tenantId, 'settings', 'default');
    clearMasterCache(tenantId);
    if (mode === 'total') {
      const defaults = createDefaultSettings();
      await setDoc(settingsRef, {
        tempMin: defaults.tempMin,
        tempMax: defaults.tempMax,
        rhMin: defaults.rhMin,
        rhMax: defaults.rhMax,
        zakatRate: defaults.zakatRate,
        investorShareRate: defaults.investorShareRate,
        managerShareRate: defaults.managerShareRate,
        adminWa: defaults.adminWa,
        invoicePrefix: defaults.invoicePrefix,
        farmAddress: defaults.farmAddress,
        bankAccount: defaults.bankAccount,
        openingCashBalance: 0,
        openingCashLocked: false,
        includeDepreciationInProfit: false,
        depreciationMethod: 'Garis Lurus',
        closedPeriods: [],
        optionalModules: defaults.optionalModules,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(settingsRef, {
        openingCashBalance: 0,
        openingCashLocked: false,
        closedPeriods: [],
        updatedAt: serverTimestamp(),
      });
    }
    processed += 1;

    // 4. Re-seed default Master Data template when mode === 'total'
    if (mode === 'total' && templateMasters.length > 0) {
      for (let i = 0; i < templateMasters.length; i += BATCH_CHUNK_SIZE) {
        const chunk = templateMasters.slice(i, i + BATCH_CHUNK_SIZE);
        onProgress?.({
          stageLabel: 'Menanam ulang template default Master Data...',
          processed,
          total: totalOps,
          percent: Math.min(98, Math.round((processed / totalOps) * 100)),
        });
        const batch = writeBatch(db);
        for (const item of chunk) {
          const normCode = normalizeMasterCode(item.code);
          const itemRef = doc(db, 'tenants', tenantId, 'masterItems', item.id);
          batch.set(itemRef, {
            kind: item.kind,
            code: normCode,
            codeNormalized: normCode,
            name: item.name,
            active: item.active,
            meta: item.meta,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        processed += chunk.length;
        reseededCount += chunk.length;
      }
      if (defaultUnits.length > 0) {
        onProgress?.({
          stageLabel: 'Menanam ulang template default Satuan...',
          processed,
          total: totalOps,
          percent: Math.min(99, Math.round((processed / totalOps) * 100)),
        });
        const unitBatch = writeBatch(db);
        for (const u of defaultUnits) {
          const normCode = normalizeMasterCode(u.code);
          unitBatch.set(doc(db, 'tenants', tenantId, 'units', u.id), {
            code: normCode,
            codeNormalized: normCode,
            name: u.name,
            symbol: u.symbol,
            category: u.category || 'Lainnya',
            isActive: u.isActive,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await unitBatch.commit();
        processed += defaultUnits.length;
        reseededCount += defaultUnits.length;
      }
      if (defaultSellers.length > 0) {
        onProgress?.({
          stageLabel: 'Menanam ulang template default Penjual...',
          processed,
          total: totalOps,
          percent: Math.min(99, Math.round((processed / totalOps) * 100)),
        });
        const sellerBatch = writeBatch(db);
        for (const s of defaultSellers) {
          const normCode = normalizeMasterCode(s.code);
          sellerBatch.set(doc(db, 'tenants', tenantId, 'sellers', s.id), {
            code: normCode,
            codeNormalized: normCode,
            name: s.name,
            phone: s.phone || '',
            roleLabel: s.roleLabel || 'Sales Lapangan',
            isActive: s.isActive,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await sellerBatch.commit();
        processed += defaultSellers.length;
        reseededCount += defaultSellers.length;
      }
    }

    // 5. Clear browser caches & write 1 fresh reset audit trail record
    try {
      sessionStorage.clear();
    } catch {
      // Ignore storage access errors
    }

    await appendAuditLog(tenantId, freshAuditEntry);

    onProgress?.({
      stageLabel: 'Reset workspace selesai.',
      processed: totalOps,
      total: totalOps,
      percent: 100,
    });

    return { deletedCount, reseededCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/reset`);
  }
}

export async function resetWorkspaceTransactionalData(tenantId: string): Promise<void> {
  await resetWorkspaceData(tenantId, 'operational', {
    uid: 'system',
    name: 'Admin Workspace',
    role: 'management',
  });
}

// ============================================================================
// MASTER PROMPT v2.0: OPERATIONAL CRUD, BULK CLIMATE, AUDIT TRAIL & ANNOUNCEMENTS
// ============================================================================
type OperationalCollectionKey =
  | 'baglogBatches'
  | 'contaminationLogs'
  | 'sopTasks'
  | 'preOrders'
  | 'baglogProduction'
  | 'processedProducts'
  | 'inventoryItems';

async function saveOperationalItem<T extends { id: string }>(
  tenantId: string,
  colKey: OperationalCollectionKey,
  item: T,
  isNew: boolean
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const current = (ws[colKey] || []) as unknown as T[];
    const next = isNew
      ? [item, ...current.filter((x) => x.id !== item.id)]
      : current.map((x) => (x.id === item.id ? item : x));
    (ws as unknown as Record<string, unknown>)[colKey] = next;
    writeLocalStore(store);
    return;
  }

  const ref = doc(db, 'tenants', tenantId, colKey, item.id);
  const raw = stripUndefined({ ...(item as Record<string, unknown>) });
  delete raw.id;
  delete raw.createdAt;
  delete raw.updatedAt;
  try {
    if (isNew) {
      await setDoc(ref, { ...raw, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, { ...raw, updatedAt: serverTimestamp() }, { merge: true });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isNew ? OperationType.CREATE : OperationType.UPDATE,
      `tenants/${tenantId}/${colKey}/${item.id}`
    );
  }
}

async function deleteOperationalItem(
  tenantId: string,
  colKey: OperationalCollectionKey,
  id: string
): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const current = (ws[colKey] || []) as Array<{ id: string }>;
    (ws as unknown as Record<string, unknown>)[colKey] = current.filter((x) => x.id !== id);
    writeLocalStore(store);
    return;
  }
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, colKey, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tenants/${tenantId}/${colKey}/${id}`);
  }
}

export const saveBaglogBatch = (tenantId: string, item: BaglogBatch, isNew: boolean) =>
  saveOperationalItem(tenantId, 'baglogBatches', item, isNew);
export const deleteBaglogBatch = (tenantId: string, id: string) =>
  deleteOperationalItem(tenantId, 'baglogBatches', id);

export const saveContaminationLog = (tenantId: string, item: ContaminationLog, isNew: boolean) =>
  saveOperationalItem(tenantId, 'contaminationLogs', item, isNew);
export const deleteContaminationLog = (tenantId: string, id: string) =>
  deleteOperationalItem(tenantId, 'contaminationLogs', id);

export const saveSopTask = (tenantId: string, item: SopTask, isNew: boolean) =>
  saveOperationalItem(tenantId, 'sopTasks', item, isNew);
export const deleteSopTask = (tenantId: string, id: string) =>
  deleteOperationalItem(tenantId, 'sopTasks', id);

export const savePreOrder = (tenantId: string, item: PreOrder, isNew: boolean) =>
  saveOperationalItem(tenantId, 'preOrders', item, isNew);
export const deletePreOrder = (tenantId: string, id: string) =>
  deleteOperationalItem(tenantId, 'preOrders', id);

export const saveBaglogProduction = (
  tenantId: string,
  item: BaglogProductionBatch,
  isNew: boolean
) => saveOperationalItem(tenantId, 'baglogProduction', item, isNew);
export const deleteBaglogProduction = (tenantId: string, id: string) =>
  deleteOperationalItem(tenantId, 'baglogProduction', id);

export const saveProcessedProduct = (
  tenantId: string,
  item: ProcessedProductBatch,
  isNew: boolean
) => saveOperationalItem(tenantId, 'processedProducts', item, isNew);
export const deleteProcessedProduct = (tenantId: string, id: string) =>
  deleteOperationalItem(tenantId, 'processedProducts', id);

export const saveInventoryItem = (tenantId: string, item: InventoryItem, isNew: boolean) =>
  saveOperationalItem(tenantId, 'inventoryItems', item, isNew);
export const deleteInventoryItem = (tenantId: string, id: string) =>
  deleteOperationalItem(tenantId, 'inventoryItems', id);

export async function saveClimateLogsBulk(tenantId: string, logs: ClimateLog[]): Promise<void> {
  if (logs.length === 0) return;
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const existingIds = new Set(logs.map((l) => l.id));
    ws.climateLogs = [...logs, ...ws.climateLogs.filter((c) => !existingIds.has(c.id))];
    writeLocalStore(store);
    return;
  }
  try {
    const batch = writeBatch(db);
    logs.slice(0, 200).forEach((log) => {
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = log;
      batch.set(doc(db!, 'tenants', tenantId, 'climateLogs', log.id), {
        ...rest,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/climateLogs/bulk`);
  }
}

export async function appendAuditLog(tenantId: string, entry: AuditLogEntry): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    ws.auditLogs = [entry, ...(ws.auditLogs || [])].slice(0, 250);
    writeLocalStore(store);
    return;
  }
  try {
    const payload: Record<string, unknown> = {
      timestamp: serverTimestamp(),
      actorUid: entry.actorUid,
      actorName: entry.actorName.slice(0, 120),
      actorRole: entry.actorRole,
      action: entry.action,
      entityType: entry.entityType.slice(0, 64),
      entityLabel: entry.entityLabel.slice(0, 160),
      summary: entry.summary.slice(0, 400),
    };
    if (entry.status) payload.status = entry.status.slice(0, 40);
    if (entry.beforeSnapshot) payload.beforeSnapshot = entry.beforeSnapshot.slice(0, 1500);
    if (entry.afterSnapshot) payload.afterSnapshot = entry.afterSnapshot.slice(0, 1500);
    await setDoc(doc(db, 'tenants', tenantId, 'auditLogs', entry.id), payload);
  } catch {
    // Non-blocking audit logging so core mutations never break if audit write fails
  }
}

export async function archiveCycleRecords(
  tenantId: string,
  cycleId: string,
  purgeAfterArchive: boolean
): Promise<{ archivedTx: number; archivedProd: number; archivedClimate: number }> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const archivedTx = ws.transactions.filter((t) => t.cycleId === cycleId).length;
    const archivedProd = ws.productionLogs.filter((p) => p.cycleId === cycleId).length;
    const archivedClimate = ws.climateLogs.filter((c) => c.cycleId === cycleId).length;
    if (purgeAfterArchive) {
      ws.transactions = ws.transactions.filter((t) => t.cycleId !== cycleId);
      ws.productionLogs = ws.productionLogs.filter((p) => p.cycleId !== cycleId);
      ws.climateLogs = ws.climateLogs.filter((c) => c.cycleId !== cycleId);
      ws.attendanceLogs = ws.attendanceLogs.filter((a) => a.cycleId !== cycleId);
      writeLocalStore(store);
    }
    return { archivedTx, archivedProd, archivedClimate };
  }

  let archivedTx = 0;
  let archivedProd = 0;
  let archivedClimate = 0;
  if (purgeAfterArchive) {
    const cols = ['transactions', 'productionLogs', 'climateLogs', 'attendanceLogs'] as const;
    for (const col of cols) {
      const snap = await getDocs(
        query(collection(db, 'tenants', tenantId, col), where('cycleId', '==', cycleId), limit(400))
      );
      if (col === 'transactions') archivedTx = snap.size;
      if (col === 'productionLogs') archivedProd = snap.size;
      if (col === 'climateLogs') archivedClimate = snap.size;
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
  }
  return { archivedTx, archivedProd, archivedClimate };
}

export async function archiveCycleWithSummary(
  tenantId: string,
  summary: CycleSummary,
  options: {
    purgeRawLogs: boolean;
    currentSettings: TenantSettings;
    cycleMasterItem?: MasterItem;
  }
): Promise<{ purgedCount: number }> {
  const { purgeRawLogs, currentSettings, cycleMasterItem } = options;
  const nextArchivedIds = Array.from(
    new Set([...(currentSettings.archivedCycleIds || []), summary.cycleId])
  );
  const nextSettings: TenantSettings = {
    ...currentSettings,
    archivedCycleIds: nextArchivedIds,
  };

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    const currentSummaries = Array.isArray(ws.cycleSummaries) ? ws.cycleSummaries : [];
    ws.cycleSummaries = [
      summary,
      ...currentSummaries.filter((c) => c.id !== summary.id && c.cycleId !== summary.cycleId),
    ];
    ws.settings = { ...nextSettings, updatedAt: new Date().toISOString() };
    if (cycleMasterItem) {
      ws.masterItems = ws.masterItems.map((m) =>
        m.id === cycleMasterItem.id ? { ...m, active: false, updatedAt: new Date().toISOString() } : m
      );
    }
    let purgedCount = 0;
    if (purgeRawLogs) {
      const cycleBatchIds = new Set(
        (ws.baglogBatches || []).filter((b) => b.cycleId === summary.cycleId).map((b) => b.id)
      );
      const before =
        ws.transactions.length +
        ws.productionLogs.length +
        ws.climateLogs.length +
        ws.attendanceLogs.length +
        (ws.contaminationLogs || []).length;
      ws.transactions = ws.transactions.filter((t) => t.cycleId !== summary.cycleId);
      ws.productionLogs = ws.productionLogs.filter((p) => p.cycleId !== summary.cycleId);
      ws.climateLogs = ws.climateLogs.filter((c) => c.cycleId !== summary.cycleId);
      ws.attendanceLogs = ws.attendanceLogs.filter((a) => a.cycleId !== summary.cycleId);
      ws.contaminationLogs = (ws.contaminationLogs || []).filter(
        (c) => !cycleBatchIds.has(c.batchId)
      );
      const after =
        ws.transactions.length +
        ws.productionLogs.length +
        ws.climateLogs.length +
        ws.attendanceLogs.length +
        ws.contaminationLogs.length;
      purgedCount = Math.max(0, before - after);
    }
    writeLocalStore(store);
    return { purgedCount };
  }

  try {
    // 1. Write compact CycleSummary doc
    const summaryRef = doc(db, 'tenants', tenantId, 'cycleSummaries', summary.id);
    const { id: _id, archivedAt: _a, ...summaryPayload } = summary;
    await setDoc(summaryRef, {
      ...stripUndefined(summaryPayload as unknown as Record<string, unknown>),
      archivedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 2. Lock cycleId inside TenantSettings
    await saveTenantSettings(tenantId, nextSettings);

    // 3. Mark cycle MasterItem inactive so new forms default to active cycles
    if (cycleMasterItem) {
      await updateDoc(doc(db, 'tenants', tenantId, 'masterItems', cycleMasterItem.id), {
        active: false,
        updatedAt: serverTimestamp(),
      });
    }

    // 4. Optional chunked purge of raw cycle logs (max 400 ops/batch)
    let purgedCount = 0;
    if (purgeRawLogs) {
      const cols = [
        'transactions',
        'productionLogs',
        'climateLogs',
        'attendanceLogs',
        'profitSharingSnapshots',
      ] as const;
      for (const col of cols) {
        while (true) {
          const snap = await getDocs(
            query(
              collection(db, 'tenants', tenantId, col),
              where('cycleId', '==', summary.cycleId),
              limit(400)
            )
          );
          if (snap.empty) break;
          const batch = writeBatch(db);
          snap.docs.forEach((d) => batch.delete(d.ref));
          await batch.commit();
          purgedCount += snap.size;
          if (snap.size < 400) break;
        }
      }
    }

    return { purgedCount };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `tenants/${tenantId}/cycleSummaries/${summary.id}`
    );
  }
}

export async function loadPartnerAnnouncements(): Promise<PartnerAnnouncement[]> {
  if (!isFirebaseConfigured || !db) {
    try {
      const raw = localStorage.getItem(ANNOUNCEMENTS_STORAGE_KEY);
      if (!raw) {
        const defaults = createDefaultAnnouncements();
        localStorage.setItem(ANNOUNCEMENTS_STORAGE_KEY, JSON.stringify(defaults));
        return defaults;
      }
      return JSON.parse(raw) as PartnerAnnouncement[];
    } catch {
      return createDefaultAnnouncements();
    }
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'platform_announcements'), orderBy('createdAt', 'desc'), limit(30))
    );
    if (snap.empty) return createDefaultAnnouncements();
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        title: String(x.title || ''),
        body: String(x.body || ''),
        priority: x.priority === 'penting' ? 'penting' : 'info',
        authorName: String(x.authorName || 'Super Admin FARMO HUB'),
        createdAt: isoFromField(x.createdAt),
      };
    });
  } catch {
    return createDefaultAnnouncements();
  }
}

export async function savePartnerAnnouncement(ann: PartnerAnnouncement): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const current = await loadPartnerAnnouncements();
    const next = [ann, ...current.filter((a) => a.id !== ann.id)];
    localStorage.setItem(ANNOUNCEMENTS_STORAGE_KEY, JSON.stringify(next));
    return;
  }
  try {
    await setDoc(doc(db, 'platform_announcements', ann.id), {
      title: ann.title.trim().slice(0, 160),
      body: ann.body.trim().slice(0, 1500),
      priority: ann.priority,
      authorName: ann.authorName.trim().slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `platform_announcements/${ann.id}`);
  }
}

export async function deletePartnerAnnouncement(annId: string): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const current = await loadPartnerAnnouncements();
    localStorage.setItem(
      ANNOUNCEMENTS_STORAGE_KEY,
      JSON.stringify(current.filter((a) => a.id !== annId))
    );
    return;
  }
  try {
    await deleteDoc(doc(db, 'platform_announcements', annId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `platform_announcements/${annId}`);
  }
}

export type BulkImportCollectionName =
  | 'transactions'
  | 'masterItems'
  | 'units'
  | 'sellers'
  | 'productionLogs'
  | 'climateLogs'
  | 'attendanceLogs'
  | 'baglogBatches';

const BULK_BATCH_CHUNK_SIZE = 400;

/**
 * Safely imports validated documents in chunks of <= 400 per Firestore writeBatch,
 * reports real-time progress, and bumps tenants/{tenantId}.lastMasterSyncAt so all
 * connected views, KPIs, journals, and charts sync immediately.
 */
export async function bulkImportCollection(
  tenantId: string,
  collectionName: BulkImportCollectionName,
  items: Array<Record<string, unknown> & { id: string }>,
  onProgress?: (processed: number, total: number) => void
): Promise<{ importedCount: number; syncedAt: string }> {
  const total = items.length;
  if (total === 0) {
    return { importedCount: 0, syncedAt: new Date().toISOString() };
  }

  onProgress?.(0, total);

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId] || store.workspaces[PRIMARY_TENANT_ID];
    if (!ws) {
      throw new Error('Workspace tidak ditemukan.');
    }

    const existingList = (ws[collectionName] as unknown as Array<{ id: string }>) || [];
    const incomingIds = new Set(items.map((item) => item.id));
    const merged = [
      ...items,
      ...existingList.filter((existing) => !incomingIds.has(existing.id)),
    ];

    (ws as unknown as Record<string, unknown>)[collectionName] = merged;

    const syncedAt = new Date().toISOString();
    ws.tenant.lastMasterSyncAt = syncedAt;
    ws.tenant.updatedAt = syncedAt;
    writeLocalStore(store);
    writeMasterCache(tenantId, syncedAt, ws.masterItems, ws.units, ws.sellers);
    onProgress?.(total, total);
    return { importedCount: total, syncedAt };
  }

  try {
    let processed = 0;
    for (let i = 0; i < total; i += BULK_BATCH_CHUNK_SIZE) {
      const chunk = items.slice(i, i + BULK_BATCH_CHUNK_SIZE);
      const batch = writeBatch(db);

      for (const item of chunk) {
        const { id, createdAt: _c, updatedAt: _u, ...rest } = item;
        const cleanPayload = stripUndefined(rest);
        batch.set(doc(db, 'tenants', tenantId, collectionName, id), {
          ...cleanPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      processed += chunk.length;
      onProgress?.(processed, total);
    }

    const syncedAt = await touchTenantMasterSync(tenantId);
    return { importedCount: total, syncedAt };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/${collectionName}/bulkImport`);
    throw error;
  }
}

// ============================================================================
// FOUNDER CONTROL CENTER v2.5 — GOVERNANCE, RE-SEED, MAINTENANCE & BROADCAST
// ============================================================================
export async function listAllTenants(): Promise<Tenant[]> {
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    return Object.values(store.workspaces).map((ws) => ({
      ...ws.tenant,
      currentMemberCount: ws.members.filter((m) => m.status === 'active').length,
    }));
  }
  try {
    const q = query(collection(db, 'tenants'), limit(200));
    const snap = await getDocs(q);
    const tenants = snap.docs.map((d) => mapTenantDoc(d.id, d.data() as Record<string, unknown>));
    const enriched = await Promise.all(
      tenants.map(async (t) => {
        if (typeof t.currentMemberCount === 'number') return t;
        try {
          const countSnap = await getCountFromServer(
            query(collection(db!, 'tenants', t.id, 'members'), where('status', '==', 'active'))
          );
          return { ...t, currentMemberCount: countSnap.data().count };
        } catch {
          return { ...t, currentMemberCount: 1 };
        }
      })
    );
    return enriched;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tenants');
  }
}

export function subscribeTenantDocument(
  tenantId: string,
  onChange: (tenant: Tenant) => void
): () => void {
  if (!tenantId || !isFirebaseConfigured || !db) {
    return () => {};
  }
  return onSnapshot(
    doc(db, 'tenants', tenantId),
    (snap) => {
      if (!snap.exists()) return;
      onChange(mapTenantDoc(tenantId, snap.data() as Record<string, unknown>));
    },
    () => {
      // Non-fatal real-time listener error; initial snapshot remains active
    }
  );
}

export interface TenantGovernancePatch {
  enabledModules?: ModuleFlagKey[];
  plan?: TenantPlan;
  status?: TenantStatus;
  validUntil?: string;
  maxMembers?: number | null;
}

export async function updateTenantGovernance(
  tenantId: string,
  patch: TenantGovernancePatch,
  ownerUid?: string,
  auditActor?: { uid: string; name: string; farmName?: string }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const cleanPatch: Record<string, unknown> = {};
  if (patch.enabledModules !== undefined) {
    cleanPatch.enabledModules = Array.from(new Set(patch.enabledModules));
  }
  if (patch.plan !== undefined) {
    cleanPatch.plan = patch.plan;
  }
  if (patch.status !== undefined) {
    cleanPatch.status = patch.status;
  }
  if (patch.validUntil !== undefined) {
    cleanPatch.validUntil = patch.validUntil.trim().slice(0, 10);
  }
  if (patch.maxMembers !== undefined) {
    if (patch.maxMembers === null) {
      cleanPatch.maxMembers = null;
    } else {
      const safeMax = Math.max(1, Math.min(10000, Math.round(Number(patch.maxMembers) || 1)));
      cleanPatch.maxMembers = safeMax;
    }
  }

  const auditSummaryParts: string[] = [];
  if (patch.maxMembers !== undefined) {
    auditSummaryParts.push(
      `Kuota anggota -> ${patch.maxMembers === null ? 'Unlimited' : `${cleanPatch.maxMembers} akun`}`
    );
  }
  if (patch.plan !== undefined) auditSummaryParts.push(`Paket -> ${patch.plan}`);
  if (patch.status !== undefined) auditSummaryParts.push(`Status -> ${patch.status}`);
  if (patch.validUntil !== undefined) {
    auditSummaryParts.push(`Masa aktif -> ${cleanPatch.validUntil || 'Tanpa Batas'}`);
  }
  if (patch.enabledModules !== undefined) {
    auditSummaryParts.push(`Modul aktif -> ${patch.enabledModules.length} modul`);
  }

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId];
    if (ws) {
      ws.tenant = {
        ...ws.tenant,
        ...(cleanPatch as Partial<Tenant>),
        updatedAt: nowIso,
      };
    }
    if (ownerUid && patch.status !== undefined && store.userWorkspaces[ownerUid]) {
      store.userWorkspaces[ownerUid] = {
        ...store.userWorkspaces[ownerUid],
        status: patch.status === 'active' ? 'active' : 'suspended',
        updatedAt: nowIso,
      };
    }
    if (auditActor && auditSummaryParts.length > 0 && store.workspaces[PRIMARY_TENANT_ID]) {
      store.workspaces[PRIMARY_TENANT_ID].auditLogs = [
        {
          id: `aud_gov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: nowIso,
          actorUid: auditActor.uid,
          actorName: auditActor.name,
          actorRole: 'management' as const,
          action: 'SETTINGS' as const,
          entityType: 'Kuota & Tata Kelola Mitra',
          entityLabel: auditActor.farmName || tenantId,
          summary: auditSummaryParts.join(' · '),
        },
        ...(store.workspaces[PRIMARY_TENANT_ID].auditLogs || []),
      ].slice(0, 300);
    }
    writeLocalStore(store);
    return;
  }

  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      ...cleanPatch,
      updatedAt: serverTimestamp(),
    });
    if (ownerUid && patch.status !== undefined) {
      try {
        await updateDoc(doc(db, 'userWorkspaces', ownerUid), {
          status: patch.status === 'active' ? 'active' : 'suspended',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // userWorkspace doc might not exist for legacy tenants; ignore cleanly
      }
    }
    if (auditActor && auditSummaryParts.length > 0) {
      try {
        const logId = `aud_gov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        await setDoc(doc(db, 'tenants', PRIMARY_TENANT_ID, 'auditLogs', logId), {
          timestamp: serverTimestamp(),
          actorUid: auditActor.uid,
          actorName: auditActor.name.slice(0, 120),
          actorRole: 'management',
          action: 'SETTINGS',
          entityType: 'Kuota Mitra',
          entityLabel: (auditActor.farmName || tenantId).slice(0, 160),
          summary: auditSummaryParts.join(' · ').slice(0, 400),
        });
      } catch {
        // Non-blocking audit log
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}`);
  }
}

/**
 * Lightweight 1-per-session heartbeat on tenants/{tenantId}.lastActiveAt
 * Guarded by sessionStorage to stay 100% free on Firebase Spark write quota.
 */
export async function pingTenantLastActive(tenantId: string, uid: string): Promise<void> {
  if (!tenantId || !uid || typeof window === 'undefined') return;
  const guardKey = `farmohub_last_active_${tenantId}_${uid}`;
  try {
    if (window.sessionStorage.getItem(guardKey) === '1') return;
    window.sessionStorage.setItem(guardKey, '1');
  } catch {
    return;
  }

  const nowIso = new Date().toISOString();
  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId];
    if (ws) {
      ws.tenant.lastActiveAt = nowIso;
      writeLocalStore(store);
    }
    return;
  }

  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      lastActiveAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking heartbeat: never interrupt partner UX if rules or offline state prevent write
  }
}

const STANDARD_RESEED_PRODUCT_IDS = new Set(['prd-jtp', 'prd-jtb', 'prd-jtbs']);
const STANDARD_RESEED_UNIT_IDS = new Set([
  'STN-001',
  'STN-002',
  'STN-003',
  'STN-004',
  'STN-005',
]);

/**
 * Non-destructive Quick Re-Seed Master Data for a partner tenant.
 * Restores ONLY standard templates (9 txTypes, 5 base units, standard COA & accountMapping,
 * and Grade A/B/BS products) WITHOUT deleting transactions, production logs, or custom items.
 */
export async function reseedTenantMasterData(
  tenantId: string
): Promise<{ restoredMasterCount: number; restoredUnitCount: number }> {
  const allTemplates = createTemplateMasterItems();
  const targetMasters = allTemplates.filter(
    (m) =>
      m.kind === 'txType' ||
      m.kind === 'coa' ||
      m.kind === 'accountMapping' ||
      (m.kind === 'product' && STANDARD_RESEED_PRODUCT_IDS.has(m.id))
  );
  const targetUnits = createDefaultUnits().filter((u) => STANDARD_RESEED_UNIT_IDS.has(u.id));
  const nowIso = new Date().toISOString();

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId];
    if (!ws) {
      throw new Error(`Workspace tenants/${tenantId} tidak ditemukan.`);
    }
    const masterMap = new Map(ws.masterItems.map((m) => [m.id, m]));
    for (const tpl of targetMasters) {
      const existing = masterMap.get(tpl.id);
      masterMap.set(tpl.id, {
        ...tpl,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      });
    }
    ws.masterItems = Array.from(masterMap.values());

    const unitMap = new Map((ws.units || []).map((u) => [u.id, u]));
    for (const u of targetUnits) {
      const existing = unitMap.get(u.id);
      unitMap.set(u.id, {
        ...u,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      });
    }
    ws.units = Array.from(unitMap.values());
    ws.tenant.lastMasterSyncAt = nowIso;
    ws.tenant.updatedAt = nowIso;
    writeLocalStore(store);
    clearMasterCache(tenantId);
    return {
      restoredMasterCount: targetMasters.length,
      restoredUnitCount: targetUnits.length,
    };
  }

  try {
    const [existingMasterSnap, existingUnitSnap] = await Promise.all([
      getDocs(query(collection(db, 'tenants', tenantId, 'masterItems'), limit(500))),
      getDocs(query(collection(db, 'tenants', tenantId, 'units'), limit(200))),
    ]);
    const existingMasterIds = new Set(existingMasterSnap.docs.map((d) => d.id));
    const existingUnitIds = new Set(existingUnitSnap.docs.map((d) => d.id));

    const batch = writeBatch(db);

    for (const m of targetMasters) {
      const ref = doc(db, 'tenants', tenantId, 'masterItems', m.id);
      const normCode = normalizeMasterCode(m.code);
      if (existingMasterIds.has(m.id)) {
        batch.update(ref, {
          code: normCode,
          codeNormalized: normCode,
          name: m.name,
          active: true,
          meta: m.meta,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          kind: m.kind,
          code: normCode,
          codeNormalized: normCode,
          name: m.name,
          active: true,
          meta: m.meta,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    for (const u of targetUnits) {
      const ref = doc(db, 'tenants', tenantId, 'units', u.id);
      const normCode = normalizeMasterCode(u.code);
      if (existingUnitIds.has(u.id)) {
        batch.update(ref, {
          code: normCode,
          codeNormalized: normCode,
          name: u.name,
          symbol: u.symbol,
          category: u.category || 'Lainnya',
          isActive: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          code: normCode,
          codeNormalized: normCode,
          name: u.name,
          symbol: u.symbol,
          category: u.category || 'Lainnya',
          isActive: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    await touchTenantMasterSync(tenantId);
    clearMasterCache(tenantId);

    return {
      restoredMasterCount: targetMasters.length,
      restoredUnitCount: targetUnits.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/reseedMasterData`);
  }
}

export async function loadSystemGlobalConfig(): Promise<SystemGlobalConfig> {
  if (!isFirebaseConfigured || !db) {
    try {
      const raw = localStorage.getItem(SYSTEM_CONFIG_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SystemGlobalConfig>;
        return {
          maintenanceMode: Boolean(parsed.maintenanceMode),
          maintenanceMessage:
            parsed.maintenanceMessage || DEFAULT_SYSTEM_GLOBAL_CONFIG.maintenanceMessage,
          estimatedEnd: parsed.estimatedEnd || '',
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SYSTEM_GLOBAL_CONFIG;
  }

  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'global'));
    if (!snap.exists()) return DEFAULT_SYSTEM_GLOBAL_CONFIG;
    const d = snap.data();
    return {
      maintenanceMode: Boolean(d.maintenanceMode),
      maintenanceMessage:
        String(d.maintenanceMessage || DEFAULT_SYSTEM_GLOBAL_CONFIG.maintenanceMessage),
      estimatedEnd: typeof d.estimatedEnd === 'string' ? d.estimatedEnd : '',
      updatedAt: isoFromField(d.updatedAt),
    };
  } catch {
    return DEFAULT_SYSTEM_GLOBAL_CONFIG;
  }
}

export async function saveSystemGlobalConfig(
  cfg: Omit<SystemGlobalConfig, 'updatedAt'>
): Promise<SystemGlobalConfig> {
  const nowIso = new Date().toISOString();
  const payload: SystemGlobalConfig = {
    maintenanceMode: Boolean(cfg.maintenanceMode),
    maintenanceMessage:
      cfg.maintenanceMessage.trim().slice(0, 600) ||
      DEFAULT_SYSTEM_GLOBAL_CONFIG.maintenanceMessage,
    estimatedEnd: (cfg.estimatedEnd || '').trim().slice(0, 100),
    updatedAt: nowIso,
  };

  if (!isFirebaseConfigured || !db) {
    localStorage.setItem(SYSTEM_CONFIG_STORAGE_KEY, JSON.stringify(payload));
    return payload;
  }

  try {
    await setDoc(doc(db, 'systemConfig', 'global'), {
      maintenanceMode: payload.maintenanceMode,
      maintenanceMessage: payload.maintenanceMessage,
      estimatedEnd: payload.estimatedEnd || '',
      updatedAt: serverTimestamp(),
    });
    return payload;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemConfig/global');
  }
}

function mapSystemAnnouncement(id: string, data: Record<string, unknown>): SystemAnnouncement {
  const rawType = String(data.type || 'info');
  const type: SystemAnnouncementType =
    rawType === 'warning' || rawType === 'tips' ? rawType : 'info';
  return {
    id,
    title: String(data.title || ''),
    message: String(data.message || ''),
    type,
    isActive: Boolean(data.isActive),
    createdAt: isoFromField(data.createdAt),
    createdBy: String(data.createdBy || 'Super Admin FARMO HUB'),
  };
}

export async function loadSystemAnnouncements(): Promise<SystemAnnouncement[]> {
  if (!isFirebaseConfigured || !db) {
    try {
      const raw = localStorage.getItem(SYSTEM_ANNOUNCEMENTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as SystemAnnouncement[];
        if (Array.isArray(parsed)) {
          return parsed.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        }
      }
    } catch {
      // ignore
    }
    return [];
  }

  try {
    const q = query(
      collection(db, 'systemAnnouncements'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapSystemAnnouncement(d.id, d.data() as Record<string, unknown>));
  } catch {
    return [];
  }
}

/**
 * Quota-optimal single-document read for Partner Dashboard banner (max 1 read on Spark!).
 */
export async function loadLatestActiveSystemAnnouncement(): Promise<SystemAnnouncement | null> {
  if (!isFirebaseConfigured || !db) {
    const all = await loadSystemAnnouncements();
    return all.find((a) => a.isActive) || null;
  }

  try {
    const q = query(
      collection(db, 'systemAnnouncements'),
      where('isActive', '==', true),
      limit(1)
    );
    const snap = await getDocs(q);
    if (snap.empty) return null;
    const first = snap.docs[0];
    return mapSystemAnnouncement(first.id, first.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}

export async function saveSystemAnnouncement(
  ann: Omit<SystemAnnouncement, 'createdAt'>
): Promise<SystemAnnouncement> {
  const nowIso = new Date().toISOString();
  const nextItem: SystemAnnouncement = {
    id: ann.id,
    title: ann.title.trim().slice(0, 160),
    message: ann.message.trim().slice(0, 1000),
    type: ann.type,
    isActive: Boolean(ann.isActive),
    createdBy: ann.createdBy.trim().slice(0, 120) || 'Super Admin FARMO HUB',
    createdAt: nowIso,
  };

  if (!isFirebaseConfigured || !db) {
    const current = await loadSystemAnnouncements();
    const updated = current.map((item) =>
      nextItem.isActive && item.id !== nextItem.id ? { ...item, isActive: false } : item
    );
    const nextList = [nextItem, ...updated.filter((a) => a.id !== nextItem.id)];
    localStorage.setItem(SYSTEM_ANNOUNCEMENTS_STORAGE_KEY, JSON.stringify(nextList));
    return nextItem;
  }

  try {
    const batch = writeBatch(db);
    if (nextItem.isActive) {
      const activeSnap = await getDocs(
        query(collection(db, 'systemAnnouncements'), where('isActive', '==', true), limit(10))
      );
      activeSnap.docs.forEach((d) => {
        if (d.id !== nextItem.id) {
          batch.update(d.ref, { isActive: false });
        }
      });
    }
    batch.set(doc(db, 'systemAnnouncements', nextItem.id), {
      title: nextItem.title,
      message: nextItem.message,
      type: nextItem.type,
      isActive: nextItem.isActive,
      createdBy: nextItem.createdBy,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return nextItem;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `systemAnnouncements/${nextItem.id}`);
  }
}

export async function toggleSystemAnnouncement(id: string, isActive: boolean): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const current = await loadSystemAnnouncements();
    const next = current.map((a) => {
      if (a.id === id) return { ...a, isActive };
      if (isActive) return { ...a, isActive: false };
      return a;
    });
    localStorage.setItem(SYSTEM_ANNOUNCEMENTS_STORAGE_KEY, JSON.stringify(next));
    return;
  }

  try {
    const batch = writeBatch(db);
    if (isActive) {
      const activeSnap = await getDocs(
        query(collection(db, 'systemAnnouncements'), where('isActive', '==', true), limit(10))
      );
      activeSnap.docs.forEach((d) => {
        if (d.id !== id) {
          batch.update(d.ref, { isActive: false });
        }
      });
    }
    batch.update(doc(db, 'systemAnnouncements', id), { isActive });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `systemAnnouncements/${id}`);
  }
}

export async function deleteSystemAnnouncement(id: string): Promise<void> {
  if (!isFirebaseConfigured || !db) {
    const current = await loadSystemAnnouncements();
    localStorage.setItem(
      SYSTEM_ANNOUNCEMENTS_STORAGE_KEY,
      JSON.stringify(current.filter((a) => a.id !== id))
    );
    return;
  }

  try {
    await deleteDoc(doc(db, 'systemAnnouncements', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `systemAnnouncements/${id}`);
  }
}

// ============================================================================
// LANDING PAGE 4-TAB CMS (systemConfig/landingContent — 1 LIGHTWEIGHT DOC)
// ============================================================================
function sanitizeHighlightList(
  raw: unknown,
  fallback: LandingHighlightItem[]
): LandingHighlightItem[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned: LandingHighlightItem[] = raw
    .slice(0, 12)
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        title: String(obj.title || '').trim().slice(0, 120),
        description: String(obj.description || '').trim().slice(0, 400),
      };
    })
    .filter((i) => i.title.length > 0 || i.description.length > 0);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeContentSection(
  raw: unknown,
  fallback: LandingContentSection
): LandingContentSection {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    tabLabel: String(obj.tabLabel || fallback.tabLabel).trim().slice(0, 40) || fallback.tabLabel,
    badge:
      typeof obj.badge === 'string'
        ? obj.badge.trim().slice(0, 80)
        : fallback.badge || '',
    title: String(obj.title || fallback.title).trim().slice(0, 140) || fallback.title,
    subtitle: String(obj.subtitle || fallback.subtitle).trim().slice(0, 320),
    highlights: sanitizeHighlightList(obj.highlights, fallback.highlights),
  };
}

function sanitizeSaasPlans(
  raw: unknown,
  fallback: LandingSaasPlanItem[]
): LandingSaasPlanItem[] {
  if (!Array.isArray(raw)) return fallback;
  const cleaned: LandingSaasPlanItem[] = raw
    .slice(0, 8)
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawFeatures = Array.isArray(obj.features) ? obj.features : [];
      return {
        name: String(obj.name || '').trim().slice(0, 80),
        priceLabel: String(obj.priceLabel || '').trim().slice(0, 80),
        description: String(obj.description || '').trim().slice(0, 260),
        features: rawFeatures
          .slice(0, 15)
          .map((f) => String(f || '').trim().slice(0, 160))
          .filter(Boolean),
      };
    })
    .filter((p) => p.name.length > 0);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizePaketSaasSection(
  raw: unknown,
  fallback: LandingPaketSaasSection
): LandingPaketSaasSection {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    tabLabel: String(obj.tabLabel || fallback.tabLabel).trim().slice(0, 40) || fallback.tabLabel,
    badge:
      typeof obj.badge === 'string'
        ? obj.badge.trim().slice(0, 80)
        : fallback.badge || '',
    title: String(obj.title || fallback.title).trim().slice(0, 140) || fallback.title,
    subtitle: String(obj.subtitle || fallback.subtitle).trim().slice(0, 320),
    plans: sanitizeSaasPlans(obj.plans, fallback.plans),
  };
}

function mapLandingContentDoc(raw: Record<string, unknown> | undefined): LandingContentConfig {
  if (!raw) return DEFAULT_LANDING_CONTENT;
  return {
    ekosistem: sanitizeContentSection(raw.ekosistem, DEFAULT_LANDING_CONTENT.ekosistem),
    operasional: sanitizeContentSection(raw.operasional, DEFAULT_LANDING_CONTENT.operasional),
    akuntansi: sanitizeContentSection(raw.akuntansi, DEFAULT_LANDING_CONTENT.akuntansi),
    paketSaas: sanitizePaketSaasSection(raw.paketSaas, DEFAULT_LANDING_CONTENT.paketSaas),
    updatedAt: raw.updatedAt ? isoFromField(raw.updatedAt) : DEFAULT_LANDING_CONTENT.updatedAt,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : 'system',
  };
}

function readLocalLandingContent(): LandingContentConfig {
  try {
    const raw = localStorage.getItem(LANDING_CONTENT_STORAGE_KEY);
    if (raw) {
      return mapLandingContentDoc(JSON.parse(raw) as Record<string, unknown>);
    }
  } catch {
    // ignore storage parse failure
  }
  return DEFAULT_LANDING_CONTENT;
}

export async function loadLandingContent(): Promise<LandingContentConfig> {
  if (!isFirebaseConfigured || !db) {
    return readLocalLandingContent();
  }
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'landingContent'));
    if (!snap.exists()) return DEFAULT_LANDING_CONTENT;
    return mapLandingContentDoc(snap.data() as Record<string, unknown>);
  } catch {
    return DEFAULT_LANDING_CONTENT;
  }
}

export function subscribeLandingContent(
  onUpdate: (content: LandingContentConfig) => void
): () => void {
  if (!isFirebaseConfigured || !db) {
    onUpdate(readLocalLandingContent());
    const onStorage = (e: StorageEvent) => {
      if (e.key === LANDING_CONTENT_STORAGE_KEY) {
        onUpdate(readLocalLandingContent());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }

  return onSnapshot(
    doc(db, 'systemConfig', 'landingContent'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(DEFAULT_LANDING_CONTENT);
        return;
      }
      onUpdate(mapLandingContentDoc(snap.data() as Record<string, unknown>));
    },
    () => {
      onUpdate(DEFAULT_LANDING_CONTENT);
    }
  );
}

export async function saveLandingContent(
  content: Omit<LandingContentConfig, 'updatedAt' | 'updatedBy'>,
  updatedBy: string
): Promise<LandingContentConfig> {
  const nowIso = new Date().toISOString();
  const safeUpdatedBy = (updatedBy || 'super-admin').trim().slice(0, 128);
  const sanitized: LandingContentConfig = {
    ekosistem: sanitizeContentSection(content.ekosistem, DEFAULT_LANDING_CONTENT.ekosistem),
    operasional: sanitizeContentSection(content.operasional, DEFAULT_LANDING_CONTENT.operasional),
    akuntansi: sanitizeContentSection(content.akuntansi, DEFAULT_LANDING_CONTENT.akuntansi),
    paketSaas: sanitizePaketSaasSection(content.paketSaas, DEFAULT_LANDING_CONTENT.paketSaas),
    updatedAt: nowIso,
    updatedBy: safeUpdatedBy,
  };

  if (!isFirebaseConfigured || !db) {
    localStorage.setItem(LANDING_CONTENT_STORAGE_KEY, JSON.stringify(sanitized));
    return sanitized;
  }

  try {
    await setDoc(doc(db, 'systemConfig', 'landingContent'), {
      ekosistem: sanitized.ekosistem,
      operasional: sanitized.operasional,
      akuntansi: sanitized.akuntansi,
      paketSaas: sanitized.paketSaas,
      updatedBy: safeUpdatedBy,
      updatedAt: serverTimestamp(),
    });
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemConfig/landingContent');
  }
}

export async function resetLandingContent(updatedBy: string): Promise<LandingContentConfig> {
  return saveLandingContent(
    {
      ekosistem: DEFAULT_LANDING_CONTENT.ekosistem,
      operasional: DEFAULT_LANDING_CONTENT.operasional,
      akuntansi: DEFAULT_LANDING_CONTENT.akuntansi,
      paketSaas: DEFAULT_LANDING_CONTENT.paketSaas,
    },
    updatedBy
  );
}

// ============================================================================
// FOUNDER READ-ONLY PARTNER OVERVIEW (STRICTLY READ-ONLY, ZERO MUTATIONS)
// ============================================================================
export async function loadPartnerReadOnlyOverview(
  tenantId: string
): Promise<PartnerReadOnlyOverview> {
  const nowIso = new Date().toISOString();

  if (!isFirebaseConfigured || !db) {
    const store = readLocalStore();
    const ws = store.workspaces[tenantId];
    if (!ws) {
      throw new Error(`Workspace tenants/${tenantId} belum tersedia.`);
    }
    const archivedHarvest = (ws.cycleSummaries || []).reduce(
      (s, c) => s + (c.purgedRawLogs ? Number(c.totalHarvestKg || 0) : 0),
      0
    );
    const archivedRev = (ws.cycleSummaries || []).reduce(
      (s, c) => s + (c.purgedRawLogs ? Number(c.totalRevenue || 0) : 0),
      0
    );
    const archivedOpex = (ws.cycleSummaries || []).reduce(
      (s, c) => s + (c.purgedRawLogs ? Number(c.totalOpex || 0) : 0),
      0
    );

    const totalHarvestKg =
      archivedHarvest + ws.productionLogs.reduce((s, p) => s + Number(p.harvestKg || 0), 0);
    const totalRevenue =
      archivedRev +
      ws.transactions
        .filter((t) => t.txCode === 'PJL')
        .reduce((s, t) => s + Number(t.total || 0), 0);
    const totalOpex =
      archivedOpex +
      ws.transactions
        .filter((t) => t.txCode === 'OPX')
        .reduce((s, t) => s + Number(t.total || 0), 0);

    const activeBatches = (ws.baglogBatches || []).filter((b) => b.status !== 'afkir');
    const activeBaglogCount = activeBatches.reduce((s, b) => s + Number(b.baglogCount || 0), 0);
    const cycles = ws.masterItems
      .filter((m) => m.kind === 'cycle')
      .map((m) => ({ id: m.id, code: m.code, name: m.name, active: m.active }));

    const activeMembers = ws.members.filter((m) => m.status === 'active');

    return {
      tenant: ws.tenant,
      totalHarvestKg,
      totalRevenue,
      totalOpex,
      netProfit: totalRevenue - totalOpex,
      baglogCapacity: Number(ws.tenant.baglogCapacity || 0),
      activeBatchCount: activeBatches.length,
      activeBaglogCount,
      activeMemberCount: activeMembers.length,
      totalMemberCount: ws.members.length,
      maxMembers:
        ws.tenant.maxMembers === null
          ? null
          : (ws.tenant.maxMembers ?? (ws.tenant.plan === 'PRO' ? 10 : 3)),
      activeCycles: cycles.filter((c) => c.active),
      lastActiveAt: ws.tenant.lastActiveAt,
      members: ws.members.map((m) => ({
        uid: m.uid,
        displayName: m.displayName,
        email: m.email,
        role: m.role,
        status: m.status,
      })),
      recentTransactions: ws.transactions
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 8)
        .map((t) => ({
          id: t.id,
          date: t.date,
          txCode: t.txCode,
          txNumber: t.txNumber,
          description: t.description,
          counterparty: t.counterparty,
          total: t.total,
          paymentStatus: t.paymentStatus,
        })),
      recentProductionLogs: ws.productionLogs
        .slice()
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 8)
        .map((p) => ({
          id: p.id,
          date: p.date,
          cycleId: p.cycleId,
          harvestKg: p.harvestKg,
          notes: p.notes,
        })),
      txCount: ws.transactions.length,
      productionLogCount: ws.productionLogs.length,
      loadedAt: nowIso,
    };
  }

  try {
    const [
      tenantSnap,
      txSnap,
      prodSnap,
      membersSnap,
      cyclesSnap,
      batchesSnap,
      summariesSnap,
    ] = await Promise.all([
      getDoc(doc(db, 'tenants', tenantId)),
      getDocs(query(collection(db, 'tenants', tenantId, 'transactions'), limit(500))),
      getDocs(query(collection(db, 'tenants', tenantId, 'productionLogs'), limit(500))),
      getDocs(query(collection(db, 'tenants', tenantId, 'members'), limit(100))),
      getDocs(
        query(
          collection(db, 'tenants', tenantId, 'masterItems'),
          where('kind', '==', 'cycle'),
          limit(50)
        )
      ),
      getDocs(query(collection(db, 'tenants', tenantId, 'baglogBatches'), limit(200))),
      getDocs(query(collection(db, 'tenants', tenantId, 'cycleSummaries'), limit(50))).catch(
        () => null
      ),
    ]);

    const tenant = mapTenantDoc(
      tenantId,
      tenantSnap.exists() ? (tenantSnap.data() as Record<string, unknown>) : undefined
    );

    let archivedHarvest = 0;
    let archivedRev = 0;
    let archivedOpex = 0;
    if (summariesSnap) {
      summariesSnap.docs.forEach((d) => {
        const x = d.data();
        if (x.purgedRawLogs) {
          archivedHarvest += Number(x.totalHarvestKg || 0);
          archivedRev += Number(x.totalRevenue || 0);
          archivedOpex += Number(x.totalOpex || 0);
        }
      });
    }

    let totalRevenue = archivedRev;
    let totalOpex = archivedOpex;
    const txRows: PartnerReadOnlyOverview['recentTransactions'] = [];
    txSnap.docs.forEach((d) => {
      const x = d.data();
      const txCode = String(x.txCode || 'OPX') as TxCode;
      const total = Number(x.total || 0);
      if (txCode === 'PJL') totalRevenue += total;
      if (txCode === 'OPX') totalOpex += total;
      txRows.push({
        id: d.id,
        date: String(x.date || ''),
        txCode,
        txNumber: String(x.txNumber || d.id),
        description: String(x.description || ''),
        counterparty: String(x.counterparty || ''),
        total,
        paymentStatus: String(x.paymentStatus || ''),
      });
    });

    let totalHarvestKg = archivedHarvest;
    const prodRows: PartnerReadOnlyOverview['recentProductionLogs'] = [];
    prodSnap.docs.forEach((d) => {
      const x = d.data();
      const kg = Number(x.harvestKg || 0);
      totalHarvestKg += kg;
      prodRows.push({
        id: d.id,
        date: String(x.date || ''),
        cycleId: String(x.cycleId || ''),
        harvestKg: kg,
        notes: String(x.notes || ''),
      });
    });

    const members = membersSnap.docs.map((d) => {
      const x = d.data();
      return {
        uid: String(x.uid || d.id),
        displayName: String(x.displayName || x.email || 'Anggota'),
        email: String(x.email || ''),
        role: (x.role || 'pengelola') as Role,
        status: (x.status === 'inactive' ? 'inactive' : 'active') as 'active' | 'inactive',
      };
    });

    const activeCycles = cyclesSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          id: d.id,
          code: String(x.code || d.id),
          name: String(x.name || ''),
          active: Boolean(x.active),
        };
      })
      .filter((c) => c.active);

    let activeBatchCount = 0;
    let activeBaglogCount = 0;
    batchesSnap.docs.forEach((d) => {
      const x = d.data();
      if (String(x.status || '') !== 'afkir') {
        activeBatchCount += 1;
        activeBaglogCount += Number(x.baglogCount || 0);
      }
    });

    return {
      tenant,
      totalHarvestKg,
      totalRevenue,
      totalOpex,
      netProfit: totalRevenue - totalOpex,
      baglogCapacity: tenant.baglogCapacity,
      activeBatchCount,
      activeBaglogCount,
      activeMemberCount: members.filter((m) => m.status === 'active').length,
      totalMemberCount: members.length,
      maxMembers:
        tenant.maxMembers === null
          ? null
          : (tenant.maxMembers ?? (tenant.plan === 'PRO' ? 10 : 3)),
      activeCycles,
      lastActiveAt: tenant.lastActiveAt,
      members,
      recentTransactions: txRows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8),
      recentProductionLogs: prodRows.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8),
      txCount: txSnap.size,
      productionLogCount: prodSnap.size,
      loadedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/readOnlyOverview`);
  }
}


