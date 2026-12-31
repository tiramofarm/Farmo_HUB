import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Calculator,
  Check,
  Coins,
  FileSpreadsheet,
  Hash,
  Percent,
  ReceiptText,
  RotateCcw,
  Save,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type {
  DecimalPrecision,
  NumberFormatSettings,
  Role,
  RoundingMode,
  WorkspaceData,
} from '../types';
import { SPRING_TACTILE } from '../utils/motion';
import {
  applyRounding,
  buildExcelNumberFormat,
  DEFAULT_NUMBER_FORMAT_SETTINGS,
  formatCurrency,
  formatPercent,
  formatQty,
  getInputStep,
  parseLocalizedDecimal,
  sanitizeNumberFormatSettings,
} from '../utils/numberFormatHelper';
import { formatDateID } from '../utils/format';

interface NumberFormatSettingsPageProps {
  data: WorkspaceData;
  role: Role;
  onSaveNumberFormat: (next: NumberFormatSettings) => Promise<void>;
}

const PRECISION_OPTIONS: DecimalPrecision[] = [0, 1, 2, 3];

const ROUNDING_OPTIONS: Array<{
  mode: RoundingMode;
  title: string;
  subtitle: string;
  sampleNote: string;
}> = [
  {
    mode: 'round',
    title: 'Standar (Otomatis)',
    subtitle: 'Pembulatan komersial umum: angka ≥ 5 dibulatkan naik, < 5 turun.',
    sampleNote: '14,375 → 14,38 (2 des)',
  },
  {
    mode: 'floor',
    title: 'Bulatkan ke Bawah (Floor)',
    subtitle: 'Selalu memotong ke nilai bawah terdekat (konservatif untuk perhitungan stok/pendapatan).',
    sampleNote: '14,375 → 14,37 (2 des)',
  },
  {
    mode: 'ceil',
    title: 'Bulatkan ke Atas (Ceil)',
    subtitle: 'Selalu membulatkan naik ke nilai terdekat pada digit desimal terakhir.',
    sampleNote: '14,371 → 14,38 (2 des)',
  },
];

