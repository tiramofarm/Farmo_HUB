import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, MoreVertical, Pencil, Power, Printer, Trash2, X } from 'lucide-react';
import { Modal } from './Modal';
import { RippleButton } from './RippleButton';

export interface RowExtraAction {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  tone?: 'default' | 'green' | 'amber';
}

export interface RowActionMenuProps {
  /** Human-readable name of the row entity (used in confirmation dialogs) */
  itemLabel: string;
  /** Whether the row is currently active (controls dynamic "Nonaktifkan" vs "Aktifkan" label) */
  isActive?: boolean;
  /** Trigger button style: compact icon button or subtle "Aksi" pill */
  triggerVariant?: 'icon' | 'pill';
  /** Disable Edit action when not supported or unauthorized */
  canEdit?: boolean;
  /** Disable Toggle Status action when not supported or unauthorized */
  canToggleActive?: boolean;
  /** Disable Delete action when not supported or unauthorized */
  canDelete?: boolean;
  /** Custom label for toggle active when needed (defaults to Nonaktifkan / Aktifkan) */
  toggleActiveLabel?: string;
  /** Optional custom description in safe-delete confirmation */
  deleteWarning?: string;
  /** Optional single-record detail print handler (shows "Cetak Detail" with Printer icon) */
  onPrintDetail?: () => void;
  /** Optional custom label for detail print action (defaults to "Cetak Detail") */
  printDetailLabel?: string;
  /** Optional extra row actions (e.g. Cetak Label QR, Kirim WA) */
  extraActions?: RowExtraAction[];
  onEdit?: () => void;
  onToggleActive?: () => void | Promise<void>;
  onDelete?: () => void | Promise<void>;
}

interface MenuPosition {
  top: number;
  left: number;
  openUp: boolean;
}

const MENU_WIDTH = 216;
const MENU_ESTIMATED_HEIGHT = 224;
const EASE_EMIL = [0.32, 0.72, 0, 1] as const;

