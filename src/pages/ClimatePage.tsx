import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import * as XLSX from 'xlsx';
import { AlertTriangle, CheckCircle2, Download, Plus, Upload } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ClimateLog, Role, WorkspaceData } from '../types';
import { motion } from 'framer-motion';
import { evaluateClimateLog } from '../utils/accounting';
import {
  formatDateID,
  formatNumber,
  getTodayWIB,
  parseLocalizedDecimal,
  preserveNumericPrecision,
} from '../utils/format';
import { RippleButton } from '../components/RippleButton';
import { RowActionMenu } from '../components/RowActionMenu';
import { SearchableDropdown } from '../components/SearchableDropdown';
import { notify } from '../components/ToastHost';
import { STAGGER_CONTAINER, STAGGER_ITEM } from '../utils/motion';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import {
  CompactFilterToolbar,
  type CompactSortOption,
} from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { compareDates, compareNumbers } from '../components/TableSortControl';
import { useDataSync } from '../context/DataSyncContext';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { createClimateImportSchema } from '../utils/excelModuleSchemas';
import { formatDateRangePeriodBadge, isWithinDateRange } from '../utils/dateFilterHelper';

const CLIMATE_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'avgTemp_desc', label: 'Suhu Rata-rata Tertinggi' },
  { value: 'avgRh_desc', label: 'Kelembapan (RH) Tertinggi' },
];

