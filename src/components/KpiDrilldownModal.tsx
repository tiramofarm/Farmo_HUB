import { useEffect, useMemo, useState, type ComponentType } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowRight,
  Banknote,
  ChevronDown,
  Coins,
  Download,
  Minus,
  Package,
  Receipt,
  Scale,
  Search,
  Sprout,
  Thermometer,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AttendanceLog,
  ClimateLog,
  GlobalFilterState,
  ProductionLog,
  Role,
  Transaction,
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
import {
  formatDateID,
  formatIDR,
  formatInteger,
  formatNumber,
} from '../utils/format';
import { Modal } from './Modal';
import { RippleButton } from './RippleButton';
import { notify } from './ToastHost';

export type DrilldownKey =
  | 'omset'
  | 'pengeluaran'
  | 'capex'
  | 'modal'
  | 'laba'
  | 'kas'
  | 'upah'
  | 'produksi'
  | 'penjualan'
  | 'opex'
  | 'iklim'
  | null;

interface KpiDrilldownModalProps {
  drilldown: DrilldownKey;
  onClose: () => void;
  data: WorkspaceData;
  role: Role;
  filter: GlobalFilterState;
  filteredTx: Transaction[];
  filteredProd: ProductionLog[];
  filteredClimate: ClimateLog[];
  filteredAttendance: AttendanceLog[];
  effectiveEndDate?: string;
  onNavigateRoute?: (route: string) => void;
}

interface BreakdownRow {
  label: string;
  sign: '+' | '−' | '=' | '';
  value: string;
  emphasis?: boolean;
  tone?: 'green' | 'amber' | 'red' | 'neutral';
}

interface SourceRecord {
  id: string;
  date: string;
  code: string;
  description: string;
  nominal: string;
  nominalTone?: 'green' | 'amber' | 'red' | 'neutral';
  rawAmount: number;
  details: Array<{ label: string; value: string }>;
}

const MONTH_NAMES_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function buildPeriodBadge(filter: GlobalFilterState, data: WorkspaceData): string {
  const cycles = data.masterItems.filter((m) => m.kind === 'cycle');
  return formatGlobalFilterBadge(filter, cycles);
}

function derivePreviousFilter(
  filter: GlobalFilterState,
  allDates: string[]
): { prevFilter: GlobalFilterState; comparisonLabel: string } | null {
  // 1. Explicit year + month -> previous month
  if (filter.year !== 'ALL' && filter.month !== 'ALL') {
    let y = Number(filter.year);
    let m = Number(filter.month) - 1;
    if (m < 1) {
      m = 12;
      y -= 1;
    }
    return {
      prevFilter: {
        ...filter,
        year: String(y),
        month: String(m).padStart(2, '0'),
        startDate: '',
        endDate: '',
      },
      comparisonLabel: `vs ${MONTH_NAMES_ID[m - 1]} ${y}`,
    };
  }

  // 2. Explicit year only -> previous year
  if (filter.year !== 'ALL') {
    const prevY = Number(filter.year) - 1;
    return {
      prevFilter: { ...filter, year: String(prevY), startDate: '', endDate: '' },
      comparisonLabel: `vs Tahun ${prevY}`,
    };
  }

  // 3. Explicit date range -> equal-length preceding window
  if (filter.startDate && filter.endDate) {
    const startMs = new Date(filter.startDate).getTime();
    const endMs = new Date(filter.endDate).getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      const span = endMs - startMs + 86400000;
      const prevEnd = new Date(startMs - 86400000);
      const prevStart = new Date(startMs - span);
      return {
        prevFilter: {
          ...filter,
          startDate: prevStart.toISOString().slice(0, 10),
          endDate: prevEnd.toISOString().slice(0, 10),
        },
        comparisonLabel: 'vs periode sebelumnya',
      };
    }
  }

  // 4. All periods -> compare latest recorded month against month before it
  const months = Array.from(new Set(allDates.filter(Boolean).map((d) => d.slice(0, 7)))).sort();
  if (months.length >= 2) {
    const prevMonth = months[months.length - 2];
    const [py, pm] = prevMonth.split('-');
    return {
      prevFilter: {
        ...filter,
        year: py,
        month: pm,
        startDate: '',
        endDate: '',
      },
      comparisonLabel: `vs ${MONTH_NAMES_ID[Number(pm) - 1]} ${py}`,
    };
  }

  return null;
}

