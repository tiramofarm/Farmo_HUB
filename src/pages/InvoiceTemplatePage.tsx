import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarClock,
  FileText,
  ImageDown,
  Palette,
  Phone,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  ConsolidatedInvoice,
  DocumentTemplateSettings,
  InvoiceSettlementStatus,
  InvoiceTemplateSettings,
  WorkspaceData,
} from '../types';
import { useDataSync } from '../context/DataSyncContext';
import { formatDateID, formatIDR, formatNumber, getTodayWIB } from '../utils/format';
import {
  createDefaultInvoiceTemplate,
  mergeInvoiceTemplate,
  normalizePublicImageUrl,
} from '../utils/templateDefaults';
import { generateConsolidatedInvoicePNG } from '../utils/exportTools';
import { SPRING_TACTILE } from '../utils/motion';
import { RippleButton } from '../components/RippleButton';
import { notify } from '../components/ToastHost';

interface InvoiceTemplatePageProps {
  data: WorkspaceData;
  onSaveTemplate: (template: InvoiceTemplateSettings) => Promise<void>;
}

const COLOR_PRESETS = [
  { label: 'Emerald Dark', headerBg: '#07110B', accent: '#0B5D2A', secondary: '#D98A36' },
  { label: 'Forest Slate', headerBg: '#0F241D', accent: '#146C43', secondary: '#C9892C' },
  { label: 'Deep Navy', headerBg: '#0D1B2A', accent: '#1D4ED8', secondary: '#D97706' },
  { label: 'Charcoal Gold', headerBg: '#18181B', accent: '#15803D', secondary: '#CA8A04' },
];

