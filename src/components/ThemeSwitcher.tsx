import { Monitor, Moon, Sun } from 'lucide-react';
import { motion } from 'framer-motion';
import { useTheme, type ThemeMode } from '../contexts/ThemeContext';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

interface ThemeSwitcherProps {
  tone?: 'surface' | 'glass';
  layoutId?: string;
  className?: string;
}

const OPTIONS: Array<{ value: ThemeMode; label: string; Icon: typeof Sun }> = [
  { value: 'light', label: 'Mode Terang', Icon: Sun },
  { value: 'dark', label: 'Mode Gelap', Icon: Moon },
  { value: 'system', label: 'Ikuti Sistem', Icon: Monitor },
];

export function ThemeSwitcher({
  tone = 'surface',
  layoutId = 'theme-pill',
  className = '',
}: ThemeSwitcherProps) {
  const { mode, setMode } = useTheme();

  const containerCls =
    tone === 'glass'
      ? 'bg-white/10 border border-white/15 backdrop-blur-xl'
      : 'bg-[#F2F6F4] dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328]';

  return (
    <div
      role="radiogroup"
      aria-label="Pilih tema tampilan"
      className={`inline-flex items-center p-1 rounded-xl gap-0.5 shrink-0 ${containerCls} ${className}`}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = mode === value;
        const activeIconCls =
          tone === 'glass'
            ? 'text-[#07110B]'
            : 'text-[#0B3D2C] dark:text-[#ECFDF5]';
        const idleIconCls =
          tone === 'glass'
            ? 'text-white/70 hover:text-white'
            : 'text-[#627569] hover:text-[#0B3D2C] dark:text-[#86A394] dark:hover:text-white';

        return (
          <motion.button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={() => setMode(value)}
            className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/40 cursor-pointer ${
              active ? activeIconCls : idleIconCls
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ duration: 0.25, ease: EASE_IOS }}
                className={`absolute inset-0 rounded-lg shadow-sm ${
                  tone === 'glass'
                    ? 'bg-white'
                    : 'bg-white dark:bg-[#1A3528] border border-[#E2E8E5]/80 dark:border-[#2A4B3A]'
                }`}
              />
            )}
            <Icon className="w-4 h-4 relative z-10" />
          </motion.button>
        );
      })}
    </div>
  );
}
