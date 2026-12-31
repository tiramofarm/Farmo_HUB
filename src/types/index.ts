export type Role = 'management' | 'pengelola' | 'investor';

export type RegistrationStatus = 'pending' | 'active' | 'rejected';

export type TxCode =
  | 'UTG' // Utang
  | 'KSB' // Kasbon
  | 'MDL' // Modal / Setoran Modal
  | 'PTG' // Piutang
  | 'CPX' // Pengeluaran CAPEX
  | 'OPX' // Pengeluaran OPEX
  | 'PMD' // Pembayaran / Pengembalian Modal
  | 'PJL' // Penjualan
  | 'REK'; // Penyesuaian Rekonsiliasi

export type PaymentStatus = 'Lunas' | 'Belum Lunas' | 'Sebagian' | (string & {});
export type PaymentMethod = 'Cash' | 'Transfer' | 'Tempo' | (string & {});

export type SalesChannel =
  | 'Bandar'
  | 'Ecer'
  | 'Resto / Kafe'
  | 'Titip Jual'
  | 'Gratis / Sampel'
  | 'Lainnya';

export type WageScheme = 'Harian' | 'Per KG';

export type MasterKind =
  | 'txType'
  | 'category'
  | 'salesType'
  | 'paymentMethod'
  | 'paymentStatus'
  | 'product'
  | 'asset'
  | 'owner'
  | 'cycle'
  | 'investor'
  | 'worker'
  | 'customer'
  | 'vendor'
  | 'coa'
  | 'accountMapping';