export function RowActionMenu({
  itemLabel,
  isActive = true,
  triggerVariant = 'icon',
  canEdit = true,
  canToggleActive = true,
  canDelete = true,
  toggleActiveLabel,
  deleteWarning,
  onPrintDetail,
  printDetailLabel = 'Cetak Detail',
  extraActions,
  onEdit,
  onToggleActive,
  onDelete,
}: RowActionMenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<MenuPosition>({ top: 0, left: 0, openUp: false });
  const [confirmKind, setConfirmKind] = useState<'toggle' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);

  const computePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < MENU_ESTIMATED_HEIGHT + 16 && rect.top > MENU_ESTIMATED_HEIGHT;
    const left = Math.max(
      12,
      Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 12)
    );
    const top = openUp ? rect.top - 6 : rect.bottom + 6;
    setPos({ top, left, openUp });
  }, []);

  const handleToggleMenu = () => {
    if (!open) {
      computePosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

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

    const handleScrollOrResize = () => {
      setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const effectiveEditEnabled = canEdit && Boolean(onEdit);
  const effectiveToggleEnabled = canToggleActive && Boolean(onToggleActive);
  const effectiveDeleteEnabled = canDelete && Boolean(onDelete);

  const dynamicToggleLabel = toggleActiveLabel || (isActive ? 'Nonaktifkan' : 'Aktifkan');

  const executeConfirmedAction = async () => {
    setBusy(true);
    try {
      if (confirmKind === 'toggle' && onToggleActive) {
        await onToggleActive();
      } else if (confirmKind === 'delete' && onDelete) {
        await onDelete();
      }
      setConfirmKind(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleToggleMenu();
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Aksi untuk ${itemLabel}`}
        className={
          triggerVariant === 'pill'
            ? `inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                open
                  ? 'bg-[#0B3D2C] text-white border-[#0B3D2C]'
                  : 'bg-white dark:bg-[#0B1711] text-[#3C5043] dark:text-[#D1E3D8] border-[#DCE5E0] dark:border-[#243D30] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] hover:text-[#0B3D2C] dark:hover:text-[#86EFAC]'
              }`
            : `inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors ${
                open
                  ? 'bg-[#0B3D2C] text-white border-[#0B3D2C]'
                  : 'bg-white dark:bg-[#0B1711] text-[#54675B] dark:text-[#96B09F] border-[#E6ECE8] dark:border-[#243D30] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] hover:text-[#0B3D2C] dark:hover:text-[#86EFAC]'
              }`
        }
      >
        <MoreVertical className="w-4 h-4" />
        {triggerVariant === 'pill' && <span>Aksi</span>}
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                ref={menuRef}
                role="menu"
                aria-label={`Menu aksi ${itemLabel}`}
                initial={{ opacity: 0, scale: 0.92, y: pos.openUp ? 4 : -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.94, y: pos.openUp ? 4 : -4 }}
                transition={{ duration: 0.25, ease: EASE_EMIL }}
                style={{
                  position: 'fixed',
                  top: pos.openUp ? undefined : pos.top,
                  bottom: pos.openUp ? window.innerHeight - pos.top : undefined,
                  left: pos.left,
                  width: MENU_WIDTH,
                  transformOrigin: pos.openUp ? 'bottom right' : 'top right',
                  zIndex: 80,
                }}
                onClick={(e) => e.stopPropagation()}
                className="bg-white/95 dark:bg-[#0F1F17]/95 backdrop-blur-xl border border-[#DCE5E0] dark:border-[#1E3328] rounded-2xl shadow-xl shadow-[#07110B]/15 p-1.5"
              >
                {/* Extra custom row actions */}
                {extraActions && extraActions.length > 0 && (
                  <>
                    {extraActions.map((act, idx) => (
                      <button
                        key={`${act.label}-${idx}`}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpen(false);
                          act.onClick();
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-[13px] font-medium transition-colors ${
                          act.tone === 'green'
                            ? 'text-[#0B5D2A] dark:text-[#6EE7B7] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C]'
                            : act.tone === 'amber'
                              ? 'text-[#B76E1C] dark:text-amber-300 hover:bg-[#FDF6EC] dark:hover:bg-amber-950/30'
                              : 'text-[#111C15] dark:text-[#E7F0EA] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C]'
                        }`}
                      >
                        {act.icon && <span className="shrink-0 flex items-center">{act.icon}</span>}
                        <span className="truncate">{act.label}</span>
                      </button>
                    ))}
                  </>
                )}

                {/* 0. Cetak Detail (Single-Record Print) */}
                {onPrintDetail && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      onPrintDetail();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[#0B5D2A] dark:text-[#6EE7B7] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] transition-colors"
                  >
                    <Printer className="w-3.5 h-3.5 shrink-0" />
                    <span>{printDetailLabel}</span>
                  </button>
                )}

                {/* 1. Edit Data */}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!effectiveEditEnabled}
                  onClick={() => {
                    setOpen(false);
                    onEdit?.();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[#111C15] dark:text-[#E7F0EA] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] hover:text-[#0B3D2C] dark:hover:text-[#86EFAC] transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#54675B] dark:text-[#96B09F] shrink-0" />
                  <span>Edit Data</span>
                </button>

                {/* 2. Nonaktifkan / Aktifkan */}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!effectiveToggleEnabled}
                  onClick={() => {
                    setOpen(false);
                    setConfirmKind('toggle');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[#111C15] dark:text-[#E7F0EA] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] hover:text-[#0B3D2C] dark:hover:text-[#86EFAC] transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  {isActive ? (
                    <Power className="w-3.5 h-3.5 text-[#A86217] dark:text-amber-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
                  )}
                  <span>{dynamicToggleLabel}</span>
                </button>

                {/* 3. Hapus */}
                <button
                  type="button"
                  role="menuitem"
                  disabled={!effectiveDeleteEnabled}
                  onClick={() => {
                    setOpen(false);
                    setConfirmKind('delete');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-[13px] font-semibold text-[#D92D20] dark:text-rose-400 hover:bg-[#FEF3F2] dark:hover:bg-rose-950/40 transition-colors disabled:opacity-40 disabled:pointer-events-none"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#D92D20] dark:text-rose-400 shrink-0" />
                  <span>Hapus</span>
                </button>

                <div className="my-1 border-t border-[#EDF3EF] dark:border-[#1E3328]" />

                {/* 4. Tutup */}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-[13px] font-medium text-[#627569] dark:text-[#96B09F] hover:bg-[#F6F8F7] dark:hover:bg-[#13261C] hover:text-[#111C15] dark:hover:text-white transition-colors"
                >
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>Tutup</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Built-in Confirmation Modal for Toggle Status & Safe Delete */}
      <Modal
        open={confirmKind !== null}
        onClose={() => !busy && setConfirmKind(null)}
        title={
          confirmKind === 'delete'
            ? 'Konfirmasi Hapus Data'
            : `${dynamicToggleLabel} Data`
        }
        subtitle={itemLabel}
        maxWidthClass="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmKind(null)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] bg-[#F6F8F7] hover:bg-[#EDF3EF] transition-colors"
            >
              Batal
            </button>
            <RippleButton
              type="button"
              variant={confirmKind === 'delete' ? 'danger' : 'primary'}
              disabled={busy}
              onClick={executeConfirmedAction}
              className="px-4 py-2 text-xs"
            >
              {busy
                ? 'Memproses...'
                : confirmKind === 'delete'
                  ? 'Ya, Hapus Data'
                  : `Ya, ${dynamicToggleLabel}`}
            </RippleButton>
          </div>
        }
      >
        {confirmKind === 'delete' ? (
          <p className="text-sm text-[#47584D] leading-relaxed">
            {deleteWarning ||
              `Anda yakin ingin menghapus "${itemLabel}"? Sistem akan menjalankan proteksi hapus aman (safe delete) jika data masih terhubung dengan transaksi aktif.`}
          </p>
        ) : (
          <p className="text-sm text-[#47584D] leading-relaxed">
            {isActive
              ? `Nonaktifkan "${itemLabel}"? Data tetap tersimpan di riwayat laporan namun tidak lagi muncul pada pilihan input aktif.`
              : `Aktifkan kembali "${itemLabel}" agar tersedia pada pilihan operasional dan transaksi?`}
          </p>
        )}
      </Modal>
    </>
  );
}
