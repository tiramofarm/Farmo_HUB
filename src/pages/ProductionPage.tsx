import { useMemo, useState, type FormEvent } from 'react';
import { ArrowUpRight, Layers, Plus, Sprout, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ProductionLog, Role, WorkspaceData } from '../types';
import { computeProductionMonitor } from '../utils/accounting';
import {
  formatDateID,
  formatInteger,
  formatPercent,
  formatQty,
  getTodayWIB,
  parseLocalizedDecimal,
} from '../utils/format';
import { RippleButton } from '../components/RippleButton';
import { SearchableDropdown } from '../components/SearchableDropdown';
import { RowActionMenu } from '../components/RowActionMenu';
import { UniversalKpiModal, type UniversalKpiPayload } from '../components/UniversalKpiModal';
import {
  compareDates,
  compareNumbers,
} from '../components/TableSortControl';
import {
  CompactFilterToolbar,
  type CompactSortOption,
} from '../components/CompactFilterToolbar';
import { FilterEmptyState } from '../components/FilterDataPopover';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { useDataSync } from '../context/DataSyncContext';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { createProductionImportSchema } from '../utils/excelModuleSchemas';
import { formatDateRangePeriodBadge, isWithinDateRange } from '../utils/dateFilterHelper';

const PROD_COMPACT_SORT_OPTIONS: readonly CompactSortOption[] = [
  { value: 'date_desc', label: 'Tanggal Terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama' },
  { value: 'harvestKg_desc', label: 'Panen (KG) Tertinggi' },
  { value: 'soldKg_desc', label: 'Terjual (KG) Tertinggi' },
  { value: 'gramPerBaglog_desc', label: 'gr / Baglog Tertinggi' },
];

interface ProductionPageProps {
  data: WorkspaceData;
  role: Role;
  userUid: string;
  onSave: (log: ProductionLog, isNew: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function ProductionPage({ data, role, userUid, onSave, onDelete }: ProductionPageProps) {
  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle' && m.active),
    [data.masterItems]
  );
  const [selectedCycle, setSelectedCycle] = useState(cycles[0]?.code || 'SIKLUS-1');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [date, setDate] = useState(getTodayWIB());
  const [harvestKg, setHarvestKg] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [kpiModal, setKpiModal] = useState<UniversalKpiPayload | null>(null);

  const canWrite = role === 'management' || role === 'pengelola';
  const canDelete = role === 'management';
  const { openPrintPreview, quantityPlaceholder } = useDataSync();

  const productionImportSchema = useMemo(
    () => createProductionImportSchema(data, userUid),
    [data, userUid]
  );

  const activeCycleItem = cycles.find((c) => c.code === selectedCycle) || cycles[0];
  const baglogCount = Number(activeCycleItem?.meta.baglogCount || data.tenant.baglogCapacity || 10000);
  const targetGram = Number(activeCycleItem?.meta.targetGramPerBaglog || 420);

  const rows = useMemo(() => {
    const cycleLogs = data.productionLogs.filter((p) => p.cycleId === selectedCycle);
    const cycleTx = data.transactions.filter((t) => t.cycleId === selectedCycle);
    return computeProductionMonitor(cycleLogs, cycleTx, baglogCount);
  }, [data.productionLogs, data.transactions, selectedCycle, baglogCount]);

  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortPreset, setSortPreset] = useState('date_desc');

