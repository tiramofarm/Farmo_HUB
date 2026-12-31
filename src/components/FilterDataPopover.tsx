import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { SearchableDropdown, type SearchableOption } from './SearchableDropdown';
import { VisibleDateInput } from './DateRangeFilterPopover';
import { toDateOnlyString } from '../utils/dateFilterHelper';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

export interface FilterDataField {
  key: string;
  label: string;
  type: 'select' | 'searchable-select' | 'date';
  placeholder?: string;
  searchPlaceholder?: string;
  options?: SearchableOption[];
  defaultValue?: string;
  searchable?: boolean;
  span?: 1 | 2;
}

export interface FilterDataApplyPayload {
  values: Record<string, string>;
  dateFrom: string;
  dateTo: string;
}

export interface FilterDataPopoverProps {
  fields?: FilterDataField[];
  values?: Record<string, string>;
  showDateRange?: boolean;
  dateFrom?: string;
  dateTo?: string;
  onApply: (payload: FilterDataApplyPayload) => void;
  onReset: () => void;
  title?: string;
  triggerLabel?: string;
  align?: 'left' | 'right';
  triggerClassName?: string;
  /** Optional callback fired right before opening so sibling popovers can close cleanly */
  onBeforeOpen?: () => void;
}

interface AnchorPosition {
  top: number;
  left: number;
  openUp: boolean;
  origin: string;
}

