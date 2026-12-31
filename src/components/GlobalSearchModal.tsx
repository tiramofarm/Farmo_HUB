import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Fuse, { type FuseResultMatch } from 'fuse.js';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeftRight,
  Building2,
  Compass,
  CornerDownLeft,
  Database,
  Search,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { ActivePage, Role, WorkspaceData } from '../types';
import { formatDateID, formatIDR } from '../utils/format';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { EASE_IOS, SPRING_TACTILE, STAGGER_CONTAINER, STAGGER_ITEM } from '../utils/motion';

export type SearchCategory =
  | 'Menu'
  | 'Transaksi'
  | 'Mitra & Pelanggan'
  | 'Produk & Master'
  | 'Pekerja & Pemodal';

interface SearchEntry {
  id: string;
  category: SearchCategory;
  title: string;
  subtitle: string;
  metaRight?: string;
  keywords: string;
  targetPage: ActivePage;
  targetRoute?: string;
}

interface IndexedResult {
  item: SearchEntry;
  matches?: readonly FuseResultMatch[];
}

interface GlobalSearchModalProps {
  open: boolean;
  onClose: () => void;
  data: WorkspaceData;
  role: Role;
  isSuperAdmin: boolean;
  currentInvestorId: string;
  onNavigate: (page: ActivePage) => void;
  onNavigateRoute?: (route: string) => void;
}

function highlightText(
  text: string,
  matches: readonly FuseResultMatch[] | undefined,
  keyName: string
): ReactNode {
  if (!matches || !text) return text;
  const match = matches.find((m) => m.key === keyName);
  if (!match || !match.indices || match.indices.length === 0) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;

  for (const [start, end] of match.indices) {
    if (start > cursor) {
      nodes.push(text.slice(cursor, start));
    }
    nodes.push(
      <mark
        key={`${start}-${end}`}
        className="bg-[#D98A36]/25 text-[#07110B] font-semibold rounded px-0.5"
      >
        {text.slice(start, end + 1)}
      </mark>
    );
    cursor = end + 1;
  }

  if (cursor < text.length) {
    nodes.push(text.slice(cursor));
  }
  return nodes;
}

