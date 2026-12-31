import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Coins,
  History,
  Lock,
  MessageCircle,
  PieChart,
  Sliders,
  Sprout,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  MasterItem,
  ProfitSharingWaterfallConfig,
  Role,
  Transaction,
  WorkspaceData,
} from '../types';
import { computeProfitSharing } from '../utils/accounting';
import {
  extractInvestorWaterfallConfig,
  serializeWaterfallConfigToMeta,
} from '../utils/profitSharingEngine';
import { formatDateID, formatIDR, formatInteger, parseLocalizedDecimal } from '../utils/format';
import { CheckToggle } from '../components/CheckToggle';
import { Modal } from '../components/Modal';
import { RippleButton } from '../components/RippleButton';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { CompactFilterToolbar, type CompactSortOption } from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { isWithinDateRange } from '../utils/dateFilterHelper';
import { WhatsAppPreviewModal, type WhatsAppPreviewPayload } from '../components/WhatsAppPreviewModal';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { notify } from '../components/ToastHost';
import { SPRING_TACTILE } from '../utils/motion';

const INVESTOR_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'capital_desc', label: 'Modal Aktual Tertinggi', subtitle: 'Terbesar dulu' },
  { value: 'capital_asc', label: 'Modal Aktual Terendah', subtitle: 'Terkecil dulu' },
  { value: 'ownership_desc', label: 'Kepemilikan Tertinggi', subtitle: '% saham' },
  { value: 'roi_desc', label: 'Realisasi Return Tertinggi', subtitle: 'ROI %' },
  { value: 'name_asc', label: 'Nama Investor A–Z', subtitle: 'Alfabetis' },
];

interface InvestorsPageProps {
  data: WorkspaceData;
  role: Role;
  currentInvestorId: string;
  onSaveMasterItem?: (item: MasterItem, isNew: boolean) => Promise<void>;
  onNavigateRoute?: (route: string) => void;
}

