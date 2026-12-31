export type PrintPaperSize = 'A4' | 'A5' | 'Letter';
export type PrintOrientation = 'portrait' | 'landscape';

export interface PrintColumn {
  key: string;
  label: string;
  align?: 'left' | 'center' | 'right';
  numeric?: boolean;
  width?: string;
}

export interface PrintSummaryItem {
  label: string;
  value: string;
  emphasis?: 'normal' | 'positive' | 'negative' | 'accent';
}

export interface PrintDetailField {
  label: string;
  value: string;
  mono?: boolean;
}

export interface PrintSignatureBlock {
  leftTitle: string;
  leftName?: string;
  rightTitle: string;
  rightName?: string;
}

export interface PrintQrisBlock {
  payload: string;
  amount: number;
  merchantName: string;
  bankLabel: string;
  status: 'UNPAID' | 'LUNAS';
}

export interface PrintDocumentConfig {
  /** Main document title (e.g., "Laporan Daftar Transaksi", "Slip Upah Pekerja") */
  title: string;
  /** Optional subtitle / module description */
  subtitle?: string;
  /** Active filter / period metadata displayed in header */
  periodLabel?: string;
  /** Default paper size */
  paperSize?: PrintPaperSize;
  /** Default orientation */
  orientation?: PrintOrientation;
  /** Document mode: table report or single-record detail slip/receipt */
  mode: 'table' | 'detail';
  /** Optional KPI/summary strip shown above table or detail */
  summaryCards?: PrintSummaryItem[];
  /** Optional key-value metadata grid for single-record detail documents */
  detailFields?: PrintDetailField[];
  /** Table columns (used in table mode or line-items in detail mode) */
  columns?: PrintColumn[];
  /** Table rows matching column keys */
  rows?: Array<Record<string, string | number>>;
  /** Optional totals row / footer summary lines */
  totals?: PrintSummaryItem[];
  /** Optional official status stamp badge (e.g., LUNAS / PIUTANG / UTANG) */
  statusStamp?: {
    label: string;
    tone: 'green' | 'amber' | 'red';
  };
  /** Optional dynamic QRIS payment block (auto-hidden when LUNAS) */
  qrisBlock?: PrintQrisBlock;
  /** Optional notes block */
  notes?: string;
  /** Optional official signature area (Dibuat Oleh / Disetujui Oleh) */
  signatures?: PrintSignatureBlock;
}
