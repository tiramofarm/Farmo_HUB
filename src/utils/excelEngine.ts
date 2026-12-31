import * as XLSX from 'xlsx';
import type { MasterItem, SellerItem, UnitItem } from '../types';
import type { BulkImportCollectionName } from '../services/dataService';
import { getTodayWIB } from './format';
import {
  applyRounding,
  buildExcelNumberFormat,
  getActiveNumberFormat,
} from './numberFormatHelper';

export interface ExcelColumnSpec {
  /** Key in row object */
  key: string;
  /** Displayed header in Sheet 1 (add * for required fields) */
  header: string;
  /** Whether field is required during import */
  required?: boolean;
  /** Guidance description shown on Sheet 2 */
  guide: string;
  /** Accepted format hint (e.g., "YYYY-MM-DD", "Angka tanpa Rp") */
  formatHint?: string;
}

export interface ExcelReferenceBlock {
  title: string;
  headers: [string, string, string?];
  rows: Array<[string, string, string?]>;
}

export interface ValidatedImportRow<T extends { id: string }> {
  excelRowNumber: number;
  raw: Record<string, unknown>;
  parsed?: T;
  errors: string[];
  isValid: boolean;
  previewPrimary: string;
  previewSecondary: string;
}

export interface ImportValidationResult<T extends { id: string }> {
  totalRows: number;
  validCount: number;
  errorCount: number;
  rows: ValidatedImportRow<T>[];
  validItems: T[];
  headers: string[];
}

export interface ExcelModuleSchema<T extends { id: string }> {
  /** Clean module identifier for filenames (e.g., "Transaksi", "Master_Satuan") */
  moduleFileName: string;
  /** Human-readable module title (e.g., "Daftar Transaksi") */
  moduleLabel: string;
  /** Target Firestore collection name for chunked writeBatch */
  collectionName: BulkImportCollectionName;
  /** Columns for Template Sheet 1 ("DATA") */
  columns: ExcelColumnSpec[];
  /** 1-2 example rows populated dynamically using active Master Data */
  exampleRows: Array<Record<string, string | number>>;
  /** Reference tables appended into Sheet 2 ("PANDUAN_&_REFERENSI") */
  referenceBlocks: ExcelReferenceBlock[];
  /** Validate and transform all parsed rows (checks required fields, duplicates vs DB & intra-file, Master Data refs) */
  validateRows: (
    rawRows: Array<{ excelRowNumber: number; data: Record<string, unknown> }>
  ) => ValidatedImportRow<T>[];
}

/**
 * Normalizes a header text for resilient column matching (strips *, spaces, punctuation, lowercases).
 */
