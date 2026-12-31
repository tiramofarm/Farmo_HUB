import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { FileText, Printer, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useDataSync } from '../context/DataSyncContext';
import type { DocumentTemplateSettings } from '../types';
import type { PrintDocumentConfig, PrintOrientation, PrintPaperSize } from '../types/print';
import { formatIDR } from '../utils/format';
import { normalizePublicImageUrl } from '../utils/templateDefaults';

interface PrintPreviewModalProps {
  doc: PrintDocumentConfig | null;
  onClose: () => void;
}

const EASE_EMIL = [0.32, 0.72, 0, 1] as const;

function formatWibTimestamp(date: Date): string {
  try {
    const formatted = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
    return `${formatted} WIB`;
  } catch {
    return `${date.toLocaleString('id-ID')} WIB`;
  }
}

function PrintSheetContent({
  doc,
  documentTemplate,
  farmName,
  printedBy,
  printedAt,
  paperSize,
}: {
  doc: PrintDocumentConfig;
  documentTemplate: DocumentTemplateSettings;
  farmName: string;
  printedBy: string;
  printedAt: string;
  paperSize: PrintPaperSize;
}) {
  const isCompact = paperSize === 'A5';
  const logoSrc = normalizePublicImageUrl(documentTemplate.logoUrl);
  const logoPx = isCompact
    ? Math.max(32, Math.round(documentTemplate.logoSizePx * 0.8))
    : documentTemplate.logoSizePx;
  const contactLine = [
    documentTemplate.phone,
    documentTemplate.email,
    documentTemplate.websiteOrSocial,
  ]
    .filter(Boolean)
    .join(' · ');
  const isCentered = documentTemplate.headerAlignment === 'center';
  const dividerBorder = documentTemplate.showDividerLine
    ? `${documentTemplate.dividerStyle === 'double' ? '3px' : '2px'} ${documentTemplate.dividerStyle} ${documentTemplate.dividerColor}`
    : '1px solid #E5E7EB';

  return (
    <div
      className={`farmo-print-sheet bg-white text-[#111827] font-sans ${
        isCompact ? 'text-[11px] leading-[1.45]' : 'text-[12px] leading-[1.5]'
      }`}
    >
      {/* Official Dynamic Kop Surat from Template Dokumen */}
      <header className="pb-3.5 space-y-2.5" style={{ borderBottom: dividerBorder }}>
        {documentTemplate.logoPosition === 'center' ? (
          <div
            className={`flex flex-col gap-1.5 ${
              isCentered ? 'items-center text-center' : 'items-start text-left'
            }`}
          >
            {documentTemplate.showLogo && (
              <img
                src={logoSrc}
                alt={documentTemplate.companyName}
                style={{ width: logoPx, height: logoPx }}
                className="object-contain shrink-0"
              />
            )}
            <div>
              <div
                className={`font-extrabold tracking-tight leading-tight ${
                  isCompact ? 'text-base' : 'text-lg'
                }`}
                style={{ color: documentTemplate.companyNameColor }}
              >
                {documentTemplate.companyName || farmName}
              </div>
              {documentTemplate.tagline && (
                <div className="text-[11px] font-medium text-[#4B5563] mt-0.5">
                  {documentTemplate.tagline}
                </div>
              )}
              {documentTemplate.address && (
                <div className="text-[10.5px] text-[#6B7280] mt-0.5">
                  {documentTemplate.address}
                </div>
              )}
              {contactLine && (
                <div className="text-[10.5px] text-[#6B7280]">{contactLine}</div>
              )}
            </div>
          </div>
        ) : (
          <div
            className={`flex items-center gap-3.5 ${
              documentTemplate.logoPosition === 'right' ? 'flex-row-reverse' : 'flex-row'
            }`}
          >
            {documentTemplate.showLogo && (
              <img
                src={logoSrc}
                alt={documentTemplate.companyName}
                style={{ width: logoPx, height: logoPx }}
                className="object-contain shrink-0"
              />
            )}
            <div className={`flex-1 min-w-0 ${isCentered ? 'text-center' : 'text-left'}`}>
              <div
                className={`font-extrabold tracking-tight leading-tight ${
                  isCompact ? 'text-base' : 'text-lg'
                }`}
                style={{ color: documentTemplate.companyNameColor }}
              >
                {documentTemplate.companyName || farmName}
              </div>
              {documentTemplate.tagline && (
                <div className="text-[11px] font-medium text-[#4B5563] mt-0.5">
                  {documentTemplate.tagline}
                </div>
              )}
              {documentTemplate.address && (
                <div className="text-[10.5px] text-[#6B7280] mt-0.5">
                  {documentTemplate.address}
                </div>
              )}
              {contactLine && (
                <div className="text-[10.5px] text-[#6B7280]">{contactLine}</div>
              )}
            </div>
          </div>
        )}

        {/* Document Title & Metadata Strip */}
        <div className="flex items-start justify-between gap-4 pt-2 border-t border-[#E5E7EB]/80">
          <div className="min-w-0">
            <h1
              className={`font-bold text-[#111827] tracking-tight ${
                isCompact ? 'text-sm' : 'text-base'
              }`}
            >
              {doc.title}
            </h1>
            {doc.subtitle && (
              <p className="text-[11px] text-[#4B5563] mt-0.5">{doc.subtitle}</p>
            )}
          </div>

          <div className="text-right shrink-0 space-y-0.5">
            {doc.statusStamp && (
              <div className="mb-1 flex justify-end">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-extrabold tracking-wider uppercase border-2 ${
                    doc.statusStamp.tone === 'green'
                      ? 'bg-[#E7F4EC] text-[#0B5D2A] border-[#0B5D2A]'
                      : doc.statusStamp.tone === 'red'
                        ? 'bg-[#FEF3F2] text-[#D92D20] border-[#D92D20]'
                        : 'bg-[#FEF6EB] text-[#B76E1C] border-[#D98A36]'
                  }`}
                >
                  {doc.statusStamp.label}
                </span>
              </div>
            )}
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#6B7280]">
              Periode / Filter
            </div>
            <div className="text-[11px] font-semibold text-[#111827]">
              {doc.periodLabel || 'Semua Periode'}
            </div>
            {documentTemplate.showPrintDate && (
              <div className="text-[10px] text-[#4B5563] tabular-nums">
                Dicetak: {printedAt}
              </div>
            )}
            {documentTemplate.showPrintedBy && (
              <div className="text-[10px] text-[#4B5563]">
                Oleh: <span className="font-semibold text-[#111827]">{printedBy}</span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Optional Summary Cards Strip */}
      {doc.summaryCards && doc.summaryCards.length > 0 && (
        <section
          className={`grid gap-2.5 mt-3.5 print-avoid-break ${
            doc.summaryCards.length <= 2
              ? 'grid-cols-2'
              : doc.summaryCards.length === 3
                ? 'grid-cols-3'
                : 'grid-cols-2 sm:grid-cols-4'
          }`}
        >
          {doc.summaryCards.map((item, idx) => (
            <div
              key={`${item.label}-${idx}`}
              className="rounded-lg border border-[#D1D5DB] bg-[#FFFFFF] px-3 py-2"
            >
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                {item.label}
              </div>
              <div
                className={`mt-0.5 font-bold tabular-nums ${
                  isCompact ? 'text-xs' : 'text-sm'
                } ${
                  item.emphasis === 'positive'
                    ? 'text-[#0B5D2A]'
                    : item.emphasis === 'negative'
                      ? 'text-[#B91C1C]'
                      : item.emphasis === 'accent'
                        ? 'text-[#B45309]'
                        : 'text-[#111827]'
                }`}
              >
                {item.value}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Detail Mode: Key-Value Metadata Grid */}
      {doc.detailFields && doc.detailFields.length > 0 && (
        <section className="mt-3.5 rounded-lg border border-[#D1D5DB] overflow-hidden print-avoid-break">
          <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 border-collapse">
            {doc.detailFields.map((field, idx) => (
              <div
                key={`${field.label}-${idx}`}
                className="flex items-start justify-between gap-3 px-3 py-2 border-b border-[#E5E7EB] sm:odd:border-r"
              >
                <span className="text-[10.5px] font-medium text-[#4B5563] shrink-0">
                  {field.label}
                </span>
                <span
                  className={`text-right font-semibold text-[#111827] ${
                    field.mono ? 'font-mono tabular-nums' : ''
                  }`}
                >
                  {field.value || '—'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Table Section (used in table mode or line-items in detail mode) */}
      {doc.columns && doc.columns.length > 0 && (
        <section className="mt-3.5">
          <table className="farmo-print-table w-full border-collapse text-left">
            <thead>
              <tr className="bg-[#F3F4F6] text-[#111827]">
                {doc.columns.map((col) => (
                  <th
                    key={col.key}
                    style={col.width ? { width: col.width } : undefined}
                    className={`border border-[#D1D5DB] px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#111827] ${
                      col.align === 'right' || col.numeric
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left'
                    }`}
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {doc.rows && doc.rows.length > 0 ? (
                doc.rows.map((row, rowIdx) => (
                  <tr
                    key={rowIdx}
                    className={`print-avoid-break ${
                      rowIdx % 2 === 1 ? 'bg-[#FAFAFA]' : 'bg-[#FFFFFF]'
                    }`}
                  >
                    {doc.columns!.map((col) => {
                      const val = row[col.key];
                      const displayVal =
                        val === null || val === undefined || val === '' ? '—' : String(val);
                      return (
                        <td
                          key={col.key}
                          className={`border border-[#D1D5DB] px-2 py-1.5 text-[#111827] align-top ${
                            col.align === 'right' || col.numeric
                              ? 'text-right tabular-nums whitespace-nowrap'
                              : col.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          }`}
                        >
                          {displayVal}
                        </td>
                      );
                    })}
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={doc.columns.length}
                    className="border border-[#D1D5DB] px-3 py-6 text-center text-[#6B7280]"
                  >
                    Tidak ada baris data pada filter aktif.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}

      {/* Totals Summary Box */}
      {doc.totals && doc.totals.length > 0 && (
        <section className="mt-3.5 flex justify-end print-avoid-break">
          <div className="w-full sm:w-80 rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] px-3.5 py-2.5 space-y-1.5">
            {doc.totals.map((item, idx) => (
              <div
                key={`${item.label}-${idx}`}
                className={`flex items-center justify-between gap-3 ${
                  idx === doc.totals!.length - 1
                    ? 'pt-1.5 border-t border-[#D1D5DB] font-bold text-[12.5px]'
                    : 'text-[11.5px]'
                }`}
              >
                <span className="text-[#374151]">{item.label}</span>
                <span
                  className={`tabular-nums font-bold ${
                    item.emphasis === 'positive'
                      ? 'text-[#0B5D2A]'
                      : item.emphasis === 'negative'
                        ? 'text-[#B91C1C]'
                        : item.emphasis === 'accent'
                          ? 'text-[#B45309]'
                          : 'text-[#111827]'
                  }`}
                >
                  {item.value}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Optional Dynamic QRIS Payment Block (Auto-Hidden when LUNAS) */}
      {doc.qrisBlock && (
        <section className="mt-3.5 print-avoid-break">
          {doc.qrisBlock.status === 'LUNAS' ? (
            <div className="rounded-lg border-2 border-[#0B5D2A] bg-[#ECFDF5] px-4 py-2.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11.5px] font-extrabold uppercase tracking-wider text-[#0B5D2A]">
                  LUNAS — PEMBAYARAN TERVERIFIKASI
                </div>
                <div className="text-[10.5px] text-[#065F46]">
                  Seluruh tagihan pada dokumen ini telah dibayarkan penuh.
                </div>
              </div>
              <span className="px-3 py-1 rounded-md border-2 border-[#0B5D2A] text-[12px] font-black tracking-widest text-[#0B5D2A]">
                LUNAS
              </span>
            </div>
          ) : doc.qrisBlock.payload ? (
            <div className="rounded-lg border border-[#D1D5DB] bg-[#F9FAFB] p-3 flex items-center gap-4">
              <div className="bg-white p-2 rounded-md border border-[#E5E7EB] shrink-0">
                <QRCodeSVG
                  value={doc.qrisBlock.payload}
                  size={isCompact ? 92 : 112}
                  level="M"
                  includeMargin={false}
                  bgColor="#FFFFFF"
                  fgColor="#111827"
                />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#0B5D2A]">
                  Pembayaran QRIS Dinamis
                </div>
                <div className="text-[12px] font-extrabold text-[#111827] tabular-nums">
                  Scan QRIS · Nominal Terkunci: {formatIDR(doc.qrisBlock.amount)}
                </div>
                <div className="text-[10.5px] text-[#374151]">
                  Merchant: <strong>{doc.qrisBlock.merchantName}</strong> · {doc.qrisBlock.bankLabel}
                </div>
                <div className="text-[10px] text-[#6B7280]">
                  Pindai menggunakan Mobile Banking atau E-Wallet (nominal otomatis terisi tanpa ketik manual).
                </div>
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* Optional Notes */}
      {doc.notes && (
        <section className="mt-3.5 rounded-lg border border-[#E5E7EB] bg-[#FAFAFA] px-3 py-2 text-[11px] text-[#374151] print-avoid-break">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#6B7280] mb-0.5">
            Catatan
          </div>
          <p className="whitespace-pre-line">{doc.notes}</p>
        </section>
      )}

      {/* Optional Official Signatures */}
      {doc.signatures && (
        <section className="mt-7 grid grid-cols-2 gap-8 text-center print-avoid-break">
          <div>
            <div className="text-[11px] font-semibold text-[#374151]">
              {doc.signatures.leftTitle}
            </div>
            <div className="h-14" />
            <div className="mx-auto w-44 border-t border-[#9CA3AF] pt-1 text-[11px] font-semibold text-[#111827]">
              {doc.signatures.leftName || printedBy}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-[#374151]">
              {doc.signatures.rightTitle}
            </div>
            <div className="h-14" />
            <div className="mx-auto w-44 border-t border-[#9CA3AF] pt-1 text-[11px] font-semibold text-[#111827]">
              {doc.signatures.rightName || '( ________________________ )'}
            </div>
          </div>
        </section>
      )}

      {/* Official Dynamic Document Footer */}
      <footer className="mt-6 pt-2.5 border-t border-[#D1D5DB] flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#6B7280]">
        <span>
          {documentTemplate.footerText ||
            'Dicetak otomatis oleh FARMO HUB — Manage Smarter. Grow Better.'}
        </span>
        <span className="tabular-nums">
          {[
            documentTemplate.companyName || farmName,
            documentTemplate.showPrintDate ? printedAt : '',
            documentTemplate.showPrintedBy ? printedBy : '',
          ]
            .filter(Boolean)
            .join(' • ')}
        </span>
      </footer>
    </div>
  );
}

export function PrintPreviewModal({ doc, onClose }: PrintPreviewModalProps) {
  const { tenantName, userName, documentTemplate } = useDataSync();
  const [paperSize, setPaperSize] = useState<PrintPaperSize>('A4');
  const [orientation, setOrientation] = useState<PrintOrientation>('portrait');

  useEffect(() => {
    if (!doc) return;
    setPaperSize(doc.paperSize || 'A4');
    setOrientation(
      doc.orientation || (doc.mode === 'table' && (doc.columns?.length || 0) >= 7 ? 'landscape' : 'portrait')
    );
  }, [doc]);

  useEffect(() => {
    if (!doc) return;
    document.body.classList.add('farmo-printing');
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.classList.remove('farmo-printing');
      window.removeEventListener('keydown', handleKey);
    };
  }, [doc, onClose]);

  const printedAt = useMemo(() => (doc ? formatWibTimestamp(new Date()) : ''), [doc]);

  const handlePrint = () => {
    window.print();
  };

  if (typeof document === 'undefined') return null;

  return (
    <>
      {/* Dynamic @page size & orientation rule while preview is open */}
      {doc && (
        <style>{`@media print { @page { size: ${paperSize} ${orientation}; margin: 11mm; } }`}</style>
      )}

      {/* Interactive Print Preview Modal (hidden during @media print) */}
      {createPortal(
        <AnimatePresence>
          {doc && (
            <div className="no-print fixed inset-0 z-[95] flex items-center justify-center p-3 sm:p-5">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                onClick={onClose}
                className="absolute inset-0 bg-[#07110B]/65 backdrop-blur-sm"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.24, ease: EASE_EMIL }}
                role="dialog"
                aria-modal="true"
                aria-label={`Pratinjau Cetak ${doc.title}`}
                className="relative z-10 w-full max-w-5xl max-h-[92vh] flex flex-col bg-[#F3F6F4] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] rounded-2xl shadow-2xl overflow-hidden"
              >
                {/* Preview Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 bg-white dark:bg-[#0F1F17] border-b border-[#E2E8E5] dark:border-[#1E3328]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#0B5D2A]/10 text-[#0B5D2A] dark:text-[#6EE7B7] flex items-center justify-center shrink-0">
                      <FileText className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-bold text-[#111C15] dark:text-white truncate">
                        Pratinjau Cetak — {doc.title}
                      </h2>
                      <p className="text-xs text-[#627569] dark:text-[#8BA697] truncate">
                        Layout resmi hemat tinta (#FFFFFF) • Kop Surat Template Dokumen aktif
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Paper Size Toggle */}
                    <div className="inline-flex items-center p-0.5 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] border border-[#DCE5E0] dark:border-[#1E3328]">
                      {(['A4', 'A5', 'Letter'] as PrintPaperSize[]).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setPaperSize(sz)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            paperSize === sz
                              ? 'bg-white dark:bg-[#0B5D2A] text-[#0B3D2C] dark:text-white shadow-sm'
                              : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#0B3D2C]'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>

                    {/* Orientation Toggle */}
                    <div className="inline-flex items-center p-0.5 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] border border-[#DCE5E0] dark:border-[#1E3328]">
                      {(
                        [
                          { id: 'portrait', label: 'Potret' },
                          { id: 'landscape', label: 'Lanskap' },
                        ] as const
                      ).map((ori) => (
                        <button
                          key={ori.id}
                          type="button"
                          onClick={() => setOrientation(ori.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                            orientation === ori.id
                              ? 'bg-white dark:bg-[#0B5D2A] text-[#0B3D2C] dark:text-white shadow-sm'
                              : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#0B3D2C]'
                          }`}
                        >
                          {ori.label}
                        </button>
                      ))}
                    </div>

                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={handlePrint}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[#0B5D2A] hover:bg-[#094A22] text-white shadow-sm"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Cetak / Simpan PDF</span>
                    </motion.button>

                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Tutup pratinjau cetak"
                      className="p-2 rounded-xl text-[#54675B] dark:text-[#96B09F] hover:bg-[#EDF3EF] dark:hover:bg-[#162B20]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Live Paper Preview Surface */}
                <div className="flex-1 overflow-auto p-4 sm:p-6 flex justify-center">
                  <div
                    className={`invoice-print-surface bg-white text-[#111827] shadow-lg border border-[#D1D5DB] rounded-xl p-6 sm:p-8 h-fit transition-all ${
                      paperSize === 'A5'
                        ? orientation === 'landscape'
                          ? 'w-full max-w-[760px]'
                          : 'w-full max-w-[560px]'
                        : orientation === 'landscape'
                          ? 'w-full max-w-[1040px]'
                          : 'w-full max-w-[820px]'
                    }`}
                  >
                    <PrintSheetContent
                      doc={doc}
                      documentTemplate={documentTemplate}
                      farmName={tenantName}
                      printedBy={userName}
                      printedAt={printedAt}
                      paperSize={paperSize}
                    />
                  </div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Dedicated Print-Only Portal mounted directly on document.body so @media print has zero scroll clipping */}
      {doc &&
        createPortal(
          <div id="farmo-print-portal" aria-hidden="true">
            <PrintSheetContent
              doc={doc}
              documentTemplate={documentTemplate}
              farmName={tenantName}
              printedBy={userName}
              printedAt={printedAt}
              paperSize={paperSize}
            />
          </div>,
          document.body
        )}
    </>
  );
}
