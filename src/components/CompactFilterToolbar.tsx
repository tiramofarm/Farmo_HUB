import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpDown, Check, Search, X } from 'lucide-react';
import type { SearchableOption } from './SearchableDropdown';
import { DateRangeFilterPopover } from './DateRangeFilterPopover';
import {
  FilterDataPopover,
  type FilterDataApplyPayload,
  type FilterDataField,
} from './FilterDataPopover';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

export interface CompactSortOption {
  value: string;
  label: string;
  subtitle?: string;
}

export interface FilterFieldConfig extends Omit<FilterDataField, 'type'> {
  type: 'select' | 'searchable-select' | 'date';
  options?: SearchableOption[];
}

export interface CompactFilterToolbarProps {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  /** Sort dropdown options (↑↓ icon button) */
  sortOptions?: readonly CompactSortOption[];
  sortValue?: string;
  defaultSortValue?: string;
  onSortChange?: (value: string) => void;
  /** Dynamic multi-criteria popover filters */
  filters?: FilterFieldConfig[];
  values?: Record<string, string>;
  onApplyFilters?: (nextValues: Record<string, string>) => void;
  /** Atomic callback applying both dropdown filter values AND date range in a single state update */
  onApplyAll?: (payload: FilterDataApplyPayload) => void;
  onResetFilters?: () => void;
  /** Built-in Quick Date Picker + Dari/Sampai Tanggal in popover */
  showDateRange?: boolean;
  dateFrom?: string;
  dateTo?: string;
  onDateRangeChange?: (range: { dateFrom: string; dateTo: string }) => void;
  /** Right-side dynamic counter */
  resultCount: number;
  totalCount?: number;
  countLabel: string;
  /** Optional extra controls on right (e.g. ExcelToolbarMenu) */
  rightSlot?: ReactNode;
  className?: string;
  ariaLabel?: string;
}

interface PopoverPosition {
  top: number;
  left: number;
  openUp: boolean;
  origin: string;
}

function computeAnchoredPosition(
  trigger: HTMLElement | null,
  popoverWidth: number,
  estimatedHeight: number,
  alignRight = false
): PopoverPosition {
  if (!trigger) return { top: 80, left: 16, openUp: false, origin: 'top left' };
  const r = trigger.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const safeWidth = Math.min(popoverWidth, vw - 24);
  const spaceBelow = vh - r.bottom;
  const openUp = spaceBelow < estimatedHeight + 16 && r.top > estimatedHeight + 16;

  const rawLeft = alignRight ? r.right - safeWidth : r.left;
  const left = Math.max(12, Math.min(rawLeft, vw - safeWidth - 12));
  const top = openUp ? r.top - 8 : r.bottom + 8;
  const originX = alignRight ? 'right' : 'left';
  const originY = openUp ? 'bottom' : 'top';

  return {
    top,
    left,
    openUp,
    origin: `${originY} ${originX}`,
  };
}