  const sortedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = rows.filter((r) => {
      if (!isWithinDateRange(r.date, dateFrom, dateTo)) return false;
      if (q) {
        return (
          r.date.toLowerCase().includes(q) ||
          r.cycleId.toLowerCase().includes(q) ||
          (r.notes || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (sortPreset) {
        case 'date_asc':
          return compareDates(a.date, b.date);
        case 'harvestKg_desc':
          return compareNumbers(b.harvestKg, a.harvestKg);
        case 'soldKg_desc':
          return compareNumbers(b.soldKg, a.soldKg);
        case 'gramPerBaglog_desc':
          return compareNumbers(b.gramPerBaglog, a.gramPerBaglog);
        case 'date_desc':
        default:
          return compareDates(b.date, a.date);
      }
    });
  }, [rows, search, dateFrom, dateTo, sortPreset]);

  const chartRows = useMemo(
    () => [...sortedRows].sort((a, b) => compareDates(a.date, b.date)),
    [sortedRows]
  );

  const datePeriodBadge = useMemo(
    () => formatDateRangePeriodBadge(dateFrom, dateTo),
    [dateFrom, dateTo]
  );

  const totalHarvest = useMemo(
    () => sortedRows.reduce((s, r) => s + r.harvestKg, 0),
    [sortedRows]
  );
  const totalSold = useMemo(
    () => sortedRows.reduce((s, r) => s + r.soldKg, 0),
    [sortedRows]
  );
  const totalFree = useMemo(
    () => sortedRows.reduce((s, r) => s + r.freeKg, 0),
    [sortedRows]
  );
  const latest = chartRows[chartRows.length - 1];
  const cumGramPerBaglog = latest?.cumulativeGramPerBaglog || 0;
  const progressPct = targetGram > 0 ? Math.min(100, (cumGramPerBaglog / targetGram) * 100) : 0;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const kg = parseLocalizedDecimal(harvestKg, -1);
    if (!date || !Number.isFinite(kg) || kg < 0) return;
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const existing = editingId ? data.productionLogs.find((p) => p.id === editingId) : null;
      const log: ProductionLog = {
        id: editingId || `prd-${Date.now().toString(36)}`,
        date,
        cycleId: selectedCycle,
        harvestKg: kg,
        notes: notes.trim().slice(0, 300),
        createdBy: existing?.createdBy || userUid,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      await onSave(log, !editingId);
      setEditingId(null);
      setHarvestKg('');
      setNotes('');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (log: ProductionLog) => {
    setEditingId(log.id);
    setDate(log.date);
    setSelectedCycle(log.cycleId);
    setHarvestKg(String(log.harvestKg));
    setNotes(log.notes);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-end">
        <SearchableDropdown
          size="sm"
          className="w-64"
          options={cycles.map((c) => ({
            value: c.code,
            label: c.name,
            subtitle: `${formatInteger(Number(c.meta.baglogCount || 0))} baglog`,
            badge: c.code,
          }))}
          value={selectedCycle}
          onChange={setSelectedCycle}
          placeholder="Pilih Siklus Produksi"
          searchPlaceholder="Cari siklus..."
        />
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() =>
            setKpiModal({
              title: 'Total Panen Siklus',
              icon: Sprout,
              periodBadge: datePeriodBadge
                ? `${activeCycleItem?.name || selectedCycle} · ${datePeriodBadge}`
                : activeCycleItem?.name || selectedCycle,
              heroValue: `${formatQty(totalHarvest)} KG`,
              heroTone: 'green',
              statusLine: `Terjual ${formatQty(totalSold)} KG · Gratis ${formatQty(totalFree)} KG`,
              breakdown: [
                { label: 'Terjual Aktual', sign: '+', value: `${formatQty(totalSold)} KG`, tone: 'green' },
                { label: 'Gratis / Sampel', sign: '+', value: `${formatQty(totalFree)} KG` },
                { label: 'Stok Kumulatif Sisa', sign: '+', value: `${formatQty(latest?.cumulativeStockKg || 0)} KG` },
                { label: 'Total Panen Siklus', sign: '=', value: `${formatQty(totalHarvest)} KG`, emphasis: true, tone: 'green' },
              ],
              records: sortedRows.map((r) => ({
                id: r.id,
                date: formatDateID(r.date),
                code: r.cycleId,
                description: r.notes || 'Panen harian',
                nominal: `${formatQty(r.harvestKg)} KG`,
                nominalTone: 'green',
                rawAmount: r.harvestKg,
              })),
              exportFileName: `FamoHUB_Panen_${selectedCycle}`,
            })
          }
          className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption text-[#54675B]">Total Panen Siklus</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="type-kpi-value text-[#0B5D2A] mt-1">
            {formatQty(totalHarvest)} KG
          </div>
          <div className="type-caption text-[#6B7E72] mt-1">
            Terjual {formatQty(totalSold)} KG · Gratis {formatQty(totalFree)} KG
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setKpiModal({
              title: 'Stok Kumulatif Siklus',
              icon: Layers,
              periodBadge: datePeriodBadge
                ? `${activeCycleItem?.name || selectedCycle} · ${datePeriodBadge}`
                : activeCycleItem?.name || selectedCycle,
              heroValue: `${formatQty(latest?.cumulativeStockKg || 0)} KG`,
              heroTone: 'neutral',
              statusLine: 'Selisih antara total panen, penjualan, dan sampel gratis',
              breakdown: [
                { label: 'Total Panen Siklus', sign: '+', value: `${formatQty(totalHarvest)} KG`, tone: 'green' },
                { label: 'Total Terjual', sign: '−', value: `${formatQty(totalSold)} KG` },
                { label: 'Total Gratis / Sampel', sign: '−', value: `${formatQty(totalFree)} KG` },
                { label: 'Stok Kumulatif', sign: '=', value: `${formatQty(latest?.cumulativeStockKg || 0)} KG`, emphasis: true },
              ],
              records: sortedRows.map((r) => ({
                id: r.id,
                date: formatDateID(r.date),
                code: r.cycleId,
                description: `Panen ${formatQty(r.harvestKg)} KG · Terjual ${formatQty(r.soldKg)} KG`,
                nominal: `${formatQty(r.cumulativeStockKg)} KG`,
                rawAmount: r.cumulativeStockKg,
              })),
              exportFileName: `FamoHUB_Stok_${selectedCycle}`,
            })
          }
          className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption text-[#54675B]">Stok Kumulatif</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="type-kpi-value text-[#111C15] mt-1">
            {formatQty(latest?.cumulativeStockKg || 0)} KG
          </div>
          <div className="type-caption text-[#6B7E72] mt-1">Selisih panen - terjual - gratis</div>
        </button>

        <button
          type="button"
          onClick={() =>
            setKpiModal({
              title: 'Panen Kumulatif per Baglog',
              icon: TrendingUp,
              periodBadge: datePeriodBadge
                ? `${activeCycleItem?.name || selectedCycle} · ${datePeriodBadge}`
                : activeCycleItem?.name || selectedCycle,
              heroValue: `${formatQty(cumGramPerBaglog)} gr`,
              heroTone: 'amber',
              statusLine: `Target ${formatInteger(targetGram)} gr (${formatPercent(progressPct)} tercapai)`,
              breakdown: [
                { label: 'Total Panen (Gram)', sign: '+', value: `${formatInteger(Math.round(totalHarvest * 1000))} gr` },
                { label: 'Kapasitas Baglog Siklus', sign: '', value: `÷ ${formatInteger(baglogCount)} baglog` },
                { label: 'Rata-rata Kumulatif / Baglog', sign: '=', value: `${formatQty(cumGramPerBaglog)} gr`, emphasis: true, tone: 'amber' },
              ],
              records: sortedRows.map((r) => ({
                id: r.id,
                date: formatDateID(r.date),
                code: r.cycleId,
                description: `Panen harian ${formatQty(r.harvestKg)} KG`,
                nominal: `${formatQty(r.gramPerBaglog)} gr/bgl`,
                nominalTone: 'amber',
                rawAmount: r.gramPerBaglog,
              })),
              exportFileName: `FamoHUB_Gram_Per_Baglog_${selectedCycle}`,
            })
          }
          className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption text-[#54675B]">Panen Kumulatif / Baglog</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="type-kpi-value text-[#D98A36] mt-1">
            {formatQty(cumGramPerBaglog)} gr
          </div>
          <div className="type-caption text-[#6B7E72] mt-1">
            Target {formatInteger(targetGram)} gr ({formatPercent(progressPct)})
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setKpiModal({
              title: 'Kapasitas Siklus Aktif',
              icon: Layers,
              periodBadge: activeCycleItem?.name || selectedCycle,
              heroValue: `${formatInteger(baglogCount)} Baglog`,
              heroTone: 'neutral',
              statusLine: 'Total baglog produktif terdaftar pada siklus terpilih',
              breakdown: [
                { label: 'Baglog Terdaftar', sign: '+', value: `${formatInteger(baglogCount)} baglog` },
                { label: 'Target Panen / Baglog', sign: '', value: `${formatInteger(targetGram)} gr` },
                { label: 'Potensi Total Panen Siklus', sign: '=', value: `${formatQty((baglogCount * targetGram) / 1000)} KG`, emphasis: true, tone: 'green' },
              ],
              records: cycles.map((c) => ({
                id: c.id,
                date: String(c.meta.startDate || '-'),
                code: c.code,
                description: c.name,
                nominal: `${formatInteger(Number(c.meta.baglogCount || 0))} baglog`,
                rawAmount: Number(c.meta.baglogCount || 0),
              })),
              exportFileName: `FamoHUB_Kapasitas_${selectedCycle}`,
            })
          }
          className="group text-left bg-white border border-[#E2E8E5] hover:border-[#0B5D2A]/45 rounded-2xl p-4 transition-all hover:-translate-y-0.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="type-caption text-[#54675B]">Kapasitas Siklus Aktif</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#0B5D2A] opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="type-kpi-value text-[#111C15] mt-1">
            {formatInteger(baglogCount)}
          </div>
          <div className="type-caption text-[#6B7E72] mt-1">Baglog produktif terdaftar</div>
        </button>
      </div>

      {/* Input Form + Trend Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {canWrite && (
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-4 bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#111C15]">
                {editingId ? 'Edit Log Panen' : 'Input Panen Harian'}
              </h2>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setHarvestKg('');
                    setNotes('');
                  }}
                  className="text-xs text-[#627569] hover:text-[#111C15]"
                >
                  Batal Edit
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1.5">Tanggal Panen</label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1.5">
                Hasil Panen Aktual (KG)
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                required
                value={harvestKg}
                onChange={(e) => setHarvestKg(e.target.value)}
                placeholder={quantityPlaceholder}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-[#E2E8E5] rounded-xl focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#47584D] mb-1.5">Keterangan</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Kualitas tudung, gelombang panen, kondisi lajur..."
                className="w-full px-3.5 py-2.5 text-sm border border-[#E2E8E5] rounded-xl focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <RippleButton
              type="submit"
              disabled={saving}
              className="w-full py-3 text-sm"
            >
              <Plus className="w-4 h-4" />
              {saving ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Simpan Panen Harian'}
            </RippleButton>
          </form>
        )}

        <div className={`${canWrite ? 'lg:col-span-8' : 'lg:col-span-12'} bg-white border border-[#E2E8E5] rounded-2xl p-5`}>
          <h2 className="text-base font-bold text-[#111C15] mb-1">
            Kurva Kumulatif Gram per Baglog
          </h2>
          <p className="text-xs text-[#627569] mb-4">
            Akumulasi produktivitas siklus {selectedCycle} terhadap target {targetGram} gr/baglog
          </p>
          <div className="h-64 w-full">
            {chartRows.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-[#6B7E72]">
                {datePeriodBadge
                  ? `Tidak ada catatan panen pada rentang ${datePeriodBadge}.`
                  : 'Belum ada catatan panen pada siklus ini.'}
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartRows}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E5" />
                  <XAxis dataKey="date" tickFormatter={(d) => String(d).slice(5)} tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}g`} />
                  <Tooltip
                    formatter={(val, name) => [
                      name === 'Kumulatif (gr/bgl)'
                        ? `${formatQty(Number(val))} gr/baglog`
                        : `${formatQty(Number(val))} KG`,
                      String(name),
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="cumulativeGramPerBaglog"
                    name="Kumulatif (gr/bgl)"
                    stroke="#0B5D2A"
                    fill="#0B5D2A"
                    fillOpacity={0.14}
                    strokeWidth={2.5}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-[#E2E8E5] space-y-3">
          <div>
            <h2 className="text-sm font-bold text-[#111C15]">
              Log Monitor Produksi Harian ({selectedCycle})
            </h2>
            <p className="text-xs text-[#627569] tabular-nums">
              {sortedRows.length} catatan panen tercatat
            </p>
          </div>
          <CompactFilterToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Cari tanggal atau keterangan panen..."
            sortOptions={PROD_COMPACT_SORT_OPTIONS}
            sortValue={sortPreset}
            defaultSortValue="date_desc"
            onSortChange={setSortPreset}
            filters={[
              {
                key: 'cycle',
                label: 'Siklus Produksi',
                type: 'select',
                defaultValue: cycles[0]?.code || 'SIKLUS-1',
                searchPlaceholder: 'Cari siklus...',
                span: 2,
                options: cycles.map((c) => ({
                  value: c.code,
                  label: c.name,
                  subtitle: `${formatInteger(Number(c.meta.baglogCount || 0))} baglog`,
                  badge: c.code,
                })),
              },
            ]}
            values={{ cycle: selectedCycle }}
            onApplyAll={({ values: next, dateFrom: df, dateTo: dt }) => {
              if (next.cycle) setSelectedCycle(next.cycle);
              setDateFrom(df);
              setDateTo(dt);
            }}
            onResetFilters={() => {
              setSearch('');
              setSelectedCycle(cycles[0]?.code || 'SIKLUS-1');
              setDateFrom('');
              setDateTo('');
            }}
            showDateRange
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDateRangeChange={({ dateFrom: df, dateTo: dt }) => {
              setDateFrom(df);
              setDateTo(dt);
            }}
            resultCount={sortedRows.length}
            totalCount={rows.length}
            countLabel="catatan panen"
            rightSlot={
              <ExcelToolbarMenu
                importSchema={productionImportSchema}
                allowImport={canWrite}
                filteredCount={sortedRows.length}
                totalCount={data.productionLogs.length}
                onExportFiltered={() =>
                  exportDatasetToExcel(
                    `Produksi_${selectedCycle}`,
                    'Monitor_Produksi',
                    sortedRows.map((r) => ({
                      Tanggal: r.date,
                      Siklus: r.cycleId,
                      Panen_Kg: r.harvestKg,
                      Terjual_Kg: r.soldKg,
                      Gratis_Kg: r.freeKg,
                      Stok_Kumulatif_Kg: r.cumulativeStockKg,
                      Gram_Per_Baglog: Number(r.gramPerBaglog.toFixed(2)),
                      Kumulatif_Gram_Per_Baglog: Number(r.cumulativeGramPerBaglog.toFixed(2)),
                      Keterangan: r.notes || '',
                    }))
                  )
                }
                onExportAll={() =>
                  exportDatasetToExcel(
                    'Produksi_Semua_Siklus',
                    'Semua_Panen',
                    data.productionLogs.map((p) => ({
                      Tanggal: p.date,
                      Siklus: p.cycleId,
                      Total_Panen_Kg: p.harvestKg,
                      Grade_A_Kg: p.gradeAKg || 0,
                      Grade_B_Kg: p.gradeBKg || 0,
                      Grade_BS_Kg: p.gradeBsKg || 0,
                      Susut_Kg: p.shrinkageKg || 0,
                      Keterangan: p.notes || '',
                    }))
                  )
                }
                onPrint={() =>
                  openPrintPreview({
                    title: 'Laporan Monitor Produksi Harian',
                    subtitle: `Siklus ${activeCycleItem?.name || selectedCycle} · Kapasitas ${formatInteger(baglogCount)} Baglog`,
                    periodLabel: datePeriodBadge
                      ? `Siklus: ${selectedCycle} · ${datePeriodBadge}`
                      : `Siklus: ${selectedCycle}`,
                    mode: 'table',
                    paperSize: 'A4',
                    orientation: 'landscape',
                    summaryCards: [
                      { label: 'Total Panen Siklus', value: `${formatQty(totalHarvest)} KG`, emphasis: 'positive' },
                      { label: 'Terjual Aktual', value: `${formatQty(totalSold)} KG` },
                      { label: 'Kumulatif / Baglog', value: `${formatQty(cumGramPerBaglog)} gr`, emphasis: 'accent' },
                      { label: 'Capaian Target', value: `${formatPercent(progressPct)} (Target ${targetGram} gr)` },
                    ],
                    columns: [
                      { key: 'date', label: 'Tanggal' },
                      { key: 'harvest', label: 'Panen (KG)', align: 'right', numeric: true },
                      { key: 'sold', label: 'Terjual (KG)', align: 'right', numeric: true },
                      { key: 'free', label: 'Gratis (KG)', align: 'right', numeric: true },
                      { key: 'stock', label: 'Stok Kumulatif', align: 'right', numeric: true },
                      { key: 'gpb', label: 'gr/Baglog', align: 'right', numeric: true },
                      { key: 'cumGpb', label: 'Kumulatif gr/bgl', align: 'right', numeric: true },
                      { key: 'notes', label: 'Keterangan' },
                    ],
                    rows: sortedRows.map((r) => ({
                      date: formatDateID(r.date),
                      harvest: formatQty(r.harvestKg),
                      sold: formatQty(r.soldKg),
                      free: formatQty(r.freeKg),
                      stock: `${formatQty(r.cumulativeStockKg)} KG`,
                      gpb: formatQty(r.gramPerBaglog),
                      cumGpb: formatQty(r.cumulativeGramPerBaglog),
                      notes: r.notes || '-',
                    })),
                    totals: [
                      { label: 'Total Panen Siklus', value: `${formatQty(totalHarvest)} KG`, emphasis: 'positive' },
                      { label: 'Total Terjual', value: `${formatQty(totalSold)} KG` },
                    ],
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
                <th className="px-4 py-3.5 text-right">Panen (KG)</th>
                <th className="px-4 py-3.5 text-right">Terjual (KG)</th>
                <th className="px-4 py-3.5 text-right">Gratis (KG)</th>
                <th className="px-4 py-3.5 text-right">Stok Kumulatif</th>
                <th className="px-4 py-3.5 text-right">gr / Baglog</th>
                <th className="px-4 py-3.5 text-right">Kumulatif gr/bgl</th>
                <th className="px-4 py-3.5">Keterangan</th>
                {canWrite && <th className="px-4 py-3.5 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8E5]">
              {sortedRows.map((r) => (
                <tr key={r.id} className="hover:bg-[#F9FBFA]">
                  <td className="px-4 py-3 whitespace-nowrap font-medium">{formatDateID(r.date)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B5D2A]">
                    {formatQty(r.harvestKg)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{formatQty(r.soldKg)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-[#627569]">
                    {formatQty(r.freeKg)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                    {formatQty(r.cumulativeStockKg)} KG
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">
                    {formatQty(r.gramPerBaglog)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#D98A36]">
                    {formatQty(r.cumulativeGramPerBaglog)}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#54675B] max-w-xs truncate">{r.notes || '-'}</td>
                  {canWrite && (
                    <td className="px-4 py-3 text-right">
                      <RowActionMenu
                        itemLabel={`Panen ${formatDateID(r.date)} (${formatQty(r.harvestKg)} KG)`}
                        isActive={true}
                        canEdit={true}
                        canToggleActive={false}
                        canDelete={canDelete}
                        onEdit={() => startEdit(r)}
                        onDelete={canDelete ? () => onDelete(r.id) : undefined}
                      />
                    </td>
                  )}
                </tr>
              ))}
              {sortedRows.length === 0 && (
                <tr>
                  <td colSpan={canWrite ? 9 : 8} className="px-4 py-4">
                    <FilterEmptyState
                      title="Tidak ada catatan panen ditemukan"
                      description={
                        datePeriodBadge
                          ? `Tidak ada catatan panen pada rentang ${datePeriodBadge}.`
                          : 'Belum ada catatan panen pada siklus atau filter aktif.'
                      }
                      onReset={
                        search || dateFrom || dateTo
                          ? () => {
                              setSearch('');
                              setDateFrom('');
                              setDateTo('');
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

      <UniversalKpiModal payload={kpiModal} onClose={() => setKpiModal(null)} />
    </div>
  );
}
