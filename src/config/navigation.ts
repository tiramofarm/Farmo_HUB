import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  ArrowLeftRight,
  BarChart2,
  BarChart3,
  BookOpen,
  Bot,
  Boxes,
  Building2,
  Calculator,
  CalendarDays,
  ClipboardList,
  Coins,
  CreditCard,
  Database,
  FileCheck,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  GitFork,
  Hash,
  History,
  Landmark,
  Layers,
  LayoutGrid,
  LineChart,
  PieChart,
  QrCode,
  Receipt,
  ReceiptText,
  RefreshCw,
  Ruler,
  Scale,
  Settings,
  SlidersHorizontal,
  Sprout,
  Tag,
  Tags,
  Thermometer,
  TrendingUp,
  Truck,
  UserCheck,
  UserRoundCheck,
  Users,
  Wallet,
  HardDrive,
  HardDriveDownload,
  Puzzle,
  HelpCircle,
} from 'lucide-react';
import type { ActivePage, ModuleFlagKey, Role } from '../types';

export type NavSection = 'OPERASIONAL' | 'ANALISIS & INVESTOR' | 'SISTEM';

export interface NavNode {
  id: string;
  label: string;
  section?: NavSection;
  moduleKey?: ModuleFlagKey;
  route?: string;
  page?: ActivePage;
  subTab?: string;
  subView?: string;
  icon?: LucideIcon;
  roles: Role[];
  superAdminOnly?: boolean;
  children?: NavNode[];
}

