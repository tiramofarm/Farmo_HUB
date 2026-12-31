import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  Lock,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CycleSummary, WorkspaceData } from '../types';
import {
  collectCycleSnapshot,
  downloadCycleSnapshotExcel,
  downloadCycleSnapshotJson,
} from '../utils/cycleArchive';
import { formatDateID, formatIDR, formatNumber } from '../utils/format';
import { SPRING_TACTILE } from '../utils/motion';
import { SearchableDropdown } from './SearchableDropdown';
import { Modal } from './Modal';
import { notify } from './ToastHost';

interface CycleArchivePanelProps {
  data: WorkspaceData;
  userUid?: string;
  canArchive: boolean;
  onArchiveCycleWithSummary?: (summary: CycleSummary, purgeRawLogs: boolean) => Promise<void>;
}

export function CycleArchivePanel({
  data,
  userUid = '',
  canArchive,
  onArchiveCycleWithSummary,
}: CycleArchivePanelProps) {
  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle'),
    [data.masterItems]
  );

  const archivedIds = useMemo(
    () => new Set(data.settings.archivedCycleIds || []),
    [data.settings.archivedCycleIds]
  );

  const [selectedCycleId, setSelectedCycleId] = useState<string>(
    cycles[0]?.code || data.transactions[0]?.cycleId || 'SIKLUS-1'
  );
  const [downloadedCycles, setDownloadedCycles] = useState<Record<string, { json?: boolean; xlsx?: boolean }>>({});
  const [purgeRawLogs, setPurgeRawLogs] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [archiving, setArchiving] = useState(false);

  const snapshot = useMemo(
    () => collectCycleSnapshot(data, selectedCycleId, userUid, purgeRawLogs),
    [data, selectedCycleId, userUid, purgeRawLogs]
  );

  const isAlreadyArchived = archivedIds.has(selectedCycleId);
  const cycleDownloadState = downloadedCycles[selectedCycleId] || {};
  const hasDownloadedBackup = Boolean(cycleDownloadState.json || cycleDownloadState.xlsx);
  const expectedPhrase = `ARSIP-${selectedCycleId.toUpperCase()}`;

  const existingSummaries = useMemo(
    () =>
      [...(data.cycleSummaries || [])].sort((a, b) =>
        (b.archivedAt || '').localeCompare(a.archivedAt || '')
      ),
    [data.cycleSummaries]
  );

  const handleDownloadJson = () => {
    const file = downloadCycleSnapshotJson(snapshot);
    setDownloadedCycles((prev) => ({
      ...prev,
      [selectedCycleId]: { ...prev[selectedCycleId], json: true },
    }));
    notify.success(`Snapshot JSON "${file}" berhasil diunduh.`);
  };

  const handleDownloadExcel = () => {
    const file = downloadCycleSnapshotExcel(snapshot);
    setDownloadedCycles((prev) => ({
      ...prev,
      [selectedCycleId]: { ...prev[selectedCycleId], xlsx: true },
    }));
    notify.success(`Laporan multi-sheet "${file}" berhasil diunduh.`);
  };

  const handleConfirmArchive = async () => {
    if (!onArchiveCycleWithSummary || !canArchive) return;
    if (confirmText.trim().toUpperCase() !== expectedPhrase) {
      notify.error(`Ketik "${expectedPhrase}" untuk mengonfirmasi pengarsipan siklus.`);
      return;
    }
    setArchiving(true);
    try {
      await onArchiveCycleWithSummary(
        { ...snapshot.summary, purgedRawLogs: purgeRawLogs },
        purgeRawLogs
      );
      setConfirmOpen(false);
      setConfirmText('');
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden shadow-xs">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#E2E8E5] dark:border-[#1E3328] bg-[#F6F8F7] dark:bg-[#0B1711] flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <Archive className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
            <h3 className="text-base font-bold text-[#111C15] dark:text-white">
              Arsip Snapshot Siklus Otomatis (Penjaga Kuota 1 GiB Firestore)
            </h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-[#0B5D2A] dark:bg-[#0B5D2A]/30 dark:text-[#86EFAC]">
              Spark-Safe
            </span>
          </div>
          <p className="text-xs text-[#627569] dark:text-[#96B09F] leading-relaxed">
            Kumpulkan seluruh data siklus (Transaksi, Jurnal, OPEX/CAPEX, Panen, Batch Baglog, Iklim, Absensi, Kontaminasi &amp; Bagi Hasil) ke file lokal <strong>.json</strong> &amp; <strong>.xlsx</strong>, lalu kunci siklus dan simpan 1 dokumen ringkasan permanen agar grafik lintas siklus tetap utuh meski log mentah dibersihkan.
          </p>
        </div>

        <div className="w-full sm:w-64 shrink-0">
          <SearchableDropdown
            size="sm"
            value={selectedCycleId}
            onChange={(val) => {
              setSelectedCycleId(val);
              setConfirmText('');
            }}
            searchPlaceholder="Pilih siklus untuk diarsipkan..."
            options={cycles.map((c) => ({
              value: c.code,
              label: `${c.code} — ${c.name}${archivedIds.has(c.code) ? ' (Terarsip)' : ''}`,
            }))}
          />
        </div>
      </div>

      {/* Body */}
      <div className="p-5 space-y-5">
        {/* Live Snapshot Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5">
            <div className="text-[11px] text-[#627569] dark:text-[#96B09F] flex items-center gap-1">
              <Database className="w-3.5 h-3.5 text-[#0B5D2A]" />
              Dokumen Log Mentah
            </div>
            <div className="text-lg font-extrabold font-mono tabular-nums text-[#111C15] dark:text-white mt-0.5">
              {formatNumber(snapshot.counts.totalRawDocs, 0)} dok
            </div>
            <div className="text-[11px] text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5 font-mono tabular-nums">
              Est. hemat ~{snapshot.counts.estimatedSavedKb} KB
            </div>
          </div>

          <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5">
            <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">Total Panen Siklus</div>
            <div className="text-lg font-extrabold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
              {formatNumber(snapshot.summary.totalHarvestKg, 1)} Kg
            </div>
            <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
              {snapshot.counts.productionLogs} log panen · {snapshot.counts.baglogBatches} batch
            </div>
          </div>

          <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5">
            <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">Total Omzet</div>
            <div className="text-lg font-extrabold font-mono tabular-nums text-[#111C15] dark:text-white mt-0.5">
              {formatIDR(snapshot.summary.totalRevenue)}
            </div>
            <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
              {snapshot.counts.transactions} transaksi · {snapshot.counts.climateLogs} iklim
            </div>
          </div>

          <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5">
            <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">Estimasi Laba Bersih</div>
            <div
              className={`text-lg font-extrabold font-mono tabular-nums mt-0.5 ${
                snapshot.summary.netProfit >= 0 ? 'text-[#0B5D2A] dark:text-[#86EFAC]' : 'text-rose-600'
              }`}
            >
              {formatIDR(snapshot.summary.netProfit)}
            </div>
            <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
              Status:{' '}
              <strong className={isAlreadyArchived ? 'text-[#D98A36]' : 'text-[#0B5D2A] dark:text-[#86EFAC]'}>
                {isAlreadyArchived ? 'Terkunci & Terarsip' : 'Aktif'}
              </strong>
            </div>
          </div>
        </div>

        {/* 2-Step Workflow Bar */}
        <div className="rounded-2xl border border-[#DCE5E0] dark:border-[#1E3328] bg-[#FAFBF9] dark:bg-[#0B1711]/70 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-[#111C15] dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#D98A36]" />
                Langkah 1: Unduh Arsip Lokal Siklus ({selectedCycleId})
              </div>
              <p className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
                Unduh minimal 1 file snapshot (.json atau .xlsx) ke perangkat / Google Drive Anda untuk membuka tombol Kunci &amp; Arsipkan.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={handleDownloadJson}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-[#0F1F17] hover:bg-[#EAF1ED] dark:hover:bg-[#13261C] border border-[#DCE5E0] dark:border-[#1E3328] text-[#111C15] dark:text-white transition-colors"
              >
                {cycleDownloadState.json ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#0B5D2A]" />
                ) : (
                  <Download className="w-3.5 h-3.5 text-[#0B5D2A]" />
                )}
                Unduh Snapshot (.json)
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                onClick={handleDownloadExcel}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-[#0B5D2A] hover:bg-[#094A21] text-white shadow-xs transition-colors"
              >
                {cycleDownloadState.xlsx ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#86EFAC]" />
                ) : (
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                )}
                Unduh Laporan (.xlsx)
              </motion.button>
            </div>
          </div>

          {canArchive && onArchiveCycleWithSummary && (
            <div className="pt-3 border-t border-[#E2E8E5] dark:border-[#1E3328] flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[#3C5043] dark:text-[#B8CEC0] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={purgeRawLogs}
                  onChange={(e) => setPurgeRawLogs(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0B5D2A]"
                />
                <span>
                  Bersihkan log mentah siklus ini dari Firestore setelah menyimpan Ringkasan Permanen (hemat kuota Spark 1 GiB)
                </span>
              </label>

              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                disabled={!hasDownloadedBackup || archiving}
                onClick={() => {
                  setConfirmText('');
                  setConfirmOpen(true);
                }}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-colors ${
                  hasDownloadedBackup
                    ? 'bg-[#D98A36] hover:bg-[#C27829] text-white shadow-xs'
                    : 'bg-[#E2E8E5] dark:bg-[#1B2E24] text-[#809287] cursor-not-allowed'
                }`}
              >
                <Lock className="w-3.5 h-3.5" />
                {isAlreadyArchived ? 'Perbarui Arsip & Kunci Siklus' : 'Kunci & Arsipkan Siklus'}
              </motion.button>
            </div>
          )}
        </div>

        {/* Saved Cycle Summaries Table */}
        {existingSummaries.length > 0 && (
          <div className="rounded-2xl border border-[#E2E8E5] dark:border-[#1E3328] overflow-hidden">
            <div className="px-4 py-2.5 bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] flex items-center justify-between">
              <span className="text-xs font-bold text-[#111C15] dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#0B5D2A]" />
                Riwayat Ringkasan Siklus Terarsip ({existingSummaries.length} Siklus)
              </span>
              <span className="text-[11px] text-[#627569] dark:text-[#96B09F]">
                Tersimpan permanen di Firestore (~1 KB/siklus)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-white dark:bg-[#0F1F17] text-[#54675B] dark:text-[#96B09F] border-b border-[#E2E8E5] dark:border-[#1E3328]">
                  <tr>
                    <th className="px-4 py-2.5">Siklus</th>
                    <th className="px-3 py-2.5">Periode</th>
                    <th className="px-3 py-2.5 text-right">Panen</th>
                    <th className="px-3 py-2.5 text-right">Omzet</th>
                    <th className="px-3 py-2.5 text-right">OPEX</th>
                    <th className="px-3 py-2.5 text-right">Laba Bersih</th>
                    <th className="px-3 py-2.5 text-right">Suhu / RH</th>
                    <th className="px-4 py-2.5 text-right">Status Arsip</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                  {existingSummaries.map((cs) => (
                    <tr key={cs.id} className="hover:bg-[#FAFBF9] dark:hover:bg-[#13261C]">
                      <td className="px-4 py-2.5">
                        <div className="font-bold text-[#111C15] dark:text-white">{cs.cycleId}</div>
                        <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">{cs.cycleName}</div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[#54675B] dark:text-[#B8CEC0]">
                        {formatDateID(cs.dateFrom)} – {formatDateID(cs.dateTo)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#0B5D2A] dark:text-[#86EFAC]">
                        {formatNumber(cs.totalHarvestKg, 1)} Kg
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#111C15] dark:text-white">
                        {formatIDR(cs.totalRevenue)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#A86217] dark:text-[#F3B562]">
                        {formatIDR(cs.totalOpex)}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold ${
                          cs.netProfit >= 0 ? 'text-[#0B5D2A] dark:text-[#86EFAC]' : 'text-rose-600'
                        }`}
                      >
                        {formatIDR(cs.netProfit)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#54675B] dark:text-[#B8CEC0]">
                        {formatNumber(cs.avgTemp, 1)}°C / {formatNumber(cs.avgRh, 0)}%
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            cs.purgedRawLogs
                              ? 'bg-amber-100 text-[#A86217] dark:bg-amber-950/60 dark:text-[#F3B562]'
                              : 'bg-emerald-100 text-[#0B5D2A] dark:bg-emerald-950/60 dark:text-[#86EFAC]'
                          }`}
                        >
                          <Lock className="w-2.5 h-2.5" />
                          {cs.purgedRawLogs ? 'Ringkasan Saja' : 'Terkunci'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => !archiving && setConfirmOpen(false)}
        title={`Konfirmasi Kunci & Arsipkan ${selectedCycleId}`}
        subtitle="Pastikan file backup JSON/Excel sudah tersimpan aman di perangkat atau Google Drive Anda"
        maxWidth="md"
      >
        <div className="space-y-4">
          <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 p-3.5 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#D98A36] shrink-0 mt-0.5" />
            <div className="text-xs text-[#784510] dark:text-[#F3B562] space-y-1 leading-relaxed">
              <p>
                <strong>Tindakan ini akan:</strong>
              </p>
              <ul className="list-disc pl-4 space-y-0.5">
                <li>Menyimpan 1 dokumen ringkasan permanen <code>cycleSummaries/{snapshot.summary.id}</code> agar grafik perbandingan antar-siklus tetap akurat.</li>
                <li>Mengunci siklus <strong>{selectedCycleId}</strong> agar tidak dapat diubah/ditambah transaksi baru.</li>
                {purgeRawLogs && (
                  <li className="font-bold text-rose-700 dark:text-rose-300">
                    Menghapus {snapshot.counts.totalRawDocs} dokumen log mentah siklus ini dari Firestore untuk menghemat kuota Spark 1 GiB.
                  </li>
                )}
              </ul>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1.5">
              Ketik <code className="px-1.5 py-0.5 rounded bg-[#EAF1ED] dark:bg-[#13261C] text-[#0B5D2A] dark:text-[#86EFAC] font-bold">{expectedPhrase}</code> untuk melanjutkan:
            </label>
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={expectedPhrase}
              className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={archiving}
              onClick={() => setConfirmOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] hover:bg-[#F2F6F4] dark:hover:bg-[#13261C]"
            >
              Batal
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              disabled={archiving || confirmText.trim().toUpperCase() !== expectedPhrase}
              onClick={handleConfirmArchive}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-[#0B5D2A] hover:bg-[#094A21] disabled:opacity-45 text-white shadow-xs transition-colors"
            >
              <Archive className="w-3.5 h-3.5" />
              {archiving ? 'Mengarsipkan Siklus...' : 'Ya, Kunci & Arsipkan'}
            </motion.button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