const MENU_DIRECTORY: Array<{
  page: ActivePage;
  route?: string;
  title: string;
  subtitle: string;
  keywords: string;
  roles: Role[];
  superAdminOnly?: boolean;
}> = [
  {
    page: 'dashboard',
    title: 'Dashboard',
    subtitle: '10 kartu KPI interaktif (Omset, Pengeluaran, CAPEX, Modal, Laba, Kas, Upah, Produksi, Penjualan, OPEX) & Grafik Indikator',
    keywords: 'dashboard kpi omzet kas laba rugi capex opex modal upah panen indikator',
    roles: ['management', 'pengelola', 'investor'],
  },
  {
    page: 'statistik',
    title: 'Statistik & Analitik',
    subtitle: '9 sub-modul: Ringkasan, Statistik Deskriptif, Analisis Penjualan, Tren Bulanan, Produksi, Iklim, Korelasi Pearson & Grafik',
    keywords: 'statistik analitik deskriptif mean median standar deviasi korelasi pearson tren bulanan grafik scatter',
    roles: ['management', 'pengelola', 'investor'],
  },
  {
    page: 'akuntansi',
    title: 'Akuntansi Terintegrasi',
    subtitle: '10 sub-modul: Neraca, Transaksi 9 Kode, Jurnal & Buku Besar, Piutang, Utang, Rekonsiliasi, CAPEX, OPEX, Tutup Buku & COA',
    keywords: 'akuntansi neraca jurnal umum buku besar ledger piutang utang aging rekonsiliasi capex opex tutup buku periode coa mapping akun',
    roles: ['management', 'investor'],
  },
  {
    page: 'operasional',
    title: 'Operasional & Budidaya Hulu–Hilir',
    subtitle: 'Panen Grading A/B/BS, Forecast 7 Hari, Pre-Order, Batch Rak & Kontaminasi, Iklim CSV, SOP, Absen, Baglog Mandiri, Olahan & Inventaris',
    keywords: 'operasional budidaya panen grading grade a b bs susut forecast pre-order po batch rak baglog kontaminasi trichoderma iklim suhu rh csv sop sanitasi misting absen upah baglog mandiri olahan krispi inventaris servis',
    roles: ['management', 'pengelola', 'investor'],
  },
  {
    page: 'transaksi',
    title: 'Input Transaksi (9 Kode)',
    subtitle: 'Pusat pencatatan PJL, OPX, CPX, MDL, PMD, UTG, PTG, KSB, REK',
    keywords: 'transaksi input jurnal kas masuk keluar utang piutang modal kasbon',
    roles: ['management', 'pengelola'],
  },
  {
    page: 'kwitansi',
    route: '/penjualan/kwitansi',
    title: 'Kwitansi Pembayaran Resmi',
    subtitle: 'Bukti sah pembayaran DP, sebagian & pelunasan terhubung otomatis ke Invoice, Piutang & Saldo Kas',
    keywords: 'kwitansi kwt bukti bayar terbilang pelunasan dp sebagian cetak a5 png pdf wa',
    roles: ['management', 'pengelola', 'investor'],
  },
  {
    page: 'investor',
    route: '/investor',
    title: 'Investor & Kepemilikan Modal',
    subtitle: 'Direktori investor, porsi kepemilikan baglog, riwayat MDL/PMD & template perjanjian Waterfall',
    keywords: 'investor pemodal kepemilikan baglog modal mdl pmd perjanjian parameter',
    roles: ['management', 'investor'],
  },
  {
    page: 'profit_sharing',
    route: '/profit-sharing',
    title: 'Profit Sharing (Waterfall, What-If & Tutup Buku)',
    subtitle: 'Kalkulator 5 sakelar potongan Waterfall, simulasi Skema A vs B, tutup buku PMD & tanda tangan digital',
    keywords: 'profit sharing bagi hasil waterfall opex cadangan baglog capex zakat what if simulasi tutup buku snapshot pmd tanda tangan',
    roles: ['management', 'investor'],
  },
  {
    page: 'pemodal',
    route: '/bi/simulasi',
    title: 'BI & Simulasi Proyeksi Kas 14–30 Hari',
    subtitle: 'Proyeksi Arus Kas 14–30 Hari, Kalkulator Harga & Diskon',
    keywords: 'bi simulasi proyeksi kas cashflow 14 hari 30 hari harga diskon',
    roles: ['management', 'investor'],
  },
  {
    page: 'master',
    title: 'Master Data, Modul Opsional, Audit Trail & Arsip',
    subtitle: 'Siklus, COA, Mapping, Satuan, Toggle Modul Opsional, Audit Trail Log Aktivitas, Backup Excel/JSON & Arsip Siklus',
    keywords: 'master data coa mapping satuan unit pelanggan vendor produk aset pekerja modul opsional audit trail log aktivitas backup excel json arsip siklus snapshot',
    roles: ['management'],
  },
  {
    page: 'master',
    route: '/master/penjual',
    title: 'Master Data · Penjual',
    subtitle: 'Kelola daftar penjual / sales / petugas transaksi (terpisah dari Data Pekerja kumbung)',
    keywords: 'penjual sales petugas transaksi reseller pnj master data',
    roles: ['management'],
  },
  {
    page: 'master',
    route: '/master/satuan',
    title: 'Master Data · Satuan',
    subtitle: 'Kelola daftar satuan (Kg, Pcs, Pack, Baglog, Liter, Gram) tersinkronisasi otomatis ke seluruh modul',
    keywords: 'satuan unit pengukuran kg kilogram pcs pack baglog liter gram paket hari bulan stn master data',
    roles: ['management'],
  },
  {
    page: 'panduan',
    title: 'Panduan Peran & Portal Pengumuman Mitra',
    subtitle: 'Pengumuman resmi ekosistem FARMO HUB, alur kerja peran & kamus 9 kode',
    keywords: 'panduan bantuan tutorial pengumuman info mitra portal cara pakai kode transaksi',
    roles: ['management', 'pengelola', 'investor'],
  },
  {
    page: 'mitra',
    title: 'Panel Super Admin (Mitra, Landing & Pengumuman)',
    subtitle: 'Persetujuan mitra, aktivasi WA, foto hero Landing Page & terbitkan Pengumuman Mitra',
    keywords: 'mitra petani super admin approve pending whatsapp registrasi foto landing page hero pengumuman siaran',
    roles: ['management'],
    superAdminOnly: true,
  },
];

const QUICK_SUGGESTIONS = ['jmr trm', 'bandr', 'baglog', 'satuan', 'audit'];

