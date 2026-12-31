import { getTodayWIB } from './format';

export type DateRangePreset = 'all' | 'today' | '7d' | '30d' | 'month';

export interface DateRangeValue {
  startDate: string;
  endDate: string;
}

const MONTHS_SHORT_ID = [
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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateInWIB(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fall back to local date parts
  }
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Safely normalizes any date representation (YYYY-MM-DD, ISO string, DD/MM/YYYY,
 * JS Date, or Firestore Timestamp-like object with `.toDate()`) into a `YYYY-MM-DD`
 * date-only string. Returns `''` for invalid or empty values without throwing.
 */
export function toDateOnlyString(value: unknown): string {
  if (value === null || value === undefined || value === '') return '';

  // Firestore Timestamp-like object
  if (typeof value === 'object' && value !== null) {
    const maybeTimestamp = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTimestamp.toDate === 'function') {
      try {
        return formatDateInWIB(maybeTimestamp.toDate());
      } catch {
        return '';
      }
    }
    if (value instanceof Date) {
      return formatDateInWIB(value);
    }
    if (typeof maybeTimestamp.seconds === 'number' && Number.isFinite(maybeTimestamp.seconds)) {
      return formatDateInWIB(new Date(maybeTimestamp.seconds * 1000));
    }
    return '';
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return formatDateInWIB(new Date(value));
  }

  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';

  // Fast path: YYYY-MM-DD or YYYY-MM-DDTHH:mm...
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 9999) {
      return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    }
    return '';
  }

  // DD/MM/YYYY or DD-MM-YYYY format
  const dmyMatch = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 9999) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
    return '';
  }

  // Generic date string fallback
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return formatDateInWIB(parsed);
}

/**
 * Anti-crash inclusive date-range check.
 * - If both `startDate` and `endDate` are empty, returns `true`.
 * - If either bound is set and `rawDate` is empty/invalid, returns `false`.
 * - Automatically tolerates reversed bounds (`startDate > endDate`).
 */
export function isWithinDateRange(
  rawDate: unknown,
  startDate?: string | null,
  endDate?: string | null
): boolean {
  const start = toDateOnlyString(startDate);
  const end = toDateOnlyString(endDate);
  if (!start && !end) return true;

  const target = toDateOnlyString(rawDate);
  if (!target) return false;

  const minBound = start && end && start > end ? end : start;
  const maxBound = start && end && start > end ? start : end;

  if (minBound && target < minBound) return false;
  if (maxBound && target > maxBound) return false;
  return true;
}

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const normalized = toDateOnlyString(isoDate) || getTodayWIB();
  const [y, m, d] = normalized.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/**
 * Computes start & end bounds for the 5 standard FARMO HUB quick presets:
 * - `all`: empty bounds (all dates)
 * - `today`: today -> today (WIB)
 * - `7d`: last 7 days inclusive (today - 6d -> today)
 * - `30d`: last 30 days inclusive (today - 29d -> today)
 * - `month`: 1st day of current month -> exact last day of current month
 */
export function getDateRangePresetBounds(
  preset: DateRangePreset,
  baseToday?: string
): DateRangeValue {
  const today = toDateOnlyString(baseToday) || getTodayWIB();
  if (preset === 'all') {
    return { startDate: '', endDate: '' };
  }
  if (preset === 'today') {
    return { startDate: today, endDate: today };
  }
  if (preset === '7d') {
    return { startDate: shiftIsoDate(today, -6), endDate: today };
  }
  if (preset === '30d') {
    return { startDate: shiftIsoDate(today, -29), endDate: today };
  }
  // 'month': 01 to last day of the current month
  const [yearNum, monthNum] = today.split('-').map(Number);
  const lastDay = new Date(yearNum, monthNum, 0).getDate();
  return {
    startDate: `${yearNum}-${pad2(monthNum)}-01`,
    endDate: `${yearNum}-${pad2(monthNum)}-${pad2(lastDay)}`,
  };
}

/**
 * Identifies which quick preset (if any) matches the given start/end dates.
 */
export function detectActiveDatePreset(
  startDate?: string,
  endDate?: string,
  baseToday?: string
): DateRangePreset | null {
  const s = toDateOnlyString(startDate);
  const e = toDateOnlyString(endDate);
  if (!s && !e) return 'all';

  const presets: DateRangePreset[] = ['today', '7d', '30d', 'month'];
  for (const preset of presets) {
    const bounds = getDateRangePresetBounds(preset, baseToday);
    if (bounds.startDate === s && bounds.endDate === e) {
      return preset;
    }
  }
  return null;
}

export function formatCompactDateRangeLabel(
  startDate?: string,
  endDate?: string,
  emptyLabel = 'Pilih Tanggal'
): string {
  const f = toDateOnlyString(startDate);
  const t = toDateOnlyString(endDate);
  if (!f && !t) return emptyLabel;

  const parseParts = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return { y, m, d, mLabel: MONTHS_SHORT_ID[(m || 1) - 1] || '' };
  };

  if (f && t) {
    const fp = parseParts(f);
    const tp = parseParts(t);
    if (f === t) return `${fp.d} ${fp.mLabel} ${fp.y}`;
    if (fp.y === tp.y && fp.m === tp.m) return `${fp.d}–${tp.d} ${fp.mLabel} ${fp.y}`;
    if (fp.y === tp.y) return `${fp.d} ${fp.mLabel}–${tp.d} ${tp.mLabel} ${fp.y}`;
    return `${fp.d} ${fp.mLabel} ${fp.y}–${tp.d} ${tp.mLabel} ${tp.y}`;
  }
  if (f) {
    const fp = parseParts(f);
    return `Dari ${fp.d} ${fp.mLabel} ${fp.y}`;
  }
  const tp = parseParts(t);
  return `s.d. ${tp.d} ${tp.mLabel} ${tp.y}`;
}

export function formatDateRangePeriodBadge(
  startDate?: string,
  endDate?: string
): string | null {
  const f = toDateOnlyString(startDate);
  const t = toDateOnlyString(endDate);
  if (!f && !t) return null;
  return formatCompactDateRangeLabel(f, t, 'Semua Tanggal');
}
