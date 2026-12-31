import { useMemo } from 'react';
import { Calendar, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import type { GlobalFilterMode, GlobalFilterState, MasterItem } from '../types';
import { formatDateID, getTodayWIB } from '../utils/format';
import { SearchableDropdown, type SearchableOption } from './SearchableDropdown';

interface GlobalFilterBarProps {
  filter: GlobalFilterState;
  onChange: (next: GlobalFilterState) => void;
  cycles: MasterItem[];
  years: string[];
}

const MONTHS: SearchableOption[] = [
  { value: '01', label: 'Januari', badge: '01' },
  { value: '02', label: 'Februari', badge: '02' },
  { value: '03', label: 'Maret', badge: '03' },
  { value: '04', label: 'April', badge: '04' },
  { value: '05', label: 'Mei', badge: '05' },
  { value: '06', label: 'Juni', badge: '06' },
  { value: '07', label: 'Juli', badge: '07' },
  { value: '08', label: 'Agustus', badge: '08' },
  { value: '09', label: 'September', badge: '09' },
  { value: '10', label: 'Oktober', badge: '10' },
  { value: '11', label: 'November', badge: '11' },
  { value: '12', label: 'Desember', badge: '12' },
];

const MODE_BUTTONS: Array<{ key: Exclude<GlobalFilterMode, 'all'>; label: string }> = [
  { key: 'hari', label: 'Hari' },
  { key: 'minggu', label: 'Minggu' },
  { key: 'bulan', label: 'Bulan' },
  { key: 'tahun', label: 'Tahun' },
  { key: 'siklus', label: 'Siklus' },
  { key: 'periode', label: 'Periode' },
];

/** Compute ISO week string (YYYY-Www) and Monday..Sunday bounds from any YYYY-MM-DD date */
function getWeekBoundsFromDate(isoDate: string): {
  weekKey: string;
  startDate: string;
  endDate: string;
} {
  const parts = isoDate.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
  const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  const monday = new Date(d);
  monday.setUTCDate(d.getUTCDate() - (dayNum - 1));
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  // ISO week number
  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((thursday.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  const weekKey = `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  return {
    weekKey,
    startDate: monday.toISOString().slice(0, 10),
    endDate: sunday.toISOString().slice(0, 10),
  };
}

/** Parse YYYY-Www into Monday..Sunday YYYY-MM-DD bounds */
function getBoundsFromIsoWeek(weekKey: string): { startDate: string; endDate: string } {
  const match = /^(\d{4})-W(\d{2})$/.exec(weekKey);
  if (!match) return getWeekBoundsFromDate(getTodayWIB());
  const year = Number(match[1]);
  const week = Number(match[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4);
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  const targetMonday = new Date(week1Monday);
  targetMonday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7);
  const targetSunday = new Date(targetMonday);
  targetSunday.setUTCDate(targetMonday.getUTCDate() + 6);
  return {
    startDate: targetMonday.toISOString().slice(0, 10),
    endDate: targetSunday.toISOString().slice(0, 10),
  };
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const parts = isoDate.split('-').map(Number);
  const d = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function inferActiveMode(filter: GlobalFilterState): GlobalFilterMode {
  if (filter.mode) return filter.mode;
  if (filter.cycleId !== 'ALL') return 'siklus';
  if (filter.startDate && filter.endDate && filter.startDate === filter.endDate) return 'hari';
  if (filter.startDate || filter.endDate) return 'periode';
  if (filter.month !== 'ALL') return 'bulan';
  if (filter.year !== 'ALL') return 'tahun';
  return 'all';
}

export function GlobalFilterBar({ filter, onChange, cycles, years }: GlobalFilterBarProps) {
  const today = useMemo(() => getTodayWIB(), []);
  const activeMode = inferActiveMode(filter);

  const isFiltered =
    activeMode !== 'all' ||
    filter.year !== 'ALL' ||
    filter.month !== 'ALL' ||
    filter.cycleId !== 'ALL' ||
    Boolean(filter.startDate) ||
    Boolean(filter.endDate);

  const yearOptions = useMemo<SearchableOption[]>(() => {
    const uniqueYears = Array.from(new Set([today.slice(0, 4), ...years])).sort().reverse();
    return uniqueYears.map((y) => ({ value: y, label: `Tahun ${y}`, badge: y }));
  }, [years, today]);

  const cycleOptions = useMemo<SearchableOption[]>(() => {
    return [
      { value: 'ALL', label: 'Semua Siklus Produksi', subtitle: 'Gabungan seluruh siklus' },
      ...cycles.map((c) => ({
        value: c.code,
        label: c.name,
        subtitle: c.meta.baglogCount ? `${Number(c.meta.baglogCount).toLocaleString('id-ID')} baglog` : undefined,
        badge: c.code,
      })),
    ];
  }, [cycles]);

  const handleSelectMode = (nextMode: Exclude<GlobalFilterMode, 'all'>) => {
    if (nextMode === 'hari') {
      const targetDay = filter.day || today;
      onChange({
        mode: 'hari',
        day: targetDay,
        week: '',
        year: 'ALL',
        month: 'ALL',
        cycleId: 'ALL',
        startDate: targetDay,
        endDate: targetDay,
      });
      return;
    }

    if (nextMode === 'minggu') {
      const wb = filter.week
        ? { weekKey: filter.week, ...getBoundsFromIsoWeek(filter.week) }
        : getWeekBoundsFromDate(today);
      onChange({
        mode: 'minggu',
        day: '',
        week: wb.weekKey,
        year: 'ALL',
        month: 'ALL',
        cycleId: 'ALL',
        startDate: wb.startDate,
        endDate: wb.endDate,
      });
      return;
    }

    if (nextMode === 'bulan') {
      const targetYear = filter.year !== 'ALL' ? filter.year : today.slice(0, 4);
      const targetMonth = filter.month !== 'ALL' ? filter.month : today.slice(5, 7);
      onChange({
        mode: 'bulan',
        day: '',
        week: '',
        year: targetYear,
        month: targetMonth,
        cycleId: 'ALL',
        startDate: '',
        endDate: '',
      });
      return;
    }

    if (nextMode === 'tahun') {
      const targetYear = filter.year !== 'ALL' ? filter.year : today.slice(0, 4);
      onChange({
        mode: 'tahun',
        day: '',
        week: '',
        year: targetYear,
        month: 'ALL',
        cycleId: 'ALL',
        startDate: '',
        endDate: '',
      });
      return;
    }

    if (nextMode === 'siklus') {
      const targetCycle =
        filter.cycleId !== 'ALL' ? filter.cycleId : cycles[0]?.code || 'ALL';
      onChange({
        mode: 'siklus',
        day: '',
        week: '',
        year: 'ALL',
        month: 'ALL',
        cycleId: targetCycle,
        startDate: '',
        endDate: '',
      });
      return;
    }

    // periode (custom range)
    const defaultStart = filter.startDate || `${today.slice(0, 7)}-01`;
    const defaultEnd = filter.endDate || today;
    onChange({
      mode: 'periode',
      day: '',
      week: '',
      year: 'ALL',
      month: 'ALL',
      cycleId: 'ALL',
      startDate: defaultStart,
      endDate: defaultEnd,
    });
  };

  const handleReset = () => {
    onChange({
      mode: 'all',
      day: '',
      week: '',
      year: 'ALL',
      month: 'ALL',
      cycleId: 'ALL',
      startDate: '',
      endDate: '',
    });
  };

  const handleShiftWeek = (deltaWeeks: number) => {
    const baseStart = filter.startDate || getWeekBoundsFromDate(today).startDate;
    const shifted = shiftIsoDate(baseStart, deltaWeeks * 7);
    const wb = getWeekBoundsFromDate(shifted);
    onChange({
      ...filter,
      mode: 'minggu',
      week: wb.weekKey,
      startDate: wb.startDate,
      endDate: wb.endDate,
    });
  };

  return (
    <div className="bg-white border border-[#E2E8E5] rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
      {/* Left: 6 Time-Range Mode Switcher */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="inline-flex items-center gap-1 text-[#54675B] mr-1">
          <Calendar className="w-3.5 h-3.5 text-[#0B3D2C]" />
        </div>
        <div
          role="tablist"
          aria-label="Filter Rentang Waktu"
          className="inline-flex flex-wrap items-center gap-0.5 p-1 bg-[#F4F7F5] border border-[#E6ECE8] rounded-xl"
        >
          <button
            type="button"
            onClick={handleReset}
            className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              activeMode === 'all'
                ? 'bg-[#0B3D2C] text-white shadow-xs'
                : 'text-[#54675B] hover:text-[#111C15] hover:bg-white/70'
            }`}
          >
            Semua
          </button>
          {MODE_BUTTONS.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => handleSelectMode(m.key)}
              className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                activeMode === m.key
                  ? 'bg-[#0B3D2C] text-white shadow-xs'
                  : 'text-[#54675B] hover:text-[#111C15] hover:bg-white/70'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Right: Dynamic Contextual Controls for Active Mode */}
      <div className="flex flex-wrap items-center gap-2">
        {activeMode === 'all' && (
          <span className="type-caption text-[#627569] px-1">
            Menampilkan seluruh periode &amp; siklus aktif
          </span>
        )}

        {/* 1. HARI */}
        {activeMode === 'hari' && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const prev = shiftIsoDate(filter.day || filter.startDate || today, -1);
                onChange({ ...filter, mode: 'hari', day: prev, startDate: prev, endDate: prev });
              }}
              aria-label="Hari sebelumnya"
              className="p-1.5 rounded-lg border border-[#E2E8E5] bg-[#F6F8F7] hover:bg-[#EDF3EF] text-[#3C5043]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="date"
              value={filter.day || filter.startDate || today}
              onChange={(e) => {
                const val = e.target.value;
                onChange({
                  ...filter,
                  mode: 'hari',
                  day: val,
                  startDate: val,
                  endDate: val,
                });
              }}
              className="px-3 py-1.5 text-xs font-medium bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl text-[#111C15] focus:outline-none focus:border-[#0B3D2C] tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                const next = shiftIsoDate(filter.day || filter.startDate || today, 1);
                onChange({ ...filter, mode: 'hari', day: next, startDate: next, endDate: next });
              }}
              aria-label="Hari berikutnya"
              className="p-1.5 rounded-lg border border-[#E2E8E5] bg-[#F6F8F7] hover:bg-[#EDF3EF] text-[#3C5043]"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 2. MINGGU */}
        {activeMode === 'minggu' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleShiftWeek(-1)}
              aria-label="Minggu sebelumnya"
              className="p-1.5 rounded-lg border border-[#E2E8E5] bg-[#F6F8F7] hover:bg-[#EDF3EF] text-[#3C5043]"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="week"
              value={filter.week || getWeekBoundsFromDate(today).weekKey}
              onChange={(e) => {
                const wk = e.target.value;
                if (!wk) return;
                const bounds = getBoundsFromIsoWeek(wk);
                onChange({
                  ...filter,
                  mode: 'minggu',
                  week: wk,
                  startDate: bounds.startDate,
                  endDate: bounds.endDate,
                });
              }}
              className="px-3 py-1.5 text-xs font-medium bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl text-[#111C15] focus:outline-none focus:border-[#0B3D2C] tabular-nums"
            />
            <button
              type="button"
              onClick={() => handleShiftWeek(1)}
              aria-label="Minggu berikutnya"
              className="p-1.5 rounded-lg border border-[#E2E8E5] bg-[#F6F8F7] hover:bg-[#EDF3EF] text-[#3C5043]"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            {filter.startDate && filter.endDate && (
              <span className="type-caption text-[#54675B] tabular-nums px-1.5">
                {formatDateID(filter.startDate)} – {formatDateID(filter.endDate)}
              </span>
            )}
          </div>
        )}

        {/* 3. BULAN */}
        {activeMode === 'bulan' && (
          <div className="flex items-center gap-2">
            <SearchableDropdown
              size="sm"
              className="w-[148px]"
              options={MONTHS}
              value={filter.month !== 'ALL' ? filter.month : today.slice(5, 7)}
              onChange={(val) =>
                onChange({
                  ...filter,
                  mode: 'bulan',
                  month: val,
                  year: filter.year !== 'ALL' ? filter.year : today.slice(0, 4),
                  startDate: '',
                  endDate: '',
                })
              }
              placeholder="Pilih Bulan"
              searchPlaceholder="Cari bulan..."
              ariaLabel="Pilih Bulan"
            />
            <SearchableDropdown
              size="sm"
              className="w-[126px]"
              options={yearOptions}
              value={filter.year !== 'ALL' ? filter.year : today.slice(0, 4)}
              onChange={(val) =>
                onChange({
                  ...filter,
                  mode: 'bulan',
                  year: val,
                  month: filter.month !== 'ALL' ? filter.month : today.slice(5, 7),
                  startDate: '',
                  endDate: '',
                })
              }
              placeholder="Pilih Tahun"
              searchPlaceholder="Cari tahun..."
              ariaLabel="Pilih Tahun"
            />
          </div>
        )}

        {/* 4. TAHUN */}
        {activeMode === 'tahun' && (
          <SearchableDropdown
            size="sm"
            className="w-[144px]"
            options={yearOptions}
            value={filter.year !== 'ALL' ? filter.year : today.slice(0, 4)}
            onChange={(val) =>
              onChange({
                ...filter,
                mode: 'tahun',
                year: val,
                month: 'ALL',
                cycleId: 'ALL',
                startDate: '',
                endDate: '',
              })
            }
            placeholder="Pilih Tahun"
            searchPlaceholder="Cari tahun..."
            ariaLabel="Pilih Tahun"
          />
        )}

        {/* 5. SIKLUS */}
        {activeMode === 'siklus' && (
          <SearchableDropdown
            size="sm"
            className="w-[210px]"
            options={cycleOptions}
            value={filter.cycleId}
            onChange={(val) =>
              onChange({
                ...filter,
                mode: 'siklus',
                cycleId: val,
                year: 'ALL',
                month: 'ALL',
                startDate: '',
                endDate: '',
              })
            }
            placeholder="Pilih Siklus Produksi"
            searchPlaceholder="Cari siklus..."
            ariaLabel="Pilih Siklus Produksi"
          />
        )}

        {/* 6. PERIODE (Custom Range) */}
        {activeMode === 'periode' && (
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="date"
              value={filter.startDate}
              onChange={(e) =>
                onChange({ ...filter, mode: 'periode', startDate: e.target.value })
              }
              aria-label="Tanggal Mulai"
              className="px-3 py-1.5 text-xs font-medium bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl text-[#111C15] focus:outline-none focus:border-[#0B3D2C] tabular-nums"
            />
            <span className="type-caption text-[#627569]">s.d.</span>
            <input
              type="date"
              value={filter.endDate}
              onChange={(e) =>
                onChange({ ...filter, mode: 'periode', endDate: e.target.value })
              }
              aria-label="Tanggal Akhir"
              className="px-3 py-1.5 text-xs font-medium bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl text-[#111C15] focus:outline-none focus:border-[#0B3D2C] tabular-nums"
            />
          </div>
        )}

        {isFiltered && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#0B5D2A] bg-[#0B5D2A]/8 hover:bg-[#0B5D2A]/14 rounded-xl transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset
          </button>
        )}
      </div>
    </div>
  );
}
