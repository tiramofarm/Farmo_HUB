import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckSquare,
  Info,
  Keyboard,
  Layers,
  Printer,
  QrCode,
  Sprout,
  Square,
} from 'lucide-react';
import type {
  BaglogBatch,
  ContaminationCause,
  ContaminationLog,
  ProductionLog,
  Role,
} from '../types';
import {
  formatDateID,
  formatInteger,
  formatQty,
  getActiveNumberFormat,
  getDecimalPlaceholder,
  getTodayWIB,
  parseLocalizedDecimal,
  preserveNumericPrecision,
} from '../utils/format';
import { Modal } from './Modal';
import { RippleButton } from './RippleButton';
import { DriveAttachmentField, AttachmentBadgeLink } from './DriveAttachmentField';
import { notify } from './ToastHost';

const CONTAMINATION_CAUSES: ContaminationCause[] = [
  'Trichoderma (Hijau)',
  'Hama / Ulat / Lalat',
  'Gagal Tumbuh / Miselium Lemah',
  'Bakteri / Busuk Batang',
  'Lainnya',
];

export function buildBatchScanUrl(batchId: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://famohub.app';
  return `${origin}/operasional/batch?scan=${encodeURIComponent(batchId)}`;
}

export function extractScannedBatchIdentifier(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const fromSearch = parsed.searchParams.get('scan');
    if (fromSearch) return fromSearch.trim();
    if (parsed.hash.includes('scan=')) {
      const hashQuery = parsed.hash.split('?')[1] || '';
      const fromHash = new URLSearchParams(hashQuery).get('scan');
      if (fromHash) return fromHash.trim();
    }
  } catch {
    // Not a URL — treat as direct batch code or batch id
  }
  const match = trimmed.match(/scan=([^&#\s]+)/i);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]).trim();
    } catch {
      return match[1].trim();
    }
  }
  return trimmed;
}

export function findBatchByScannedIdentifier(
  batches: BaglogBatch[],
  identifier: string
): BaglogBatch | undefined {
  const norm = identifier.trim().toLowerCase();
  if (!norm) return undefined;
  return (
    batches.find((b) => b.id.toLowerCase() === norm) ||
    batches.find((b) => b.code.toLowerCase() === norm) ||
    batches.find((b) => b.rackCode.toLowerCase() === norm)
  );
}

/* ============================================================================
   1. QR LABEL PRINT MODAL (~6x4 cm Label Sheet)
   ============================================================================ */
interface QrLabelPrintModalProps {
  open: boolean;
  onClose: () => void;
  batches: BaglogBatch[];
  initialSelectedIds?: string[];
  farmName: string;
}

