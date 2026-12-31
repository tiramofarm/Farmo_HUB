import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Calendar, RotateCcw, X } from 'lucide-react';
import {
  detectActiveDatePreset,
  formatCompactDateRangeLabel,
  getDateRangePresetBounds,
  type DateRangePreset,
} from '../utils/dateFilterHelper';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

const QUICK_DATE_PRESETS: ReadonlyArray<{ id: DateRangePreset; label: string }> = [
  { id: 'all', label: 'Semua Tanggal' },
  { id: 'today', label: 'Hari Ini' },
  { id: '7d', label: '7 Hari' },
  { id: '30d', label: '30 Hari' },
  { id: 'month', label: 'Bulan Ini' },
];

export interface VisibleDateInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  min?: string;
  max?: string;
}

/**
 * Fully visible, accessible native `<input type="date" />` without opacity-0 hacks
 * or pointer-blocking overlays. Clicking anywhere opens the native picker (where allowed)
 * AND users can always focus/type `dd/mm/yyyy` directly even inside cross-origin iframes.
 */
export function VisibleDateInput({
  id,
  value,
  onChange,
  ariaLabel,
  min,
  max,
}: VisibleDateInputProps) {
  return (
    <div
      className="relative flex items-center"
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <input
        id={id}
        type="date"
        aria-label={ariaLabel}
        value={value}
        min={min || undefined}
        max={max || undefined}
        onChange={(e) => onChange(e.target.value)}
        onClick={(e) => {
          e.stopPropagation();
          try {
            e.currentTarget.showPicker?.();
          } catch {
            // Cross-origin iframe or unsupported browser falls back cleanly to native click/type
          }
        }}
        className={`w-full h-10 rounded-xl bg-[#FAFBFB] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-white/10 hover:border-[#9EB5A8] dark:hover:border-white/20 focus:outline-none focus:bg-white dark:focus:bg-[#0D1C14] focus:border-[#0B3D2C] dark:focus:border-[#34D399] focus:ring-2 focus:ring-[#0B3D2C]/12 dark:focus:ring-[#34D399]/15 px-3 text-xs font-medium tabular-nums text-[#111C15] dark:text-white dark:[color-scheme:dark] cursor-pointer transition-colors ${
          value ? 'pr-8' : ''
        }`}
      />
      {value && (
        <button
          type="button"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onChange('');
          }}
          aria-label={`Hapus ${ariaLabel}`}
          title={`Hapus ${ariaLabel}`}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#7A8D81] hover:text-[#111C15] dark:hover:text-white hover:bg-[#EDF3EF] dark:hover:bg-[#193024] transition-colors"
        >
          <X className="w-3 h-3" />
        </button>
      )}
    </div>
  );
}

interface AnchorPosition {
  top: number;
  left: number;
  openUp: boolean;
  origin: string;
}

function computeDatePopoverPosition(
  trigger: HTMLElement | null,
  align: 'left' | 'right'
): AnchorPosition {
  if (!trigger || typeof window === 'undefined') {
    return { top: 80, left: 16, openUp: false, origin: 'top right' };
  }
  const popoverWidth = 376;
  const estimatedHeight = 310;
  const r = trigger.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const safeWidth = Math.min(popoverWidth, vw - 24);
  const spaceBelow = vh - r.bottom;
  const openUp = spaceBelow < estimatedHeight + 16 && r.top > estimatedHeight + 16;

  const rawLeft = align === 'right' ? r.right - safeWidth : r.left;
  const left = Math.max(12, Math.min(rawLeft, vw - safeWidth - 12));
  const top = openUp ? r.top - 8 : r.bottom + 8;

  return {
    top,
    left,
    openUp,
    origin: `${openUp ? 'bottom' : 'top'} ${align}`,
  };
}

export interface DateRangeFilterPopoverProps {
  startDate: string;
  endDate: string;
  onChange: (range: { startDate: string; endDate: string }) => void;
  align?: 'left' | 'right';
  emptyLabel?: string;
  triggerClassName?: string;
  /** Optional callback fired right before opening so sibling popovers can close cleanly */
  onBeforeOpen?: () => void;
}

