import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import Fuse from 'fuse.js';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SearchableOption {
  value: string;
  label: string;
  subtitle?: string;
  badge?: string;
  keywords?: string;
  disabled?: boolean;
}

interface SearchableDropdownProps {
  options: SearchableOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  /** Compact size for filter bars & toolbars */
  size?: 'sm' | 'md';
  /** Pill shape for rounded-full filter panels */
  variant?: 'default' | 'pill';
  /** Whether to show inline search input inside popover (default true) */
  searchable?: boolean;
  /** Accessible label */
  ariaLabel?: string;
}

const EASE_EMIL = [0.32, 0.72, 0, 1] as const;
/** Strict 3 items visible: 3 x 42px = 126px */
const ITEM_HEIGHT_PX = 42;
const MAX_VISIBLE_ITEMS = 3;
const LIST_MAX_HEIGHT_PX = ITEM_HEIGHT_PX * MAX_VISIBLE_ITEMS; // 126px

interface PopupRect {
  top: number;
  left: number;
  width: number;
  openUp: boolean;
}

export function SearchableDropdown({
  options,
  value,
  onChange,
  placeholder = 'Pilih opsi...',
  searchPlaceholder = 'Cari opsi...',
  emptyLabel = 'Tidak ada opsi yang cocok',
  disabled = false,
  className = '',
  triggerClassName = '',
  size = 'md',
  variant = 'default',
  searchable = true,
  ariaLabel,
}: SearchableDropdownProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [rect, setRect] = useState<PopupRect>({
    top: 0,
    left: 0,
    width: 240,
    openUp: false,
  });

  const safeOptions = useMemo(() => (Array.isArray(options) ? options : []), [options]);

  const selectedOption = useMemo(
    () => safeOptions.find((opt) => opt.value === value) || null,
    [safeOptions, value]
  );

  const fuse = useMemo(
    () =>
      new Fuse(safeOptions, {
        keys: ['label', 'subtitle', 'badge', 'keywords', 'value'],
        threshold: 0.35,
        ignoreLocation: true,
        minMatchCharLength: 1,
      }),
    [safeOptions]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim();
    if (!q) return safeOptions;
    const lower = q.toLowerCase();
    const directMatches = safeOptions.filter(
      (opt) =>
        opt.label.toLowerCase().includes(lower) ||
        (opt.subtitle && opt.subtitle.toLowerCase().includes(lower)) ||
        (opt.badge && opt.badge.toLowerCase().includes(lower)) ||
        (opt.keywords && opt.keywords.toLowerCase().includes(lower))
    );
    const fuseMatches = fuse.search(q).map((r) => r.item);
    const seen = new Set<string>();
    const merged: SearchableOption[] = [];
    for (const item of [...directMatches, ...fuseMatches]) {
      if (!seen.has(item.value)) {
        seen.add(item.value);
        merged.push(item);
      }
    }
    return merged;
  }, [safeOptions, query, fuse]);

  const computeRect = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const estimatedHeight = 46 + LIST_MAX_HEIGHT_PX + 32;
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < estimatedHeight + 16 && r.top > estimatedHeight;
    const width = Math.max(r.width, 220);
    const left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12));
    setRect({
      top: openUp ? r.top - 6 : r.bottom + 6,
      left,
      width,
      openUp,
    });
  }, []);

  const handleOpenToggle = () => {
    if (disabled) return;
    if (!open) {
      computeRect();
      setQuery('');
      setHighlightIndex(0);
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open || !searchable) return;
    const t = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(t);
  }, [open, searchable]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleWindowResize = () => {
      computeRect();
    };

    const handleExternalScroll = (e: Event) => {
      // Do NOT close when scrolling inside the dropdown list itself
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      // Reposition cleanly if scrolling inside an enclosing FilterDataPopover
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('[data-filter-data-popover="true"]')
      ) {
        computeRect();
        return;
      }
      setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleWindowResize);
    window.addEventListener('scroll', handleExternalScroll, true);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleWindowResize);
      window.removeEventListener('scroll', handleExternalScroll, true);
    };
  }, [open, computeRect]);

  const selectOption = (opt: SearchableOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((prev) => Math.min(prev + 1, Math.max(0, filteredOptions.length - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((prev) => Math.max(prev - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const active = filteredOptions[highlightIndex];
      if (active) selectOption(active);
    }
  };

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.children[highlightIndex] as HTMLElement | undefined;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightIndex, open]);

  return (
    <div className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          handleOpenToggle();
        }}
        className={`w-full flex items-center justify-between gap-2 text-left border transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25 ${
          variant === 'pill'
            ? 'h-10 px-4 rounded-full text-[13.5px] bg-white dark:bg-[#0B1711]'
            : size === 'sm'
              ? 'px-3 py-1.5 text-xs rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711]'
              : 'px-3.5 py-2.5 text-sm rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711]'
        } ${
          open
            ? 'border-[#0B5D2A] dark:border-[#34D399] bg-white dark:bg-[#0F1F17] ring-2 ring-[#0B5D2A]/12 dark:ring-[#34D399]/15'
            : variant === 'pill'
              ? 'border-[#D7E2DC] dark:border-[#243D30] hover:border-[#9EB5A8] dark:hover:border-[#345946]'
              : 'border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#B6C7BC] dark:hover:border-[#2E4F3E]'
        } ${triggerClassName}`}
      >
        <span
          className={`truncate font-medium ${
            selectedOption
              ? 'text-[#111C15] dark:text-white'
              : 'text-[#7A8D81] dark:text-[#86A190]'
          }`}
        >
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#627569] dark:text-[#96B09F] shrink-0 pointer-events-none transition-transform duration-200 ${
            open ? 'rotate-180 text-[#0B5D2A] dark:text-[#86EFAC]' : ''
          }`}
        />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                role="listbox"
                data-searchable-dropdown-portal="true"
                onMouseDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                initial={{ opacity: 0, scale: 0.95, y: rect.openUp ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: rect.openUp ? 4 : -4 }}
                transition={{ duration: 0.25, ease: EASE_EMIL }}
                style={{
                  position: 'fixed',
                  top: rect.openUp ? undefined : rect.top,
                  bottom: rect.openUp ? window.innerHeight - rect.top : undefined,
                  left: rect.left,
                  width: rect.width,
                  transformOrigin: rect.openUp ? 'bottom center' : 'top center',
                  zIndex: 85,
                }}
                onWheel={(e) => e.stopPropagation()}
                className="pointer-events-auto bg-white/98 dark:bg-[#0F1F17]/98 backdrop-blur-xl border border-[#DCE5E0] dark:border-[#1E3328] rounded-2xl shadow-xl shadow-[#07110B]/15 overflow-hidden"
              >
                {/* Real-time search input */}
                {searchable && (
                  <div className="p-2 border-b border-[#EDF3EF] dark:border-[#1E3328] flex items-center gap-2 bg-[#FAFBFB] dark:bg-[#0B1711]">
                    <Search className="w-3.5 h-3.5 text-[#7A8D81] dark:text-[#86A190] shrink-0 ml-1 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={handleInputKeyDown}
                      placeholder={searchPlaceholder}
                      className="w-full bg-transparent text-xs text-[#111C15] dark:text-white placeholder:text-[#8A9D91] dark:placeholder:text-[#6E8B79] focus:outline-none py-1"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Hapus pencarian"
                        className="p-0.5 rounded-md text-[#7A8D81] hover:text-[#111C15] dark:hover:text-white hover:bg-[#EDF3EF] dark:hover:bg-[#193024]"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}

                {/* Strict 3-item visible scrollable option list */}
                <div
                  ref={listRef}
                  style={{ maxHeight: `${LIST_MAX_HEIGHT_PX}px` }}
                  className="overflow-y-auto overscroll-contain divide-y divide-[#F3F6F4] dark:divide-[#1A2D23] sidebar-scroll"
                >
                  {filteredOptions.length === 0 ? (
                    <div className="px-3.5 py-5 text-center text-xs text-[#7A8D81] dark:text-[#86A190]">
                      {emptyLabel}
                    </div>
                  ) : (
                    filteredOptions.map((opt, idx) => {
                      const isSelected = opt.value === value;
                      const isHighlighted = idx === highlightIndex;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          disabled={opt.disabled}
                          onMouseEnter={() => setHighlightIndex(idx)}
                          onClick={() => selectOption(opt)}
                          style={{ height: `${ITEM_HEIGHT_PX}px` }}
                          className={`w-full px-3 flex items-center justify-between gap-2 text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            isSelected
                              ? 'bg-[#EDF3EF] dark:bg-[#0B5D2A]/25 text-[#0B3D2C] dark:text-[#86EFAC] font-semibold'
                              : isHighlighted
                                ? 'bg-[#F6F8F7] dark:bg-[#13261C] text-[#111C15] dark:text-white'
                                : 'bg-white dark:bg-[#0F1F17] text-[#23342A] dark:text-[#D1E3D8]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] leading-tight truncate">{opt.label}</div>
                            {opt.subtitle && (
                              <div className="text-[11px] leading-tight text-[#627569] dark:text-[#96B09F] truncate">
                                {opt.subtitle}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {opt.badge && (
                              <span className="text-[10px] font-mono font-semibold text-[#54675B] dark:text-[#96B09F]">
                                {opt.badge}
                              </span>
                            )}
                            {isSelected && (
                              <Check className="w-3.5 h-3.5 text-[#0B3D2C] dark:text-[#86EFAC]" />
                            )}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Subtle scroll cue when more than 3 items exist */}
                {filteredOptions.length > MAX_VISIBLE_ITEMS && (
                  <div className="px-3 py-1.5 bg-[#FAFBFB] dark:bg-[#0B1711] border-t border-[#EDF3EF] dark:border-[#1E3328] text-[11px] text-[#7A8D81] dark:text-[#86A190] flex items-center justify-between tabular-nums">
                    <span>Menampilkan 3 dari {filteredOptions.length} opsi</span>
                    <span>Gulir untuk lainnya</span>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
}