export function QrLabelPrintModal({
  open,
  onClose,
  batches,
  initialSelectedIds,
  farmName,
}: QrLabelPrintModalProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    if (initialSelectedIds && initialSelectedIds.length > 0) {
      setSelectedIds(initialSelectedIds);
    } else {
      setSelectedIds(batches.filter((b) => b.status !== 'afkir').map((b) => b.id));
    }
  }, [open, initialSelectedIds, batches]);

  const selectedBatches = useMemo(
    () => batches.filter((b) => selectedIds.includes(b.id)),
    [batches, selectedIds]
  );

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleAll = () => {
    if (selectedIds.length === batches.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(batches.map((b) => b.id));
    }
  };

  const handlePrint = () => {
    if (selectedBatches.length === 0) {
      notify.warning('Pilih minimal 1 batch baglog untuk dicetak.');
      return;
    }
    document.body.classList.add('farmo-qr-printing');
    const cleanup = () => {
      document.body.classList.remove('farmo-qr-printing');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(cleanup, 1200);
    }, 80);
  };

  const portalRoot = useMemo(() => {
    if (typeof document === 'undefined') return null;
    let el = document.getElementById('farmo-qr-print-portal');
    if (!el) {
      el = document.createElement('div');
      el.id = 'farmo-qr-print-portal';
      document.body.appendChild(el);
    }
    return el;
  }, []);

  const renderLabelCard = (batch: BaglogBatch, forPrint: boolean) => {
    const url = buildBatchScanUrl(batch.id);
    return (
      <div
        key={`${batch.id}-${forPrint ? 'print' : 'preview'}`}
        className={
          forPrint
            ? 'qr-label-print-card flex items-center justify-between gap-2'
            : 'w-full rounded-2xl border border-dashed border-[#BFD1C6] bg-white p-3 flex items-center justify-between gap-3 shadow-xs'
        }
      >
        <div className="min-w-0 flex-1 flex flex-col justify-between h-full">
          <div className="flex items-center gap-1.5">
            <img
              src="/logo.png"
              alt="FARMO HUB"
              className="w-4 h-4 object-contain shrink-0"
            />
            <span className="text-[9px] font-bold tracking-wider uppercase text-[#0B5D2A] truncate">
              {farmName || 'FARMO HUB'}
            </span>
          </div>
          <div className="my-1">
            <div className="text-[13px] font-extrabold text-[#111C15] tracking-tight leading-tight truncate">
              {batch.code}
            </div>
            <div className="text-[10px] font-semibold text-[#365246] truncate">
              {batch.rackCode}
            </div>
          </div>
          <div className="space-y-0.5 text-[9px] text-[#54675B] font-mono tabular-nums leading-tight">
            <div>Masuk: {formatDateID(batch.startDate)}</div>
            <div>
              {formatInteger(batch.baglogCount)} bgl · {batch.cycleId}
            </div>
          </div>
        </div>

        <div className="shrink-0 bg-white p-1 rounded-lg border border-[#E2E8E5] flex flex-col items-center">
          <QRCodeSVG
            value={url}
            size={forPrint ? 76 : 72}
            level="M"
            includeMargin={false}
            fgColor="#07110B"
            bgColor="#FFFFFF"
          />
          <span className="text-[7px] font-mono text-[#627569] mt-0.5">SCAN KUMBUNG</span>
        </div>
      </div>
    );
  };

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title="Cetak Label QR Rak / Batch Baglog"
        subtitle="Ukuran standar 6×4 cm (3 kolom per baris di kertas A4 / stiker label). Scan langsung dari HP di kumbung."
        maxWidthClass="max-w-3xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <span className="text-xs text-[#627569] tabular-nums">
              Dipilih: <strong className="text-[#0B5D2A]">{selectedBatches.length}</strong> dari{' '}
              {batches.length} batch
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] bg-[#F6F8F7] hover:bg-[#EDF3EF]"
              >
                Tutup
              </button>
              <RippleButton
                type="button"
                onClick={handlePrint}
                disabled={selectedBatches.length === 0}
                className="px-4 py-2 text-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak {selectedBatches.length} Label QR
              </RippleButton>
            </div>
          </div>
        }
      >
        <div className="space-y-4">
          {batches.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#627569] bg-[#F6F8F7] rounded-2xl border border-[#E2E8E5]">
              Belum ada batch baglog terdaftar. Tambahkan batch terlebih dahulu di tab Siklus Baglog.
            </div>
          ) : (
            <>
              {/* Batch Selector */}
              <div className="rounded-2xl border border-[#E2E8E5] bg-[#F6F8F7] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#111C15]">Pilih Batch yang Dicetak</span>
                  <button
                    type="button"
                    onClick={toggleAll}
                    className="text-[11px] font-semibold text-[#0B5D2A] hover:underline"
                  >
                    {selectedIds.length === batches.length ? 'Batalkan Semua' : 'Pilih Semua'}
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {batches.map((b) => {
                    const active = selectedIds.includes(b.id);
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => toggleId(b.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-colors ${
                          active
                            ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                            : 'bg-white text-[#365246] border-[#DCE5E0] hover:bg-[#EDF3EF]'
                        }`}
                      >
                        {active ? (
                          <CheckSquare className="w-3.5 h-3.5" />
                        ) : (
                          <Square className="w-3.5 h-3.5 opacity-60" />
                        )}
                        <span>{b.code}</span>
                        <span className="opacity-75">({b.rackCode})</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Label Grid Preview */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#54675B]">
                  Pratinjau Label (6 × 4 cm per kartu)
                </div>
                {selectedBatches.length === 0 ? (
                  <p className="text-xs text-[#7A8D81] py-6 text-center">
                    Centang minimal 1 batch di atas untuk melihat pratinjau label QR.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[360px] overflow-y-auto p-1">
                    {selectedBatches.map((batch) => renderLabelCard(batch, false))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </Modal>

      {open &&
        portalRoot &&
        selectedBatches.length > 0 &&
        createPortal(
          <div className="qr-label-print-grid">
            {selectedBatches.map((batch) => renderLabelCard(batch, true))}
          </div>,
          portalRoot
        )}
    </>
  );
}

/* ============================================================================
   2. IN-APP QR SCANNER MODAL (Camera + Manual Fallback)
   ============================================================================ */
interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  batches: BaglogBatch[];
  onBatchDetected: (batch: BaglogBatch) => void;
}

export function QrScannerModal({
  open,
  onClose,
  batches,
  onBatchDetected,
}: QrScannerModalProps) {
  const [mode, setMode] = useState<'camera' | 'manual'>('camera');
  const [manualInput, setManualInput] = useState('');
  const [cameraError, setCameraError] = useState('');
  const [startingCamera, setStartingCamera] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const detectedOnceRef = useRef(false);
  const readerId = 'farmo-qr-reader-viewport';

  const stopCamera = async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (!inst) return;
    try {
      if (inst.isScanning) {
        await inst.stop();
      }
      inst.clear();
    } catch {
      // Ignore cleanup race when modal closes quickly
    }
  };

  useEffect(() => {
    if (!open) {
      void stopCamera();
      setCameraError('');
      setManualInput('');
      detectedOnceRef.current = false;
      return;
    }

    if (mode !== 'camera') {
      void stopCamera();
      return;
    }

    let cancelled = false;
    detectedOnceRef.current = false;
    setCameraError('');
    setStartingCamera(true);

    const startTimer = window.setTimeout(async () => {
      if (cancelled) return;
      const mountEl = document.getElementById(readerId);
      if (!mountEl) {
        setStartingCamera(false);
        return;
      }

      try {
        const html5Qr = new Html5Qrcode(readerId);
        scannerRef.current = html5Qr;
        await html5Qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 220, height: 220 } },
          (decodedText) => {
            if (detectedOnceRef.current) return;
            const idOrCode = extractScannedBatchIdentifier(decodedText);
            if (!idOrCode) return;
            const matched = findBatchByScannedIdentifier(batches, idOrCode);
            if (matched) {
              detectedOnceRef.current = true;
              void stopCamera().then(() => {
                onBatchDetected(matched);
                onClose();
              });
            } else {
              notify.warning(`QR terbaca (${idOrCode}), tetapi tidak cocok dengan batch di workspace ini.`);
            }
          },
          () => {
            // Normal scan miss per frame — stay silent
          }
        );
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          setCameraError(
            msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')
              ? 'Izin kamera ditolak oleh browser. Gunakan tab "Input Manual" atau izinkan akses kamera.'
              : 'Kamera belakang tidak tersedia di perangkat ini. Gunakan tab "Input Manual" di sebelah.'
          );
        }
      } finally {
        if (!cancelled) setStartingCamera(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
      void stopCamera();
    };
  }, [open, mode, batches, onBatchDetected, onClose]);

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    const idOrCode = extractScannedBatchIdentifier(manualInput);
    if (!idOrCode) return;
    const matched = findBatchByScannedIdentifier(batches, idOrCode);
    if (!matched) {
      notify.warning(`Batch "${idOrCode}" tidak ditemukan. Cek kode batch (mis. BGL-01).`);
      return;
    }
    onBatchDetected(matched);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Scan QR Label Rak / Batch Baglog"
      subtitle="Arahkan kamera HP ke label QR di rak kumbung untuk input panen atau kontaminasi instan."
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F3F6F4] border border-[#E2E8E5]">
          <button
            type="button"
            onClick={() => setMode('camera')}
            className={`inline-flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'camera'
                ? 'bg-[#0B5D2A] text-white shadow-xs'
                : 'text-[#54675B] hover:text-[#111C15]'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Kamera Scanner
          </button>
          <button
            type="button"
            onClick={() => setMode('manual')}
            className={`inline-flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'manual'
                ? 'bg-[#0B5D2A] text-white shadow-xs'
                : 'text-[#54675B] hover:text-[#111C15]'
            }`}
          >
            <Keyboard className="w-3.5 h-3.5" />
            Input Kode Manual
          </button>
        </div>

        {mode === 'camera' ? (
          <div className="space-y-3">
            <div className="relative rounded-2xl overflow-hidden border border-[#DCE5E0] bg-[#07110B] min-h-[260px] flex items-center justify-center">
              <div id={readerId} className="w-full" />
              {startingCamera && !cameraError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#07110B]/80 text-white gap-2 text-xs">
                  <QrCode className="w-7 h-7 text-[#86EFAC] animate-pulse" />
                  <span>Mengaktifkan kamera kumbung...</span>
                </div>
              )}
            </div>
            {cameraError && (
              <div className="p-3 rounded-xl bg-[#FDF6EC] border border-[#F2D5AC] text-xs text-[#92400E] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D98A36]" />
                <div>
                  <p className="font-semibold">Kamera Tidak Aktif</p>
                  <p className="mt-0.5">{cameraError}</p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleManualSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#365246] mb-1">
                Masukkan Kode Batch, Rak, atau Tempel Tautan QR
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder="Contoh: BGL-01 atau Rak A1"
                  autoFocus
                  className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#DCE5E0] bg-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/25"
                />
                <RippleButton type="submit" className="px-4 py-2 text-xs">
                  Buka Batch
                </RippleButton>
              </div>
            </div>

            {batches.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-[#627569]">
                  Pilih Cepat Batch Aktif:
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                  {batches.slice(0, 12).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        onBatchDetected(b);
                        onClose();
                      }}
                      className="px-2.5 py-1.5 rounded-xl bg-[#F6F8F7] hover:bg-[#EDF3EF] border border-[#DCE5E0] text-xs font-semibold text-[#111C15] transition-colors"
                    >
                      {b.code}{' '}
                      <span className="text-[11px] font-normal text-[#627569]">({b.rackCode})</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>
        )}
      </div>
    </Modal>
  );
}

/* ============================================================================
   3. BATCH QUICK ACTION MODAL (Opened after QR scan or ?scan={batchId})
   ============================================================================ */
interface BatchQuickActionModalProps {
  batch: BaglogBatch | null;
  onClose: () => void;
  role: Role;
  userUid: string;
  driveFolderUrl?: string;
  contaminationLogs: ContaminationLog[];
  onSaveProduction: (log: ProductionLog, isNew: boolean) => Promise<void>;
  onSaveContamination: (log: ContaminationLog) => Promise<void>;
  onSaveBaglogBatch: (batch: BaglogBatch, isNew: boolean) => Promise<void>;
  onPrintSingleQr?: (batch: BaglogBatch) => void;
}

export function BatchQuickActionModal({
  batch,
  onClose,
  role,
  userUid,
  driveFolderUrl,
  contaminationLogs,
  onSaveProduction,
  onSaveContamination,
  onSaveBaglogBatch,
  onPrintSingleQr,
}: BatchQuickActionModalProps) {
  const canEdit = role === 'management' || role === 'pengelola';
  const [tab, setTab] = useState<'harvest' | 'contam' | 'detail'>(canEdit ? 'harvest' : 'detail');

  // Harvest form state
  const [harvestDate, setHarvestDate] = useState(getTodayWIB());
  const [gradeA, setGradeA] = useState('');
  const [gradeB, setGradeB] = useState('');
  const [gradeBs, setGradeBs] = useState('');
  const [shrinkage, setShrinkage] = useState('');
  const [harvestNotes, setHarvestNotes] = useState('');
  const [savingHarvest, setSavingHarvest] = useState(false);

  // Contamination form state
  const [contamDate, setContamDate] = useState(getTodayWIB());
  const [contamCause, setContamCause] = useState<ContaminationCause>('Trichoderma (Hijau)');
  const [contamCount, setContamCount] = useState('');
  const [contamAction, setContamAction] = useState('Karantina & semprot alkohol/disinfektan');
  const [contamAttachment, setContamAttachment] = useState('');
  const [savingContam, setSavingContam] = useState(false);

  useEffect(() => {
    if (!batch) return;
    setTab(canEdit ? 'harvest' : 'detail');
    setHarvestDate(getTodayWIB());
    setGradeA('');
    setGradeB('');
    setGradeBs('');
    setShrinkage('');
    setHarvestNotes(`Scan QR ${batch.code} (${batch.rackCode})`);
    setContamDate(getTodayWIB());
    setContamCount('');
    setContamAttachment('');
  }, [batch, canEdit]);

  const batchMetrics = useMemo(() => {
    if (!batch) return null;
    const todayMs = new Date(getTodayWIB()).getTime();
    const startMs = new Date(batch.startDate).getTime();
    const ageDays = Number.isFinite(startMs)
      ? Math.max(0, Math.floor((todayMs - startMs) / 86400000))
      : 0;
    const afkirMs = batch.estimatedAfkirDate ? new Date(batch.estimatedAfkirDate).getTime() : NaN;
    const daysToAfkir = Number.isFinite(afkirMs)
      ? Math.ceil((afkirMs - todayMs) / 86400000)
      : null;
    const healthyCount = Math.max(0, batch.baglogCount - batch.contaminatedCount);
    const survivalRate =
      batch.baglogCount > 0 ? Math.max(0, (healthyCount / batch.baglogCount) * 100) : 100;
    const linkedContams = contaminationLogs
      .filter((c) => c.batchId === batch.id || c.batchCode === batch.code)
      .sort((a, b) => b.date.localeCompare(a.date));

    return { ageDays, daysToAfkir, healthyCount, survivalRate, linkedContams };
  }, [batch, contaminationLogs]);

  if (!batch || !batchMetrics) return null;

  const qtyPlaceholder = getDecimalPlaceholder(getActiveNumberFormat().quantityDecimals);
  const parsedGradeA = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(gradeA, 0), 4));
  const parsedGradeB = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(gradeB, 0), 4));
  const parsedGradeBs = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(gradeBs, 0), 4));
  const parsedShrinkage = Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(shrinkage, 0), 4));
  const totalHarvestKg = preserveNumericPrecision(parsedGradeA + parsedGradeB + parsedGradeBs, 4);

  const handleHarvestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || totalHarvestKg <= 0) {
      notify.warning('Isi minimal salah satu bobot Grade A, B, atau BS (Kg).');
      return;
    }
    setSavingHarvest(true);
    try {
      const now = new Date().toISOString();
      await onSaveProduction(
        {
          id: `prod_${Date.now()}`,
          date: harvestDate,
          cycleId: batch.cycleId,
          harvestKg: totalHarvestKg,
          gradeAKg: parsedGradeA,
          gradeBKg: parsedGradeB,
          gradeBsKg: parsedGradeBs,
          shrinkageKg: parsedShrinkage,
          notes: harvestNotes.trim() || `Panen cepat batch ${batch.code} (${batch.rackCode})`,
          createdBy: userUid,
          createdAt: now,
          updatedAt: now,
        },
        true
      );
      onClose();
    } finally {
      setSavingHarvest(false);
    }
  };

  const handleContamSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const qty = Math.max(0, Math.round(parseLocalizedDecimal(contamCount, 0)));
    if (!canEdit || qty <= 0) return;
    setSavingContam(true);
    try {
      const now = new Date().toISOString();
      await onSaveContamination({
        id: `ctm_${Date.now()}`,
        date: contamDate,
        batchId: batch.id,
        batchCode: batch.code,
        rackCode: batch.rackCode,
        cause: contamCause,
        count: qty,
        actionTaken: contamAction.trim(),
        attachmentUrl: contamAttachment.trim() || undefined,
        createdBy: userUid,
        createdAt: now,
      });
      await onSaveBaglogBatch(
        {
          ...batch,
          contaminatedCount: batch.contaminatedCount + qty,
          updatedAt: now,
        },
        false
      );
      onClose();
    } finally {
      setSavingContam(false);
    }
  };

  return (
    <Modal
      open={Boolean(batch)}
      onClose={onClose}
      title={`Aksi Cepat Batch ${batch.code}`}
      subtitle={`${batch.rackCode} · Siklus ${batch.cycleId} · Umur ${batchMetrics.ageDays} hari · Flush ${batch.flushNumber}`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        {/* Compact Summary Strip */}
        <div className="grid grid-cols-3 gap-2.5">
          <div className="p-3 rounded-xl bg-[#EDF3EF] border border-[#CBE0D3]">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#54675B]">
              Umur Baglog
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-[#0B5D2A] mt-0.5">
              {batchMetrics.ageDays} hari
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#54675B]">
              Baglog Sehat
            </div>
            <div className="text-base font-bold font-mono tabular-nums text-[#111C15] mt-0.5">
              {formatInteger(batchMetrics.healthyCount)}
              <span className="text-[11px] font-normal text-[#627569]">
                /{formatInteger(batch.baglogCount)}
              </span>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-[#54675B]">
              Survival Rate
            </div>
            <div
              className={`text-base font-bold font-mono tabular-nums mt-0.5 ${
                batchMetrics.survivalRate >= 95 ? 'text-[#0B5D2A]' : 'text-[#D98A36]'
              }`}
            >
              {batchMetrics.survivalRate.toFixed(1)}%
            </div>
          </div>
        </div>

        {/* 3 Quick Action Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F3F6F4] border border-[#E2E8E5]">
          {canEdit && (
            <button
              type="button"
              onClick={() => setTab('harvest')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                tab === 'harvest'
                  ? 'bg-[#0B5D2A] text-white'
                  : 'text-[#54675B] hover:text-[#111C15]'
              }`}
            >
              <Sprout className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">+ Panen Hari Ini</span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => setTab('contam')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
                tab === 'contam'
                  ? 'bg-[#D98A36] text-white'
                  : 'text-[#54675B] hover:text-[#111C15]'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">+ Kontaminasi</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('detail')}
            className={`${canEdit ? '' : 'col-span-3'} inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-[11px] font-semibold transition-colors ${
              tab === 'detail'
                ? 'bg-[#0B3D2C] text-white'
                : 'text-[#54675B] hover:text-[#111C15]'
            }`}
          >
            <Info className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Detail & Umur</span>
          </button>
        </div>

        {/* TAB A: Quick Harvest */}
        {tab === 'harvest' && canEdit && (
          <form onSubmit={handleHarvestSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#54675B] mb-1">
                  Tanggal Panen
                </label>
                <input
                  type="date"
                  value={harvestDate}
                  onChange={(e) => setHarvestDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#54675B] mb-1">
                  Total Panen Otomatis
                </label>
                <div className="px-3 py-2 text-xs font-bold font-mono tabular-nums rounded-xl bg-[#EDF3EF] border border-[#CBE0D3] text-[#0B5D2A]">
                  {formatQty(totalHarvestKg)} Kg
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#0B5D2A] mb-1">
                  Grade A (Kg)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={qtyPlaceholder}
                  value={gradeA}
                  onChange={(e) => setGradeA(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#365246] mb-1">
                  Grade B (Kg)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={qtyPlaceholder}
                  value={gradeB}
                  onChange={(e) => setGradeB(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#B76E1C] mb-1">
                  Grade BS (Kg)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={qtyPlaceholder}
                  value={gradeBs}
                  onChange={(e) => setGradeBs(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#627569] mb-1">
                  Susut (Kg)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  placeholder={qtyPlaceholder}
                  value={shrinkage}
                  onChange={(e) => setShrinkage(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#54675B] mb-1">
                Catatan Lapangan
              </label>
              <input
                type="text"
                value={harvestNotes}
                onChange={(e) => setHarvestNotes(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] bg-[#F6F8F7] hover:bg-[#EDF3EF]"
              >
                Batal
              </button>
              <RippleButton
                type="submit"
                disabled={savingHarvest || totalHarvestKg <= 0}
                className="px-4 py-2 text-xs"
              >
                <Check className="w-3.5 h-3.5" />
                {savingHarvest ? 'Menyimpan...' : 'Simpan Panen'}
              </RippleButton>
            </div>
          </form>
        )}

        {/* TAB B: Quick Contamination */}
        {tab === 'contam' && canEdit && (
          <form onSubmit={handleContamSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#54675B] mb-1">
                  Tanggal Temuan
                </label>
                <input
                  type="date"
                  value={contamDate}
                  onChange={(e) => setContamDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#54675B] mb-1">
                  Jumlah Afkir (Pcs)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="1"
                  required
                  placeholder="Mis. 5"
                  value={contamCount}
                  onChange={(e) => setContamCount(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums rounded-xl border border-[#DCE5E0]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#54675B] mb-1">
                Penyebab Kontaminasi
              </label>
              <select
                value={contamCause}
                onChange={(e) => setContamCause(e.target.value as ContaminationCause)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-[#DCE5E0] bg-white"
              >
                {CONTAMINATION_CAUSES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#54675B] mb-1">
                Tindakan Sanitasi
              </label>
              <input
                type="text"
                value={contamAction}
                onChange={(e) => setContamAction(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-[#DCE5E0]"
              />
            </div>

            <DriveAttachmentField
              label="Foto Kondisi Baglog (Google Drive, Opsional)"
              value={contamAttachment}
              onChange={setContamAttachment}
              driveFolderUrl={driveFolderUrl}
              compact
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] bg-[#F6F8F7] hover:bg-[#EDF3EF]"
              >
                Batal
              </button>
              <RippleButton
                type="submit"
                disabled={savingContam || !contamCount}
                className="px-4 py-2 text-xs"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {savingContam ? 'Mencatat...' : 'Catat Kontaminasi'}
              </RippleButton>
            </div>
          </form>
        )}

        {/* TAB C: Detail & Baglog Age */}
        {tab === 'detail' && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <div className="text-[10px] text-[#627569]">Supplier / Vendor</div>
                <div className="font-bold text-[#111C15] mt-0.5">{batch.supplier || '-'}</div>
              </div>
              <div className="p-3 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <div className="text-[10px] text-[#627569]">Status & Gelombang</div>
                <div className="font-bold text-[#111C15] mt-0.5 capitalize">
                  {batch.status} · Flush {batch.flushNumber}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <div className="text-[10px] text-[#627569]">Tanggal Masuk</div>
                <div className="font-mono font-semibold text-[#111C15] mt-0.5">
                  {formatDateID(batch.startDate)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <div className="text-[10px] text-[#627569]">Estimasi Afkir</div>
                <div className="font-mono font-semibold text-[#111C15] mt-0.5">
                  {formatDateID(batch.estimatedAfkirDate)}
                  {batchMetrics.daysToAfkir !== null && (
                    <span className="ml-1 text-[10px] text-[#D98A36]">
                      ({batchMetrics.daysToAfkir >= 0 ? `${batchMetrics.daysToAfkir} hr lagi` : 'Lewat jadwal'})
                    </span>
                  )}
                </div>
              </div>
            </div>

            {batchMetrics.linkedContams.length > 0 && (
              <div className="rounded-xl border border-[#E2E8E5] overflow-hidden">
                <div className="px-3 py-2 bg-[#F6F8F7] text-[11px] font-bold text-[#111C15] flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-[#D98A36]" />
                  Riwayat Kontaminasi Batch Ini ({batchMetrics.linkedContams.length})
                </div>
                <div className="divide-y divide-[#E2E8E5] max-h-36 overflow-y-auto">
                  {batchMetrics.linkedContams.map((c) => (
                    <div key={c.id} className="px-3 py-2 text-xs flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#B91C1C]">{c.cause}</div>
                        <div className="text-[11px] text-[#627569]">
                          {formatDateID(c.date)} · {c.actionTaken || '-'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {c.attachmentUrl && <AttachmentBadgeLink url={c.attachmentUrl} />}
                        <span className="font-mono tabular-nums font-bold text-[#B91C1C]">
                          -{formatInteger(c.count)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {onPrintSingleQr && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onPrintSingleQr(batch);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE5E0] bg-white hover:bg-[#EDF3EF] text-xs font-semibold text-[#0B5D2A]"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Cetak Label QR Batch Ini
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="ml-auto px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] bg-[#F6F8F7] hover:bg-[#EDF3EF]"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