export function DateRangeFilterPopover({
  startDate,
  endDate,
  onChange,
  align = 'right',
  emptyLabel = 'Pilih Tanggal',
  triggerClassName = '',
  onBeforeOpen,
}: DateRangeFilterPopoverProps) {
  const [open, setOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(startDate);
  const [draftEnd, setDraftEnd] = useState(endDate);
  const [pos, setPos] = useState<AnchorPosition>({
    top: 80,
    left: 16,
    openUp: false,
    origin: `top ${align}`,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const openPopover = useCallback(() => {
    onBeforeOpen?.();
    setDraftStart(startDate);
    setDraftEnd(endDate);
    setPos(computeDatePopoverPosition(triggerRef.current, align));
    setOpen(true);
  }, [startDate, endDate, align, onBeforeOpen]);

  const togglePopover = () => {
    if (open) {
      setOpen(false);
    } else {
      openPopover();
    }
  };

  // Outside click, Escape, and viewport resize guards
  useEffect(() => {
    if (!open) return;

    const handleOutsideMouseDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    const handleResize = () => {
      setPos(computeDatePopoverPosition(triggerRef.current, align));
    };

    document.addEventListener('mousedown', handleOutsideMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, align]);

  const activeDraftPreset = useMemo(
    () => detectActiveDatePreset(draftStart, draftEnd),
    [draftStart, draftEnd]
  );

  const activeLabel = useMemo(
    () => formatCompactDateRangeLabel(startDate, endDate, emptyLabel),
    [startDate, endDate, emptyLabel]
  );

  const hasActiveRange = Boolean(startDate || endDate);

  const handleSelectPreset = (preset: DateRangePreset) => {
    const bounds = getDateRangePresetBounds(preset);
    setDraftStart(bounds.startDate);
    setDraftEnd(bounds.endDate);
    onChange({ startDate: bounds.startDate, endDate: bounds.endDate });
    setOpen(false);
  };

  const handleDraftStartChange = (nextStart: string) => {
    setDraftStart(nextStart);
    if (nextStart && draftEnd && draftEnd < nextStart) {
      setDraftEnd(nextStart);
    }
  };

  const handleReset = () => {
    setDraftStart('');
    setDraftEnd('');
    onChange({ startDate: '', endDate: '' });
    setOpen(false);
  };

  const handleApply = () => {
    let nextStart = draftStart;
    let nextEnd = draftEnd;
    if (nextStart && nextEnd && nextStart > nextEnd) {
      [nextStart, nextEnd] = [nextEnd, nextStart];
    }
    onChange({ startDate: nextStart, endDate: nextEnd });
    setOpen(false);
  };

  return (
    <>
      <motion.button
        ref={triggerRef}
        type="button"
        whileTap={{ scale: 0.96 }}
        transition={SPRING_TACTILE}
        onClick={togglePopover}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`h-10 px-3 rounded-xl border inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap shrink-0 tabular-nums transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25 ${
          open || hasActiveRange
            ? 'border-[#16A34A]/65 bg-emerald-50/70 dark:bg-emerald-950/35 text-[#0B3D2C] dark:text-[#86EFAC] ring-2 ring-[#16A34A]/12'
            : 'border-[#DCE5E0] dark:border-white/10 bg-[#FAFBFB] dark:bg-[#0B1711] text-[#47584D] dark:text-[#B4C8BC] hover:border-[#A8BDB0] dark:hover:border-white/20 hover:text-[#111C15] dark:hover:text-white'
        } ${triggerClassName}`}
      >
        <Calendar className="w-3.5 h-3.5 shrink-0 pointer-events-none" />
        <span>{activeLabel}</span>
      </motion.button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={popoverRef}
                role="dialog"
                aria-label="Filter Rentang Tanggal"
                data-date-range-popover="true"
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                initial={{ opacity: 0, y: pos.openUp ? 6 : -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: pos.openUp ? 6 : -6, scale: 0.98 }}
                transition={{ duration: 0.2, ease: EASE_IOS }}
                style={{
                  position: 'fixed',
                  top: pos.openUp ? undefined : pos.top,
                  bottom: pos.openUp ? window.innerHeight - pos.top : undefined,
                  left: pos.left,
                  width: 'min(376px, calc(100vw - 24px))',
                  transformOrigin: pos.origin,
                  zIndex: 75,
                }}
                className="pointer-events-auto rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-white/10 shadow-[0_20px_50px_rgba(11,61,44,0.14)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)] p-4"
              >
                {/* Header */}
                <div className="flex items-center justify-between gap-2 pb-2.5 mb-3 border-b border-[#EDF1EE] dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#0B3D2C] dark:text-[#86EFAC] pointer-events-none" />
                    <span className="text-xs font-bold text-[#111C15] dark:text-white">
                      Rentang Tanggal
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Tutup filter rentang tanggal"
                    className="rounded-lg p-1 text-[#627569] hover:text-[#111C15] dark:text-[#96B09F] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20] transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* 5 Quick Preset Pills */}
                <div className="flex flex-wrap gap-1.5 mb-3.5">
                  {QUICK_DATE_PRESETS.map((preset) => {
                    const isActive = activeDraftPreset === preset.id;
                    return (
                      <motion.button
                        key={preset.id}
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRING_TACTILE}
                        onClick={() => handleSelectPreset(preset.id)}
                        className={`px-2.5 py-1.5 rounded-full text-[11px] font-semibold border transition-colors ${
                          isActive
                            ? 'bg-[#0B3D2C] dark:bg-[#16A34A] text-white border-[#0B3D2C] dark:border-[#16A34A] shadow-xs'
                            : 'bg-[#F4F7F5] dark:bg-[#0B1711] hover:bg-[#E7F0EA] dark:hover:bg-[#162B20] text-[#35493D] dark:text-[#CBE0D3] border-[#E2E8E5] dark:border-white/10'
                        }`}
                      >
                        {preset.label}
                      </motion.button>
                    );
                  })}
                </div>

                {/* Dual Visible Native Date Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#47584D] dark:text-[#96B09F] mb-1.5">
                      Dari Tanggal
                    </label>
                    <VisibleDateInput
                      value={draftStart}
                      onChange={handleDraftStartChange}
                      ariaLabel="Dari Tanggal"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#47584D] dark:text-[#96B09F] mb-1.5">
                      Sampai Tanggal
                    </label>
                    <VisibleDateInput
                      value={draftEnd}
                      min={draftStart || undefined}
                      onChange={setDraftEnd}
                      ariaLabel="Sampai Tanggal"
                    />
                  </div>
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between gap-2 pt-3 mt-3.5 border-t border-[#EDF1EE] dark:border-white/10">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={handleApply}
                    className="bg-[#0B3D2C] hover:bg-[#082F22] dark:bg-[#16A34A] dark:hover:bg-[#15803D] text-white rounded-full px-5 py-2 text-xs font-semibold transition-colors shadow-xs"
                  >
                    Terapkan
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