export const SIDEBAR_NAVIGATION: NavNode[] = [
  // Top Group (Tanpa label seksi)
  {
    id: 'dashboard',
    label: 'Dashboard',
    moduleKey: 'dashboard',
    route: '/dashboard',
    page: 'dashboard',
    icon: LayoutGrid,
    roles: ['management', 'pengelola', 'investor'],
  },
  {
    id: 'farmo-ai',
    label: 'FARMO AI',
    moduleKey: 'farmo_ai',
    route: '/farmo-ai',
    page: 'farmo_ai',
    icon: Bot,
    roles: ['management', 'pengelola', 'investor'],
  },

  // Seksi: OPERASIONAL
  {
    id: 'produksi-smart-farm',
    label: 'Produksi & Smart Farm',
    section: 'OPERASIONAL',
    moduleKey: 'produksi',
    icon: Sprout,
    roles: ['management', 'pengelola', 'investor'],
    children: [
      {
        id: 'ops-panen',
        label: 'Produksi, QC & Forecasting',
        route: '/operasional/panen',
        page: 'operasional',
        subTab: 'panen',
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'ops-baglog',
        label: 'Siklus Baglog',
        route: '/operasional/batch',
        page: 'operasional',
        subTab: 'batch',
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'ops-iklim',
        label: 'Monitor Suhu & RH (ESP32)',
        route: '/operasional/iklim',
        page: 'operasional',
        subTab: 'iklim',
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'ops-absen',
        label: 'Absensi & Penggajian',
        route: '/operasional/absen',
        page: 'operasional',
        subTab: 'absen',
        roles: ['management', 'pengelola'],
      },
      {
        id: 'ops-baglog-mandiri',
        label: 'Produksi Baglog Mandiri',
        route: '/operasional/baglog',
        page: 'operasional',
        subTab: 'baglog',
        roles: ['management', 'pengelola'],
      },
      {
        id: 'ops-olahan',
        label: 'Produk Olahan Turunan',
        route: '/operasional/olahan',
        page: 'operasional',
        subTab: 'olahan',
        roles: ['management', 'pengelola'],
      },
      {
        id: 'ops-kalender-google',
        label: 'Kalender Google',
        route: '/operasional/kalender',
        page: 'kalender',
        icon: CalendarDays,
        roles: ['management', 'pengelola', 'investor'],
      },
    ],
  },
  {
    id: 'penjualan-gudang',
    label: 'Penjualan & Gudang',
    section: 'OPERASIONAL',
    moduleKey: 'penjualan',
    icon: Boxes,
    roles: ['management', 'pengelola', 'investor'],
    children: [
      {
        id: 'pg-invoice',
        label: 'Penjualan & Invoice',
        route: '/penjualan/invoice',
        page: 'pemodal',
        subTab: 'invoice',
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'pg-kwitansi',
        label: 'Kwitansi',
        route: '/penjualan/kwitansi',
        page: 'kwitansi',
        icon: Receipt,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'pg-crm',
        label: 'CRM Pelanggan',
        route: '/penjualan/crm',
        page: 'operasional',
        subTab: 'panen',
        roles: ['management', 'pengelola'],
      },
      {
        id: 'pg-inventory',
        label: 'Inventory & Gudang',
        route: '/penjualan/inventory',
        page: 'operasional',
        subTab: 'inventaris',
        roles: ['management', 'pengelola'],
      },
      {
        id: 'pg-procurement',
        label: 'Pengadaan & Supplier',
        route: '/penjualan/pengadaan',
        page: 'transaksi',
        roles: ['management', 'pengelola'],
      },
      {
        id: 'pg-tasks',
        label: 'Tugas, Approval & Dokumen',
        route: '/penjualan/tugas-sop',
        page: 'operasional',
        subTab: 'sop',
        roles: ['management', 'pengelola'],
      },
    ],
  },
  {
    id: 'akuntansi',
    label: 'Akuntansi',
    section: 'OPERASIONAL',
    moduleKey: 'akuntansi',
    icon: Landmark,
    roles: ['management', 'investor'],
    children: [
      {
        id: 'acc-ringkasan',
        label: 'Ringkasan Akuntansi',
        route: '/akuntansi/ringkasan',
        page: 'akuntansi',
        subTab: 'ringkasan',
        icon: LayoutGrid,
        roles: ['management', 'investor'],
      },
      {
        id: 'acc-transaksi-group',
        label: 'Transaksi Keuangan',
        icon: FilePlus2,
        roles: ['management', 'investor'],
        children: [
          {
            id: 'acc-input-transaksi',
            label: 'Input Transaksi',
            route: '/akuntansi/input-transaksi',
            page: 'transaksi',
            roles: ['management'],
          },
          {
            id: 'acc-daftar-transaksi',
            label: 'Daftar Transaksi',
            route: '/akuntansi/daftar-transaksi',
            page: 'akuntansi',
            subTab: 'transaksi',
            roles: ['management', 'investor'],
          },
        ],
      },
      {
        id: 'acc-jurnal-group',
        label: 'Jurnal & Buku Besar',
        icon: BookOpen,
        roles: ['management', 'investor'],
        children: [
          {
            id: 'acc-jurnal-umum',
            label: 'Jurnal Umum',
            route: '/akuntansi/jurnal-umum',
            page: 'akuntansi',
            subTab: 'jurnal',
            subView: 'jurnal',
            roles: ['management', 'investor'],
          },
          {
            id: 'acc-buku-besar',
            label: 'Buku Besar',
            route: '/akuntansi/buku-besar',
            page: 'akuntansi',
            subTab: 'jurnal',
            subView: 'buku-besar',
            roles: ['management', 'investor'],
          },
          {
            id: 'acc-neraca-saldo',
            label: 'Neraca Saldo',
            route: '/akuntansi/neraca-saldo',
            page: 'akuntansi',
            subTab: 'jurnal',
            subView: 'neraca-saldo',
            roles: ['management', 'investor'],
          },
        ],
      },
      {
        id: 'acc-laporan-group',
        label: 'Laporan Keuangan',
        icon: FileSpreadsheet,
        roles: ['management', 'investor'],
        children: [
          {
            id: 'acc-laba-rugi',
            label: 'Laporan Laba Rugi',
            route: '/akuntansi/laba-rugi',
            page: 'akuntansi',
            subTab: 'ringkasan',
            subView: 'laba-rugi',
            roles: ['management', 'investor'],
          },
          {
            id: 'acc-neraca',
            label: 'Neraca',
            route: '/akuntansi/neraca',
            page: 'akuntansi',
            subTab: 'ringkasan',
            subView: 'neraca',
            roles: ['management', 'investor'],
          },
          {
            id: 'acc-arus-kas',
            label: 'Arus Kas',
            route: '/akuntansi/arus-kas',
            page: 'akuntansi',
            subTab: 'ringkasan',
            subView: 'arus-kas',
            roles: ['management', 'investor'],
          },
        ],
      },
      {
        id: 'acc-piutang',
        label: 'Piutang',
        route: '/akuntansi/piutang',
        page: 'akuntansi',
        subTab: 'piutang',
        icon: Receipt,
        roles: ['management', 'investor'],
      },
      {
        id: 'acc-utang',
        label: 'Utang',
        route: '/akuntansi/utang',
        page: 'akuntansi',
        subTab: 'utang',
        icon: Wallet,
        roles: ['management', 'investor'],
      },
      {
        id: 'acc-rekonsiliasi',
        label: 'Rekonsiliasi',
        route: '/akuntansi/rekonsiliasi',
        page: 'akuntansi',
        subTab: 'rekonsiliasi',
        icon: Scale,
        roles: ['management', 'investor'],
      },
      {
        id: 'acc-capex',
        label: 'CAPEX',
        route: '/akuntansi/capex',
        page: 'akuntansi',
        subTab: 'capex',
        icon: Layers,
        roles: ['management', 'investor'],
      },
      {
        id: 'acc-opex',
        label: 'OPEX',
        route: '/akuntansi/opex',
        page: 'akuntansi',
        subTab: 'opex',
        icon: ClipboardList,
        roles: ['management', 'investor'],
      },
      {
        id: 'acc-periode',
        label: 'Periode Akuntansi',
        route: '/akuntansi/periode',
        page: 'akuntansi',
        subTab: 'periode',
        icon: CalendarDays,
        roles: ['management', 'investor'],
      },
      {
        id: 'acc-pengaturan',
        label: 'Pengaturan Akuntansi',
        route: '/akuntansi/pengaturan',
        page: 'akuntansi',
        subTab: 'pengaturan',
        icon: SlidersHorizontal,
        roles: ['management'],
      },
    ],
  },

  // Seksi: ANALISIS & INVESTOR
  {
    id: 'statistik',
    label: 'Statistik',
    section: 'ANALISIS & INVESTOR',
    moduleKey: 'statistik',
    icon: TrendingUp,
    roles: ['management', 'pengelola', 'investor'],
    children: [
      {
        id: 'stat-ringkasan',
        label: 'Ringkasan Data',
        route: '/statistik/ringkasan',
        page: 'statistik',
        subTab: 'ringkasan',
        icon: Activity,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'stat-deskriptif',
        label: 'Statistik Deskriptif',
        route: '/statistik/deskriptif',
        page: 'statistik',
        subTab: 'deskriptif',
        icon: Calculator,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'stat-penjualan',
        label: 'Analisis Penjualan',
        route: '/statistik/penjualan',
        page: 'statistik',
        subTab: 'penjualan',
        icon: BarChart3,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'stat-bulanan',
        label: 'Tren Bulanan',
        route: '/statistik/bulanan',
        page: 'statistik',
        subTab: 'bulanan',
        icon: LineChart,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'stat-produksi',
        label: 'Analisis Produksi',
        route: '/statistik/produksi',
        page: 'statistik',
        subTab: 'produksi',
        icon: Sprout,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'stat-iklim',
        label: 'Iklim Kumbung',
        route: '/statistik/iklim',
        page: 'statistik',
        subTab: 'iklim',
        icon: Thermometer,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'stat-korelasi',
        label: 'Korelasi dan Tren',
        route: '/statistik/korelasi',
        page: 'statistik',
        subTab: 'korelasi',
        icon: GitFork,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'stat-keuangan',
        label: 'Keuangan dan Produktivitas',
        route: '/statistik/keuangan',
        page: 'statistik',
        subTab: 'keuangan',
        icon: Coins,
        roles: ['management', 'investor'],
      },
      {
        id: 'stat-grafik',
        label: 'Grafik',
        route: '/statistik/grafik',
        page: 'statistik',
        subTab: 'grafik',
        icon: PieChart,
        roles: ['management', 'pengelola', 'investor'],
      },
    ],
  },
  {
    id: 'bi-simulasi',
    label: 'BI & Simulasi',
    section: 'ANALISIS & INVESTOR',
    moduleKey: 'bi_simulasi',
    route: '/bi/simulasi',
    page: 'pemodal',
    subTab: 'proyeksi',
    icon: BarChart2,
    roles: ['management', 'investor'],
  },
  {
    id: 'investor-directory',
    label: 'Investor',
    section: 'ANALISIS & INVESTOR',
    moduleKey: 'investor',
    route: '/investor',
    page: 'investor',
    icon: Users,
    roles: ['management', 'investor'],
  },
  {
    id: 'profit-sharing',
    label: 'Profit Sharing',
    section: 'ANALISIS & INVESTOR',
    moduleKey: 'investor',
    route: '/profit-sharing',
    page: 'profit_sharing',
    icon: PieChart,
    roles: ['management', 'investor'],
  },

  // Seksi: SISTEM
  {
    id: 'master-data',
    label: 'Master Data',
    section: 'SISTEM',
    moduleKey: 'master_data',
    icon: Database,
    roles: ['management'],
    children: [
      {
        id: 'md-txType',
        label: 'Jenis Transaksi',
        route: '/master/txType',
        page: 'master',
        subTab: 'txType',
        icon: ArrowLeftRight,
        roles: ['management'],
      },
      {
        id: 'md-category',
        label: 'Kategori / Jenis',
        route: '/master/category',
        page: 'master',
        subTab: 'category',
        icon: Tags,
        roles: ['management'],
      },
      {
        id: 'md-salesType',
        label: 'Jenis Penjualan & Harga Standar',
        route: '/master/salesType',
        page: 'master',
        subTab: 'salesType',
        icon: Tag,
        roles: ['management'],
      },
      {
        id: 'md-paymentMethod',
        label: 'Metode Pembayaran',
        route: '/master/metode-pembayaran',
        page: 'master',
        subTab: 'paymentMethod',
        icon: CreditCard,
        roles: ['management'],
      },
      {
        id: 'md-paymentStatus',
        label: 'Status Pembayaran',
        route: '/master/status-pembayaran',
        page: 'master',
        subTab: 'paymentStatus',
        icon: FileCheck,
        roles: ['management'],
      },
      {
        id: 'md-asset',
        label: 'Daftar Aset (CAPEX)',
        route: '/master/asset',
        page: 'master',
        subTab: 'asset',
        icon: Building2,
        roles: ['management'],
      },
      {
        id: 'md-owner',
        label: 'Data Pemilik',
        route: '/master/pemilik',
        page: 'master',
        subTab: 'owner',
        icon: UserCheck,
        roles: ['management'],
      },
      {
        id: 'md-investor',
        label: 'Investor (Parameter Profit Sharing)',
        route: '/master/investor',
        page: 'master',
        subTab: 'investor',
        icon: Users,
        roles: ['management'],
      },
      {
        id: 'md-cycle',
        label: 'Siklus Produksi',
        route: '/master/cycle',
        page: 'master',
        subTab: 'cycle',
        icon: RefreshCw,
        roles: ['management'],
      },
      {
        id: 'md-worker',
        label: 'Data Pekerja',
        route: '/master/worker',
        page: 'master',
        subTab: 'worker',
        icon: Users,
        roles: ['management'],
      },
      {
        id: 'md-seller',
        label: 'Penjual',
        route: '/master/penjual',
        page: 'master',
        subTab: 'seller',
        icon: UserRoundCheck,
        roles: ['management'],
      },
      {
        id: 'md-customer',
        label: 'Data Pelanggan',
        route: '/master/customer',
        page: 'master',
        subTab: 'customer',
        icon: Users,
        roles: ['management'],
      },
      {
        id: 'md-vendor',
        label: 'Data Vendor',
        route: '/master/vendor',
        page: 'master',
        subTab: 'vendor',
        icon: Truck,
        roles: ['management'],
      },
      {
        id: 'md-product',
        label: 'Data Produk',
        route: '/master/product',
        page: 'master',
        subTab: 'product',
        icon: Boxes,
        roles: ['management'],
      },
      {
        id: 'md-unit',
        label: 'Satuan',
        route: '/master/satuan',
        page: 'master',
        subTab: 'unit',
        icon: Ruler,
        roles: ['management'],
      },
    ],
  },
  {
    id: 'pengaturan-tata-kelola',
    label: 'Pengaturan & Tata Kelola',
    section: 'SISTEM',
    moduleKey: 'pengaturan',
    icon: Settings,
    roles: ['management', 'pengelola', 'investor'],
    children: [
      {
        id: 'cfg-workspace',
        label: 'Pengaturan Workspace',
        route: '/pengaturan/workspace',
        page: 'master',
        subTab: 'settings',
        icon: SlidersHorizontal,
        roles: ['management'],
      },
      {
        id: 'cfg-template-invoice',
        label: 'Template Invoice',
        route: '/pengaturan/template-invoice',
        page: 'template_invoice',
        icon: ReceiptText,
        roles: ['management'],
      },
      {
        id: 'cfg-template-dokumen',
        label: 'Template Dokumen',
        route: '/pengaturan/template-dokumen',
        page: 'template_dokumen',
        icon: FileText,
        roles: ['management'],
      },
      {
        id: 'cfg-pembayaran-qris',
        label: 'Pembayaran QRIS',
        route: '/pengaturan/pembayaran-qris',
        page: 'pembayaran_qris',
        icon: QrCode,
        roles: ['management'],
      },
      {
        id: 'cfg-format-angka',
        label: 'Format Angka & Desimal',
        route: '/pengaturan/format-angka',
        page: 'format_angka',
        icon: Hash,
        roles: ['management'],
      },
      {
        id: 'cfg-members',
        label: 'Manajemen Anggota / RBAC',
        route: '/pengaturan/anggota',
        page: 'master',
        subTab: 'members',
        icon: Users,
        roles: ['management'],
      },
      {
        id: 'cfg-backup',
        label: 'Manajemen Data',
        route: '/pengaturan/manajemen-data',
        page: 'master',
        subTab: 'backup',
        icon: HardDriveDownload,
        roles: ['management'],
      },
      {
        id: 'cfg-audit',
        label: 'Audit Trail',
        route: '/pengaturan/audit',
        page: 'master',
        subTab: 'audit',
        icon: History,
        roles: ['management'],
      },
      {
        id: 'cfg-modules',
        label: 'Modul Opsional',
        route: '/pengaturan/modul-opsional',
        page: 'master',
        subTab: 'settings',
        icon: Puzzle,
        roles: ['management'],
      },
      {
        id: 'cfg-google-drive',
        label: 'Google Drive & Arsip',
        route: '/pengaturan/google-drive',
        page: 'drive',
        icon: HardDrive,
        roles: ['management', 'pengelola', 'investor'],
      },
      {
        id: 'cfg-guide',
        label: 'Panduan & Portal Mitra',
        route: '/panduan',
        page: 'panduan',
        icon: HelpCircle,
        roles: ['management', 'pengelola', 'investor'],
      },
    ],
  },
];

