import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  BellRing,
  CheckCircle2,
  Coins,
  Droplets,
  MessageCircle,
  Package,
  Receipt,
  Scale,
  Sprout,
  Thermometer,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { motion } from 'framer-motion';
import type {
  ActivePage,
  GlobalFilterState,
  Role,
  SystemAnnouncement,
  WorkspaceData,
} from '../types';
import {
  computeCapexDepreciation,
  computeDescriptiveStats,
  computeExecutiveKPIs,
  computeWorkerWageSummaries,
  evaluateClimateLog,
  filterByGlobal,
  formatGlobalFilterBadge,
} from '../utils/accounting';
import { resolveUnitSymbol } from '../utils/masterResolver';
import {
  formatCompactIDR,
  formatDateID,
  formatIDR,
  formatInteger,
  formatNumber,
  formatPercent,
  formatQty,
} from '../utils/format';
import { normalizePaymentStatus } from '../utils/paymentStatusHelper';
import { GlobalFilterBar } from '../components/GlobalFilterBar';
import { InteractiveChartCard } from '../components/InteractiveChartCard';
import { KpiDrilldownModal, type DrilldownKey } from '../components/KpiDrilldownModal';
import { SPRING_TACTILE, STAGGER_CONTAINER, STAGGER_ITEM } from '../utils/motion';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { useDataSync } from '../context/DataSyncContext';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { WhatsAppPreviewModal } from '../components/WhatsAppPreviewModal';
import { GlobalAnnouncementBanner } from '../components/GlobalAnnouncementBanner';
import { buildInvestorSummaryMessage } from '../utils/whatsappTemplates';

interface DashboardPageProps {
  data: WorkspaceData;
  role: Role;
  filter: GlobalFilterState;
  globalAnnouncement?: SystemAnnouncement | null;
  onFilterChange: (next: GlobalFilterState) => void;
  onNavigate?: (page: ActivePage) => void;
  onNavigateRoute?: (route: string) => void;
}

