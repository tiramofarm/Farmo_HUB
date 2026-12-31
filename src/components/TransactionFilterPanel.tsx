import { useMemo } from 'react';
import type { Role, TxCode } from '../types';
import { useDataSync } from '../context/DataSyncContext';
import type { SearchableOption } from './SearchableDropdown';
import {
  CompactFilterToolbar,
  type CompactSortOption,
  type FilterFieldConfig,
} from './CompactFilterToolbar';

export type TxSortPreset =
  | 'default'
  | 'date_asc'
  | 'amount_desc'
  | 'amount_asc'
  | 'code_asc'
  | 'code_desc'
  | 'party_asc'
  | 'party_desc';

export type TxPostingFilter = 'ALL' | 'posted' | 'draft';

export interface TransactionFilterState {
  search: string;
  sortPreset: TxSortPreset;
  txType: string; // 'ALL' | TxCode
  paymentStatus: string; // 'ALL' | paymentStatus name/id
  cycle: string; // 'ALL' | cycle code
  postingStatus: TxPostingFilter;
  dateFrom: string; // '' | YYYY-MM-DD
  dateTo: string; // '' | YYYY-MM-DD
}

export const DEFAULT_TX_FILTER: TransactionFilterState = {
  search: '',
  sortPreset: 'default',
  txType: 'ALL',
  paymentStatus: 'ALL',
  cycle: 'ALL',
  postingStatus: 'ALL',
  dateFrom: '',
  dateTo: '',
};

const VALID_TX_CODES = new Set<string>([
  'PJL',
  'OPX',
  'CPX',
  'MDL',
  'PMD',
  'UTG',
  'PTG',
  'KSB',
  'REK',
]);

const FALLBACK_TX_CODES: Array<{ code: TxCode; label: string }> = [
  { code: 'PJL', label: 'PJL — Penjualan' },
  { code: 'OPX', label: 'OPX — Pengeluaran OPEX' },
  { code: 'CPX', label: 'CPX — Pengeluaran CAPEX' },
  { code: 'MDL', label: 'MDL — Setoran Modal' },
  { code: 'PMD', label: 'PMD — Pengembalian Modal / Bagi Hasil' },
  { code: 'UTG', label: 'UTG — Utang' },
  { code: 'PTG', label: 'PTG — Piutang' },
  { code: 'KSB', label: 'KSB — Kasbon' },
  { code: 'REK', label: 'REK — Penyesuaian Rekonsiliasi' },
];

export const TX_SORT_PRESET_OPTIONS: ReadonlyArray<CompactSortOption & { value: TxSortPreset }> = [
  { value: 'default', label: 'Tanggal Terbaru', subtitle: 'Urutan kronologis terbaru' },
  { value: 'date_asc', label: 'Tanggal Terlama', subtitle: 'Kronologis awal ke akhir' },
  { value: 'amount_desc', label: 'Nominal Tertinggi', subtitle: 'Nilai transaksi terbesar dulu' },
  { value: 'amount_asc', label: 'Nominal Terendah', subtitle: 'Nilai transaksi terkecil dulu' },
  { value: 'code_asc', label: 'Kode / ID (A–Z)', subtitle: 'Urutan naik nomor transaksi' },
  { value: 'code_desc', label: 'Kode / ID (Z–A)', subtitle: 'Urutan turun nomor transaksi' },
  {
    value: 'party_asc',
    label: 'Pihak Terkait (A–Z)',
    subtitle: 'Pelanggan / Vendor abjad A–Z',
  },
  {
    value: 'party_desc',
    label: 'Pihak Terkait (Z–A)',
    subtitle: 'Pelanggan / Vendor abjad Z–A',
  },
];

const POSTING_STATUS_OPTIONS: SearchableOption[] = [
  { value: 'ALL', label: 'Semua Status Posting' },
  { value: 'posted', label: 'Sudah Diposting', subtitle: 'Sudah masuk ke Jurnal Umum' },
  { value: 'draft', label: 'Draft / Belum Diposting', subtitle: 'Belum diposting atau nonaktif' },
];

interface TransactionFilterPanelProps {
  filters: TransactionFilterState;
  onChange: (next: TransactionFilterState) => void;
  onReset: () => void;
  filteredCount: number;
  totalCount: number;
  role: Role;
}