export interface Registration {
  uid: string;
  email: string;
  farmName: string;
  ownerName: string;
  city: string;
  baglogCapacity: number;
  whatsapp: string;
  status: RegistrationStatus;
  tenantId: string;
  rejectionReason: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserWorkspace {
  uid: string;
  email: string;
  tenantId: string;
  farmName: string;
  role: Role;
  investorId: string;
  status: 'active' | 'suspended';
  updatedAt: string;
}

export type ModuleFlagKey =
  | 'dashboard'
  | 'farmo_ai'
  | 'produksi'
  | 'penjualan'
  | 'akuntansi'
  | 'statistik'
  | 'bi_simulasi'
  | 'investor'
  | 'master_data'
  | 'pengaturan';

export const ALL_MODULE_FLAGS: ModuleFlagKey[] = [
  'dashboard',
  'farmo_ai',
  'produksi',
  'penjualan',
  'akuntansi',
  'statistik',
  'bi_simulasi',
  'investor',
  'master_data',
  'pengaturan',
];

export const DEFAULT_PARTNER_MODULES: ModuleFlagKey[] = [
  'dashboard',
  'produksi',
  'penjualan',
  'master_data',
];

export const MODULE_FLAG_LABELS: Record<
  ModuleFlagKey,
  { label: string; description: string }
> = {
  dashboard: {
    label: 'Dashboard Eksekutif',
    description: 'Ringkasan KPI, grafik bulanan, dan notifikasi operasional',
  },
  farmo_ai: {
    label: 'FARMO AI Asisten',
    description: 'Konsultasi budidaya & analisis finansial berbasis AI',
  },
  produksi: {
    label: 'Produksi & Smart Farm',
    description: 'Panen, grading, batch baglog, suhu/RH, SOP, absensi & kalender',
  },
  penjualan: {
    label: 'Penjualan & Gudang',
    description: 'Invoice gabungan, piutang/utang, pre-order & produk olahan',
  },
  akuntansi: {
    label: 'Akuntansi & Transaksi',
    description: '9 kode transaksi, jurnal umum, buku besar, laba rugi & tutup buku',
  },
  statistik: {
    label: 'Statistik & Analitik',
    description: 'Tren produktivitas lintas siklus dan statistik deskriptif',
  },
  bi_simulasi: {
    label: 'BI & Simulasi Usaha',
    description: 'Proyeksi BEP, simulasi kapasitas baglog & analisis skenario',
  },
  investor: {
    label: 'Investor & Bagi Hasil',
    description: 'Laporan porsi pemodal, zakat & distribusi profit sharing',
  },
  master_data: {
    label: 'Master Data',
    description: 'COA, produk, satuan, penjual, pelanggan, vendor & siklus',
  },
  pengaturan: {
    label: 'Pengaturan & Tata Kelola',
    description: 'Parameter kumbung, anggota tim RBAC, backup & audit trail',
  },
};

export type TenantPlan = 'FREE_MITRA' | 'STARTER' | 'PRO';
export type TenantStatus = 'active' | 'suspended' | 'expired';

export interface Tenant {
  id: string;
  farmName: string;
  ownerUid: string;
  ownerName: string;
  city: string;
  baglogCapacity: number;
  whatsapp: string;
  status: TenantStatus;
  enabledModules?: ModuleFlagKey[];
  plan?: TenantPlan;
  validUntil?: string; // YYYY-MM-DD, empty = unlimited
  maxMembers?: number | null; // null = Unlimited
  currentMemberCount?: number; // synced from tenants/{tenantId}/members
  lastActiveAt?: string;
  lastMasterSyncAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type SystemAnnouncementType = 'info' | 'warning' | 'tips';

export interface SystemAnnouncement {
  id: string;
  title: string;
  message: string;
  type: SystemAnnouncementType;
  isActive: boolean;
  createdAt: string;
  createdBy: string;
}

export interface SystemGlobalConfig {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  estimatedEnd?: string;
  updatedAt: string;
}

export interface LandingHighlightItem {
  title: string;
  description: string;
}

export interface LandingContentSection {
  tabLabel: string;
  badge?: string;
  title: string;
  subtitle: string;
  highlights: LandingHighlightItem[];
}

export interface LandingSaasPlanItem {
  name: string;
  priceLabel: string;
  description: string;
  features: string[];
}

export interface LandingPaketSaasSection {
  tabLabel: string;
  badge?: string;
  title: string;
  subtitle: string;
  plans: LandingSaasPlanItem[];
}

export interface LandingContentConfig {
  ekosistem: LandingContentSection;
  operasional: LandingContentSection;
  akuntansi: LandingContentSection;
  paketSaas: LandingPaketSaasSection;
  updatedAt: string;
  updatedBy: string;
}

export interface PartnerReadOnlyOverview {
  tenant: Tenant;
  totalHarvestKg: number;
  totalRevenue: number;
  totalOpex: number;
  netProfit: number;
  baglogCapacity: number;
  activeBatchCount: number;
  activeBaglogCount: number;
  activeMemberCount: number;
  totalMemberCount: number;
  maxMembers: number | null;
  activeCycles: Array<{ id: string; code: string; name: string; active: boolean }>;
  lastActiveAt?: string;
  members: Array<{
    uid: string;
    displayName: string;
    email: string;
    role: Role;
    status: 'active' | 'inactive';
  }>;
  recentTransactions: Array<{
    id: string;
    date: string;
    txCode: TxCode;
    txNumber: string;
    description: string;
    counterparty: string;
    total: number;
    paymentStatus: string;
  }>;
  recentProductionLogs: Array<{
    id: string;
    date: string;
    cycleId: string;
    harvestKg: number;
    notes: string;
  }>;
  txCount: number;
  productionLogCount: number;
  loadedAt: string;
}

export interface TenantMember {
  uid: string;
  email: string;
  displayName: string;
  role: Role;
  investorId: string;
  status: 'active' | 'inactive';
  createdAt: string;
  updatedAt: string;
}

export interface ClosedAccountingPeriod {
  id: string;
  periodKey: string; // YYYY-MM
  label: string;
  closedAt: string;
  closedBy: string;
  openingCashBalance: number;
  closingCashBalance: number;
  netProfit: number;
  txCount: number;
}

export interface OptionalModulesConfig {
  baglogProduction: boolean;
  processedProducts: boolean;
  inventoryMaintenance: boolean;
}

export interface WaTemplatesConfig {
  invoiceReminder?: string;
  workerPayroll?: string;
  investorSummary?: string;
}

export interface TenantSettings {
  tempMin: number;
  tempMax: number;
  rhMin: number;
  rhMax: number;
  zakatRate: number;
  investorShareRate: number;
  managerShareRate: number;
  adminWa: string;
  invoicePrefix: string;
  farmAddress: string;
  bankAccount: string;
  openingCashBalance: number;
  openingCashLocked: boolean;
  includeDepreciationInProfit?: boolean;
  depreciationMethod?: 'Garis Lurus' | 'Saldo Menurun';
  closedPeriods?: ClosedAccountingPeriod[];
  optionalModules?: OptionalModulesConfig;
  waTemplates?: WaTemplatesConfig;
  driveFolderUrl?: string;
  archivedCycleIds?: string[];
  updatedAt: string;
}

export interface LandingPageConfig {
  heroImageUrl: string;
  heroImageAlt: string;
  heroTitle: string;
  heroSubtitle: string;
  heroTagline: string;
  overlayOpacity: number;
  updatedAt: string;
  updatedBy: string;
}

export type UnitCategory = 'Berat' | 'Kemasan' | 'Jumlah' | 'Waktu' | 'Lainnya';

export interface UnitItem {
  id: string;
  code: string;
  codeNormalized?: string;
  name: string;
  symbol: string;
  category?: UnitCategory;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SellerItem {
  id: string;
  code: string;
  codeNormalized?: string;
  name: string;
  phone?: string;
  roleLabel?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ConsolidatedInvoiceItem {
  txId: string;
  txNumber: string;
  date: string;
  description: string;
  productName: string;
  productId?: string;
  jenisProdukId?: string;
  salesTypeId?: string;
  salesChannel?: string;
  quantity: number;
  unit: string;
  satuanId?: string;
  unitPrice: number;
  subtotal: number;
  paidAmount: number;
  paymentStatus: PaymentStatus;
  penjualId?: string;
  sellerName?: string;
  mergeKey?: string;
  sourceTransactionIds?: string[];
  sourceTxNumbers?: string[];
  mergedTxCount?: number;
}

export type InvoiceSettlementStatus = 'PIUTANG' | 'UTANG' | 'LUNAS';

export interface ConsolidatedInvoice {
  id: string;
  invoiceNumber: string;
  sequenceNumber?: number;
  periodKey?: string; // YYYY-MM for monthly gap-filling sequence recycling
  pelangganId: string;
  customerName: string;
  customerPhone?: string;
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD
  issueDate: string; // YYYY-MM-DD
  dueDate?: string; // YYYY-MM-DD
  issuedAt?: string;
  issuedBy?: string;
  paidAt?: string;
  transactionIds: string[];
  sourceTransactionIds?: string[];
  penjualIds: string[];
  sellerNames: string[];
  items: ConsolidatedInvoiceItem[];
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  settlementStatus: InvoiceSettlementStatus;
  paymentStatus: PaymentStatus;
  status?: string;
  paymentMethod: PaymentMethod;
  lastReceiptId?: string;
  lastReceiptNumber?: string;
  notes: string;
  createdBy: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type ReceiptPaymentType = 'DP' | 'SEBAGIAN' | 'PELUNASAN';

export interface Receipt {
  id: string;
  receiptNumber: string; // format: 001/KWT/TF/XII/2026 (gap-filling)
  sequenceNumber: number;
  periodKey: string; // "YYYY-MM"
  invoiceId: string; // terhubung ke invoices/{id}
  invoiceNumber: string;
  pelangganId: string; // resolve dinamis dari Master Data customers
  customerName?: string;
  penjualId: string; // resolve dinamis dari Master Data sellers
  sellerName?: string;
  paymentDate: string; // "YYYY-MM-DD"
  amountPaid: number;
  amountInWords: string; // terbilang otomatis Bahasa Indonesia
  paymentMethodId: string;
  paymentMethodName?: string;
  paymentType: ReceiptPaymentType;
  status?: string;
  description: string;
  attachmentUrl?: string; // opsional link Google Drive (TANPA base64)
  createdBy: string;
  createdAt: string;
  updatedAt?: string;
}

export type ProfitSharingSnapshotStatus = 'DRAFT' | 'SIAP_DIBAGI' | 'SUDAH_DIBAYAR';

export interface ProfitSharingWaterfallConfig {
  deductOpex: boolean;
  deductBaglogReserve: boolean;
  baglogReserveMode: 'percent' | 'per_baglog';
  baglogReservePercent: number;
  baglogReservePerBaglog: number;
  baglogReserveCountOverride?: number;
  deductCapexDepreciation: boolean;
  deductZakat: boolean;
  zakatRate: number;
  zakatTiming: 'before_split' | 'after_split';
  includePrincipalReturn: boolean;
  principalReturnAmount: number;
  investorShareRate: number;
  managerShareRate: number;
}

export interface ProfitSharingSnapshot {
  id: string;
  periodLabel: string;
  cycleId: string;
  dateFrom: string;
  dateTo: string;
  investorId: string;
  investorCode: string;
  investorName: string;
  investorPhone?: string;
  ownershipPct: number;
  baglogCount: number;
  status: ProfitSharingSnapshotStatus;
  config: ProfitSharingWaterfallConfig;
  totalRevenue: number;
  opexAmount: number;
  baglogReserveAmount: number;
  capexDepreciationAmount: number;
  zakatBeforeAmount: number;
  netDistributable: number;
  investorGrossShare: number;
  zakatAfterAmount: number;
  principalReturnAmount: number;
  netPayableToInvestor: number;
  managerShareAmount: number;
  pmdTransactionId?: string;
  pmdTxNumber?: string;
  paidAt?: string;
  notes: string;
  signatureSvgPath?: string; // compact SVG path string (<8KB, zero base64/Storage)
  signerName?: string;
  signedAt?: string;
  investorConfirmedAt?: string;
  investorSignatureSvgPath?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MasterItem {
  id: string;
  kind: MasterKind;
  code: string;
  codeNormalized?: string;
  name: string;
  active: boolean;
  meta: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  txNumber: string;
  date: string; // YYYY-MM-DD
  txCode: TxCode;
  category: string;
  categoryId?: string;
  salesChannel: string;
  salesTypeId?: string;
  ownerName: string;
  ownerId?: string;
  penjualId?: string;
  sellerId?: string;
  sellerName?: string;
  investorId: string;
  workerId: string;
  counterparty: string;
  customerId?: string;
  vendorId?: string;
  description: string;
  productName: string;
  productId?: string;
  assetId?: string;
  quantity: number;
  unit: string;
  satuanId?: string;
  unitPrice: number;
  total: number;
  paidAmount: number;
  remainingAmount?: number;
  paymentStatus: PaymentStatus;
  paymentStatusId?: string;
  status?: string;
  paymentMethod: PaymentMethod;
  paymentMethodId?: string;
  cycleId: string;
  notes: string;
  invoiceNumber: string;
  invoiceId?: string;
  invoiceStatus?: InvoiceSettlementStatus;
  lastReceiptId?: string;
  lastReceiptNumber?: string;
  paidAt?: string;
  attachmentUrl?: string;
  isActive?: boolean;
  postingStatus?: 'posted' | 'draft';
  createdBy: string;
  updatedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionLog {
  id: string;
  date: string;
  cycleId: string;
  harvestKg: number;
  gradeAKg?: number;
  gradeBKg?: number;
  gradeBsKg?: number;
  shrinkageKg?: number;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClimateLog {
  id: string;
  date: string;
  cycleId: string;
  temp07: number;
  rh07: number;
  temp12: number;
  rh12: number;
  temp15: number;
  rh15: number;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceLog {
  id: string;
  date: string;
  cycleId: string;
  workerId: string;
  workerName: string;
  wageScheme: WageScheme;
  rateSnapshot: number;
  workDays: number;
  harvestKg: number;
  totalWage: number;
  paid?: boolean;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type BaglogBatchStatus = 'inkubasi' | 'produktif' | 'afkir';

export interface BaglogBatch {
  id: string;
  code: string;
  cycleId: string;
  supplier: string;
  supplierId?: string;
  rackCode: string;
  baglogCount: number;
  startDate: string; // YYYY-MM-DD
  estimatedAfkirDate: string; // YYYY-MM-DD
  flushNumber: number; // 1..6
  contaminatedCount: number;
  status: BaglogBatchStatus;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type ContaminationCause =
  | 'Trichoderma (Hijau)'
  | 'Hama / Ulat / Lalat'
  | 'Gagal Tumbuh / Miselium Lemah'
  | 'Bakteri / Busuk Batang'
  | 'Lainnya';

export interface ContaminationLog {
  id: string;
  date: string;
  batchId: string;
  batchCode: string;
  rackCode: string;
  cause: ContaminationCause;
  count: number;
  actionTaken: string;
  attachmentUrl?: string;
  createdBy: string;
  createdAt: string;
}

export type SopCategory = 'Misting' | 'Sanitasi' | 'Hama' | 'Shift';

export interface SopTask {
  id: string;
  title: string;
  category: SopCategory;
  scheduleTime: string; // e.g., "07:00 WIB"
  assignedTo: string;
  completedDates: string[]; // YYYY-MM-DD
  active: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type PreOrderGrade = 'Grade A' | 'Grade B' | 'Grade BS' | 'Campuran';
export type PreOrderStatus = 'terjadwal' | 'terkirim' | 'batal';

export interface PreOrder {
  id: string;
  deliveryDate: string; // YYYY-MM-DD
  customerId?: string;
  customerName: string;
  grade: PreOrderGrade;
  qtyKg: number;
  unitPrice: number;
  status: PreOrderStatus;
  notes: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type BaglogProdStage = 'Press' | 'Sterilisasi' | 'Inokulasi' | 'Inkubasi' | 'Kumbung';

export interface BaglogProductionBatch {
  id: string;
  date: string;
  batchCode: string;
  qtyBaglog: number;
  sawdustKg: number;
  branKg: number;
  limeKg: number;
  spawnBottles: number;
  totalCost: number;
  hppPerBaglog: number;
  stage: BaglogProdStage;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProcessedProductBatch {
  id: string;
  date: string;
  batchCode: string;
  productName: string;
  inputFreshKg: number;
  outputPackCount: number;
  packWeightGram: number;
  expiryDate: string; // YYYY-MM-DD
  hppTotal: number;
  sellingPricePerPack: number;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type InventoryCategory = 'Bahan Habis Pakai' | 'Sanitasi' | 'Peralatan & Mesin';

export interface InventoryItem {
  id: string;
  code: string;
  name: string;
  category: InventoryCategory;
  stockQty: number;
  unit: string;
  satuanId?: string;
  minStockQty: number;
  lastServiceDate: string;
  nextServiceDate: string;
  notes: string;
  updatedAt: string;
}

export type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'SETTINGS' | 'ARCHIVE';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorUid: string;
  actorName: string;
  actorRole: Role;
  action: AuditAction;
  entityType: string;
  entityLabel: string;
  summary: string;
  status?: string;
  beforeSnapshot?: string;
  afterSnapshot?: string;
}

export interface PartnerAnnouncement {
  id: string;
  title: string;
  body: string;
  priority: 'info' | 'penting';
  authorName: string;
  createdAt: string;
}

export interface CycleSummary {
  id: string;
  cycleId: string;
  cycleName: string;
  archivedAt: string;
  archivedBy: string;
  purgedRawLogs: boolean;
  dateFrom: string;
  dateTo: string;
  totalHarvestKg: number;
  totalRevenue: number;
  totalOpex: number;
  totalCapex: number;
  netProfit: number;
  avgTemp: number;
  avgRh: number;
  txCount: number;
  productionLogCount: number;
  climateLogCount: number;
  attendanceLogCount: number;
  batchCount: number;
  totalWage: number;
  notes?: string;
}

export interface InvoiceTemplateSettings {
  pdfPaperSize: 'A4' | 'A5' | 'Letter';
  pdfOrientation: 'portrait' | 'landscape';
  pngWidth: 1080 | 1200 | 1600;
  pngScale: 2 | 3;
  headerBgColor: string;
  accentColor: string;
  secondaryAccentColor: string;
  headerStyle: 'dark-banner' | 'light-classic' | 'minimal';
  useDocumentTemplateKop: boolean;
  showLogo: boolean;
  showAddressInHeader: boolean;
  showDueDate: boolean;
  showDueDateWarningBadge: boolean;
  showSellerName: boolean;
  showPaymentStatusBadge: boolean;
  showPaymentInfo: boolean;
  showWatermark: boolean;
  showSignature: boolean;
  signatureLabelLeft: string;
  signatureLabelRight: string;
  invoiceTitle: string;
  billToLabel: string;
  paymentInfoText: string;
  footerNote: string;
  termsAndConditions: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface DocumentTemplateSettings {
  logoUrl: string;
  logoPosition: 'left' | 'center' | 'right';
  logoSizePx: number;
  showLogo: boolean;
  companyName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  websiteOrSocial?: string;
  headerAlignment: 'left' | 'center';
  companyNameColor: string;
  showDividerLine: boolean;
  dividerStyle: 'solid' | 'double' | 'dashed';
  dividerColor: string;
  fontFamily: 'Plus Jakarta Sans';
  showPrintDate: boolean;
  showPrintedBy: boolean;
  footerText: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface QrisPaymentConfig {
  rawQrisString: string;
  merchantName: string;
  merchantCity?: string;
  whatsappNumber: string;
  bankLabel: string;
  isActive: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export type DecimalPrecision = 0 | 1 | 2 | 3;
export type RoundingMode = 'round' | 'floor' | 'ceil';

export interface NumberFormatSettings {
  currencyDecimals: DecimalPrecision; // default: 0 (contoh: Rp 20.000) atau 1..3 (contoh: Rp 20.000,50)
  quantityDecimals: DecimalPrecision; // default: 2 (contoh: 12,50 Kg) atau 0..3
  percentDecimals: DecimalPrecision;  // default: 2 (contoh: 12,50%) atau 0..3
  roundingMode: RoundingMode;         // default: 'round'
  updatedAt?: string;
  updatedBy?: string;
}

export interface WorkspaceData {
  tenant: Tenant;
  settings: TenantSettings;
  invoiceTemplate?: InvoiceTemplateSettings;
  documentTemplate?: DocumentTemplateSettings;
  paymentQris?: QrisPaymentConfig;
  numberFormat?: NumberFormatSettings;
  members: TenantMember[];
  masterItems: MasterItem[];
  units: UnitItem[];
  sellers: SellerItem[];
  invoices: ConsolidatedInvoice[];
  receipts: Receipt[];
  profitSharingSnapshots: ProfitSharingSnapshot[];
  transactions: Transaction[];
  productionLogs: ProductionLog[];
  climateLogs: ClimateLog[];
  attendanceLogs: AttendanceLog[];
  baglogBatches: BaglogBatch[];
  contaminationLogs: ContaminationLog[];
  sopTasks: SopTask[];
  preOrders: PreOrder[];
  baglogProduction: BaglogProductionBatch[];
  processedProducts: ProcessedProductBatch[];
  inventoryItems: InventoryItem[];
  auditLogs: AuditLogEntry[];
  cycleSummaries?: CycleSummary[];
}

export type GlobalFilterMode = 'all' | 'hari' | 'minggu' | 'bulan' | 'tahun' | 'siklus' | 'periode';

export interface GlobalFilterState {
  mode?: GlobalFilterMode;
  day?: string; // YYYY-MM-DD (mode === 'hari')
  week?: string; // YYYY-Www (mode === 'minggu')
  year: string; // 'ALL' | '2026' | ...
  month: string; // 'ALL' | '01'..'12'
  cycleId: string; // 'ALL' | cycle code
  startDate: string;
  endDate: string;
}

export interface JournalEntry {
  id: string;
  txId: string;
  txNumber: string;
  date: string;
  txCode: TxCode;
  cycleId: string;
  accountCode: string;
  accountName: string;
  description: string;
  debit: number;
  credit: number;
}

export type ActivePage =
  | 'dashboard'
  | 'statistik'
  | 'akuntansi'
  | 'operasional'
  | 'pemodal'
  | 'produksi'
  | 'iklim'
  | 'absen'
  | 'transaksi'
  | 'penjualan'
  | 'kwitansi'
  | 'investor'
  | 'profit_sharing'
  | 'profit'
  | 'master'
  | 'template_invoice'
  | 'template_dokumen'
  | 'pembayaran_qris'
  | 'format_angka'
  | 'panduan'
  | 'farmo_ai'
  | 'kalender'
  | 'drive'
  | 'mitra';

export interface AuthUserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  emailVerified: boolean;
}
