import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { ExternalLink, HardDriveUpload, Loader2, Paperclip, X } from 'lucide-react';
import {
  isGoogleDriveUrl,
  isValidAttachmentUrl,
  uploadFileToTenantGoogleDrive,
} from '../utils/googleDriveAttachment';
import { SPRING_TACTILE } from '../utils/motion';
import { notify } from './ToastHost';

interface DriveAttachmentFieldProps {
  value: string;
  onChange: (nextUrl: string) => void;
  driveFolderUrl?: string;
  label?: string;
  placeholder?: string;
  compact?: boolean;
}

export function DriveAttachmentField({
  value,
  onChange,
  driveFolderUrl,
  label = 'Lampiran Bukti / Foto (URL Google Drive)',
  placeholder = 'https://drive.google.com/file/d/... (opsional)',
  compact = false,
}: DriveAttachmentFieldProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const trimmed = (value || '').trim();
  const valid = isValidAttachmentUrl(trimmed);
  const isDrive = isGoogleDriveUrl(trimmed);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      notify.error('Ukuran file maksimal 15 MB agar unggahan ke Google Drive cepat.');
      return;
    }

    setUploading(true);
    try {
      const uploaded = await uploadFileToTenantGoogleDrive(file, driveFolderUrl);
      onChange(uploaded.webViewLink);
      notify.success(`"${uploaded.name}" terunggah ke Google Drive & tautan otomatis terpasang.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal upload ke Google Drive.';
      notify.error(msg);
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC]" />
          {label}
        </label>
        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.pdf"
            onChange={handleFileChange}
            className="hidden"
          />
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 dark:bg-[#0B5D2A]/25 dark:hover:bg-[#0B5D2A]/35 text-[#0B5D2A] dark:text-[#86EFAC] border border-emerald-200/80 dark:border-[#1E3A2A] transition-colors disabled:opacity-50"
            title="Unggah foto/PDF langsung ke Google Drive Anda (0 byte di Firestore)"
          >
            {uploading ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <HardDriveUpload className="w-3 h-3" />
            )}
            {uploading ? 'Mengunggah...' : 'Upload ke Drive Saya'}
          </motion.button>
          {trimmed && valid && (
            <a
              href={trimmed}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#F6F8F7] hover:bg-[#EAF1ED] dark:bg-[#0B1711] dark:hover:bg-[#13261C] text-[#0B5D2A] dark:text-[#86EFAC] border border-[#DCE5E0] dark:border-[#1E3328]"
            >
              <ExternalLink className="w-3 h-3" />
              Buka di Tab Baru
            </a>
          )}
        </div>
      </div>

      <div className="relative">
        <input
          type="url"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`w-full ${compact ? 'px-3 py-2 text-xs' : 'px-3.5 py-2.5 text-sm'} pr-9 bg-[#F6F8F7] dark:bg-[#0B1711] border ${
            !valid
              ? 'border-rose-400 focus:border-rose-500'
              : 'border-[#DCE5E0] dark:border-[#1E3328] focus:border-[#0B5D2A]'
          } rounded-xl text-[#111C15] dark:text-white focus:outline-none`}
        />
        {trimmed && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Hapus tautan lampiran"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#627569] hover:text-rose-600"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {!valid && (
        <p className="text-[11px] text-rose-600 dark:text-rose-400">
          URL tidak valid. Masukkan tautan https://drive.google.com/... atau tautan gambar https:// yang aman.
        </p>
      )}
      {valid && trimmed && (
        <p className="text-[11px] text-[#627569] dark:text-[#96B09F]">
          {isDrive
            ? 'Tautan Google Drive terverifikasi · Hanya link teks yang disimpan di Firestore.'
            : 'Tautan lampiran eksternal siap disimpan (hemat kuota Firestore).'}
        </p>
      )}
    </div>
  );
}

export function AttachmentBadgeLink({
  url,
  label = 'Lampiran',
}: {
  url?: string;
  label?: string;
}) {
  const trimmed = (url || '').trim();
  if (!trimmed || !isValidAttachmentUrl(trimmed)) return null;
  return (
    <a
      href={trimmed}
      target="_blank"
      rel="noopener noreferrer"
      title={`Buka ${label} di tab baru`}
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 dark:bg-[#0B5D2A]/25 text-[#0B5D2A] dark:text-[#86EFAC] text-[10px] font-semibold transition-colors"
    >
      <Paperclip className="w-3 h-3" />
      <span>{label}</span>
    </a>
  );
}
