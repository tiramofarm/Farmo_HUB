import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

export interface SegmentedTabItem<T extends string> {
  key: T;
  label: string;
  icon?: ReactNode;
}

interface SegmentedTabsProps<T extends string> {
  items: Array<SegmentedTabItem<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutGroupId: string;
  wrap?: boolean;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  layoutGroupId,
  wrap = true,
}: SegmentedTabsProps<T>) {
  return (
    <div
      className={`inline-flex ${
        wrap ? 'flex-wrap' : 'overflow-x-auto'
      } items-center gap-1 p-1 bg-white border border-[#E2E8E5] rounded-2xl`}
    >
      {items.map((item) => {
        const active = item.key === value;
        return (
          <motion.button
            key={item.key}
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={() => onChange(item.key)}
            className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/30 ${
              active ? 'text-white' : 'text-[#54675B] hover:text-[#111C15]'
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutGroupId}
                transition={{ duration: 0.25, ease: EASE_IOS }}
                className="absolute inset-0 rounded-xl bg-[#0B5D2A]"
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {item.icon}
              {item.label}
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}