interface ClimatePageProps {
  data: WorkspaceData;
  role: Role;
  userUid: string;
  onSave: (log: ClimateLog, isNew: boolean) => Promise<void>;
  onBulkImport?: (logs: ClimateLog[]) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function ClimatePage({
  data,
  role,
  userUid,
  onSave,
  onBulkImport,
  onDelete,
}: ClimatePageProps) {
  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle' && m.active),
    [data.masterItems]
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(getTodayWIB());
  const [cycleId, setCycleId] = useState(cycles[0]?.code || 'SIKLUS-1');
  const [temp07, setTemp07] = useState('24.5');
  const [rh07, setRh07] = useState('87');
  const [temp12, setTemp12] = useState('28.0');
  const [rh12, setRh12] = useState('82');
  const [temp15, setTemp15] = useState('26.8');
  const [rh15, setRh15] = useState('85');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const canWrite = role === 'management' || role === 'pengelola';
  const canDelete = role === 'management';
  const { openPrintPreview } = useDataSync();

  const climateImportSchema = useMemo(
    () => createClimateImportSchema(data, userUid),
    [data, userUid]
  );

  const [climateSearch, setClimateSearch] = useState('');
  const [climateCycleFilter, setClimateCycleFilter] = useState('ALL');
  const [climateStatusFilter, setClimateStatusFilter] = useState('ALL');
  const [climateDateFrom, setClimateDateFrom] = useState('');
  const [climateDateTo, setClimateDateTo] = useState('');
  const [climateSortPreset, setClimateSortPreset] = useState('date_desc');

  const enriched = useMemo(() => {
    return [...data.climateLogs]
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((log) => ({
        log,
        eval: evaluateClimateLog(log, data.settings),
      }));
  }, [data.climateLogs, data.settings]);

  const filteredEnriched = useMemo(() => {
    const q = climateSearch.trim().toLowerCase();
    const list = enriched.filter(({ log, eval: ev }) => {
      if (climateCycleFilter !== 'ALL' && log.cycleId !== climateCycleFilter) return false;
      if (climateStatusFilter === 'IDEAL' && ev.isWarning) return false;
      if (climateStatusFilter === 'WARNING' && !ev.isWarning) return false;
      if (!isWithinDateRange(log.date, climateDateFrom, climateDateTo)) return false;
      if (q) {
        return (
          log.date.toLowerCase().includes(q) ||
          log.cycleId.toLowerCase().includes(q) ||
          (log.notes || '').toLowerCase().includes(q) ||
          ev.status.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (climateSortPreset) {
        case 'date_asc':
          return compareDates(a.log.date, b.log.date);
        case 'avgTemp_desc':
          return compareNumbers(b.eval.avgTemp, a.eval.avgTemp);
        case 'avgRh_desc':
          return compareNumbers(b.eval.avgRh, a.eval.avgRh);
        case 'date_desc':
        default:
          return compareDates(b.log.date, a.log.date);
      }
    });
  }, [
    enriched,
    climateSearch,
    climateCycleFilter,
    climateStatusFilter,
    climateDateFrom,
    climateDateTo,
    climateSortPreset,
  ]);

  const climatePeriodBadge = useMemo(
    () => formatDateRangePeriodBadge(climateDateFrom, climateDateTo),
    [climateDateFrom, climateDateTo]
  );

  const chartData = useMemo(
    () =>
      [...filteredEnriched]
        .sort((a, b) => compareDates(a.log.date, b.log.date))
        .map((item) => ({
          date: item.log.date.slice(5),
          avgTemp: Number(item.eval.avgTemp.toFixed(1)),
          avgRh: Number(item.eval.avgRh.toFixed(1)),
        })),
    [filteredEnriched]
  );

  const warningCount = useMemo(
    () => filteredEnriched.filter((e) => e.eval.isWarning).length,
    [filteredEnriched]
  );

  const handleDownloadTemplate = () => {
    const csv = [
      'date,temp07,rh07,temp12,rh12,temp15,rh15,notes',
      `${getTodayWIB()},24.6,88,28.1,82,26.8,85,Import data logger kumbung A`,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'template_sensor_thermohygrometer_famohub.csv';
    a.click();
    URL.revokeObjectURL(url);
    notify.info('Template CSV sensor berhasil diunduh.');
  };

  const handleCsvUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      const now = new Date().toISOString();
      const parsed: ClimateLog[] = [];

      rows.forEach((row, idx) => {
        const rawDate = String(
          row.date || row.Date || row.tanggal || row.Tanggal || ''
        ).trim();
        const isoDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
        if (!isoDate) return;
        const t07 = Number(row.temp07 ?? row.suhu07 ?? row.Temp07 ?? row.temp ?? 25);
        const r07 = Number(row.rh07 ?? row.RH07 ?? row.rh ?? 85);
        const t12 = Number(row.temp12 ?? row.suhu12 ?? row.Temp12 ?? t07);
        const r12 = Number(row.rh12 ?? row.RH12 ?? r07);
        const t15 = Number(row.temp15 ?? row.suhu15 ?? row.Temp15 ?? t07);
        const r15 = Number(row.rh15 ?? row.RH15 ?? r07);
        parsed.push({
          id: `clm-csv-${Date.now().toString(36)}-${idx}`,
          date: isoDate,
          cycleId,
          temp07: Number.isFinite(t07) ? t07 : 25,
          rh07: Number.isFinite(r07) ? r07 : 85,
          temp12: Number.isFinite(t12) ? t12 : 27,
          rh12: Number.isFinite(r12) ? r12 : 82,
          temp15: Number.isFinite(t15) ? t15 : 26,
          rh15: Number.isFinite(r15) ? r15 : 84,
          notes: String(row.notes || row.catatan || 'Import CSV Data Logger').slice(0, 300),
          createdBy: userUid,
          createdAt: now,
          updatedAt: now,
        });
      });

      if (parsed.length === 0) {
        notify.error('Tidak ada baris valid ditemukan. Pastikan kolom "date" berformat YYYY-MM-DD.');
        return;
      }

      if (onBulkImport) {
        await onBulkImport(parsed);
      } else {
        for (const log of parsed) {
          await onSave(log, true);
        }
      }
      notify.success(`${parsed.length} data pembacaan sensor berhasil diimpor!`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal membaca file CSV/Excel sensor.');
    } finally {
      setImporting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const existing = editingId ? data.climateLogs.find((c) => c.id === editingId) : null;
      const log: ClimateLog = {
        id: existing?.id || `clm-${Date.now().toString(36)}`,
        date,
        cycleId,
        temp07: preserveNumericPrecision(parseLocalizedDecimal(temp07, 0), 3),
        rh07: preserveNumericPrecision(parseLocalizedDecimal(rh07, 0), 3),
        temp12: preserveNumericPrecision(parseLocalizedDecimal(temp12, 0), 3),
        rh12: preserveNumericPrecision(parseLocalizedDecimal(rh12, 0), 3),
        temp15: preserveNumericPrecision(parseLocalizedDecimal(temp15, 0), 3),
        rh15: preserveNumericPrecision(parseLocalizedDecimal(rh15, 0), 3),
        notes: notes.trim().slice(0, 300),
        createdBy: existing?.createdBy || userUid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      await onSave(log, !existing);
      setEditingId(null);
      setNotes('');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (log: ClimateLog) => {
    setEditingId(log.id);
    setDate(log.date);
    setCycleId(log.cycleId);
    setTemp07(String(log.temp07));
    setRh07(String(log.rh07));
    setTemp12(String(log.temp12));
    setRh12(String(log.rh12));
    setTemp15(String(log.temp15));
    setRh15(String(log.rh15));
    setNotes(log.notes || '');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-medium text-[#54675B] bg-white border border-[#E2E8E5] rounded-xl px-3.5 py-2">
          Ambang Ideal: Suhu {data.settings.tempMin}–{data.settings.tempMax}°C · RH{' '}
          {data.settings.rhMin}–{data.settings.rhMax}%
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {warningCount > 0 && (
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A86217] mr-2">
              <AlertTriangle className="w-4 h-4" />
              {warningCount} catatan di luar ambang ideal
            </div>
          )}
          {canWrite && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                onChange={handleCsvUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-[#E2E8E5] hover:bg-[#F6F8F7] text-xs font-medium text-[#3C5043] transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Template CSV
              </button>
              <RippleButton
                type="button"
                variant="secondary"
                disabled={importing}
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 text-xs"
              >
                <Upload className="w-3.5 h-3.5 text-[#0B5D2A]" />
                {importing ? 'Mengimpor...' : 'Import CSV / Excel Sensor'}
              </RippleButton>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {canWrite && (
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4"
          >
            <h2 className="text-base font-bold text-[#111C15]">Input Pembacaan Harian (07 · 12 · 15)</h2>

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

            <div className="space-y-2.5">
              {[
                { label: 'Pagi (07.00 WIB)', t: temp07, setT: setTemp07, r: rh07, setR: setRh07 },
                { label: 'Siang (12.00 WIB)', t: temp12, setT: setTemp12, r: rh12, setR: setRh12 },
                { label: 'Sore (15.00 WIB)', t: temp15, setT: setTemp15, r: rh15, setR: setRh15 },
              ].map((slot) => (
                <div key={slot.label} className="grid grid-cols-12 items-center gap-2">
                  <span className="col-span-4 text-xs font-medium text-[#3C5043]">{slot.label}</span>
                  <div className="col-span-4">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      required
                      value={slot.t}
                      onChange={(e) => slot.setT(e.target.value)}
                      placeholder="°C"
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl"
                    />
                  </div>
                  <div className="col-span-4">
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      required
                      value={slot.r}
                      onChange={(e) => slot.setR(e.target.value)}
                      placeholder="% RH"
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl"
                    />
                  </div>
                </div>
              ))}
              <div className="grid grid-cols-12 text-[11px] text-[#6B7E72] px-1">
                <span className="col-span-4" />
                <span className="col-span-4">Suhu (°C)</span>
                <span className="col-span-4">Kelembapan (% RH)</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1">Tindakan / Catatan</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Tambah kabut lantai 10 menit, buka jendela atas"
                className="w-full px-3 py-2.5 text-sm border border-[#E2E8E5] rounded-xl"
              />
            </div>

            <div className="flex items-center gap-2">
              <RippleButton
                type="submit"
                disabled={saving}
                className="flex-1 py-3 text-sm"
              >
                <Plus className="w-4 h-4" />
                {saving
                  ? 'Menyimpan...'
                  : editingId
                    ? 'Perbarui Pembacaan Iklim'
                    : 'Simpan Pembacaan Iklim'}
              </RippleButton>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setNotes('');
                  }}
                  className="px-3 py-2.5 text-xs font-semibold text-[#54675B] hover:text-[#111C15]"
                >
                  Batal
                </button>
              )}
            </div>
          </form>
        )}

        <div className={`${canWrite ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white border border-[#E2E8E5] rounded-2xl p-5`}>
          <h2 className="text-base font-bold text-[#111C15] mb-1">Tren Rata-rata Suhu & Kelembapan</h2>
          <p className="text-xs text-[#627569] mb-4">
            Garis putus-putus menandai ambang batas atas suhu ({data.settings.tempMax}°C) & bawah RH (
            {data.settings.rhMin}%)
          </p>
          <div className="h-72 w-full">
            {chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-[#6B7E72]">
                {climatePeriodBadge
                  ? `Tidak ada data suhu & RH pada rentang ${climatePeriodBadge}.`
                  : 'Belum ada pembacaan suhu & kelembapan.'}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E5" />
                  <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                  <YAxis yAxisId="temp" domain={[18, 36]} tick={{ fontSize: 11 }} />
                  <YAxis yAxisId="rh" orientation="right" domain={[55, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <ReferenceLine yAxisId="temp" y={data.settings.tempMax} stroke="#DC2626" strokeDasharray="4 4" />
                  <ReferenceLine yAxisId="rh" y={data.settings.rhMin} stroke="#0B5D2A" strokeDasharray="4 4" />
                  <Line yAxisId="temp" type="monotone" dataKey="avgTemp" name="Rata-rata Suhu (°C)" stroke="#D98A36" strokeWidth={2.5} />
                  <Line yAxisId="rh" type="monotone" dataKey="avgRh" name="Rata-rata RH (%)" stroke="#0B5D2A" strokeWidth={2.5} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Climate Table */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E2E8E5] space-y-3">
          <div>
            <h2 className="text-sm font-bold text-[#111C15]">
              Riwayat Pembacaan Suhu &amp; Kelembapan (RH)
            </h2>
            <p className="text-xs text-[#627569] tabular-nums">
              {filteredEnriched.length} hari tercatat · {warningCount} di luar ambang ideal
            </p>
          </div>
          <CompactFilterToolbar
            search={climateSearch}
            onSearchChange={setClimateSearch}
            searchPlaceholder="Cari tanggal, siklus, status, atau catatan iklim..."
            sortOptions={CLIMATE_COMPACT_SORT_OPTIONS}
            sortValue={climateSortPreset}
            defaultSortValue="date_desc"
            onSortChange={setClimateSortPreset}
            filters={[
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
              {
                key: 'status',
                label: 'Status Ambang Ideal',
                type: 'select',
                defaultValue: 'ALL',
                searchable: false,
                options: [
                  { value: 'ALL', label: 'Semua Status' },
                  { value: 'IDEAL', label: 'Ideal' },
                  { value: 'WARNING', label: 'Di Luar Ambang (Peringatan)' },
                ],
              },
            ]}
            values={{ cycle: climateCycleFilter, status: climateStatusFilter }}
            onApplyAll={({ values: next, dateFrom, dateTo }) => {
              setClimateCycleFilter(next.cycle || 'ALL');
              setClimateStatusFilter(next.status || 'ALL');
              setClimateDateFrom(dateFrom);
              setClimateDateTo(dateTo);
            }}
            onResetFilters={() => {
              setClimateSearch('');
              setClimateCycleFilter('ALL');
              setClimateStatusFilter('ALL');
              setClimateDateFrom('');
              setClimateDateTo('');
            }}
            showDateRange
            dateFrom={climateDateFrom}
            dateTo={climateDateTo}
            onDateRangeChange={({ dateFrom, dateTo }) => {
              setClimateDateFrom(dateFrom);
              setClimateDateTo(dateTo);
            }}
            resultCount={filteredEnriched.length}
            totalCount={enriched.length}
            countLabel="log iklim"
            rightSlot={
              <ExcelToolbarMenu
                importSchema={climateImportSchema}
                allowImport={canWrite}
                filteredCount={filteredEnriched.length}
                totalCount={data.climateLogs.length}
                onExportFiltered={() =>
                  exportDatasetToExcel(
                    'Monitor_Suhu_RH',
                    'Suhu_RH',
                    filteredEnriched.map(({ log, eval: ev }) => ({
                      Tanggal: log.date,
                      Siklus: log.cycleId,
                      Suhu_07_C: log.temp07,
                      RH_07_Pct: log.rh07,
                      Suhu_12_C: log.temp12,
                      RH_12_Pct: log.rh12,
                      Suhu_15_C: log.temp15,
                      RH_15_Pct: log.rh15,
                      Rata_Rata_Suhu_C: Number(ev.avgTemp.toFixed(1)),
                      Rata_Rata_RH_Pct: Number(ev.avgRh.toFixed(1)),
                      Status: ev.status,
                      Catatan: log.notes || '',
                    }))
                  )
                }
                onPrint={() =>
                  openPrintPreview({
                    title: 'Laporan Monitor Suhu & Kelembapan Kumbung',
                    subtitle: `Ambang Ideal: ${data.settings.tempMin}–${data.settings.tempMax}°C · RH ${data.settings.rhMin}–${data.settings.rhMax}%`,
                    periodLabel: climatePeriodBadge
                      ? `${climatePeriodBadge} · ${filteredEnriched.length} Catatan Harian`
                      : `${filteredEnriched.length} Catatan Harian`,
                    mode: 'table',
                    paperSize: 'A4',
                    orientation: 'landscape',
                    summaryCards: [
                      { label: 'Total Hari Tercatat', value: `${filteredEnriched.length} Hari` },
                      {
                        label: 'Status Ideal',
                        value: `${filteredEnriched.filter((e) => !e.eval.isWarning).length} Hari`,
                        emphasis: 'positive',
                      },
                      {
                        label: 'Di Luar Ambang Ideal',
                        value: `${filteredEnriched.filter((e) => e.eval.isWarning).length} Hari`,
                        emphasis: warningCount > 0 ? 'negative' : 'normal',
                      },
                    ],
                    columns: [
                      { key: 'date', label: 'Tanggal' },
                      { key: 'cycle', label: 'Siklus' },
                      { key: 't07', label: '07.00 (°C / RH)', align: 'right', numeric: true },
                      { key: 't12', label: '12.00 (°C / RH)', align: 'right', numeric: true },
                      { key: 't15', label: '15.00 (°C / RH)', align: 'right', numeric: true },
                      { key: 'avg', label: 'Rata-rata', align: 'right', numeric: true },
                      { key: 'status', label: 'Status' },
                      { key: 'notes', label: 'Catatan' },
                    ],
                    rows: filteredEnriched.map(({ log, eval: ev }) => ({
                      date: formatDateID(log.date),
                      cycle: log.cycleId,
                      t07: `${formatNumber(log.temp07, 1)}° / ${formatNumber(log.rh07, 0)}%`,
                      t12: `${formatNumber(log.temp12, 1)}° / ${formatNumber(log.rh12, 0)}%`,
                      t15: `${formatNumber(log.temp15, 1)}° / ${formatNumber(log.rh15, 0)}%`,
                      avg: `${formatNumber(ev.avgTemp, 1)}°C · ${formatNumber(ev.avgRh, 1)}%`,
                      status: ev.status,
                      notes: log.notes || '-',
                    })),
                  })
                }
              />
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#54675B]">
              <tr>
                <th className="px-4 py-3.5">Tanggal</th>
                <th className="px-4 py-3.5 text-right">07.00 (°C / RH)</th>
                <th className="px-4 py-3.5 text-right">12.00 (°C / RH)</th>
                <th className="px-4 py-3.5 text-right">15.00 (°C / RH)</th>
                <th className="px-4 py-3.5 text-right">Rata-rata</th>
                <th className="px-4 py-3.5">Status Kumbung</th>
                <th className="px-4 py-3.5">Catatan</th>
                {canWrite && <th className="px-4 py-3.5 text-right">Aksi</th>}
              </tr>
            </thead>
            <motion.tbody
              variants={STAGGER_CONTAINER}
              initial="hidden"
              animate="visible"
              className="divide-y divide-[#E2E8E5]"
            >
              {filteredEnriched.map(({ log, eval: ev }) => (
                <motion.tr
                  key={log.id}
                  variants={STAGGER_ITEM}
                  className="hover:bg-[#F9FBFA] transition-colors"
                >
                  <td className="px-4 py-3 whitespace-nowrap font-medium">{formatDateID(log.date)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                    {formatNumber(log.temp07, 1)}° / {formatNumber(log.rh07, 0)}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                    {formatNumber(log.temp12, 1)}° / {formatNumber(log.rh12, 0)}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                    {formatNumber(log.temp15, 1)}° / {formatNumber(log.rh15, 0)}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                    {formatNumber(ev.avgTemp, 1)}°C · {formatNumber(ev.avgRh, 1)}%
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                        ev.isWarning ? 'text-[#A86217]' : 'text-[#0B5D2A]'
                      }`}
                    >
                      {ev.isWarning ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {ev.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#54675B] max-w-xs truncate">{log.notes || '-'}</td>
                  {canWrite && (
                    <td className="px-4 py-3 text-right">
                      <RowActionMenu
                        itemLabel={`Log Iklim ${formatDateID(log.date)} (${formatNumber(ev.avgTemp, 1)}°C)`}
                        canEdit={true}
                        canToggleActive={false}
                        canDelete={canDelete}
                        onEdit={() => startEdit(log)}
                        onDelete={canDelete ? () => onDelete(log.id) : undefined}
                      />
                    </td>
                  )}
                </motion.tr>
              ))}
              {filteredEnriched.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 8 : 7} className="px-4 py-4">
                    <FilterEmptyState
                      title="Tidak ada log suhu & kelembapan ditemukan"
                      description={
                        climatePeriodBadge
                          ? `Tidak ada log suhu & kelembapan pada rentang ${climatePeriodBadge}.`
                          : 'Belum ada data pembacaan suhu & kelembapan yang cocok dengan filter.'
                      }
                      onReset={
                        enriched.length > 0
                          ? () => {
                              setClimateSearch('');
                              setClimateCycleFilter('ALL');
                              setClimateStatusFilter('ALL');
                              setClimateDateFrom('');
                              setClimateDateTo('');
                            }
                          : undefined
                      }
                    />
                  </td>
                </tr>
              )}
            </motion.tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
