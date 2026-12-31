import { AnimatePresence, motion } from 'framer-motion';
import { Check } from 'lucide-react';
import { SPRING_TACTILE } from '../utils/motion';

interface CheckToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
  description?: string;
}

export function CheckToggle({
  checked,
  onChange,
  disabled = false,
  label,
  description,
}: CheckToggleProps) {
  return (
    <div className="inline-flex items-center gap-3">
      <motion.button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        whileTap={disabled ? undefined : { scale: 0.96 }}
        transition={SPRING_TACTILE}
        onClick={() => !disabled && onChange(!checked)}
        className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/35 disabled:opacity-50 ${
          checked ? 'bg-[#0B5D2A]' : 'bg-[#D5DFD9]'
        }`}
      >
        <motion.span
          layout
          transition={SPRING_TACTILE}
          className={`flex h-6 w-6 items-center justify-center rounded-full bg-white shadow-sm ${
            checked ? 'ml-auto' : 'mr-auto'
          }`}
        >
          <AnimatePresence mode="wait" initial={false}>
            {checked && (
              <motion.span
                key="check"
                initial={{ scale: 0.2, opacity: 0, rotate: -15 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                exit={{ scale: 0.2, opacity: 0 }}
                transition={SPRING_TACTILE}
                className="flex items-center justify-center text-[#0B5D2A]"
              >
                <Check className="w-3.5 h-3.5 stroke-[3]" />
              </motion.span>
            )}
          </AnimatePresence>
        </motion.span>
      </motion.button>

      {(label || description) && (
        <div className="min-w-0">
          {label && <div className="text-xs font-semibold text-[#111C15]">{label}</div>}
          {description && <div className="text-[11px] text-[#627569]">{description}</div>}
        </div>
      )}
    </div>
  );
}
