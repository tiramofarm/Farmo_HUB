import type { DecimalPrecision, NumberFormatSettings, RoundingMode } from '../types';

export type { DecimalPrecision, NumberFormatSettings, RoundingMode };

const NUMBER_FORMAT_CACHE_PREFIX = 'famohub_number_format_v1_';
const LAST_ACTIVE_NUMBER_FORMAT_KEY = 'famohub_number_format_last_v1';

export const DEFAULT_NUMBER_FORMAT_SETTINGS: NumberFormatSettings = {
  currencyDecimals: 0,
  quantityDecimals: 2,
  percentDecimals: 2,
  roundingMode: 'round',
};

export function clampDecimalPrecision(
  value: unknown,
  fallback: DecimalPrecision = 0
): DecimalPrecision {
  const n = Number(value);
  if (n === 0 || n === 1 || n === 2 || n === 3) return n;
  if (Number.isFinite(n)) {
    const rounded = Math.round(n);
    if (rounded <= 0) return 0;
    if (rounded === 1) return 1;
    if (rounded === 2) return 2;
    return 3;
  }
  return fallback;
}

export function sanitizeRoundingMode(
  value: unknown,
  fallback: RoundingMode = 'round'
): RoundingMode {
  if (value === 'round' || value === 'floor' || value === 'ceil') return value;
  return fallback;
}

export function sanitizeNumberFormatSettings(
  raw?: Partial<NumberFormatSettings> | Record<string, unknown> | null
): NumberFormatSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_NUMBER_FORMAT_SETTINGS };
  }
  const r = raw as Partial<NumberFormatSettings>;
  return {
    currencyDecimals: clampDecimalPrecision(
      r.currencyDecimals,
      DEFAULT_NUMBER_FORMAT_SETTINGS.currencyDecimals
    ),
    quantityDecimals: clampDecimalPrecision(
      r.quantityDecimals,
      DEFAULT_NUMBER_FORMAT_SETTINGS.quantityDecimals
    ),
    percentDecimals: clampDecimalPrecision(
      r.percentDecimals,
      DEFAULT_NUMBER_FORMAT_SETTINGS.percentDecimals
    ),
    roundingMode: sanitizeRoundingMode(
      r.roundingMode,
      DEFAULT_NUMBER_FORMAT_SETTINGS.roundingMode
    ),
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : undefined,
    updatedBy: typeof r.updatedBy === 'string' ? r.updatedBy : undefined,
  };
}

function readInitialActiveSettings(): NumberFormatSettings {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_NUMBER_FORMAT_SETTINGS };
    const raw = localStorage.getItem(LAST_ACTIVE_NUMBER_FORMAT_KEY);
    if (!raw) return { ...DEFAULT_NUMBER_FORMAT_SETTINGS };
    return sanitizeNumberFormatSettings(JSON.parse(raw) as Partial<NumberFormatSettings>);
  } catch {
    return { ...DEFAULT_NUMBER_FORMAT_SETTINGS };
  }
}

let activeNumberFormat: NumberFormatSettings = readInitialActiveSettings();

export function getActiveNumberFormat(): NumberFormatSettings {
  return activeNumberFormat;
}

export function setActiveNumberFormat(
  settings?: Partial<NumberFormatSettings> | null,
  tenantId?: string
): NumberFormatSettings {
  const sanitized = sanitizeNumberFormatSettings(settings);
  activeNumberFormat = sanitized;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LAST_ACTIVE_NUMBER_FORMAT_KEY, JSON.stringify(sanitized));
      if (tenantId) {
        localStorage.setItem(`${NUMBER_FORMAT_CACHE_PREFIX}${tenantId}`, JSON.stringify(sanitized));
      }
    }
  } catch {
    // Ignore storage quota errors in restricted environments
  }
  return sanitized;
}

export function readCachedNumberFormat(tenantId: string): NumberFormatSettings | null {
  try {
    if (typeof localStorage === 'undefined' || !tenantId) return null;
    const raw = localStorage.getItem(`${NUMBER_FORMAT_CACHE_PREFIX}${tenantId}`);
    if (!raw) return null;
    return sanitizeNumberFormatSettings(JSON.parse(raw) as Partial<NumberFormatSettings>);
  } catch {
    return null;
  }
}

export function writeCachedNumberFormat(
  tenantId: string,
  settings: NumberFormatSettings
): void {
  const sanitized = sanitizeNumberFormatSettings(settings);
  try {
    if (typeof localStorage !== 'undefined' && tenantId) {
      localStorage.setItem(`${NUMBER_FORMAT_CACHE_PREFIX}${tenantId}`, JSON.stringify(sanitized));
      localStorage.setItem(LAST_ACTIVE_NUMBER_FORMAT_KEY, JSON.stringify(sanitized));
    }
  } catch {
    // Ignore storage errors
  }
}

/**
 * Pembulatan presisi desimal deterministik (round / floor / ceil) tanpa galat floating-point klasik.
 */
export function applyRounding(
  value: number,
  decimals: DecimalPrecision | number,
  mode?: RoundingMode
): number {
  if (!Number.isFinite(value)) return 0;
  const d = Math.max(0, Math.min(6, Math.floor(decimals)));
  const activeMode = sanitizeRoundingMode(mode ?? activeNumberFormat.roundingMode);
  const factor = Math.pow(10, d);
  const scaled = value * factor;

  let roundedScaled: number;
  if (activeMode === 'floor') {
    roundedScaled = Math.floor(scaled + 1e-9);
  } else if (activeMode === 'ceil') {
    roundedScaled = Math.ceil(scaled - 1e-9);
  } else {
    // Half-away-from-zero / standard commercial rounding with IEEE-754 epsilon guard
    roundedScaled =
      scaled >= 0 ? Math.round(scaled + 1e-9) : -Math.round(Math.abs(scaled) + 1e-9);
  }

  const result = roundedScaled / factor;
  return Object.is(result, -0) ? 0 : result;
}

