import { useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CheckCircle2,
  Coins,
  GitCompare,
  Layers,
  Receipt,
  Sprout,
  Thermometer,
  TrendingUp,
} from 'lucide-react';
import type { GlobalFilterState, Role, WorkspaceData } from '../types';
import {
  computeDescriptiveStats,
  computeExecutiveKPIs,
  computePearsonCorrelation,
  evaluateClimateLog,
  filterByGlobal,
  formatGlobalFilterBadge,
} from '../utils/accounting';
import {
  formatCompactIDR,
  formatDateID,
  formatIDR,
  formatInteger,
  formatNumber,
} from '../utils/format';
import { GlobalFilterBar } from '../components/GlobalFilterBar';
import {
  FilterDataPopover,
  FilterEmptyState,
  type FilterDataField,
} from '../components/FilterDataPopover';
import { isWithinDateRange } from '../utils/dateFilterHelper';
import { InteractiveChartCard } from '../components/InteractiveChartCard';
import { UniversalKpiModal, type UniversalKpiPayload } from '../components/UniversalKpiModal';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { useDataSync } from '../context/DataSyncContext';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { getPaymentStatusMeta } from '../utils/paymentStatusHelper';

interface StatisticsPageProps {
  data: WorkspaceData;
  role: Role;
  filter: GlobalFilterState;
  onFilterChange: (next: GlobalFilterState) => void;
  initialTab?: string;
  onNavigateRoute?: (route: string) => void;
}

type StatTabKey =
  | 'ringkasan'
  | 'deskriptif'
  | 'penjualan'
  | 'bulanan'
  | 'produksi'
  | 'iklim'
  | 'korelasi'
  | 'keuangan'
  | 'grafik';

const CHART_COLORS = ['#0B5D2A', '#15803D', '#D98A36', '#4A7C59', '#94A39B'];

function interpretCorrelation(r: number | null): { label: string; tone: string } {
  if (r === null) return { label: 'Data belum cukup', tone: 'text-[#6B7E72]' };
  const abs = Math.abs(r);
  const dir = r >= 0 ? 'Positif' : 'Negatif';
  if (abs >= 0.7) return { label: `Korelasi ${dir} Kuat`, tone: r >= 0 ? 'text-[#0B5D2A]' : 'text-[#A86217]' };
  if (abs >= 0.4) return { label: `Korelasi ${dir} Sedang`, tone: 'text-[#15803D]' };
  if (abs >= 0.15) return { label: `Korelasi ${dir} Lemah`, tone: 'text-[#54675B]' };
  return { label: 'Hampir Tidak Berkorelasi', tone: 'text-[#6B7E72]' };
}