export function CompactFilterToolbar({
  search,
  onSearchChange,
  searchPlaceholder = 'Cari kode, nama, pihak terkait, siklus...',
  sortOptions,
  sortValue,
  defaultSortValue,
  onSortChange,
  filters = [],
  values = {},
  onApplyFilters,
  onApplyAll,
  onResetFilters,
  showDateRange = false,
  dateFrom = '',
  dateTo = '',
  onDateRangeChange,
  resultCount,
  totalCount,
  countLabel,
  rightSlot,
  className = '',
  ariaLabel = 'Panel Filter Data',
}: CompactFilterToolbarProps) {
  const [sortOpen, setSortOpen] = useState(false);
  const sortTriggerRef = useRef<HTMLButtonElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  const [sortPos, setSortPos] = useState<PopoverPosition>({
    top: 0,
    left: 0,
    openUp: false,
    origin: 'top left',
  });

  const openSortMenu = useCallback(() => {
    const estH = Math.min((sortOptions?.length || 4) * 46 + 20, 320);
    setSortPos(computeAnchoredPosition(sortTriggerRef.current, 248, estH, false));
    setSortOpen(true);
  }, [sortOptions?.length]);

  const closeSortMenu = useCallback(() => {
    setSortOpen(false);
  }, []);

  const effectiveDefaultSort = defaultSortValue ?? sortOptions?.[0]?.value ?? '';
  const isCustomSort = Boolean(sortOptions && sortValue && sortValue !== effectiveDefaultSort);
  const hasAnyPopoverControl = filters.length > 0 || showDateRange;

  useEffect(() => {
    if (!sortOpen) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (
        sortMenuRef.current &&
        !sortMenuRef.current.contains(target) &&
        sortTriggerRef.current &&
        !sortTriggerRef.current.contains(target)
      ) {
        setSortOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortOpen(false);
    };

    const handleResize = () => {
      const estH = Math.min((sortOptions?.length || 4) * 46 + 20, 320);
      setSortPos(computeAnchoredPosition(sortTriggerRef.current, 248, estH, false));
    };

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [sortOpen, sortOptions?.length]);

  const handleApplyFromFilterPopover = useCallback(
    (payload: FilterDataApplyPayload) => {
      if (onApplyAll) {
        onApplyAll(payload);
        return;
      }
      onApplyFilters?.(payload.values);
      if (
        showDateRange &&
        onDateRangeChange &&
        (payload.dateFrom !== dateFrom || payload.dateTo !== dateTo)
      ) {
        onDateRangeChange({ dateFrom: payload.dateFrom, dateTo: payload.dateTo });
      }
    },
    [onApplyAll, onApplyFilters, showDateRange, onDateRangeChange, dateFrom, dateTo]
  );

  const handleResetFromFilterPopover = useCallback(() => {
    if (onResetFilters) {
      onResetFilters();
      return;
    }
    const resetVals: Record<string, string> = {};
    for (const f of filters) {
      resetVals[f.key] = f.defaultValue ?? (f.type === 'date' ? '' : 'ALL');
    }
    if (onApplyAll) {
      onApplyAll({ values: resetVals, dateFrom: '', dateTo: '' });
      return;
    }
    onApplyFilters?.(resetVals);
    onDateRangeChange?.({ dateFrom: '', dateTo: '' });
  }, [onResetFilters, filters, onApplyAll, onApplyFilters, onDateRangeChange]);

  const selectedSortOption = useMemo(
    () => sortOptions?.find((o) => o.value === sortValue) || sortOptions?.[0],
    [sortOptions, sortValue]
  );

  return (
    <section
      aria-label={ariaLabel}
      className={`rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-white/10 px-3 py-2.5 shadow-sm ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2.5">
        {/* 1. Search Bar (Flexible) */}
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#627569] dark:text-[#96B09F] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="w-full h-10 pl-10 pr-9 rounded-xl text-[13px] bg-[#FAFBFB] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-white/10 hover:border-[#A8BDB0] dark:hover:border-white/20 text-[#111C15] dark:text-white placeholder:text-[#84988C] dark:placeholder:text-[#6E8B79] focus:outline-none focus:bg-white dark:focus:bg-[#0D1C14] focus:border-[#0B3D2C] dark:focus:border-[#34D399] focus:ring-2 focus:ring-[#0B3D2C]/12 dark:focus:ring-[#34D399]/15 transition-colors"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Bersihkan pencarian"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-[#7A8D81] hover:text-[#111C15] dark:hover:text-white hover:bg-[#EDF3EF] dark:hover:bg-[#193024] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 2. Sort Icon Button (↑↓) */}
        {sortOptions && sortOptions.length > 0 && onSortChange && (
          <motion.button
            ref={sortTriggerRef}
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={() => (sortOpen ? setSortOpen(false) : openSortMenu())}
            aria-haspopup="listbox"
            aria-expanded={sortOpen}
            aria-label={`Urutkan data: ${selectedSortOption?.label || 'Default'}`}
            title={`Urutkan: ${selectedSortOption?.label || 'Default'}`}
            className={`relative h-10 w-10 rounded-xl border inline-flex items-center justify-center shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25 ${
              sortOpen || isCustomSort
                ? 'border-[#16A34A]/65 bg-emerald-50/75 dark:bg-emerald-950/35 text-[#0B3D2C] dark:text-[#86EFAC] ring-2 ring-[#16A34A]/12'
                : 'border-[#DCE5E0] dark:border-white/10 bg-[#FAFBFB] dark:bg-[#0B1711] text-[#47584D] dark:text-[#B4C8BC] hover:border-[#A8BDB0] dark:hover:border-white/20 hover:text-[#111C15] dark:hover:text-white'
            }`}
          >
            <ArrowUpDown className="w-4 h-4 pointer-events-none" />
            {isCustomSort && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#16A34A] border-2 border-white dark:border-[#0F1F17]" />
            )}
          </motion.button>
        )}

        {/* 3. Reusable Filter Data Popover Button + Badge */}
        {hasAnyPopoverControl && (
          <FilterDataPopover
            fields={filters}
            values={values}
            showDateRange={Boolean(showDateRange && (onDateRangeChange || onApplyAll))}
            dateFrom={dateFrom}
            dateTo={dateTo}
            onApply={handleApplyFromFilterPopover}
            onReset={handleResetFromFilterPopover}
            onBeforeOpen={closeSortMenu}
            align="left"
          />
        )}

        {/* 4. Quick Date Picker Button (Reusable DateRangeFilterPopover) */}
        {showDateRange && (onDateRangeChange || onApplyAll) && (
          <DateRangeFilterPopover
            startDate={dateFrom}
            endDate={dateTo}
            onChange={({ startDate, endDate }) => {
              if (onDateRangeChange) {
                onDateRangeChange({ dateFrom: startDate, dateTo: endDate });
              } else if (onApplyAll) {
                onApplyAll({ values, dateFrom: startDate, dateTo: endDate });
              }
            }}
            onBeforeOpen={closeSortMenu}
            align="right"
          />
        )}

        {/* 5. Right Dynamic Counter + Optional Slot */}
        <div className="flex items-center gap-2.5 ml-auto shrink-0">
          <div className="inline-flex items-center gap-1.5 px-2 py-1 text-xs text-[#54675B] dark:text-[#96B09F] tabular-nums whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] shrink-0" />
            <span className="font-bold text-[#111C15] dark:text-white">{resultCount}</span>
            {totalCount !== undefined && totalCount !== resultCount && (
              <span className="text-[#7A8D81] dark:text-[#7E9988]">/ {totalCount}</span>
            )}
            <span>{countLabel}</span>
          </div>
          {rightSlot}
        </div>
      </div>

      {/* PORTAL 1: Sort Dropdown */}
      {typeof document !== 'undefined' &&
        sortOptions &&
        onSortChange &&
        createPortal(
          <AnimatePresence>
            {sortOpen && (
              <motion.div
                ref={sortMenuRef}
                role="listbox"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                initial={{ opacity: 0, y: sortPos.openUp ? 6 : -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: sortPos.openUp ? 6 : -6, scale: 0.98 }}
                transition={{ duration: 0.18, ease: EASE_IOS }}
                style={{
                  position: 'fixed',
                  top: sortPos.openUp ? undefined : sortPos.top,
                  bottom: sortPos.openUp ? window.innerHeight - sortPos.top : undefined,
                  left: sortPos.left,
                  width: 248,
                  transformOrigin: sortPos.origin,
                  zIndex: 75,
                }}
                className="pointer-events-auto rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-white/10 shadow-[0_20px_50px_rgba(11,61,44,0.12)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)] p-1.5 max-h-[320px] overflow-y-auto sidebar-scroll"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-[#627569] dark:text-[#96B09F]">
                  Urutkan Data
                </div>
                <div className="space-y-0.5">
                  {sortOptions.map((opt) => {
                    const isSelected = opt.value === (sortValue ?? effectiveDefaultSort);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => {
                          onSortChange(opt.value);
                          setSortOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-left transition-colors ${
                          isSelected
                            ? 'bg-[#EDF3EF] dark:bg-[#0B5D2A]/25 text-[#0B3D2C] dark:text-[#86EFAC]'
                            : 'text-[#23342A] dark:text-[#D1E3D8] hover:bg-[#F4F7F5] dark:hover:bg-[#13261C]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className={`text-xs leading-snug truncate ${
                              isSelected ? 'font-bold' : 'font-medium'
                            }`}
                          >
                            {opt.label}
                          </div>
                          {opt.subtitle && (
                            <div className="text-[11px] text-[#627569] dark:text-[#96B09F] truncate">
                              {opt.subtitle}
                            </div>
                          )}
                        </div>
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-[#16A34A] dark:text-[#86EFAC] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </section>
  );
}
