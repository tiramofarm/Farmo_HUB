import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  Building2,
  FileText,
  Image as ImageIcon,
  Palette,
  Printer,
  RotateCcw,
  Save,
} from 'lucide-react';
import type { DocumentTemplateSettings, WorkspaceData } from '../types';
import { useDataSync } from '../context/DataSyncContext';
import { formatDateID, formatIDR, getTodayWIB } from '../utils/format';
import {
  createDefaultDocumentTemplate,
  DEFAULT_DOCUMENT_LOGO,
  isBase64DataUrl,
  mergeDocumentTemplate,
  normalizePublicImageUrl,
} from '../utils/templateDefaults';
import { SPRING_TACTILE } from '../utils/motion';
import { RippleButton } from '../components/RippleButton';
import { notify } from '../components/ToastHost';

interface DocumentTemplatePageProps {
  data: WorkspaceData;
  onSaveTemplate: (template: DocumentTemplateSettings) => Promise<void>;
}

export function DocumentTemplatePage({ data, onSaveTemplate }: DocumentTemplatePageProps) {
  const { documentTemplate, openPrintPreview, userName } = useDataSync();
  const [draft, setDraft] = useState<DocumentTemplateSettings>(() =>
    mergeDocumentTemplate(documentTemplate, data.tenant, data.settings)
  );
  const [logoMode, setLogoMode] = useState<'default' | 'url'>(() =>
    documentTemplate.logoUrl && documentTemplate.logoUrl !== DEFAULT_DOCUMENT_LOGO
      ? 'url'
      : 'default'
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const merged = mergeDocumentTemplate(documentTemplate, data.tenant, data.settings);
    setDraft(merged);
    setLogoMode(merged.logoUrl && merged.logoUrl !== DEFAULT_DOCUMENT_LOGO ? 'url' : 'default');
  }, [documentTemplate, data.tenant, data.settings]);

  const updateField = <K extends keyof DocumentTemplateSettings>(
    key: K,
    value: DocumentTemplateSettings[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const base64Blocked = isBase64DataUrl(draft.logoUrl);
  const resolvedLogoSrc = normalizePublicImageUrl(draft.logoUrl);

  const handleSave = async () => {
    if (base64Blocked) {
      notify.error('URL logo base64 (data:image/...) tidak diizinkan. Gunakan /logo.png atau URL publik / Google Drive.');
      return;
    }
    setSaving(true);
    try {
      await onSaveTemplate({
        ...draft,
        logoUrl: logoMode === 'default' ? DEFAULT_DOCUMENT_LOGO : draft.logoUrl.trim() || DEFAULT_DOCUMENT_LOGO,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    const def = createDefaultDocumentTemplate(data.tenant, data.settings);
    setDraft(def);
    setLogoMode('default');
    notify.info('Draft Kop Dokumen dikembalikan ke default. Klik Simpan untuk menerapkan.');
  };

  const handleTestPrint = () => {
    const today = getTodayWIB();
    openPrintPreview({
      title: 'Contoh Laporan Keuangan & Operasional',
      subtitle: 'Pratinjau Kop Surat, Logo & Footer Global FARMO HUB',
      periodLabel: `Periode: ${formatDateID(today)}`,
      paperSize: 'A4',
      orientation: 'portrait',
      mode: 'table',
      summaryCards: [
        { label: 'Pendapatan', value: formatIDR(18500000), emphasis: 'positive' },
        { label: 'Biaya Operasional', value: formatIDR(7250000), emphasis: 'negative' },
        { label: 'Laba Bersih', value: formatIDR(11250000), emphasis: 'accent' },
      ],
      columns: [
        { key: 'kode', label: 'Kode', width: '90px' },
        { key: 'uraian', label: 'Uraian Akun / Keterangan' },
        { key: 'jumlah', label: 'Jumlah (IDR)', align: 'right', numeric: true },
      ],
      rows: [
        { kode: '4-101', uraian: 'Penjualan Jamur Tiram Segar', jumlah: formatIDR(18500000) },
        { kode: '5-101', uraian: 'Biaya Baglog, Listrik & Perawatan Kumbung', jumlah: formatIDR(4850000) },
        { kode: '5-201', uraian: 'Upah Pekerja & Operasional Lapangan', jumlah: formatIDR(2400000) },
      ],
      totals: [{ label: 'Estimasi Laba Bersih', value: formatIDR(11250000), emphasis: 'positive' }],
      signatures: {
        leftTitle: 'Dibuat Oleh',
        leftName: userName,
        rightTitle: 'Disetujui Oleh',
        rightName: draft.companyName,
      },
    });
  };

  const contactLine = [draft.phone, draft.email, draft.websiteOrSocial].filter(Boolean).join(' · ');
  const isCentered = draft.headerAlignment === 'center';
  const dividerCss = draft.showDividerLine
    ? `${draft.dividerStyle === 'double' ? '3px' : '1.5px'} ${draft.dividerStyle} ${draft.dividerColor}`
    : 'none';

  return (
    <div className="space-y-4">
      {/* Top Action Bar */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#54675B] dark:text-[#96B09F]">
          <FileText className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
          <span>
            Berlaku otomatis untuk seluruh dokumen cetak &amp; PDF (Laba Rugi, Neraca, Arus Kas, Jurnal, Transaksi, Slip Upah, Laporan Produksi).
          </span>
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
            onClick={handleTestPrint}
            className="px-3.5 py-2 text-xs"
          >
            <Printer className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC]" />
            Tes Cetak (Print Preview)
          </RippleButton>

          <RippleButton
            type="button"
            disabled={saving || base64Blocked}
            onClick={handleSave}
            className="px-4 py-2 text-xs"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Menyimpan...' : 'Simpan Template Dokumen'}
          </RippleButton>
        </div>
      </div>

      {/* Split View: Controls Left + Live A4 Kop Preview Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Form */}
        <div className="lg:col-span-5 space-y-4">
          {/* 1. Logo Dokumen */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
                <ImageIcon className="w-3.5 h-3.5" />
                Logo Kop Surat
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showLogo}
                  onChange={(e) => updateField('showLogo', e.target.checked)}
                  className="h-4 w-4 accent-[#0B5D2A] rounded"
                />
                Tampilkan Logo
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setLogoMode('default');
                  updateField('logoUrl', DEFAULT_DOCUMENT_LOGO);
                }}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  logoMode === 'default'
                    ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                    : 'bg-[#F6F8F7] dark:bg-[#0B1711] text-[#3C5043] dark:text-[#B8CEC0] border-[#DCE5E0] dark:border-[#1E3328]'
                }`}
              >
                Logo Default (/logo.png)
              </button>
              <button
                type="button"
                onClick={() => setLogoMode('url')}
                className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  logoMode === 'url'
                    ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                    : 'bg-[#F6F8F7] dark:bg-[#0B1711] text-[#3C5043] dark:text-[#B8CEC0] border-[#DCE5E0] dark:border-[#1E3328]'
                }`}
              >
                URL Google Drive / Publik
              </button>
            </div>

            {logoMode === 'url' && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0]">
                  Tautan Gambar Logo (HTTPS / Google Drive Share Link)
                </label>
                <input
                  type="url"
                  value={draft.logoUrl === DEFAULT_DOCUMENT_LOGO ? '' : draft.logoUrl}
                  onChange={(e) => updateField('logoUrl', e.target.value)}
                  placeholder="https://drive.google.com/file/d/.../view atau https://.../logo.png"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
                {base64Blocked ? (
                  <div className="flex items-start gap-1.5 text-[11px] text-[#D92D20] bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/50 rounded-xl p-2">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>
                      String base64 (data:image/...) tidak diizinkan agar dokumen Firestore tetap ringan &amp; gratis di paket Spark.
                    </span>
                  </div>
                ) : (
                  <p className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">
                    Link Google Drive otomatis dikonversi ke URL gambar langsung. Pastikan akses file disetel ke &ldquo;Siapa saja yang memiliki link&rdquo;.
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Posisi Logo
                </label>
                <select
                  value={draft.logoPosition}
                  onChange={(e) =>
                    updateField(
                      'logoPosition',
                      e.target.value as DocumentTemplateSettings['logoPosition']
                    )
                  }
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                >
                  <option value="left">Kiri</option>
                  <option value="center">Tengah (Atas)</option>
                  <option value="right">Kanan</option>
                </select>
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0]">
                    Ukuran Logo
                  </label>
                  <span className="text-[11px] font-mono tabular-nums font-bold text-[#0B5D2A] dark:text-[#86EFAC]">
                    {draft.logoSizePx} px
                  </span>
                </div>
                <input
                  type="range"
                  min={36}
                  max={96}
                  step={2}
                  value={draft.logoSizePx}
                  onChange={(e) => updateField('logoSizePx', Number(e.target.value))}
                  className="w-full accent-[#0B5D2A] mt-1.5"
                />
              </div>
            </div>
          </div>

          {/* 2. Identitas Kop Surat */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
              <Building2 className="w-3.5 h-3.5" />
              Identitas Kop Surat
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                Nama Usaha / Farm
              </label>
              <input
                type="text"
                value={draft.companyName}
                onChange={(e) => updateField('companyName', e.target.value)}
                placeholder="TIRAMO FARM"
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                Tagline / Sub-Judul Kop
              </label>
              <input
                type="text"
                value={draft.tagline}
                onChange={(e) => updateField('tagline', e.target.value)}
                placeholder="Integrated Mushroom Management System"
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                Alamat Lengkap
              </label>
              <textarea
                rows={2}
                value={draft.address}
                onChange={(e) => updateField('address', e.target.value)}
                placeholder="Jl. Raya Budidaya No. 12, Kota..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Telepon / WhatsApp
                </label>
                <input
                  type="text"
                  value={draft.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  placeholder="0812-xxxx-xxxx"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Email Resmi
                </label>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  placeholder="admin@tiramofarm.id"
                  className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                Website / Media Sosial (Opsional)
              </label>
              <input
                type="text"
                value={draft.websiteOrSocial || ''}
                onChange={(e) => updateField('websiteOrSocial', e.target.value)}
                placeholder="@tiramofarm · www.tiramofarm.id"
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
          </div>

          {/* 3. Gaya Kop, Garis Pembatas & Footer Global */}
          <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 space-y-3.5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
              <Palette className="w-3.5 h-3.5" />
              Gaya Kop, Garis Pembatas &amp; Footer
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Perataan Teks Kop
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['left', 'center'] as const).map((align) => (
                    <button
                      key={align}
                      type="button"
                      onClick={() => updateField('headerAlignment', align)}
                      className={`py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        draft.headerAlignment === align
                          ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                          : 'bg-[#F6F8F7] dark:bg-[#0B1711] text-[#3C5043] dark:text-[#B8CEC0] border-[#DCE5E0] dark:border-[#1E3328]'
                      }`}
                    >
                      {align === 'left' ? 'Rata Kiri' : 'Rata Tengah'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                  Warna Nama Usaha
                </label>
                <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328]">
                  <input
                    type="color"
                    value={draft.companyNameColor}
                    onChange={(e) => updateField('companyNameColor', e.target.value)}
                    className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span className="text-xs font-mono uppercase text-[#111C15] dark:text-white">
                    {draft.companyNameColor}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5 items-end pt-1">
              <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-xs font-semibold text-[#111C15] dark:text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showDividerLine}
                  onChange={(e) => updateField('showDividerLine', e.target.checked)}
                  className="h-4 w-4 accent-[#0B5D2A] rounded"
                />
                Garis Kop
              </label>
              <div>
                <label className="block text-[10.5px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                  Gaya Garis
                </label>
                <select
                  value={draft.dividerStyle}
                  disabled={!draft.showDividerLine}
                  onChange={(e) =>
                    updateField(
                      'dividerStyle',
                      e.target.value as DocumentTemplateSettings['dividerStyle']
                    )
                  }
                  className="w-full px-2.5 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white disabled:opacity-50"
                >
                  <option value="solid">Solid</option>
                  <option value="double">Double</option>
                  <option value="dashed">Dashed</option>
                </select>
              </div>
              <div>
                <label className="block text-[10.5px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                  Warna Garis
                </label>
                <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328]">
                  <input
                    type="color"
                    disabled={!draft.showDividerLine}
                    value={draft.dividerColor}
                    onChange={(e) => updateField('dividerColor', e.target.value)}
                    className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0 disabled:opacity-50"
                  />
                  <span className="text-[10.5px] font-mono uppercase text-[#111C15] dark:text-white">
                    {draft.dividerColor}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#E2E8E5] dark:border-[#1E3328]">
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] text-xs font-medium text-[#111C15] dark:text-[#D1E3D8] cursor-pointer">
                <span>Tanggal Cetak</span>
                <input
                  type="checkbox"
                  checked={draft.showPrintDate}
                  onChange={(e) => updateField('showPrintDate', e.target.checked)}
                  className="h-4 w-4 accent-[#0B5D2A] rounded"
                />
              </label>
              <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] text-xs font-medium text-[#111C15] dark:text-[#D1E3D8] cursor-pointer">
                <span>Nama Pencetak</span>
                <input
                  type="checkbox"
                  checked={draft.showPrintedBy}
                  onChange={(e) => updateField('showPrintedBy', e.target.checked)}
                  className="h-4 w-4 accent-[#0B5D2A] rounded"
                />
              </label>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                Teks Footer Dokumen Global
              </label>
              <input
                type="text"
                value={draft.footerText}
                onChange={(e) => updateField('footerText', e.target.value)}
                placeholder="Dicetak otomatis oleh FARMO HUB — Manage Smarter. Grow Better."
                className="w-full px-3 py-2 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
          </div>
        </div>

        {/* Right Column: Sticky Live A4 Document Preview */}
        <div className="lg:col-span-7 lg:sticky lg:top-20">
          <div className="bg-[#EEF3F0] dark:bg-[#09140E] border border-[#DCE5E0] dark:border-[#1E3328] rounded-2xl p-4 sm:p-6">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-3">
              <span>Live Preview Kop Surat Dokumen (A4 Portrait)</span>
              <span className="font-mono">Font: Plus Jakarta Sans</span>
            </div>

            <div className="mx-auto max-w-[660px] bg-white text-[#111C15] rounded-xl border border-[#D4DFD8] shadow-md p-6 sm:p-8 space-y-5">
              {/* Official Kop Surat Header */}
              <div
                className="pb-4"
                style={{ borderBottom: dividerCss }}
              >
                {draft.logoPosition === 'center' ? (
                  <div className={`flex flex-col ${isCentered ? 'items-center text-center' : 'items-start text-left'} gap-2`}>
                    {draft.showLogo && (
                      <img
                        src={resolvedLogoSrc}
                        alt={draft.companyName}
                        style={{ width: draft.logoSizePx, height: draft.logoSizePx }}
                        className="object-contain rounded-lg"
                      />
                    )}
                    <div>
                      <div
                        className="text-lg font-extrabold tracking-tight leading-tight"
                        style={{ color: draft.companyNameColor }}
                      >
                        {draft.companyName || 'NAMA USAHA'}
                      </div>
                      {draft.tagline && (
                        <div className="text-xs font-medium text-[#54675B] mt-0.5">
                          {draft.tagline}
                        </div>
                      )}
                      {draft.address && (
                        <div className="text-[11px] text-[#627569] mt-1">{draft.address}</div>
                      )}
                      {contactLine && (
                        <div className="text-[11px] text-[#627569] mt-0.5">{contactLine}</div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div
                    className={`flex items-center gap-4 ${
                      draft.logoPosition === 'right' ? 'flex-row-reverse' : 'flex-row'
                    }`}
                  >
                    {draft.showLogo && (
                      <img
                        src={resolvedLogoSrc}
                        alt={draft.companyName}
                        style={{ width: draft.logoSizePx, height: draft.logoSizePx }}
                        className="object-contain rounded-lg shrink-0"
                      />
                    )}
                    <div className={`flex-1 min-w-0 ${isCentered ? 'text-center' : 'text-left'}`}>
                      <div
                        className="text-lg font-extrabold tracking-tight leading-tight"
                        style={{ color: draft.companyNameColor }}
                      >
                        {draft.companyName || 'NAMA USAHA'}
                      </div>
                      {draft.tagline && (
                        <div className="text-xs font-medium text-[#54675B] mt-0.5">
                          {draft.tagline}
                        </div>
                      )}
                      {draft.address && (
                        <div className="text-[11px] text-[#627569] mt-1">{draft.address}</div>
                      )}
                      {contactLine && (
                        <div className="text-[11px] text-[#627569] mt-0.5">{contactLine}</div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Sample Document Body */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-[#111C15]">
                      Laporan Laba Rugi Ringkas
                    </div>
                    <div className="text-[11px] text-[#627569]">
                      Periode: Bulan Berjalan · Seluruh Siklus Aktif
                    </div>
                  </div>
                  <span className="text-[10.5px] font-mono tabular-nums px-2 py-0.5 rounded bg-[#F2F6F4] text-[#0B5D2A] font-semibold">
                    DOC-PREVIEW
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-lg bg-[#F6F8F7] border border-[#E2E8E5] p-2.5">
                    <div className="text-[10px] text-[#627569] font-semibold uppercase">
                      Pendapatan
                    </div>
                    <div className="text-xs font-bold font-mono tabular-nums text-[#0B5D2A] mt-0.5">
                      {formatIDR(18500000)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#F6F8F7] border border-[#E2E8E5] p-2.5">
                    <div className="text-[10px] text-[#627569] font-semibold uppercase">
                      Beban OPEX
                    </div>
                    <div className="text-xs font-bold font-mono tabular-nums text-[#D92D20] mt-0.5">
                      {formatIDR(7250000)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#F6F8F7] border border-[#E2E8E5] p-2.5">
                    <div className="text-[10px] text-[#627569] font-semibold uppercase">
                      Laba Bersih
                    </div>
                    <div className="text-xs font-bold font-mono tabular-nums text-[#111C15] mt-0.5">
                      {formatIDR(11250000)}
                    </div>
                  </div>
                </div>

                <div className="border border-[#E2E8E5] rounded-lg overflow-hidden">
                  <table className="w-full text-[11px]">
                    <thead className="bg-[#F6F8F7] text-[#3C5043] font-semibold border-b border-[#E2E8E5]">
                      <tr>
                        <th className="px-3 py-2 text-left w-20">Kode</th>
                        <th className="px-3 py-2 text-left">Nama Akun</th>
                        <th className="px-3 py-2 text-right">Saldo (IDR)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8E5]">
                      <tr>
                        <td className="px-3 py-2 font-mono text-[#627569]">4-101</td>
                        <td className="px-3 py-2 font-medium text-[#111C15]">
                          Penjualan Jamur Tiram Segar
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#0B5D2A]">
                          {formatIDR(18500000)}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-mono text-[#627569]">5-101</td>
                        <td className="px-3 py-2 font-medium text-[#111C15]">
                          Biaya Produksi &amp; Operasional Kumbung
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#111C15]">
                          {formatIDR(7250000)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Global Document Footer */}
              <div className="pt-3 border-t border-[#E2E8E5] flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#627569]">
                <span>{draft.footerText}</span>
                <div className="flex items-center gap-2 font-mono tabular-nums">
                  {draft.showPrintDate && <span>Dicetak: {formatDateID(getTodayWIB())}</span>}
                  {draft.showPrintedBy && <span>· Oleh: {userName}</span>}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