export function InvestorsPage({
  data,
  role,
  currentInvestorId,
  onSaveMasterItem,
  onNavigateRoute,
}: InvestorsPageProps) {
  const [configModalInvestor, setConfigModalInvestor] = useState<MasterItem | null>(null);
  const [draftConfig, setDraftConfig] = useState<ProfitSharingWaterfallConfig | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);

  const [ledgerInvestor, setLedgerInvestor] = useState<MasterItem | null>(null);
  const [waPreview, setWaPreview] = useState<WhatsAppPreviewPayload | null>(null);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('capital_desc');
  const [filterInvestorId, setFilterInvestorId] = useState('ALL');
  const [filterAccountStatus, setFilterAccountStatus] = useState('ACTIVE');
  const [filterCycle, setFilterCycle] = useState('ALL');
  const [filterScheme, setFilterScheme] = useState('ALL');
  const [filterReturnStatus, setFilterReturnStatus] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle'),
    [data.masterItems]
  );

  const investors = useMemo(() => {
    const all = data.masterItems.filter((m) => m.kind === 'investor');
    if (role === 'investor') {
      return currentInvestorId ? all.filter((i) => i.id === currentInvestorId) : [];
    }
    return all;
  }, [data.masterItems, role, currentInvestorId]);

  const scopedTransactions = useMemo(
    () =>
      data.transactions.filter((t) => {
        if (filterCycle !== 'ALL' && t.cycleId !== filterCycle) return false;
        if (!isWithinDateRange(t.date, dateFrom, dateTo)) return false;
        return true;
      }),
    [data.transactions, filterCycle, dateFrom, dateTo]
  );

  const psAll = useMemo(
    () => computeProfitSharing(scopedTransactions, data.masterItems, data.settings),
    [scopedTransactions, data.masterItems, data.settings]
  );

  // Build enriched directory rows
  const directoryRows = useMemo(() => {
    return investors.map((inv) => {
      const psRow = psAll.rows.find((r) => r.investorId === inv.id);
      const matchTx = (t: Transaction) =>
        t.investorId === inv.id ||
        t.investorId === inv.code ||
        t.counterparty.trim().toLowerCase() === inv.name.trim().toLowerCase();

      const mdlTxs = scopedTransactions.filter((t) => t.txCode === 'MDL' && matchTx(t));
      const pmdTxs = scopedTransactions.filter((t) => t.txCode === 'PMD' && matchTx(t));

      const actualCapital = mdlTxs.reduce((s, t) => s + (Number(t.total) || 0), 0);
      const returnedPmd = pmdTxs.reduce((s, t) => s + (Number(t.total) || 0), 0);
      const agreedCapital = Number(inv.meta.agreedCapital || 0);
      const baglogCount = Number(inv.meta.baglogCount || 0);
      const cfg = extractInvestorWaterfallConfig(inv, data.settings);
      const phone = String(inv.meta.phone || inv.meta.whatsapp || '').trim();

      return {
        master: inv,
        code: inv.code,
        name: inv.name,
        phone,
        active: inv.active !== false,
        baglogCount,
        agreedCapital,
        actualCapital,
        returnedPmd,
        capitalVariance: actualCapital - agreedCapital,
        ownershipPct: psRow?.ownershipPct || 0,
        estimatedProfitShare: psRow?.estimatedProfitShare || 0,
        roiPct: actualCapital > 0 ? (returnedPmd / actualCapital) * 100 : 0,
        mdlCount: mdlTxs.length,
        pmdCount: pmdTxs.length,
        transactions: [...mdlTxs, ...pmdTxs].sort((a, b) => b.date.localeCompare(a.date)),
        waterfallConfig: cfg,
      };
    });
  }, [investors, psAll.rows, scopedTransactions, data.settings]);

  const filteredDirectoryRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return directoryRows
      .filter((r) => {
        if (filterInvestorId !== 'ALL' && r.master.id !== filterInvestorId) return false;
        if (filterAccountStatus === 'ACTIVE' && !r.active) return false;
        if (filterAccountStatus === 'INACTIVE' && r.active) return false;
        if (filterScheme === 'WITH_OPEX' && !r.waterfallConfig.deductOpex) return false;
        if (filterScheme === 'WITH_ZAKAT' && !r.waterfallConfig.deductZakat) return false;
        if (filterScheme === 'WITH_BAGLOG' && !r.waterfallConfig.deductBaglogReserve) return false;
        if (filterReturnStatus === 'HAS_PMD' && r.returnedPmd <= 0) return false;
        if (filterReturnStatus === 'NO_PMD' && r.returnedPmd > 0) return false;
        if (q) {
          const hay = `${r.code} ${r.name} ${r.phone}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'capital_asc':
            return a.actualCapital - b.actualCapital;
          case 'ownership_desc':
            return b.ownershipPct - a.ownershipPct;
          case 'roi_desc':
            return b.roiPct - a.roiPct;
          case 'name_asc':
            return a.name.localeCompare(b.name, 'id');
          case 'capital_desc':
          default:
            return b.actualCapital - a.actualCapital;
        }
      });
  }, [
    directoryRows,
    search,
    sortBy,
    filterInvestorId,
    filterAccountStatus,
    filterScheme,
    filterReturnStatus,
  ]);

  const resetInvestorFilters = () => {
    setSearch('');
    setFilterInvestorId('ALL');
    setFilterAccountStatus('ACTIVE');
    setFilterCycle('ALL');
    setFilterScheme('ALL');
    setFilterReturnStatus('ALL');
    setDateFrom('');
    setDateTo('');
    setSortBy('capital_desc');
  };

  const totals = useMemo(() => {
    return filteredDirectoryRows.reduce(
      (acc, r) => ({
        count: acc.count + 1,
        baglogs: acc.baglogs + r.baglogCount,
        agreed: acc.agreed + r.agreedCapital,
        actual: acc.actual + r.actualCapital,
        returned: acc.returned + r.returnedPmd,
      }),
      { count: 0, baglogs: 0, agreed: 0, actual: 0, returned: 0 }
    );
  }, [filteredDirectoryRows]);

  const openWaterfallConfigModal = (inv: MasterItem) => {
    setConfigModalInvestor(inv);
    setDraftConfig(extractInvestorWaterfallConfig(inv, data.settings));
  };

  const handleSaveInvestorConfig = async () => {
    if (!configModalInvestor || !draftConfig || !onSaveMasterItem) return;
    setSavingConfig(true);
    try {
      const serialized = serializeWaterfallConfigToMeta(draftConfig);
      const updated: MasterItem = {
        ...configModalInvestor,
        meta: {
          ...configModalInvestor.meta,
          ...serialized,
        },
        updatedAt: new Date().toISOString(),
      };
      await onSaveMasterItem(updated, false);
      notify.success(`Template Perjanjian Waterfall ${configModalInvestor.name} berhasil disimpan.`);
      setConfigModalInvestor(null);
      setDraftConfig(null);
    } catch {
      notify.error('Gagal menyimpan parameter perjanjian investor.');
    } finally {
      setSavingConfig(false);
    }
  };

  const activeLedgerRow = useMemo(
    () => (ledgerInvestor ? directoryRows.find((r) => r.master.id === ledgerInvestor.id) || null : null),
    [ledgerInvestor, directoryRows]
  );

  return (
    <div className="space-y-5">
      {role === 'investor' && (
        <div className="bg-[#0B5D2A]/8 border border-[#0B5D2A]/20 rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs text-[#0B5D2A] dark:text-[#86EFAC]">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            Mode Privasi Pemodal Aktif: Profil kepemilikan, modal &amp; riwayat transaksi difilter
            otomatis hanya untuk akun pemodal Anda (
            <span className="font-mono font-semibold">{currentInvestorId || 'Belum terhubung'}</span>).
          </span>
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4">
          <div className="text-xs text-[#627569] dark:text-[#96B09F] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[#0B5D2A]" />
            Total Investor Aktif
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-[#111C15] dark:text-white mt-1">
            {totals.count}
          </div>
          <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5 tabular-nums">
            {formatInteger(totals.baglogs)} baglog terkelola
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4">
          <div className="text-xs text-[#627569] dark:text-[#96B09F] flex items-center gap-1.5">
            <Wallet className="w-3.5 h-3.5 text-[#0B5D2A]" />
            Modal Disetor Aktual (MDL)
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] mt-1">
            {formatIDR(totals.actual)}
          </div>
          <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5 tabular-nums">
            Komitmen: {formatIDR(totals.agreed)}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4">
          <div className="text-xs text-[#627569] dark:text-[#96B09F] flex items-center gap-1.5">
            <Coins className="w-3.5 h-3.5 text-[#D98A36]" />
            Total Bagi Hasil / PMD Dibayar
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-[#A86217] dark:text-[#F3B562] mt-1">
            {formatIDR(totals.returned)}
          </div>
          <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
            Tercatat otomatis di buku kas PMD
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 flex flex-col justify-between">
          <div>
            <div className="text-xs text-[#627569] dark:text-[#96B09F] flex items-center gap-1.5">
              <PieChart className="w-3.5 h-3.5 text-[#0B5D2A]" />
              Kalkulator &amp; Tutup Buku
            </div>
            <div className="text-xs text-[#3C5043] dark:text-[#B8CEC0] mt-1">
              Hitung bagi hasil Waterfall, simulasi What-If &amp; cetak lembar resmi.
            </div>
          </div>
          {onNavigateRoute && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={() => onNavigateRoute('/profit-sharing')}
              className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#0B5D2A] hover:bg-[#0B3D2C] text-white text-xs font-semibold transition-colors"
            >
              Buka Profit Sharing
              <ArrowRight className="w-3.5 h-3.5" />
            </motion.button>
          )}
        </div>
      </div>

      {/* Directory Header */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8E5] dark:border-[#1E3328] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#111C15] dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-[#0B5D2A]" />
              Direktori Investor, Kepemilikan Modal &amp; Parameter Perjanjian
            </h2>
            <p className="text-xs text-[#627569] dark:text-[#96B09F] mt-0.5">
              Single Source of Truth dari Master Data Investor — terhubung langsung ke transaksi MDL/PMD &amp; menu Profit Sharing
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {role === 'management' && onNavigateRoute && (
              <RippleButton
                type="button"
                variant="secondary"
                onClick={() => onNavigateRoute('/master/investor')}
                className="px-3.5 py-2 text-xs"
              >
                Kelola Master Investor
              </RippleButton>
            )}
          </div>
        </div>

        <div className="px-5 pt-4">
          <CompactFilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Cari kode, nama investor, nomor WA..."
            sortOptions={INVESTOR_SORT_OPTIONS}
            sortValue={sortBy}
            defaultSortValue="capital_desc"
            onSortChange={setSortBy}
            filters={[
              {
                key: 'investorId',
                label: 'Nama Investor',
                type: 'select',
                defaultValue: 'ALL',
                searchPlaceholder: 'Cari investor...',
                options: [
                  { value: 'ALL', label: 'Semua Investor' },
                  ...investors.map((inv) => ({
                    value: inv.id,
                    label: inv.name,
                    badge: inv.code,
                  })),
                ],
              },
              {
                key: 'accountStatus',
                label: 'Status Akun Investor',
                type: 'select',
                defaultValue: 'ACTIVE',
                searchable: false,
                options: [
                  { value: 'ACTIVE', label: 'Aktif' },
                  { value: 'INACTIVE', label: 'Non-Aktif' },
                  { value: 'ALL', label: 'Semua Status' },
                ],
              },
              {
                key: 'cycle',
                label: 'Siklus Investasi',
                type: 'select',
                defaultValue: 'ALL',
                searchPlaceholder: 'Cari siklus...',
                options: [
                  { value: 'ALL', label: 'Semua Siklus' },
                  ...cycles.map((c) => ({
                    value: c.code,
                    label: `${c.code} — ${c.name}`,
                  })),
                ],
              },
              {
                key: 'scheme',
                label: 'Parameter Waterfall',
                type: 'select',
                defaultValue: 'ALL',
                searchable: false,
                options: [
                  { value: 'ALL', label: 'Semua Skema' },
                  { value: 'WITH_OPEX', label: 'Potong OPEX' },
                  { value: 'WITH_BAGLOG', label: 'Cadangan Baglog' },
                  { value: 'WITH_ZAKAT', label: 'Potong Zakat' },
                ],
              },
              {
                key: 'returnStatus',
                label: 'Status Pengembalian PMD',
                type: 'select',
                defaultValue: 'ALL',
                searchable: false,
                span: 2,
                options: [
                  { value: 'ALL', label: 'Semua Status' },
                  { value: 'HAS_PMD', label: 'Sudah Terima PMD' },
                  { value: 'NO_PMD', label: 'Belum Terima PMD' },
                ],
              },
            ]}
            values={{
              investorId: filterInvestorId,
              accountStatus: filterAccountStatus,
              cycle: filterCycle,
              scheme: filterScheme,
              returnStatus: filterReturnStatus,
            }}
            onApplyAll={({ values: next, dateFrom: df, dateTo: dt }) => {
              setFilterInvestorId(next.investorId || 'ALL');
              setFilterAccountStatus(next.accountStatus || 'ACTIVE');
              setFilterCycle(next.cycle || 'ALL');
              setFilterScheme(next.scheme || 'ALL');
              setFilterReturnStatus(next.returnStatus || 'ALL');
              setDateFrom(df);
              setDateTo(dt);
            }}
            onResetFilters={resetInvestorFilters}
            showDateRange
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDateRangeChange={({ dateFrom: df, dateTo: dt }) => {
              setDateFrom(df);
              setDateTo(dt);
            }}
            resultCount={filteredDirectoryRows.length}
            totalCount={directoryRows.length}
            countLabel="investor"
            rightSlot={
              <ExcelToolbarMenu
                allowImport={false}
                filteredCount={filteredDirectoryRows.length}
                onExportFiltered={() =>
                  exportDatasetToExcel(
                    'Direktori_Investor_FarmoHUB',
                    'Investor',
                    filteredDirectoryRows.map((r) => ({
                      Kode: r.code,
                      Nama_Investor: r.name,
                      Baglog: r.baglogCount,
                      Kepemilikan_Pct: Number(r.ownershipPct.toFixed(2)),
                      Modal_Disepakati: r.agreedCapital,
                      Modal_Aktual_MDL: r.actualCapital,
                      Pengembalian_PMD: r.returnedPmd,
                      Rasio_Investor_Pct: r.waterfallConfig.investorShareRate,
                      Potong_OPEX: r.waterfallConfig.deductOpex ? 'Ya' : 'Tidak',
                      Cadangan_Baglog: r.waterfallConfig.deductBaglogReserve ? 'Ya' : 'Tidak',
                      Penyusutan_CAPEX: r.waterfallConfig.deductCapexDepreciation ? 'Ya' : 'Tidak',
                      Zakat: r.waterfallConfig.deductZakat
                        ? `${r.waterfallConfig.zakatRate}% (${r.waterfallConfig.zakatTiming})`
                        : 'Tidak',
                    }))
                  )
                }
              />
            }
          />
        </div>

        {/* Investor Cards Grid */}
        <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredDirectoryRows.map((r) => {
            const cfg = r.waterfallConfig;
            const activeChips: string[] = [];
            activeChips.push(`Rasio ${cfg.investorShareRate}/${cfg.managerShareRate}`);
            if (cfg.deductOpex) activeChips.push('OPEX');
            if (cfg.deductBaglogReserve) {
              activeChips.push(
                cfg.baglogReserveMode === 'per_baglog'
                  ? `Cad. Baglog ${formatIDR(cfg.baglogReservePerBaglog)}/bgl`
                  : `Cad. Baglog ${cfg.baglogReservePercent}%`
              );
            }
            if (cfg.deductCapexDepreciation) activeChips.push('Penyusutan CAPEX');
            if (cfg.deductZakat) {
              activeChips.push(
                `Zakat ${cfg.zakatRate}% (${cfg.zakatTiming === 'before_split' ? 'Sebelum' : 'Sesudah'})`
              );
            }
            if (cfg.includePrincipalReturn && cfg.principalReturnAmount > 0) {
              activeChips.push(`Pokok PMD ${formatIDR(cfg.principalReturnAmount)}`);
            }

            return (
              <div
                key={r.master.id}
                className="rounded-2xl border border-[#DCE5E0] dark:border-[#1E3328] bg-[#FAFDFB] dark:bg-[#0B1711] p-4 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#EDF3EF] dark:bg-[#15291E] text-[#0B5D2A] dark:text-[#86EFAC]">
                          {r.code}
                        </span>
                        <h3 className="text-sm font-bold text-[#111C15] dark:text-white">
                          {r.name}
                        </h3>
                      </div>
                      <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-1 flex flex-wrap items-center gap-x-3">
                        <span className="inline-flex items-center gap-1">
                          <Sprout className="w-3 h-3 text-[#0B5D2A]" />
                          {formatInteger(r.baglogCount)} baglog
                        </span>
                        <span>Kepemilikan: {r.ownershipPct.toFixed(1)}%</span>
                        {r.phone && <span>WA: {r.phone}</span>}
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[10px] uppercase tracking-wider text-[#627569] dark:text-[#96B09F]">
                        Realisasi Return
                      </div>
                      <div className="font-mono tabular-nums text-sm font-extrabold text-[#0B5D2A] dark:text-[#86EFAC]">
                        {r.roiPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  {/* Financial Metrics Row */}
                  <div className="grid grid-cols-3 gap-2 text-xs bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-xl p-3">
                    <div>
                      <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">Disepakati</div>
                      <div className="font-mono tabular-nums font-bold text-[#111C15] dark:text-white mt-0.5">
                        {formatIDR(r.agreedCapital)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">
                        Aktual ({r.mdlCount} MDL)
                      </div>
                      <div className="font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                        {formatIDR(r.actualCapital)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">
                        Diterima ({r.pmdCount} PMD)
                      </div>
                      <div className="font-mono tabular-nums font-bold text-[#A86217] dark:text-[#F3B562] mt-0.5">
                        {formatIDR(r.returnedPmd)}
                      </div>
                    </div>
                  </div>

                  {/* Template Perjanjian Summary */}
                  <div>
                    <div className="text-[10.5px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1.5">
                      Template Perjanjian Waterfall (Tersinkron ke Profit Sharing):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeChips.map((chip) => (
                        <span
                          key={chip}
                          className="px-2 py-0.5 rounded-lg text-[10.5px] font-semibold bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] text-[#3C5043] dark:text-[#B8CEC0]"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Card Actions */}
                <div className="pt-3 border-t border-[#E2E8E5] dark:border-[#1E3328] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_TACTILE}
                      onClick={() => setLedgerInvestor(r.master)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white hover:border-[#0B5D2A]"
                    >
                      <History className="w-3.5 h-3.5 text-[#0B5D2A]" />
                      Riwayat MDL/PMD ({r.transactions.length})
                    </motion.button>

                    {role === 'management' && onSaveMasterItem && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRING_TACTILE}
                        onClick={() => openWaterfallConfigModal(r.master)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-[#0B5D2A] border border-emerald-200 dark:bg-[#0B5D2A]/25 dark:text-[#86EFAC] dark:border-[#1E3A2A]"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        Parameter Perjanjian
                      </motion.button>
                    )}
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={() => {
                      const msg = [
                        `*RINGKASAN KEPEMILIKAN INVESTOR — ${data.tenant.farmName.toUpperCase()}*`,
                        `Investor: *${r.name}* (${r.code})`,
                        `Kepemilikan: *${r.ownershipPct.toFixed(1)}%* (${formatInteger(r.baglogCount)} baglog)`,
                        `Modal Disepakati: ${formatIDR(r.agreedCapital)}`,
                        `Modal Disetor Aktual (MDL): *${formatIDR(r.actualCapital)}*`,
                        `Total Bagi Hasil / PMD Diterima: *${formatIDR(r.returnedPmd)}*`,
                        `Skema Perjanjian: ${activeChips.join(' · ')}`,
                      ].join('\n');
                      setWaPreview({
                        title: 'Kirim Ringkasan Modal Investor via WA',
                        subtitle: `${r.name} (${r.code})`,
                        recipientName: r.name,
                        phone: r.phone || data.settings.adminWa || '',
                        message: msg,
                      });
                    }}
                    className="p-2 rounded-xl text-[#0B5D2A] hover:bg-emerald-50 dark:text-[#86EFAC] dark:hover:bg-[#0B5D2A]/25"
                    title="Kirim Ringkasan ke WhatsApp"
                  >
                    <MessageCircle className="w-4 h-4" />
                  </motion.button>
                </div>
              </div>
            );
          })}

          {filteredDirectoryRows.length === 0 && (
            <div className="col-span-full">
              <FilterEmptyState
                title="Tidak ada Investor ditemukan"
                description={
                  directoryRows.length === 0
                    ? 'Belum ada data Investor di Master Data. Tambahkan investor di menu Master Data → Investor.'
                    : 'Tidak ada data Investor yang cocok dengan filter atau pencarian Anda.'
                }
                onReset={directoryRows.length > 0 ? resetInvestorFilters : undefined}
              />
            </div>
          )}
        </div>
      </div>

      {/* Modal: Riwayat Transaksi MDL & PMD per Investor */}
      <Modal
        open={Boolean(activeLedgerRow)}
        onClose={() => setLedgerInvestor(null)}
        title={`Riwayat Modal (MDL) & Bagi Hasil (PMD)`}
        subtitle={activeLedgerRow ? `${activeLedgerRow.name} (${activeLedgerRow.code})` : ''}
        maxWidth="lg"
      >
        {activeLedgerRow && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-xs bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl p-3.5">
              <div>
                <div className="text-[#627569] dark:text-[#96B09F]">Total Setoran (MDL)</div>
                <div className="font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                  {formatIDR(activeLedgerRow.actualCapital)}
                </div>
              </div>
              <div>
                <div className="text-[#627569] dark:text-[#96B09F]">Total Diterima (PMD)</div>
                <div className="font-mono tabular-nums font-bold text-[#A86217] dark:text-[#F3B562] mt-0.5">
                  {formatIDR(activeLedgerRow.returnedPmd)}
                </div>
              </div>
              <div>
                <div className="text-[#627569] dark:text-[#96B09F]">Selisih dari Komitmen</div>
                <div className="font-mono tabular-nums font-bold text-[#111C15] dark:text-white mt-0.5">
                  {activeLedgerRow.capitalVariance === 0
                    ? 'Sesuai'
                    : `${activeLedgerRow.capitalVariance > 0 ? '+' : ''}${formatIDR(activeLedgerRow.capitalVariance)}`}
                </div>
              </div>
            </div>

            <div className="border border-[#E2E8E5] dark:border-[#1E3328] rounded-xl overflow-hidden max-h-[340px] overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F6F8F7] dark:bg-[#0B1711] text-[#54675B] dark:text-[#96B09F] sticky top-0 border-b border-[#E2E8E5] dark:border-[#1E3328]">
                  <tr>
                    <th className="px-3.5 py-2.5">Tanggal</th>
                    <th className="px-3.5 py-2.5">Kode &amp; No. Trx</th>
                    <th className="px-3.5 py-2.5">Keterangan</th>
                    <th className="px-3.5 py-2.5 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                  {activeLedgerRow.transactions.map((t) => (
                    <tr key={t.id} className="bg-white dark:bg-[#0F1F17]">
                      <td className="px-3.5 py-2.5 whitespace-nowrap tabular-nums">
                        {formatDateID(t.date)}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`px-1.5 py-0.5 rounded-md font-mono font-bold text-[10px] mr-1.5 ${
                            t.txCode === 'MDL'
                              ? 'bg-emerald-50 text-[#0B5D2A]'
                              : 'bg-amber-50 text-[#A86217]'
                          }`}
                        >
                          {t.txCode}
                        </span>
                        <span className="font-mono text-[11px] text-[#54675B] dark:text-[#96B09F]">
                          {t.txNumber}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-[#111C15] dark:text-white">
                        {t.description || t.category}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 text-right font-mono tabular-nums font-bold whitespace-nowrap ${
                          t.txCode === 'MDL'
                            ? 'text-[#0B5D2A] dark:text-[#86EFAC]'
                            : 'text-[#A86217] dark:text-[#F3B562]'
                        }`}
                      >
                        {t.txCode === 'MDL' ? '+' : '-'}
                        {formatIDR(t.total)}
                      </td>
                    </tr>
                  ))}
                  {activeLedgerRow.transactions.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-4 py-8 text-center text-[#627569] dark:text-[#96B09F]"
                      >
                        Belum ada transaksi MDL atau PMD untuk investor ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Modal: Editor Template Parameter Perjanjian (Waterfall Toggles) per Investor */}
      <Modal
        open={Boolean(configModalInvestor && draftConfig)}
        onClose={() => {
          if (!savingConfig) {
            setConfigModalInvestor(null);
            setDraftConfig(null);
          }
        }}
        title="Template Parameter Perjanjian Bagi Hasil"
        subtitle={
          configModalInvestor
            ? `${configModalInvestor.name} (${configModalInvestor.code}) · Tersimpan di Master Data`
            : ''
        }
        maxWidth="lg"
      >
        {configModalInvestor && draftConfig && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl p-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Porsi Pool Investor (%)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min={0}
                  max={100}
                  value={draftConfig.investorShareRate}
                  onChange={(e) => {
                    const invPct = Math.max(0, Math.min(100, parseLocalizedDecimal(e.target.value, 0)));
                    setDraftConfig({
                      ...draftConfig,
                      investorShareRate: invPct,
                      managerShareRate: Math.max(0, 100 - invPct),
                    });
                  }}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Porsi Pengelola (%)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  disabled
                  value={draftConfig.managerShareRate}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#EDF3EF] dark:bg-[#15291E] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#54675B]"
                />
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-[#DCE5E0] dark:border-[#1E3328] p-4 bg-white dark:bg-[#0F1F17]">
              <div className="text-xs font-bold text-[#111C15] dark:text-white">
                Sakelar Default Komponen Pengurang Waterfall
              </div>

              <CheckToggle
                checked={draftConfig.deductOpex}
                onChange={(checked) => setDraftConfig({ ...draftConfig, deductOpex: checked })}
                label="Potong Biaya Operasional (OPEX)"
              />

              <div className="space-y-2">
                <CheckToggle
                  checked={draftConfig.deductBaglogReserve}
                  onChange={(checked) =>
                    setDraftConfig({ ...draftConfig, deductBaglogReserve: checked })
                  }
                  label="Potong Cadangan Reinvestasi Baglog"
                />
                {draftConfig.deductBaglogReserve && (
                  <div className="pl-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={draftConfig.baglogReserveMode}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          baglogReserveMode: e.target.value as 'percent' | 'per_baglog',
                        })
                      }
                      className="px-3 py-2 text-xs bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                    >
                      <option value="percent">Persentase (% dari Laba Kotor)</option>
                      <option value="per_baglog">Nominal Rp per Baglog</option>
                    </select>
                    {draftConfig.baglogReserveMode === 'percent' ? (
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min={0}
                        max={100}
                        value={draftConfig.baglogReservePercent}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            baglogReservePercent: Math.max(
                              0,
                              Math.min(100, parseLocalizedDecimal(e.target.value, 0))
                            ),
                          })
                        }
                        placeholder="%"
                        className="px-3 py-2 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                      />
                    ) : (
                      <input
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min={0}
                        value={draftConfig.baglogReservePerBaglog}
                        onChange={(e) =>
                          setDraftConfig({
                            ...draftConfig,
                            baglogReservePerBaglog: Math.max(0, parseLocalizedDecimal(e.target.value, 0)),
                          })
                        }
                        placeholder="Rp per baglog"
                        className="px-3 py-2 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                      />
                    )}
                  </div>
                )}
              </div>

              <CheckToggle
                checked={draftConfig.deductCapexDepreciation}
                onChange={(checked) =>
                  setDraftConfig({ ...draftConfig, deductCapexDepreciation: checked })
                }
                label="Potong Penyusutan Aset Tetap (CAPEX)"
              />

              <div className="space-y-2">
                <CheckToggle
                  checked={draftConfig.deductZakat}
                  onChange={(checked) => setDraftConfig({ ...draftConfig, deductZakat: checked })}
                  label="Potong Zakat Usaha / Hasil"
                />
                {draftConfig.deductZakat && (
                  <div className="pl-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      max={100}
                      value={draftConfig.zakatRate}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          zakatRate: Math.max(0, Math.min(100, parseLocalizedDecimal(e.target.value, 0))),
                        })
                      }
                      placeholder="Tarif Zakat (%)"
                      className="px-3 py-2 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                    />
                    <select
                      value={draftConfig.zakatTiming}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          zakatTiming: e.target.value as 'before_split' | 'after_split',
                        })
                      }
                      className="px-3 py-2 text-xs bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                    >
                      <option value="before_split">Sebelum Pembagian (Dari Laba Bersama)</option>
                      <option value="after_split">Sesudah Pembagian (Dari Porsi Investor)</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <CheckToggle
                  checked={draftConfig.includePrincipalReturn}
                  onChange={(checked) =>
                    setDraftConfig({ ...draftConfig, includePrincipalReturn: checked })
                  }
                  label="Sertakan Cicilan Pengembalian Pokok Modal (PMD)"
                />
                {draftConfig.includePrincipalReturn && (
                  <div className="pl-7">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min={0}
                      value={draftConfig.principalReturnAmount}
                      onChange={(e) =>
                        setDraftConfig({
                          ...draftConfig,
                          principalReturnAmount: Math.max(0, parseLocalizedDecimal(e.target.value, 0)),
                        })
                      }
                      placeholder="Nominal pengembalian pokok per siklus (Rp)"
                      className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={savingConfig}
                onClick={() => {
                  setConfigModalInvestor(null);
                  setDraftConfig(null);
                }}
                className="px-4 py-2 rounded-xl text-sm font-semibold text-[#54675B] hover:bg-[#F2F6F4]"
              >
                Batal
              </button>
              <RippleButton
                type="button"
                disabled={savingConfig}
                onClick={handleSaveInvestorConfig}
                className="px-5 py-2.5 text-sm"
              >
                {savingConfig ? 'Menyimpan...' : 'Simpan Template Perjanjian'}
              </RippleButton>
            </div>
          </div>
        )}
      </Modal>

      <WhatsAppPreviewModal payload={waPreview} onClose={() => setWaPreview(null)} />
    </div>
  );
}
