import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MessageCircle, Wallet } from 'lucide-react';
import type {
  ConsolidatedInvoice,
  InvoiceSettlementStatus,
  Receipt as ReceiptDoc,
  Role,
  Transaction,
  WorkspaceData,
} from '../types';
import type { ReceiptInvoiceTxPatch } from '../services/dataService';
import {
  computeDescriptiveStats,
  computeExecutiveKPIs,
  evaluateClimateLog,
} from '../utils/accounting';
import { formatCompactIDR, formatDateID, formatIDR, getTodayWIB } from '../utils/format';
import { CheckToggle } from '../components/CheckToggle';
import { ProfitSharingPage } from './ProfitSharingPage';
import { SalesInvoicePage } from './SalesInvoicePage';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { CompactFilterToolbar, type CompactSortOption } from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { isWithinDateRange } from '../utils/dateFilterHelper';
import { useDataSync } from '../context/DataSyncContext';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { WhatsAppPreviewModal } from '../components/WhatsAppPreviewModal';
import { buildInvestorSummaryMessage } from '../utils/whatsappTemplates';
import { PricingDiscountCalculator } from '../components/PricingDiscountCalculator';

const PROJECTION_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_asc', label: 'Tanggal Terdekat (H+1)', subtitle: 'Kronologis' },
  { value: 'date_desc', label: 'Tanggal Terjauh', subtitle: 'Terbalik' },
  { value: 'net_desc', label: 'Arus Bersih Tertinggi', subtitle: 'Surplus terbesar' },
  { value: 'balance_asc', label: 'Saldo Terendah', subtitle: 'Cek titik kritis' },
];

export type InvestorHubTab = 'profit' | 'proyeksi' | 'invoice';

interface InvestorHubPageProps {
  data: WorkspaceData;
  role: Role;
  userUid?: string;
  currentInvestorId: string;
  initialTab?: InvestorHubTab;
  onNavigateRoute?: (route: string) => void;
  onCreateConsolidatedInvoice?: (invoice: ConsolidatedInvoice) => Promise<void>;
  onUpdateConsolidatedInvoicePayment?: (
    invoice: ConsolidatedInvoice,
    updatedTransactions: Array<{
      id: string;
      paidAmount: number;
      paymentStatus: Transaction['paymentStatus'];
      paymentStatusId?: string;
      paymentMethod: Transaction['paymentMethod'];
      paymentMethodId?: string;
      invoiceStatus?: InvoiceSettlementStatus;
      paidAt?: string;
    }>
  ) => Promise<void>;
  onDeleteConsolidatedInvoice?: (invoiceId: string, linkedTxIds: string[]) => Promise<void>;
  onIssueReceiptAndSyncInvoice?: (
    receipt: ReceiptDoc,
    updatedInvoice: ConsolidatedInvoice,
    updatedTransactions: ReceiptInvoiceTxPatch[]
  ) => Promise<void>;
  onOpenReceiptForInvoice?: (invoiceId: string) => void;
}