export function StatisticsPage({
  data,
  role,
  filter,
  onFilterChange,
  initialTab,
  onNavigateRoute,
}: StatisticsPageProps) {
  const isOpsOnly = role === 'pengelola';
  const { openPrintPreview } = useDataSync();
  const [kpiModal, setKpiModal] = useState<UniversalKpiPayload | null>(null);
  const [tab, setTab] = useState<StatTabKey>(
    (initialTab as StatTabKey) || (isOpsOnly ? 'produksi' : 'ringkasan')
  );

  useEffect(() => {
    if (initialTab) {
      const next = initialTab as StatTabKey;
      if (isOpsOnly && next !== 'produksi' && next !== 'iklim') {
        setTab('produksi');
      } else {
        setTab(next);
      }
    }
  }, [initialTab, isOpsOnly]);

  useEffect(() => {
    if (isOpsOnly && tab !== 'produksi' && tab !== 'iklim') {
      setTab('produksi');
    }
  }, [isOpsOnly, tab]);

  const [statCategoryFilter, setStatCategoryFilter] = useState('ALL');
  const [statProductFilter, setStatProductFilter] = useState('ALL');
  const [statTxCodeFilter, setStatTxCodeFilter] = useState('ALL');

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

  const statCategoryOptions = useMemo(() => {
    const set = new Set<string>();
    data.transactions.forEach((t) => {
      if (t.salesChannel?.trim()) set.add(t.salesChannel.trim());
      if (t.category?.trim()) set.add(t.category.trim());
    });
    return [
      { value: 'ALL', label: 'Semua Kategori / Saluran' },
      ...Array.from(set)
        .sort((a, b) => a.localeCompare(b))
        .map((c) => ({ value: c, label: c })),
    ];
  }, [data.transactions]);

  const statProductOptions = useMemo(() => {
    const set = new Set<string>(['Grade A', 'Grade B', 'Grade BS']);
    data.transactions.forEach((t) => {
      if (t.productName?.trim()) set.add(t.productName.trim());
    });
    return [
      { value: 'ALL', label: 'Semua Produk / Grade' },
      ...Array.from(set)
        .sort((a, b) => a.localeCompare(b))
        .map((p) => ({ value: p, label: p })),
    ];
  }, [data.transactions]);

  const statFilterFields = useMemo<FilterDataField[]>(
    () => [
      {
        key: 'cycleId',
        label: 'Siklus Produksi',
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
        key: 'category',
        label: 'Kategori / Saluran Penjualan',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari kategori / saluran...',
        options: statCategoryOptions,
      },
      {
        key: 'product',
        label: 'Jenis Produk / Grade',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari produk / grade...',
        options: statProductOptions,
      },
      {
        key: 'txCode',
        label: 'Jenis Transaksi',
        type: 'select',
        defaultValue: 'ALL',
        searchPlaceholder: 'Cari kode transaksi...',
        options: [
          { value: 'ALL', label: 'Semua Kode (9 Jenis)' },
          { value: 'PJL', label: 'PJL — Penjualan', badge: 'PJL' },
          { value: 'OPX', label: 'OPX — Beban Operasional', badge: 'OPX' },
          { value: 'CPX', label: 'CPX — Belanja Modal', badge: 'CPX' },
          { value: 'MDL', label: 'MDL — Modal Investor', badge: 'MDL' },
          { value: 'PMD', label: 'PMD — Bagi Hasil / PMD', badge: 'PMD' },
          { value: 'UTG', label: 'UTG — Utang', badge: 'UTG' },
          { value: 'PTG', label: 'PTG — Piutang', badge: 'PTG' },
          { value: 'KSB', label: 'KSB — Kasbon', badge: 'KSB' },
          { value: 'REK', label: 'REK — Rekonsiliasi', badge: 'REK' },
        ],
      },
    ],
    [cycles, statCategoryOptions, statProductOptions]
  );

  const resetAllStatFilters = () => {
    setStatCategoryFilter('ALL');
    setStatProductFilter('ALL');
    setStatTxCodeFilter('ALL');
    onFilterChange({
      ...filter,
      cycleId: 'ALL',
      year: 'ALL',
      month: 'ALL',
      startDate: '',
      endDate: '',
    });
  };

  const filteredTx = useMemo(() => {
    const base = filterByGlobal(data.transactions, filter);
    return base.filter((t) => {
      if (!isWithinDateRange(t.date, filter.startDate, filter.endDate)) return false;
      if (statTxCodeFilter !== 'ALL' && t.txCode !== statTxCodeFilter) return false;
      if (statCategoryFilter !== 'ALL') {
        const ch = (t.salesChannel || '').trim().toLowerCase();
        const cat = (t.category || '').trim().toLowerCase();
        const target = statCategoryFilter.toLowerCase();
        if (ch !== target && cat !== target) return false;
      }
      if (statProductFilter !== 'ALL') {
        const prod = `${t.productName || ''} ${t.description || ''}`.toLowerCase();
        if (!prod.includes(statProductFilter.toLowerCase())) return false;
      }
      return true;
    });
  }, [data.transactions, filter, statTxCodeFilter, statCategoryFilter, statProductFilter]);

  const filteredProd = useMemo(() => {
    const base = filterByGlobal(data.productionLogs, filter);
    return base.filter((p) => {
      if (!isWithinDateRange(p.date, filter.startDate, filter.endDate)) return false;
      if (statProductFilter === 'Grade A') return (p.gradeAKg || 0) > 0;
      if (statProductFilter === 'Grade B') return (p.gradeBKg || 0) > 0;
      if (statProductFilter === 'Grade BS') return (p.gradeBsKg || 0) > 0;
      return true;
    });
  }, [data.productionLogs, filter, statProductFilter]);

  const filteredClimate = useMemo(
    () =>
      filterByGlobal(data.climateLogs, filter).filter((c) =>
        isWithinDateRange(c.date, filter.startDate, filter.endDate)
      ),
    [data.climateLogs, filter]
  );

  const filteredAttendance = useMemo(
    () =>
      filterByGlobal(data.attendanceLogs, filter).filter((a) =>
        isWithinDateRange(a.date, filter.startDate, filter.endDate)
      ),
    [data.attendanceLogs, filter]
  );

  const kpis = useMemo(
    () =>
      computeExecutiveKPIs(
        filteredTx,
        filteredProd,
        data.masterItems,
        data.settings,
        filter.cycleId,
        filteredAttendance
      ),
    [filteredTx, filteredProd, filteredAttendance, data.masterItems, data.settings, filter.cycleId]
  );

  // 1. Ringkasan Data
  const dataSummary = useMemo(() => {
    const allDates = [
      ...filteredTx.map((t) => t.date),
      ...filteredProd.map((p) => p.date),
      ...filteredClimate.map((c) => c.date),
    ].sort();
    const activeCycleSet = new Set<string>([
      ...filteredTx.map((t) => t.cycleId),
      ...filteredProd.map((p) => p.cycleId),
    ]);
    return {
      txCount: filteredTx.length,
      prodDays: new Set(filteredProd.map((p) => p.date)).size,
      climateDays: new Set(filteredClimate.map((c) => c.date)).size,
      attendanceCount: filteredAttendance.length,
      cycleCount: activeCycleSet.size,
      minDate: allDates[0] || '',
      maxDate: allDates[allDates.length - 1] || '',
    };
  }, [filteredTx, filteredProd, filteredClimate, filteredAttendance]);

  // 2. Statistik Deskriptif (Mean, Median, Min, Max, StdDev)
  const descriptiveRows = useMemo(() => {
    // Aggregate harvest per day
    const harvestByDay = new Map<string, number>();
    filteredProd.forEach((p) =>
      harvestByDay.set(p.date, (harvestByDay.get(p.date) || 0) + p.harvestKg)
    );
    // Aggregate omzet per day
    const omzetByDay = new Map<string, number>();
    const unitPrices: number[] = [];
    filteredTx
      .filter((t) => t.txCode === 'PJL' && t.total > 0)
      .forEach((t) => {
        omzetByDay.set(t.date, (omzetByDay.get(t.date) || 0) + t.total);
        if (t.quantity > 0) unitPrices.push(t.total / t.quantity);
      });

    const evals = filteredClimate.map((c) => evaluateClimateLog(c, data.settings));

    return [
      {
        label: 'Hasil Panen / Hari (KG)',
        stats: computeDescriptiveStats(Array.from(harvestByDay.values())),
        format: (v: number) => `${formatNumber(v, 1)} KG`,
      },
      {
        label: 'Omzet Penjualan / Hari (IDR)',
        stats: computeDescriptiveStats(Array.from(omzetByDay.values())),
        format: (v: number) => formatIDR(v),
      },
      {
        label: 'Harga Jual Aktual / KG (IDR)',
        stats: computeDescriptiveStats(unitPrices),
        format: (v: number) => formatIDR(v),
      },
      {
        label: 'Suhu Kumbung Harian (°C)',
        stats: computeDescriptiveStats(evals.map((e) => e.avgTemp)),
        format: (v: number) => `${formatNumber(v, 2)}°C`,
      },
      {
        label: 'Kelembapan Kumbung (% RH)',
        stats: computeDescriptiveStats(evals.map((e) => e.avgRh)),
        format: (v: number) => `${formatNumber(v, 1)}%`,
      },
    ];
  }, [filteredProd, filteredTx, filteredClimate, data.settings]);

  // 3. Analisis Penjualan
  const salesAnalysis = useMemo(() => {
    const pjl = filteredTx.filter((t) => t.txCode === 'PJL');
    const totalSalesValue = pjl.reduce((s, t) => s + t.total, 0);

    const byChannel = new Map<
      string,
      { channel: string; count: number; kg: number; revenue: number }
    >();
    const byCustomer = new Map<
      string,
      { customer: string; count: number; kg: number; revenue: number }
    >();

    pjl.forEach((t) => {
      const ch = t.salesChannel || t.category || 'Lainnya';
      const curCh = byChannel.get(ch) || { channel: ch, count: 0, kg: 0, revenue: 0 };
      curCh.count += 1;
      curCh.kg += t.quantity;
      curCh.revenue += t.total;
      byChannel.set(ch, curCh);

      const cust = t.counterparty || 'Umum';
      const curCust = byCustomer.get(cust) || { customer: cust, count: 0, kg: 0, revenue: 0 };
      curCust.count += 1;
      curCust.kg += t.quantity;
      curCust.revenue += t.total;
      byCustomer.set(cust, curCust);
    });

    const channels = Array.from(byChannel.values())
      .map((c) => ({
        ...c,
        sharePct: totalSalesValue > 0 ? (c.revenue / totalSalesValue) * 100 : 0,
        avgPerTx: c.count > 0 ? c.revenue / c.count : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    const customers = Array.from(byCustomer.values())
      .map((c) => ({
        ...c,
        avgPerTx: c.count > 0 ? c.revenue / c.count : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    return { channels, customers, totalSalesValue, txCount: pjl.length };
  }, [filteredTx]);

  // 4. Tren Bulanan
  const monthlyTrend = useMemo(() => {
    const map = new Map<
      string,
      { month: string; harvestKg: number; omzet: number; opex: number; capex: number; laba: number }
    >();
    filteredProd.forEach((p) => {
      const key = p.date.slice(0, 7);
      const curr = map.get(key) || { month: key, harvestKg: 0, omzet: 0, opex: 0, capex: 0, laba: 0 };
      curr.harvestKg += p.harvestKg;
      map.set(key, curr);
    });
    filteredTx.forEach((t) => {
      const key = t.date.slice(0, 7);
      const curr = map.get(key) || { month: key, harvestKg: 0, omzet: 0, opex: 0, capex: 0, laba: 0 };
      if (t.txCode === 'PJL') curr.omzet += t.total;
      if (t.txCode === 'OPX') curr.opex += t.total;
      if (t.txCode === 'CPX') curr.capex += t.total;
      map.set(key, curr);
    });
    return Array.from(map.values())
      .map((r) => ({ ...r, laba: r.omzet - r.opex }))
      .sort((a, b) => a.month.localeCompare(b.month));
  }, [filteredProd, filteredTx]);

  // 5. Analisis Produksi per Siklus (termasuk ringkasan siklus yang sudah diarsipkan)
  const productionAnalysis = useMemo(() => {
    const summaryByCycle = new Map(
      (data.cycleSummaries || []).map((cs) => [cs.cycleId, cs])
    );

    const perCycle = cycles.map((c) => {
      const baglog = Number(c.meta.baglogCount || 10000);
      const target = Number(c.meta.targetGramPerBaglog || 420);
      const cProd = filteredProd.filter((p) => p.cycleId === c.code);
      const cSales = filteredTx.filter((t) => t.cycleId === c.code && t.txCode === 'PJL');
      const archivedSummary = summaryByCycle.get(c.code);
      const liveHarvestKg = cProd.reduce((s, p) => s + p.harvestKg, 0);
      const harvestKg =
        liveHarvestKg > 0
          ? liveHarvestKg
          : archivedSummary && (filter.cycleId === 'ALL' || filter.cycleId === c.code)
            ? archivedSummary.totalHarvestKg
            : 0;
      let soldKg = 0;
      let freeKg = 0;
      cSales.forEach((t) => {
        const isFree = t.total === 0 || t.salesChannel.toLowerCase().includes('gratis');
        if (isFree) freeKg += t.quantity;
        else soldKg += t.quantity;
      });
      const shrinkKg = Math.max(0, harvestKg - soldKg - freeKg);
      const gramPerBaglog = baglog > 0 ? (harvestKg * 1000) / baglog : 0;
      return {
        code: c.code,
        name: archivedSummary?.purgedRawLogs ? `${c.name} (Arsip)` : c.name,
        baglog,
        target,
        harvestKg,
        soldKg,
        freeKg,
        shrinkKg,
        gramPerBaglog,
        achievementPct: target > 0 ? (gramPerBaglog / target) * 100 : 0,
      };
    });

    // Cumulative harvest curve
    let cum = 0;
    const cumulativeCurve = [...filteredProd]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((p) => {
        cum += p.harvestKg;
        return {
          date: p.date.slice(5),
          dailyKg: p.harvestKg,
          cumKg: Number(cum.toFixed(1)),
        };
      });

    return { perCycle, cumulativeCurve };
  }, [cycles, filteredProd, filteredTx, data.cycleSummaries, filter.cycleId]);

  // 6. Iklim Kumbung per Jam (07.00, 12.00, 15.00)
  const climateAnalysis = useMemo(() => {
    const evals = filteredClimate.map((c) => ({
      log: c,
      ev: evaluateClimateLog(c, data.settings),
    }));
    const idealCount = evals.filter((x) => !x.ev.isWarning).length;
    const warnCount = evals.filter((x) => x.ev.isWarning).length;
    const total = evals.length;

    const slots = [
      {
        slot: 'Pagi (07.00 WIB)',
        temp: computeDescriptiveStats(filteredClimate.map((c) => c.temp07)),
        rh: computeDescriptiveStats(filteredClimate.map((c) => c.rh07)),
      },
      {
        slot: 'Siang (12.00 WIB)',
        temp: computeDescriptiveStats(filteredClimate.map((c) => c.temp12)),
        rh: computeDescriptiveStats(filteredClimate.map((c) => c.rh12)),
      },
      {
        slot: 'Sore (15.00 WIB)',
        temp: computeDescriptiveStats(filteredClimate.map((c) => c.temp15)),
        rh: computeDescriptiveStats(filteredClimate.map((c) => c.rh15)),
      },
    ];

    const timeSeries = [...evals]
      .sort((a, b) => a.log.date.localeCompare(b.log.date))
      .map(({ log, ev }) => ({
        date: log.date.slice(5),
        temp07: log.temp07,
        temp12: log.temp12,
        temp15: log.temp15,
        avgTemp: Number(ev.avgTemp.toFixed(1)),
        avgRh: Number(ev.avgRh.toFixed(1)),
      }));

    return {
      slots,
      idealCount,
      warnCount,
      total,
      idealPct: total > 0 ? (idealCount / total) * 100 : 0,
      warnPct: total > 0 ? (warnCount / total) * 100 : 0,
      warnings: evals.filter((x) => x.ev.isWarning).sort((a, b) => b.log.date.localeCompare(a.log.date)),
      timeSeries,
    };
  }, [filteredClimate, data.settings]);

  // 7. Korelasi & Tren (Suhu vs Panen, RH vs Panen, Upah vs Output KG)
  const correlationAnalysis = useMemo(() => {
    const prodByDate = new Map<string, number>();
    filteredProd.forEach((p) =>
      prodByDate.set(p.date, (prodByDate.get(p.date) || 0) + p.harvestKg)
    );

    const wageByDate = new Map<string, number>();
    filteredAttendance.forEach((a) =>
      wageByDate.set(a.date, (wageByDate.get(a.date) || 0) + a.totalWage)
    );

    const tempHarvestPairs: Array<{ date: string; temp: number; rh: number; harvestKg: number }> = [];
    filteredClimate.forEach((c) => {
      const harvestKg = prodByDate.get(c.date);
      if (harvestKg !== undefined) {
        const ev = evaluateClimateLog(c, data.settings);
        tempHarvestPairs.push({
          date: c.date.slice(5),
          temp: Number(ev.avgTemp.toFixed(1)),
          rh: Number(ev.avgRh.toFixed(1)),
          harvestKg,
        });
      }
    });

    const wageHarvestPairs: Array<{ date: string; wage: number; harvestKg: number }> = [];
    prodByDate.forEach((harvestKg, dt) => {
      const wage = wageByDate.get(dt);
      if (wage !== undefined) {
        wageHarvestPairs.push({ date: dt.slice(5), wage, harvestKg });
      }
    });

    const rTempHarvest = computePearsonCorrelation(
      tempHarvestPairs.map((p) => p.temp),
      tempHarvestPairs.map((p) => p.harvestKg)
    );
    const rRhHarvest = computePearsonCorrelation(
      tempHarvestPairs.map((p) => p.rh),
      tempHarvestPairs.map((p) => p.harvestKg)
    );
    const rWageHarvest = computePearsonCorrelation(
      wageHarvestPairs.map((p) => p.wage),
      wageHarvestPairs.map((p) => p.harvestKg)
    );

    return {
      rTempHarvest,
      rRhHarvest,
      rWageHarvest,
      tempHarvestPairs,
      wageHarvestPairs,
    };
  }, [filteredProd, filteredClimate, filteredAttendance, data.settings]);

  // 8. Keuangan & Produktivitas
  const financeProductivity = useMemo(() => {
    const costPerKg = kpis.totalHarvestKg > 0 ? kpis.totalOpex / kpis.totalHarvestKg : 0;
    const avgSellingPrice = kpis.soldKg > 0 ? kpis.totalRevenue / kpis.soldKg : 0;
    const profitMarginPct = kpis.totalRevenue > 0 ? (kpis.netProfit / kpis.totalRevenue) * 100 : 0;
    const capitalBase = kpis.totalCapitalIn > 0 ? kpis.totalCapitalIn : kpis.totalOpex + kpis.totalCapex;
    const roiPct = capitalBase > 0 ? (kpis.netProfit / capitalBase) * 100 : 0;
    const costPerBaglog = kpis.activeBaglogCount > 0 ? kpis.totalOpex / kpis.activeBaglogCount : 0;
    const revenuePerBaglog =
      kpis.activeBaglogCount > 0 ? kpis.totalRevenue / kpis.activeBaglogCount : 0;
    return {
      costPerKg,
      avgSellingPrice,
      spreadPerKg: avgSellingPrice - costPerKg,
      profitMarginPct,
      roiPct,
      costPerBaglog,
      revenuePerBaglog,
    };
  }, [kpis]);

  const periodBadge = useMemo(() => formatGlobalFilterBadge(filter, cycles), [filter, cycles]);

  const handleExportActiveStat = () => {
    if (tab === 'deskriptif') {
      return exportDatasetToExcel(
        'Statistik_Deskriptif',
        'Deskriptif',
        descriptiveRows.map((r) => ({
          Variabel: r.label,
          Jumlah_N: r.stats.count,
          Rata_Rata: Number(r.stats.avg.toFixed(2)),
          Median: Number(r.stats.median.toFixed(2)),
          Minimum: Number(r.stats.min.toFixed(2)),
          Maksimum: Number(r.stats.max.toFixed(2)),
          Std_Deviasi: Number(r.stats.stdDev.toFixed(2)),
        }))
      );
    }
    if (tab === 'penjualan') {
      return exportDatasetToExcel(
        'Statistik_Penjualan',
        'Saluran_Penjualan',
        salesAnalysis.channels.map((ch) => ({
          Saluran: ch.channel,
          Jumlah_Nota: ch.count,
          Volume_Kg: ch.kg,
          Omzet: ch.revenue,
          Kontribusi_Pct: Number(ch.sharePct.toFixed(2)),
          Rata_Rata_Per_Nota: Math.round(ch.avgPerTx),
        }))
      );
    }
    if (tab === 'produksi') {
      return exportDatasetToExcel(
        'Statistik_Produksi',
        'Produksi_Siklus',
        productionAnalysis.perCycle.map((c) => ({
          Kode_Siklus: c.code,
          Nama_Siklus: c.name,
          Baglog: c.baglog,
          Panen_Kg: c.harvestKg,
          Terjual_Kg: c.soldKg,
          Gratis_Kg: c.freeKg,
          Susut_Stok_Kg: c.shrinkKg,
          Gram_Per_Baglog: Number(c.gramPerBaglog.toFixed(2)),
          Capaian_Target_Pct: Number(c.achievementPct.toFixed(1)),
        }))
      );
    }
    if (tab === 'iklim') {
      return exportDatasetToExcel(
        'Statistik_Iklim',
        'Iklim_Per_Jam',
        climateAnalysis.slots.map((s) => ({
          Waktu: s.slot,
          Suhu_Rata_C: Number(s.temp.avg.toFixed(2)),
          Suhu_Min_C: Number(s.temp.min.toFixed(2)),
          Suhu_Max_C: Number(s.temp.max.toFixed(2)),
          RH_Rata_Pct: Number(s.rh.avg.toFixed(1)),
          RH_Min_Pct: Number(s.rh.min.toFixed(1)),
          RH_Max_Pct: Number(s.rh.max.toFixed(1)),
        }))
      );
    }
    return exportDatasetToExcel(
      'Statistik_Tren_Bulanan',
      'Tren_Bulanan',
      monthlyTrend.map((m) => ({
        Bulan: m.month,
        Panen_Kg: m.harvestKg,
        Omset: m.omzet,
        OPEX: m.opex,
        CAPEX: m.capex,
        Laba_Bersih: m.laba,
      }))
    );
  };

  const handlePrintActiveStat = () => {
    if (tab === 'deskriptif') {
      openPrintPreview({
        title: 'Laporan Statistik Deskriptif Usaha',
        subtitle: 'Mean, Median, Minimum, Maksimum & Standar Deviasi',
        periodLabel: periodBadge,
        mode: 'table',
        paperSize: 'A4',
        orientation: 'landscape',
        columns: [
          { key: 'var', label: 'Variabel Pengamatan' },
          { key: 'n', label: 'N', align: 'right', numeric: true },
          { key: 'avg', label: 'Mean', align: 'right', numeric: true },
          { key: 'med', label: 'Median', align: 'right', numeric: true },
          { key: 'min', label: 'Min', align: 'right', numeric: true },
          { key: 'max', label: 'Max', align: 'right', numeric: true },
          { key: 'sd', label: 'Std. Dev (σ)', align: 'right', numeric: true },
        ],
        rows: descriptiveRows.map((r) => ({
          var: r.label,
          n: r.stats.count,
          avg: r.format(r.stats.avg),
          med: r.format(r.stats.median),
          min: r.format(r.stats.min),
          max: r.format(r.stats.max),
          sd: r.format(r.stats.stdDev),
        })),
      });
      return;
    }

    if (tab === 'penjualan') {
      openPrintPreview({
        title: 'Laporan Analisis Saluran Penjualan',
        subtitle: 'Kontribusi omzet, volume & rata-rata nota per saluran distribusi',
        periodLabel: periodBadge,
        mode: 'table',
        paperSize: 'A4',
        orientation: 'landscape',
        summaryCards: [
          { label: 'Total Omzet Penjualan', value: formatIDR(salesAnalysis.totalSalesValue), emphasis: 'positive' },
          { label: 'Jumlah Nota', value: `${salesAnalysis.txCount} Nota` },
        ],
        columns: [
          { key: 'ch', label: 'Saluran' },
          { key: 'cnt', label: 'Nota', align: 'right', numeric: true },
          { key: 'kg', label: 'Volume (KG)', align: 'right', numeric: true },
          { key: 'rev', label: 'Omzet', align: 'right', numeric: true },
          { key: 'share', label: 'Kontribusi', align: 'right', numeric: true },
          { key: 'avg', label: 'Rata-rata / Nota', align: 'right', numeric: true },
        ],
        rows: salesAnalysis.channels.map((ch) => ({
          ch: ch.channel,
          cnt: ch.count,
          kg: formatNumber(ch.kg, 1),
          rev: formatIDR(ch.revenue),
          share: `${ch.sharePct.toFixed(1)}%`,
          avg: formatIDR(ch.avgPerTx),
        })),
      });
      return;
    }

    if (tab === 'produksi') {
      openPrintPreview({
        title: 'Laporan Analisis Produksi per Siklus',
        subtitle: 'Perbandingan capaian panen, penjualan, susut & gram/baglog',
        periodLabel: periodBadge,
        mode: 'table',
        paperSize: 'A4',
        orientation: 'landscape',
        summaryCards: [
          { label: 'Total Panen Aktual', value: `${formatNumber(kpis.totalHarvestKg, 1)} KG`, emphasis: 'positive' },
          { label: 'Terjual Aktual', value: `${formatNumber(kpis.soldKg, 1)} KG` },
          { label: 'Rata-rata / Baglog', value: `${formatNumber(kpis.gramPerBaglog, 1)} gr`, emphasis: 'accent' },
        ],
        columns: [
          { key: 'cycle', label: 'Siklus' },
          { key: 'baglog', label: 'Baglog', align: 'right', numeric: true },
          { key: 'harvest', label: 'Panen (KG)', align: 'right', numeric: true },
          { key: 'sold', label: 'Terjual (KG)', align: 'right', numeric: true },
          { key: 'gpb', label: 'gr/Baglog', align: 'right', numeric: true },
          { key: 'pct', label: 'Capaian Target', align: 'right', numeric: true },
        ],
        rows: productionAnalysis.perCycle.map((c) => ({
          cycle: `${c.name} (${c.code})`,
          baglog: formatInteger(c.baglog),
          harvest: formatNumber(c.harvestKg, 1),
          sold: formatNumber(c.soldKg, 1),
          gpb: formatNumber(c.gramPerBaglog, 1),
          pct: `${c.achievementPct.toFixed(1)}%`,
        })),
      });
      return;
    }

    if (tab === 'iklim') {
      openPrintPreview({
        title: 'Laporan Statistik Iklim Kumbung',
        subtitle: `Kepatuhan ambang ideal ${climateAnalysis.idealPct.toFixed(1)}% (${climateAnalysis.idealCount}/${climateAnalysis.total} hari)`,
        periodLabel: periodBadge,
        mode: 'table',
        paperSize: 'A4',
        orientation: 'landscape',
        columns: [
          { key: 'slot', label: 'Waktu Pengukuran' },
          { key: 'tAvg', label: 'Suhu Mean', align: 'right', numeric: true },
          { key: 'tRange', label: 'Suhu Min–Max', align: 'right', numeric: true },
          { key: 'rhAvg', label: 'RH Mean', align: 'right', numeric: true },
          { key: 'rhRange', label: 'RH Min–Max', align: 'right', numeric: true },
        ],
        rows: climateAnalysis.slots.map((s) => ({
          slot: s.slot,
          tAvg: `${formatNumber(s.temp.avg, 1)}°C`,
          tRange: `${formatNumber(s.temp.min, 1)}–${formatNumber(s.temp.max, 1)}°C`,
          rhAvg: `${formatNumber(s.rh.avg, 1)}%`,
          rhRange: `${formatNumber(s.rh.min, 0)}–${formatNumber(s.rh.max, 0)}%`,
        })),
      });
      return;
    }

    openPrintPreview({
      title: 'Laporan Statistik & Analisis Usaha',
      subtitle: 'Ringkasan tren bulanan, produktivitas & rasio profitabilitas',
      periodLabel: periodBadge,
      mode: 'table',
      paperSize: 'A4',
      orientation: 'landscape',
      summaryCards: [
        { label: 'Biaya / KG Panen', value: formatIDR(financeProductivity.costPerKg) },
        { label: 'Harga Jual Rata-rata', value: formatIDR(financeProductivity.avgSellingPrice), emphasis: 'positive' },
        { label: 'Margin Laba', value: `${financeProductivity.profitMarginPct.toFixed(1)}%`, emphasis: 'positive' },
        { label: 'Estimasi ROI', value: `${financeProductivity.roiPct.toFixed(1)}%`, emphasis: 'accent' },
      ],
      columns: [
        { key: 'month', label: 'Bulan' },
        { key: 'panen', label: 'Panen (KG)', align: 'right', numeric: true },
        { key: 'omset', label: 'Omset', align: 'right', numeric: true },
        { key: 'opex', label: 'OPEX', align: 'right', numeric: true },
        { key: 'laba', label: 'Laba Bersih', align: 'right', numeric: true },
        { key: 'margin', label: 'Margin', align: 'right', numeric: true },
      ],
      rows: monthlyTrend.map((m) => ({
        month: m.month,
        panen: `${formatNumber(m.harvestKg, 1)} KG`,
        omset: formatIDR(m.omzet),
        opex: formatIDR(m.opex),
        laba: formatIDR(m.laba),
        margin: m.omzet > 0 ? `${((m.laba / m.omzet) * 100).toFixed(1)}%` : '-',
      })),
    });
  };

  return (
    <div className="space-y-5">
      {/* Synchronized Global Filter + Popover Filter Data + Quick Export & Print */}
      <div className="flex flex-col xl:flex-row xl:items-center gap-3">
        <div className="flex-1 min-w-0">
          <GlobalFilterBar filter={filter} onChange={onFilterChange} cycles={cycles} years={years} />
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
          <FilterDataPopover
            title="Filter Data Statistik"
            fields={statFilterFields}
            values={{
              cycleId: filter.cycleId || 'ALL',
              category: statCategoryFilter,
              product: statProductFilter,
              txCode: statTxCodeFilter,
            }}
            showDateRange
            dateFrom={filter.startDate || ''}
            dateTo={filter.endDate || ''}
            onApply={({ values: next, dateFrom, dateTo }) => {
              setStatCategoryFilter(next.category || 'ALL');
              setStatProductFilter(next.product || 'ALL');
              setStatTxCodeFilter(next.txCode || 'ALL');
              onFilterChange({
                ...filter,
                cycleId: next.cycleId || 'ALL',
                startDate: dateFrom,
                endDate: dateTo,
              });
            }}
            onReset={resetAllStatFilters}
          />
          <ExcelToolbarMenu
            allowImport={false}
            onExportFiltered={handleExportActiveStat}
            onPrint={handlePrintActiveStat}
          />
        </div>
      </div>

      {filteredTx.length === 0 && filteredProd.length === 0 && filteredClimate.length === 0 && (
        <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl">
          <FilterEmptyState
            title="Tidak ada data statistik untuk filter aktif"
            description="Rentang tanggal, siklus, kategori, atau jenis transaksi yang dipilih menghasilkan 0 data. Klik Reset Filter untuk menampilkan kembali seluruh analitik."
            onReset={resetAllStatFilters}
          />
        </div>
      )}

      {/* 1. RINGKASAN DATA */}
      {tab === 'ringkasan' && !isOpsOnly && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Total Entri Transaksi',
                  icon: Receipt,
                  periodBadge,
                  heroValue: `${formatInteger(dataSummary.txCount)} Entri`,
                  heroTone: 'green',
                  statusLine: `Mencakup seluruh 9 kode transaksi pada periode ${periodBadge}`,
                  breakdown: [
                    { label: 'Penjualan (PJL)', sign: '+', value: `${filteredTx.filter((t) => t.txCode === 'PJL').length} entri`, tone: 'green' },
                    { label: 'Biaya OPEX (OPX)', sign: '+', value: `${filteredTx.filter((t) => t.txCode === 'OPX').length} entri`, tone: 'amber' },
                    { label: 'Investasi CAPEX (CPX)', sign: '+', value: `${filteredTx.filter((t) => t.txCode === 'CPX').length} entri` },
                    { label: 'Modal, Utang, Piutang & Lainnya', sign: '+', value: `${filteredTx.filter((t) => !['PJL', 'OPX', 'CPX'].includes(t.txCode)).length} entri` },
                    { label: 'Total Entri Transaksi', sign: '=', value: `${formatInteger(dataSummary.txCount)} entri`, emphasis: true, tone: 'green' },
                  ],
                  records: filteredTx.map((t) => ({
                    id: t.id,
                    date: formatDateID(t.date),
                    code: t.txNumber || t.txCode,
                    description: `${t.category} — ${t.description || t.counterparty || '-'}`,
                    nominal: formatIDR(t.total),
                    nominalTone: t.txCode === 'PJL' ? 'green' : t.txCode === 'OPX' ? 'amber' : 'neutral',
                    rawAmount: t.total,
                    details: [
                      { label: 'Kode', value: t.txCode },
                      { label: 'Siklus', value: t.cycleId },
                      {
                        label: 'Status Bayar',
                        value: getPaymentStatusMeta({
                          rawStatus: t.status || t.paymentStatus,
                          paidAmount: t.paidAmount,
                          totalAmount: t.total,
                          invoiceStatus: t.invoiceStatus,
                        }).label,
                      },
                      { label: 'Metode', value: t.paymentMethod },
                    ],
                  })),
                  relatedRoute: '/akuntansi/daftar-transaksi',
                  relatedLabel: 'Lihat Daftar Transaksi',
                  exportFileName: 'FamoHUB_Statistik_Total_Transaksi',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Total Entri Transaksi</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#0B5D2A] mt-1">
                {formatInteger(dataSummary.txCount)}
              </div>
              <div className="type-caption text-[#6B7E72] mt-1">Sesuai filter aktif</div>
            </button>

            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Siklus Terdata & Baglog Aktif',
                  icon: Layers,
                  periodBadge,
                  heroValue: `${formatInteger(dataSummary.cycleCount)} Siklus`,
                  heroTone: 'neutral',
                  statusLine: `Total kapasitas aktif ${formatInteger(kpis.activeBaglogCount)} baglog produktif`,
                  breakdown: [
                    ...productionAnalysis.perCycle.map((c) => ({
                      label: `${c.name} (${c.code})`,
                      sign: '+' as const,
                      value: `${formatInteger(c.baglog)} baglog · ${formatNumber(c.harvestKg, 1)} KG`,
                    })),
                    { label: 'Total Kapasitas Baglog Aktif', sign: '=', value: `${formatInteger(kpis.activeBaglogCount)} baglog`, emphasis: true, tone: 'green' },
                  ],
                  records: productionAnalysis.perCycle.map((c) => ({
                    id: c.code,
                    date: periodBadge,
                    code: c.code,
                    description: `${c.name} (${formatInteger(c.baglog)} baglog)`,
                    nominal: `${formatNumber(c.harvestKg, 1)} KG`,
                    nominalTone: 'green',
                    rawAmount: c.harvestKg,
                    details: [
                      { label: 'Terjual', value: `${formatNumber(c.soldKg, 1)} KG` },
                      { label: 'Produktivitas', value: `${formatNumber(c.gramPerBaglog, 1)} gr/baglog` },
                      { label: 'Capaian Target', value: `${c.achievementPct.toFixed(1)}%` },
                    ],
                  })),
                  relatedRoute: '/master/cycle',
                  relatedLabel: 'Kelola Siklus Produksi',
                  exportFileName: 'FamoHUB_Statistik_Siklus',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Siklus Terdata</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#111C15] mt-1">
                {formatInteger(dataSummary.cycleCount)}
              </div>
              <div className="type-caption text-[#6B7E72] mt-1">
                {formatInteger(kpis.activeBaglogCount)} baglog aktif
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Hari Pencatatan Panen',
                  icon: Sprout,
                  periodBadge,
                  heroValue: `${formatInteger(dataSummary.prodDays)} Hari`,
                  heroTone: 'green',
                  statusLine: `Akumulasi hasil panen ${formatNumber(kpis.totalHarvestKg, 1)} KG`,
                  breakdown: [
                    { label: 'Total Log Panen Tercatat', sign: '+', value: `${filteredProd.length} log` },
                    { label: 'Total Volume Panen', sign: '+', value: `${formatNumber(kpis.totalHarvestKg, 1)} KG`, tone: 'green' },
                    { label: 'Rata-rata Panen per Hari Aktif', sign: '=', value: `${formatNumber(dataSummary.prodDays > 0 ? kpis.totalHarvestKg / dataSummary.prodDays : 0, 1)} KG/hari`, emphasis: true, tone: 'green' },
                  ],
                  records: filteredProd.map((p) => ({
                    id: p.id,
                    date: formatDateID(p.date),
                    code: p.cycleId,
                    description: p.notes || 'Pencatatan panen harian',
                    nominal: `${formatNumber(p.harvestKg, 1)} KG`,
                    nominalTone: 'green',
                    rawAmount: p.harvestKg,
                    details: [
                      { label: 'Grade A / B / BS', value: `${p.gradeAKg || 0} / ${p.gradeBKg || 0} / ${p.gradeBsKg || 0} KG` },
                      { label: 'Susut', value: `${p.shrinkageKg || 0} KG` },
                    ],
                  })),
                  relatedRoute: '/operasional/panen',
                  relatedLabel: 'Buka Produksi & Panen',
                  exportFileName: 'FamoHUB_Statistik_Hari_Panen',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Hari Pencatatan Panen</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#0B5D2A] mt-1">
                {formatInteger(dataSummary.prodDays)} Hari
              </div>
              <div className="type-caption text-[#6B7E72] mt-1">
                Total {formatNumber(kpis.totalHarvestKg, 1)} KG
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Hari Pencatatan Iklim & Absensi',
                  icon: Thermometer,
                  periodBadge,
                  heroValue: `${formatInteger(dataSummary.climateDays)} Hari`,
                  heroTone: 'amber',
                  statusLine: `${climateAnalysis.idealPct.toFixed(1)}% hari dalam ambang ideal · ${dataSummary.attendanceCount} log absensi`,
                  breakdown: [
                    { label: 'Hari Iklim Ideal', sign: '+', value: `${climateAnalysis.idealCount} hari`, tone: 'green' },
                    { label: 'Hari Iklim Peringatan', sign: '+', value: `${climateAnalysis.warnCount} hari`, tone: 'amber' },
                    { label: 'Total Hari Tercatat', sign: '=', value: `${climateAnalysis.total} hari`, emphasis: true },
                  ],
                  records: filteredClimate.map((c) => {
                    const ev = evaluateClimateLog(c, data.settings);
                    return {
                      id: c.id,
                      date: formatDateID(c.date),
                      code: c.cycleId,
                      description: `${ev.status} · ${c.notes || 'Monitoring 07.00 / 12.00 / 15.00'}`,
                      nominal: `${formatNumber(ev.avgTemp, 1)}°C / ${formatNumber(ev.avgRh, 0)}%`,
                      nominalTone: ev.isWarning ? 'amber' : 'green',
                      rawAmount: ev.avgTemp,
                      details: [
                        { label: 'Pagi 07.00', value: `${c.temp07}°C · ${c.rh07}% RH` },
                        { label: 'Siang 12.00', value: `${c.temp12}°C · ${c.rh12}% RH` },
                        { label: 'Sore 15.00', value: `${c.temp15}°C · ${c.rh15}% RH` },
                      ],
                    };
                  }),
                  relatedRoute: '/operasional/iklim',
                  relatedLabel: 'Buka Monitor Suhu & RH',
                  exportFileName: 'FamoHUB_Statistik_Iklim',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Hari Pencatatan Iklim</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#D98A36] mt-1">
                {formatInteger(dataSummary.climateDays)} Hari
              </div>
              <div className="type-caption text-[#6B7E72] mt-1">
                {dataSummary.attendanceCount} log absensi pekerja
              </div>
            </button>
          </div>

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <h2 className="text-base font-bold text-[#111C15] mb-3">Cakupan Rentang Tanggal Aktif</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div className="p-4 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <div className="text-xs text-[#627569]">Tanggal Pertama Tercatat</div>
                <div className="font-mono font-semibold text-[#111C15] mt-1">
                  {dataSummary.minDate ? formatDateID(dataSummary.minDate) : '-'}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <div className="text-xs text-[#627569]">Tanggal Terakhir Tercatat</div>
                <div className="font-mono font-semibold text-[#111C15] mt-1">
                  {dataSummary.maxDate ? formatDateID(dataSummary.maxDate) : '-'}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <div className="text-xs text-[#627569]">Master Data Terdaftar</div>
                <div className="font-mono font-semibold text-[#0B5D2A] mt-1">
                  {formatInteger(data.masterItems.length)} entitas aktif
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. STATISTIK DESKRIPTIF */}
      {tab === 'deskriptif' && !isOpsOnly && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8E5]">
            <h2 className="text-base font-bold text-[#111C15]">
              Statistik Deskriptif (Mean, Median, Min, Max & Standar Deviasi)
            </h2>
            <p className="text-xs text-[#627569] mt-0.5">
              Dihitung langsung di sisi browser dari populasi data sesuai Global Filter aktif.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                <tr>
                  <th className="px-4 py-3">Variabel Pengamatan</th>
                  <th className="px-4 py-3 text-right">N</th>
                  <th className="px-4 py-3 text-right">Mean (Rata-rata)</th>
                  <th className="px-4 py-3 text-right">Median</th>
                  <th className="px-4 py-3 text-right">Min</th>
                  <th className="px-4 py-3 text-right">Max</th>
                  <th className="px-4 py-3 text-right">Std. Deviasi (σ)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5] font-mono tabular-nums text-xs">
                {descriptiveRows.map((row) => (
                  <tr key={row.label} className="hover:bg-[#F9FBFA]">
                    <td className="px-4 py-3.5 font-sans font-semibold text-sm text-[#111C15]">
                      {row.label}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#627569]">{row.stats.count}</td>
                    <td className="px-4 py-3.5 text-right font-bold text-[#0B5D2A]">
                      {row.format(row.stats.avg)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#111C15]">
                      {row.format(row.stats.median)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#54675B]">
                      {row.format(row.stats.min)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#111C15]">
                      {row.format(row.stats.max)}
                    </td>
                    <td className="px-4 py-3.5 text-right font-semibold text-[#D98A36]">
                      {row.format(row.stats.stdDev)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. ANALISIS PENJUALAN */}
      {tab === 'penjualan' && !isOpsOnly && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8E5]">
              <h2 className="text-base font-bold text-[#111C15]">
                Breakdown per Saluran Penjualan
              </h2>
              <p className="text-xs text-[#627569]">
                Kontribusi omzet (%) dan rata-rata nilai nota per saluran distribusi
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B]">
                  <tr>
                    <th className="px-4 py-3">Saluran</th>
                    <th className="px-4 py-3 text-right">Nota</th>
                    <th className="px-4 py-3 text-right">Volume (KG)</th>
                    <th className="px-4 py-3 text-right">Omzet</th>
                    <th className="px-4 py-3 text-right">Kontribusi</th>
                    <th className="px-4 py-3 text-right">Rata-rata / Nota</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5] font-mono tabular-nums">
                  {salesAnalysis.channels.map((ch) => (
                    <tr key={ch.channel} className="hover:bg-[#F9FBFA]">
                      <td className="px-4 py-3 font-sans font-semibold text-[#111C15]">
                        {ch.channel}
                      </td>
                      <td className="px-4 py-3 text-right">{ch.count}</td>
                      <td className="px-4 py-3 text-right">{formatNumber(ch.kg, 1)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-[#0B5D2A]">
                        {formatIDR(ch.revenue)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-[#D98A36]">
                        {ch.sharePct.toFixed(1)}%
                      </td>
                      <td className="px-4 py-3 text-right text-[#54675B]">
                        {formatIDR(ch.avgPerTx)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-col justify-between">
            <div>
              <h2 className="text-base font-bold text-[#111C15] mb-1">Komposisi Saluran Omzet</h2>
              <p className="text-xs text-[#627569] mb-3">
                Distribusi pendapatan berdasarkan jenis penjualan
              </p>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={salesAnalysis.channels.filter((c) => c.revenue > 0)}
                      dataKey="revenue"
                      nameKey="channel"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={3}
                    >
                      {salesAnalysis.channels
                        .filter((c) => c.revenue > 0)
                        .map((entry, idx) => (
                          <Cell
                            key={entry.channel}
                            fill={CHART_COLORS[idx % CHART_COLORS.length]}
                          />
                        ))}
                    </Pie>
                    <Tooltip formatter={(val) => formatIDR(Number(val))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="border-t border-[#E2E8E5] pt-3 space-y-2">
              <div className="text-xs font-semibold text-[#111C15]">
                Rata-rata Transaksi per Pelanggan Teratas
              </div>
              {salesAnalysis.customers.slice(0, 5).map((c) => (
                <div key={c.customer} className="flex items-center justify-between text-xs">
                  <span className="text-[#3C5043] truncate pr-2">
                    {c.customer} ({c.count}x)
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#0B5D2A] shrink-0">
                    {formatCompactIDR(c.avgPerTx)}/tx
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. TREN BULANAN */}
      {tab === 'bulanan' && !isOpsOnly && (
        <div className="space-y-5">
          <InteractiveChartCard
            storageKey="stat-tren-bulanan"
            title="Tren Bulanan: Panen, Omzet, OPEX & Laba Bersih"
            subtitle="Evaluasi pertumbuhan operasional dan profitabilitas dari bulan ke bulan"
            data={monthlyTrend}
            xKey="month"
            defaultStyle="composed"
            series={[
              { key: 'omzet', label: 'Omzet', color: '#0B5D2A', unit: 'idr', yAxisId: 'left', composedAs: 'bar' },
              { key: 'opex', label: 'OPEX', color: '#D98A36', unit: 'idr', yAxisId: 'left', composedAs: 'bar' },
              { key: 'laba', label: 'Laba Bersih', color: '#15803D', unit: 'idr', yAxisId: 'left', composedAs: 'line' },
              {
                key: 'harvestKg',
                label: 'Panen (KG)',
                color: '#07110B',
                unit: 'kg',
                yAxisId: 'right',
                composedAs: 'line',
                strokeDasharray: '4 4',
              },
            ]}
          />

          <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B]">
                  <tr>
                    <th className="px-4 py-3">Bulan</th>
                    <th className="px-4 py-3 text-right">Panen (KG)</th>
                    <th className="px-4 py-3 text-right">Omzet</th>
                    <th className="px-4 py-3 text-right">OPEX</th>
                    <th className="px-4 py-3 text-right">Laba Bersih</th>
                    <th className="px-4 py-3 text-right">Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5] font-mono tabular-nums">
                  {monthlyTrend.map((m) => (
                    <tr key={m.month} className="hover:bg-[#F9FBFA]">
                      <td className="px-4 py-3 font-semibold text-[#111C15]">{m.month}</td>
                      <td className="px-4 py-3 text-right">{formatNumber(m.harvestKg, 1)} KG</td>
                      <td className="px-4 py-3 text-right text-[#0B5D2A]">{formatIDR(m.omzet)}</td>
                      <td className="px-4 py-3 text-right text-[#A86217]">{formatIDR(m.opex)}</td>
                      <td
                        className={`px-4 py-3 text-right font-bold ${
                          m.laba >= 0 ? 'text-[#0B5D2A]' : 'text-red-600'
                        }`}
                      >
                        {formatIDR(m.laba)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {m.omzet > 0 ? `${((m.laba / m.omzet) * 100).toFixed(1)}%` : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. ANALISIS PRODUKSI (Accessible to Pengelola too!) */}
      {tab === 'produksi' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Total Panen Aktual',
                  icon: Sprout,
                  periodBadge,
                  heroValue: `${formatNumber(kpis.totalHarvestKg, 1)} KG`,
                  heroTone: 'green',
                  statusLine: `${filteredProd.length} pencatatan panen · ${formatNumber(kpis.gramPerBaglog, 1)} gr/baglog`,
                  breakdown: [
                    { label: 'Volume Terjual Aktual', sign: '+', value: `${formatNumber(kpis.soldKg, 1)} KG`, tone: 'green' },
                    { label: 'Sampel / Gratis', sign: '+', value: `${formatNumber(kpis.freeKg, 1)} KG` },
                    { label: 'Susut / Stok Tersisa', sign: '+', value: `${formatNumber(Math.max(0, kpis.totalHarvestKg - kpis.soldKg - kpis.freeKg), 1)} KG`, tone: 'amber' },
                    { label: 'Total Panen Aktual', sign: '=', value: `${formatNumber(kpis.totalHarvestKg, 1)} KG`, emphasis: true, tone: 'green' },
                  ],
                  records: filteredProd.map((p) => ({
                    id: p.id,
                    date: formatDateID(p.date),
                    code: p.cycleId,
                    description: p.notes || 'Panen harian kumbung',
                    nominal: `${formatNumber(p.harvestKg, 1)} KG`,
                    nominalTone: 'green',
                    rawAmount: p.harvestKg,
                  })),
                  relatedRoute: '/operasional/panen',
                  relatedLabel: 'Lihat Produksi & Panen',
                  exportFileName: 'FamoHUB_Analisis_Total_Panen',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Total Panen Aktual</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#0B5D2A] mt-1">
                {formatNumber(kpis.totalHarvestKg, 1)} KG
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Volume Terjual Aktual',
                  icon: Receipt,
                  periodBadge,
                  heroValue: `${formatNumber(kpis.soldKg, 1)} KG`,
                  heroTone: 'green',
                  statusLine: `Menghasilkan omzet ${formatIDR(kpis.totalRevenue)} dari ${kpis.salesTxCount} transaksi`,
                  breakdown: [
                    { label: 'Total Panen Tersedia', sign: '+', value: `${formatNumber(kpis.totalHarvestKg, 1)} KG` },
                    { label: 'Gratis / Sampel & Sisa Stok', sign: '−', value: `${formatNumber(Math.max(0, kpis.totalHarvestKg - kpis.soldKg), 1)} KG`, tone: 'amber' },
                    { label: 'Terjual Aktual', sign: '=', value: `${formatNumber(kpis.soldKg, 1)} KG`, emphasis: true, tone: 'green' },
                  ],
                  records: filteredTx
                    .filter((t) => t.txCode === 'PJL' && t.total > 0)
                    .map((t) => ({
                      id: t.id,
                      date: formatDateID(t.date),
                      code: t.invoiceNumber || t.txNumber,
                      description: `${t.counterparty || 'Umum'} · ${t.salesChannel || t.category}`,
                      nominal: `${formatNumber(t.quantity, 1)} KG (${formatIDR(t.total)})`,
                      nominalTone: 'green',
                      rawAmount: t.quantity,
                    })),
                  relatedRoute: '/penjualan/invoice',
                  relatedLabel: 'Lihat Penjualan & Invoice',
                  exportFileName: 'FamoHUB_Analisis_Terjual_KG',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Terjual Aktual</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#15803D] mt-1">
                {formatNumber(kpis.soldKg, 1)} KG
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Gratis / Susut & Sisa Stok',
                  icon: Activity,
                  periodBadge,
                  heroValue: `${formatNumber(Math.max(0, kpis.totalHarvestKg - kpis.soldKg), 1)} KG`,
                  heroTone: 'amber',
                  inverseTrend: true,
                  statusLine: `Termasuk sampel gratis ${formatNumber(kpis.freeKg, 1)} KG`,
                  breakdown: [
                    { label: 'Total Panen Aktual', sign: '+', value: `${formatNumber(kpis.totalHarvestKg, 1)} KG` },
                    { label: 'Terjual Aktual', sign: '−', value: `${formatNumber(kpis.soldKg, 1)} KG`, tone: 'green' },
                    { label: 'Gratis / Susut & Stok', sign: '=', value: `${formatNumber(Math.max(0, kpis.totalHarvestKg - kpis.soldKg), 1)} KG`, emphasis: true, tone: 'amber' },
                  ],
                  records: filteredProd
                    .filter((p) => (p.shrinkageKg || 0) > 0)
                    .map((p) => ({
                      id: p.id,
                      date: formatDateID(p.date),
                      code: p.cycleId,
                      description: `Susut pascapanen · ${p.notes || '-'}`,
                      nominal: `${formatNumber(p.shrinkageKg || 0, 1)} KG`,
                      nominalTone: 'amber',
                      rawAmount: p.shrinkageKg || 0,
                    })),
                  relatedRoute: '/operasional/panen',
                  relatedLabel: 'Cek Grading & Susut',
                  exportFileName: 'FamoHUB_Analisis_Susut_Stok',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Gratis / Susut &amp; Stok</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#D98A36] mt-1">
                {formatNumber(Math.max(0, kpis.totalHarvestKg - kpis.soldKg), 1)} KG
              </div>
              <div className="text-[11px] text-[#6B7E72] mt-0.5">
                Termasuk sampel {formatNumber(kpis.freeKg, 1)} KG
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Produktivitas Rata-rata per Baglog',
                  icon: TrendingUp,
                  periodBadge,
                  heroValue: `${formatNumber(kpis.gramPerBaglog, 1)} gr/bgl`,
                  heroTone: 'neutral',
                  statusLine: `Basis ${formatInteger(kpis.activeBaglogCount)} baglog aktif`,
                  breakdown: [
                    { label: 'Total Panen (Gram)', sign: '+', value: `${formatInteger(Math.round(kpis.totalHarvestKg * 1000))} gr` },
                    { label: 'Jumlah Baglog Aktif', sign: '', value: `÷ ${formatInteger(kpis.activeBaglogCount)} baglog` },
                    { label: 'Produktivitas Rata-rata', sign: '=', value: `${formatNumber(kpis.gramPerBaglog, 1)} gr/baglog`, emphasis: true, tone: 'green' },
                  ],
                  records: productionAnalysis.perCycle.map((c) => ({
                    id: c.code,
                    date: periodBadge,
                    code: c.code,
                    description: `${c.name} (${formatInteger(c.baglog)} baglog)`,
                    nominal: `${formatNumber(c.gramPerBaglog, 1)} gr/bgl`,
                    nominalTone: 'green',
                    rawAmount: c.gramPerBaglog,
                  })),
                  relatedRoute: '/operasional/batch',
                  relatedLabel: 'Lihat Siklus Baglog',
                  exportFileName: 'FamoHUB_Analisis_Produktivitas_Baglog',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Produktivitas Rata-rata</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#111C15] mt-1">
                {formatNumber(kpis.gramPerBaglog, 1)} gr/bgl
              </div>
            </button>
          </div>

          <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8E5]">
              <h2 className="text-base font-bold text-[#111C15]">Performa Produksi per Siklus</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B]">
                  <tr>
                    <th className="px-4 py-3">Siklus</th>
                    <th className="px-4 py-3 text-right">Baglog</th>
                    <th className="px-4 py-3 text-right">Panen (KG)</th>
                    <th className="px-4 py-3 text-right">Terjual (KG)</th>
                    <th className="px-4 py-3 text-right">Gratis (KG)</th>
                    <th className="px-4 py-3 text-right">Susut / Sisa</th>
                    <th className="px-4 py-3 text-right">gr / Baglog</th>
                    <th className="px-4 py-3 text-right">Capaian Target</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5] font-mono tabular-nums">
                  {productionAnalysis.perCycle.map((c) => (
                    <tr key={c.code} className="hover:bg-[#F9FBFA]">
                      <td className="px-4 py-3 font-sans">
                        <div className="font-semibold text-[#111C15]">{c.name}</div>
                        <div className="text-[11px] font-mono text-[#6B7E72]">{c.code}</div>
                      </td>
                      <td className="px-4 py-3 text-right">{formatInteger(c.baglog)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-[#0B5D2A]">
                        {formatNumber(c.harvestKg, 1)}
                      </td>
                      <td className="px-4 py-3 text-right">{formatNumber(c.soldKg, 1)}</td>
                      <td className="px-4 py-3 text-right text-[#627569]">
                        {formatNumber(c.freeKg, 1)}
                      </td>
                      <td className="px-4 py-3 text-right text-[#A86217]">
                        {formatNumber(c.shrinkKg, 1)}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold">
                        {formatNumber(c.gramPerBaglog, 1)} gr
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-[#0B5D2A]">
                        {c.achievementPct.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. IKLIM KUMBUNG (Accessible to Pengelola too!) */}
      {tab === 'iklim' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Hari Iklim di Dalam Batas Ideal',
                  icon: CheckCircle2,
                  periodBadge,
                  heroValue: `${climateAnalysis.idealPct.toFixed(1)}%`,
                  heroTone: 'green',
                  statusLine: `${climateAnalysis.idealCount} dari ${climateAnalysis.total} hari pengamatan sesuai ambang`,
                  breakdown: [
                    { label: 'Hari Memenuhi Ambang Ideal', sign: '+', value: `${climateAnalysis.idealCount} hari`, tone: 'green' },
                    { label: 'Hari di Luar Ambang', sign: '+', value: `${climateAnalysis.warnCount} hari`, tone: 'amber' },
                    { label: 'Rasio Kepatuhan Iklim', sign: '=', value: `${climateAnalysis.idealPct.toFixed(1)}%`, emphasis: true, tone: 'green' },
                  ],
                  records: filteredClimate.map((c) => {
                    const ev = evaluateClimateLog(c, data.settings);
                    return {
                      id: c.id,
                      date: formatDateID(c.date),
                      code: c.cycleId,
                      description: ev.status,
                      nominal: `${formatNumber(ev.avgTemp, 1)}°C / ${formatNumber(ev.avgRh, 0)}%`,
                      nominalTone: ev.isWarning ? 'amber' : 'green',
                      rawAmount: ev.avgRh,
                    };
                  }),
                  relatedRoute: '/operasional/iklim',
                  relatedLabel: 'Buka Monitor Suhu & RH',
                  exportFileName: 'FamoHUB_Iklim_Ideal',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Hari di Dalam Batas Ideal</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#0B5D2A] mt-1">
                {climateAnalysis.idealPct.toFixed(1)}%
              </div>
              <div className="type-caption text-[#6B7E72] mt-1">
                {climateAnalysis.idealCount} dari {climateAnalysis.total} hari pengamatan
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Hari Iklim di Luar Batas Ideal',
                  icon: AlertTriangle,
                  periodBadge,
                  heroValue: `${climateAnalysis.warnPct.toFixed(1)}%`,
                  heroTone: 'amber',
                  inverseTrend: true,
                  statusLine: `${climateAnalysis.warnCount} hari terdeteksi keluar dari target suhu/RH`,
                  breakdown: [
                    { label: 'Target Suhu Ideal', sign: '', value: `${data.settings.tempMin}–${data.settings.tempMax}°C` },
                    { label: 'Target RH Ideal', sign: '', value: `${data.settings.rhMin}–${data.settings.rhMax}% RH` },
                    { label: 'Total Peringatan Terdeteksi', sign: '=', value: `${climateAnalysis.warnCount} hari (${climateAnalysis.warnPct.toFixed(1)}%)`, emphasis: true, tone: 'amber' },
                  ],
                  records: climateAnalysis.warnings.map(({ log, ev }) => ({
                    id: log.id,
                    date: formatDateID(log.date),
                    code: log.cycleId,
                    description: ev.status,
                    nominal: `${formatNumber(ev.avgTemp, 1)}°C / ${formatNumber(ev.avgRh, 0)}%`,
                    nominalTone: 'amber',
                    rawAmount: ev.avgTemp,
                  })),
                  relatedRoute: '/operasional/iklim',
                  relatedLabel: 'Tindak Lanjuti di Monitor Iklim',
                  exportFileName: 'FamoHUB_Iklim_Peringatan',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Hari di Luar Batas Ideal</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="type-kpi-value text-[#A86217] mt-1">
                {climateAnalysis.warnPct.toFixed(1)}%
              </div>
              <div className="type-caption text-[#6B7E72] mt-1">
                {climateAnalysis.warnCount} peringatan terdeteksi
              </div>
            </button>

            <button
              type="button"
              onClick={() =>
                setKpiModal({
                  title: 'Standar Ambang Kumbung',
                  icon: Thermometer,
                  periodBadge,
                  heroValue: `${data.settings.tempMin}–${data.settings.tempMax}°C`,
                  heroTone: 'neutral',
                  statusLine: `Kelembapan ideal ${data.settings.rhMin}–${data.settings.rhMax}% RH`,
                  breakdown: [
                    { label: 'Batas Suhu Minimum', sign: '', value: `${data.settings.tempMin}°C` },
                    { label: 'Batas Suhu Maksimum', sign: '', value: `${data.settings.tempMax}°C` },
                    { label: 'Batas RH Minimum', sign: '', value: `${data.settings.rhMin}% RH` },
                    { label: 'Batas RH Maksimum', sign: '', value: `${data.settings.rhMax}% RH` },
                  ],
                  records: climateAnalysis.slots.map((s) => ({
                    id: s.slot,
                    date: periodBadge,
                    code: s.slot,
                    description: `Rata-rata suhu & RH sesi ${s.slot}`,
                    nominal: `${formatNumber(s.temp.avg, 1)}°C / ${formatNumber(s.rh.avg, 1)}%`,
                    nominalTone: 'green',
                    rawAmount: s.temp.avg,
                  })),
                  relatedRoute: '/pengaturan/workspace',
                  relatedLabel: 'Ubah Ambang Parameter',
                  exportFileName: 'FamoHUB_Standar_Iklim',
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">Standar Ambang Kumbung</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div className="text-lg font-bold tabular-nums text-[#111C15] mt-1">
                {data.settings.tempMin}–{data.settings.tempMax}°C · {data.settings.rhMin}–
                {data.settings.rhMax}% RH
              </div>
              <div className="type-caption text-[#6B7E72] mt-1">Konfigurasi Master Parameter</div>
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E2E8E5]">
                <h2 className="text-base font-bold text-[#111C15]">
                  Statistik Suhu & RH per Jam Pengukuran (07.00 · 12.00 · 15.00)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B]">
                    <tr>
                      <th className="px-4 py-3">Sesi Waktu</th>
                      <th className="px-4 py-3 text-right">Suhu Rata-rata</th>
                      <th className="px-4 py-3 text-right">Suhu Min–Max</th>
                      <th className="px-4 py-3 text-right">RH Rata-rata</th>
                      <th className="px-4 py-3 text-right">RH Min–Max</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8E5] font-mono tabular-nums">
                    {climateAnalysis.slots.map((s) => (
                      <tr key={s.slot} className="hover:bg-[#F9FBFA]">
                        <td className="px-4 py-3.5 font-sans font-semibold text-[#111C15]">
                          {s.slot}
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-[#D98A36]">
                          {formatNumber(s.temp.avg, 1)}°C
                        </td>
                        <td className="px-4 py-3.5 text-right text-[#54675B]">
                          {formatNumber(s.temp.min, 1)}–{formatNumber(s.temp.max, 1)}°C
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold text-[#0B5D2A]">
                          {formatNumber(s.rh.avg, 1)}%
                        </td>
                        <td className="px-4 py-3.5 text-right text-[#54675B]">
                          {formatNumber(s.rh.min, 0)}–{formatNumber(s.rh.max, 0)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-[#E2E8E5] rounded-2xl p-5">
              <h2 className="text-base font-bold text-[#111C15] mb-3">Rekap Peringatan Iklim</h2>
              {climateAnalysis.warnings.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#0B5D2A]">
                  <CheckCircle2 className="w-6 h-6 mx-auto mb-2" />
                  Tidak ada penyimpangan suhu/kelembapan pada periode ini.
                </div>
              ) : (
                <div className="space-y-2.5 max-h-60 overflow-y-auto">
                  {climateAnalysis.warnings.map(({ log, ev }) => (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-[#D98A36]/10 border border-[#D98A36]/25 flex items-start gap-2.5 text-xs"
                    >
                      <AlertTriangle className="w-4 h-4 text-[#A86217] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[#111C15]">
                          {formatDateID(log.date)} · {ev.status}
                        </div>
                        <div className="font-mono tabular-nums text-[#627569] mt-0.5">
                          Rata-rata {formatNumber(ev.avgTemp, 1)}°C · {formatNumber(ev.avgRh, 1)}% RH
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 7. KORELASI DAN TREN */}
      {tab === 'korelasi' && !isOpsOnly && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                title: 'Suhu Kumbung (°C) vs Panen (KG)',
                r: correlationAnalysis.rTempHarvest,
                n: correlationAnalysis.tempHarvestPairs.length,
                hint: 'Suhu terlalu panas biasanya menekan bobot panen jamur tiram.',
              },
              {
                title: 'Kelembapan (% RH) vs Panen (KG)',
                r: correlationAnalysis.rRhHarvest,
                n: correlationAnalysis.tempHarvestPairs.length,
                hint: 'RH optimal 80–92% mendukung pertumbuhan pinhead & tudung.',
              },
              {
                title: 'Upah Pekerja (IDR) vs Output Panen (KG)',
                r: correlationAnalysis.rWageHarvest,
                n: correlationAnalysis.wageHarvestPairs.length,
                hint: 'Mengukur elastisitas biaya tenaga kerja terhadap volume panen harian.',
              },
            ].map((item) => {
              const info = interpretCorrelation(item.r);
              return (
                <div key={item.title} className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-2">
                  <div className="text-xs font-medium text-[#54675B]">{item.title}</div>
                  <div className="text-3xl font-bold font-mono tabular-nums text-[#111C15]">
                    {item.r !== null ? `r = ${item.r.toFixed(2)}` : 'N/A'}
                  </div>
                  <div className={`text-xs font-semibold ${info.tone}`}>
                    {info.label} · {item.n} pasangan hari
                  </div>
                  <p className="text-xs text-[#627569] pt-1 leading-relaxed">{item.hint}</p>
                </div>
              );
            })}
          </div>

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <h2 className="text-base font-bold text-[#111C15] mb-1">
              Matriks Sebaran Iklim vs Panen Harian
            </h2>
            <p className="text-xs text-[#627569] mb-4">
              Titik hubungan antara suhu rata-rata harian (°C) terhadap berat panen (KG)
            </p>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ScatterChart>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E5" />
                  <XAxis type="number" dataKey="temp" name="Suhu" unit="°C" domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
                  <YAxis type="number" dataKey="harvestKg" name="Panen" unit=" KG" tick={{ fontSize: 11 }} />
                  <ZAxis type="number" dataKey="rh" range={[60, 200]} name="RH" unit="%" />
                  <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                  <Scatter
                    name="Suhu vs Panen"
                    data={correlationAnalysis.tempHarvestPairs}
                    fill="#0B5D2A"
                  />
                </ScatterChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* 8. KEUANGAN DAN PRODUKTIVITAS */}
      {tab === 'keuangan' && !isOpsOnly && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              title: 'Biaya Produksi (HPP OPEX) per KG',
              value: `${formatIDR(financeProductivity.costPerKg)}/KG`,
              sub: `Total OPEX ÷ Total Panen (${formatNumber(kpis.totalHarvestKg, 1)} KG)`,
              tone: 'amber' as const,
              icon: Coins,
              inverseTrend: true,
              breakdown: [
                { label: 'OPEX Pembelian Baglog', sign: '+' as const, value: formatIDR(kpis.opexBaglog) },
                { label: 'OPEX Operasional Umum', sign: '+' as const, value: formatIDR(kpis.opexUmum) },
                { label: 'Total OPEX', sign: '=' as const, value: formatIDR(kpis.totalOpex), emphasis: true },
                { label: 'Total Panen Aktual', sign: '' as const, value: `÷ ${formatNumber(kpis.totalHarvestKg, 1)} KG` },
                { label: 'HPP OPEX per KG', sign: '=' as const, value: `${formatIDR(financeProductivity.costPerKg)}/KG`, emphasis: true, tone: 'amber' as const },
              ],
              records: filteredTx
                .filter((t) => t.txCode === 'OPX')
                .map((t) => ({
                  id: t.id,
                  date: formatDateID(t.date),
                  code: t.txNumber,
                  description: `${t.category} · ${t.description || '-'}`,
                  nominal: formatIDR(t.total),
                  nominalTone: 'amber' as const,
                  rawAmount: t.total,
                })),
              route: '/akuntansi/opex',
              routeLabel: 'Lihat Rincian OPEX',
            },
            {
              title: 'Harga Jual Rata-rata per KG',
              value: `${formatIDR(financeProductivity.avgSellingPrice)}/KG`,
              sub: `Selisih bersih: ${formatIDR(financeProductivity.spreadPerKg)}/KG`,
              tone: 'green' as const,
              icon: Banknote,
              breakdown: [
                { label: 'Total Omzet Penjualan', sign: '+' as const, value: formatIDR(kpis.totalRevenue), tone: 'green' as const },
                { label: 'Volume Terjual Aktual', sign: '' as const, value: `÷ ${formatNumber(kpis.soldKg, 1)} KG` },
                { label: 'Harga Jual Rata-rata', sign: '=' as const, value: `${formatIDR(financeProductivity.avgSellingPrice)}/KG`, emphasis: true, tone: 'green' as const },
                { label: 'Dikurangi HPP OPEX/KG', sign: '−' as const, value: `${formatIDR(financeProductivity.costPerKg)}/KG`, tone: 'amber' as const },
                { label: 'Spread Bersih / KG', sign: '=' as const, value: `${formatIDR(financeProductivity.spreadPerKg)}/KG`, emphasis: true, tone: financeProductivity.spreadPerKg >= 0 ? 'green' as const : 'red' as const },
              ],
              records: filteredTx
                .filter((t) => t.txCode === 'PJL' && t.total > 0)
                .map((t) => ({
                  id: t.id,
                  date: formatDateID(t.date),
                  code: t.invoiceNumber || t.txNumber,
                  description: `${t.counterparty || 'Umum'} · ${formatNumber(t.quantity, 1)} KG`,
                  nominal: formatIDR(t.total),
                  nominalTone: 'green' as const,
                  rawAmount: t.total,
                })),
              route: '/penjualan/invoice',
              routeLabel: 'Lihat Penjualan & Invoice',
            },
            {
              title: 'Margin Laba Operasional',
              value: `${financeProductivity.profitMarginPct.toFixed(1)}%`,
              sub: `Laba Bersih ${formatCompactIDR(kpis.netProfit)} dari Omzet ${formatCompactIDR(kpis.totalRevenue)}`,
              tone: financeProductivity.profitMarginPct >= 0 ? ('green' as const) : ('red' as const),
              icon: TrendingUp,
              breakdown: [
                { label: 'Total Omzet', sign: '+' as const, value: formatIDR(kpis.totalRevenue), tone: 'green' as const },
                { label: 'Total OPEX', sign: '−' as const, value: formatIDR(kpis.totalOpex), tone: 'amber' as const },
                { label: 'Laba Bersih', sign: '=' as const, value: formatIDR(kpis.netProfit), emphasis: true },
                { label: 'Margin Laba (%)', sign: '=' as const, value: `${financeProductivity.profitMarginPct.toFixed(1)}%`, emphasis: true, tone: financeProductivity.profitMarginPct >= 0 ? 'green' as const : 'red' as const },
              ],
              records: filteredTx
                .filter((t) => t.txCode === 'PJL' || t.txCode === 'OPX')
                .map((t) => ({
                  id: t.id,
                  date: formatDateID(t.date),
                  code: t.txNumber,
                  description: `${t.txCode} · ${t.category}`,
                  nominal: `${t.txCode === 'PJL' ? '+' : '−'} ${formatIDR(t.total)}`,
                  nominalTone: t.txCode === 'PJL' ? ('green' as const) : ('amber' as const),
                  rawAmount: t.total,
                })),
              route: '/akuntansi/laba-rugi',
              routeLabel: 'Buka Laporan Laba Rugi',
            },
            {
              title: 'ROI Siklus Berjalan',
              value: `${financeProductivity.roiPct.toFixed(1)}%`,
              sub: 'Rasio laba bersih terhadap modal masuk',
              tone: 'green' as const,
              icon: Activity,
              breakdown: [
                { label: 'Laba Bersih Periode Aktif', sign: '+' as const, value: formatIDR(kpis.netProfit), tone: 'green' as const },
                { label: 'Basis Modal / Investasi', sign: '' as const, value: `÷ ${formatIDR(kpis.totalCapitalIn > 0 ? kpis.totalCapitalIn : kpis.totalOpex + kpis.totalCapex)}` },
                { label: 'ROI Siklus Berjalan', sign: '=' as const, value: `${financeProductivity.roiPct.toFixed(1)}%`, emphasis: true, tone: 'green' as const },
              ],
              records: filteredTx
                .filter((t) => t.txCode === 'MDL' || t.txCode === 'PMD')
                .map((t) => ({
                  id: t.id,
                  date: formatDateID(t.date),
                  code: t.txNumber,
                  description: `${t.counterparty || t.category} · ${t.description || '-'}`,
                  nominal: formatIDR(t.total),
                  nominalTone: t.txCode === 'MDL' ? ('green' as const) : ('amber' as const),
                  rawAmount: t.total,
                })),
              route: '/investor/profit-sharing',
              routeLabel: 'Lihat Investor & Profit Sharing',
            },
            {
              title: 'Efisiensi Biaya per Baglog',
              value: formatIDR(financeProductivity.costPerBaglog),
              sub: `Basis ${formatInteger(kpis.activeBaglogCount)} baglog aktif`,
              tone: 'amber' as const,
              icon: Layers,
              inverseTrend: true,
              breakdown: [
                { label: 'Total OPEX Periode Aktif', sign: '+' as const, value: formatIDR(kpis.totalOpex), tone: 'amber' as const },
                { label: 'Jumlah Baglog Aktif', sign: '' as const, value: `÷ ${formatInteger(kpis.activeBaglogCount)} baglog` },
                { label: 'Biaya per Baglog', sign: '=' as const, value: formatIDR(financeProductivity.costPerBaglog), emphasis: true, tone: 'amber' as const },
              ],
              records: filteredTx
                .filter((t) => t.txCode === 'OPX')
                .map((t) => ({
                  id: t.id,
                  date: formatDateID(t.date),
                  code: t.txNumber,
                  description: `${t.category} · ${t.description || '-'}`,
                  nominal: formatIDR(t.total),
                  nominalTone: 'amber' as const,
                  rawAmount: t.total,
                })),
              route: '/akuntansi/opex',
              routeLabel: 'Lihat Rincian OPEX',
            },
            {
              title: 'Omzet Dihasilkan per Baglog',
              value: formatIDR(financeProductivity.revenuePerBaglog),
              sub: `Produktivitas ${formatNumber(kpis.gramPerBaglog, 1)} gr/baglog`,
              tone: 'green' as const,
              icon: Sprout,
              breakdown: [
                { label: 'Total Omzet Penjualan', sign: '+' as const, value: formatIDR(kpis.totalRevenue), tone: 'green' as const },
                { label: 'Jumlah Baglog Aktif', sign: '' as const, value: `÷ ${formatInteger(kpis.activeBaglogCount)} baglog` },
                { label: 'Omzet per Baglog', sign: '=' as const, value: formatIDR(financeProductivity.revenuePerBaglog), emphasis: true, tone: 'green' as const },
              ],
              records: productionAnalysis.perCycle.map((c) => ({
                id: c.code,
                date: periodBadge,
                code: c.code,
                description: `${c.name} (${formatInteger(c.baglog)} baglog)`,
                nominal: `${formatNumber(c.gramPerBaglog, 1)} gr/bgl`,
                nominalTone: 'green' as const,
                rawAmount: c.gramPerBaglog,
              })),
              route: '/operasional/batch',
              routeLabel: 'Lihat Siklus Baglog',
            },
          ].map((card) => (
            <button
              key={card.title}
              type="button"
              onClick={() =>
                setKpiModal({
                  title: card.title,
                  icon: card.icon,
                  periodBadge,
                  heroValue: card.value,
                  heroTone: card.tone,
                  statusLine: card.sub,
                  inverseTrend: card.inverseTrend,
                  breakdown: card.breakdown,
                  records: card.records,
                  relatedRoute: card.route,
                  relatedLabel: card.routeLabel,
                  exportFileName: `FamoHUB_${card.title.replace(/[^a-zA-Z0-9]+/g, '_')}`,
                })
              }
              className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-5 transition-all hover:-translate-y-0.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="type-caption text-[#54675B]">{card.title}</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
              <div
                className={`type-kpi-value mt-1 ${
                  card.tone === 'green'
                    ? 'text-[#0B5D2A]'
                    : card.tone === 'amber'
                      ? 'text-[#A86217]'
                      : 'text-red-600'
                }`}
              >
                {card.value}
              </div>
              <div className="type-caption text-[#6B7E72] mt-1">{card.sub}</div>
            </button>
          ))}
        </div>
      )}

      {/* 9. GRAFIK (Kumpulan Visualisasi Interaktif Recharts dengan Pisah/Gabung & Style Switcher) */}
      {tab === 'grafik' && !isOpsOnly && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
            <InteractiveChartCard
              storageKey="stat-grafik-omzet-opex"
              title="Omzet vs OPEX & Laba Bulanan"
              subtitle="Perbandingan pendapatan dan beban operasional per bulan"
              data={monthlyTrend}
              xKey="month"
              defaultStyle="bar"
              heightClass="h-64"
              series={[
                { key: 'omzet', label: 'Omzet', color: '#0B5D2A', unit: 'idr', composedAs: 'bar' },
                { key: 'opex', label: 'OPEX', color: '#D98A36', unit: 'idr', composedAs: 'bar' },
                { key: 'laba', label: 'Laba Bersih', color: '#15803D', unit: 'idr', composedAs: 'line' },
              ]}
            />

            <InteractiveChartCard
              storageKey="stat-grafik-panen-kumulatif"
              title="Akumulasi & Panen Harian (KG)"
              subtitle="Kurva pertumbuhan panen kumulatif dan hasil petik harian"
              data={productionAnalysis.cumulativeCurve}
              xKey="date"
              defaultStyle="area"
              heightClass="h-64"
              series={[
                { key: 'cumKg', label: 'Panen Kumulatif', color: '#0B5D2A', unit: 'kg', yAxisId: 'left', composedAs: 'area' },
                { key: 'dailyKg', label: 'Panen Harian', color: '#D98A36', unit: 'kg', yAxisId: 'right', composedAs: 'bar' },
              ]}
            />

            <InteractiveChartCard
              storageKey="stat-grafik-iklim-harian"
              title="Dinamika Suhu (°C) & Kelembapan (% RH)"
              subtitle="Pemantauan stabilitas iklim harian dengan dual Y-axis otomatis"
              data={climateAnalysis.timeSeries}
              xKey="date"
              defaultStyle="line"
              heightClass="h-64"
              series={[
                {
                  key: 'avgTemp',
                  label: 'Suhu (°C)',
                  color: '#D98A36',
                  unit: 'temp',
                  yAxisId: 'left',
                  domain: [18, 36],
                  composedAs: 'line',
                },
                {
                  key: 'avgRh',
                  label: 'Kelembapan (% RH)',
                  color: '#0B5D2A',
                  unit: 'rh',
                  yAxisId: 'right',
                  domain: [55, 100],
                  composedAs: 'area',
                },
              ]}
            />

            {/* Scatter Plot */}
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-col">
              <div className="flex items-center gap-2 mb-3">
                <GitCompare className="w-4 h-4 text-[#15803D]" />
                <div>
                  <h3 className="text-base font-bold text-[#111C15]">
                    Scatter Plot — Kelembapan (% RH) vs Panen (KG)
                  </h3>
                  <p className="text-xs text-[#627569]">
                    Sebaran hubungan kelembapan kumbung terhadap hasil panen harian
                  </p>
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E5" />
                    <XAxis type="number" dataKey="rh" name="RH" unit="%" domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
                    <YAxis type="number" dataKey="harvestKg" name="Panen" unit=" KG" tick={{ fontSize: 11 }} />
                    <Tooltip cursor={{ strokeDasharray: '3 3' }} />
                    <Scatter
                      name="RH vs Panen"
                      data={correlationAnalysis.tempHarvestPairs}
                      fill="#D98A36"
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}
      <UniversalKpiModal
        payload={kpiModal}
        onClose={() => setKpiModal(null)}
        onNavigateRoute={onNavigateRoute}
      />
    </div>
  );
}