export function KpiDrilldownModal({
  drilldown,
  onClose,
  data,
  role,
  filter,
  filteredTx,
  filteredProd,
  filteredClimate,
  filteredAttendance,
  effectiveEndDate,
  onNavigateRoute,
}: KpiDrilldownModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  useEffect(() => {
    setSearchQuery('');
    setExpandedRowId(null);
  }, [drilldown]);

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
    const evals = filteredClimate.map((c) => ({
      log: c,
      ev: evaluateClimateLog(c, data.settings),
    }));
    const warnings = evals.filter((x) => x.ev.isWarning).length;
    return {
      evals,
      tempStats: computeDescriptiveStats(evals.map((x) => x.ev.avgTemp)),
      rhStats: computeDescriptiveStats(evals.map((x) => x.ev.avgRh)),
      warnings,
      total: evals.length,
      idealPct: evals.length > 0 ? ((evals.length - warnings) / evals.length) * 100 : 100,
    };
  }, [filteredClimate, data.settings]);

  // Previous-period comparison calculation
  const comparison = useMemo(() => {
    const allDates = [
      ...data.transactions.map((t) => t.date),
      ...data.productionLogs.map((p) => p.date),
      ...data.climateLogs.map((c) => c.date),
    ];
    const derived = derivePreviousFilter(filter, allDates);
    if (!derived) return null;

    const pTx = filterByGlobal(data.transactions, derived.prevFilter);
    const pProd = filterByGlobal(data.productionLogs, derived.prevFilter);
    const pAtt = filterByGlobal(data.attendanceLogs, derived.prevFilter);
    const pClim = filterByGlobal(data.climateLogs, derived.prevFilter);

    // If user is on "ALL", compare latest month vs previous month for meaningful MoM delta
    let currKpis = kpis;
    let currClimIdeal = climateSummary.idealPct;
    if (filter.year === 'ALL' && filter.month === 'ALL' && !filter.startDate && !filter.endDate) {
      const months = Array.from(new Set(allDates.filter(Boolean).map((d) => d.slice(0, 7)))).sort();
      const latestMonth = months[months.length - 1];
      if (latestMonth) {
        const [ly, lm] = latestMonth.split('-');
        const latestFilter: GlobalFilterState = {
          ...filter,
          year: ly,
          month: lm,
        };
        const lTx = filterByGlobal(data.transactions, latestFilter);
        const lProd = filterByGlobal(data.productionLogs, latestFilter);
        const lAtt = filterByGlobal(data.attendanceLogs, latestFilter);
        const lClim = filterByGlobal(data.climateLogs, latestFilter);
        currKpis = computeExecutiveKPIs(
          lTx,
          lProd,
          data.masterItems,
          data.settings,
          filter.cycleId,
          lAtt,
          data.transactions,
          `${ly}-${lm}-31`
        );
        const lEvals = lClim.map((c) => evaluateClimateLog(c, data.settings));
        const lWarn = lEvals.filter((e) => e.isWarning).length;
        currClimIdeal = lEvals.length > 0 ? ((lEvals.length - lWarn) / lEvals.length) * 100 : 100;
      }
    }

    const prevEndDate =
      derived.prevFilter.endDate ||
      (derived.prevFilter.year !== 'ALL' && derived.prevFilter.month !== 'ALL'
        ? `${derived.prevFilter.year}-${derived.prevFilter.month}-31`
        : derived.prevFilter.year !== 'ALL'
          ? `${derived.prevFilter.year}-12-31`
          : undefined);

    const prevKpis = computeExecutiveKPIs(
      pTx,
      pProd,
      data.masterItems,
      data.settings,
      derived.prevFilter.cycleId,
      pAtt,
      data.transactions,
      prevEndDate
    );
    const pEvals = pClim.map((c) => evaluateClimateLog(c, data.settings));
    const pWarn = pEvals.filter((e) => e.isWarning).length;
    const prevClimIdeal = pEvals.length > 0 ? ((pEvals.length - pWarn) / pEvals.length) * 100 : 100;

    return {
      label: derived.comparisonLabel,
      currKpis,
      prevKpis,
      currClimIdeal,
      prevClimIdeal,
    };
  }, [data, filter, kpis, climateSummary.idealPct]);

  const periodBadge = useMemo(() => buildPeriodBadge(filter, data), [filter, data]);

  const config = useMemo<{
    title: string;
    icon: ComponentType<{ className?: string }>;
    heroValue: string;
    heroTone: 'green' | 'amber' | 'red' | 'neutral';
    statusText: string;
    deltaPct: number | null;
    deltaGoodWhenPositive: boolean;
    breakdown: BreakdownRow[];
    records: SourceRecord[];
    relatedLabel: string;
    relatedRoute: string;
    canNavigateRelated: boolean;
  } | null>(() => {
    if (!drilldown) return null;

    const calcDelta = (curr: number, prev: number): number | null => {
      if (!comparison) return null;
      if (prev === 0) return curr === 0 ? 0 : null;
      return ((curr - prev) / Math.abs(prev)) * 100;
    };

    switch (drilldown) {
      case 'omset': {
        const rows = filteredTx
          .filter(
            (t) =>
              t.txCode === 'PJL' &&
              t.total > 0 &&
              !t.salesChannel.toLowerCase().includes('titip') &&
              !t.category.toLowerCase().includes('titip')
          )
          .sort((a, b) => b.date.localeCompare(a.date));
        return {
          title: 'Total Omset',
          icon: TrendingUp,
          heroValue: formatIDR(kpis.revenueTiramo),
          heroTone: 'green',
          statusText: `${rows.length} transaksi penjualan utama aktif`,
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.revenueTiramo, comparison.prevKpis.revenueTiramo)
            : null,
          deltaGoodWhenPositive: true,
          breakdown: [
            {
              label: 'Penjualan Produk Utama (Tiramo)',
              sign: '+',
              value: formatIDR(kpis.revenueTiramo),
              tone: 'green',
            },
            {
              label: 'Penjualan Titip Jual (Dicatat terpisah, tidak masuk Omset Utama)',
              sign: '',
              value: formatIDR(kpis.revenueTitip),
              tone: 'neutral',
            },
            {
              label: 'Sampel / Gratis (Nilai Rp 0)',
              sign: '',
              value: `${formatNumber(kpis.freeKg, 1)} KG`,
              tone: 'neutral',
            },
            {
              label: 'Total Omset Utama (Tiramo)',
              sign: '=',
              value: formatIDR(kpis.revenueTiramo),
              emphasis: true,
              tone: 'green',
            },
          ],
          records: rows.map((t) => ({
            id: t.id,
            date: t.date,
            code: t.invoiceNumber || t.txNumber || t.txCode,
            description: `${t.counterparty} · ${t.salesChannel || t.category}`,
            nominal: formatIDR(t.total),
            nominalTone: 'green',
            rawAmount: t.total,
            details: [
              { label: 'Produk', value: `${t.productName} (${formatNumber(t.quantity, 1)} ${t.unit})` },
              { label: 'Status Bayar', value: `${t.paymentStatus} (${t.paymentMethod})` },
              { label: 'Siklus', value: t.cycleId },
              { label: 'Catatan', value: t.description || '-' },
            ],
          })),
          relatedLabel: 'Lihat Penjualan & Invoice',
          relatedRoute: '/penjualan/invoice',
          canNavigateRelated: true,
        };
      }

      case 'pengeluaran': {
        const rows = filteredTx
          .filter((t) => t.txCode === 'OPX' || t.txCode === 'CPX')
          .sort((a, b) => b.date.localeCompare(a.date));
        return {
          title: 'Total Pengeluaran',
          icon: TrendingDown,
          heroValue: formatIDR(kpis.totalExpenses),
          heroTone: 'amber',
          statusText: `${rows.length} transaksi pengeluaran OPEX & CAPEX`,
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.totalExpenses, comparison.prevKpis.totalExpenses)
            : null,
          deltaGoodWhenPositive: false,
          breakdown: [
            { label: 'OPEX Baglog & Produksi', sign: '+', value: formatIDR(kpis.opexBaglog), tone: 'amber' },
            { label: 'OPEX Umum & Operasional', sign: '+', value: formatIDR(kpis.opexUmum), tone: 'amber' },
            { label: 'Investasi Aset Tetap (CAPEX)', sign: '+', value: formatIDR(kpis.totalCapex), tone: 'neutral' },
            {
              label: 'Total Pengeluaran (OPEX + CAPEX)',
              sign: '=',
              value: formatIDR(kpis.totalExpenses),
              emphasis: true,
              tone: 'amber',
            },
          ],
          records: rows.map((t) => ({
            id: t.id,
            date: t.date,
            code: `${t.txCode} · ${t.txNumber}`,
            description: `${t.counterparty} · ${t.description || t.category}`,
            nominal: formatIDR(t.total),
            nominalTone: 'amber',
            rawAmount: t.total,
            details: [
              { label: 'Kategori', value: t.category },
              { label: 'Pembayaran', value: `${t.paymentStatus} (${t.paymentMethod})` },
              { label: 'Siklus', value: t.cycleId },
              { label: 'Deskripsi', value: t.description || '-' },
            ],
          })),
          relatedLabel: 'Lihat Daftar Transaksi',
          relatedRoute: '/akuntansi/daftar-transaksi',
          canNavigateRelated: role !== 'pengelola',
        };
      }

      case 'capex': {
        return {
          title: 'Total CAPEX',
          icon: Package,
          heroValue: formatIDR(kpis.totalCapex),
          heroTone: 'neutral',
          statusText: `${capexSummary.rows.length} aset tetap tercatat · Metode ${data.settings.depreciationMethod || 'Garis Lurus'}`,
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.totalCapex, comparison.prevKpis.totalCapex)
            : null,
          deltaGoodWhenPositive: false,
          breakdown: [
            { label: 'Total Harga Perolehan Aset CAPEX', sign: '+', value: formatIDR(kpis.totalCapex) },
            {
              label: 'Akumulasi Penyusutan s.d. Periode Akhir',
              sign: '−',
              value: formatIDR(capexSummary.totalAccumulated),
              tone: 'amber',
            },
            {
              label: 'Nilai Buku Bersih Aset (Net Book Value)',
              sign: '=',
              value: formatIDR(capexSummary.totalBookValue),
              emphasis: true,
              tone: 'green',
            },
          ],
          records: capexSummary.rows.map((r) => ({
            id: r.txId,
            date: r.date,
            code: 'CPX',
            description: `${r.assetName} (Umur ${r.usefulLifeMonths} bln)`,
            nominal: formatIDR(r.acquisitionCost),
            nominalTone: 'neutral',
            rawAmount: r.acquisitionCost,
            details: [
              { label: 'Akumulasi Penyusutan', value: formatIDR(r.accumulatedDepreciation) },
              { label: 'Nilai Buku Saat Ini', value: formatIDR(r.bookValue) },
              { label: 'Susut / Bulan', value: formatIDR(r.monthlyDepreciation) },
              { label: 'Masa Terpakai', value: `${r.monthsElapsed} / ${r.usefulLifeMonths} bulan` },
            ],
          })),
          relatedLabel: 'Buka Menu CAPEX',
          relatedRoute: '/akuntansi/capex',
          canNavigateRelated: role !== 'pengelola',
        };
      }

      case 'modal': {
        const rows = filteredTx
          .filter((t) => t.txCode === 'MDL' || t.txCode === 'PMD')
          .sort((a, b) => b.date.localeCompare(a.date));
        return {
          title: 'Total Modal',
          icon: Coins,
          heroValue: formatIDR(kpis.netCapital),
          heroTone: 'green',
          statusText: `${rows.length} mutasi penyertaan & pengembalian modal`,
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.netCapital, comparison.prevKpis.netCapital)
            : null,
          deltaGoodWhenPositive: true,
          breakdown: [
            { label: 'Akumulasi Setoran Modal Masuk (MDL)', sign: '+', value: formatIDR(kpis.totalCapitalIn), tone: 'green' },
            {
              label: 'Pengembalian Modal ke Investor (PMD)',
              sign: '−',
              value: formatIDR(kpis.totalCapitalReturned),
              tone: 'amber',
            },
            {
              label: 'Total Modal Bersih Aktif',
              sign: '=',
              value: formatIDR(kpis.netCapital),
              emphasis: true,
              tone: 'green',
            },
          ],
          records: rows.map((t) => ({
            id: t.id,
            date: t.date,
            code: `${t.txCode} · ${t.txNumber}`,
            description: `${t.counterparty} · ${t.description || t.category}`,
            nominal: `${t.txCode === 'MDL' ? '+' : '−'}${formatIDR(t.total)}`,
            nominalTone: t.txCode === 'MDL' ? 'green' : 'amber',
            rawAmount: t.txCode === 'MDL' ? t.total : -t.total,
            details: [
              { label: 'Pemodal', value: t.counterparty },
              { label: 'Metode', value: t.paymentMethod },
              { label: 'Siklus', value: t.cycleId },
              { label: 'Keterangan', value: t.description || '-' },
            ],
          })),
          relatedLabel: 'Lihat Investor & Profit Sharing',
          relatedRoute: '/investor/profit-sharing',
          canNavigateRelated: role !== 'pengelola',
        };
      }

      case 'laba': {
        const rows = filteredTx
          .filter((t) => t.txCode === 'PJL' || t.txCode === 'OPX')
          .sort((a, b) => b.date.localeCompare(a.date));
        const margin = kpis.totalRevenue > 0 ? (kpis.netProfit / kpis.totalRevenue) * 100 : 0;
        const breakdown: BreakdownRow[] = [
          { label: 'Total Omset Produk Utama (Tiramo)', sign: '+', value: formatIDR(kpis.revenueTiramo), tone: 'green' },
          { label: 'Total Omset Titip Jual', sign: '+', value: formatIDR(kpis.revenueTitip), tone: 'green' },
          { label: 'OPEX Baglog & Produksi', sign: '−', value: formatIDR(kpis.opexBaglog), tone: 'amber' },
          { label: 'OPEX Umum & Operasional', sign: '−', value: formatIDR(kpis.opexUmum), tone: 'amber' },
        ];
        if (data.settings.includeDepreciationInProfit) {
          breakdown.push({
            label: 'Penyusutan Aset CAPEX',
            sign: '−',
            value: formatIDR(kpis.depreciationApplied),
            tone: 'amber',
          });
        }
        breakdown.push({
          label: 'Keuntungan / Kerugian Bersih',
          sign: '=',
          value: formatIDR(kpis.netProfit),
          emphasis: true,
          tone: kpis.netProfit >= 0 ? 'green' : 'red',
        });

        return {
          title: 'Keuntungan / Kerugian',
          icon: Banknote,
          heroValue: formatIDR(kpis.netProfit),
          heroTone: kpis.netProfit >= 0 ? 'green' : 'red',
          statusText: `Margin laba ${margin.toFixed(1)}% · ${
            data.settings.includeDepreciationInProfit ? 'Termasuk penyusutan CAPEX' : 'Basis operasional (tanpa penyusutan)'
          }`,
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.netProfit, comparison.prevKpis.netProfit)
            : null,
          deltaGoodWhenPositive: true,
          breakdown,
          records: rows.map((t) => ({
            id: t.id,
            date: t.date,
            code: `${t.txCode} · ${t.txNumber}`,
            description: `${t.counterparty} · ${t.description || t.category}`,
            nominal: `${t.txCode === 'PJL' ? '+' : '−'}${formatIDR(t.total)}`,
            nominalTone: t.txCode === 'PJL' ? 'green' : 'amber',
            rawAmount: t.txCode === 'PJL' ? t.total : -t.total,
            details: [
              { label: 'Kategori', value: t.category },
              { label: 'Status Bayar', value: t.paymentStatus },
              { label: 'Siklus', value: t.cycleId },
              { label: 'Catatan', value: t.description || '-' },
            ],
          })),
          relatedLabel: 'Buka Laporan Laba Rugi',
          relatedRoute: '/akuntansi/laba-rugi',
          canNavigateRelated: role !== 'pengelola',
        };
      }

      case 'kas': {
        const cashTx = data.transactions
          .filter((t) => (!effectiveEndDate ? true : t.date <= effectiveEndDate) && t.paidAmount > 0)
          .sort((a, b) => b.date.localeCompare(a.date));
        return {
          title: 'Saldo Kas',
          icon: Wallet,
          heroValue: formatIDR(kpis.cashBalance),
          heroTone: kpis.cashBalance >= 0 ? 'green' : 'red',
          statusText: effectiveEndDate
            ? `Posisi kumulatif Kas & Bank per ${formatDateID(effectiveEndDate)}`
            : 'Posisi kumulatif Kas & Bank terkini',
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.cashBalance, comparison.prevKpis.cashBalance)
            : null,
          deltaGoodWhenPositive: true,
          breakdown: [
            { label: 'Saldo Awal Kas & Bank', sign: '+', value: formatIDR(kpis.openingCash) },
            { label: 'Total Arus Kas Masuk (Penjualan, Modal, Utang, Pelunasan Piutang)', sign: '+', value: formatIDR(kpis.totalCashIn), tone: 'green' },
            { label: 'Total Arus Kas Keluar (OPEX, CAPEX, Kembalian Modal, Kasbon)', sign: '−', value: formatIDR(kpis.totalCashOut), tone: 'amber' },
            {
              label: 'Saldo Kas & Bank Akhir',
              sign: '=',
              value: formatIDR(kpis.cashBalance),
              emphasis: true,
              tone: kpis.cashBalance >= 0 ? 'green' : 'red',
            },
          ],
          records: cashTx.map((t) => {
            const isIn = t.txCode === 'PJL' || t.txCode === 'MDL' || t.txCode === 'UTG' || t.txCode === 'PTG';
            return {
              id: t.id,
              date: t.date,
              code: `${t.txCode} · ${t.txNumber}`,
              description: `${t.counterparty} · ${t.description || t.category}`,
              nominal: `${isIn ? '+' : '−'}${formatIDR(t.paidAmount)}`,
              nominalTone: isIn ? 'green' : 'amber',
              rawAmount: isIn ? t.paidAmount : -t.paidAmount,
              details: [
                { label: 'Total Transaksi', value: formatIDR(t.total) },
                { label: 'Nominal Kas Cair', value: formatIDR(t.paidAmount) },
                { label: 'Metode', value: t.paymentMethod },
                { label: 'Status', value: t.paymentStatus },
              ],
            };
          }),
          relatedLabel: 'Buka Laporan Arus Kas',
          relatedRoute: '/akuntansi/arus-kas',
          canNavigateRelated: role !== 'pengelola',
        };
      }

      case 'upah': {
        const remaining = Math.max(0, kpis.totalWagesEarned - kpis.totalWagesPaid);
        return {
          title: 'Total Upah Pekerja',
          icon: Users,
          heroValue: formatIDR(kpis.totalWagesCombined),
          heroTone: 'neutral',
          statusText:
            remaining > 0
              ? `Sisa upah belum dibayar ${formatIDR(remaining)}`
              : 'Seluruh kewajiban upah periode ini telah terbayar',
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.totalWagesCombined, comparison.prevKpis.totalWagesCombined)
            : null,
          deltaGoodWhenPositive: false,
          breakdown: [
            { label: 'Akumulasi Upah dari Catatan Absensi', sign: '+', value: formatIDR(kpis.totalWagesEarned) },
            { label: 'Upah Sudah Dibayarkan (OPEX Upah)', sign: '−', value: formatIDR(kpis.totalWagesPaid), tone: 'green' },
            {
              label: 'Sisa Kewajiban Upah Belum Dibayar',
              sign: '=',
              value: formatIDR(remaining),
              emphasis: true,
              tone: remaining > 0 ? 'amber' : 'green',
            },
          ],
          records: wageSummaries.map((w) => ({
            id: w.workerId,
            date: effectiveEndDate || new Date().toISOString().slice(0, 10),
            code: `${w.totalDays} Hari`,
            description: `${w.workerName} (${w.wageScheme}) · Dibayar ${formatIDR(w.totalPaid)}`,
            nominal: formatIDR(w.totalEarned),
            nominalTone: w.remaining > 0 ? 'amber' : 'green',
            rawAmount: w.totalEarned,
            details: [
              { label: 'Skema & Hadir', value: `${w.wageScheme} · ${w.totalDays} hari` },
              { label: 'Total Hak Upah', value: formatIDR(w.totalEarned) },
              { label: 'Sudah Dibayar', value: formatIDR(w.totalPaid) },
              { label: 'Sisa Belum Dibayar', value: formatIDR(w.remaining) },
            ],
          })),
          relatedLabel: 'Buka Absensi & Penggajian',
          relatedRoute: '/operasional/absen',
          canNavigateRelated: role !== 'investor',
        };
      }

      case 'produksi': {
        const rows = [...filteredProd].sort((a, b) => b.date.localeCompare(a.date));
        const shrinkKg = Math.max(0, kpis.totalHarvestKg - kpis.soldKg - kpis.freeKg);
        return {
          title: 'Total Produksi',
          icon: Sprout,
          heroValue: `${formatNumber(kpis.totalHarvestKg, 1)} KG`,
          heroTone: 'green',
          statusText: `${formatNumber(kpis.gramPerBaglog, 1)} gr/baglog · ${rows.length} sesi panen`,
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.totalHarvestKg, comparison.prevKpis.totalHarvestKg)
            : null,
          deltaGoodWhenPositive: true,
          breakdown: [
            { label: 'Volume Terjual Aktual', sign: '+', value: `${formatNumber(kpis.soldKg, 1)} KG`, tone: 'green' },
            { label: 'Sampel / Konsumsi / Gratis', sign: '+', value: `${formatNumber(kpis.freeKg, 1)} KG` },
            { label: 'Susut / Stok Tersisa di Kumbung', sign: '+', value: `${formatNumber(shrinkKg, 1)} KG`, tone: 'amber' },
            {
              label: 'Total Hasil Panen Aktual',
              sign: '=',
              value: `${formatNumber(kpis.totalHarvestKg, 1)} KG`,
              emphasis: true,
              tone: 'green',
            },
          ],
          records: rows.map((p) => ({
            id: p.id,
            date: p.date,
            code: p.cycleId,
            description: `Panen Kumbung${p.notes ? ` · ${p.notes}` : ''}`,
            nominal: `${formatNumber(p.harvestKg, 1)} KG`,
            nominalTone: 'green',
            rawAmount: p.harvestKg,
            details: [
              { label: 'Grade A', value: `${formatNumber(p.gradeAKg ?? p.harvestKg, 1)} KG` },
              { label: 'Grade B', value: `${formatNumber(p.gradeBKg ?? 0, 1)} KG` },
              { label: 'Grade BS / Afkir', value: `${formatNumber(p.gradeBsKg ?? 0, 1)} KG` },
              { label: 'Catatan', value: p.notes || '-' },
            ],
          })),
          relatedLabel: 'Buka Produksi & Forecasting',
          relatedRoute: '/operasional/panen',
          canNavigateRelated: true,
        };
      }

      case 'penjualan': {
        const rows = filteredTx
          .filter((t) => t.txCode === 'PJL')
          .sort((a, b) => b.date.localeCompare(a.date));
        return {
          title: 'Total Penjualan (Volume)',
          icon: Receipt,
          heroValue: `${formatNumber(kpis.soldKg, 1)} KG`,
          heroTone: 'green',
          statusText: `${kpis.salesTxCount} nota penjualan · Gratis ${formatNumber(kpis.freeKg, 1)} KG`,
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.soldKg, comparison.prevKpis.soldKg)
            : null,
          deltaGoodWhenPositive: true,
          breakdown: [
            { label: 'Volume Penjualan Berbayar (Bandar, Ecer, Resto, dll.)', sign: '+', value: `${formatNumber(kpis.soldKg, 1)} KG`, tone: 'green' },
            { label: 'Volume Gratis / Sampel Promosi', sign: '+', value: `${formatNumber(kpis.freeKg, 1)} KG` },
            {
              label: 'Total Volume Jamur Keluar',
              sign: '=',
              value: `${formatNumber(kpis.soldKg + kpis.freeKg, 1)} KG`,
              emphasis: true,
              tone: 'green',
            },
          ],
          records: rows.map((t) => ({
            id: t.id,
            date: t.date,
            code: t.invoiceNumber || t.txNumber,
            description: `${t.counterparty} · ${t.salesChannel || t.category}`,
            nominal: `${formatNumber(t.quantity, 1)} ${t.unit}`,
            nominalTone: 'green',
            rawAmount: t.quantity,
            details: [
              { label: 'Nilai Nota', value: formatIDR(t.total) },
              { label: 'Harga Satuan', value: `${formatIDR(t.unitPrice)}/${t.unit}` },
              { label: 'Status Bayar', value: t.paymentStatus },
              { label: 'Siklus', value: t.cycleId },
            ],
          })),
          relatedLabel: 'Buka Penjualan & Invoice',
          relatedRoute: '/penjualan/invoice',
          canNavigateRelated: true,
        };
      }

      case 'opex': {
        const rows = filteredTx
          .filter((t) => t.txCode === 'OPX')
          .sort((a, b) => b.date.localeCompare(a.date));
        return {
          title: 'Total OPEX',
          icon: Scale,
          heroValue: formatIDR(kpis.totalOpex),
          heroTone: 'amber',
          statusText: `${rows.length} transaksi biaya operasional`,
          deltaPct: comparison
            ? calcDelta(comparison.currKpis.totalOpex, comparison.prevKpis.totalOpex)
            : null,
          deltaGoodWhenPositive: false,
          breakdown: [
            { label: 'OPEX Baglog (Media Tanam & Pengadaan Baglog)', sign: '+', value: formatIDR(kpis.opexBaglog), tone: 'amber' },
            { label: 'OPEX Umum (Upah, Listrik, Air, Kemasan, Transport)', sign: '+', value: formatIDR(kpis.opexUmum), tone: 'amber' },
            {
              label: 'Total Beban Operasional (OPEX)',
              sign: '=',
              value: formatIDR(kpis.totalOpex),
              emphasis: true,
              tone: 'amber',
            },
          ],
          records: rows.map((t) => ({
            id: t.id,
            date: t.date,
            code: t.txNumber || t.txCode,
            description: `${t.category} · ${t.counterparty}`,
            nominal: formatIDR(t.total),
            nominalTone: 'amber',
            rawAmount: t.total,
            details: [
              { label: 'Kategori OPEX', value: t.category },
              { label: 'Vendor / Penerima', value: t.counterparty },
              { label: 'Pembayaran', value: `${t.paymentStatus} (${t.paymentMethod})` },
              { label: 'Deskripsi', value: t.description || '-' },
            ],
          })),
          relatedLabel: 'Buka Menu OPEX',
          relatedRoute: '/akuntansi/opex',
          canNavigateRelated: role !== 'pengelola',
        };
      }

      case 'iklim': {
        const sorted = [...climateSummary.evals].sort((a, b) =>
          b.log.date.localeCompare(a.log.date)
        );
        return {
          title: 'Indikator Iklim Kumbung',
          icon: Thermometer,
          heroValue: `${formatNumber(climateSummary.tempStats.avg, 1)}°C · ${formatNumber(
            climateSummary.rhStats.avg,
            0
          )}% RH`,
          heroTone: climateSummary.warnings > 0 ? 'amber' : 'green',
          statusText: `Kepatuhan ideal ${climateSummary.idealPct.toFixed(0)}% (${climateSummary.warnings} peringatan dari ${climateSummary.total} hari)`,
          deltaPct: comparison
            ? calcDelta(comparison.currClimIdeal, comparison.prevClimIdeal)
            : null,
          deltaGoodWhenPositive: true,
          breakdown: [
            {
              label: 'Rentang Suhu Aktual (Min – Max)',
              sign: '',
              value: `${formatNumber(climateSummary.tempStats.min, 1)} – ${formatNumber(climateSummary.tempStats.max, 1)}°C`,
            },
            {
              label: 'Rentang Kelembapan RH Aktual (Min – Max)',
              sign: '',
              value: `${formatNumber(climateSummary.rhStats.min, 0)} – ${formatNumber(climateSummary.rhStats.max, 0)}% RH`,
            },
            {
              label: 'Standar Ideal Workspace',
              sign: '=',
              value: `${data.settings.tempMin}–${data.settings.tempMax}°C · ${data.settings.rhMin}–${data.settings.rhMax}% RH`,
              emphasis: true,
              tone: climateSummary.warnings > 0 ? 'amber' : 'green',
            },
          ],
          records: sorted.map(({ log, ev }) => ({
            id: log.id,
            date: log.date,
            code: log.cycleId,
            description: `Pagi ${log.temp07}°C/${log.rh07}% · Siang ${log.temp12}°C/${log.rh12}% · Sore ${log.temp15}°C/${log.rh15}%`,
            nominal: ev.status,
            nominalTone: ev.isWarning ? 'amber' : 'green',
            rawAmount: ev.avgTemp,
            details: [
              { label: 'Rata-rata Suhu', value: `${formatNumber(ev.avgTemp, 1)}°C` },
              { label: 'Rata-rata RH', value: `${formatNumber(ev.avgRh, 1)}%` },
              { label: 'Status Evaluasi', value: ev.status },
              { label: 'Catatan', value: log.notes || '-' },
            ],
          })),
          relatedLabel: 'Buka Monitor Suhu & RH',
          relatedRoute: '/operasional/iklim',
          canNavigateRelated: true,
        };
      }
    }
  }, [
    drilldown,
    kpis,
    capexSummary,
    wageSummaries,
    climateSummary,
    filteredTx,
    filteredProd,
    data.transactions,
    data.settings,
    effectiveEndDate,
    role,
    comparison,
  ]);

  const filteredRecords = useMemo(() => {
    if (!config) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return config.records;
    return config.records.filter(
      (r) =>
        r.code.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.date.toLowerCase().includes(q) ||
        r.nominal.toLowerCase().includes(q)
    );
  }, [config, searchQuery]);

  const handleExportExcel = () => {
    if (!config) return;
    const wb = XLSX.utils.book_new();
    const summarySheet = XLSX.utils.json_to_sheet(
      config.breakdown.map((b) => ({
        Operator: b.sign || '-',
        Komponen: b.label,
        Nilai: b.value,
      }))
    );
    const sourceSheet = XLSX.utils.json_to_sheet(
      filteredRecords.map((r) => ({
        Tanggal: r.date,
        'Kode / ID': r.code,
        'Deskripsi / Pihak': r.description,
        Nominal: r.nominal,
        'Nilai Numerik': r.rawAmount,
      }))
    );
    XLSX.utils.book_append_sheet(wb, summarySheet, 'Ringkasan');
    XLSX.utils.book_append_sheet(wb, sourceSheet, 'Rincian Sumber');
    const safeName = config.title.replace(/[^a-zA-Z0-9]+/g, '_');
    XLSX.writeFile(wb, `FamoHUB_KPI_${safeName}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    notify.success(`Rincian ${config.title} berhasil diekspor ke Excel.`);
  };

  if (!config) {
    return (
      <Modal open={false} onClose={onClose} title="" maxWidth="xl">
        <div />
      </Modal>
    );
  }

  const HeaderIcon = config.icon;
  const heroBg =
    config.heroTone === 'green'
      ? 'bg-[#EDF3EF]/75 border-[#CFE0D5]'
      : config.heroTone === 'red'
        ? 'bg-red-50/75 border-red-200'
        : config.heroTone === 'amber'
          ? 'bg-[#FDF7ED] border-[#F2DFC0]'
          : 'bg-[#F6F8F7] border-[#E2E8E5]';
  const heroText =
    config.heroTone === 'green'
      ? 'text-[#0B3D2C]'
      : config.heroTone === 'red'
        ? 'text-[#B42318]'
        : config.heroTone === 'amber'
          ? 'text-[#A86217]'
          : 'text-[#111C15]';

  const deltaIsPositive = (config.deltaPct ?? 0) > 0;
  const deltaIsNegative = (config.deltaPct ?? 0) < 0;
  const deltaIsFavorable =
    config.deltaPct === null || config.deltaPct === 0
      ? null
      : config.deltaGoodWhenPositive
        ? deltaIsPositive
        : deltaIsNegative;

  return (
    <Modal
      open={Boolean(drilldown)}
      onClose={onClose}
      title={config.title}
      subtitle="Drill-down real-time tersinkronisasi dengan Global Filter aktif"
      maxWidth="xl"
      headerIcon={<HeaderIcon className="w-5 h-5" />}
      headerBadge={periodBadge}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <RippleButton
              type="button"
              variant="secondary"
              onClick={handleExportExcel}
              className="px-3.5 py-2 text-xs"
            >
              <Download className="w-3.5 h-3.5 text-[#0B5D2A]" />
              Export Excel
            </RippleButton>
            <button
              type="button"
              onClick={() => {
                const csvRows = [
                  ['Tanggal', 'Kode / ID', 'Deskripsi / Pelanggan', 'Nominal'],
                  ...filteredRecords.map((r) => [
                    r.date,
                    r.code,
                    `"${r.description.replace(/"/g, '""')}"`,
                    `"${r.nominal}"`,
                  ]),
                ];
                const blob = new Blob([csvRows.map((r) => r.join(',')).join('\n')], {
                  type: 'text/csv;charset=utf-8;',
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `FamoHUB_KPI_${drilldown || 'detail'}_${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
                notify.success(`Berhasil export CSV "${config.title}".`);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#3C5043] bg-white border border-[#DCE5E0] hover:bg-[#F6F8F7] rounded-xl transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            {config.canNavigateRelated && onNavigateRoute && (
              <RippleButton
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateRoute(config.relatedRoute);
                }}
                className="px-3.5 py-2 text-xs"
              >
                <span>{config.relatedLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </RippleButton>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] hover:bg-[#EDF3EF] hover:text-[#111C15] transition-colors"
          >
            Tutup
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* 2. Ringkasan Nilai Utama (Hero Metric Box) */}
        <div className={`rounded-2xl border p-5 ${heroBg}`}>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <div className="type-micro-label text-[#54675B]">Ringkasan Nilai Utama</div>
              <div className={`type-hero-metric mt-1 ${heroText}`}>
                {config.heroValue}
              </div>
              <div className="type-caption text-[#54675B] mt-1.5">{config.statusText}</div>
            </div>

            {comparison && (
              <div className="flex flex-col sm:items-end gap-1 shrink-0">
                <div
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold font-mono tabular-nums ${
                    deltaIsFavorable === true
                      ? 'bg-white/90 text-[#0B5D2A] border border-[#CBE4D4]'
                      : deltaIsFavorable === false
                        ? 'bg-white/90 text-[#B42318] border border-red-200'
                        : 'bg-white/80 text-[#54675B] border border-[#DCE5E0]'
                  }`}
                >
                  {deltaIsPositive ? (
                    <TrendingUp className="w-3.5 h-3.5" />
                  ) : deltaIsNegative ? (
                    <TrendingDown className="w-3.5 h-3.5" />
                  ) : (
                    <Minus className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {config.deltaPct === null
                      ? 'Periode pembanding kosong'
                      : `${config.deltaPct > 0 ? '+' : ''}${config.deltaPct.toFixed(1).replace('.', ',')}% ${comparison.label}`}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* 3. Rincian Komponen Perhitungan */}
        <div className="rounded-2xl border border-[#E2E8E5] bg-white overflow-hidden">
          <div className="px-4 py-3 bg-[#FAFBF9] border-b border-[#E6ECE8] text-xs font-bold text-[#111C15]">
            Rincian Komponen Perhitungan
          </div>
          <div className="divide-y divide-[#EDF1EE] px-4">
            {config.breakdown.map((row, idx) => {
              const valClass =
                row.tone === 'green'
                  ? 'text-[#0B5D2A]'
                  : row.tone === 'amber'
                    ? 'text-[#A86217]'
                    : row.tone === 'red'
                      ? 'text-[#B42318]'
                      : 'text-[#111C15]';
              return (
                <div
                  key={`${row.label}-${idx}`}
                  className={`flex items-center justify-between gap-4 py-2.5 text-xs ${
                    row.emphasis ? 'font-bold text-sm py-3' : 'text-[#3C5043]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-4 text-center font-mono font-bold text-[#627569] shrink-0">
                      {row.sign}
                    </span>
                    <span className="truncate">{row.label}</span>
                  </div>
                  <span className={`font-mono tabular-nums text-right shrink-0 ${valClass}`}>
                    {row.value}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 4. Rincian Catatan & Transaksi Sumber */}
        <div className="rounded-2xl border border-[#E2E8E5] bg-white overflow-hidden">
          <div className="px-4 py-3 bg-[#FAFBF9] border-b border-[#E6ECE8] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="text-xs font-bold text-[#111C15]">
              Rincian Catatan & Transaksi Sumber{' '}
              <span className="font-mono tabular-nums text-[#627569] font-medium">
                ({formatInteger(filteredRecords.length)})
              </span>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-[#7A8D81] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari tanggal, kode, pelanggan..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl border border-[#DCE5E0] bg-white focus:outline-none focus:ring-2 focus:ring-[#0B3D2C]/20"
              />
            </div>
          </div>

          <div className="overflow-x-auto max-h-72 overflow-y-auto overscroll-contain">
            {filteredRecords.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#6B7E72]">
                Tidak ada catatan sumber yang cocok dengan pencarian ini.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="sticky top-0 bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B] z-10">
                  <tr>
                    <th className="px-4 py-2.5">Tanggal</th>
                    <th className="px-4 py-2.5">Kode / ID</th>
                    <th className="px-4 py-2.5">Deskripsi / Pelanggan</th>
                    <th className="px-4 py-2.5 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE]">
                  {filteredRecords.slice(0, 100).map((rec) => {
                    const isExpanded = expandedRowId === rec.id;
                    const amountColor =
                      rec.nominalTone === 'green'
                        ? 'text-[#0B5D2A]'
                        : rec.nominalTone === 'amber'
                          ? 'text-[#A86217]'
                          : rec.nominalTone === 'red'
                            ? 'text-[#B42318]'
                            : 'text-[#111C15]';

                    return (
                      <tr
                        key={rec.id}
                        onClick={() => setExpandedRowId(isExpanded ? null : rec.id)}
                        className="cursor-pointer hover:bg-[#F6F8F7]/80 transition-colors"
                      >
                        <td colSpan={4} className="p-0">
                          <div className="grid grid-cols-12 items-center gap-2 px-4 py-2.5">
                            <div className="col-span-3 sm:col-span-2 whitespace-nowrap text-[#54675B] font-mono tabular-nums">
                              {formatDateID(rec.date)}
                            </div>
                            <div className="col-span-3 sm:col-span-2 font-mono font-semibold text-[#111C15] truncate">
                              {rec.code}
                            </div>
                            <div className="col-span-3 sm:col-span-5 text-[#365246] truncate flex items-center gap-1.5">
                              <ChevronDown
                                className={`w-3.5 h-3.5 shrink-0 text-[#7A8D81] transition-transform ${
                                  isExpanded ? 'rotate-180 text-[#0B3D2C]' : ''
                                }`}
                              />
                              <span className="truncate">{rec.description}</span>
                            </div>
                            <div
                              className={`col-span-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${amountColor}`}
                            >
                              {rec.nominal}
                            </div>
                          </div>

                          {isExpanded && (
                            <div className="px-4 pb-3 pt-1 bg-[#FAFBF9] border-t border-[#EDF1EE] grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                              {rec.details.map((d) => (
                                <div key={d.label} className="min-w-0">
                                  <div className="text-[10px] font-medium text-[#7A8D81]">
                                    {d.label}
                                  </div>
                                  <div className="text-[11px] font-semibold text-[#111C15] truncate">
                                    {d.value}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