export function InvestorHubPage({
  data,
  role,
  userUid = '',
  currentInvestorId,
  initialTab = 'profit',
  onNavigateRoute,
  onCreateConsolidatedInvoice,
  onUpdateConsolidatedInvoicePayment,
  onDeleteConsolidatedInvoice,
  onIssueReceiptAndSyncInvoice,
  onOpenReceiptForInvoice,
}: InvestorHubPageProps) {
  const isOpsOnly = role === 'pengelola';
  const { openPrintPreview } = useDataSync();
  const [waInvestorOpen, setWaInvestorOpen] = useState(false);

  const allowedTabs = useMemo<InvestorHubTab[]>(() => {
    if (isOpsOnly) return ['invoice'];
    return ['profit', 'proyeksi', 'invoice'];
  }, [isOpsOnly]);

  const [activeTab, setActiveTab] = useState<InvestorHubTab>(
    isOpsOnly ? 'invoice' : initialTab
  );

  useEffect(() => {
    if (isOpsOnly) {
      setActiveTab('invoice');
    } else if (allowedTabs.includes(initialTab)) {
      setActiveTab(initialTab);
    }
  }, [initialTab, isOpsOnly, allowedTabs]);

  // ================= CASHFLOW PROJECTION 14-30 DAYS =================
  const [horizonDays, setHorizonDays] = useState<14 | 30>(14);
  const [includeArAp, setIncludeArAp] = useState(true);
  const [includePreOrders, setIncludePreOrders] = useState(true);
  const [projSearch, setProjSearch] = useState('');
  const [projFlowFilter, setProjFlowFilter] = useState('ALL');
  const [projDateFrom, setProjDateFrom] = useState('');
  const [projDateTo, setProjDateTo] = useState('');
  const [projSortBy, setProjSortBy] = useState('date_asc');

  const baselineKpis = useMemo(
    () =>
      computeExecutiveKPIs(
        data.transactions,
        data.productionLogs,
        data.masterItems,
        data.settings,
        'ALL',
        data.attendanceLogs,
        data.transactions
      ),
    [data]
  );

  const investorWaMessage = useMemo(() => {
    const evals = data.climateLogs.map((c) => evaluateClimateLog(c, data.settings));
    const avgTemp = computeDescriptiveStats(evals.map((e) => e.avgTemp)).avg;
    const avgRh = computeDescriptiveStats(evals.map((e) => e.avgRh)).avg;
    const warnings = evals.filter((e) => e.isWarning).length;
    return buildInvestorSummaryMessage({
      settings: data.settings,
      farmName: data.tenant.farmName,
      period: `Update ${formatDateID(getTodayWIB())}`,
      totalHarvestKg: baselineKpis.totalHarvestKg,
      avgTemp,
      avgRh,
      totalRevenue: baselineKpis.revenueTiramo,
      netProfit: baselineKpis.netProfit,
      kumbungStatus: warnings > 0 ? `Perhatian (${warnings} anomali iklim)` : 'Sehat & Optimal',
    });
  }, [data, baselineKpis]);

  const projection = useMemo(() => {
    const startCash = baselineKpis.cashBalance;

    // Historical daily sales & opex run-rate (last 30 recorded days or available span)
    const pjlTx = data.transactions.filter((t) => t.txCode === 'PJL' && t.total > 0);
    const opxTx = data.transactions.filter((t) => t.txCode === 'OPX' && t.total > 0);

    const uniqueDays = new Set<string>([
      ...pjlTx.map((t) => t.date),
      ...opxTx.map((t) => t.date),
    ]);
    const spanDays = Math.max(7, Math.min(30, uniqueDays.size || 14));

    const totalRecentSales = pjlTx.reduce((s, t) => s + t.paidAmount, 0);
    const totalRecentOpex = opxTx.reduce((s, t) => s + t.paidAmount, 0);
    const avgDailySales = Math.round(totalRecentSales / Math.max(spanDays, 14));
    const avgDailyOpex = Math.round(totalRecentOpex / Math.max(spanDays, 14));

    // Scheduled Pre-Orders mapped by date
    const poByDate = new Map<string, number>();
    if (includePreOrders) {
      (data.preOrders || [])
        .filter((po) => po.status === 'terjadwal')
        .forEach((po) => {
          poByDate.set(po.deliveryDate, (poByDate.get(po.deliveryDate) || 0) + po.qtyKg * po.unitPrice);
        });
    }

    const totalUnpaidAR = includeArAp ? baselineKpis.totalReceivables : 0;
    const totalUnpaidAP = includeArAp ? baselineKpis.totalPayables : 0;

    const todayStr = getTodayWIB();
    const baseMs = new Date(todayStr).getTime();

    let runningCash = startCash;
    let totalInflow = 0;
    let totalOutflow = 0;
    let minCash = startCash;

    const rows: Array<{
      day: number;
      date: string;
      label: string;
      inflow: number;
      outflow: number;
      net: number;
      balance: number;
      notes: string;
    }> = [];

    for (let i = 1; i <= horizonDays; i++) {
      const d = new Date(baseMs + i * 86400000);
      const iso = d.toISOString().slice(0, 10);
      const notes: string[] = [];

      let inflow = avgDailySales;
      const poAmount = poByDate.get(iso) || 0;
      if (poAmount > 0) {
        inflow += poAmount;
        notes.push(`PO ${formatCompactIDR(poAmount)}`);
      }
      if (totalUnpaidAR > 0 && (i === 5 || i === 12)) {
        const arChunk = Math.round(totalUnpaidAR * 0.5);
        inflow += arChunk;
        notes.push(`Tagih Piutang ${formatCompactIDR(arChunk)}`);
      }

      let outflow = avgDailyOpex;
      if (totalUnpaidAP > 0 && (i === 7 || i === 14)) {
        const apChunk = Math.round(totalUnpaidAP * 0.5);
        outflow += apChunk;
        notes.push(`Bayar Utang ${formatCompactIDR(apChunk)}`);
      }

      const net = inflow - outflow;
      runningCash += net;
      totalInflow += inflow;
      totalOutflow += outflow;
      if (runningCash < minCash) minCash = runningCash;

      rows.push({
        day: i,
        date: iso,
        label: `H+${i}`,
        inflow,
        outflow,
        net,
        balance: runningCash,
        notes: notes.join(' • ') || 'Estimasi operasional harian',
      });
    }

    return {
      startCash,
      endCash: runningCash,
      totalInflow,
      totalOutflow,
      minCash,
      avgDailySales,
      avgDailyOpex,
      rows,
    };
  }, [
    baselineKpis,
    data.transactions,
    data.preOrders,
    horizonDays,
    includeArAp,
    includePreOrders,
  ]);

  return (
    <div className="space-y-5">

      {activeTab === 'profit' && !isOpsOnly && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setWaInvestorOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EDF3EF] hover:bg-[#DFECE4] border border-[#CBE0D3] text-xs font-semibold text-[#0B5D2A] transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              Bagikan Laporan Investor ke WA
            </button>
          </div>
          <ProfitSharingPage data={data} role={role} currentInvestorId={currentInvestorId} />
        </div>
      )}

      {activeTab === 'proyeksi' && !isOpsOnly && (
        <div className="space-y-5">
          {/* Controls */}
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-[#54675B]">Horizon Proyeksi:</span>
              <div className="inline-flex rounded-xl border border-[#DCE5E0] p-0.5 bg-[#F6F8F7]">
                <button
                  type="button"
                  onClick={() => setHorizonDays(14)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    horizonDays === 14
                      ? 'bg-[#0B5D2A] text-white'
                      : 'text-[#54675B] hover:text-[#111C15]'
                  }`}
                >
                  14 Hari
                </button>
                <button
                  type="button"
                  onClick={() => setHorizonDays(30)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                    horizonDays === 30
                      ? 'bg-[#0B5D2A] text-white'
                      : 'text-[#54675B] hover:text-[#111C15]'
                  }`}
                >
                  30 Hari
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <CheckToggle
                checked={includePreOrders}
                onChange={setIncludePreOrders}
                label="Sertakan Pre-Order Terjadwal"
              />
              <CheckToggle
                checked={includeArAp}
                onChange={setIncludeArAp}
                label="Sertakan Pelunasan Piutang & Utang"
              />
            </div>
          </div>

          {/* Summary KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
              <div className="text-xs text-[#627569] inline-flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5 text-[#0B5D2A]" />
                Saldo Kas Awal (Hari Ini)
              </div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#111C15] mt-1">
                {formatIDR(projection.startCash)}
              </div>
              <div className="text-[11px] text-[#7A8D81] font-mono tabular-nums mt-1">
                Run-rate jual: {formatCompactIDR(projection.avgDailySales)}/hr
              </div>
            </div>
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
              <div className="text-xs text-[#627569]">Estimasi Kas Masuk ({horizonDays} Hr)</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#0B5D2A] mt-1">
                +{formatIDR(projection.totalInflow)}
              </div>
              <div className="text-[11px] text-[#7A8D81] mt-1">
                Penjualan harian + PO & piutang
              </div>
            </div>
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
              <div className="text-xs text-[#627569]">Estimasi Kas Keluar ({horizonDays} Hr)</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#B91C1C] mt-1">
                -{formatIDR(projection.totalOutflow)}
              </div>
              <div className="text-[11px] text-[#7A8D81] font-mono tabular-nums mt-1">
                Run-rate OPEX: {formatCompactIDR(projection.avgDailyOpex)}/hr
              </div>
            </div>
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4">
              <div className="text-xs text-[#627569]">Proyeksi Saldo Akhir (H+{horizonDays})</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                  projection.endCash >= 0 ? 'text-[#0B5D2A]' : 'text-[#B91C1C]'
                }`}
              >
                {formatIDR(projection.endCash)}
              </div>
              <div className="text-[11px] text-[#7A8D81] font-mono tabular-nums mt-1">
                Titik kas terendah: {formatCompactIDR(projection.minCash)}
              </div>
            </div>
          </div>

          {/* Chart */}
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3">
            <div>
              <h2 className="text-sm font-bold text-[#111C15]">
                Kurva Proyeksi Arus Kas & Likuiditas {horizonDays} Hari
              </h2>
              <p className="text-xs text-[#627569]">
                Dihitung langsung di browser dari saldo kas aktual, kecepatan penjualan, jadwal Pre-Order, dan kewajiban berjalan
              </p>
            </div>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={projection.rows}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5ECE8" />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#627569' }} />
                  <YAxis
                    tickFormatter={(v) => formatCompactIDR(Number(v))}
                    tick={{ fontSize: 11, fill: '#627569' }}
                    width={72}
                  />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [
                      formatIDR(Number(value)),
                      String(name),
                    ]}
                    contentStyle={{
                      borderRadius: '14px',
                      border: '1px solid #E2E8E5',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="inflow" name="Kas Masuk" fill="#15803D" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="outflow" name="Kas Keluar" fill="#D98A36" radius={[6, 6, 0, 0]} />
                  <Line
                    type="monotone"
                    dataKey="balance"
                    name="Proyeksi Saldo Kas"
                    stroke="#0B5D2A"
                    strokeWidth={2.5}
                    dot={{ r: 3, fill: '#0B5D2A' }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Tabular Schedule */}
          {(() => {
            const q = projSearch.trim().toLowerCase();
            const filteredProjRows = projection.rows
              .filter((r) => {
                if (projFlowFilter === 'SURPLUS' && r.net < 0) return false;
                if (projFlowFilter === 'DEFICIT' && r.net >= 0) return false;
                if (!isWithinDateRange(r.date, projDateFrom, projDateTo)) return false;
                if (q && !`${r.label} ${r.date} ${r.notes}`.toLowerCase().includes(q)) return false;
                return true;
              })
              .sort((a, b) => {
                switch (projSortBy) {
                  case 'date_desc':
                    return b.date.localeCompare(a.date);
                  case 'net_desc':
                    return b.net - a.net;
                  case 'balance_asc':
                    return a.balance - b.balance;
                  case 'date_asc':
                  default:
                    return a.date.localeCompare(b.date);
                }
              });

            const resetProjFilters = () => {
              setProjSearch('');
              setProjFlowFilter('ALL');
              setProjDateFrom('');
              setProjDateTo('');
              setProjSortBy('date_asc');
            };

            return (
          <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E2E8E5] space-y-3">
              <h3 className="text-sm font-bold text-[#111C15]">
                Rincian Proyeksi Harian ({horizonDays} Hari)
              </h3>
              <CompactFilterToolbar
                search={projSearch}
                onSearchChange={setProjSearch}
                searchPlaceholder="Cari hari, tanggal, catatan proyeksi..."
                sortOptions={PROJECTION_SORT_OPTIONS}
                sortValue={projSortBy}
                defaultSortValue="date_asc"
                onSortChange={setProjSortBy}
                filters={[
                  {
                    key: 'flow',
                    label: 'Arah Arus Kas',
                    type: 'select',
                    defaultValue: 'ALL',
                    searchable: false,
                    span: 2,
                    options: [
                      { value: 'ALL', label: 'Semua Hari' },
                      { value: 'SURPLUS', label: 'Surplus (≥ 0)' },
                      { value: 'DEFICIT', label: 'Defisit (< 0)' },
                    ],
                  },
                ]}
                values={{ flow: projFlowFilter }}
                onApplyAll={({ values: next, dateFrom, dateTo }) => {
                  setProjFlowFilter(next.flow || 'ALL');
                  setProjDateFrom(dateFrom);
                  setProjDateTo(dateTo);
                }}
                onResetFilters={resetProjFilters}
                showDateRange
                dateFrom={projDateFrom}
                dateTo={projDateTo}
                onDateRangeChange={({ dateFrom, dateTo }) => {
                  setProjDateFrom(dateFrom);
                  setProjDateTo(dateTo);
                }}
                resultCount={filteredProjRows.length}
                totalCount={projection.rows.length}
                countLabel="hari"
                rightSlot={
                  <ExcelToolbarMenu
                    allowImport={false}
                    filteredCount={filteredProjRows.length}
                    onExportFiltered={() =>
                      exportDatasetToExcel(
                        `Proyeksi_Kas_${horizonDays}_Hari`,
                        'Proyeksi_Kas',
                        filteredProjRows.map((r) => ({
                          Hari: r.label,
                          Tanggal: r.date,
                          Kas_Masuk: r.inflow,
                          Kas_Keluar: r.outflow,
                          Arus_Bersih: r.net,
                          Proyeksi_Saldo: r.balance,
                          Catatan: r.notes,
                        }))
                      )
                    }
                    onPrint={() =>
                      openPrintPreview({
                        title: `Laporan Proyeksi Arus Kas ${horizonDays} Hari`,
                        subtitle: 'Simulasi likuiditas kas dari saldo aktual, penjualan, PO & piutang/utang',
                        periodLabel: `Horizon ${horizonDays} Hari`,
                        mode: 'table',
                        paperSize: 'A4',
                        orientation: 'landscape',
                        summaryCards: [
                          { label: 'Saldo Kas Awal', value: formatIDR(projection.startCash) },
                          { label: 'Est. Kas Masuk', value: `+${formatIDR(projection.totalInflow)}`, emphasis: 'positive' },
                          { label: 'Est. Kas Keluar', value: `-${formatIDR(projection.totalOutflow)}`, emphasis: 'negative' },
                          {
                            label: `Proyeksi Saldo H+${horizonDays}`,
                            value: formatIDR(projection.endCash),
                            emphasis: projection.endCash >= 0 ? 'positive' : 'negative',
                          },
                        ],
                        columns: [
                          { key: 'day', label: 'Hari / Tanggal' },
                          { key: 'inflow', label: 'Kas Masuk', align: 'right', numeric: true },
                          { key: 'outflow', label: 'Kas Keluar', align: 'right', numeric: true },
                          { key: 'net', label: 'Arus Bersih', align: 'right', numeric: true },
                          { key: 'balance', label: 'Proyeksi Saldo', align: 'right', numeric: true },
                          { key: 'notes', label: 'Catatan' },
                        ],
                        rows: filteredProjRows.map((r) => ({
                          day: `${r.label} (${formatDateID(r.date)})`,
                          inflow: `+${formatIDR(r.inflow)}`,
                          outflow: `-${formatIDR(r.outflow)}`,
                          net: `${r.net >= 0 ? '+' : ''}${formatIDR(r.net)}`,
                          balance: formatIDR(r.balance),
                          notes: r.notes,
                        })),
                      })
                    }
                  />
                }
              />
            </div>
            <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-[#54675B] sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5">Hari / Tanggal</th>
                    <th className="px-3 py-2.5 text-right">Kas Masuk</th>
                    <th className="px-3 py-2.5 text-right">Kas Keluar</th>
                    <th className="px-3 py-2.5 text-right">Arus Bersih</th>
                    <th className="px-3 py-2.5 text-right">Proyeksi Saldo</th>
                    <th className="px-3 py-2.5">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5]">
                  {filteredProjRows.map((r) => (
                    <tr key={r.date} className="hover:bg-[#FAFBF9]">
                      <td className="px-4 py-2 whitespace-nowrap font-medium text-[#111C15]">
                        <span className="font-mono text-[#0B5D2A] mr-1.5">{r.label}</span>
                        {formatDateID(r.date)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#0B5D2A]">
                        +{formatIDR(r.inflow)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#B91C1C]">
                        -{formatIDR(r.outflow)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums font-semibold ${
                          r.net >= 0 ? 'text-[#0B5D2A]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {r.net >= 0 ? '+' : ''}
                        {formatIDR(r.net)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-[#111C15]">
                        {formatIDR(r.balance)}
                      </td>
                      <td className="px-3 py-2 text-[#627569]">{r.notes}</td>
                    </tr>
                  ))}
                  {filteredProjRows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-4">
                        <FilterEmptyState
                          title="Tidak ada hari proyeksi ditemukan"
                          description="Tidak ada data proyeksi kas yang cocok dengan filter atau rentang tanggal aktif."
                          onReset={resetProjFilters}
                        />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
            );
          })()}

          {/* Kalkulator Simulasi Harga Jual & Bulk Discount */}
          <PricingDiscountCalculator data={data} />
        </div>
      )}

      {activeTab === 'invoice' && (
        <SalesInvoicePage
          data={data}
          role={role}
          userUid={userUid}
          onNavigateRoute={onNavigateRoute}
          onCreateConsolidatedInvoice={onCreateConsolidatedInvoice}
          onUpdateConsolidatedInvoicePayment={onUpdateConsolidatedInvoicePayment}
          onDeleteConsolidatedInvoice={onDeleteConsolidatedInvoice}
          onIssueReceiptAndSyncInvoice={onIssueReceiptAndSyncInvoice}
          onOpenReceiptForInvoice={onOpenReceiptForInvoice}
        />
      )}

      <WhatsAppPreviewModal
        payload={
          waInvestorOpen
            ? {
                title: 'Bagikan Laporan Ringkas Investor (WA)',
                recipientName: 'Investor / Pemodal',
                phone: data.settings.adminWa || '',
                message: investorWaMessage,
              }
            : null
        }
        onClose={() => setWaInvestorOpen(false)}
      />
    </div>
  );
}