export function GlobalSearchModal({
  open,
  onClose,
  data,
  role,
  isSuperAdmin,
  currentInvestorId,
  onNavigate,
  onNavigateRoute,
}: GlobalSearchModalProps) {
  const [rawQuery, setRawQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  useBodyScrollLock(open);

  // Debounce 120ms per specification
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(rawQuery.trim());
    }, 120);
    return () => window.clearTimeout(timer);
  }, [rawQuery]);

  // Reset state when opened
  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setRawQuery('');
      setDebouncedQuery('');
    }
  }, [open]);

  // Build RBAC-safe searchable index client-side (0 Firestore reads)
  const entries = useMemo<SearchEntry[]>(() => {
    const list: SearchEntry[] = [];

    // 1. Menu Navigasi
    MENU_DIRECTORY.forEach((m) => {
      if (m.superAdminOnly && !isSuperAdmin) return;
      if (!m.roles.includes(role)) return;
      list.push({
        id: `menu-${m.page}-${m.route || 'root'}`,
        category: 'Menu',
        title: m.title,
        subtitle: m.subtitle,
        keywords: m.keywords,
        targetPage: m.page,
        targetRoute: m.route,
      });
    });

    // 2. Transaksi (filtered for pengelola)
    data.transactions.forEach((t) => {
      if (role === 'pengelola' && !['PJL', 'OPX'].includes(t.txCode)) return;
      list.push({
        id: `tx-${t.id}`,
        category: 'Transaksi',
        title: `${t.description}`,
        subtitle: `${t.txCode} · ${t.counterparty} · ${formatDateID(t.date)}${
          t.invoiceNumber ? ` · ${t.invoiceNumber}` : ''
        }`,
        metaRight: formatIDR(t.total),
        keywords: `${t.txNumber} ${t.txCode} ${t.category} ${t.salesChannel} ${t.productName} ${t.counterparty} ${t.cycleId}`,
        targetPage: t.txCode === 'PJL' ? 'penjualan' : role === 'investor' ? 'akuntansi' : 'transaksi',
      });
    });

    // 3. Master Data (Pelanggan, Vendor, Produk, Aset, Pekerja, Pemodal, Siklus, COA)
    data.masterItems.forEach((m) => {
      if (m.kind === 'worker' && role === 'investor') return;
      if (m.kind === 'investor' && role === 'investor' && m.id !== currentInvestorId) return;

      let category: SearchCategory = 'Produk & Master';
      let targetPage: ActivePage = role === 'management' ? 'master' : 'dashboard';

      if (m.kind === 'customer' || m.kind === 'vendor') {
        category = 'Mitra & Pelanggan';
        targetPage = role === 'management' ? 'master' : 'penjualan';
      } else if (m.kind === 'worker') {
        category = 'Pekerja & Pemodal';
        targetPage = 'absen';
      } else if (m.kind === 'investor') {
        category = 'Pekerja & Pemodal';
        targetPage = role === 'pengelola' ? 'dashboard' : 'investor';
      } else if (m.kind === 'cycle') {
        category = 'Produk & Master';
        targetPage = 'produksi';
      } else if (m.kind === 'salesType') {
        category = 'Produk & Master';
        targetPage = 'penjualan';
      } else if (m.kind === 'owner') {
        category = 'Pekerja & Pemodal';
        targetPage = role === 'management' ? 'master' : 'dashboard';
      }

      list.push({
        id: `master-${m.id}`,
        category,
        title: m.name,
        subtitle: `${m.code} · ${m.kind.toUpperCase()}`,
        keywords: `${m.code} ${m.name} ${Object.values(m.meta).join(' ')}`,
        targetPage,
      });
    });

    // 3B. Master Data Satuan (Units)
    if (role === 'management') {
      (data.units || []).forEach((u) => {
        list.push({
          id: `unit-${u.id}`,
          category: 'Produk & Master',
          title: `${u.name} (${u.symbol})`,
          subtitle: `${u.code} · SATUAN${u.category ? ` · ${u.category}` : ''}${!u.isActive ? ' · Nonaktif' : ''}`,
          keywords: `satuan unit ${u.code} ${u.name} ${u.symbol} ${u.category || ''}`,
          targetPage: 'master',
          targetRoute: '/master/satuan',
        });
      });

      // 3C. Master Data Penjual (Sellers)
      (data.sellers || []).forEach((s) => {
        list.push({
          id: `seller-${s.id}`,
          category: 'Pekerja & Pemodal',
          title: s.name,
          subtitle: `${s.code} · PENJUAL${s.roleLabel ? ` · ${s.roleLabel}` : ''}${!s.isActive ? ' · Nonaktif' : ''}`,
          keywords: `penjual sales petugas ${s.code} ${s.name} ${s.roleLabel || ''} ${s.phone || ''}`,
          targetPage: 'master',
          targetRoute: '/master/penjual',
        });
      });
    }

    // 3D. Invoice Gabungan
    (data.invoices || []).forEach((inv) => {
      list.push({
        id: `invoice-${inv.id}`,
        category: 'Transaksi',
        title: `Invoice ${inv.invoiceNumber} — ${inv.customerName}`,
        subtitle: `Gabungan ${inv.items.length} transaksi · ${formatDateID(inv.dateFrom)}${
          inv.dateTo && inv.dateTo !== inv.dateFrom ? ` – ${formatDateID(inv.dateTo)}` : ''
        } · ${inv.paymentStatus}`,
        metaRight: formatIDR(inv.totalAmount),
        keywords: `invoice gabungan tagihan ${inv.invoiceNumber} ${inv.customerName} ${inv.sellerNames.join(' ')} ${inv.paymentStatus}`,
        targetPage: 'penjualan',
        targetRoute: '/penjualan/invoice',
      });
    });

    // 3E. Kwitansi Pembayaran Resmi
    (data.receipts || []).forEach((r) => {
      list.push({
        id: `receipt-${r.id}`,
        category: 'Transaksi',
        title: `Kwitansi ${r.receiptNumber} — ${r.customerName}`,
        subtitle: `Ref ${r.invoiceNumber || '-'} · ${r.paymentType} · ${formatDateID(r.paymentDate)}`,
        metaRight: formatIDR(r.amountPaid),
        keywords: `kwitansi kwt ${r.receiptNumber} ${r.invoiceNumber} ${r.customerName} ${r.paymentType} ${r.paymentMethodName} ${r.description}`,
        targetPage: 'kwitansi',
        targetRoute: '/penjualan/kwitansi',
      });
    });

    // 3F. Snapshot Profit Sharing (RBAC-filtered for investor)
    if (role !== 'pengelola') {
      (data.profitSharingSnapshots || []).forEach((snap) => {
        if (role === 'investor' && snap.investorId !== currentInvestorId) return;
        list.push({
          id: `ps-${snap.id}`,
          category: 'Pekerja & Pemodal',
          title: `Profit Sharing ${snap.investorName} (${snap.periodLabel})`,
          subtitle: `${snap.status} · Kepemilikan ${snap.ownershipPct.toFixed(1)}%${snap.pmdTxNumber ? ` · ${snap.pmdTxNumber}` : ''}`,
          metaRight: formatIDR(snap.netPayableToInvestor),
          keywords: `profit sharing bagi hasil snapshot tutup buku ${snap.investorName} ${snap.investorCode} ${snap.periodLabel} ${snap.status} ${snap.pmdTxNumber || ''}`,
          targetPage: 'profit_sharing',
          targetRoute: '/profit-sharing',
        });
      });
    }

    // 4. Batch Baglog & Rak Kumbung
    (data.baglogBatches || []).forEach((b) => {
      list.push({
        id: `batch-${b.id}`,
        category: 'Produk & Master',
        title: `Batch ${b.code} (${b.rackCode})`,
        subtitle: `${b.supplier} · Flush ${b.flushNumber} · ${b.baglogCount} baglog (${b.status})`,
        keywords: `${b.code} ${b.rackCode} ${b.supplier} ${b.cycleId} baglog batch rak flush`,
        targetPage: 'operasional',
      });
    });

    // 5. Pre-Order Pelanggan
    if (role !== 'investor') {
      (data.preOrders || []).forEach((po) => {
        list.push({
          id: `po-${po.id}`,
          category: 'Mitra & Pelanggan',
          title: `PO ${po.customerName} (${po.qtyKg} KG ${po.grade})`,
          subtitle: `Kirim ${formatDateID(po.deliveryDate)} · Status ${po.status}`,
          metaRight: formatIDR(po.qtyKg * po.unitPrice),
          keywords: `preorder po ${po.customerName} ${po.grade} ${po.status} kirim`,
          targetPage: 'operasional',
        });
      });
    }

    return list;
  }, [
    data.transactions,
    data.masterItems,
    data.units,
    data.sellers,
    data.invoices,
    data.baglogBatches,
    data.preOrders,
    role,
    isSuperAdmin,
    currentInvestorId,
  ]);

  const fuse = useMemo(
    () =>
      new Fuse(entries, {
        keys: [
          { name: 'title', weight: 0.5 },
          { name: 'subtitle', weight: 0.25 },
          { name: 'keywords', weight: 0.25 },
        ],
        threshold: 0.35,
        ignoreLocation: true,
        minMatchCharLength: 2,
        includeMatches: true,
      }),
    [entries]
  );

  const results = useMemo<IndexedResult[]>(() => {
    if (!debouncedQuery) {
      return entries
        .filter((e) => e.category === 'Menu')
        .slice(0, 8)
        .map((item) => ({ item }));
    }
    if (debouncedQuery.length < 2) {
      const q = debouncedQuery.toLowerCase();
      return entries
        .filter(
          (e) =>
            e.title.toLowerCase().includes(q) ||
            e.subtitle.toLowerCase().includes(q) ||
            e.keywords.toLowerCase().includes(q)
        )
        .slice(0, 14)
        .map((item) => ({ item }));
    }
    return fuse
      .search(debouncedQuery, { limit: 16 })
      .map((r) => ({ item: r.item, matches: r.matches }));
  }, [debouncedQuery, entries, fuse]);

  // Group results by category while keeping flat index order for ArrowUp/ArrowDown
  const grouped = useMemo(() => {
    const order: SearchCategory[] = [
      'Menu',
      'Transaksi',
      'Mitra & Pelanggan',
      'Produk & Master',
      'Pekerja & Pemodal',
    ];
    const groups: Array<{ category: SearchCategory; items: Array<{ res: IndexedResult; flatIdx: number }> }> = [];
    let flatIdx = 0;

    for (const cat of order) {
      const catMatches = results.filter((r) => r.item.category === cat);
      if (catMatches.length > 0) {
        groups.push({
          category: cat,
          items: catMatches.map((res) => ({ res, flatIdx: flatIdx++ })),
        });
      }
    }
    return { groups, flatList: groups.flatMap((g) => g.items.map((x) => x.res)) };
  }, [results]);

  useEffect(() => {
    setActiveIndex(0);
  }, [debouncedQuery]);

  // Keyboard navigation inside modal
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      const total = grouped.flatList.length;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' && total > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % total);
      } else if (e.key === 'ArrowUp' && total > 0) {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + total) % total);
      } else if (e.key === 'Enter' && total > 0) {
        e.preventDefault();
        const selected = grouped.flatList[activeIndex];
        if (selected) {
          if (selected.item.targetRoute && onNavigateRoute) {
            onNavigateRoute(selected.item.targetRoute);
          } else {
            onNavigate(selected.item.targetPage);
          }
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, grouped.flatList, activeIndex, onNavigate, onNavigateRoute, onClose]);

  const categoryIcon = (cat: SearchCategory) => {
    switch (cat) {
      case 'Menu':
        return <Compass className="w-3.5 h-3.5 text-[#0B5D2A]" />;
      case 'Transaksi':
        return <ArrowLeftRight className="w-3.5 h-3.5 text-[#D98A36]" />;
      case 'Mitra & Pelanggan':
        return <Building2 className="w-3.5 h-3.5 text-[#15803D]" />;
      case 'Pekerja & Pemodal':
        return <Users className="w-3.5 h-3.5 text-[#0B5D2A]" />;
      default:
        return <Database className="w-3.5 h-3.5 text-[#54675B]" />;
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="global-search-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: EASE_IOS }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4 bg-[#07110B]/50 backdrop-blur-sm overscroll-contain"
          onClick={onClose}
        >
          <motion.div
            key="global-search-dialog"
            initial={{ opacity: 0, scale: 0.96, y: -12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -8 }}
            transition={{ duration: 0.25, ease: EASE_IOS }}
            className="w-full max-w-2xl bg-white/95 backdrop-blur-xl border border-[#E2E8E5] rounded-3xl shadow-[0_24px_64px_rgba(7,17,11,0.22)] overflow-hidden flex flex-col max-h-[76vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Search Input Bar */}
            <div className="flex items-center gap-3 px-5 py-4 border-b border-[#E2E8E5] shrink-0">
              <Search className="w-5 h-5 text-[#0B5D2A] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={rawQuery}
                onChange={(e) => setRawQuery(e.target.value)}
                placeholder='Cari transaksi, pelanggan, produk, menu... (coba "jmr trm" atau "bandr")'
                className="flex-1 text-sm sm:text-base text-[#111C15] placeholder:text-[#8A9B90] bg-transparent focus:outline-none"
              />
              {rawQuery && (
                <button
                  type="button"
                  onClick={() => setRawQuery('')}
                  className="p-1.5 rounded-lg text-[#6B7E72] hover:text-[#111C15] hover:bg-[#F2F6F4]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <kbd className="hidden sm:inline-flex items-center px-2 py-1 text-[11px] font-mono text-[#627569] bg-[#F6F8F7] border border-[#E2E8E5] rounded-lg">
                ESC
              </kbd>
            </div>

            {/* Live Suggestions Body */}
            <div className="overflow-y-auto overscroll-contain p-3 flex-1">
              {grouped.groups.length > 0 ? (
                <motion.div
                  key={debouncedQuery || 'default'}
                  variants={STAGGER_CONTAINER}
                  initial="hidden"
                  animate="visible"
                  className="space-y-4"
                >
                  {grouped.groups.map((group) => (
                    <div key={group.category}>
                      <div className="px-3 py-1.5 flex items-center gap-2 text-[11px] font-semibold text-[#627569]">
                        {categoryIcon(group.category)}
                        <span>{group.category}</span>
                      </div>
                      <div className="space-y-0.5">
                        {group.items.map(({ res, flatIdx }) => {
                          const isSelected = flatIdx === activeIndex;
                          return (
                            <motion.button
                              key={res.item.id}
                              variants={STAGGER_ITEM}
                              type="button"
                              onMouseEnter={() => setActiveIndex(flatIdx)}
                              onClick={() => {
                                if (res.item.targetRoute && onNavigateRoute) {
                                  onNavigateRoute(res.item.targetRoute);
                                } else {
                                  onNavigate(res.item.targetPage);
                                }
                                onClose();
                              }}
                              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-2xl text-left transition-colors ${
                                isSelected
                                  ? 'bg-[#0B5D2A]/10 text-[#07110B]'
                                  : 'hover:bg-[#F6F8F7] text-[#111C15]'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-medium truncate">
                                  {highlightText(res.item.title, res.matches, 'title')}
                                </div>
                                <div className="text-xs text-[#627569] truncate">
                                  {highlightText(res.item.subtitle, res.matches, 'subtitle')}
                                </div>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0">
                                {res.item.metaRight && (
                                  <span className="font-mono tabular-nums text-xs font-semibold text-[#0B5D2A]">
                                    {res.item.metaRight}
                                  </span>
                                )}
                                {isSelected && (
                                  <CornerDownLeft className="w-3.5 h-3.5 text-[#0B5D2A]" />
                                )}
                              </div>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </motion.div>
              ) : (
                <div className="py-10 px-6 text-center">
                  <div className="w-11 h-11 rounded-2xl bg-[#F6F8F7] border border-[#E2E8E5] text-[#627569] flex items-center justify-center mx-auto mb-3">
                    <Sparkles className="w-5 h-5 text-[#D98A36]" />
                  </div>
                  <div className="text-sm font-semibold text-[#111C15]">
                    Tidak ditemukan hasil untuk "{debouncedQuery}"
                  </div>
                  <p className="text-xs text-[#627569] mt-1 max-w-sm mx-auto">
                    Pencarian FamoHUB toleran terhadap typo. Coba kata kunci pendek seperti:
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    {QUICK_SUGGESTIONS.map((q) => (
                      <motion.button
                        key={q}
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRING_TACTILE}
                        onClick={() => setRawQuery(q)}
                        className="px-3 py-1.5 rounded-xl bg-[#F6F8F7] hover:bg-[#0B5D2A]/10 border border-[#E2E8E5] text-xs font-medium text-[#0B5D2A] transition-colors"
                      >
                        {q}
                      </motion.button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Keyboard Hints */}
            <div className="px-5 py-2.5 bg-[#F6F8F7] border-t border-[#E2E8E5] flex items-center justify-between text-[11px] text-[#627569]">
              <div className="flex items-center gap-3">
                <span>↑↓ Navigasi</span>
                <span>↵ Buka</span>
                <span>Esc Tutup</span>
              </div>
              <span>Pencarian Fuzzy Instan · Hemat Kuota Spark</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