function computeFilterPopoverPosition(
  trigger: HTMLElement | null,
  fieldCount: number,
  align: 'left' | 'right'
): AnchorPosition {
  if (!trigger || typeof window === 'undefined') {
    return { top: 80, left: 16, openUp: false, origin: `top ${align}` };
  }
  const popoverWidth = 468;
  const rows = Math.max(1, Math.ceil(fieldCount / 2));
  const estimatedHeight = Math.min(rows * 78 + 140, 480);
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

/**
 * Reusable universal "Filter Data" popover card across all FARMO HUB modules.
 * - Separates draft state from applied state (commits atomically on "Terapkan").
 * - Renders in a Portal (`zIndex: 75`) immune to parent `overflow-hidden` and sticky headers.
 * - Protects against premature close when interacting with SearchableDropdown portals or native date inputs.
 */
export function FilterDataPopover({
  fields = [],
  values = {},
  showDateRange = true,
  dateFrom = '',
  dateTo = '',
  onApply,
  onReset,
  title = 'Filter Data',
  triggerLabel = 'Filter',
  align = 'left',
  triggerClassName = '',
  onBeforeOpen,
}: FilterDataPopoverProps) {
  const [open, setOpen] = useState(false);
  const [draftValues, setDraftValues] = useState<Record<string, string>>(values);
  const [draftDateFrom, setDraftDateFrom] = useState(dateFrom);
  const [draftDateTo, setDraftDateTo] = useState(dateTo);
  const [pos, setPos] = useState<AnchorPosition>({
    top: 80,
    left: 16,
    openUp: false,
    origin: `top ${align}`,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const totalFieldSlots = fields.length + (showDateRange ? 2 : 0);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    for (const f of fields) {
      const def = f.defaultValue ?? (f.type === 'date' ? '' : 'ALL');
      const cur = values[f.key] ?? def;
      if (cur !== def && cur !== '') count += 1;
    }
    if (showDateRange && (toDateOnlyString(dateFrom) || toDateOnlyString(dateTo))) {
      count += 1;
    }
    return count;
  }, [fields, values, showDateRange, dateFrom, dateTo]);

  const openPopover = useCallback(() => {
    onBeforeOpen?.();
    setDraftValues({ ...values });
    setDraftDateFrom(toDateOnlyString(dateFrom));
    setDraftDateTo(toDateOnlyString(dateTo));
    setPos(computeFilterPopoverPosition(triggerRef.current, totalFieldSlots, align));
    setOpen(true);
  }, [values, dateFrom, dateTo, totalFieldSlots, align, onBeforeOpen]);

  const togglePopover = () => {
    if (open) {
      setOpen(false);
    } else {
      openPopover();
    }
  };

  useEffect(() => {
    if (!open) return;

    const handleOutsideMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Never close FilterDataPopover when clicking inside an open SearchableDropdown portal
      if (target.closest('[data-searchable-dropdown-portal="true"]')) {
        return;
      }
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
      setPos(computeFilterPopoverPosition(triggerRef.current, totalFieldSlots, align));
    };

    document.addEventListener('mousedown', handleOutsideMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleOutsideMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, totalFieldSlots, align]);

  const handleDraftDateFromChange = (nextFrom: string) => {
    const clean = toDateOnlyString(nextFrom);
    setDraftDateFrom(clean);
    if (clean && draftDateTo && draftDateTo < clean) {
      setDraftDateTo(clean);
    }
  };

  const handleDraftDateToChange = (nextTo: string) => {
    setDraftDateTo(toDateOnlyString(nextTo));
  };

  const handleApply = () => {
    let nextFrom = toDateOnlyString(draftDateFrom);
    let nextTo = toDateOnlyString(draftDateTo);
    if (nextFrom && nextTo && nextFrom > nextTo) {
      [nextFrom, nextTo] = [nextTo, nextFrom];
    }
    onApply({
      values: { ...draftValues },
      dateFrom: nextFrom,
      dateTo: nextTo,
    });
    setOpen(false);
  };

  const handleReset = () => {
    const resetVals: Record<string, string> = {};
    for (const f of fields) {
      resetVals[f.key] = f.defaultValue ?? (f.type === 'date' ? '' : 'ALL');
    }
    setDraftValues(resetVals);
    setDraftDateFrom('');
    setDraftDateTo('');
    onReset();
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
        className={`h-10 px-3.5 rounded-xl border inline-flex items-center gap-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25 ${
          open || activeFilterCount > 0
            ? 'border-[#16A34A]/70 bg-emerald-50/80 dark:bg-emerald-950/40 text-[#0B3D2C] dark:text-[#86EFAC] ring-2 ring-[#16A34A]/15 shadow-[0_0_0_1px_rgba(22,163,74,0.08)]'
            : 'border-[#DCE5E0] dark:border-white/10 bg-[#FAFBFB] dark:bg-[#0B1711] text-[#2F4236] dark:text-[#D1E3D8] hover:border-[#A8BDB0] dark:hover:border-white/20 hover:bg-white dark:hover:bg-[#13261C]'
        } ${triggerClassName}`}
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 pointer-events-none" />
        <span>{triggerLabel}</span>
        {activeFilterCount > 0 && (
          <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#16A34A] text-white text-[11px] font-bold tabular-nums leading-none">
            {activeFilterCount}
          </span>
        )}
      </motion.button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={popoverRef}
                role="dialog"
                aria-label={title}
                data-filter-data-popover="true"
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
                  width: 'min(468px, calc(100vw - 24px))',
                  transformOrigin: pos.origin,
                  zIndex: 75,
                }}
                className="pointer-events-auto rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-white/10 shadow-[0_20px_50px_rgba(11,61,44,0.14)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)] p-4"
              >
                {/* Header */}
                <div className="flex items-center justify-between gap-2 pb-3 mb-3.5 border-b border-[#EDF1EE] dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-[#0B3D2C] dark:text-[#86EFAC] pointer-events-none" />
                    <span className="text-sm font-bold text-[#111C15] dark:text-white">
                      {title}
                    </span>
                    {activeFilterCount > 0 && (
                      <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#16A34A] text-white text-[11px] font-bold tabular-nums">
                        {activeFilterCount}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label={`Tutup ${title}`}
                    className="p-1.5 rounded-lg text-[#627569] hover:text-[#111C15] dark:text-[#96B09F] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20] transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* 2-Column Dynamic Filter Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 max-h-[60vh] overflow-y-auto sidebar-scroll pr-0.5">
                  {fields.map((field) => {
                    const def = field.defaultValue ?? (field.type === 'date' ? '' : 'ALL');
                    const currentVal = draftValues[field.key] ?? def;
                    const safeOptions =
                      field.options && field.options.length > 0
                        ? field.options
                        : [{ value: def || 'ALL', label: field.placeholder || `Semua ${field.label}` }];

                    return (
                      <div
                        key={field.key}
                        className={field.span === 2 ? 'sm:col-span-2' : undefined}
                      >
                        <label className="block text-[11.5px] font-semibold text-[#47584D] dark:text-[#96B09F] mb-1.5">
                          {field.label}
                        </label>
                        {field.type === 'date' ? (
                          <VisibleDateInput
                            value={currentVal}
                            onChange={(val) =>
                              setDraftValues((prev) => ({
                                ...prev,
                                [field.key]: toDateOnlyString(val),
                              }))
                            }
                            ariaLabel={field.label}
                          />
                        ) : (
                          <SearchableDropdown
                            size="sm"
                            triggerClassName="h-10 rounded-xl text-xs bg-[#FAFBFB] dark:bg-[#0B1711]"
                            value={currentVal}
                            onChange={(val) =>
                              setDraftValues((prev) => ({ ...prev, [field.key]: val }))
                            }
                            options={safeOptions}
                            placeholder={field.placeholder || `Pilih ${field.label}`}
                            searchPlaceholder={
                              field.searchPlaceholder || `Cari ${field.label.toLowerCase()}...`
                            }
                            searchable={field.searchable !== false}
                            ariaLabel={field.label}
                          />
                        )}
                      </div>
                    );
                  })}

                  {showDateRange && (
                    <>
                      <div>
                        <label className="block text-[11.5px] font-semibold text-[#47584D] dark:text-[#96B09F] mb-1.5">
                          Dari Tanggal
                        </label>
                        <VisibleDateInput
                          value={draftDateFrom}
                          onChange={handleDraftDateFromChange}
                          ariaLabel="Dari Tanggal"
                        />
                      </div>
                      <div>
                        <label className="block text-[11.5px] font-semibold text-[#47584D] dark:text-[#96B09F] mb-1.5">
                          Sampai Tanggal
                        </label>
                        <VisibleDateInput
                          value={draftDateTo}
                          min={draftDateFrom || undefined}
                          onChange={handleDraftDateToChange}
                          ariaLabel="Sampai Tanggal"
                        />
                      </div>
                    </>
                  )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between gap-3 pt-3.5 mt-3.5 border-t border-[#EDF1EE] dark:border-white/10">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={handleReset}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F2F6F4] dark:hover:bg-[#162B20] transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 pointer-events-none" />
                    <span>Reset Filter</span>
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={handleApply}
                    className="bg-[#0B3D2C] hover:bg-[#082F22] dark:bg-[#16A34A] dark:hover:bg-[#15803D] text-white rounded-full px-5 py-2 text-xs font-medium transition-colors whitespace-nowrap shadow-xs"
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

export interface FilterEmptyStateProps {
  title?: string;
  description?: string;
  message?: string;
  onReset?: () => void;
  resetLabel?: string;
}

export function FilterEmptyState({
  title,
  description,
  message = 'Tidak ada data yang cocok dengan filter saat ini.',
  onReset,
  resetLabel = 'Reset Filter',
}: FilterEmptyStateProps) {
  const body = description || message;
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-8 px-4 text-center">
      {title && (
        <p className="text-sm font-semibold text-[#111C15] dark:text-white">{title}</p>
      )}
      <p className="text-xs text-[#6B7E72] dark:text-[#96B09F] max-w-md">{body}</p>
      {onReset && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          transition={SPRING_TACTILE}
          onClick={onReset}
          className="mt-1 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-[#DCE5E0] dark:border-white/15 bg-white dark:bg-[#0B1711] hover:bg-[#F2F6F4] dark:hover:bg-[#162B20] text-xs font-semibold text-[#0B3D2C] dark:text-[#86EFAC] transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{resetLabel}</span>
        </motion.button>
      )}
    </div>
  );
}