/**
 * Format nominal uang Rupiah (`Rp 21.500`, `Rp 21.500,75`, `Rp 21.500,750`) sesuai pengaturan desimal aktif.
 */
export function formatCurrency(
  value: number,
  settings?: Partial<NumberFormatSettings>
): string {
  const cfg = settings
    ? sanitizeNumberFormatSettings({ ...activeNumberFormat, ...settings })
    : activeNumberFormat;
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = applyRounding(safe, cfg.currencyDecimals, cfg.roundingMode);
  const abs = Math.abs(rounded);
  const formatted = abs.toLocaleString('id-ID', {
    minimumFractionDigits: cfg.currencyDecimals,
    maximumFractionDigits: cfg.currencyDecimals,
  });
  return rounded < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

/**
 * Format kuantitas / berat (Kg, Baglog, Pack, dll.) sesuai pengaturan `quantityDecimals` & `roundingMode`.
 */
export function formatQty(
  value: number,
  settings?: Partial<NumberFormatSettings>
): string {
  const cfg = settings
    ? sanitizeNumberFormatSettings({ ...activeNumberFormat, ...settings })
    : activeNumberFormat;
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = applyRounding(safe, cfg.quantityDecimals, cfg.roundingMode);
  return rounded.toLocaleString('id-ID', {
    minimumFractionDigits: cfg.quantityDecimals,
    maximumFractionDigits: cfg.quantityDecimals,
  });
}

/**
 * Format persentase (`12,50%`, `12,5%`, `13%`, `12,500%`) sesuai pengaturan `percentDecimals` & `roundingMode`.
 */
export function formatPercent(
  value: number,
  settings?: Partial<NumberFormatSettings>
): string {
  const cfg = settings
    ? sanitizeNumberFormatSettings({ ...activeNumberFormat, ...settings })
    : activeNumberFormat;
  const safe = Number.isFinite(value) ? value : 0;
  const rounded = applyRounding(safe, cfg.percentDecimals, cfg.roundingMode);
  return `${rounded.toLocaleString('id-ID', {
    minimumFractionDigits: cfg.percentDecimals,
    maximumFractionDigits: cfg.percentDecimals,
  })}%`;
}

/**
 * Mengembalikan atribut HTML `step` sesuai jumlah desimal:
 * 0 -> "1", 1 -> "0.1", 2 -> "0.01", 3 -> "0.001"
 */
export function getInputStep(decimals: DecimalPrecision | number): string {
  const d = clampDecimalPrecision(decimals, 0);
  if (d === 0) return '1';
  if (d === 1) return '0.1';
  if (d === 2) return '0.01';
  return '0.001';
}

/**
 * Mengembalikan placeholder dinamis sesuai jumlah desimal aktif:
 * 0 -> "0", 1 -> "0.0", 2 -> "0.00", 3 -> "0.000"
 */
export function getDecimalPlaceholder(decimals: DecimalPrecision | number): string {
  const d = clampDecimalPrecision(decimals, 0);
  return d === 0 ? '0' : `0.${'0'.repeat(d)}`;
}

/**
 * Parsing aman input angka dari mobile/desktop yang mendukung koma (`,`) maupun titik (`.`)
 * serta pemisah ribuan Indonesia (`1.250.000,75`) menjadi tipe Number murni.
 */
export function parseLocalizedDecimal(
  raw: string | number | null | undefined,
  fallback = 0
): number {
  if (raw === null || raw === undefined || raw === '') return fallback;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : fallback;

  const cleaned = String(raw)
    .trim()
    .replace(/^rp\.?\s*/i, '')
    .replace(/%$/g, '')
    .replace(/\s+/g, '');

  if (!cleaned || cleaned === '-' || cleaned === ',' || cleaned === '.') return fallback;

  let normalized = cleaned;
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    // Whichever separator comes last is the decimal separator
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Indonesian decimal comma (e.g. "14,375" or "20000,5")
    const commaParts = cleaned.split(',');
    if (commaParts.length === 2) {
      normalized = `${commaParts[0]}.${commaParts[1]}`;
    } else {
      // Multiple commas treated as thousands separators
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (hasDot) {
    // Multiple dots -> Indonesian thousands separator (e.g., "1.250.000")
    if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(cleaned)) {
      normalized = cleaned.replace(/\./g, '');
    } else {
      normalized = cleaned;
    }
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Menjaga presisi angka murni saat disimpan ke Firestore (maks 4 desimal agar bebas noise IEEE-754)
 * tanpa menghilangkan pecahan ketika admin mengubah presisi dari 0 -> 2/3 desimal.
 */
export function preserveNumericPrecision(value: number, maxDecimals = 4): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, maxDecimals);
  const out = Math.round((value + Math.sign(value) * 1e-12) * factor) / factor;
  return Object.is(out, -0) ? 0 : out;
}

/**
 * Membuat format sel Excel (`z`) sesuai jumlah desimal aktif agar nilai tetap berupa Number murni (bisa di-SUM).
 */
export function buildExcelNumberFormat(
  decimals: DecimalPrecision | number,
  kind: 'currency' | 'quantity' | 'percent' = 'quantity'
): string {
  const d = clampDecimalPrecision(decimals, 0);
  const frac = d > 0 ? `.${'0'.repeat(d)}` : '';
  if (kind === 'currency') {
    return `"Rp "#,##0${frac};-"Rp "#,##0${frac};"Rp "0${frac}`;
  }
  if (kind === 'percent') {
    return `0${frac}"%"`;
  }
  return `#,##0${frac}`;
}