export function filterNavTreeByRole(
  nodes: NavNode[],
  role: Role,
  isSuperAdmin: boolean,
  enabledModules?: ModuleFlagKey[]
): NavNode[] {
  const allowedSet =
    !isSuperAdmin && Array.isArray(enabledModules) && enabledModules.length > 0
      ? new Set<ModuleFlagKey>(enabledModules)
      : null;

  const result: NavNode[] = [];
  for (const node of nodes) {
    if (node.superAdminOnly && !isSuperAdmin) continue;
    if (!node.roles.includes(role)) continue;
    if (allowedSet && node.moduleKey && !allowedSet.has(node.moduleKey)) continue;

    if (node.children && node.children.length > 0) {
      const filteredChildren = filterNavTreeByRole(
        node.children,
        role,
        isSuperAdmin,
        enabledModules
      );
      if (filteredChildren.length > 0) {
        result.push({ ...node, children: filteredChildren });
      }
    } else {
      result.push(node);
    }
  }
  return result;
}

export function getModuleKeyForRoute(
  nodes: NavNode[],
  route: string,
  inheritedModule?: ModuleFlagKey
): ModuleFlagKey | undefined {
  for (const node of nodes) {
    const mod = node.moduleKey ?? inheritedModule;
    if (node.route === route) return mod;
    if (node.children) {
      const found = getModuleKeyForRoute(node.children, route, mod);
      if (found) return found;
    }
  }
  return undefined;
}

