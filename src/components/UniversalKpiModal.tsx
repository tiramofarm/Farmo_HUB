import { useEffect, useMemo, useState, type ComponentType } from 'react';
import * as XLSX from 'xlsx';
import {
  ArrowRight,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Minus,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Modal } from './Modal';
import { RippleButton } from './RippleButton';
import { notify } from './ToastHost';

export interface KpiBreakdownLine {
  label: string;
  sign: '+' | '−' | '=' | '';
  value: string;
  emphasis?: boolean;
  tone?: 'green' | 'amber' | 'red' | 'neutral';
}

export interface KpiSourceRow {
  id: string;
  date: string;
  code: string;
  description: string;
  nominal: string;
  nominalTone?: 'green' | 'amber' | 'red' | 'neutral';
  rawAmount: number;
  details?: Array<{ label: string; value: string }>;
}

export interface UniversalKpiPayload {
  title: string;
  icon: ComponentType<{ className?: string }>;
  periodBadge: string;
  heroValue: string;
  heroTone?: 'green' | 'amber' | 'red' | 'neutral';
  statusLine: string;
  deltaPct?: number | null;
  deltaLabel?: string;
  /** True when lower value is better (e.g. OPEX, Utang, Kontaminasi) */
  inverseTrend?: boolean;
  breakdown: KpiBreakdownLine[];
  records: KpiSourceRow[];
  relatedRoute?: string;
  relatedLabel?: string;
  exportFileName: string;
}

interface UniversalKpiModalProps {
  payload: UniversalKpiPayload | null;
  onClose: () => void;
  onNavigateRoute?: (route: string) => void;
}

