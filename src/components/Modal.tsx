import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerIcon?: ReactNode;
  headerBadge?: ReactNode;
  footer?: ReactNode;
  maxWidth?: 'md' | 'lg' | 'xl' | '2xl';
  maxWidthClass?: string;
  preventClose?: boolean;
  children: ReactNode;
}

const WIDTH_CLASS = {
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
  '2xl': 'sm:max-w-5xl',
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  headerIcon,
  headerBadge,
  footer,
  maxWidth = 'lg',
  maxWidthClass,
  preventClose = false,
  children,
}: ModalProps) {
  useBodyScrollLock(open);

  useEffect(() => {
    if (!open || preventClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, preventClose, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: EASE_IOS }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#07110B]/50 backdrop-blur-sm overscroll-contain"
          onClick={() => {
            if (!preventClose) onClose();
          }}
        >
          <motion.div
            key="modal-panel"
            initial={{ opacity: 0, y: 28, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ duration: 0.25, ease: EASE_IOS }}
            className={`w-full ${maxWidthClass || WIDTH_CLASS[maxWidth]} bg-white border border-[#E2E8E5] rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[90vh] sm:max-h-[88vh] flex flex-col overflow-hidden`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Mobile bottom sheet handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-[#D5DFD9]" />
            </div>

            <div className="flex items-start justify-between gap-4 px-6 py-4 sm:py-5 border-b border-[#E6ECE8] shrink-0">
              <div className="flex items-start gap-3 min-w-0">
                {headerIcon && (
                  <div className="w-9 h-9 rounded-xl bg-[#EDF3EF] text-[#0B3D2C] flex items-center justify-center shrink-0">
                    {headerIcon}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="type-modal-title text-[#111C15] truncate">{title}</h3>
                    {typeof headerBadge === 'string' ? (
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg bg-[#EDF3EF] text-[#0B3D2C] type-caption font-semibold whitespace-nowrap">
                        {headerBadge}
                      </span>
                    ) : (
                      headerBadge
                    )}
                  </div>
                  {subtitle && <p className="type-caption text-[#627569] mt-0.5">{subtitle}</p>}
                </div>
              </div>
              {!preventClose && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  transition={SPRING_TACTILE}
                  onClick={onClose}
                  aria-label="Tutup dialog"
                  className="p-2 rounded-xl text-[#5D7064] hover:bg-[#F2F6F4] hover:text-[#111C15] transition-colors shrink-0"
                >
                  <X className="w-5 h-5" />
                </motion.button>
              )}
            </div>

            <div className="p-6 overflow-y-auto overscroll-contain flex-1">{children}</div>

            {footer && (
              <div className="shrink-0 px-6 py-3.5 border-t border-[#E6ECE8] bg-[#FAFBF9]">
                {footer}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
