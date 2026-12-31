import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown } from 'lucide-react';
import { EASE_IOS } from '../utils/motion';

export type SortDirection = 'asc' | 'desc';

export interface SortOption<F extends string = string> {
  value: F;
  label: string;
  ascLabel?: string;
  descLabel?: string;
}

const STORAGE_PREFIX = 'famohub_sort_';

function readStoredSort<F extends string>(
  storageKey: string,
  defaultField: F,
  defaultDir: SortDirection,
  validFields?: readonly F[]
): { field: F; dir: SortDirection } {
  if (typeof window === 'undefined') {
    return { field: defaultField, dir: defaultDir };
  }
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
    if (!raw) return { field: defaultField, dir: defaultDir };
    const parsed = JSON.parse(raw) as { field?: string; dir?: string };
    const fieldValid =
      typeof parsed.field === 'string' &&
      (!validFields || validFields.includes(parsed.field as F));
    const dirValid = parsed.dir === 'asc' || parsed.dir === 'desc';
    return {
      field: fieldValid ? (parsed.field as F) : defaultField,
      dir: dirValid ? (parsed.dir as SortDirection) : defaultDir,
    };
  } catch {
    return { field: defaultField, dir: defaultDir };
  }
}

/**
 * Persists table sort state ({ field, dir }) per table key in localStorage
 * without triggering any external reads/writes.
 */
export function useTableSort<F extends string>(
  storageKey: string,
  defaultField: F,
  defaultDir: SortDirection = 'desc',
  validFields?: readonly F[]
) {
  const [state, setState] = useState<{ field: F; dir: SortDirection }>(() =>
    readStoredSort(storageKey, defaultField, defaultDir, validFields)
  );

  // Sync whenever table storageKey changes (e.g. switching Master Data tabs)
  const prevKeyRef = useRef(storageKey);
  useEffect(() => {
    if (prevKeyRef.current !== storageKey) {
      prevKeyRef.current = storageKey;
      setState(readStoredSort(storageKey, defaultField, defaultDir, validFields));
    }
  }, [storageKey, defaultField, defaultDir, validFields]);

  const persist = (next: { field: F; dir: SortDirection }) => {
    setState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, JSON.stringify(next));
      } catch {
        // Ignore quota / privacy mode storage errors
      }
    }
  };

  const setSortField = (field: F) => {
    persist({ field, dir: state.dir });
  };

  const setSortDir = (dir: SortDirection) => {
    persist({ field: state.field, dir });
  };

  const toggleSortDir = () => {
    persist({ field: state.field, dir: state.dir === 'asc' ? 'desc' : 'asc' });
  };

  return {
    sortField: state.field,
    sortDir: state.dir,
    setSortField,
    setSortDir,
    toggleSortDir,
  };
}

/**
 * Natural numeric-aware collation for Indonesian strings & codes (e.g. STN-002 < STN-010).
 */
export function compareNatural(a: string | undefined | null, b: string | undefined | null): number {
  return String(a || '').localeCompare(String(b || ''), 'id', {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Safe numeric comparison helper.
 */
export function compareNumbers(a: number | undefined | null, b: number | undefined | null): number {
  return (Number(a) || 0) - (Number(b) || 0);
}

/**
 * Safe ISO date/timestamp string comparison helper.
 */
export function compareDates(a: string | undefined | null, b: string | undefined | null): number {
  return String(a || '').localeCompare(String(b || ''));
}

/**
 * Applies direction multiplier ('asc' -> 1, 'desc' -> -1).
 */
export function applySortDir(cmp: number, dir: SortDirection): number {
  return dir === 'asc' ? cmp : -cmp;
}

interface TableSortControlProps<F extends string> {
  options: readonly SortOption<F>[];
  sortField: F;
  sortDir: SortDirection;
  onChangeField: (field: F) => void;
  onToggleDir: () => void;
  className?: string;
  align?: 'left' | 'right';
}

export function TableSortControl<F extends string>({
  options,
  sortField,
  sortDir,
  onChangeField,
  onToggleDir,
  className = '',
  align = 'right',
}: TableSortControlProps<F>) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeOption = options.find((o) => o.value === sortField) || options[0];
  const activeDirText =
    sortDir === 'asc'
      ? activeOption?.ascLabel || 'Urut Naik (A–Z)'
      : activeOption?.descLabel || 'Urut Turun (Z–A)';

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex items-center gap-1.5 shrink-0 ${className}`}
    >
      {/* Sort Field Trigger */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={`Urutkan berdasarkan: ${activeOption?.label || ''}`}
        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] hover:border-[#0B5D2A]/45 text-xs text-[#111C15] dark:text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25"
      >
        <ArrowUpDown className="w-3.5 h-3.5 text-[#54675B] dark:text-[#86EFAC] shrink-0" />
        <span className="text-[#627569] dark:text-[#96B09F] font-medium whitespace-nowrap">
          Urutkan:
        </span>
        <span className="font-semibold text-[#111C15] dark:text-white whitespace-nowrap max-w-[140px] truncate">
          {activeOption?.label}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[#627569] dark:text-[#96B09F] shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#0B5D2A] dark:text-[#86EFAC]' : ''
          }`}
        />
      </motion.button>

      {/* Direction Toggle Button (Ascending / Descending) */}
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        onClick={onToggleDir}
        title={`Arah Urutan: ${activeDirText} (Klik untuk membalik)`}
        aria-label={`Arah Urutan: ${activeDirText}`}
        className="inline-flex items-center justify-center gap-1 h-9 px-2.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] hover:border-[#0B5D2A]/45 hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] text-xs font-semibold text-[#0B5D2A] dark:text-[#86EFAC] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25"
      >
        {sortDir === 'asc' ? (
          <ArrowUp className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
        ) : (
          <ArrowDown className="w-3.5 h-3.5 shrink-0" strokeWidth={2.2} />
        )}
        <span className="hidden md:inline whitespace-nowrap text-[11px] font-medium text-[#3C5043] dark:text-[#D1E3D8]">
          {sortDir === 'asc' ? 'Naik' : 'Turun'}
        </span>
      </motion.button>

      {/* Origin-Aware Dropdown Popover (250ms) */}
      <AnimatePresence>
        {open && (
          <motion.div
            role="listbox"
            initial={{ opacity: 0, scale: 0.95, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -4 }}
            transition={{ duration: 0.25, ease: EASE_IOS }}
            style={{ transformOrigin: align === 'right' ? 'top right' : 'top left' }}
            className={`absolute top-full mt-1.5 z-40 min-w-[228px] rounded-2xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] shadow-xl shadow-black/10 p-1.5 ${
              align === 'right' ? 'right-0' : 'left-0'
            }`}
          >
            <div className="px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Urutkan Data Berdasarkan
            </div>
            <div className="space-y-0.5">
              {options.map((opt) => {
                const isSelected = opt.value === sortField;
                const hint = sortDir === 'asc' ? opt.ascLabel : opt.descLabel;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChangeField(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors ${
                      isSelected
                        ? 'bg-[#EDF3EF] dark:bg-[#0B5D2A]/25 text-[#0B3D2C] dark:text-[#86EFAC]'
                        : 'text-[#365246] dark:text-[#D1E3D8] hover:bg-[#F4F7F5] dark:hover:bg-[#13261C]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className={`text-xs truncate ${isSelected ? 'font-bold' : 'font-medium'}`}>
                        {opt.label}
                      </div>
                      {hint && (
                        <div className="text-[10px] text-[#6B7E72] dark:text-[#96B09F] truncate">
                          {hint}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