export function UniversalKpiModal({
  payload,
  onClose,
  onNavigateRoute,
}: UniversalKpiModalProps) {
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    setSearch('');
    setExpandedId(null);
  }, [payload]);

  const filteredRecords = useMemo(() => {
    if (!payload) return [];
    const q = search.trim().toLowerCase();
    if (!q) return payload.records;
    return payload.records.filter(
      (r) =>
        r.code.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.date.toLowerCase().includes(q) ||
        r.nominal.toLowerCase().includes(q)
    );
  }, [payload, search]);

  const handleExportExcel = () => {
    if (!payload) return;
    const summarySheet = [
      { Bagian: 'KPI', Nilai: payload.title },
      { Bagian: 'Periode Filter', Nilai: payload.periodBadge },
      { Bagian: 'Nilai Utama', Nilai: payload.heroValue },
      { Bagian: 'Status', Nilai: payload.statusLine },
      { Bagian: '', Nilai: '' },
      ...payload.breakdown.map((b) => ({
        Bagian: `${b.sign ? `${b.sign} ` : ''}${b.label}`,
        Nilai: b.value,
      })),
    ];

    const recordsSheet = payload.records.map((r) => ({
      Tanggal: r.date,
      'Kode / ID': r.code,
      'Deskripsi / Catatan': r.description,
      Nominal: r.nominal,
      'Nilai Numerik': r.rawAmount,
    }));

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summarySheet), 'Ringkasan KPI');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        recordsSheet.length > 0 ? recordsSheet : [{ Info: 'Tidak ada catatan sumber pada periode ini' }]
      ),
      'Rincian Sumber'
    );
    XLSX.writeFile(wb, `${payload.exportFileName}.xlsx`);
    notify.success(`Export Excel "${payload.title}" selesai.`);
  };

  const handleExportCsv = () => {
    if (!payload) return;
    const rows = [
      ['Tanggal', 'Kode/ID', 'Deskripsi', 'Nominal', 'Nilai Numerik'],
      ...payload.records.map((r) => [
        r.date,
        r.code,
        `"${r.description.replace(/"/g, '""')}"`,
        `"${r.nominal}"`,
        String(r.rawAmount),
      ]),
    ];
    const csv = rows.map((r) => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${payload.exportFileName}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    notify.success(`Export CSV "${payload.title}" selesai.`);
  };

  const Icon = payload?.icon;

  const deltaStyle = useMemo(() => {
    if (!payload || payload.deltaPct === null || payload.deltaPct === undefined) {
      return {
        text: payload?.deltaLabel || 'Data periode aktif',
        className: 'text-[#627569] bg-white border border-[#DCE5E0]',
        kind: 'flat' as const,
      };
    }
    const val = payload.deltaPct;
    const sign = val > 0 ? '+' : '';
    const formatted = `${sign}${val.toFixed(1).replace('.', ',')}% vs periode lalu`;
    if (Math.abs(val) < 0.05) {
      return {
        text: '0,0% vs periode lalu',
        className: 'text-[#54675B] bg-white border border-[#DCE5E0]',
        kind: 'flat' as const,
      };
    }
    const isGood = payload.inverseTrend ? val < 0 : val > 0;
    return {
      text: formatted,
      className: isGood
        ? 'text-[#0B5D2A] bg-[#0B5D2A]/10 border border-[#0B5D2A]/20'
        : 'text-[#C23B22] bg-[#C23B22]/10 border border-[#C23B22]/20',
      kind: val > 0 ? ('up' as const) : ('down' as const),
    };
  }, [payload]);

  const heroColorClass =
    payload?.heroTone === 'green'
      ? 'text-[#0B5D2A]'
      : payload?.heroTone === 'amber'
        ? 'text-[#A86217]'
        : payload?.heroTone === 'red'
          ? 'text-[#C23B22]'
          : 'text-[#111C15]';

  return (
    <Modal
      open={payload !== null}
      onClose={onClose}
      title={payload?.title || ''}
      headerIcon={Icon ? <Icon className="w-5 h-5" /> : undefined}
      headerBadge={payload?.periodBadge}
      maxWidthClass="max-w-3xl"
      footer={
        payload ? (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <RippleButton
                type="button"
                variant="secondary"
                onClick={handleExportExcel}
                className="px-3.5 py-2 text-xs"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Excel
              </RippleButton>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#3C5043] bg-white border border-[#DCE5E0] hover:bg-[#F6F8F7] rounded-xl transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
              {payload.relatedRoute && onNavigateRoute && (
                <RippleButton
                  type="button"
                  variant="primary"
                  onClick={() => {
                    const target = payload.relatedRoute!;
                    onClose();
                    onNavigateRoute(target);
                  }}
                  className="px-3.5 py-2 text-xs"
                >
                  <span>{payload.relatedLabel || 'Lihat di Menu Terkait'}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </RippleButton>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] bg-[#F6F8F7] hover:bg-[#EDF3EF] transition-colors"
            >
              Tutup
            </button>
          </div>
        ) : undefined
      }
    >
      {payload && (
        <div className="space-y-5">
          {/* 2. Ringkasan Nilai Utama (Hero Metric Box) */}
          <div className="bg-[#EDF3EF]/75 border border-[#DCE5E0] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="type-micro-label text-[#54675B]">Nilai Utama Periode Aktif</div>
              <div className={`type-hero-metric mt-1 ${heroColorClass}`}>
                {payload.heroValue}
              </div>
              <p className="type-caption text-[#47584D] mt-1.5">{payload.statusLine}</p>
            </div>
            <div className="shrink-0 flex flex-col items-start sm:items-end gap-1.5">
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl type-caption font-semibold tabular-nums ${deltaStyle.className}`}
              >
                {deltaStyle.kind === 'up' && <TrendingUp className="w-3.5 h-3.5" />}
                {deltaStyle.kind === 'down' && <TrendingDown className="w-3.5 h-3.5" />}
                {deltaStyle.kind === 'flat' && <Minus className="w-3.5 h-3.5" />}
                <span>{deltaStyle.text}</span>
              </span>
              <span className="type-micro-label text-[#627569] tabular-nums">
                {payload.records.length} catatan sumber
              </span>
            </div>
          </div>

          {/* 3. Rincian Komponen Perhitungan */}
          <div className="border border-[#E2E8E5] rounded-2xl overflow-hidden bg-white">
            <div className="px-4 py-3 bg-[#F6F8F7] border-b border-[#E2E8E5]">
              <h3 className="type-micro-label text-[#3C5043]">
                Rincian Komponen Perhitungan
              </h3>
            </div>
            <div className="divide-y divide-[#EDF3EF]">
              {payload.breakdown.map((row, idx) => {
                const valueColor =
                  row.tone === 'green'
                    ? 'text-[#0B5D2A]'
                    : row.tone === 'amber'
                      ? 'text-[#A86217]'
                      : row.tone === 'red'
                        ? 'text-[#C23B22]'
                        : 'text-[#111C15]';
                return (
                  <div
                    key={`${row.label}-${idx}`}
                    className={`px-4 py-2.5 flex items-center justify-between gap-4 ${
                      row.emphasis ? 'bg-[#F6F8F7]/80 font-bold' : 'type-table-label'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-5 h-5 rounded-md inline-flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                          row.sign === '+'
                            ? 'bg-[#0B5D2A]/10 text-[#0B5D2A]'
                            : row.sign === '−'
                              ? 'bg-[#C23B22]/10 text-[#C23B22]'
                              : row.sign === '='
                                ? 'bg-[#0B3D2C] text-white'
                                : 'bg-[#EDF3EF] text-[#54675B]'
                        }`}
                      >
                        {row.sign || '•'}
                      </span>
                      <span className="text-[#23342A] truncate">{row.label}</span>
                    </div>
                    <span className={`font-mono tabular-nums shrink-0 ${valueColor}`}>
                      {row.value}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 4. Rincian Catatan & Transaksi Sumber */}
          <div className="border border-[#E2E8E5] rounded-2xl overflow-hidden bg-white">
            <div className="px-4 py-3 bg-[#F6F8F7] border-b border-[#E2E8E5] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h3 className="type-micro-label text-[#3C5043]">
                Rincian Catatan &amp; Transaksi Sumber ({filteredRecords.length})
              </h3>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[#7A8D81] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari kode, deskripsi, tanggal..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#DCE5E0] rounded-xl text-[#111C15] placeholder:text-[#8A9D91] focus:outline-none focus:border-[#0B3D2C]"
                />
              </div>
            </div>

            {filteredRecords.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-[#627569]">
                {search
                  ? `Tidak ada catatan yang cocok dengan "${search}".`
                  : 'Belum ada catatan sumber pada rentang filter ini.'}
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto overscroll-contain">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-[#FAFBFB] border-b border-[#E2E8E5] text-[#54675B] z-10">
                    <tr>
                      <th className="px-4 py-2.5">Tanggal</th>
                      <th className="px-3 py-2.5">Kode / ID</th>
                      <th className="px-3 py-2.5">Deskripsi / Keterangan</th>
                      <th className="px-4 py-2.5 text-right">Nominal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EDF3EF]">
                    {filteredRecords.slice(0, 60).map((rec) => {
                      const isExpanded = expandedId === rec.id;
                      const toneClass =
                        rec.nominalTone === 'green'
                          ? 'text-[#0B5D2A]'
                          : rec.nominalTone === 'amber'
                            ? 'text-[#A86217]'
                            : rec.nominalTone === 'red'
                              ? 'text-[#C23B22]'
                              : 'text-[#111C15]';
                      return (
                        <tr
                          key={rec.id}
                          onClick={() =>
                            rec.details && rec.details.length > 0
                              ? setExpandedId(isExpanded ? null : rec.id)
                              : undefined
                          }
                          className={`${
                            rec.details && rec.details.length > 0
                              ? 'cursor-pointer hover:bg-[#F6F8F7]'
                              : ''
                          } transition-colors align-top`}
                        >
                          <td className="px-4 py-2.5 whitespace-nowrap font-mono tabular-nums text-[#54675B]">
                            {rec.date}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono font-semibold text-[#0B3D2C]">
                            <span className="inline-flex items-center gap-1">
                              {rec.details && rec.details.length > 0 && (
                                <ChevronDown
                                  className={`w-3 h-3 text-[#7A8D81] transition-transform ${
                                    isExpanded ? 'rotate-180 text-[#0B3D2C]' : ''
                                  }`}
                                />
                              )}
                              {rec.code}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-[#111C15]">
                            <div className="font-medium leading-snug">{rec.description}</div>
                            {isExpanded && rec.details && (
                              <div className="mt-2 pt-2 border-t border-[#EDF3EF] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-[#54675B]">
                                {rec.details.map((d, i) => (
                                  <div key={i} className="flex items-center justify-between gap-2">
                                    <span className="text-[#7A8D81]">{d.label}:</span>
                                    <span className="font-medium text-[#111C15] text-right">
                                      {d.value}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right whitespace-nowrap font-mono font-semibold tabular-nums ${toneClass}`}
                          >
                            {rec.nominal}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
