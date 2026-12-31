import { useState, type MouseEvent, type ReactNode } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

interface RippleWave {
  id: number;
  x: number;
  y: number;
  size: number;
}

export type RippleButtonVariant = 'primary' | 'secondary' | 'amber' | 'danger' | 'ghost';

interface RippleButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: RippleButtonVariant;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<RippleButtonVariant, string> = {
  primary:
    'bg-[#0B5D2A] hover:bg-[#15803D] text-white border border-transparent focus-visible:ring-[#0B5D2A]/35',
  secondary:
    'bg-white hover:bg-[#F2F6F4] text-[#111C15] border border-[#E2E8E5] dark:bg-[#0F1F17] dark:hover:bg-[#162B20] dark:text-[#E8F3EC] dark:border-[#1E3328] focus-visible:ring-[#0B5D2A]/25',
  amber:
    'bg-[#D98A36] hover:bg-[#BE7426] text-white border border-transparent focus-visible:ring-[#D98A36]/35',
  danger:
    'bg-red-600 hover:bg-red-700 text-white border border-transparent focus-visible:ring-red-500/35',
  ghost:
    'bg-transparent hover:bg-[#F2F6F4] text-[#3C5043] dark:hover:bg-[#162B20] dark:text-[#B8CEC0] border border-transparent focus-visible:ring-[#0B5D2A]/25',
};

export function RippleButton({
  variant = 'primary',
  className = '',
  onClick,
  disabled,
  children,
  ...rest
}: RippleButtonProps) {
  const [ripples, setRipples] = useState<RippleWave[]>([]);

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 2.1;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const id = Date.now() + Math.random();

    setRipples((prev) => [...prev.slice(-3), { id, x, y, size }]);
    window.setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, 520);

    onClick?.(e);
  };

  const waveColor =
    variant === 'secondary' || variant === 'ghost'
      ? 'bg-[#0B5D2A]/14 dark:bg-white/15'
      : 'bg-white/24';

  return (
    <motion.button
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={SPRING_TACTILE}
      disabled={disabled}
      onClick={handleClick}
      className={`relative overflow-hidden select-none inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors focus:outline-none focus-visible:ring-2 disabled:opacity-55 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {ripples.map((r) => (
        <motion.span
          key={r.id}
          aria-hidden="true"
          initial={{ scale: 0, opacity: 0.5 }}
          animate={{ scale: 1, opacity: 0 }}
          transition={{ duration: 0.5, ease: EASE_IOS }}
          style={{
            left: r.x - r.size / 2,
            top: r.y - r.size / 2,
            width: r.size,
            height: r.size,
          }}
          className={`pointer-events-none absolute rounded-full ${waveColor}`}
        />
      ))}
      <span className="relative z-10 inline-flex items-center justify-center gap-2">{children}</span>
    </motion.button>
  );
}

export const MotionButton = RippleButton;
