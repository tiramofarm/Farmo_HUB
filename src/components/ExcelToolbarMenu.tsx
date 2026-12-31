import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  Download,
  FileDown,
  FileSpreadsheet,
  Printer,
  Upload,
} from 'lucide-react';
import { useDataSync } from '../context/DataSyncContext';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';
import { notify } from './ToastHost';
import {
  downloadModuleExcelTemplate,
  type ExcelModuleSchema,
} from '../utils/excelEngine';
import { ExcelImportModal } from './ExcelImportModal';

interface ExcelToolbarMenuProps<T extends { id: string } = { id: string }> {
  /** Schema enabling Download Template Excel & Import dari Excel */
  importSchema?: ExcelModuleSchema<T>;
  /** Whether Import is permitted for current role in this module (investor is ALWAYS blocked) */
  allowImport?: boolean;
  /** Export currently filtered/sorted dataset */
  onExportFiltered?: () => string | void;
  /** Export complete module dataset */
  onExportAll?: () => string | void;
  /** Label shown when filtered count differs from total */
  filteredCount?: number;
  totalCount?: number;
  /** Optional Print button rendered right beside the Import / Export menu */
  onPrint?: () => void;
  printLabel?: string;
  className?: string;
}

export function ExcelToolbarMenu<T extends { id: string } = { id: string }>({
  importSchema,
  allowImport = false,
  onExportFiltered,
  onExportAll,
  filteredCount,
  totalCount,
  onPrint,
  printLabel = 'Cetak',
  className = '',
}: ExcelToolbarMenuProps<T>) {
  const { userRole } = useDataSync();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, openUp: false });

  // RBAC: Investor is strictly read-only (never sees Import or Template download)
  const canImport = Boolean(importSchema) && allowImport && userRole !== 'investor';
  const hasExport = Boolean(onExportFiltered || onExportAll);
  const showMenu = canImport || hasExport;
  const isFilteredSubset =
    typeof filteredCount === 'number' &&
    typeof totalCount === 'number' &&
    filteredCount !== totalCount;

  const computePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = 248;
    const estimatedHeight = 200;
    const spaceBelow = window.innerHeight - r.bottom;
    const openUp = spaceBelow < estimatedHeight + 16 && r.top > estimatedHeight;
    const left = Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12));
    setPos({
      top: openUp ? r.top - 6 : r.bottom + 6,
      left,
      openUp,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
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
      if (e.key === 'Escape') setOpen(false);
    };
    const handleClose = () => setOpen(false);

    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleClose, true);
    window.addEventListener('resize', handleClose);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleClose, true);
      window.removeEventListener('resize', handleClose);
    };
  }, [open]);

  const handleDownloadTemplate = () => {
    if (!importSchema) return;
    setOpen(false);
    const file = downloadModuleExcelTemplate(importSchema);
    notify.success(`Template ${file} berhasil diunduh.`);
  };

  const handleRunExport = (fn?: () => string | void, label?: string) => {
    if (!fn) return;
    setOpen(false);
    try {
      const file = fn();
      notify.success(file ? `Export berhasil: ${file}` : `Export Excel ${label || ''} selesai.`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mengekspor data Excel.');
    }
  };

  return (
    <div className={`inline-flex items-center gap-1.5 shrink-0 print:hidden ${className}`}>
      {showMenu && (
        <>
          <motion.button
            ref={triggerRef}
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => {
              if (!open) computePos();
              setOpen((prev) => !prev);
            }}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] hover:border-[#0B5D2A]/45 hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] text-xs font-semibold text-[#111C15] dark:text-white transition-colors whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
            <span>{canImport ? 'Import / Export' : 'Export Excel'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[#627569] dark:text-[#96B09F] transition-transform duration-200 ${
                open ? 'rotate-180 text-[#0B5D2A] dark:text-[#86EFAC]' : ''
              }`}
            />
          </motion.button>

          {typeof document !== 'undefined' &&
            createPortal(
              <AnimatePresence>
                {open && (
                  <motion.div
                    ref={menuRef}
                    role="menu"
                    initial={{ opacity: 0, scale: 0.95, y: pos.openUp ? 4 : -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: pos.openUp ? 4 : -4 }}
                    transition={{ duration: 0.25, ease: EASE_IOS }}
                    style={{
                      position: 'fixed',
                      top: pos.openUp ? undefined : pos.top,
                      bottom: pos.openUp ? window.innerHeight - pos.top : undefined,
                      left: pos.left,
                      width: 248,
                      transformOrigin: pos.openUp ? 'bottom right' : 'top right',
                      zIndex: 85,
                    }}
                    className="bg-white/98 dark:bg-[#0F1F17]/98 backdrop-blur-xl border border-[#DCE5E0] dark:border-[#1E3328] rounded-2xl shadow-xl shadow-[#07110B]/15 p-1.5"
                  >
                    {canImport && (
                      <>
                        <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Import Template (.xlsx)
                        </div>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={handleDownloadTemplate}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs font-medium text-[#111C15] dark:text-[#E7F0EA] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] hover:text-[#0B3D2C] dark:hover:text-[#86EFAC] transition-colors"
                        >
                          <FileDown className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
                          <span>Download Template Excel</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpen(false);
                            setImportOpen(true);
                          }}
                          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-xs font-semibold text-[#0B5D2A] dark:text-[#86EFAC] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] transition-colors"
                        >
                          <Upload className="w-3.5 h-3.5 shrink-0" />
                          <span>Import dari Excel</span>
                        </button>
                        {hasExport && (
                          <div className="my-1 border-t border-[#EDF1EE] dark:border-[#1E3328]" />
                        )}
                      </>
                    )}

                    {hasExport && (
                      <>
                        <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                          Export Data (.xlsx)
                        </div>
                        {onExportFiltered && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleRunExport(onExportFiltered, 'data terfilter')}
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs font-medium text-[#111C15] dark:text-[#E7F0EA] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] hover:text-[#0B3D2C] dark:hover:text-[#86EFAC] transition-colors"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Download className="w-3.5 h-3.5 text-[#54675B] dark:text-[#96B09F] shrink-0" />
                              <span className="truncate">
                                {isFilteredSubset
                                  ? 'Export Data Terfilter'
                                  : 'Export Data (.xlsx)'}
                              </span>
                            </span>
                            {typeof filteredCount === 'number' && (
                              <span className="text-[10px] font-mono tabular-nums text-[#627569] dark:text-[#96B09F] shrink-0">
                                {filteredCount}
                              </span>
                            )}
                          </button>
                        )}
                        {onExportAll && (!onExportFiltered || isFilteredSubset) && (
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => handleRunExport(onExportAll, 'semua data')}
                            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs font-medium text-[#111C15] dark:text-[#E7F0EA] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] hover:text-[#0B3D2C] dark:hover:text-[#86EFAC] transition-colors"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <Download className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
                              <span className="truncate">Export Semua Data</span>
                            </span>
                            {typeof totalCount === 'number' && (
                              <span className="text-[10px] font-mono tabular-nums text-[#627569] dark:text-[#96B09F] shrink-0">
                                {totalCount}
                              </span>
                            )}
                          </button>
                        )}
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>,
              document.body
            )}
        </>
      )}

      {onPrint && <PrintActionButton onClick={onPrint} label={printLabel} />}

      {canImport && importSchema && (
        <ExcelImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          schema={importSchema}
        />
      )}
    </div>
  );
}

interface PrintActionButtonProps {
  onClick: () => void;
  label?: string;
  className?: string;
}

export function PrintActionButton({
  onClick,
  label = 'Cetak',
  className = '',
}: PrintActionButtonProps) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.96 }}
      transition={SPRING_TACTILE}
      onClick={onClick}
      title="Cetak laporan atau simpan sebagai PDF (A4/A5)"
      className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] hover:border-[#0B5D2A]/45 hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] text-xs font-semibold text-[#111C15] dark:text-white transition-colors whitespace-nowrap shrink-0 print:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/25 ${className}`}
    >
      <Printer className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
      <span>{label}</span>
    </motion.button>
  );
}