export function DashboardPage({
  data,
  role,
  filter,
  globalAnnouncement = null,
  onFilterChange,
  onNavigate,
  onNavigateRoute,
}: DashboardPageProps) {
  const [drilldown, setDrilldown] = useState<DrilldownKey>(null);
  const [waInvestorOpen, setWaInvestorOpen] = useState(false);
  const { openPrintPreview, numberFormat } = useDataSync();
  void numberFormat;

  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle'),
    [data.masterItems]
  );

  const years = useMemo(() => {
    const set = new Set<string>(['2026', '2027']);
    data.transactions.forEach((t) => set.add(t.date.slice(0, 4)));
    data.productionLogs.forEach((p) => set.add(p.date.slice(0, 4)));
    return Array.from(set).sort().reverse();
  }, [data.transactions, data.productionLogs]);

  const filteredTx = useMemo(
    () => filterByGlobal(data.transactions, filter),
    [data.transactions, filter]
  );
  const filteredProd = useMemo(
    () => filterByGlobal(data.productionLogs, filter),
    [data.productionLogs, filter]
  );
  const filteredClimate = useMemo(
    () => filterByGlobal(data.climateLogs, filter),
    [data.climateLogs, filter]
  );
  const filteredAttendance = useMemo(
    () => filterByGlobal(data.attendanceLogs, filter),
    [data.attendanceLogs, filter]
  );
  const kgUnitSymbol = useMemo(
    () => resolveUnitSymbol(data.units || [], 'STN-001', 'Kg'),
    [data.units]
  );
  const gramUnitSymbol = useMemo(
    () => resolveUnitSymbol(data.units || [], 'STN-009', 'gr'),
    [data.units]
  );

  // Derive Periode Akhir cutoff for Saldo Kas
  const effectiveEndDate = useMemo(() => {
    if (filter.endDate) return filter.endDate;
    if (filter.year !== 'ALL' && filter.month !== 'ALL') {
      return `${filter.year}-${filter.month}-31`;
    }
    if (filter.year !== 'ALL') {
      return `${filter.year}-12-31`;
    }
    return undefined;
  }, [filter.endDate, filter.year, filter.month]);

  const kpis = useMemo(
    () =>
      computeExecutiveKPIs(
        filteredTx,
        filteredProd,
        data.masterItems,
        data.settings,
        filter.cycleId,
        filteredAttendance,
        data.transactions,
        effectiveEndDate
      ),
    [
      filteredTx,
      filteredProd,
      filteredAttendance,
      data.masterItems,
      data.settings,
      data.transactions,
      filter.cycleId,
      effectiveEndDate,
    ]
  );

  const capexSummary = useMemo(
    () =>
      computeCapexDepreciation(
        filteredTx,
        data.masterItems,
        effectiveEndDate,
        data.settings.depreciationMethod || 'Garis Lurus'
      ),
    [filteredTx, data.masterItems, effectiveEndDate, data.settings.depreciationMethod]
  );

  const wageSummaries = useMemo(
    () => computeWorkerWageSummaries(filteredAttendance, filteredTx, data.masterItems),
    [filteredAttendance, filteredTx, data.masterItems]
  );

  const climateSummary = useMemo(() => {
    const evals = filteredClimate.map((c) => evaluateClimateLog(c, data.settings));
    const temps = evals.map((e) => e.avgTemp);
    const rhs = evals.map((e) => e.avgRh);
    const warnings = evals.filter((e) => e.isWarning).length;
    const idealPct = evals.length > 0 ? ((evals.length - warnings) / evals.length) * 100 : 100;
    return {
      tempStats: computeDescriptiveStats(temps),
      rhStats: computeDescriptiveStats(rhs),
      warnings,
      total: evals.length,
      idealPct,
    };
  }, [filteredClimate, data.settings]);

  // Active target gram per baglog
  const targetGramPerBaglog = useMemo(() => {
    if (filter.cycleId !== 'ALL') {
      const c = cycles.find((x) => x.code === filter.cycleId);
      return Number(c?.meta.targetGramPerBaglog || 420);
    }
    const active = cycles.filter((c) => c.active);
    if (active.length === 0) return 420;
    return (
      active.reduce((s, c) => s + Number(c.meta.targetGramPerBaglog || 420), 0) / active.length
    );
  }, [cycles, filter.cycleId]);

  const harvestTargetProgress =
    targetGramPerBaglog > 0 ? Math.min(100, (kpis.gramPerBaglog / targetGramPerBaglog) * 100) : 0;

  // Monthly Omset vs Pengeluaran vs Laba (and Harvest KG for Pengelola)
  const monthlyIndicatorSeries = useMemo(() => {
    const map = new Map<
      string,
      { month: string; omset: number; pengeluaran: number; laba: number; panenKg: number }
    >();
    filteredProd.forEach((p) => {
      const key = p.date.slice(0, 7);
      const curr = map.get(key) || { month: key, omset: 0, pengeluaran: 0, laba: 0, panenKg: 0 };
      curr.panenKg += p.harvestKg;
      map.set(key, curr);
    });
    filteredTx.forEach((t) => {
      const key = t.date.slice(0, 7);
      const curr = map.get(key) || { month: key, omset: 0, pengeluaran: 0, laba: 0, panenKg: 0 };
      if (t.txCode === 'PJL') curr.omset += t.total;
      if (t.txCode === 'OPX' || t.txCode === 'CPX') curr.pengeluaran += t.total;
      map.set(key, curr);
    });
    return Array.from(map.values())
      .map((row) => {
        const monthOpex = filteredTx
          .filter((t) => t.txCode === 'OPX' && t.date.slice(0, 7) === row.month)
          .reduce((s, t) => s + t.total, 0);
        return { ...row, laba: row.omset - monthOpex };
      })
      .sort((a, b) => a.month.localeCompare(b.month));
  }, [filteredProd, filteredTx]);

  const isOpsOnly = role === 'pengelola';

  // Client-side Smart Alerts (Spark-friendly, zero cloud function cost)
  const smartAlerts = useMemo(() => {
    const items: Array<{
      id: string;
      severity: 'kritis' | 'peringatan' | 'info';
      category: string;
      title: string;
      detail: string;
      targetPage: ActivePage;
    }> = [];

    const today = new Date();
    const todayMs = today.getTime();

    // 1. Climate anomaly alert
    if (climateSummary.warnings > 0) {
      const latestWarn = [...filteredClimate]
        .sort((a, b) => b.date.localeCompare(a.date))
        .find((c) => evaluateClimateLog(c, data.settings).isWarning);
      const latestEval = latestWarn ? evaluateClimateLog(latestWarn, data.settings) : null;
      items.push({
        id: 'alert-climate',
        severity: 'peringatan',
        category: 'Iklim Kumbung',
        title: `${climateSummary.warnings} hari suhu/RH keluar ambang ideal`,
        detail: latestWarn && latestEval
          ? `Terbaru ${formatDateID(latestWarn.date)}: ${formatNumber(latestEval.avgTemp, 1)}°C / RH ${formatNumber(latestEval.avgRh, 0)}% (Target ${data.settings.tempMin}–${data.settings.tempMax}°C, ${data.settings.rhMin}–${data.settings.rhMax}%).`
          : 'Segera cek jadwal misting dan sirkulasi udara kumbung.',
        targetPage: 'operasional',
      });
    }

    // 2. Baglog batch nearing afkir (<= 14 days) or high contamination (> 5%)
    (data.baglogBatches || [])
      .filter((b) => b.status !== 'afkir')
      .forEach((batch) => {
        const contamRate =
          batch.baglogCount > 0 ? (batch.contaminatedCount / batch.baglogCount) * 100 : 0;
        if (contamRate > 5) {
          items.push({
            id: `alert-contam-${batch.id}`,
            severity: 'kritis',
            category: 'Kontaminasi',
            title: `Kontaminasi tinggi pada ${batch.code} (${contamRate.toFixed(1)}%)`,
            detail: `${formatInteger(batch.contaminatedCount)} dari ${formatInteger(batch.baglogCount)} baglog di ${batch.rackCode} terkontaminasi. Segera karantina & sanitasi rak.`,
            targetPage: 'operasional',
          });
        }
        if (batch.estimatedAfkirDate) {
          const daysLeft = Math.ceil(
            (new Date(batch.estimatedAfkirDate).getTime() - todayMs) / 86400000
          );
          if (daysLeft <= 14) {
            items.push({
              id: `alert-afkir-${batch.id}`,
              severity: daysLeft <= 3 ? 'kritis' : 'peringatan',
              category: 'Afkir Baglog',
              title:
                daysLeft <= 0
                  ? `${batch.code} telah melewati jadwal afkir`
                  : `${batch.code} mendekati afkir (${daysLeft} hari lagi)`,
              detail: `Rak ${batch.rackCode} • Flush ke-${batch.flushNumber} • Estimasi afkir ${formatDateID(batch.estimatedAfkirDate)}. Siapkan pengadaan baglog pengganti.`,
              targetPage: 'operasional',
            });
          }
        }
      });

    // 3. Overdue / unpaid receivables & payables (management & investor)
    if (!isOpsOnly) {
      const unpaidReceivables = data.transactions.filter(
        (t) =>
          (t.txCode === 'PJL' || t.txCode === 'PTG') &&
          normalizePaymentStatus({
            rawStatus: t.status || t.paymentStatus,
            paidAmount: t.paidAmount,
            totalAmount: t.total,
            invoiceStatus: t.invoiceStatus,
          }) !== 'LUNAS' &&
          t.total - t.paidAmount > 0
      );
      if (unpaidReceivables.length > 0) {
        const totalAR = unpaidReceivables.reduce(
          (s, t) => s + Math.max(0, t.total - t.paidAmount),
          0
        );
        items.push({
          id: 'alert-ar',
          severity: 'peringatan',
          category: 'Piutang Usaha',
          title: `${unpaidReceivables.length} tagihan piutang belum lunas (${formatCompactIDR(totalAR)})`,
          detail: `Follow-up pembayaran pelanggan di menu Akuntansi / Pembukuan untuk menjaga likuiditas kas.`,
          targetPage: 'akuntansi',
        });
      }

      const unpaidPayables = data.transactions.filter(
        (t) =>
          (t.txCode === 'UTG' || t.txCode === 'OPX') &&
          normalizePaymentStatus({
            rawStatus: t.status || t.paymentStatus,
            paidAmount: t.paidAmount,
            totalAmount: t.total,
            invoiceStatus: t.invoiceStatus,
          }) !== 'LUNAS' &&
          t.total - t.paidAmount > 0
      );
      if (unpaidPayables.length > 0) {
        const totalAP = unpaidPayables.reduce(
          (s, t) => s + Math.max(0, t.total - t.paidAmount),
          0
        );
        items.push({
          id: 'alert-ap',
          severity: 'peringatan',
          category: 'Utang & Kewajiban',
          title: `${unpaidPayables.length} utang/tagihan vendor belum lunas (${formatCompactIDR(totalAP)})`,
          detail: `Jadwalkan pelunasan sesuai proyeksi saldo kas periode berjalan.`,
          targetPage: 'akuntansi',
        });
      }
    }

    // 4. Unpaid worker wages (management & pengelola)
    if (role !== 'investor') {
      const unpaidWorkers = wageSummaries.filter((w) => w.remaining > 0);
      if (unpaidWorkers.length > 0) {
        const totalUnpaid = unpaidWorkers.reduce((s, w) => s + w.remaining, 0);
        items.push({
          id: 'alert-wages',
          severity: 'info',
          category: 'Upah Pekerja',
          title: `${unpaidWorkers.length} pekerja memiliki sisa upah belum dibayar (${formatCompactIDR(totalUnpaid)})`,
          detail: `Periksa rekap Absen & Upah di Operasional sebelum pencatatan pengeluaran gaji.`,
          targetPage: 'operasional',
        });
      }

      // 5. Low inventory stock (if optional module active)
      if (data.settings.optionalModules?.inventoryMaintenance) {
        const lowItems = (data.inventoryItems || []).filter(
          (item) => item.stockQty <= item.minStockQty
        );
        if (lowItems.length > 0) {
          items.push({
            id: 'alert-inventory',
            severity: 'peringatan',
            category: 'Inventaris',
            title: `${lowItems.length} item stok bahan habis pakai mencapai batas minimum`,
            detail: lowItems
              .slice(0, 3)
              .map((i) => `${i.name} (${i.stockQty}/${i.minStockQty} ${i.unit})`)
              .join(' • '),
            targetPage: 'operasional',
          });
        }
      }

      // 6. Scheduled Pre-Orders in next 3 days
      const upcomingPO = (data.preOrders || []).filter((po) => {
        if (po.status !== 'terjadwal') return false;
        const diffDays = Math.ceil(
          (new Date(po.deliveryDate).getTime() - todayMs) / 86400000
        );
        return diffDays >= -1 && diffDays <= 3;
      });
      if (upcomingPO.length > 0) {
        const totalKg = upcomingPO.reduce((s, p) => s + p.qtyKg, 0);
        items.push({
          id: 'alert-preorder',
          severity: 'info',
          category: 'Jadwal Kirim PO',
          title: `${upcomingPO.length} Pre-Order kirim dekat (${formatNumber(totalKg, 1)} KG)`,
          detail: upcomingPO
            .slice(0, 2)
            .map((p) => `${p.customerName} (${p.qtyKg} KG ${p.grade}, ${formatDateID(p.deliveryDate)})`)
            .join(' • '),
          targetPage: 'operasional',
        });
      }
    }

    return items;
  }, [
    climateSummary.warnings,
    filteredClimate,
    data.settings,
    data.baglogBatches,
    data.transactions,
    data.inventoryItems,
    data.preOrders,
    wageSummaries,
    isOpsOnly,
    role,
  ]);

  // Exact 10 Executive KPI Cards (+ Operational-only set for Pengelola)
  const executiveCards: Array<{
    key: DrilldownKey;
    label: string;
    value: string;
    sub: string;
    tone: 'green' | 'amber' | 'red' | 'neutral';
    icon: typeof Wallet;
  }> = [
    {
      key: 'omset',
      label: '1. Total Omset',
      value: formatIDR(kpis.revenueTiramo),
      sub:
        kpis.revenueTitip > 0
          ? `Utama Tiramo · Titip Jual ${formatCompactIDR(kpis.revenueTitip)}`
          : 'Penjualan produk utama (excl. titip & gratis)',
      tone: 'green',
      icon: TrendingUp,
    },
    {
      key: 'pengeluaran',
      label: '2. Total Pengeluaran',
      value: formatIDR(kpis.totalExpenses),
      sub: `OPEX ${formatCompactIDR(kpis.totalOpex)} + CAPEX ${formatCompactIDR(kpis.totalCapex)}`,
      tone: 'amber',
      icon: TrendingDown,
    },
    {
      key: 'capex',
      label: '3. Total CAPEX',
      value: formatIDR(kpis.totalCapex),
      sub: `Nilai buku ${formatCompactIDR(capexSummary.totalBookValue)}`,
      tone: 'neutral',
      icon: Package,
    },
    {
      key: 'modal',
      label: '4. Total Modal',
      value: formatIDR(kpis.netCapital),
      sub: `Setor ${formatCompactIDR(kpis.totalCapitalIn)} · Kembali ${formatCompactIDR(kpis.totalCapitalReturned)}`,
      tone: 'green',
      icon: Coins,
    },
    {
      key: 'laba',
      label: '5. Keuntungan / Kerugian',
      value: formatIDR(kpis.netProfit),
      sub: data.settings.includeDepreciationInProfit
        ? `Termasuk penyusutan ${formatCompactIDR(kpis.depreciationApplied)}`
        : kpis.totalRevenue > 0
          ? `Margin ${formatPercent((kpis.netProfit / kpis.totalRevenue) * 100)}`
          : 'Omset − OPEX',
      tone: kpis.netProfit >= 0 ? 'green' : 'red',
      icon: Banknote,
    },
    {
      key: 'kas',
      label: '6. Saldo Kas',
      value: formatIDR(kpis.cashBalance),
      sub: effectiveEndDate
        ? `Posisi per ${formatDateID(effectiveEndDate)}`
        : `Saldo awal ${formatCompactIDR(kpis.openingCash)}`,
      tone: kpis.cashBalance >= 0 ? 'green' : 'red',
      icon: Wallet,
    },
    {
      key: 'upah',
      label: '7. Total Upah Pekerja',
      value: formatIDR(kpis.totalWagesCombined),
      sub: `Absen ${formatCompactIDR(kpis.totalWagesEarned)} · Dibayar ${formatCompactIDR(kpis.totalWagesPaid)}`,
      tone: 'neutral',
      icon: Users,
    },
    {
      key: 'produksi',
      label: '8. Total Produksi',
      value: `${formatQty(kpis.totalHarvestKg)} ${kgUnitSymbol}`,
      sub: `${formatQty(kpis.gramPerBaglog)} ${gramUnitSymbol}/baglog · ${filteredProd.length} sesi`,
      tone: 'green',
      icon: Sprout,
    },
    {
      key: 'penjualan',
      label: '9. Total Penjualan',
      value: `${formatQty(kpis.soldKg)} ${kgUnitSymbol}`,
      sub: `${kpis.salesTxCount} transaksi · Gratis ${formatQty(kpis.freeKg)} ${kgUnitSymbol}`,
      tone: 'green',
      icon: Receipt,
    },
    {
      key: 'opex',
      label: '10. Total OPEX',
      value: formatIDR(kpis.totalOpex),
      sub: `Baglog ${formatCompactIDR(kpis.opexBaglog)} · Umum ${formatCompactIDR(kpis.opexUmum)}`,
      tone: 'amber',
      icon: Scale,
    },
  ];

  const opsCards: typeof executiveCards = [
    {
      key: 'produksi',
      label: 'Total Produksi (Panen Aktual)',
      value: `${formatQty(kpis.totalHarvestKg)} ${kgUnitSymbol}`,
      sub: `${formatQty(kpis.gramPerBaglog)} ${gramUnitSymbol}/bgl · Target ${formatInteger(targetGramPerBaglog)} ${gramUnitSymbol}`,
      tone: 'green',
      icon: Sprout,
    },
    {
      key: 'penjualan',
      label: `Total Penjualan (Volume ${kgUnitSymbol})`,
      value: `${formatQty(kpis.soldKg)} ${kgUnitSymbol}`,
      sub: `${kpis.salesTxCount} nota penjualan · Sampel ${formatQty(kpis.freeKg)} ${kgUnitSymbol}`,
      tone: 'green',
      icon: Receipt,
    },
    {
      key: 'iklim',
      label: 'Indikator Iklim Kumbung',
      value: `${formatNumber(climateSummary.tempStats.avg, 1)}°C · ${formatNumber(climateSummary.rhStats.avg, 0)}% RH`,
      sub:
        climateSummary.warnings > 0
          ? `${climateSummary.warnings} log di luar ambang ideal`
          : '100% pembacaan dalam batas ideal',
      tone: climateSummary.warnings > 0 ? 'amber' : 'green',
      icon: Thermometer,
    },
  ];

  const displayedCards = isOpsOnly ? opsCards : executiveCards;

  const periodBadge = useMemo(() => formatGlobalFilterBadge(filter, cycles), [filter, cycles]);

  return (
    <div className="space-y-5">
      {/* Slim Dismissible Global Platform Announcement Banner (max 1 Firestore read) */}
      <GlobalAnnouncementBanner announcement={globalAnnouncement} />

      {/* Synchronized Global Filter + Quick Export & Print */}
      <div className="flex flex-col xl:flex-row xl:items-center gap-3">
        <div className="flex-1 min-w-0">
          <GlobalFilterBar filter={filter} onChange={onFilterChange} cycles={cycles} years={years} />
        </div>
        <div className="flex items-center justify-end gap-2 shrink-0">
          {!isOpsOnly && (
            <button
              type="button"
              onClick={() => setWaInvestorOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#EDF3EF] hover:bg-[#DFECE4] border border-[#CBE0D3] text-xs font-semibold text-[#0B5D2A] transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Bagikan ke WA
            </button>
          )}
          <ExcelToolbarMenu
            allowImport={false}
            filteredCount={monthlyIndicatorSeries.length}
            onExportFiltered={() =>
              exportDatasetToExcel(
                'Ringkasan_Dashboard',
                'Ringkasan_Bulanan',
                isOpsOnly
                  ? monthlyIndicatorSeries.map((m) => ({
                      Bulan: m.month,
                      Panen_Kg: m.panenKg,
                    }))
                  : monthlyIndicatorSeries.map((m) => ({
                      Bulan: m.month,
                      Panen_Kg: m.panenKg,
                      Omset: m.omset,
                      Pengeluaran: m.pengeluaran,
                      Laba_Bersih: m.laba,
                    }))
              )
            }
            onPrint={() =>
              openPrintPreview({
                title: isOpsOnly
                  ? 'Laporan Ringkasan Operasional Kumbung'
                  : 'Laporan Ringkasan Eksekutif Dashboard',
                subtitle: `${data.tenant.farmName} · Performa Keuangan, Produksi & Iklim`,
                periodLabel: periodBadge,
                mode: 'table',
                paperSize: 'A4',
                orientation: 'landscape',
                summaryCards: displayedCards.slice(0, 4).map((c) => ({
                  label: c.label,
                  value: c.value,
                  emphasis:
                    c.tone === 'green'
                      ? 'positive'
                      : c.tone === 'red'
                        ? 'negative'
                        : c.tone === 'amber'
                          ? 'accent'
                          : 'normal',
                })),
                columns: isOpsOnly
                  ? [
                      { key: 'month', label: 'Bulan' },
                      { key: 'panen', label: `Panen (${kgUnitSymbol})`, align: 'right', numeric: true },
                    ]
                  : [
                      { key: 'month', label: 'Bulan' },
                      { key: 'panen', label: `Panen (${kgUnitSymbol})`, align: 'right', numeric: true },
                      { key: 'omset', label: 'Omset', align: 'right', numeric: true },
                      { key: 'pengeluaran', label: 'Pengeluaran', align: 'right', numeric: true },
                      { key: 'laba', label: 'Laba Bersih', align: 'right', numeric: true },
                    ],
                rows: isOpsOnly
                  ? monthlyIndicatorSeries.map((m) => ({
                      month: m.month,
                      panen: `${formatNumber(m.panenKg, 1)} ${kgUnitSymbol}`,
                    }))
                  : monthlyIndicatorSeries.map((m) => ({
                      month: m.month,
                      panen: `${formatNumber(m.panenKg, 1)} ${kgUnitSymbol}`,
                      omset: formatIDR(m.omset),
                      pengeluaran: formatIDR(m.pengeluaran),
                      laba: formatIDR(m.laba),
                    })),
                totals: isOpsOnly
                  ? [
                      {
                        label: 'Total Produksi Periode',
                        value: `${formatNumber(kpis.totalHarvestKg, 1)} ${kgUnitSymbol}`,
                        emphasis: 'positive',
                      },
                    ]
                  : [
                      { label: 'Total Omset', value: formatIDR(kpis.revenueTiramo), emphasis: 'positive' },
                      { label: 'Total OPEX', value: formatIDR(kpis.totalOpex), emphasis: 'accent' },
                      {
                        label: 'Keuntungan / Kerugian Bersih',
                        value: formatIDR(kpis.netProfit),
                        emphasis: kpis.netProfit >= 0 ? 'positive' : 'negative',
                      },
                      { label: 'Saldo Kas Terkini', value: formatIDR(kpis.cashBalance) },
                    ],
                notes: `Status Iklim Kumbung: Suhu rata-rata ${formatNumber(climateSummary.tempStats.avg, 1)}°C, RH ${formatNumber(climateSummary.rhStats.avg, 0)}% (${climateSummary.idealPct.toFixed(0)}% kepatuhan ambang ideal).`,
              })
            }
          />
        </div>
      </div>

      {/* 10 Interactive Clickable KPI Cards (3 for Pengelola) */}
      <motion.div
        variants={STAGGER_CONTAINER}
        initial="hidden"
        animate="visible"
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          isOpsOnly ? 'lg:grid-cols-3' : 'lg:grid-cols-5'
        } gap-3.5`}
      >
        {displayedCards.map((card) => {
          const Icon = card.icon;
          const valueTone =
            card.tone === 'red'
              ? 'text-red-700'
              : card.tone === 'amber'
                ? 'text-[#A86217]'
                : card.tone === 'green'
                  ? 'text-[#0B5D2A]'
                  : 'text-[#111C15]';

          return (
            <motion.button
              key={card.key}
              type="button"
              variants={STAGGER_ITEM}
              whileTap={{ scale: 0.96 }}
              whileHover={{ y: -2 }}
              transition={SPRING_TACTILE}
              onClick={() => setDrilldown(card.key)}
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/30 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="type-caption font-medium text-[#54675B] truncate">{card.label}</span>
                <div className="w-7 h-7 rounded-xl bg-[#F6F8F7] group-hover:bg-[#0B5D2A]/10 text-[#54675B] group-hover:text-[#0B5D2A] flex items-center justify-center transition-colors shrink-0">
                  <Icon className="w-3.5 h-3.5" />
                </div>
              </div>
              <div
                className={`text-[1.25rem] xl:text-[1.35rem] leading-[1.2] font-bold tracking-[-0.02em] tabular-nums truncate ${valueTone}`}
              >
                {card.value}
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[11px] text-[#6B7E72]">
                <span className="truncate">{card.sub}</span>
                <ArrowUpRight className="w-3.5 h-3.5 opacity-0 group-hover:opacity-100 text-[#0B5D2A] transition-opacity shrink-0" />
              </div>
            </motion.button>
          );
        })}
      </motion.div>

      {/* 11. Grafik Indikator (Interactive Split/Merge + Style Switcher) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8">
          <InteractiveChartCard
            storageKey={isOpsOnly ? 'dashboard-ops-indicator' : 'dashboard-exec-indicator'}
            title={
              isOpsOnly
                ? 'Grafik Indikator Panen Bulanan (KG)'
                : 'Grafik Indikator: Omset vs Pengeluaran vs Laba'
            }
            subtitle={
              isOpsOnly
                ? 'Volume panen aktual per bulan mengikuti Global Filter aktif'
                : 'Perbandingan performa keuangan bulanan secara real-time'
            }
            headerMeta={
              <span className="text-[11px] font-mono tabular-nums text-[#627569]">
                · {monthlyIndicatorSeries.length} bulan
              </span>
            }
            data={monthlyIndicatorSeries}
            xKey="month"
            defaultStyle={isOpsOnly ? 'bar' : 'composed'}
            series={
              isOpsOnly
                ? [
                    {
                      key: 'panenKg',
                      label: 'Panen (KG)',
                      color: '#0B5D2A',
                      unit: 'kg',
                      composedAs: 'bar',
                    },
                  ]
                : [
                    {
                      key: 'omset',
                      label: 'Omset',
                      color: '#0B5D2A',
                      unit: 'idr',
                      composedAs: 'bar',
                    },
                    {
                      key: 'pengeluaran',
                      label: 'Pengeluaran',
                      color: '#D98A36',
                      unit: 'idr',
                      composedAs: 'bar',
                    },
                    {
                      key: 'laba',
                      label: 'Laba Bersih',
                      color: '#15803D',
                      unit: 'idr',
                      composedAs: 'line',
                    },
                  ]
            }
          />
        </div>

        {/* Performance & Climate Health Indicators */}
        <div className="lg:col-span-4 bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#111C15]">Indikator Performa Kumbung</h2>
              <p className="text-xs text-[#627569]">Target produktivitas baglog & kesehatan iklim</p>
            </div>

            {/* Target Panen Progress */}
            <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-[#E2E8E5] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#111C15] inline-flex items-center gap-1.5">
                  <Sprout className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  Target Produktivitas Baglog
                </span>
                <span className="font-mono tabular-nums font-bold text-[#0B5D2A]">
                  {harvestTargetProgress.toFixed(0)}%
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[#E2E8E5] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#0B5D2A] transition-all duration-300"
                  style={{ width: `${harvestTargetProgress}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#627569]">
                <span>Aktual: {formatNumber(kpis.gramPerBaglog, 1)} gr/bgl</span>
                <span>Target: {formatInteger(targetGramPerBaglog)} gr/bgl</span>
              </div>
            </div>

            {/* Climate Status */}
            <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-[#E2E8E5] space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#111C15] inline-flex items-center gap-1.5">
                  <Droplets className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  Status Iklim Kumbung
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${
                    climateSummary.warnings > 0 ? 'text-[#A86217]' : 'text-[#0B5D2A]'
                  }`}
                >
                  {climateSummary.warnings > 0 ? (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  {climateSummary.warnings > 0
                    ? `${climateSummary.warnings} Peringatan`
                    : 'Ideal'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div className="bg-white border border-[#E2E8E5] rounded-xl p-2.5">
                  <div className="text-[11px] text-[#627569]">Suhu Rata-rata</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[#D98A36]">
                    {formatNumber(climateSummary.tempStats.avg, 1)}°C
                  </div>
                  <div className="text-[10px] text-[#7A8D81] font-mono tabular-nums">
                    Ideal {data.settings.tempMin}–{data.settings.tempMax}°C
                  </div>
                </div>
                <div className="bg-white border border-[#E2E8E5] rounded-xl p-2.5">
                  <div className="text-[11px] text-[#627569]">Kelembapan RH</div>
                  <div className="text-base font-bold font-mono tabular-nums text-[#0B5D2A]">
                    {formatNumber(climateSummary.rhStats.avg, 0)}%
                  </div>
                  <div className="text-[10px] text-[#7A8D81] font-mono tabular-nums">
                    Ideal {data.settings.rhMin}–{data.settings.rhMax}%
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-[#627569] font-mono tabular-nums">
                Kepatuhan ambang ideal: {climateSummary.idealPct.toFixed(0)}% ({climateSummary.total}{' '}
                hari tercatat)
              </div>
            </div>
          </div>

          {!isOpsOnly && (
            <div className="pt-3 border-t border-[#E2E8E5] flex items-center justify-between text-xs text-[#627569]">
              <span>Piutang: {formatCompactIDR(kpis.totalReceivables)}</span>
              <span>Utang: {formatCompactIDR(kpis.totalPayables)}</span>
            </div>
          )}
        </div>
      </div>

      {/* Smart Alerts Panel (Client-Side Rule Engine) */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#111C15] inline-flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#0B5D2A]" />
              Smart Alerts Operasional & Keuangan
            </h2>
            <p className="text-xs text-[#627569] mt-0.5">
              Deteksi otomatis iklim, kontaminasi/afkir baglog, stok minimum, upah, dan piutang jatuh tempo
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums font-semibold text-[#54675B]">
            {smartAlerts.length === 0 ? 'Semua indikator normal' : `${smartAlerts.length} perhatian aktif`}
          </span>
        </div>

        {smartAlerts.length === 0 ? (
          <div className="rounded-2xl border border-[#CBE4D4] bg-[#F2FBF5] p-4 flex items-center gap-3 text-xs text-[#0B5D2A]">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <div>
              <div className="font-semibold">Kondisi Farm Prima</div>
              <div className="text-[#4B6356] mt-0.5">
                Tidak ada anomali iklim, kontaminasi tinggi, tagihan tertunda, atau stok kritis yang perlu ditindak saat ini.
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {smartAlerts.map((alert) => {
              const borderClass =
                alert.severity === 'kritis'
                  ? 'border-[#F2C7C7] bg-[#FDF4F4]'
                  : alert.severity === 'peringatan'
                    ? 'border-[#F3DFC1] bg-[#FDF8F0]'
                    : 'border-[#DCE5E0] bg-[#F6F8F7]';
              const badgeColor =
                alert.severity === 'kritis'
                  ? 'text-[#B91C1C]'
                  : alert.severity === 'peringatan'
                    ? 'text-[#A86217]'
                    : 'text-[#0B5D2A]';

              return (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => onNavigate?.(alert.targetPage)}
                  className={`text-left rounded-2xl border p-3.5 transition-all hover:shadow-sm group ${borderClass}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className={`inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide ${badgeColor}`}>
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {alert.severity === 'kritis'
                          ? 'Kritis'
                          : alert.severity === 'peringatan'
                            ? 'Peringatan'
                            : 'Info'}{' '}
                        • {alert.category}
                      </span>
                    </div>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[#7A8D81] group-hover:text-[#0B5D2A] shrink-0" />
                  </div>
                  <div className="text-xs font-bold text-[#111C15] mt-1.5">{alert.title}</div>
                  <div className="text-[11px] text-[#54675B] mt-1 leading-relaxed">{alert.detail}</div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 5-Section Standardized KPI Drill-Down Modal */}
      <KpiDrilldownModal
        drilldown={drilldown}
        onClose={() => setDrilldown(null)}
        data={data}
        role={role}
        filter={filter}
        filteredTx={filteredTx}
        filteredProd={filteredProd}
        filteredClimate={filteredClimate}
        filteredAttendance={filteredAttendance}
        effectiveEndDate={effectiveEndDate}
        onNavigateRoute={onNavigateRoute}
      />

      <WhatsAppPreviewModal
        payload={
          waInvestorOpen
            ? {
                title: 'Laporan Ringkas Investor (WhatsApp)',
                recipientName: 'Investor / Pemodal',
                phone: data.settings.adminWa || '',
                message: buildInvestorSummaryMessage({
                  settings: data.settings,
                  farmName: data.tenant.farmName,
                  period: periodBadge,
                  totalHarvestKg: kpis.totalHarvestKg,
                  avgTemp: climateSummary.tempStats.avg,
                  avgRh: climateSummary.rhStats.avg,
                  totalRevenue: kpis.revenueTiramo,
                  netProfit: kpis.netProfit,
                  kumbungStatus:
                    climateSummary.warnings > 0
                      ? `Perlu perhatian (${climateSummary.warnings} log iklim di luar ambang)`
                      : `Optimal (${climateSummary.idealPct.toFixed(0)}% ideal)`,
                }),
              }
            : null
        }
        onClose={() => setWaInvestorOpen(false)}
      />
    </div>
  );
}