export function TransactionFilterPanel({
  filters,
  onChange,
  onReset,
  filteredCount,
  totalCount,
  role,
}: TransactionFilterPanelProps) {
  const { getActiveByKind } = useDataSync();

  const txTypeOptions = useMemo<SearchableOption[]>(() => {
    const activeTypes = getActiveByKind('txType').filter((m) =>
      VALID_TX_CODES.has(m.code.toUpperCase())
    );
    const base =
      activeTypes.length > 0
        ? activeTypes.map((m) => ({
            code: m.code.toUpperCase() as TxCode,
            label: `${m.code.toUpperCase()} — ${m.name}`,
          }))
        : FALLBACK_TX_CODES;

    const scoped =
      role === 'pengelola'
        ? base.filter((c) => c.code === 'PJL' || c.code === 'OPX')
        : base;

    return [
      { value: 'ALL', label: 'Semua Jenis' },
      ...scoped.map((c) => ({
        value: c.code,
        label: c.label,
        badge: c.code,
      })),
    ];
  }, [getActiveByKind, role]);

  const paymentStatusOptions = useMemo<SearchableOption[]>(() => {
    const activeStatuses = getActiveByKind('paymentStatus').filter((s) => {
      const n = s.name.trim().toLowerCase();
      return !n.includes('gratis') && !n.includes('sampel');
    });
    const semanticBase: SearchableOption[] = [
      { value: 'ALL', label: 'Semua Status Bayar' },
      { value: 'NORM:LUNAS', label: 'Lunas', badge: 'LUNAS', keywords: 'lunas paid settled dibayar' },
      {
        value: 'NORM:SEBAGIAN',
        label: 'Sebagian (DP)',
        badge: 'DP',
        keywords: 'sebagian partial dp cicil',
      },
      {
        value: 'NORM:BELUM_LUNAS',
        label: 'Piutang / Belum Lunas',
        badge: 'TEMPO',
        keywords: 'piutang utang tempo belum lunas unpaid',
      },
    ];
    const customMasters = activeStatuses
      .filter((s) => {
        const lower = s.name.trim().toLowerCase();
        return (
          lower !== 'lunas' &&
          lower !== 'sebagian' &&
          lower !== 'sebagian (dp)' &&
          lower !== 'belum lunas' &&
          lower !== 'piutang' &&
          lower !== 'piutang / belum lunas'
        );
      })
      .map((s) => ({
        value: s.id,
        label: s.name,
        badge: String(s.meta.stateGroup || s.code),
        keywords: `${s.code} ${s.name} ${String(s.meta.stateGroup || '')}`,
      }));
    return [...semanticBase, ...customMasters];
  }, [getActiveByKind]);

  const cycleOptions = useMemo<SearchableOption[]>(() => {
    const activeCycles = getActiveByKind('cycle');
    return [
      { value: 'ALL', label: 'Semua Siklus' },
      ...activeCycles.map((c) => ({
        value: c.code,
        label: c.name && c.name !== c.code ? `${c.code} — ${c.name}` : c.code,
        badge: c.code,
        keywords: `${c.code} ${c.name} ${c.id}`,
      })),
    ];
  }, [getActiveByKind]);

  const filterFields = useMemo<FilterFieldConfig[]>(
    () => [
      {
        key: 'txType',
        label: 'Jenis Transaksi',
        type: 'select',
        placeholder: 'Semua Jenis',
        searchPlaceholder: 'Cari jenis transaksi...',
        options: txTypeOptions,
      },
      {
        key: 'paymentStatus',
        label: 'Status Pembayaran',
        type: 'select',
        placeholder: 'Semua Status Bayar',
        searchPlaceholder: 'Cari status pembayaran...',
        options: paymentStatusOptions,
      },
      {
        key: 'cycle',
        label: 'Siklus Produksi',
        type: 'select',
        placeholder: 'Semua Siklus',
        searchPlaceholder: 'Cari siklus produksi...',
        options: cycleOptions,
      },
      {
        key: 'postingStatus',
        label: 'Status Posting',
        type: 'select',
        placeholder: 'Semua Status Posting',
        searchable: false,
        options: POSTING_STATUS_OPTIONS,
      },
    ],
    [txTypeOptions, paymentStatusOptions, cycleOptions]
  );

  return (
    <CompactFilterToolbar
      ariaLabel="Panel Filter Lanjutan Daftar Transaksi"
      search={filters.search}
      onSearchChange={(search) => onChange({ ...filters, search })}
      searchPlaceholder="Cari kode, nama transaksi, pihak terkait, siklus..."
      sortOptions={TX_SORT_PRESET_OPTIONS}
      sortValue={filters.sortPreset}
      defaultSortValue="default"
      onSortChange={(val) => onChange({ ...filters, sortPreset: val as TxSortPreset })}
      filters={filterFields}
      values={{
        txType: filters.txType,
        paymentStatus: filters.paymentStatus,
        cycle: filters.cycle,
        postingStatus: filters.postingStatus,
      }}
      onApplyAll={({ values: next, dateFrom, dateTo }) =>
        onChange({
          ...filters,
          txType: next.txType ?? 'ALL',
          paymentStatus: next.paymentStatus ?? 'ALL',
          cycle: next.cycle ?? 'ALL',
          postingStatus: (next.postingStatus as TxPostingFilter) ?? 'ALL',
          dateFrom,
          dateTo,
        })
      }
      onResetFilters={onReset}
      showDateRange
      dateFrom={filters.dateFrom}
      dateTo={filters.dateTo}
      onDateRangeChange={({ dateFrom, dateTo }) =>
        onChange({ ...filters, dateFrom, dateTo })
      }
      resultCount={filteredCount}
      totalCount={totalCount}
      countLabel="transaksi"
    />
  );
}
