import { useMemo, useState, type FormEvent } from 'react';
import { Banknote, CheckCircle2, MessageCircle, Plus, Printer } from 'lucide-react';
import type { AttendanceLog, Role, Transaction, WageScheme, WorkspaceData } from '../types';
import { computeWorkerWageSummaries } from '../utils/accounting';
import {
  formatDateID,
  formatIDR,
  formatNumber,
  generateTxNumber,
  getTodayWIB,
  parseLocalizedDecimal,
  preserveNumericPrecision,
} from '../utils/format';
import { findUnitItem, resolveUnitSymbol } from '../utils/masterResolver';
import { SearchableSelect } from '../components/SearchableSelect';
import { SearchableDropdown } from '../components/SearchableDropdown';
import { RowActionMenu } from '../components/RowActionMenu';
import { RippleButton } from '../components/RippleButton';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { useDataSync } from '../context/DataSyncContext';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { createAttendanceImportSchema } from '../utils/excelModuleSchemas';
import { WhatsAppPreviewModal } from '../components/WhatsAppPreviewModal';
import { buildWorkerPayrollMessage } from '../utils/whatsappTemplates';
import {
  compareDates,
  compareNatural,
  compareNumbers,
} from '../components/TableSortControl';
import {
  CompactFilterToolbar,
  type CompactSortOption,
} from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { formatDateRangePeriodBadge, isWithinDateRange } from '../utils/dateFilterHelper';

const WAGE_SUMMARY_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'workerName_asc', label: 'Nama Pekerja (A–Z)' },
  { value: 'totalEarned_desc', label: 'Total Upah Tertinggi' },
  { value: 'remaining_desc', label: 'Sisa Belum Dibayar Tertinggi' },
  { value: 'status_asc', label: 'Status Pembayaran (A–Z)' },
];

const ATTENDANCE_LOG_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'totalWage_desc', label: 'Nominal Upah Tertinggi' },
  { value: 'workerName_asc', label: 'Nama Pekerja (A–Z)' },
];

interface AttendancePageProps {
  data: WorkspaceData;
  role: Role;
  userUid: string;
  onSaveAttendance: (log: AttendanceLog, isNew: boolean) => Promise<void>;
  onDeleteAttendance: (id: string) => Promise<void>;
  onPayWageTransaction: (tx: Transaction) => Promise<void>;
}