export function InvoiceTemplatePage({ data, onSaveTemplate }: InvoiceTemplatePageProps) {
  const { invoiceTemplate, documentTemplate } = useDataSync();
  const [draft, setDraft] = useState<InvoiceTemplateSettings>(() =>
    mergeInvoiceTemplate(invoiceTemplate, data.settings)
  );
  const [previewMode, setPreviewMode] = useState<'pdf' | 'png'>('pdf');
  const [sampleStatus, setSampleStatus] = useState<InvoiceSettlementStatus>('PIUTANG');
  const [saving, setSaving] = useState(false);
  const [testingPng, setTestingPng] = useState(false);

  useEffect(() => {
    setDraft(mergeInvoiceTemplate(invoiceTemplate, data.settings));
  }, [invoiceTemplate, data.settings]);

  const today = getTodayWIB();

  const sampleInvoice = useMemo<ConsolidatedInvoice>(() => {
    const isPaid = sampleStatus === 'LUNAS';
    const total = 480000;
    return {
      id: 'inv-preview-sample',
      invoiceNumber: `INV/${data.settings.invoicePrefix || 'TF'}/${today.slice(0, 4)}/${today.slice(5, 7)}/001`,
      sequenceNumber: 1,
      periodKey: today.slice(0, 7),
      pelangganId: 'sample-cust',
      customerName: 'Terra',
      customerPhone: '0812-3456-7890',
      dateFrom: `${today.slice(0, 7)}-01`,
      dateTo: today,
      issueDate: today,
      dueDate: today,
      issuedAt: new Date().toISOString(),
      issuedBy: 'preview',
      paidAt: isPaid ? new Date().toISOString() : undefined,
      transactionIds: ['sample-1'],
      sourceTransactionIds: ['sample-1'],
      penjualIds: ['seller-1'],
      sellerNames: ['Budi Santoso'],
      items: [
        {
          txId: 'sample-1',
          txNumber: 'PJL-001',
          date: today,
          description: '',
          productName: 'Jamur Tiram Coklat Segar',
          quantity: 24,
          unit: 'Kg',
          unitPrice: 15000,
          subtotal: 360000,
          paidAmount: isPaid ? 360000 : 0,
          paymentStatus: isPaid ? 'Lunas' : 'Belum Lunas',
          sellerName: 'Budi Santoso',
        },
        {
          txId: 'sample-2',
          txNumber: 'PJL-002',
          date: today,
          description: '',
          productName: 'Jamur Tiram Putih Grade A',
          quantity: 8,
          unit: 'Kg',
          unitPrice: 15000,
          subtotal: 120000,
          paidAmount: isPaid ? 120000 : 0,
          paymentStatus: isPaid ? 'Lunas' : 'Belum Lunas',
          sellerName: 'Budi Santoso',
        },
      ],
      totalAmount: total,
      paidAmount: isPaid ? total : 0,
      remainingAmount: isPaid ? 0 : total,
      settlementStatus: sampleStatus,
      paymentStatus: isPaid ? 'Lunas' : 'Belum Lunas',
      paymentMethod: 'Transfer',
      notes: 'Pengiriman pagi kumbung 1 — kondisi segar.',
      createdBy: 'preview',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  }, [data.settings.invoicePrefix, sampleStatus, today]);

  const updateField = <K extends keyof InvoiceTemplateSettings>(
    key: K,
    value: InvoiceTemplateSettings[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveTemplate(draft);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setDraft(createDefaultInvoiceTemplate(data.settings));
    notify.info('Draft dikembalikan ke Template Default. Klik Simpan untuk menerapkan.');
  };

  const handleTestPng = async () => {
    setTestingPng(true);
    try {
      const fileName = await generateConsolidatedInvoicePNG(
        sampleInvoice,
        data,
        draft,
        documentTemplate
      );
      notify.success(`Tes PNG (${fileName}) berhasil diunduh.`);
    } catch {
      notify.error('Gagal membuat pratinjau PNG.');
    } finally {
      setTestingPng(false);
    }
  };

  const resolvedPaymentText = draft.paymentInfoText.trim() || data.settings.bankAccount || '-';
  const effectiveDocKop: DocumentTemplateSettings = documentTemplate;
  const logoSrc = normalizePublicImageUrl(effectiveDocKop.logoUrl);

  const isLightHeader = draft.headerStyle === 'light-classic' || draft.headerStyle === 'minimal';
  const isMinimalHeader = draft.headerStyle === 'minimal';

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-[#F2F6F4] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328]">
            <button
              type="button"
              onClick={() => setPreviewMode('pdf')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                previewMode === 'pdf'
                  ? 'bg-[#0B5D2A] text-white shadow-xs'
                  : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              Preview PDF ({draft.pdfPaperSize})
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode('png')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                previewMode === 'png'
                  ? 'bg-[#0B5D2A] text-white shadow-xs'
                  : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
              }`}
            >
              <ImageDown className="w-3.5 h-3.5" />
              Preview PNG ({draft.pngWidth}px · {draft.pngScale}x)
            </button>
          </div>

          <div className="inline-flex p-1 rounded-xl bg-[#F2F6F4] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328]">
            {(['PIUTANG', 'LUNAS'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setSampleStatus(st)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                  sampleStatus === st
                    ? st === 'LUNAS'
                      ? 'bg-[#0B5D2A] text-white'
                      : 'bg-[#D98A36] text-white'
                    : 'text-[#54675B] dark:text-[#96B09F]'
                }`}
              >
                Simulasi {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#3C5043] dark:text-[#B8CEC0] hover:border-[#0B5D2A]/50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset ke Default
          </motion.button>

          <RippleButton
            type="button"
            variant="secondary"
            disabled={testingPng}
            onClick={handleTestPng}
            className="px-3.5 py-2 text-xs"
          >
            <ImageDown className="w-3.5 h-3.5 text-[#D98A36]" />
            {testingPng ? 'Membuat PNG...' : 'Tes Download PNG'}
          </RippleButton>

          <RippleButton
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-2 text-xs"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Menyimpan...' : 'Simpan Template Invoice'}
          </RippleButton>
        </div>
      </div>

      {/* Split View: Controls Left + Live Preview Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Settings Form */}
        <div className="lg:col-span-5 space-y-4">
          {/* 1. Ukuran & Kualitas Output */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Ukuran &amp; Kualitas Output (PDF &amp; PNG)
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Ukuran Kertas PDF
                </label>
                <select
                  value={draft.pdfPaperSize}
                  onChange={(e) =>
                    updateField('pdfPaperSize', e.target.value as InvoiceTemplateSettings['pdfPaperSize'])
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                >
                  <option value="A4">A4 (210 × 297 mm)</option>
                  <option value="A5">A5 (148 × 210 mm)</option>
                  <option value="Letter">Letter (216 × 279 mm)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Orientasi PDF
                </label>
                <select
                  value={draft.pdfOrientation}
                  onChange={(e) =>
                    updateField(
                      'pdfOrientation',
                      e.target.value as InvoiceTemplateSettings['pdfOrientation']
                    )
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                >
                  <option value="portrait">Portrait (Tegak)</option>
                  <option value="landscape">Landscape (Mendatar)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Lebar Kanvas PNG
                </label>
                <select
                  value={draft.pngWidth}
                  onChange={(e) =>
                    updateField('pngWidth', Number(e.target.value) as InvoiceTemplateSettings['pngWidth'])
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                >
                  <option value={1080}>1080 px (WA Ringan)</option>
                  <option value={1200}>1200 px (Standar HD)</option>
                  <option value={1600}>1600 px (Ultra Tajam)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Skala Ketajaman PNG
                </label>
                <select
                  value={draft.pngScale}
                  onChange={(e) =>
                    updateField('pngScale', Number(e.target.value) as InvoiceTemplateSettings['pngScale'])
                  }
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                >
                  <option value={2}>2x Retina (Cepat)</option>
                  <option value={3}>3x Ultra Crisp</option>
                </select>
              </div>
            </div>
          </div>

          {/* 2. Gaya Header & Warna */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
                <Palette className="w-3.5 h-3.5" />
                Gaya Header &amp; Warna
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'dark-banner', label: 'Dark Banner' },
                  { id: 'light-classic', label: 'Light Classic' },
                  { id: 'minimal', label: 'Minimal' },
                ] as const
              ).map((styleOpt) => (
                <button
                  key={styleOpt.id}
                  type="button"
                  onClick={() => updateField('headerStyle', styleOpt.id)}
                  className={`px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                    draft.headerStyle === styleOpt.id
                      ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                      : 'bg-[#F6F8F7] dark:bg-[#0B1711] text-[#3C5043] dark:text-[#B8CEC0] border-[#DCE5E0] dark:border-[#1E3328] hover:border-[#0B5D2A]/50'
                  }`}
                >
                  {styleOpt.label}
                </button>
              ))}
            </div>

            {/* Use Document Template Kop Switch */}
            <label className="flex items-start justify-between gap-3 p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-[#111C15] dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#D98A36]" />
                  Gunakan Kop Surat dari Template Dokumen
                </div>
                <div className="text-[11px] text-[#54675B] dark:text-[#96B09F] mt-0.5">
                  Sinkronkan logo, nama usaha, alamat, dan kontak dari sub-menu Template Dokumen.
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.useDocumentTemplateKop}
                onChange={(e) => updateField('useDocumentTemplateKop', e.target.checked)}
                className="mt-1 h-4 w-4 accent-[#0B5D2A] rounded"
              />
            </label>

            {/* Color Pickers */}
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10.5px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                  Header BG
                </label>
                <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328]">
                  <input
                    type="color"
                    value={draft.headerBgColor}
                    onChange={(e) => updateField('headerBgColor', e.target.value)}
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="text-[11px] font-mono text-[#111C15] dark:text-white uppercase">
                    {draft.headerBgColor}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-[10.5px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                  Warna Aksen
                </label>
                <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328]">
                  <input
                    type="color"
                    value={draft.accentColor}
                    onChange={(e) => updateField('accentColor', e.target.value)}
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="text-[11px] font-mono text-[#111C15] dark:text-white uppercase">
                    {draft.accentColor}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-[10.5px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                  Aksen Kedua
                </label>
                <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328]">
                  <input
                    type="color"
                    value={draft.secondaryAccentColor}
                    onChange={(e) => updateField('secondaryAccentColor', e.target.value)}
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="text-[11px] font-mono text-[#111C15] dark:text-white uppercase">
                    {draft.secondaryAccentColor}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {COLOR_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      headerBgColor: p.headerBg,
                      accentColor: p.accent,
                      secondaryAccentColor: p.secondary,
                    }))
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10.5px] font-semibold bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#3C5043] dark:text-[#B8CEC0] hover:border-[#0B5D2A]"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: p.headerBg }}
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: p.accent }}
                  />
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* 3. Visibilitas Elemen */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
              Visibilitas Elemen Invoice
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(
                [
                  ['showLogo', 'Tampilkan Logo'],
                  ['showAddressInHeader', 'Alamat di Header'],
                  ['showDueDate', 'Tanggal Jatuh Tempo'],
                  ['showDueDateWarningBadge', 'Badge Peringatan Tempo'],
                  ['showSellerName', 'Nama Penjual'],
                  ['showPaymentStatusBadge', 'Badge Status Bayar'],
                  ['showPaymentInfo', 'Info Transfer / Bank'],
                  ['showWatermark', 'Watermark LUNAS'],
                  ['showSignature', 'Kolom Tanda Tangan'],
                ] as const
              ).map(([field, label]) => (
                <label
                  key={field}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] text-xs font-medium text-[#111C15] dark:text-[#D1E3D8] cursor-pointer"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(draft[field])}
                    onChange={(e) => updateField(field, e.target.checked)}
                    className="h-4 w-4 accent-[#0B5D2A] rounded"
                  />
                </label>
              ))}
            </div>

            {draft.showSignature && (
              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#E2E8E5] dark:border-[#1E3328]">
                <div>
                  <label className="block text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                    Label TTD Kiri
                  </label>
                  <input
                    type="text"
                    value={draft.signatureLabelLeft}
                    onChange={(e) => updateField('signatureLabelLeft', e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                    Label TTD Kanan
                  </label>
                  <input
                    type="text"
                    value={draft.signatureLabelRight}
                    onChange={(e) => updateField('signatureLabelRight', e.target.value)}
                    className="w-full px-3 py-1.5 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 4. Teks Kustom & Rekening */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
              Teks Kustom &amp; Informasi Pembayaran
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Judul Invoice
                </label>
                <input
                  type="text"
                  value={draft.invoiceTitle}
                  onChange={(e) => updateField('invoiceTitle', e.target.value)}
                  placeholder="INVOICE PENJUALAN"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Label Penerima Tagihan
                </label>
                <input
                  type="text"
                  value={draft.billToLabel}
                  onChange={(e) => updateField('billToLabel', e.target.value)}
                  placeholder="Tagihan Kepada"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                Informasi Rekening / Pembayaran (kosongkan untuk memakai default Workspace)
              </label>
              <textarea
                rows={2}
                value={draft.paymentInfoText}
                onChange={(e) => updateField('paymentInfoText', e.target.value)}
                placeholder={data.settings.bankAccount || 'BCA 1234567890 a.n. Tiramo Farm'}
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                Pesan Footer Invoice
              </label>
              <input
                type="text"
                value={draft.footerNote}
                onChange={(e) => updateField('footerNote', e.target.value)}
                placeholder="Terima kasih atas kepercayaan Anda."
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                Syarat &amp; Ketentuan (Opsional)
              </label>
              <textarea
                rows={2}
                value={draft.termsAndConditions}
                onChange={(e) => updateField('termsAndConditions', e.target.value)}
                placeholder="Contoh: Komplain kualitas produk maksimal 1x24 jam setelah pengiriman."
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
          </div>
        </div>

        {/* Right Column: Sticky Live Preview */}
        <div className="lg:col-span-7 lg:sticky lg:top-20">
          <div className="bg-[#EEF3F0] dark:bg-[#09140E] border border-[#DCE5E0] dark:border-[#1E3328] rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-3">
              <span>
                Live Preview · {previewMode === 'pdf' ? `PDF ${draft.pdfPaperSize} (${draft.pdfOrientation})` : `PNG WhatsApp ${draft.pngWidth}px (${draft.pngScale}x)`}
              </span>
              <span className="font-mono tabular-nums">{sampleInvoice.invoiceNumber}</span>
            </div>

            <div
              className={`relative mx-auto bg-white text-[#111C15] rounded-2xl border border-[#DCE5E0] shadow-md overflow-hidden transition-all ${
                previewMode === 'png'
                  ? 'max-w-[680px]'
                  : draft.pdfOrientation === 'landscape'
                    ? 'max-w-full'
                    : 'max-w-[640px]'
              }`}
            >
              {/* Watermark LUNAS */}
              {draft.showWatermark && sampleStatus === 'LUNAS' && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-10"
                >
                  <div
                    className="text-6xl font-black tracking-[0.25em] uppercase -rotate-24 border-4 px-6 py-2 rounded-2xl opacity-15"
                    style={{ color: draft.accentColor, borderColor: draft.accentColor }}
                  >
                    LUNAS
                  </div>
                </div>
              )}

              {/* Header */}
              {draft.useDocumentTemplateKop ? (
                <div
                  className="p-5 bg-white"
                  style={{
                    borderBottom: effectiveDocKop.showDividerLine
                      ? `2px ${effectiveDocKop.dividerStyle} ${effectiveDocKop.dividerColor}`
                      : '1px solid #E2E8E5',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div
                      className={`flex items-center gap-3.5 ${
                        effectiveDocKop.logoPosition === 'right' ? 'flex-row-reverse' : ''
                      }`}
                    >
                      {draft.showLogo && effectiveDocKop.showLogo && (
                        <img
                          src={logoSrc}
                          alt={effectiveDocKop.companyName}
                          style={{
                            width: Math.min(64, effectiveDocKop.logoSizePx),
                            height: Math.min(64, effectiveDocKop.logoSizePx),
                          }}
                          className="object-contain rounded-xl bg-white p-1 border border-[#E2E8E5] shrink-0"
                        />
                      )}
                      <div>
                        <div
                          className="font-extrabold text-base tracking-tight"
                          style={{ color: effectiveDocKop.companyNameColor }}
                        >
                          {effectiveDocKop.companyName}
                        </div>
                        {effectiveDocKop.tagline && (
                          <div className="text-[11px] font-medium text-[#54675B]">
                            {effectiveDocKop.tagline}
                          </div>
                        )}
                        {draft.showAddressInHeader && (effectiveDocKop.address || effectiveDocKop.phone) && (
                          <div className="text-[10.5px] text-[#627569] mt-0.5">
                            {[effectiveDocKop.address, effectiveDocKop.phone, effectiveDocKop.email]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <div
                        className="text-xs font-extrabold uppercase tracking-wider"
                        style={{ color: draft.accentColor }}
                      >
                        {draft.invoiceTitle}
                      </div>
                      <div className="font-mono text-xs font-bold text-[#111C15] mt-0.5">
                        {sampleInvoice.invoiceNumber}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className="p-5 flex flex-wrap items-center justify-between gap-4"
                  style={{
                    backgroundColor: isLightHeader ? '#FFFFFF' : draft.headerBgColor,
                    color: isLightHeader ? '#111C15' : '#FFFFFF',
                    borderBottom: isMinimalHeader
                      ? `2px solid ${draft.accentColor}`
                      : isLightHeader
                        ? `1px solid #E2E8E5`
                        : 'none',
                  }}
                >
                  <div className="flex items-center gap-3">
                    {draft.showLogo && (
                      <div
                        className={`w-12 h-12 rounded-xl flex items-center justify-center p-1.5 shrink-0 ${
                          isLightHeader ? 'bg-[#F6F8F7] border border-[#E2E8E5]' : 'bg-white'
                        }`}
                      >
                        <img
                          src={logoSrc}
                          alt="Logo"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    )}
                    <div>
                      <div className="font-extrabold text-base tracking-tight">
                        FARMO{' '}
                        <span style={{ color: draft.secondaryAccentColor }}>HUB</span>
                      </div>
                      <div
                        className="text-xs font-semibold"
                        style={{
                          color: isLightHeader ? draft.accentColor : draft.secondaryAccentColor,
                        }}
                      >
                        {data.tenant.farmName}
                      </div>
                      {draft.showAddressInHeader && (
                        <div
                          className="text-[11px]"
                          style={{ color: isLightHeader ? '#627569' : 'rgba(255,255,255,0.72)' }}
                        >
                          {data.settings.farmAddress || data.tenant.city || 'Indonesia'}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {draft.showPaymentStatusBadge && (
                      <div
                        className="px-3 py-1 rounded-xl border-2 font-extrabold text-[11px] tracking-widest uppercase"
                        style={{
                          color: sampleStatus === 'LUNAS' ? draft.accentColor : draft.secondaryAccentColor,
                          borderColor:
                            sampleStatus === 'LUNAS' ? draft.accentColor : draft.secondaryAccentColor,
                          backgroundColor: isLightHeader ? '#F8FAF9' : 'rgba(255,255,255,0.94)',
                        }}
                      >
                        {sampleStatus}
                      </div>
                    )}
                    <div className="text-right">
                      <div
                        className="text-[10.5px] font-bold tracking-wider uppercase"
                        style={{
                          color: isLightHeader ? draft.accentColor : 'rgba(255,255,255,0.72)',
                        }}
                      >
                        {draft.invoiceTitle}
                      </div>
                      <div className="font-mono text-xs font-bold mt-0.5">
                        {sampleInvoice.invoiceNumber}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Body */}
              <div className="p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-0.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[#627569]">
                      {draft.billToLabel}
                    </div>
                    <div className="font-bold text-sm text-[#111C15]">
                      {sampleInvoice.customerName}
                    </div>
                    <div
                      className="text-[11px] font-medium flex items-center gap-1"
                      style={{ color: draft.accentColor }}
                    >
                      <Phone className="w-3 h-3" />
                      {sampleInvoice.customerPhone}
                    </div>
                    <div className="text-[11px] text-[#54675B]">
                      Periode: {formatDateID(sampleInvoice.dateFrom)} – {formatDateID(sampleInvoice.dateTo)}
                    </div>
                    {draft.showSellerName && (
                      <div className="text-[11px] text-[#54675B]">
                        Penjual:{' '}
                        <span className="font-semibold" style={{ color: draft.accentColor }}>
                          {sampleInvoice.sellerNames.join(', ')}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="sm:text-right space-y-0.5">
                    <div className="text-[11px] font-semibold text-[#627569]">
                      Tanggal &amp; Pembayaran
                    </div>
                    <div className="font-semibold text-[#111C15] tabular-nums">
                      Terbit: {formatDateID(sampleInvoice.issueDate)}
                    </div>
                    {draft.showDueDate && (
                      <div className="font-bold tabular-nums text-[#A86217]">
                        Jatuh Tempo: {formatDateID(sampleInvoice.dueDate || sampleInvoice.issueDate)}
                      </div>
                    )}
                    {draft.showDueDate && draft.showDueDateWarningBadge && sampleStatus !== 'LUNAS' && (
                      <div className="pt-0.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-[#A86217] border border-amber-200">
                          <CalendarClock className="w-3 h-3" />
                          Jatuh Tempo Hari Ini
                        </span>
                      </div>
                    )}
                    <div className="text-[11px] font-semibold" style={{ color: draft.accentColor }}>
                      {sampleStatus} ({sampleInvoice.paymentStatus}) · {sampleInvoice.paymentMethod}
                    </div>
                    <div className="text-[11px] text-[#627569]">
                      {sampleInvoice.items.length} item
                    </div>
                  </div>
                </div>

                {/* Items Table */}
                <div className="border border-[#E2E8E5] rounded-xl overflow-hidden">
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ backgroundColor: draft.accentColor, color: '#FFFFFF' }}>
                        <th className="px-2.5 py-2 text-center w-8 font-semibold">No</th>
                        <th className="px-2.5 py-2 text-left font-semibold">Tanggal</th>
                        <th className="px-2.5 py-2 text-left font-semibold">Produk / Deskripsi</th>
                        <th className="px-2.5 py-2 text-right font-semibold">Qty</th>
                        <th className="px-2.5 py-2 text-right font-semibold">Harga</th>
                        <th className="px-2.5 py-2 text-right font-semibold">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E5]">
                      {sampleInvoice.items.map((item, idx) => (
                        <tr key={item.txId} className={idx % 2 === 0 ? 'bg-white' : 'bg-[#FAFDFB]'}>
                          <td className="px-2.5 py-2 text-center text-[#627569] tabular-nums">
                            {idx + 1}
                          </td>
                          <td className="px-2.5 py-2 whitespace-nowrap text-[#3C5043] tabular-nums">
                            {formatDateID(item.date)}
                          </td>
                          <td className="px-2.5 py-2 font-semibold text-[#111C15]">
                            {item.productName}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatNumber(item.quantity, 1)} {item.unit}
                          </td>
                          <td className="px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatIDR(item.unitPrice)}
                          </td>
                          <td
                            className="px-2.5 py-2 text-right font-mono tabular-nums font-bold whitespace-nowrap"
                            style={{ color: draft.accentColor }}
                          >
                            {formatIDR(item.subtotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Payment Info & Totals */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                  <div className="text-xs text-[#627569] space-y-1.5">
                    {draft.showPaymentInfo && (
                      <div>
                        <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#54675B]">
                          Informasi Pembayaran
                        </div>
                        <div className="font-semibold text-[#111C15] whitespace-pre-line mt-0.5">
                          {resolvedPaymentText}
                        </div>
                      </div>
                    )}
                    {draft.termsAndConditions.trim() && (
                      <div className="pt-1 text-[11px] text-[#54675B] whitespace-pre-line">
                        <span className="font-semibold text-[#111C15]">Syarat &amp; Ketentuan: </span>
                        {draft.termsAndConditions}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl bg-[#F6F8F7] border border-[#E2E8E5] p-3 space-y-1 text-xs">
                    <div className="flex justify-between text-[#54675B]">
                      <span>Total Tagihan</span>
                      <span className="font-mono tabular-nums font-semibold text-[#111C15]">
                        {formatIDR(sampleInvoice.totalAmount)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#54675B]">
                      <span>Sudah Dibayar</span>
                      <span
                        className="font-mono tabular-nums font-semibold"
                        style={{ color: draft.accentColor }}
                      >
                        {formatIDR(sampleInvoice.paidAmount)}
                      </span>
                    </div>
                    <div
                      className="flex justify-between pt-1.5 border-t border-[#DCE5E0] font-bold text-sm"
                      style={{ color: draft.accentColor }}
                    >
                      <span>Sisa Tagihan</span>
                      <span className="font-mono tabular-nums">
                        {formatIDR(sampleInvoice.remainingAmount)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Optional Signatures */}
                {draft.showSignature && (
                  <div className="grid grid-cols-2 gap-8 pt-4 border-t border-dashed border-[#DCE5E0] text-center text-xs">
                    <div>
                      <div className="font-semibold text-[#54675B]">
                        {draft.signatureLabelLeft || 'Penerima'}
                      </div>
                      <div className="h-12" />
                      <div className="border-t border-[#CBD5CE] pt-1 font-semibold text-[#111C15]">
                        ( {sampleInvoice.customerName} )
                      </div>
                    </div>
                    <div>
                      <div className="font-semibold text-[#54675B]">
                        {draft.signatureLabelRight || 'Hormat Kami,'}
                      </div>
                      <div className="h-12" />
                      <div className="border-t border-[#CBD5CE] pt-1 font-semibold text-[#111C15]">
                        ( {data.tenant.farmName} )
                      </div>
                    </div>
                  </div>
                )}

                {/* Footer */}
                <div className="pt-3 border-t border-[#E2E8E5] flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#627569]">
                  <span>
                    Dicetak otomatis oleh FARMO HUB — {data.tenant.farmName}
                  </span>
                  <span className="font-semibold" style={{ color: draft.accentColor }}>
                    {draft.footerNote}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
