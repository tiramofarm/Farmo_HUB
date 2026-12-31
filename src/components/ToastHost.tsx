import toast, { Toaster } from 'react-hot-toast';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { EASE_IOS } from '../utils/motion';

type ToastTone = 'success' | 'warning' | 'error' | 'info';

function showCustomToast(message: string, tone: ToastTone) {
  toast.custom(
    (t) => {
      const Icon =
        tone === 'success'
          ? CheckCircle2
          : tone === 'warning'
            ? AlertTriangle
            : tone === 'error'
              ? XCircle
              : Info;

      const iconClass =
        tone === 'success'
          ? 'text-[#0B5D2A] bg-[#0B5D2A]/10'
          : tone === 'warning'
            ? 'text-[#D98A36] bg-[#D98A36]/15'
            : tone === 'error'
              ? 'text-red-600 bg-red-50'
              : 'text-[#15803D] bg-[#15803D]/10';

      const borderClass =
        tone === 'warning'
          ? 'border-[#D98A36]/35'
          : tone === 'error'
            ? 'border-red-200'
            : 'border-[#E2E8E5]';

      return (
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.96 }}
          animate={t.visible ? { opacity: 1, y: 0, scale: 1 } : { opacity: 0, y: 10, scale: 0.96 }}
          transition={{ duration: 0.25, ease: EASE_IOS }}
          className={`pointer-events-auto max-w-md w-full bg-white/95 backdrop-blur-md border ${borderClass} rounded-2xl shadow-[0_10px_30px_rgba(7,17,11,0.1)] px-4 py-3 flex items-center gap-3`}
        >
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${iconClass}`}>
            <Icon className="w-4 h-4" />
          </div>
          <p className="text-xs font-medium text-[#111C15] leading-snug flex-1">{message}</p>
          <button
            type="button"
            onClick={() => toast.dismiss(t.id)}
            aria-label="Tutup notifikasi"
            className="p-1 rounded-lg text-[#6B7E72] hover:text-[#111C15] hover:bg-[#F2F6F4] transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      );
    },
    { duration: tone === 'error' ? 4200 : 3200 }
  );
}

export const notify = {
  success: (msg: string) => showCustomToast(msg, 'success'),
  warning: (msg: string) => showCustomToast(msg, 'warning'),
  error: (msg: string) => showCustomToast(msg, 'error'),
  info: (msg: string) => showCustomToast(msg, 'info'),
};

export function ToastHost() {
  return (
    <Toaster
      position="bottom-right"
      gutter={10}
      containerStyle={{ bottom: 20, right: 20 }}
    />
  );
}
