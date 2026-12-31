import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, MessageCircle, Phone } from 'lucide-react';
import { buildWaMeUrl, normalizeWaPhone } from '../utils/whatsappTemplates';
import { SPRING_TACTILE } from '../utils/motion';
import { Modal } from './Modal';
import { notify } from './ToastHost';

export interface WhatsAppPreviewPayload {
  title: string;
  subtitle?: string;
  recipientName?: string;
  phone?: string;
  message: string;
}

interface WhatsAppPreviewModalProps {
  payload: WhatsAppPreviewPayload | null;
  onClose: () => void;
}

export function WhatsAppPreviewModal({ payload, onClose }: WhatsAppPreviewModalProps) {
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!payload) return;
    setPhone(payload.phone || '');
    setMessage(payload.message);
    setCopied(false);
  }, [payload]);

  const normalizedPhone = normalizeWaPhone(phone);
  const waUrl = buildWaMeUrl(phone, message);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      notify.success('Teks pesan WhatsApp berhasil disalin ke clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      notify.error('Gagal menyalin teks. Silakan salin manual dari kotak pesan.');
    }
  };

  return (
    <Modal
      open={Boolean(payload)}
      onClose={onClose}
      title={payload?.title || 'Pratinjau Pesan WhatsApp'}
      subtitle={
        payload?.subtitle ||
        (payload?.recipientName ? `Tujuan: ${payload.recipientName}` : 'Periksa & sesuaikan pesan sebelum kirim')
      }
      maxWidth="lg"
    >
      {payload && (
        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
              Nomor WhatsApp Tujuan (Opsional — format 08... atau 62...)
            </label>
            <div className="relative">
              <Phone className="w-4 h-4 text-[#6B7E72] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Contoh: 081234567890 (kosongkan untuk pilih kontak manual di WA)"
                className="w-full pl-10 pr-4 py-2.5 text-sm font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
              />
            </div>
            {normalizedPhone && (
              <div className="text-[11px] text-[#0B5D2A] dark:text-[#86EFAC] mt-1 font-mono">
                Tautan aktif: https://wa.me/{normalizedPhone}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0]">
                Isi Pesan WhatsApp (Dapat diedit langsung)
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[#627569] dark:text-[#96B09F]">
                {message.length} karakter
              </span>
            </div>
            <textarea
              rows={10}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full px-3.5 py-3 text-xs sm:text-sm leading-relaxed bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-2xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A] resize-y"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={handleCopy}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-[#F6F8F7] hover:bg-[#EAF1ED] dark:bg-[#0B1711] dark:hover:bg-[#13261C] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white transition-colors"
            >
              {copied ? <Check className="w-4 h-4 text-[#0B5D2A]" /> : <Copy className="w-4 h-4 text-[#54675B]" />}
              {copied ? 'Tersalin!' : 'Salin Teks'}
            </motion.button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold text-[#54675B] dark:text-[#96B09F] hover:bg-[#F2F6F4] dark:hover:bg-[#13261C]"
              >
                Tutup
              </button>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-[#0B5D2A] hover:bg-[#094A21] text-white shadow-sm transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                Kirim via WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
