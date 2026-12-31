import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { motion } from 'framer-motion';
import { QRCodeCanvas } from 'qrcode.react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Code2,
  MessageCircle,
  QrCode,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import type { QrisPaymentConfig } from '../types';
import {
  convertStaticToDynamicQRIS,
  decodeQrisFromImageFile,
  DEFAULT_QRIS_BANK_LABEL,
  sanitizeQrisConfig,
  validateQrisPayload,
} from '../utils/qrisHelper';
import { formatDateID, formatIDR, normalizeWaNumber } from '../utils/format';
import { SPRING_TACTILE } from '../utils/motion';
import { notify } from './ToastHost';

interface QrisConfigEditorCardProps {
  scope: 'workspace' | 'platform_billing';
  title: string;
  subtitle: string;
  storagePathHint: string;
  initialConfig: QrisPaymentConfig;
  defaultMerchantName: string;
  defaultWhatsappNumber?: string;
  readOnly?: boolean;
  onSave: (next: QrisPaymentConfig) => Promise<void>;
}

export function QrisConfigEditorCard({
  scope,
  title,
  subtitle,
  storagePathHint,
  initialConfig,
  defaultMerchantName,
  defaultWhatsappNumber = '',
  readOnly = false,
  onSave,
}: QrisConfigEditorCardProps) {
  const [draft, setDraft] = useState<QrisPaymentConfig>(() =>
    sanitizeQrisConfig(initialConfig, defaultMerchantName, defaultWhatsappNumber)
  );
  const [decoding, setDecoding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualText, setManualText] = useState(initialConfig.rawQrisString || '');
  const [testAmount, setTestAmount] = useState<string>(scope === 'platform_billing' ? '99000' : '150000');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const clean = sanitizeQrisConfig(initialConfig, defaultMerchantName, defaultWhatsappNumber);
    setDraft(clean);
    setManualText(clean.rawQrisString || '');
  }, [initialConfig, defaultMerchantName, defaultWhatsappNumber]);

  const validation = useMemo(() => validateQrisPayload(draft.rawQrisString), [draft.rawQrisString]);

  const numericTestAmount = useMemo(() => {
    const n = Number(testAmount.replace(/\D/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [testAmount]);

  const simulatedDynamicQris = useMemo(() => {
    if (!validation.valid || !draft.rawQrisString || numericTestAmount <= 0) return '';
    try {
      return convertStaticToDynamicQRIS(draft.rawQrisString, numericTestAmount);
    } catch {
      return '';
    }
  }, [validation.valid, draft.rawQrisString, numericTestAmount]);

  const handleImageSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setDecoding(true);
    try {
      const decoded = await decodeQrisFromImageFile(file);
      setDraft((prev) => ({
        ...prev,
        rawQrisString: decoded.rawQrisString,
        merchantName: decoded.merchantName || prev.merchantName || defaultMerchantName,
        merchantCity: decoded.merchantCity || prev.merchantCity || '',
        isActive: true,
      }));
      setManualText(decoded.rawQrisString);
      notify.success(
        `QRIS berhasil dibaca (${decoded.merchantName || 'Merchant QRIS'})! Gambar tidak diunggah ke server.`
      );
    } catch (err) {
      setShowManualInput(true);
      notify.error(
        err instanceof Error
          ? err.message
          : 'Gagal membaca QRIS dari gambar. Coba gunakan opsi tempel teks string manual.'
      );
    } finally {
      setDecoding(false);
    }
  };

  const handleApplyManualString = () => {
    const trimmed = manualText.trim();
    if (!trimmed) {
      notify.error('Tempel teks EMVCo QRIS terlebih dahulu.');
      return;
    }
    const check = validateQrisPayload(trimmed);
    if (!check.valid) {
      notify.error(check.reason || 'Format string EMVCo QRIS tidak valid.');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      rawQrisString: trimmed,
      merchantName: check.merchantName || prev.merchantName || defaultMerchantName,
      merchantCity: check.merchantCity || prev.merchantCity || '',
      isActive: true,
    }));
    notify.success(
      `String EMVCo QRIS valid (${check.merchantName || 'Merchant Terdeteksi'}).`
    );
  };

  const handleClearQris = () => {
    setDraft((prev) => ({
      ...prev,
      rawQrisString: '',
      isActive: false,
    }));
    setManualText('');
    notify.info('Data QRIS dikosongkan di draf. Klik Simpan untuk menerapkan.');
  };

  const handleSubmit = async () => {
    if (readOnly) return;
    if (draft.rawQrisString) {
      const check = validateQrisPayload(draft.rawQrisString);
      if (!check.valid) {
        notify.error(check.reason || 'Format QRIS tidak sah.');
        return;
      }
    } else if (draft.isActive) {
      notify.error('Unggah gambar QRIS Statis atau tempel string EMVCo terlebih dahulu.');
      return;
    }

    const normalizedWa = normalizeWaNumber(draft.whatsappNumber || '');
    if (draft.isActive && (!normalizedWa || normalizedWa.length < 10)) {
      notify.error('Isi nomor WhatsApp konfirmasi yang valid (contoh: 6281234567890).');
      return;
    }

    setSaving(true);
    try {
      await onSave({
        ...draft,
        merchantName: (draft.merchantName || defaultMerchantName || 'MERCHANT').trim(),
        merchantCity: (draft.merchantCity || '').trim(),
        whatsappNumber: normalizedWa,
        bankLabel: (draft.bankLabel || DEFAULT_QRIS_BANK_LABEL).trim(),
      });
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan QRIS.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* LEFT: Configuration Form */}
      <div className="xl:col-span-7 bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#E6ECE8] dark:border-[#1E3328]">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-[#111C15] dark:text-white">
              {title}
            </h2>
            <p className="text-xs sm:text-sm text-[#5E7466] dark:text-[#96B09F] mt-1">
              {subtitle}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[11.5px] text-[#54675B] dark:text-[#96B09F]">
              <span className="inline-flex items-center gap-1 font-medium text-[#0B5D2A] dark:text-[#86EFAC]">
                <ShieldCheck className="w-3.5 h-3.5" />
                100% Client-Side (Hanya Teks EMVCo · 0 KB Gambar di Firestore)
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[11px]">{storagePathHint}</span>
            </div>
          </div>

          {/* Toggle Active */}
          <button
            type="button"
            disabled={readOnly}
            onClick={() => {
              if (!draft.rawQrisString && !draft.isActive) {
                notify.error('Unggah gambar QRIS Statis terlebih dahulu untuk mengaktifkan.');
                return;
              }
              setDraft((prev) => ({ ...prev, isActive: !prev.isActive }));
            }}
            className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              draft.isActive
                ? 'bg-[#E9F5EE] dark:bg-[#0B5D2A]/30 border-[#B7DBC5] dark:border-[#1E5236] text-[#0B5D2A] dark:text-[#86EFAC]'
                : 'bg-[#F4F7F5] dark:bg-[#0B1711] border-[#DCE5E0] dark:border-[#1E3328] text-[#627569] dark:text-[#96B09F]'
            } ${readOnly ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
                draft.isActive ? 'bg-[#0B5D2A]' : 'bg-[#CBD5CE] dark:bg-[#284234]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  draft.isActive ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </span>
            <span>
              {draft.isActive
                ? scope === 'platform_billing'
                  ? 'QRIS Tagihan Aktif'
                  : 'QRIS Invoice Aktif'
                : 'Nonaktif'}
            </span>
          </button>
        </div>

        {/* Step 1: Upload Static QRIS Image (Client-Side jsQR Decode) */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-bold text-[#111C15] dark:text-white">
              1. Ekstrak QRIS Statis (Bank Mandiri / Livin&apos; Merchant)
            </label>
            <button
              type="button"
              onClick={() => setShowManualInput((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B5D2A] dark:text-[#86EFAC] hover:underline whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5" />
              {showManualInput ? 'Sembunyikan Input Manual' : 'Tempel Teks String Manual'}
            </button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            disabled={readOnly || decoding}
            onChange={(e) => void handleImageSelect(e)}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              disabled={readOnly || decoding}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B5D2A] hover:bg-[#0B3D2C] text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <Upload className="w-4 h-4" />
              {decoding
                ? 'Membaca QRIS di Browser...'
                : draft.rawQrisString
                  ? 'Ganti Gambar QRIS Statis'
                  : "Upload Gambar QRIS Statis (Livin' Merchant)"}
            </motion.button>

            {draft.rawQrisString && !readOnly && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={handleClearQris}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 text-xs font-semibold hover:bg-rose-100 dark:hover:bg-rose-950/50 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus QRIS
              </motion.button>
            )}
          </div>

          <p className="text-xs text-[#627569] dark:text-[#96B09F] leading-relaxed">
            Pilih foto/poster QRIS Statis dari aplikasi Livin&apos; Merchant. Browser akan memindai
            string teks standar EMVCo (diawali <code className="font-mono">000201</code> dan memuat{' '}
            <code className="font-mono">5802ID</code>) secara lokal tanpa mengunggah gambar apa pun.
          </p>

          {/* Status Feedback of Decoded EMVCo */}
          {draft.rawQrisString ? (
            <div
              className={`rounded-xl border px-3.5 py-3 text-xs flex items-start gap-2.5 ${
                validation.valid
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/60 text-[#0B5D2A] dark:text-[#86EFAC]'
                  : 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300'
              }`}
            >
              {validation.valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="font-semibold">
                  {validation.valid
                    ? `Payload EMVCo QRIS Indonesia Valid (${draft.rawQrisString.length} karakter)`
                    : validation.reason}
                </div>
                {validation.valid && (
                  <div className="text-[11px] opacity-85 truncate font-mono">
                    {draft.rawQrisString.slice(0, 56)}…{draft.rawQrisString.slice(-12)}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#CBD7D0] dark:border-[#244032] bg-[#FAFDFB] dark:bg-[#0B1711] px-4 py-3 text-xs text-[#627569] dark:text-[#96B09F]">
              Belum ada payload QRIS tersimpan. Unggah gambar QRIS Statis di atas atau tempel teks
              EMVCo secara manual.
            </div>
          )}

          {/* Optional Manual EMVCo String Fallback */}
          {showManualInput && (
            <div className="space-y-2 pt-2 border-t border-[#E6ECE8] dark:border-[#1E3328]">
              <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC]">
                Tempel Raw String EMVCo QRIS Manual
              </label>
              <textarea
                rows={3}
                disabled={readOnly}
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                placeholder="00020101021126610014ID.CO.MANDIRI.WWW...5802ID5911TIRAMO FARM6005GARUT...6304XXXX"
                className="w-full rounded-xl border border-[#D7E2DC] dark:border-[#244032] bg-[#FAFDFB] dark:bg-[#0B1711] px-3.5 py-2.5 text-xs font-mono text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
              />
              <div className="flex items-center gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  disabled={readOnly}
                  onClick={handleApplyManualString}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] border border-[#CBE0D3] dark:border-[#244533] text-[#0B5D2A] dark:text-[#86EFAC] text-xs font-semibold hover:bg-[#DFECE4] dark:hover:bg-[#1B3527] transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Validasi &amp; Terapkan String
                </motion.button>
              </div>
            </div>
          )}
        </div>

        {/* Step 2: Merchant Identity & WhatsApp Confirmation */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[#E6ECE8] dark:border-[#1E3328]">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC]">
              Nama Merchant (Tag 59 EMVCo)
            </label>
            <div className="relative">
              <Building2 className="w-4 h-4 text-[#627569] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                disabled={readOnly}
                value={draft.merchantName}
                onChange={(e) => setDraft((prev) => ({ ...prev, merchantName: e.target.value }))}
                placeholder={defaultMerchantName || 'TIRAMO FARM'}
                className="w-full h-10 rounded-xl border border-[#D7E2DC] dark:border-[#244032] bg-white dark:bg-[#0B1711] pl-10 pr-3.5 text-sm text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC]">
              Kota Merchant (Tag 60, Opsional)
            </label>
            <input
              type="text"
              disabled={readOnly}
              value={draft.merchantCity || ''}
              onChange={(e) => setDraft((prev) => ({ ...prev, merchantCity: e.target.value }))}
              placeholder="GARUT"
              className="w-full h-10 rounded-xl border border-[#D7E2DC] dark:border-[#244032] bg-white dark:bg-[#0B1711] px-3.5 text-sm text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC]">
              {scope === 'platform_billing'
                ? 'WhatsApp Admin / Founder Konfirmasi'
                : 'WhatsApp Admin Kumbung Konfirmasi'}
            </label>
            <div className="relative">
              <MessageCircle className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                disabled={readOnly}
                value={draft.whatsappNumber}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, whatsappNumber: e.target.value }))
                }
                placeholder="6281234567890"
                className="w-full h-10 rounded-xl border border-[#D7E2DC] dark:border-[#244032] bg-white dark:bg-[#0B1711] pl-10 pr-3.5 text-sm font-mono tabular-nums text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
              />
            </div>
            <p className="text-[11px] text-[#627569] dark:text-[#96B09F]">
              Format internasional tanpa tanda + (otomatis dinormalisasi ke 62…).
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC]">
              Label Bank / Acquirer
            </label>
            <input
              type="text"
              disabled={readOnly}
              value={draft.bankLabel}
              onChange={(e) => setDraft((prev) => ({ ...prev, bankLabel: e.target.value }))}
              placeholder={DEFAULT_QRIS_BANK_LABEL}
              className="w-full h-10 rounded-xl border border-[#D7E2DC] dark:border-[#244032] bg-white dark:bg-[#0B1711] px-3.5 text-sm text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
            />
          </div>
        </div>

        {/* Save Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#E6ECE8] dark:border-[#1E3328]">
          <div className="text-[11.5px] text-[#627569] dark:text-[#96B09F]">
            {draft.updatedAt
              ? `Terakhir diperbarui: ${formatDateID(draft.updatedAt)}`
              : 'Belum pernah disimpan ke cloud'}
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={() => {
                  const reset = sanitizeQrisConfig(
                    initialConfig,
                    defaultMerchantName,
                    defaultWhatsappNumber
                  );
                  setDraft(reset);
                  setManualText(reset.rawQrisString || '');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#DCE5E0] dark:border-[#244032] text-xs font-semibold text-[#47584D] dark:text-[#B5C9BD] hover:bg-[#F3F6F4] dark:hover:bg-[#13261C] transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Batalkan Perubahan
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                disabled={saving}
                onClick={() => void handleSubmit()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B5D2A] hover:bg-[#0B3D2C] text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan QRIS'}
              </motion.button>
            </div>
          )}
        </div>
      </div>

      {/* RIGHT: Live Dynamic QRIS Preview & Amount Simulator */}
      <div className="xl:col-span-5 bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-[#E6ECE8] dark:border-[#1E3328]">
          <div>
            <h3 className="text-sm font-bold text-[#111C15] dark:text-white">
              Pratinjau &amp; Simulator QRIS Dinamis
            </h3>
            <p className="text-xs text-[#627569] dark:text-[#96B09F] mt-0.5">
              Uji konversi Tag 01 (12) + Tag 54 (Nominal) + CRC-16 secara langsung
            </p>
          </div>
          <QrCode className="w-5 h-5 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
        </div>

        {/* Test Nominal Input */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC]">
            Simulasi Nominal Tagihan (Rp)
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              value={testAmount}
              onChange={(e) => setTestAmount(e.target.value.replace(/\D/g, ''))}
              placeholder="150000"
              className="flex-1 h-10 rounded-xl border border-[#D7E2DC] dark:border-[#244032] bg-[#FAFDFB] dark:bg-[#0B1711] px-3.5 text-sm font-mono tabular-nums text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
            />
            <div className="flex items-center gap-1">
              {[50000, 99000, 250000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTestAmount(String(preset))}
                  className="px-2.5 h-10 rounded-xl border border-[#DCE5E0] dark:border-[#244032] text-[11px] font-mono tabular-nums font-semibold text-[#3C5043] dark:text-[#C5D8CC] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] transition-colors whitespace-nowrap"
                >
                  {preset / 1000}rb
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* QR Card Preview */}
        {simulatedDynamicQris ? (
          <div className="rounded-2xl bg-[#FAFDFB] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] p-5 flex flex-col items-center text-center space-y-3">
            <div className="text-xs font-bold tracking-wide text-[#0B5D2A] dark:text-[#86EFAC]">
              {draft.merchantName || defaultMerchantName}
              {draft.merchantCity ? ` · ${draft.merchantCity}` : ''}
            </div>

            <div className="bg-white p-3.5 rounded-2xl border border-[#E2E8E5] shadow-xs">
              <QRCodeCanvas
                value={simulatedDynamicQris}
                size={200}
                level="M"
                includeMargin={false}
                bgColor="#FFFFFF"
                fgColor="#111C15"
              />
            </div>

            <div className="space-y-0.5">
              <div className="text-xs font-medium text-[#54675B] dark:text-[#96B09F]">
                Scan QRIS · Nominal Terkunci
              </div>
              <div className="text-lg font-extrabold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC]">
                {formatIDR(numericTestAmount)}
              </div>
              <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">
                {draft.bankLabel || DEFAULT_QRIS_BANK_LABEL}
              </div>
            </div>

            <div className="w-full pt-2.5 border-t border-[#E6ECE8] dark:border-[#1E3328] text-[11px] text-[#54675B] dark:text-[#96B09F] flex items-center justify-between gap-2 font-mono tabular-nums">
              <span>Mode: Dinamis (010212)</span>
              <span>CRC-16: {simulatedDynamicQris.slice(-4)}</span>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-[#FAFDFB] dark:bg-[#0B1711] border border-dashed border-[#CBD7D0] dark:border-[#244032] p-8 flex flex-col items-center justify-center text-center space-y-2">
            <QrCode className="w-10 h-10 text-[#9FB2A6] dark:text-[#3A5948]" />
            <div className="text-sm font-semibold text-[#3C5043] dark:text-[#C5D8CC]">
              Pratinjau QRIS Dinamis Belum Tersedia
            </div>
            <p className="text-xs text-[#627569] dark:text-[#96B09F] max-w-xs">
              Unggah gambar QRIS Statis Livin&apos; Merchant di sisi kiri untuk melihat QRIS Dinamis
              yang siap dipindai oleh semua e-wallet &amp; mobile banking.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