export function findFirstAllowedRoute(nodes: NavNode[]): string {
  for (const node of nodes) {
    if (node.route) return node.route;
    if (node.children) {
      const found = findFirstAllowedRoute(node.children);
      if (found) return found;
    }
  }
  return '/dashboard';
}

export function findNavNodeByRoute(nodes: NavNode[], route: string): NavNode | null {
  for (const node of nodes) {
    if (node.route === route) return node;
    if (node.children) {
      const found = findNavNodeByRoute(node.children, route);
      if (found) return found;
    }
  }
  return null;
}

export function findAncestorIdsByRoute(
  nodes: NavNode[],
  route: string,
  trail: string[] = []
): string[] {
  for (const node of nodes) {
    if (node.route === route) return trail;
    if (node.children) {
      const found = findAncestorIdsByRoute(node.children, route, [...trail, node.id]);
      if (found.length > 0) return found;
    }
  }
  return [];
}

export function resolveDefaultRouteForPage(page: ActivePage): string {
  switch (page) {
    case 'dashboard':
      return '/dashboard';
    case 'statistik':
      return '/statistik/ringkasan';
    case 'akuntansi':
      return '/akuntansi/ringkasan';
    case 'transaksi':
      return '/akuntansi/input-transaksi';
    case 'operasional':
    case 'produksi':
      return '/operasional/panen';
    case 'iklim':
      return '/operasional/iklim';
    case 'absen':
      return '/operasional/absen';
    case 'pemodal':
    case 'investor':
      return '/investor';
    case 'profit':
    case 'profit_sharing':
      return '/profit-sharing';
    case 'penjualan':
      return '/penjualan/invoice';
    case 'kwitansi':
      return '/penjualan/kwitansi';
    case 'master':
      return '/master/cycle';
    case 'template_invoice':
      return '/pengaturan/template-invoice';
    case 'template_dokumen':
      return '/pengaturan/template-dokumen';
    case 'pembayaran_qris':
      return '/pengaturan/pembayaran-qris';
    case 'format_angka':
      return '/pengaturan/format-angka';
    case 'panduan':
      return '/panduan';
    case 'farmo_ai':
      return '/farmo-ai';
    case 'kalender':
      return '/operasional/kalender';
    case 'drive':
      return '/pengaturan/google-drive';
    case 'mitra':
      return '/founder-control-center';
    default:
      return '/dashboard';
  }
}
