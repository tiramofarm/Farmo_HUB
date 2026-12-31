import { useEffect, useMemo, useRef, useState } from 'react';
import Fuse from 'fuse.js';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Search, X } from 'lucide-react';
import { EASE_IOS } from '../utils/motion';

export interface SelectOption {
  value: string;
  label: string;
  sublabel?: string;
}

interface SearchableSelectProps {
  label?: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  allowCustom?: boolean;
  disabled?: boolean;
  className?: string;
}

export function SearchableSelect({
  label,
  placeholder = 'Cari atau pilih...',
  value,
  onChange,
  options,
  allowCustom = false,
  disabled = false,
  className = '',
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const fuse = useMemo(
    () =>
      new Fuse(options, {
        keys: ['label', 'sublabel', 'value'],
        threshold: 0.35,
        ignoreLocation: true,
        minMatchCharLength: 2,
      }),
    [options]
  );

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return options;
    if (q.length < 2) {
      const low = q.toLowerCase();
      return options.filter(
        (opt) =>
          opt.label.toLowerCase().includes(low) ||
          (opt.sublabel && opt.sublabel.toLowerCase().includes(low))
      );
    }
    return fuse.search(q).map((r) => r.item);
  }, [options, query, fuse]);

  const selected = options.find((o) => o.value === value);

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-xs font-medium text-[#47584D] mb-1.5">{label}</label>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm bg-white border border-[#E2E8E5] rounded-xl text-left text-[#111C15] hover:border-[#0B5D2A]/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25 disabled:opacity-60 transition-colors"
      >
        <span className={`truncate ${selected || value ? 'text-[#111C15]' : 'text-[#7C8F83]'}`}>
          {selected ? selected.label : value || placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-[#6B7E72] shrink-0 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: -4 }}
            transition={{ duration: 0.25, ease: EASE_IOS }}
            onWheel={(e) => e.stopPropagation()}
            className="origin-top absolute z-50 mt-1.5 w-full bg-white border border-[#E2E8E5] rounded-2xl shadow-[0_12px_32px_rgba(7,17,11,0.12)] overflow-hidden"
          >
            <div className="p-2 border-b border-[#E2E8E5] flex items-center gap-2 bg-[#FAFBFB]">
              <Search className="w-4 h-4 text-[#6B7E72] ml-1 shrink-0" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ketik untuk mencari (toleran typo)..."
                className="w-full bg-transparent text-xs text-[#111C15] placeholder:text-[#8A9B90] focus:outline-none py-1"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="p-1 text-[#6B7E72] hover:text-[#111C15]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {/* Strict 3 visible items: 3 x 42px = 126px */}
            <div
              style={{ maxHeight: '126px' }}
              className="overflow-y-auto overscroll-contain divide-y divide-[#F3F6F4] sidebar-scroll"
            >
              {filtered.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    setQuery('');
                  }}
                  style={{ height: '42px' }}
                  className={`w-full px-3.5 text-left flex flex-col justify-center hover:bg-[#F2F6F4] transition-colors ${
                    opt.value === value
                      ? 'bg-[#EDF3EF] text-[#0B3D2C] font-semibold'
                      : 'text-[#111C15]'
                  }`}
                >
                  <span className="text-[13px] leading-tight truncate">{opt.label}</span>
                  {opt.sublabel && (
                    <span className="text-[11px] leading-tight text-[#6B7E72] truncate">
                      {opt.sublabel}
                    </span>
                  )}
                </button>
              ))}
              {filtered.length === 0 && (
                <div className="px-3.5 py-3 text-xs text-[#6B7E72]">
                  {allowCustom && query.trim() ? (
                    <button
                      type="button"
                      onClick={() => {
                        onChange(query.trim());
                        setOpen(false);
                        setQuery('');
                      }}
                      className="w-full text-left font-medium text-[#0B5D2A] hover:underline"
                    >
                      Gunakan "{query.trim()}"
                    </button>
                  ) : (
                    'Data tidak ditemukan.'
                  )}
                </div>
              )}
            </div>
            {filtered.length > 3 && (
              <div className="px-3 py-1.5 bg-[#FAFBFB] border-t border-[#EDF3EF] text-[11px] text-[#7A8D81] flex items-center justify-between tabular-nums">
                <span>Menampilkan 3 dari {filtered.length} opsi</span>
                <span>Gulir untuk lainnya</span>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