export function normalizeHeaderKey(header: string): string {
  return String(header || '')
    .replace(/\*/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/**
 * Normalizes cell value to trimmed string.
 */
export function cellToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  return String(val).trim();
}

/**
 * Normalizes an Excel date serial number, DD/MM/YYYY, DD-MM-YYYY, or YYYY-MM-DD into strict YYYY-MM-DD.
 * Returns null if invalid.
 */
export function normalizeExcelDate(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;

  // Excel serial number (e.g. 45658)
  if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 90000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      const y = String(parsed.y).padStart(4, '0');
      const m = String(parsed.m).padStart(2, '0');
      const d = String(parsed.d).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }

  const raw = String(val).trim();
  if (!raw) return null;

  // Numeric string representing Excel serial
  if (/^\d{5}(\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    const parsed = XLSX.SSF.parse_date_code(num);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = raw.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // Indonesian DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]);
    const y = Number(dmyMatch[3]);
    if (y >= 1990 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  return null;
}

/**
 * Parses numeric Excel cells cleanly (handles numbers or accidental currency strings).
 */
export function parseExcelNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  const str = String(val)
    .trim()
    .replace(/^rp\.?\s*/i, '')
    .replace(/\s+/g, '');
  if (!str) return null;

  // Handle Indonesian thousand separators like "15.000" or "1.250.000,50"
  let normalized = str;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(str)) {
    normalized = str.replace(/\./g, '').replace(',', '.');
  } else if (/^\d+,\d+$/.test(str)) {
    normalized = str.replace(',', '.');
  } else {
    normalized = str.replace(/,/g, '');
  }

  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parses boolean/active cells (Ya/Tidak, Aktif/Nonaktif, true/false, 1/0).
 */
export function parseExcelBoolean(val: unknown, fallback = true): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const s = cellToString(val).toLowerCase();
  if (!s) return fallback;
  if (['ya', 'yes', 'true', '1', 'aktif', 'active'].includes(s)) return true;
  if (['tidak', 'no', 'false', '0', 'nonaktif', 'inactive'].includes(s)) return false;
  return fallback;
}

/**
 * Computes auto-fit column widths (`!cols`) for any AoA / JSON worksheet.
 */
export function autoFitSheetColumns(
  ws: XLSX.WorkSheet,
  aoa: Array<Array<string | number | boolean | null | undefined>>,
  minWidth = 10,
  maxWidth = 46
): void {
  const colWidths: number[] = [];
  for (const row of aoa) {
    row.forEach((cell, idx) => {
      const len = String(cell ?? '').length;
      colWidths[idx] = Math.max(colWidths[idx] || minWidth, Math.min(maxWidth, len + 3));
    });
  }
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
}

function sanitizeFileSegment(name: string): string {
  return name
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'Data';
}

/**
 * Generates and downloads a standardized 2-sheet Excel template:
 * - Sheet 1: `DATA` (required headers marked `*` + 1-2 example rows)
 * - Sheet 2: `PANDUAN_&_REFERENSI` (filling instructions + live valid Master Data codes)
 */
export function downloadModuleExcelTemplate<T extends { id: string }>(
  schema: ExcelModuleSchema<T>
): string {
  const wb = XLSX.utils.book_new();

  // Sheet 1: DATA
  const headers = schema.columns.map((c) => c.header);
  const exampleAoA = schema.exampleRows.map((row) =>
    schema.columns.map((col) => {
      const v = row[col.key];
      return v === undefined || v === null ? '' : v;
    })
  );
  const dataAoA: Array<Array<string | number>> = [headers, ...exampleAoA];
  const wsData = XLSX.utils.aoa_to_sheet(dataAoA);
  autoFitSheetColumns(wsData, dataAoA, 14, 42);
  XLSX.utils.book_append_sheet(wb, wsData, 'DATA');

  // Sheet 2: PANDUAN_&_REFERENSI
  const guideAoA: Array<Array<string | number>> = [
    [`PANDUAN IMPORT EXCEL — FARMO HUB (${schema.moduleLabel.toUpperCase()})`],
    ['Aturan Umum:'],
    ['1. Jangan mengubah nama kolom pada baris 1 sheet DATA. Kolom bertanda (*) wajib diisi.'],
    ['2. Format tanggal wajib YYYY-MM-DD (contoh: 2026-03-15) atau sel Date standar Excel.'],
    ['3. Format angka wajib angka murni tanpa "Rp" atau titik pemisah ribuan (contoh: 15000 atau 12.5).'],
    ['4. Hapus baris contoh sebelum menyimpan, atau ganti langsung dengan data Anda.'],
    ['5. Semua Kode Master Data otomatis dinormalisasi ke HURUF BESAR & dicek anti-duplikat.'],
    [],
    ['KOLOM', 'WAJIB', 'FORMAT', 'PENJELASAN PENGISIAN'],
    ...schema.columns.map((col) => [
      col.header,
      col.required ? 'WAJIB (*)' : 'Opsional',
      col.formatHint || 'Teks',
      col.guide,
    ]),
  ];

  for (const block of schema.referenceBlocks) {
    guideAoA.push([]);
    guideAoA.push([`REFERENSI VALID MASTER DATA: ${block.title.toUpperCase()}`]);
    guideAoA.push([
      block.headers[0],
      block.headers[1],
      ...(block.headers[2] ? [block.headers[2]] : []),
    ]);
    if (block.rows.length === 0) {
      guideAoA.push(['(Belum ada data aktif)', '-', ...(block.headers[2] ? ['-'] : [])]);
    } else {
      for (const r of block.rows) {
        guideAoA.push([r[0], r[1], ...(r[2] !== undefined ? [r[2]] : [])]);
      }
    }
  }

  const wsGuide = XLSX.utils.aoa_to_sheet(guideAoA);
  autoFitSheetColumns(wsGuide, guideAoA, 16, 56);
  // Excel sheet names max 31 chars
  XLSX.utils.book_append_sheet(wb, wsGuide, 'PANDUAN_&_REFERENSI');

  const fileName = `Template_FARMO_HUB_${sanitizeFileSegment(schema.moduleFileName)}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

/**
 * Parses an uploaded .xlsx / .xls / .csv file completely client-side and validates every row
 * against the module schema.
 */
export async function parseAndValidateExcelFile<T extends { id: string }>(
  file: File,
  schema: ExcelModuleSchema<T>
): Promise<ImportValidationResult<T>> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });

  // Prefer "DATA" sheet if present, otherwise first sheet
  const targetSheetName =
    wb.SheetNames.find((n) => n.trim().toUpperCase() === 'DATA') || wb.SheetNames[0];
  if (!targetSheetName) {
    throw new Error('File Excel kosong atau tidak memiliki worksheet.');
  }

  const ws = wb.Sheets[targetSheetName];
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (rawMatrix.length < 2) {
    throw new Error(
      'File belum memiliki baris data. Pastikan baris 1 adalah header dan baris 2 dst. berisi data.'
    );
  }

  const rawHeaders = (rawMatrix[0] || []).map((h) => String(h ?? '').trim());
  if (rawHeaders.filter(Boolean).length === 0) {
    throw new Error('Baris header tidak ditemukan pada baris pertama worksheet.');
  }

  // Build flexible header -> schema key mapper
  const headerToSchemaKey = new Map<number, string>();
  const schemaLookup = new Map<string, string>();
  for (const col of schema.columns) {
    schemaLookup.set(normalizeHeaderKey(col.key), col.key);
    schemaLookup.set(normalizeHeaderKey(col.header), col.key);
  }

  rawHeaders.forEach((h, idx) => {
    const norm = normalizeHeaderKey(h);
    const matchedKey = schemaLookup.get(norm);
    if (matchedKey) {
      headerToSchemaKey.set(idx, matchedKey);
    } else if (norm) {
      headerToSchemaKey.set(idx, norm);
    }
  });

  // Verify at least one required column header is recognizable
  const matchedRequiredCount = schema.columns.filter(
    (col) => col.required && Array.from(headerToSchemaKey.values()).includes(col.key)
  ).length;
  const totalRequiredCount = schema.columns.filter((col) => col.required).length;
  if (totalRequiredCount > 0 && matchedRequiredCount === 0) {
    throw new Error(
      `Format kolom tidak cocok dengan template ${schema.moduleLabel}. Silakan unduh "Template Excel" resmi terlebih dahulu.`
    );
  }

  const extractedRows: Array<{ excelRowNumber: number; data: Record<string, unknown> }> = [];
  for (let r = 1; r < rawMatrix.length; r++) {
    const rowArr = rawMatrix[r] || [];
    const obj: Record<string, unknown> = {};
    let hasAnyValue = false;

    rowArr.forEach((cellVal, colIdx) => {
      const key = headerToSchemaKey.get(colIdx);
      if (!key) return;
      if (cellVal !== '' && cellVal !== null && cellVal !== undefined) {
        hasAnyValue = true;
      }
      obj[key] = cellVal;
    });

    if (hasAnyValue) {
      extractedRows.push({
        excelRowNumber: r + 1, // 1-indexed Excel row number
        data: obj,
      });
    }
  }

  if (extractedRows.length === 0) {
    throw new Error('Tidak ditemukan baris data yang terisi pada file yang diunggah.');
  }

  const validated = schema.validateRows(extractedRows);
  const validItems = validated
    .filter((v): v is ValidatedImportRow<T> & { parsed: T } => v.isValid && Boolean(v.parsed))
    .map((v) => v.parsed);

  return {
    totalRows: validated.length,
    validCount: validItems.length,
    errorCount: validated.length - validItems.length,
    rows: validated,
    validItems,
    headers: schema.columns.map((c) => c.header),
  };
}

/**
 * Exports invalid rows from Import Preview into an actionable Excel error report so users can fix & re-upload.
 */
export function downloadImportErrorReport<T extends { id: string }>(
  schema: ExcelModuleSchema<T>,
  rows: ValidatedImportRow<T>[]
): string {
  const errorRows = rows.filter((r) => !r.isValid);
  const wb = XLSX.utils.book_new();
  const headers = ['Baris_Excel', 'Detail_Error', ...schema.columns.map((c) => c.header)];
  const aoa: Array<Array<string | number>> = [
    headers,
    ...errorRows.map((row) => [
      row.excelRowNumber,
      row.errors.join(' | '),
      ...schema.columns.map((col) => {
        const v = row.raw[col.key];
        if (typeof v === 'number') return v;
        return cellToString(v);
      }),
    ]),
  ];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  autoFitSheetColumns(ws, aoa, 14, 52);
  XLSX.utils.book_append_sheet(wb, ws, 'LAPORAN_ERROR');

  const fileName = `Error_Import_FARMO_HUB_${sanitizeFileSegment(schema.moduleFileName)}_${getTodayWIB()}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

export interface ExportColumnDef<Row> {
  header: string;
  value: (row: Row, index: number) => string | number;
}

/**
 * Exports any module dataset cleanly to `.xlsx` with numeric columns preserved as numbers
 * and auto-fit column widths.
 * Filename: `FARMO_HUB_{NamaModul}_{YYYY-MM-DD}.xlsx`
 */
export function exportDatasetToExcel(
  moduleFileName: string,
  sheetName: string,
  rows: Array<Record<string, string | number>>
): string;
export function exportDatasetToExcel<Row>(
  moduleFileName: string,
  sheetName: string,
  columns: ExportColumnDef<Row>[],
  rows: Row[]
): string;
export function exportDatasetToExcel<Row>(
  moduleFileName: string,
  sheetName: string,
  columnsOrRows: ExportColumnDef<Row>[] | Array<Record<string, string | number>>,
  maybeRows?: Row[]
): string {
  const wb = XLSX.utils.book_new();
  let aoa: Array<Array<string | number>>;

  if (maybeRows !== undefined) {
    const columns = columnsOrRows as ExportColumnDef<Row>[];
    const headers = columns.map((c) => c.header);
    aoa = [
      headers,
      ...maybeRows.map((row, idx) =>
        columns.map((col) => {
          const val = col.value(row, idx);
          return typeof val === 'number' && Number.isFinite(val) ? val : String(val ?? '');
        })
      ),
    ];
  } else {
    const plainRows = columnsOrRows as Array<Record<string, string | number>>;
    const keys = plainRows.length > 0 ? Object.keys(plainRows[0]) : ['Info'];
    aoa =
      plainRows.length > 0
        ? [
            keys,
            ...plainRows.map((row) =>
              keys.map((k) => {
                const val = row[k];
                return typeof val === 'number' && Number.isFinite(val) ? val : String(val ?? '');
              })
            ),
          ]
        : [['Info'], ['Tidak ada data untuk diekspor']];
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const activeFmt = getActiveNumberFormat();
  const currencyFmt = buildExcelNumberFormat(activeFmt.currencyDecimals, 'currency');
  const qtyFmt = buildExcelNumberFormat(activeFmt.quantityDecimals, 'quantity');
  const pctFmt = buildExcelNumberFormat(activeFmt.percentDecimals, 'percent');
  if (ws['!ref']) {
    const range = XLSX.utils.decode_range(ws['!ref']);
    const headersLower: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const hCell = ws[XLSX.utils.encode_cell({ r: range.s.r, c })];
      headersLower[c] = String(hCell?.v || '').toLowerCase();
    }
    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (!cell || cell.t !== 'n' || typeof cell.v !== 'number') continue;
        const h = headersLower[c] || '';
        if (/(%|persen|pct|margin|rasio|share|porsi|zakat)/.test(h)) {
          cell.v = applyRounding(cell.v, activeFmt.percentDecimals, activeFmt.roundingMode);
          cell.z = pctFmt;
        } else if (/(qty|kg|panen|berat|gram|stok|susut|grade|kuantitas)/.test(h)) {
          cell.v = applyRounding(cell.v, activeFmt.quantityDecimals, activeFmt.roundingMode);
          cell.z = qtyFmt;
        } else if (/(rp|harga|total|dibayar|nominal|sisa|tagihan|saldo|omzet|laba|biaya|upah|tarif|modal|debit|kredit|hpp|nilai|penyusutan|piutang|utang)/.test(h)) {
          cell.v = applyRounding(cell.v, activeFmt.currencyDecimals, activeFmt.roundingMode);
          cell.z = currencyFmt;
        }
      }
    }
  }
  autoFitSheetColumns(ws, aoa, 12, 46);
  const safeSheet = sanitizeFileSegment(sheetName).slice(0, 31) || 'DATA';
  XLSX.utils.book_append_sheet(wb, ws, safeSheet);

  const fileName = `FARMO_HUB_${sanitizeFileSegment(moduleFileName)}_${getTodayWIB()}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

/**
 * Builds clean reference blocks from Master Data arrays for Sheet 2 of Excel Templates.
 */
export function buildMasterRefBlock(title: string, items: MasterItem[]): ExcelReferenceBlock {
  return {
    title,
    headers: ['Kode Valid', 'Nama', 'Status'],
    rows: items.map((m) => [m.code, m.name, m.active ? 'Aktif' : 'Nonaktif']),
  };
}

export function buildUnitRefBlock(units: UnitItem[]): ExcelReferenceBlock {
  return {
    title: 'Satuan (Master Data)',
    headers: ['Kode Valid', 'Nama Satuan', 'Simbol'],
    rows: units.filter((u) => u.isActive).map((u) => [u.code, u.name, u.symbol]),
  };
}

export function buildSellerRefBlock(sellers: SellerItem[]): ExcelReferenceBlock {
  return {
    title: 'Penjual (Master Data)',
    headers: ['Kode Valid', 'Nama Penjual', 'Peran'],
    rows: sellers
      .filter((s) => s.isActive)
      .map((s) => [s.code, s.name, s.roleLabel || 'Penjual']),
  };
}