export function NumberFormatSettingsPage({
  data,
  role,
  onSaveNumberFormat,
}: NumberFormatSettingsPageProps) {
  const isReadOnly = role !== 'management';
  const savedSettings = useMemo(
    () => sanitizeNumberFormatSettings(data.numberFormat),
    [data.numberFormat]
  );

  const [draft, setDraft] = useState<NumberFormatSettings>(savedSettings);
  const [saving, setSaving] = useState(false);
  const [sandboxRaw, setSandboxRaw] = useState('21500,754');

  useEffect(() => {
    setDraft(savedSettings);
  }, [savedSettings]);

  const isDirty =
    draft.currencyDecimals !== savedSettings.currencyDecimals ||
    draft.quantityDecimals !== savedSettings.quantityDecimals ||
    draft.percentDecimals !== savedSettings.percentDecimals ||
    draft.roundingMode !== savedSettings.roundingMode;

  const isDefault =
    draft.currencyDecimals === DEFAULT_NUMBER_FORMAT_SETTINGS.currencyDecimals &&
    draft.quantityDecimals === DEFAULT_NUMBER_FORMAT_SETTINGS.quantityDecimals &&
    draft.percentDecimals === DEFAULT_NUMBER_FORMAT_SETTINGS.percentDecimals &&
    draft.roundingMode === DEFAULT_NUMBER_FORMAT_SETTINGS.roundingMode;

  const sandboxValue = useMemo(() => parseLocalizedDecimal(sandboxRaw, 21500.754), [sandboxRaw]);

  // Sample realistic mushroom farm invoice calculation
  const sampleQty = 14.375;
  const sampleUnitPrice = 21500.75;
  const sampleSubtotal = sampleQty * sampleUnitPrice;
  const sampleMarginPct = 12.548;

  const handleSave = async () => {
    if (isReadOnly || saving) return;
    setSaving(true);
    try {
      await onSaveNumberFormat(draft);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = () => {
    if (isReadOnly) return;
    setDraft({
      ...DEFAULT_NUMBER_FORMAT_SETTINGS,
      updatedAt: draft.updatedAt,
      updatedBy: draft.updatedBy,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#54675B] dark:text-[#96B09F]">
            <span>Pengaturan &amp; Tata Kelola</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-[#0B5D2A] dark:text-[#86EFAC]">
              Format Angka &amp; Desimal
            </span>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#111C15] dark:text-white flex items-center gap-2.5">
            <Hash className="w-6 h-6 text-[#0B5D2A] dark:text-[#86EFAC]" />
            Format Angka &amp; Presisi Desimal
          </h1>
          <p className="text-sm text-[#5E7466] dark:text-[#96B09F] max-w-2xl">
            Atur jumlah angka di belakang koma (0, 1, 2, atau 3 desimal) dan mode pembulatan
            terpusat. Seluruh form input, KPI Dashboard, Invoice, Kwitansi, PNG, PDF, dan Export
            Excel langsung mengikuti pengaturan ini secara otomatis.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] text-xs text-[#3C5043] dark:text-[#C5D8CC]">
          <ShieldCheck className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
          <span>Data mentah Firestore tetap disimpan sebagai angka murni (presisi aman)</span>
        </div>
      </header>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Controls */}
        <div className="xl:col-span-7 space-y-5">
          {/* Card 1: 3 Segmented Decimal Controls */}
          <section className="rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] p-5 sm:p-6 shadow-sm space-y-5">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#EDF2EF] dark:border-[#1B2F24]">
              <div>
                <h2 className="text-base font-bold text-[#111C15] dark:text-white">
                  Presisi Angka di Belakang Koma
                </h2>
                <p className="text-xs text-[#5E7466] dark:text-[#96B09F] mt-0.5">
                  Pilih jumlah digit desimal (0 – 3) untuk masing-masing kategori nilai.
                </p>
              </div>
              {isDirty && (
                <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60">
                  Belum Disimpan
                </span>
              )}
            </div>

            {/* 1. Nominal / Uang (Rp) */}
            <PrecisionControlRow
              icon={<Coins className="w-4 h-4" />}
              label="Nominal / Uang (Rp)"
              description="Berlaku pada Harga Satuan, Total Transaksi, KPI Dashboard, Invoice, Kwitansi, Piutang, Profit Sharing, dan Excel."
              value={draft.currencyDecimals}
              disabled={isReadOnly}
              previewText={formatCurrency(21500.754, draft)}
              stepHint={getInputStep(draft.currencyDecimals)}
              onChange={(currencyDecimals) => setDraft((prev) => ({ ...prev, currencyDecimals }))}
            />

            {/* 2. Kuantitas / Berat */}
            <PrecisionControlRow
              icon={<Scale className="w-4 h-4" />}
              label="Kuantitas / Berat (Kg, Baglog, Pack)"
              description="Berlaku pada Qty penjualan, hasil panen harian (Kg), grading A/B/BS, susut, stok gudang, dan laporan produksi."
              value={draft.quantityDecimals}
              disabled={isReadOnly}
              previewText={`${formatQty(14.375, draft)} Kg`}
              stepHint={getInputStep(draft.quantityDecimals)}
              onChange={(quantityDecimals) => setDraft((prev) => ({ ...prev, quantityDecimals }))}
            />

            {/* 3. Persentase (%) */}
            <PrecisionControlRow
              icon={<Percent className="w-4 h-4" />}
              label="Persentase (%)"
              description="Berlaku pada Margin Laba, Porsi Kepemilikan Investor, Zakat, Diskon, Pertumbuhan Bulanan, dan Statistik."
              value={draft.percentDecimals}
              disabled={isReadOnly}
              previewText={formatPercent(12.548, draft)}
              stepHint={getInputStep(draft.percentDecimals)}
              onChange={(percentDecimals) => setDraft((prev) => ({ ...prev, percentDecimals }))}
            />
          </section>

          {/* Card 2: Rounding Mode */}
          <section className="rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] p-5 sm:p-6 shadow-sm space-y-4">
            <div>
              <h2 className="text-base font-bold text-[#111C15] dark:text-white flex items-center gap-2">
                <Calculator className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
                Mode Pembulatan
              </h2>
              <p className="text-xs text-[#5E7466] dark:text-[#96B09F] mt-0.5">
                Menentukan perilaku pembulatan tampilan angka ketika hasil kalkulasi memiliki digit
                melebihi presisi aktif.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {ROUNDING_OPTIONS.map((opt) => {
                const active = draft.roundingMode === opt.mode;
                return (
                  <motion.button
                    key={opt.mode}
                    type="button"
                    disabled={isReadOnly}
                    whileTap={isReadOnly ? undefined : { scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={() => setDraft((prev) => ({ ...prev, roundingMode: opt.mode }))}
                    className={`text-left p-4 rounded-xl border transition-all flex flex-col justify-between gap-2.5 ${
                      active
                        ? 'bg-[#E7F4EC]/70 dark:bg-[#0B5D2A]/25 border-[#0B5D2A] dark:border-[#86EFAC] shadow-sm'
                        : 'bg-[#F8FAF9] dark:bg-[#0A1610] border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/50'
                    } ${isReadOnly ? 'opacity-65 cursor-not-allowed' : 'cursor-pointer'}`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`text-xs font-bold ${
                            active
                              ? 'text-[#0B5D2A] dark:text-[#86EFAC]'
                              : 'text-[#111C15] dark:text-white'
                          }`}
                        >
                          {opt.title}
                        </span>
                        <span
                          className={`w-4 h-4 rounded-full flex items-center justify-center border ${
                            active
                              ? 'bg-[#0B5D2A] dark:bg-[#86EFAC] border-[#0B5D2A] dark:border-[#86EFAC] text-white dark:text-[#07110B]'
                              : 'border-[#C8D4CD] dark:border-[#2C4537]'
                          }`}
                        >
                          {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                        </span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-[#5E7466] dark:text-[#96B09F]">
                        {opt.subtitle}
                      </p>
                    </div>
                    <div className="text-[11px] font-mono tabular-nums px-2 py-1 rounded-lg bg-white/80 dark:bg-[#0F1F17] border border-[#E2E8E5]/80 dark:border-[#1E3328] text-[#3C5043] dark:text-[#C5D8CC]">
                      {opt.sampleNote}
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </section>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] p-4 shadow-sm">
            <div className="text-xs text-[#5E7466] dark:text-[#96B09F]">
              {savedSettings.updatedAt ? (
                <span>
                  Terakhir diperbarui:{' '}
                  <strong className="text-[#111C15] dark:text-white">
                    {formatDateID(savedSettings.updatedAt.slice(0, 10))}
                  </strong>
                </span>
              ) : (
                <span>Menggunakan standar bawaan FARMO HUB (0 / 2 / 2 · Standar)</span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <motion.button
                type="button"
                disabled={isReadOnly || isDefault || saving}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={handleResetDefault}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold border border-[#D4DFD8] dark:border-[#243B2E] text-[#3C5043] dark:text-[#C5D8CC] hover:bg-[#F3F7F4] dark:hover:bg-[#14271D] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Default
              </motion.button>

              <motion.button
                type="button"
                disabled={isReadOnly || saving}
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={handleSave}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-[#0B5D2A] hover:bg-[#094D23] text-white shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </motion.button>
            </div>
          </div>
        </div>

        {/* Right Column: Live Preview Instan */}
        <aside className="xl:col-span-5 space-y-5 xl:sticky xl:top-20">
          {/* Primary Live Preview Card */}
          <section className="rounded-2xl bg-gradient-to-br from-[#07110B] via-[#0B2316] to-[#0B5D2A] text-white p-5 sm:p-6 shadow-md space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#F3B562]" />
                <h2 className="text-sm font-bold tracking-tight">Pratinjau Instan (Live Preview)</h2>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/10 text-[#C6F6D5] border border-white/15">
                {draft.roundingMode === 'round'
                  ? 'Standar'
                  : draft.roundingMode === 'floor'
                    ? 'Floor ↓'
                    : 'Ceil ↑'}
              </span>
            </div>

            {/* 3 Highlight Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-1 gap-2.5">
              <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-[11px] text-[#C5D8CC]">Nominal (Rp)</span>
                <span className="text-base font-extrabold tabular-nums text-white">
                  {formatCurrency(21500.754, draft)}
                </span>
              </div>
              <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-[11px] text-[#C5D8CC]">Kuantitas / Berat</span>
                <span className="text-base font-extrabold tabular-nums text-[#86EFAC]">
                  {formatQty(14.375, draft)} Kg
                </span>
              </div>
              <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span className="text-[11px] text-[#C5D8CC]">Persentase (%)</span>
                <span className="text-base font-extrabold tabular-nums text-[#F3B562]">
                  {formatPercent(sampleMarginPct, draft)}
                </span>
              </div>
            </div>

            {/* Simulated Invoice / Receipt Row */}
            <div className="rounded-xl bg-white text-[#111C15] p-4 space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#54675B]">
                <span className="inline-flex items-center gap-1.5">
                  <ReceiptText className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  Simulasi Baris Invoice &amp; Kwitansi
                </span>
                <span className="text-[#0B5D2A]">A4 / PNG / PDF</span>
              </div>
              <div className="border-t border-[#E2E8E5] pt-2.5 flex items-baseline justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[#111C15]">Jamur Tiram Putih Grade A</div>
                  <div className="text-[11px] text-[#54675B] tabular-nums mt-0.5">
                    {formatQty(sampleQty, draft)} Kg × {formatCurrency(sampleUnitPrice, draft)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-extrabold text-[#0B5D2A] tabular-nums">
                    {formatCurrency(sampleSubtotal, draft)}
                  </div>
                  <div className="text-[10px] text-[#5E7466] tabular-nums">
                    Margin: {formatPercent(sampleMarginPct, draft)}
                  </div>
                </div>
              </div>
            </div>

            {/* Excel Format Preview */}
            <div className="rounded-xl bg-black/25 border border-white/10 p-3.5 space-y-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 font-semibold text-[#C6F6D5]">
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Format Sel Export Excel (.xlsx)
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-[10px] text-[#D8E7DD]">
                <div>
                  <span className="text-white/60 block">Uang</span>
                  {buildExcelNumberFormat(draft.currencyDecimals, 'currency').split(';')[0]}
                </div>
                <div>
                  <span className="text-white/60 block">Qty</span>
                  {buildExcelNumberFormat(draft.quantityDecimals, 'quantity')}
                </div>
                <div>
                  <span className="text-white/60 block">Persen</span>
                  {buildExcelNumberFormat(draft.percentDecimals, 'percent')}
                </div>
              </div>
            </div>
          </section>

          {/* Interactive Number Tester */}
          <section className="rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#54675B] dark:text-[#96B09F]">
                Uji Coba Angka Bebas (Koma / Titik)
              </h3>
              <span className="text-[11px] font-mono text-[#0B5D2A] dark:text-[#86EFAC] tabular-nums">
                Number: {sandboxValue}
              </span>
            </div>
            <input
              type="text"
              inputMode="decimal"
              value={sandboxRaw}
              onChange={(e) => setSandboxRaw(e.target.value)}
              placeholder="Ketik angka, misal: 21500,754 atau 14.375"
              className="w-full px-3.5 py-2.5 rounded-xl text-sm font-mono tabular-nums bg-[#F8FAF9] dark:bg-[#0A1610] border border-[#D4DFD8] dark:border-[#243B2E] text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/40"
            />
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0A1610] p-2.5 border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="text-[10px] text-[#5E7466] dark:text-[#96B09F]">Rupiah</div>
                <div className="text-xs font-bold text-[#111C15] dark:text-white tabular-nums mt-0.5 break-all">
                  {formatCurrency(sandboxValue, draft)}
                </div>
              </div>
              <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0A1610] p-2.5 border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="text-[10px] text-[#5E7466] dark:text-[#96B09F]">Kuantitas</div>
                <div className="text-xs font-bold text-[#111C15] dark:text-white tabular-nums mt-0.5 break-all">
                  {formatQty(sandboxValue, draft)}
                </div>
              </div>
              <div className="rounded-xl bg-[#F4F7F5] dark:bg-[#0A1610] p-2.5 border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="text-[10px] text-[#5E7466] dark:text-[#96B09F]">Persen</div>
                <div className="text-xs font-bold text-[#111C15] dark:text-white tabular-nums mt-0.5 break-all">
                  {formatPercent(sandboxValue, draft)}
                </div>
              </div>
            </div>
            <p className="text-[11px] text-[#5E7466] dark:text-[#96B09F]">
              Pembulatan mentah:{' '}
              <span className="font-mono tabular-nums text-[#111C15] dark:text-white">
                {applyRounding(sandboxValue, draft.quantityDecimals, draft.roundingMode)}
              </span>{' '}
              · Input mendukung tanda koma (<code>,</code>) maupun titik (<code>.</code>) dari
              keyboard HP &amp; laptop.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}

interface PrecisionControlRowProps {
  icon: React.ReactNode;
  label: string;
  description: string;
  value: DecimalPrecision;
  previewText: string;
  stepHint: string;
  disabled?: boolean;
  onChange: (next: DecimalPrecision) => void;
}

function PrecisionControlRow({
  icon,
  label,
  description,
  value,
  previewText,
  stepHint,
  disabled,
  onChange,
}: PrecisionControlRowProps) {
  return (
    <div className="rounded-xl bg-[#F8FAF9] dark:bg-[#0A1610] border border-[#E2E8E5] dark:border-[#1E3328] p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          <div className="w-8 h-8 rounded-lg bg-[#E7F4EC] dark:bg-[#0B5D2A]/30 text-[#0B5D2A] dark:text-[#86EFAC] flex items-center justify-center shrink-0 mt-0.5">
            {icon}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#111C15] dark:text-white">{label}</h3>
            <p className="text-xs text-[#5E7466] dark:text-[#96B09F] mt-0.5 leading-relaxed">
              {description}
            </p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-xs font-extrabold tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] bg-[#E7F4EC] dark:bg-[#0B5D2A]/25 px-2.5 py-1 rounded-lg">
            {previewText}
          </div>
          <div className="text-[10px] font-mono text-[#6B7E72] dark:text-[#8AA394] mt-1">
            step=&quot;{stepHint}&quot;
          </div>
        </div>
      </div>

      {/* Segmented Control 0 | 1 | 2 | 3 */}
      <div
        role="radiogroup"
        aria-label={label}
        className="grid grid-cols-4 gap-1.5 p-1 rounded-xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328]"
      >
        {PRECISION_OPTIONS.map((opt) => {
          const active = value === opt;
          return (
            <motion.button
              key={opt}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              whileTap={disabled ? undefined : { scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={() => onChange(opt)}
              className={`py-2 px-2 rounded-lg text-xs font-bold tabular-nums transition-all ${
                active
                  ? 'bg-[#0B5D2A] text-white shadow-sm'
                  : 'text-[#3C5043] dark:text-[#B8CEC0] hover:bg-[#F1F6F3] dark:hover:bg-[#14271D]'
              } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              {opt} Desimal
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}
