import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { Modal } from './Modal';
import { RippleButton } from './RippleButton';
import { notify } from './ToastHost';
import { useDataSync } from '../context/DataSyncContext';
import { SPRING_TACTILE } from '../utils/motion';
import {
  downloadImportErrorReport,
  downloadModuleExcelTemplate,
  parseAndValidateExcelFile,
  type ExcelModuleSchema,
  type ImportValidationResult,
} from '../utils/excelEngine';

interface ExcelImportModalProps<T extends { id: string }> {
  open: boolean;
  onClose: () => void;
  schema: ExcelModuleSchema<T>;
}

export function ExcelImportModal<T extends { id: string }>({
  open,
  onClose,
  schema,
}: ExcelImportModalProps<T>) {
  const { bulkImport } = useDataSync();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportValidationResult<T> | null>(null);
  const [filterMode, setFilterMode] = useState<'all' | 'valid' | 'error'>('all');

  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<{ processed: number; total: number }>({
    processed: 0,
    total: 0,
  });

  const resetState = () => {
    setFileName('');
    setParseError(null);
    setResult(null);
    setFilterMode('all');
    setProgress({ processed: 0, total: 0 });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (importing) return;
    resetState();
    onClose();
  };

  const processFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      const msg = 'Format file tidak didukung. Gunakan file Excel (.xlsx, .xls) atau .csv.';
      setParseError(msg);
      notify.error(msg);
      return;
    }

    setParsing(true);
    setParseError(null);
    setResult(null);
    setFileName(file.name);

    try {
      const validated = await parseAndValidateExcelFile(file, schema);
      setResult(validated);
      setFilterMode('all');
      if (validated.validCount === 0) {
        notify.warning('Semua baris memiliki error atau duplikat. Periksa laporan error sebelum import.');
      } else if (validated.errorCount > 0) {
        notify.info(
          `${validated.validCount} baris valid siap import, ${validated.errorCount} baris error akan dilewati.`
        );
      } else {
        notify.success(`${validated.validCount} baris lolos validasi dan siap di-import.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca file Excel.';
      setParseError(msg);
      notify.error(msg);
    } finally {
      setParsing(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void processFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void processFile(file);
  };

  const handleDownloadTemplate = () => {
    const downloaded = downloadModuleExcelTemplate(schema);
    notify.success(`Template ${downloaded} berhasil diunduh.`);
  };

  const handleDownloadErrors = () => {
    if (!result || result.errorCount === 0) return;
    const downloaded = downloadImportErrorReport(schema, result.rows);
    notify.info(`Laporan error ${downloaded} berhasil diunduh.`);
  };

  const handleCommitImport = async () => {
    if (!result || result.validItems.length === 0 || importing) return;
    setImporting(true);
    setProgress({ processed: 0, total: result.validItems.length });

    try {
      const imported = await bulkImport(
        schema.collectionName,
        result.validItems as unknown as Array<Record<string, unknown> & { id: string }>,
        (processed, total) => {
          setProgress({ processed, total });
        }
      );
      notify.success(
        `${imported} data ${schema.moduleLabel} berhasil di-import dan tersinkron otomatis.`
      );
      resetState();
      onClose();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan data import ke database.');
    } finally {
      setImporting(false);
    }
  };

  const visibleRows = result
    ? result.rows.filter((r) => {
        if (filterMode === 'valid') return r.isValid;
        if (filterMode === 'error') return !r.isValid;
        return true;
      })
    : [];

  const percent =
    progress.total > 0 ? Math.min(100, Math.round((progress.processed / progress.total) * 100)) : 0;

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={`Import Excel — ${schema.moduleLabel}`}
      subtitle="Validasi otomatis client-side (SheetJS) & simpan batch aman (maks. 400 dokumen/batch)"
      maxWidth="2xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              disabled={importing}
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#0B5D2A] dark:text-[#86EFAC] bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1A3527] transition-colors disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Download Template
            </motion.button>

            {result && result.errorCount > 0 && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                disabled={importing}
                onClick={handleDownloadErrors}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-[#D92D20] dark:text-rose-300 bg-[#FEF3F2] dark:bg-rose-950/40 border border-[#FECDCA] dark:border-rose-800/60 hover:bg-[#FEE4E2] transition-colors disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" />
                Download Laporan Error (.xlsx)
              </motion.button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing}
              onClick={handleClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] dark:text-[#96B09F] bg-[#F6F8F7] dark:bg-[#0B1711] hover:bg-[#EDF3EF] dark:hover:bg-[#13261C] transition-colors disabled:opacity-50"
            >
              Tutup
            </button>

            <RippleButton
              type="button"
              disabled={importing || !result || result.validCount === 0}
              onClick={handleCommitImport}
              className="px-4 py-2 text-xs whitespace-nowrap"
            >
              {importing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Menyimpan ({progress.processed}/{progress.total})...
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  Import {result?.validCount || 0} Data Valid
                </>
              )}
            </RippleButton>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Dropzone / File Selector */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv"
          onChange={handleFileChange}
          className="hidden"
        />

        {!result ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => !parsing && fileInputRef.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-7 text-center transition-colors ${
              dragging
                ? 'border-[#0B5D2A] bg-[#EDF3EF]/70 dark:bg-[#0B5D2A]/20'
                : 'border-[#CFDCD4] dark:border-[#243D30] bg-[#FAFBFB] dark:bg-[#0B1711] hover:border-[#0B5D2A]/60'
            }`}
          >
            <div className="w-12 h-12 rounded-2xl bg-[#EDF3EF] dark:bg-[#13261C] text-[#0B5D2A] dark:text-[#86EFAC] flex items-center justify-center mx-auto mb-3">
              {parsing ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-6 h-6" />
              )}
            </div>
            <p className="text-sm font-bold text-[#111C15] dark:text-white">
              {parsing
                ? 'Membaca & memvalidasi file Excel...'
                : 'Seret file Excel ke sini atau klik untuk memilih file'}
            </p>
            <p className="text-xs text-[#627569] dark:text-[#96B09F] mt-1">
              Mendukung format <span className="font-mono font-semibold">.xlsx</span>,{' '}
              <span className="font-mono font-semibold">.xls</span>, dan{' '}
              <span className="font-mono font-semibold">.csv</span> — diproses 100% di browser
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
            <div className="flex items-center gap-2.5 min-w-0">
              <FileSpreadsheet className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#111C15] dark:text-white truncate">
                  {fileName}
                </div>
                <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">
                  Siap diproses ke {schema.moduleLabel}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={() => {
                resetState();
                fileInputRef.current?.click();
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5D2A] dark:text-[#86EFAC] hover:underline disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Ganti File
            </button>
          </div>
        )}

        {parseError && (
          <div className="p-3.5 rounded-xl bg-[#FEF3F2] dark:bg-rose-950/40 border border-[#FECDCA] dark:border-rose-800/60 flex items-start gap-2.5 text-xs text-[#B42318] dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{parseError}</span>
          </div>
        )}

        {/* Real Progress Bar during writeBatch */}
        {importing && (
          <div className="p-4 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] border border-[#CBE0D3] dark:border-[#243D30] space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold text-[#0B3D2C] dark:text-[#86EFAC] tabular-nums">
              <span>Menyimpan batch ke database & memperbarui sinkronisasi...</span>
              <span>
                {progress.processed} / {progress.total} ({percent}%)
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-white dark:bg-[#0B1711] overflow-hidden">
              <div
                className="h-full bg-[#0B5D2A] dark:bg-[#34D399] transition-all duration-200"
                style={{ width: `${percent}%` }}
              />
            </div>
          </div>
        )}

        {/* Summary Counters + Filter Bar + Preview Table */}
        {result && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                <div className="text-[11px] font-semibold text-[#627569] dark:text-[#96B09F]">
                  Total Baris
                </div>
                <div className="text-xl font-bold text-[#111C15] dark:text-white font-mono tabular-nums mt-0.5">
                  {result.totalRows}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F0F9F3] dark:bg-emerald-950/30 border border-[#CBE4D4] dark:border-emerald-900/50">
                <div className="text-[11px] font-semibold text-[#0B5D2A] dark:text-[#86EFAC]">
                  Valid (Siap Import)
                </div>
                <div className="text-xl font-bold text-[#0B5D2A] dark:text-[#86EFAC] font-mono tabular-nums mt-0.5">
                  {result.validCount}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FEF3F2] dark:bg-rose-950/30 border border-[#FECDCA] dark:border-rose-900/50">
                <div className="text-[11px] font-semibold text-[#D92D20] dark:text-rose-300">
                  Error / Duplikat (Dilewati)
                </div>
                <div className="text-xl font-bold text-[#D92D20] dark:text-rose-300 font-mono tabular-nums mt-0.5">
                  {result.errorCount}
                </div>
              </div>
            </div>

            {/* Segmented Filter */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
                {(
                  [
                    { key: 'all', label: `Semua (${result.totalRows})` },
                    { key: 'valid', label: `Valid (${result.validCount})` },
                    { key: 'error', label: `Error (${result.errorCount})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setFilterMode(t.key)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors tabular-nums ${
                      filterMode === t.key
                        ? 'bg-white dark:bg-[#0F1F17] text-[#0B3D2C] dark:text-[#86EFAC] shadow-xs'
                        : 'text-[#627569] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-[#627569] dark:text-[#96B09F] tabular-nums">
                Menampilkan {Math.min(visibleRows.length, 150)} dari {visibleRows.length} baris
              </span>
            </div>

            {/* Preview Table */}
            <div className="border border-[#E2E8E5] dark:border-[#1E3328] rounded-xl overflow-hidden max-h-[300px] overflow-y-auto sidebar-scroll">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] sticky top-0 z-10">
                  <tr>
                    <th className="px-3 py-2.5 w-16">Baris</th>
                    <th className="px-3 py-2.5">Ringkasan Data</th>
                    <th className="px-3 py-2.5">Status Validasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EDF1EE] dark:divide-[#1E3328]">
                  {visibleRows.slice(0, 150).map((row) => (
                    <tr
                      key={row.excelRowNumber}
                      className={
                        row.isValid
                          ? 'bg-white dark:bg-[#0F1F17]'
                          : 'bg-[#FEF3F2]/50 dark:bg-rose-950/20'
                      }
                    >
                      <td className="px-3 py-2.5 font-mono tabular-nums text-[#54675B] dark:text-[#96B09F] whitespace-nowrap">
                        #{row.excelRowNumber}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#111C15] dark:text-white">
                          {row.previewPrimary}
                        </div>
                        <div className="text-[11px] text-[#627569] dark:text-[#96B09F] truncate max-w-md">
                          {row.previewSecondary}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {row.isValid ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#0B5D2A] dark:text-[#86EFAC]">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            Valid
                          </span>
                        ) : (
                          <div className="space-y-0.5">
                            {row.errors.map((err, i) => (
                              <div
                                key={i}
                                className="flex items-start gap-1 text-[#D92D20] dark:text-rose-300 font-medium"
                              >
                                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>
                                  Baris {row.excelRowNumber}: {err}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                  {visibleRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={3}
                        className="px-4 py-8 text-center text-xs text-[#627569] dark:text-[#96B09F]"
                      >
                        Tidak ada baris pada kategori ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