export function AttendancePage({
  data,
  role,
  userUid,
  onSaveAttendance,
  onDeleteAttendance,
  onPayWageTransaction,
}: AttendancePageProps) {
  const workers = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'worker' && m.active),
    [data.masterItems]
  );
  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle' && m.active),
    [data.masterItems]
  );
  const kgUnitSymbol = useMemo(
    () => resolveUnitSymbol(data.units || [], 'STN-001', 'Kg'),
    [data.units]
  );
  const hariUnitSymbol = useMemo(
    () => resolveUnitSymbol(data.units || [], 'STN-007', 'Hari'),
    [data.units]
  );

  const [date, setDate] = useState(getTodayWIB());
  const [cycleId, setCycleId] = useState(cycles[0]?.code || 'SIKLUS-1');
  const [workerId, setWorkerId] = useState(workers[0]?.id || '');
  const [workDays, setWorkDays] = useState('1');
  const [harvestKg, setHarvestKg] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [payingWorkerId, setPayingWorkerId] = useState<string | null>(null);
  const [waPreview, setWaPreview] = useState<{
    recipientName: string;
    phone: string;
    message: string;
  } | null>(null);

  const selectedWorker = workers.find((w) => w.id === workerId);
  const wageScheme: WageScheme =
    selectedWorker?.meta.wageScheme === 'Per KG' ? 'Per KG' : 'Harian';
  const rateSnapshot = Number(selectedWorker?.meta.rate || 0);
  const parsedWorkDays = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(workDays, 0), 4));
  const parsedHarvestKg = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(harvestKg, 0), 4));
  const calculatedWage =
    wageScheme === 'Harian'
      ? preserveNumericPrecision(parsedWorkDays * rateSnapshot, 4)
      : preserveNumericPrecision(parsedHarvestKg * rateSnapshot, 4);

  const [summarySearch, setSummarySearch] = useState('');
  const [summaryStatusFilter, setSummaryStatusFilter] = useState('ALL');
  const [summarySchemeFilter, setSummarySchemeFilter] = useState('ALL');
  const [summaryDateFrom, setSummaryDateFrom] = useState('');
  const [summaryDateTo, setSummaryDateTo] = useState('');
  const [summarySortPreset, setSummarySortPreset] = useState('workerName_asc');

  const [logSearch, setLogSearch] = useState('');
  const [logWorkerFilter, setLogWorkerFilter] = useState('ALL');
  const [logCycleFilter, setLogCycleFilter] = useState('ALL');
  const [logDateFrom, setLogDateFrom] = useState('');
  const [logDateTo, setLogDateTo] = useState('');
  const [logSortPreset, setLogSortPreset] = useState('date_desc');

  const summaryPeriodBadge = useMemo(
    () => formatDateRangePeriodBadge(summaryDateFrom, summaryDateTo),
    [summaryDateFrom, summaryDateTo]
  );

  const logPeriodBadge = useMemo(
    () => formatDateRangePeriodBadge(logDateFrom, logDateTo),
    [logDateFrom, logDateTo]
  );

  const summaries = useMemo(() => {
    const filteredAtt =
      summaryDateFrom || summaryDateTo
        ? data.attendanceLogs.filter((a) => isWithinDateRange(a.date, summaryDateFrom, summaryDateTo))
        : data.attendanceLogs;
    const filteredTx =
      summaryDateFrom || summaryDateTo
        ? data.transactions.filter((t) => isWithinDateRange(t.date, summaryDateFrom, summaryDateTo))
        : data.transactions;
    return computeWorkerWageSummaries(filteredAtt, filteredTx, data.masterItems);
  }, [data.attendanceLogs, data.transactions, data.masterItems, summaryDateFrom, summaryDateTo]);

  const sortedSummaries = useMemo(() => {
    const q = summarySearch.trim().toLowerCase();
    const list = summaries.filter((s) => {
      if (summaryStatusFilter !== 'ALL' && s.status !== summaryStatusFilter) return false;
      if (summarySchemeFilter !== 'ALL' && s.wageScheme !== summarySchemeFilter) return false;
      if (q) {
        return (
          s.workerName.toLowerCase().includes(q) ||
          s.wageScheme.toLowerCase().includes(q) ||
          s.status.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (summarySortPreset) {
        case 'totalEarned_desc':
          return compareNumbers(b.totalEarned, a.totalEarned);
        case 'remaining_desc':
          return compareNumbers(b.remaining, a.remaining);
        case 'status_asc':
          return compareNatural(a.status, b.status);
        case 'workerName_asc':
        default:
          return compareNatural(a.workerName, b.workerName);
      }
    });
  }, [summaries, summarySearch, summaryStatusFilter, summarySchemeFilter, summarySortPreset]);

  const sortedAttendanceLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    const list = data.attendanceLogs.filter((a) => {
      if (logWorkerFilter !== 'ALL' && a.workerId !== logWorkerFilter) return false;
      if (logCycleFilter !== 'ALL' && a.cycleId !== logCycleFilter) return false;
      if (!isWithinDateRange(a.date, logDateFrom, logDateTo)) return false;
      if (q) {
        return (
          a.workerName.toLowerCase().includes(q) ||
          a.cycleId.toLowerCase().includes(q) ||
          a.wageScheme.toLowerCase().includes(q) ||
          (a.notes || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (logSortPreset) {
        case 'date_asc':
          return compareDates(a.date, b.date);
        case 'totalWage_desc':
          return compareNumbers(b.totalWage, a.totalWage);
        case 'workerName_asc':
          return compareNatural(a.workerName, b.workerName);
        case 'date_desc':
        default:
          return compareDates(b.date, a.date);
      }
    });
  }, [
    data.attendanceLogs,
    logSearch,
    logWorkerFilter,
    logCycleFilter,
    logDateFrom,
    logDateTo,
    logSortPreset,
  ]);

  const canPay = role === 'management';
  const { openPrintPreview, userName, quantityPlaceholder } = useDataSync();

  const attendanceImportSchema = useMemo(
    () => createAttendanceImportSchema(data, userUid),
    [data, userUid]
  );

  const openWorkerWhatsAppSlip = (summary: (typeof summaries)[number]) => {
    const workerMeta = data.masterItems.find(
      (m) => m.kind === 'worker' && (m.id === summary.workerId || m.name === summary.workerName)
    );
    const phone = String(workerMeta?.meta.phone || workerMeta?.meta.whatsapp || '');
    const statusLabel: 'LUNAS' | 'SEBAGIAN' | 'BELUM' =
      summary.remaining <= 0
        ? 'LUNAS'
        : summary.totalPaid > 0
          ? 'SEBAGIAN'
          : 'BELUM';
    const msg = buildWorkerPayrollMessage({
      settings: data.settings,
      farmName: data.tenant.farmName,
      workerName: summary.workerName,
      period: `Siklus ${cycleId}`,
      rateLabel: `${summary.wageScheme} (${formatIDR(summary.rate)})`,
      workDays: summary.totalDays,
      harvestKg: summary.totalKg,
      totalWage: summary.totalEarned,
      paidAmount: summary.totalPaid,
      remainingAmount: summary.remaining,
      statusLabel,
    });
    setWaPreview({
      recipientName: summary.workerName,
      phone,
      message: msg,
    });
  };

  const openWorkerWageSlip = (summary: (typeof summaries)[number]) => {
    const workerLogs = data.attendanceLogs
      .filter(
        (a) =>
          a.workerId === summary.workerId &&
          isWithinDateRange(a.date, summaryDateFrom, summaryDateTo)
      )
      .sort((a, b) => b.date.localeCompare(a.date));

    openPrintPreview({
      title: 'Slip Upah Pekerja',
      subtitle: `${summary.workerName} · Skema ${summary.wageScheme}`,
      periodLabel: summaryPeriodBadge
        ? `${summaryPeriodBadge} · ${workerLogs.length} Catatan Kehadiran`
        : `Total ${workerLogs.length} Catatan Kehadiran`,
      mode: 'detail',
      paperSize: 'A5',
      orientation: 'portrait',
      detailFields: [
        { label: 'Nama Pekerja', value: summary.workerName },
        { label: 'Skema & Tarif Upah', value: `${summary.wageScheme} · ${formatIDR(summary.rate)}`, mono: true },
        {
          label: 'Total Volume Kerja',
          value:
            summary.wageScheme === 'Harian'
              ? `${formatNumber(summary.totalDays, 1)} ${hariUnitSymbol}`
              : `${formatNumber(summary.totalKg, 1)} ${kgUnitSymbol}`,
          mono: true,
        },
        { label: 'Status Pembayaran', value: summary.status },
      ],
      columns: [
        { key: 'date', label: 'Tanggal' },
        { key: 'cycle', label: 'Siklus' },
        { key: 'vol', label: 'Volume', align: 'right', numeric: true },
        { key: 'wage', label: 'Upah', align: 'right', numeric: true },
        { key: 'notes', label: 'Keterangan' },
      ],
      rows: workerLogs.slice(0, 20).map((a) => ({
        date: formatDateID(a.date),
        cycle: a.cycleId,
        vol:
          a.wageScheme === 'Harian'
            ? `${formatNumber(a.workDays, 1)} ${hariUnitSymbol}`
            : `${formatNumber(a.harvestKg, 1)} ${kgUnitSymbol}`,
        wage: formatIDR(a.totalWage),
        notes: a.notes || '-',
      })),
      totals: [
        { label: 'Total Upah Terhitung', value: formatIDR(summary.totalEarned) },
        { label: 'Sudah Dibayarkan', value: formatIDR(summary.totalPaid), emphasis: 'positive' },
        {
          label: 'Sisa Upah Belum Dibayar',
          value: formatIDR(summary.remaining),
          emphasis: summary.remaining > 0 ? 'accent' : 'positive',
        },
      ],
      notes:
        workerLogs.length > 20
          ? `Menampilkan 20 log terbaru dari total ${workerLogs.length} catatan kehadiran.`
          : 'Slip upah ini sah dan diterbitkan langsung oleh sistem FARMO HUB.',
      signatures: {
        leftTitle: 'Dibuat Oleh (Manajemen)',
        leftName: userName,
        rightTitle: 'Diterima Oleh (Pekerja)',
        rightName: summary.workerName,
      },
    });
  };

  const openSingleAttendancePrint = (a: AttendanceLog) => {
    openPrintPreview({
      title: 'Bukti Absensi & Upah Harian',
      subtitle: `${a.workerName} · ${formatDateID(a.date)}`,
      periodLabel: `Siklus ${a.cycleId}`,
      mode: 'detail',
      paperSize: 'A5',
      orientation: 'portrait',
      detailFields: [
        { label: 'Tanggal Kerja', value: formatDateID(a.date) },
        { label: 'Siklus Produksi', value: a.cycleId, mono: true },
        { label: 'Nama Pekerja', value: a.workerName },
        { label: 'Skema & Tarif', value: `${a.wageScheme} · ${formatIDR(a.rateSnapshot)}`, mono: true },
        {
          label: 'Volume Kerja',
          value:
            a.wageScheme === 'Harian'
              ? `${formatNumber(a.workDays, 1)} ${hariUnitSymbol}`
              : `${formatNumber(a.harvestKg, 1)} ${kgUnitSymbol}`,
          mono: true,
        },
        { label: 'Status Bayar', value: a.paid ? 'Sudah Dibayar' : 'Belum Dibayar' },
      ],
      totals: [{ label: 'Total Upah Harian', value: formatIDR(a.totalWage), emphasis: 'positive' }],
      notes: a.notes || 'Catatan absensi harian operasional kumbung.',
      signatures: {
        leftTitle: 'Dicatat Oleh',
        leftName: userName,
        rightTitle: 'Pekerja',
        rightName: a.workerName,
      },
    });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedWorker) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const log: AttendanceLog = {
        id: `att-${Date.now().toString(36)}`,
        date,
        cycleId,
        workerId: selectedWorker.id,
        workerName: selectedWorker.name,
        wageScheme,
        rateSnapshot,
        workDays: wageScheme === 'Harian' ? parsedWorkDays : 0,
        harvestKg: wageScheme === 'Per KG' ? parsedHarvestKg : 0,
        totalWage: calculatedWage,
        paid: false,
        notes: notes.trim().slice(0, 300),
        createdBy: userUid,
        createdAt: now,
        updatedAt: now,
      };
      await onSaveAttendance(log, true);
      setNotes('');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPay = async (summary: (typeof summaries)[number]) => {
    if (!canPay || summary.remaining <= 0) return;
    setPayingWorkerId(summary.workerId);
    try {
      const today = getTodayWIB();
      const now = new Date().toISOString();
      const seq = data.transactions.filter((t) => t.txCode === 'OPX').length + 1;
      const wageCategory = data.masterItems.find(
        (m) =>
          m.kind === 'category' &&
          m.active &&
          (m.name.toLowerCase().includes('upah') || m.name.toLowerCase().includes('gaji'))
      );
      const defaultOwner = data.masterItems.find((m) => m.kind === 'owner' && m.active);
      const settledStatus = data.masterItems.find(
        (m) =>
          m.kind === 'paymentStatus' &&
          m.active &&
          (String(m.meta.stateGroup || '').toLowerCase() === 'settled' ||
            m.name.toLowerCase() === 'lunas')
      );
      const cashMethod = data.masterItems.find(
        (m) =>
          m.kind === 'paymentMethod' &&
          m.active &&
          (String(m.meta.channelType || '').toLowerCase().includes('tunai') ||
            m.name.toLowerCase() === 'cash')
      );

      const paketUnit = findUnitItem(data.units || [], 'STN-006', 'Paket');

      const tx: Transaction = {
        id: `trx-${Date.now().toString(36)}`,
        txNumber: generateTxNumber('OPX', seq, today),
        date: today,
        txCode: 'OPX',
        category: wageCategory?.name || 'Upah Pekerja',
        categoryId: wageCategory?.id || '',
        salesChannel: '',
        ownerName: defaultOwner?.name || 'Management',
        ownerId: defaultOwner?.id || '',
        investorId: '',
        workerId: summary.workerId,
        counterparty: summary.workerName,
        description: `Pelunasan upah pekerja ${summary.workerName} (${summary.wageScheme})`,
        productName: `Upah ${summary.wageScheme}`,
        quantity: 1,
        satuanId: paketUnit?.id || 'STN-006',
        unit: paketUnit?.symbol || resolveUnitSymbol(data.units || [], 'STN-006', 'Paket'),
        unitPrice: summary.remaining,
        total: summary.remaining,
        paidAmount: summary.remaining,
        paymentStatus: settledStatus?.name || 'Lunas',
        paymentStatusId: settledStatus?.id || '',
        paymentMethod: cashMethod?.name || 'Cash',
        paymentMethodId: cashMethod?.id || '',
        cycleId,
        notes: 'Dibayar otomatis dari modul Absen & Upah',
        invoiceNumber: '',
        createdBy: userUid,
        createdAt: now,
        updatedAt: now,
      };
      await onPayWageTransaction(tx);

      // Lock historical rateSnapshot on all previously unpaid attendance logs for this worker
      const unpaidLogs = data.attendanceLogs.filter(
        (a) => a.workerId === summary.workerId && !a.paid
      );
      for (const a of unpaidLogs) {
        await onSaveAttendance({ ...a, paid: true, updatedAt: now }, false);
      }
    } finally {
      setPayingWorkerId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Rekap Upah Per Pekerja */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E2E8E5] space-y-3">
          <h2 className="text-base font-bold text-[#111C15]">Rekap Pembayaran Upah per Pekerja</h2>
          <CompactFilterToolbar
            search={summarySearch}
            onSearchChange={setSummarySearch}
            searchPlaceholder="Cari nama pekerja atau skema upah..."
            sortOptions={WAGE_SUMMARY_COMPACT_SORT_OPTIONS}
            sortValue={summarySortPreset}
            defaultSortValue="workerName_asc"
            onSortChange={setSummarySortPreset}
            filters={[
              {
                key: 'status',
                label: 'Status Pembayaran',
                type: 'select',
                defaultValue: 'ALL',
                searchable: false,
                options: [
                  { value: 'ALL', label: 'Semua Status' },
                  { value: 'LUNAS', label: 'LUNAS' },
                  { value: 'SEBAGIAN', label: 'SEBAGIAN' },
                  { value: 'BELUM DIBAYAR', label: 'BELUM DIBAYAR' },
                ],
              },
              {
                key: 'scheme',
                label: 'Skema Upah',
                type: 'select',
                defaultValue: 'ALL',
                searchable: false,
                options: [
                  { value: 'ALL', label: 'Semua Skema' },
                  { value: 'Harian', label: 'Harian' },
                  { value: 'Per KG', label: 'Per KG' },
                ],
              },
            ]}
            values={{ status: summaryStatusFilter, scheme: summarySchemeFilter }}
            onApplyAll={({ values: next, dateFrom, dateTo }) => {
              setSummaryStatusFilter(next.status || 'ALL');
              setSummarySchemeFilter(next.scheme || 'ALL');
              setSummaryDateFrom(dateFrom);
              setSummaryDateTo(dateTo);
            }}
            onResetFilters={() => {
              setSummarySearch('');
              setSummaryStatusFilter('ALL');
              setSummarySchemeFilter('ALL');
              setSummaryDateFrom('');
              setSummaryDateTo('');
            }}
            showDateRange
            dateFrom={summaryDateFrom}
            dateTo={summaryDateTo}
            onDateRangeChange={({ dateFrom, dateTo }) => {
              setSummaryDateFrom(dateFrom);
              setSummaryDateTo(dateTo);
            }}
            resultCount={sortedSummaries.length}
            totalCount={summaries.length}
            countLabel="pekerja"
            rightSlot={
              <ExcelToolbarMenu
                allowImport={false}
                filteredCount={sortedSummaries.length}
                totalCount={summaries.length}
                onExportFiltered={() =>
                  exportDatasetToExcel(
                    'Rekap_Upah_Pekerja',
                    'Rekap_Upah',
                    sortedSummaries.map((s) => ({
                      Nama_Pekerja: s.workerName,
                      Skema_Upah: s.wageScheme,
                      Tarif_Standar: s.rate,
                      Total_Hari: s.totalDays,
                      Total_Panen_Kg: s.totalKg,
                      Total_Upah: s.totalEarned,
                      Sudah_Dibayar: s.totalPaid,
                      Sisa_Belum_Dibayar: s.remaining,
                      Status: s.status,
                    }))
                  )
                }
                onPrint={() => {
                  const grandEarned = sortedSummaries.reduce((acc, x) => acc + x.totalEarned, 0);
                  const grandPaid = sortedSummaries.reduce((acc, x) => acc + x.totalPaid, 0);
                  const grandRem = sortedSummaries.reduce((acc, x) => acc + x.remaining, 0);
                  openPrintPreview({
                    title: 'Laporan Rekap Pembayaran Upah Pekerja',
                    subtitle: 'Akumulasi upah harian & borongan panen pekerja kumbung',
                    periodLabel: summaryPeriodBadge
                      ? `${summaryPeriodBadge} · ${sortedSummaries.length} Pekerja`
                      : `${sortedSummaries.length} Pekerja Aktif`,
                    mode: 'table',
                    paperSize: 'A4',
                    orientation: 'landscape',
                    summaryCards: [
                      { label: 'Total Upah Terhitung', value: formatIDR(grandEarned) },
                      { label: 'Sudah Dibayarkan', value: formatIDR(grandPaid), emphasis: 'positive' },
                      {
                        label: 'Sisa Belum Dibayar',
                        value: formatIDR(grandRem),
                        emphasis: grandRem > 0 ? 'accent' : 'positive',
                      },
                    ],
                    columns: [
                      { key: 'name', label: 'Nama Pekerja' },
                      { key: 'scheme', label: 'Skema & Tarif' },
                      { key: 'vol', label: 'Total Hari / KG', align: 'right', numeric: true },
                      { key: 'earned', label: 'Total Upah', align: 'right', numeric: true },
                      { key: 'paid', label: 'Sudah Dibayar', align: 'right', numeric: true },
                      { key: 'rem', label: 'Sisa Tagihan', align: 'right', numeric: true },
                      { key: 'status', label: 'Status' },
                    ],
                    rows: sortedSummaries.map((s) => ({
                      name: s.workerName,
                      scheme: `${s.wageScheme} · ${formatIDR(s.rate)}`,
                      vol:
                        s.wageScheme === 'Harian'
                          ? `${formatNumber(s.totalDays, 1)} ${hariUnitSymbol}`
                          : `${formatNumber(s.totalKg, 1)} ${kgUnitSymbol}`,
                      earned: formatIDR(s.totalEarned),
                      paid: formatIDR(s.totalPaid),
                      rem: formatIDR(s.remaining),
                      status: s.status,
                    })),
                    totals: [
                      { label: 'Total Upah', value: formatIDR(grandEarned) },
                      { label: 'Sudah Dibayar', value: formatIDR(grandPaid), emphasis: 'positive' },
                      { label: 'Sisa Belum Dibayar', value: formatIDR(grandRem), emphasis: 'accent' },
                    ],
                  });
                }}
              />
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
              <tr>
                <th className="px-4 py-3">Nama Pekerja</th>
                <th className="px-4 py-3">Skema & Tarif</th>
                <th className="px-4 py-3 text-right">Total Hari / KG</th>
                <th className="px-4 py-3 text-right">Total Upah</th>
                <th className="px-4 py-3 text-right">Sudah Dibayar</th>
                <th className="px-4 py-3 text-right">Sisa Belum Dibayar</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi / Slip</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E5]">
              {sortedSummaries.map((s) => (
                <tr key={s.workerId} className="hover:bg-[#F9FBFA]">
                  <td className="px-4 py-3.5 font-semibold text-[#111C15]">{s.workerName}</td>
                  <td className="px-4 py-3.5 text-xs text-[#54675B]">
                    {s.wageScheme} · <span className="font-mono">{formatIDR(s.rate)}</span>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                    {s.wageScheme === 'Harian'
                      ? `${formatNumber(s.totalDays, 1)} ${hariUnitSymbol}`
                      : `${formatNumber(s.totalKg, 1)} ${kgUnitSymbol}`}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold">
                    {formatIDR(s.totalEarned)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#0B5D2A]">
                    {formatIDR(s.totalPaid)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold text-[#A86217]">
                    {formatIDR(s.remaining)}
                  </td>
                  <td className="px-4 py-3.5 text-xs font-bold">
                    <span
                      className={
                        s.status === 'LUNAS'
                          ? 'text-[#0B5D2A]'
                          : s.status === 'SEBAGIAN'
                            ? 'text-[#A86217]'
                            : 'text-red-600'
                      }
                    >
                      {s.status}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openWorkerWhatsAppSlip(s)}
                        title="Kirim Slip Upah via WhatsApp"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBE0D3] bg-[#EDF3EF] hover:bg-[#DFECE4] text-xs font-semibold text-[#0B5D2A] transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        WA
                      </button>
                      <button
                        type="button"
                        onClick={() => openWorkerWageSlip(s)}
                        title="Cetak Slip Upah Pekerja"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DCE5E0] bg-white hover:bg-[#F2F6F4] text-xs font-semibold text-[#3C5043] transition-colors"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#0B5D2A]" />
                        Slip
                      </button>
                      {canPay &&
                        (s.remaining > 0 ? (
                          <RippleButton
                            type="button"
                            disabled={payingWorkerId === s.workerId}
                            onClick={() => handleQuickPay(s)}
                            className="px-3 py-1.5 rounded-lg text-xs whitespace-nowrap"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            Bayar Lunas
                          </RippleButton>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-[#0B5D2A] pl-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Selesai
                          </span>
                        ))}
                    </div>
                  </td>
                </tr>
              ))}
              {sortedSummaries.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-4">
                    <FilterEmptyState
                      title="Tidak ada rekap pekerja ditemukan"
                      description="Tidak ada data rekap upah pekerja yang sesuai dengan filter aktif."
                      onReset={
                        summaries.length > 0
                          ? () => {
                              setSummarySearch('');
                              setSummaryStatusFilter('ALL');
                              setSummarySchemeFilter('ALL');
                              setSummaryDateFrom('');
                              setSummaryDateTo('');
                            }
                          : undefined
                      }
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Form Input Absensi + Riwayat */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-4 bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4"
        >
          <h2 className="text-base font-bold text-[#111C15]">Input Absensi Harian</h2>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Tanggal</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-[#E2E8E5] rounded-xl"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Siklus</label>
              <SearchableDropdown
                value={cycleId}
                onChange={setCycleId}
                searchPlaceholder="Cari siklus..."
                options={cycles.map((c) => ({
                  value: c.code,
                  label: c.code,
                  subtitle: c.name,
                }))}
              />
            </div>
          </div>

          <SearchableSelect
            label="Nama Pekerja"
            value={workerId}
            onChange={setWorkerId}
            options={workers.map((w) => ({
              value: w.id,
              label: w.name,
              sublabel: `${w.meta.wageScheme} · ${formatIDR(Number(w.meta.rate || 0))}`,
            }))}
          />

          <div className="p-3.5 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5] text-xs space-y-1">
            <div className="flex justify-between">
              <span className="text-[#627569]">Skema Upah (Master)</span>
              <span className="font-semibold text-[#111C15]">{wageScheme}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#627569]">Tarif Standar</span>
              <span className="font-mono font-semibold text-[#0B5D2A]">
                {formatIDR(rateSnapshot)}
              </span>
            </div>
          </div>

          {wageScheme === 'Harian' ? (
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Jumlah Hari Kerja
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                required
                placeholder={quantityPlaceholder}
                value={workDays}
                onChange={(e) => setWorkDays(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">
                Hasil Panen Pekerja ({kgUnitSymbol})
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                required
                placeholder={quantityPlaceholder}
                value={harvestKg}
                onChange={(e) => setHarvestKg(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#47584D] mb-1">Keterangan</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Tugas harian kumbung..."
              className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#E2E8E5]">
            <span className="text-xs text-[#627569]">Estimasi Upah</span>
            <span className="text-lg font-bold font-mono tabular-nums text-[#0B5D2A]">
              {formatIDR(calculatedWage)}
            </span>
          </div>

          <RippleButton
            type="submit"
            disabled={saving || !selectedWorker}
            className="w-full py-3 text-sm"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Menyimpan...' : 'Catat Absensi'}
          </RippleButton>
        </form>

        <div className="lg:col-span-8 bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-[#E2E8E5] space-y-3">
            <h2 className="text-base font-bold text-[#111C15]">Riwayat Absensi Harian</h2>
            <CompactFilterToolbar
              search={logSearch}
              onSearchChange={setLogSearch}
              searchPlaceholder="Cari pekerja, siklus, atau catatan absensi..."
              sortOptions={ATTENDANCE_LOG_COMPACT_SORT_OPTIONS}
              sortValue={logSortPreset}
              defaultSortValue="date_desc"
              onSortChange={setLogSortPreset}
              filters={[
                {
                  key: 'worker',
                  label: 'Pekerja',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchPlaceholder: 'Cari pekerja...',
                  options: [
                    { value: 'ALL', label: 'Semua Pekerja' },
                    ...workers.map((w) => ({ value: w.id, label: w.name })),
                  ],
                },
                {
                  key: 'cycle',
                  label: 'Siklus Produksi',
                  type: 'select',
                  defaultValue: 'ALL',
                  searchPlaceholder: 'Cari siklus...',
                  options: [
                    { value: 'ALL', label: 'Semua Siklus' },
                    ...cycles.map((c) => ({ value: c.code, label: c.name, badge: c.code })),
                  ],
                },
              ]}
              values={{ worker: logWorkerFilter, cycle: logCycleFilter }}
              onApplyAll={({ values: next, dateFrom, dateTo }) => {
                setLogWorkerFilter(next.worker || 'ALL');
                setLogCycleFilter(next.cycle || 'ALL');
                setLogDateFrom(dateFrom);
                setLogDateTo(dateTo);
              }}
              onResetFilters={() => {
                setLogSearch('');
                setLogWorkerFilter('ALL');
                setLogCycleFilter('ALL');
                setLogDateFrom('');
                setLogDateTo('');
              }}
              showDateRange
              dateFrom={logDateFrom}
              dateTo={logDateTo}
              onDateRangeChange={({ dateFrom, dateTo }) => {
                setLogDateFrom(dateFrom);
                setLogDateTo(dateTo);
              }}
              resultCount={sortedAttendanceLogs.length}
              totalCount={data.attendanceLogs.length}
              countLabel="absensi"
              rightSlot={
                <ExcelToolbarMenu
                  importSchema={attendanceImportSchema}
                  allowImport={role !== 'investor'}
                  filteredCount={sortedAttendanceLogs.length}
                  totalCount={data.attendanceLogs.length}
                  onExportFiltered={() =>
                    exportDatasetToExcel(
                      'Absensi_Harian',
                      'Riwayat_Absensi',
                      sortedAttendanceLogs.map((a) => ({
                        Tanggal: a.date,
                        Siklus: a.cycleId,
                        Pekerja: a.workerName,
                        Skema_Upah: a.wageScheme,
                        Tarif: a.rateSnapshot,
                        Hari_Kerja: a.workDays,
                        Panen_Kg: a.harvestKg,
                        Total_Upah: a.totalWage,
                        Status_Bayar: a.paid ? 'Sudah Dibayar' : 'Belum Dibayar',
                        Catatan: a.notes || '',
                      }))
                    )
                  }
                  onPrint={() => {
                    const totalWage = sortedAttendanceLogs.reduce((acc, a) => acc + a.totalWage, 0);
                    openPrintPreview({
                      title: 'Laporan Riwayat Absensi & Upah Harian',
                      subtitle: 'Daftar lengkap kehadiran dan hasil panen tenaga kerja',
                      periodLabel: logPeriodBadge
                        ? `${logPeriodBadge} · ${sortedAttendanceLogs.length} Catatan`
                        : `${sortedAttendanceLogs.length} Catatan Absensi`,
                      mode: 'table',
                      paperSize: 'A4',
                      orientation: 'landscape',
                      summaryCards: [
                        { label: 'Jumlah Catatan', value: `${sortedAttendanceLogs.length} Log` },
                        { label: 'Total Nilai Upah', value: formatIDR(totalWage), emphasis: 'positive' },
                      ],
                      columns: [
                        { key: 'date', label: 'Tanggal' },
                        { key: 'cycle', label: 'Siklus' },
                        { key: 'worker', label: 'Pekerja' },
                        { key: 'scheme', label: 'Skema' },
                        { key: 'vol', label: 'Volume', align: 'right', numeric: true },
                        { key: 'wage', label: 'Upah', align: 'right', numeric: true },
                        { key: 'notes', label: 'Catatan' },
                      ],
                      rows: sortedAttendanceLogs.map((a) => ({
                        date: formatDateID(a.date),
                        cycle: a.cycleId,
                        worker: a.workerName,
                        scheme: a.wageScheme,
                        vol:
                          a.wageScheme === 'Harian'
                            ? `${formatNumber(a.workDays, 1)} ${hariUnitSymbol}`
                            : `${formatNumber(a.harvestKg, 1)} ${kgUnitSymbol}`,
                        wage: formatIDR(a.totalWage),
                        notes: a.notes || '-',
                      })),
                      totals: [{ label: 'Total Akumulasi Upah', value: formatIDR(totalWage), emphasis: 'positive' }],
                    });
                  }}
                />
              }
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
                <tr>
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Pekerja</th>
                  <th className="px-4 py-3">Skema</th>
                  <th className="px-4 py-3 text-right">Volume</th>
                  <th className="px-4 py-3 text-right">Upah</th>
                  <th className="px-4 py-3">Catatan</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5]">
                {sortedAttendanceLogs.map((a) => (
                  <tr key={a.id} className="hover:bg-[#F9FBFA]">
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateID(a.date)}</td>
                    <td className="px-4 py-3 font-medium">{a.workerName}</td>
                    <td className="px-4 py-3 text-xs text-[#627569]">{a.wageScheme}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                      {a.wageScheme === 'Harian'
                        ? `${formatNumber(a.workDays, 1)} ${hariUnitSymbol}`
                        : `${formatNumber(a.harvestKg, 1)} ${kgUnitSymbol}`}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B5D2A]">
                      {formatIDR(a.totalWage)}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#54675B] max-w-xs truncate">
                      {a.notes || '-'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canPay ? (
                        <RowActionMenu
                          itemLabel={`Absensi ${a.workerName} (${formatDateID(a.date)})`}
                          canEdit={false}
                          canToggleActive={false}
                          onPrintDetail={() => openSingleAttendancePrint(a)}
                          printDetailLabel="Cetak Slip"
                          onDelete={() => onDeleteAttendance(a.id)}
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => openSingleAttendancePrint(a)}
                          title="Cetak Bukti Absensi"
                          className="p-1.5 rounded-lg text-[#54675B] hover:text-[#0B5D2A] hover:bg-[#F2F6F4] transition-colors"
                        >
                          <Printer className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {sortedAttendanceLogs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-4">
                      <FilterEmptyState
                        title="Tidak ada riwayat absensi ditemukan"
                        description={
                          logPeriodBadge
                            ? `Tidak ada catatan absensi pada rentang ${logPeriodBadge}.`
                            : 'Belum ada riwayat absensi yang cocok dengan filter aktif.'
                        }
                        onReset={
                          data.attendanceLogs.length > 0
                            ? () => {
                                setLogSearch('');
                                setLogWorkerFilter('ALL');
                                setLogCycleFilter('ALL');
                                setLogDateFrom('');
                                setLogDateTo('');
                              }
                            : undefined
                        }
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <WhatsAppPreviewModal
        payload={
          waPreview
            ? {
                title: 'Kirim Slip Upah Pekerja via WhatsApp',
                recipientName: waPreview.recipientName,
                phone: waPreview.phone,
                message: waPreview.message,
              }
            : null
        }
        onClose={() => setWaPreview(null)}
      />
    </div>
  );
}
