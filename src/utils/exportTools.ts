import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import html2canvas from 'html2canvas';
import type {
  ConsolidatedInvoice,
  DocumentTemplateSettings,
  InvoiceTemplateSettings,
  QrisPaymentConfig,
  Transaction,
  WorkspaceData,
} from '../types';
import {
  buildGeneralJournal,
  computeCapexDepreciation,
  computeOpexSplit,
  computeProfitSharing,
} from './accounting';
import {
  applyRounding,
  formatDateID,
  formatIDR,
  formatQty,
  generateInvoiceNumber,
  getActiveNumberFormat,
} from './format';
import { buildExcelNumberFormat } from './numberFormatHelper';
import { resolveUnitSymbol } from './masterResolver';
import { evaluateInvoiceDueStatus } from '../services/invoiceService';
import {
  hexToRgbTuple,
  mergeDocumentTemplate,
  mergeInvoiceTemplate,
  normalizePublicImageUrl,
  sanitizeInvoiceItemDescription,
} from './templateDefaults';
import {
  convertStaticToDynamicQRIS,
  DEFAULT_QRIS_BANK_LABEL,
  renderQrisToPngDataUrl,
} from './qrisHelper';

export function exportWorkspaceToExcel(data: WorkspaceData) {
  const wb = XLSX.utils.book_new();

  // 1. Transaksi
  const txRows = data.transactions.map((t) => ({
    ID: t.txNumber,
    Tanggal: t.date,
    Kode: t.txCode,
    Kategori: t.category,
    Channel: t.salesChannel,
    Pemilik: t.ownerName,
    Penjual: t.sellerName || '',
    Pelanggan_Vendor: t.counterparty,
    Deskripsi: t.description,
    Produk: t.productName,
    Qty: t.quantity,
    Satuan: t.unit,
    Harga_Satuan: t.unitPrice,
    Total: t.total,
    Dibayar: t.paidAmount,
    Status: t.paymentStatus,
    Metode: t.paymentMethod,
    Siklus: t.cycleId,
    No_Invoice: t.invoiceNumber,
    Keterangan: t.notes,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(txRows), 'TRANSAKSI');

  // 2. Jurnal Umum
  const journal = buildGeneralJournal(data.transactions, data.masterItems);
  const jrRows = journal.entries.map((e) => ({
    Tanggal: e.date,
    No_Transaksi: e.txNumber,
    Kode_Akun: e.accountCode,
    Nama_Akun: e.accountName,
    Keterangan: e.description,
    Debit: e.debit,
    Kredit: e.credit,
    Siklus: e.cycleId,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(jrRows), 'JURNAL_UMUM');

  // 3. OPEX
  const opex = computeOpexSplit(data.transactions, data.masterItems);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      opex.opexTxs.map((t) => {
        const cat = data.masterItems.find(
          (m) =>
            m.kind === 'category' &&
            ((t.categoryId && m.id === t.categoryId) ||
              m.name.toLowerCase() === t.category.toLowerCase())
        );
        const isBaglog =
          String(cat?.meta.opexGroup || '').toLowerCase() === 'baglog' ||
          t.category.toLowerCase().includes('baglog');
        return {
          Tanggal: t.date,
          Kategori: t.category,
          Grup: isBaglog ? 'OPEX Baglog' : 'OPEX Umum',
          Vendor: t.counterparty,
          Deskripsi: t.description,
          Total: t.total,
          Siklus: t.cycleId,
        };
      })
    ),
    'OPEX'
  );

  // 4. CAPEX
  const activeFmt = getActiveNumberFormat();
  const capex = computeCapexDepreciation(data.transactions, data.masterItems);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      capex.rows.map((r) => ({
        Tanggal: r.date,
        Aset: r.assetName,
        Kategori: r.category,
        Harga_Perolehan: applyRounding(r.acquisitionCost, activeFmt.currencyDecimals, activeFmt.roundingMode),
        Umur_Bulan: r.usefulLifeMonths,
        Penyusutan_Bulan: applyRounding(r.monthlyDepreciation, activeFmt.currencyDecimals, activeFmt.roundingMode),
        Akumulasi: applyRounding(r.accumulatedDepreciation, activeFmt.currencyDecimals, activeFmt.roundingMode),
        Nilai_Buku: applyRounding(r.bookValue, activeFmt.currencyDecimals, activeFmt.roundingMode),
      }))
    ),
    'CAPEX'
  );

  // 5. Profit Sharing
  const ps = computeProfitSharing(data.transactions, data.masterItems, data.settings);
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      ps.rows.map((r) => ({
        Kode: r.code,
        Pemodal: r.name,
        Baglog: r.baglogCount,
        Modal_Disepakati: applyRounding(r.agreedCapital, activeFmt.currencyDecimals, activeFmt.roundingMode),
        Kepemilikan_Pct: applyRounding(r.ownershipPct, activeFmt.percentDecimals, activeFmt.roundingMode),
        Modal_Aktual: applyRounding(r.actualCapital, activeFmt.currencyDecimals, activeFmt.roundingMode),
        Selisih: applyRounding(r.capitalVariance, activeFmt.currencyDecimals, activeFmt.roundingMode),
        Estimasi_Bagi_Hasil: applyRounding(r.estimatedProfitShare, activeFmt.currencyDecimals, activeFmt.roundingMode),
      }))
    ),
    'PROFIT_SHARING'
  );

  // 6. Monitor Produksi
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.productionLogs.map((p) => ({
        Tanggal: p.date,
        Siklus: p.cycleId,
        Hasil_Panen_KG: p.harvestKg,
        Keterangan: p.notes,
      }))
    ),
    'MONITOR_PRODUKSI'
  );

  // 7. Monitor Iklim
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.climateLogs.map((c) => ({
        Tanggal: c.date,
        Siklus: c.cycleId,
        Suhu_07: c.temp07,
        RH_07: c.rh07,
        Suhu_12: c.temp12,
        RH_12: c.rh12,
        Suhu_15: c.temp15,
        RH_15: c.rh15,
        Keterangan: c.notes,
      }))
    ),
    'MONITOR_C_RH'
  );

  // 8. Absen & Upah
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.attendanceLogs.map((a) => ({
        Tanggal: a.date,
        Siklus: a.cycleId,
        Pekerja: a.workerName,
        Skema: a.wageScheme,
        Tarif: a.rateSnapshot,
        Hari_Kerja: a.workDays,
        Panen_KG: a.harvestKg,
        Total_Upah: a.totalWage,
        Keterangan: a.notes,
      }))
    ),
    'ABSEN_UPAH'
  );

  // 9. Master Data
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.masterItems.map((m) => ({
        Tipe: m.kind,
        Kode: m.code,
        Nama: m.name,
        Aktif: m.active ? 'Ya' : 'Tidak',
        Detail: JSON.stringify(m.meta),
      }))
    ),
    'MASTER_DATA'
  );

  // 10. Master Satuan
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      (data.units || []).map((u) => ({
        Kode: u.code,
        Nama_Satuan: u.name,
        Simbol: u.symbol,
        Kategori: u.category || '',
        Aktif: u.isActive ? 'Ya' : 'Tidak',
      }))
    ),
    'MASTER_SATUAN'
  );

  // 11. Master Penjual
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      (data.sellers || []).map((s) => ({
        Kode: s.code,
        Nama_Penjual: s.name,
        Peran: s.roleLabel || '',
        WhatsApp: s.phone || '',
        Aktif: s.isActive ? 'Ya' : 'Tidak',
      }))
    ),
    'MASTER_PENJUAL'
  );

  // 12. Invoice Gabungan
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      (data.invoices || []).map((inv) => ({
        No_Invoice: inv.invoiceNumber,
        Pelanggan: inv.customerName,
        Penjual: inv.sellerNames.join(', '),
        Periode_Mulai: inv.dateFrom,
        Periode_Akhir: inv.dateTo,
        Jumlah_Transaksi: inv.items.length,
        Total_Tagihan: inv.totalAmount,
        Sudah_Dibayar: inv.paidAmount,
        Sisa_Tagihan: inv.remainingAmount,
        Status: inv.paymentStatus,
        Metode: inv.paymentMethod,
      }))
    ),
    'INVOICE_GABUNGAN'
  );

  // Apply active Excel number format across all numeric sheets so displayed decimals match app settings
  const currencyFmt = buildExcelNumberFormat(activeFmt.currencyDecimals, 'currency');
  const qtyFmt = buildExcelNumberFormat(activeFmt.quantityDecimals, 'quantity');
  const pctFmt = buildExcelNumberFormat(activeFmt.percentDecimals, 'percent');
  for (const sName of wb.SheetNames) {
    const ws = wb.Sheets[sName];
    if (!ws || !ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const colHeaders: string[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r: range.s.r, c })];
      colHeaders[c] = String(cell?.v || '').toLowerCase();
    }
    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const ref = XLSX.utils.encode_cell({ r, c });
        const cell = ws[ref];
        if (!cell || cell.t !== 'n' || typeof cell.v !== 'number') continue;
        const h = colHeaders[c] || '';
        if (/(pct|persen|%)/.test(h)) {
          cell.v = applyRounding(cell.v, activeFmt.percentDecimals, activeFmt.roundingMode);
          cell.z = pctFmt;
        } else if (/(qty|kg|panen|berat|gram)/.test(h)) {
          cell.v = applyRounding(cell.v, activeFmt.quantityDecimals, activeFmt.roundingMode);
          cell.z = qtyFmt;
        } else if (/(harga|total|dibayar|debit|kredit|penyusutan|akumulasi|nilai_buku|modal|selisih|bagi_hasil|tarif|upah|tagihan|sisa)/.test(h)) {
          cell.v = applyRounding(cell.v, activeFmt.currencyDecimals, activeFmt.roundingMode);
          cell.z = currencyFmt;
        }
      }
    }
  }

  const fileName = `FamoHUB_${data.tenant.id}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

export function exportWorkspaceToJSON(data: WorkspaceData) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `FamoHUB_Backup_${data.tenant.id}_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function generateSalesInvoicePDF(
  tx: Transaction,
  data: WorkspaceData,
  seqFallback = 1
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const invNum = tx.invoiceNumber || generateInvoiceNumber(seqFallback, tx.date, data.settings.invoicePrefix);

  // Header band
  doc.setFillColor(7, 17, 11);
  doc.rect(0, 0, 210, 38, 'F');

  const logoData =
    (await loadImageAsDataUrl('/logo.png')) ||
    (await loadImageAsDataUrl('/assets/aistudio/FARMO_HUB_Mushroom_Agri-Tech_Logo._5b698c36.png'));
  if (logoData) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(14, 6, 26, 26, 3, 3, 'F');
    doc.addImage(logoData, 'PNG', 15, 7, 24, 24);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('FARMO HUB', 43, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(217, 138, 54);
  doc.text(`${data.tenant.farmName}  |  Manage Smarter. Grow Better.`, 43, 22);

  doc.setTextColor(210, 224, 215);
  doc.setFontSize(8.5);
  doc.text(data.settings.farmAddress || data.tenant.city, 43, 28);

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('INVOICE', 196, 17, { align: 'right' });
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(invNum, 196, 24, { align: 'right' });

  // Metadata block
  doc.setTextColor(17, 28, 21);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');
  doc.text('TAGIHAN KEPADA:', 14, 50);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(11);
  doc.text(tx.counterparty || 'Pelanggan Umum', 14, 56);
  doc.setFontSize(9);
  doc.setTextColor(80, 96, 86);
  doc.text(`Saluran Penjualan: ${tx.salesChannel || tx.category}`, 14, 62);
  doc.text(
    tx.sellerName
      ? `Penjual: ${tx.sellerName}  |  Siklus: ${tx.cycleId}`
      : `Siklus Produksi: ${tx.cycleId}`,
    14,
    67
  );

  doc.setTextColor(17, 28, 21);
  doc.setFont('helvetica', 'bold');
  doc.text('DETAIL PEMBAYARAN:', 130, 50);
  doc.setFont('helvetica', 'normal');
  doc.text(`Tanggal: ${formatDateID(tx.date)}`, 130, 56);
  doc.text(`Metode: ${tx.paymentMethod}`, 130, 62);
  doc.text(`Status: ${tx.paymentStatus}`, 130, 67);

  // Table
  autoTable(doc, {
    startY: 76,
    head: [['No', 'Produk / Deskripsi', 'Qty', 'Satuan', 'Harga Satuan', 'Subtotal']],
    body: [
      [
        '1',
        `${tx.productName || 'Jamur Tiram'}\n${tx.description}`,
        formatQty(tx.quantity),
        resolveUnitSymbol(
          data.units || [],
          tx.satuanId,
          tx.unit || resolveUnitSymbol(data.units || [], 'STN-001', 'Kg')
        ),
        formatIDR(tx.unitPrice),
        formatIDR(tx.total),
      ],
    ],
    headStyles: {
      fillColor: [11, 93, 42],
      textColor: 255,
      fontStyle: 'bold',
    },
    styles: {
      fontSize: 9.5,
      cellPadding: 4,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 12 },
      2: { halign: 'right', cellWidth: 20 },
      3: { halign: 'center', cellWidth: 20 },
      4: { halign: 'right', cellWidth: 34 },
      5: { halign: 'right', cellWidth: 36 },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
  const paid = tx.paymentStatus === 'Lunas' ? tx.total : tx.paidAmount;
  const balance = Math.max(0, tx.total - paid);

  doc.setFillColor(246, 248, 247);
  doc.roundedRect(120, finalY + 8, 76, 30, 3, 3, 'F');
  doc.setFontSize(9.5);
  doc.setTextColor(60, 72, 65);
  doc.text('Total Tagihan', 125, finalY + 16);
  doc.text('Sudah Dibayar', 125, finalY + 23);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(11, 93, 42);
  doc.text('Sisa Tagihan', 125, finalY + 31);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(17, 28, 21);
  doc.text(formatIDR(tx.total), 192, finalY + 16, { align: 'right' });
  doc.text(formatIDR(paid), 192, finalY + 23, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(11, 93, 42);
  doc.text(formatIDR(balance), 192, finalY + 31, { align: 'right' });

  // Bank & notes
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(17, 28, 21);
  doc.setFontSize(9);
  doc.text('Informasi Pembayaran Transfer:', 14, finalY + 16);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(80, 96, 86);
  doc.text(data.settings.bankAccount || '-', 14, finalY + 22);
  if (tx.notes) {
    doc.text(`Catatan: ${tx.notes}`, 14, finalY + 30);
  }

  // Footer
  doc.setDrawColor(226, 232, 229);
  doc.line(14, 274, 196, 274);
  doc.setFontSize(8);
  doc.setTextColor(110, 125, 115);
  doc.text(
    `Dicetak otomatis oleh FamoHUB — ${data.tenant.farmName} (${data.tenant.city})`,
    14,
    280
  );
  doc.text('Terima kasih atas kepercayaan Anda.', 196, 280, { align: 'right' });

  const safeInv = invNum.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Invoice_${safeInv}.pdf`);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function generateSalesInvoicePNG(
  tx: Transaction,
  data: WorkspaceData,
  seqFallback = 1
): Promise<string> {
  const invNum =
    tx.invoiceNumber ||
    generateInvoiceNumber(seqFallback, tx.date, data.settings.invoicePrefix);
  const unitSymbol = resolveUnitSymbol(
    data.units || [],
    tx.satuanId,
    tx.unit || resolveUnitSymbol(data.units || [], 'STN-001', 'Kg')
  );
  const paid = tx.paymentStatus === 'Lunas' ? tx.total : tx.paidAmount;
  const balance = Math.max(0, tx.total - paid);
  const logoData =
    (await loadImageAsDataUrl('/logo.png')) ||
    (await loadImageAsDataUrl('/assets/aistudio/FARMO_HUB_Mushroom_Agri-Tech_Logo._5b698c36.png'));

  const statusColor =
    tx.paymentStatus === 'Lunas'
      ? '#0B5D2A'
      : tx.paymentStatus === 'Sebagian'
        ? '#B77928'
        : '#DC2626';

  const statusBg =
    tx.paymentStatus === 'Lunas'
      ? '#E7F4EC'
      : tx.paymentStatus === 'Sebagian'
        ? '#FEF3E2'
        : '#FEE2E2';

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.position = 'fixed';
  host.style.left = '-12000px';
  host.style.top = '0';
  host.style.width = '794px';
  host.style.backgroundColor = '#FFFFFF';
  host.style.color = '#111C15';
  host.style.fontFamily = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";
  host.style.boxSizing = 'border-box';
  host.style.zIndex = '-1';

  host.innerHTML = `
    <div style="width:794px;background:#FFFFFF;color:#111C15;padding:0;margin:0;box-sizing:border-box;">
      <!-- Header Band -->
      <div style="background:#07110B;color:#FFFFFF;padding:28px 36px;display:flex;align-items:center;justify-content:space-between;gap:20px;">
        <div style="display:flex;align-items:center;gap:16px;">
          ${
            logoData
              ? `<div style="width:68px;height:68px;background:#FFFFFF;border-radius:14px;padding:5px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                   <img src="${logoData}" alt="FARMO HUB" style="width:100%;height:100%;object-fit:contain;display:block;" />
                 </div>`
              : ''
          }
          <div>
            <div style="font-size:24px;font-weight:800;letter-spacing:-0.02em;line-height:1.1;color:#FFFFFF;">
              FARMO <span style="color:#D98A36;">HUB</span>
            </div>
            <div style="font-size:12px;font-weight:600;color:#F3B562;margin-top:4px;">
              ${escapeHtml(data.tenant.farmName)} &nbsp;|&nbsp; Manage Smarter. Grow Better.
            </div>
            <div style="font-size:11px;color:#B8CEC0;margin-top:4px;">
              ${escapeHtml(data.settings.farmAddress || data.tenant.city || '')}
            </div>
          </div>
        </div>
        <div style="text-align:right;">
          <div style="font-size:22px;font-weight:800;letter-spacing:0.06em;color:#FFFFFF;">INVOICE</div>
          <div style="font-size:13px;font-family:'JetBrains Mono',monospace;font-weight:600;color:#F3B562;margin-top:4px;">
            ${escapeHtml(invNum)}
          </div>
        </div>
      </div>

      <!-- Body -->
      <div style="padding:32px 36px 28px 36px;">
        <!-- Metadata Grid -->
        <div style="display:flex;justify-content:space-between;gap:24px;margin-bottom:26px;">
          <div style="flex:1;">
            <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#5E7466;margin-bottom:6px;">
              TAGIHAN KEPADA
            </div>
            <div style="font-size:17px;font-weight:700;color:#111C15;">
              ${escapeHtml(tx.counterparty || 'Pelanggan Umum')}
            </div>
            <div style="font-size:12px;color:#54675B;margin-top:4px;">
              Saluran: ${escapeHtml(tx.salesChannel || tx.category || '-')}
            </div>
            <div style="font-size:12px;color:#54675B;margin-top:2px;">
              Siklus Produksi: ${escapeHtml(tx.cycleId || '-')}
            </div>
            ${
              tx.sellerName
                ? `<div style="font-size:12px;color:#0B5D2A;font-weight:600;margin-top:2px;">
                     Penjual: ${escapeHtml(tx.sellerName)}
                   </div>`
                : ''
            }
          </div>

          <div style="text-align:right;">
            <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#5E7466;margin-bottom:6px;">
              DETAIL PEMBAYARAN
            </div>
            <div style="font-size:13px;font-weight:600;color:#111C15;">
              Tanggal: ${escapeHtml(formatDateID(tx.date))}
            </div>
            <div style="font-size:12px;color:#54675B;margin-top:4px;">
              Metode: ${escapeHtml(tx.paymentMethod || '-')}
            </div>
            <div style="margin-top:8px;display:inline-block;padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700;background:${statusBg};color:${statusColor};">
              Status: ${escapeHtml(tx.paymentStatus)}
            </div>
          </div>
        </div>

        <!-- Line Items Table -->
        <table style="width:100%;border-collapse:collapse;border:1px solid #E2E8E5;border-radius:12px;overflow:hidden;">
          <thead>
            <tr style="background:#0B5D2A;color:#FFFFFF;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;">
              <th style="padding:12px 14px;text-align:center;width:44px;">No</th>
              <th style="padding:12px 14px;text-align:left;">Produk / Deskripsi</th>
              <th style="padding:12px 14px;text-align:right;width:82px;">Qty</th>
              <th style="padding:12px 14px;text-align:center;width:72px;">Satuan</th>
              <th style="padding:12px 14px;text-align:right;width:130px;">Harga Satuan</th>
              <th style="padding:12px 14px;text-align:right;width:140px;">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            <tr style="border-top:1px solid #E2E8E5;background:#FFFFFF;">
              <td style="padding:16px 14px;text-align:center;font-size:13px;font-weight:600;color:#54675B;vertical-align:top;">1</td>
              <td style="padding:16px 14px;vertical-align:top;">
                <div style="font-size:14px;font-weight:700;color:#111C15;">${escapeHtml(tx.productName || 'Jamur Tiram')}</div>
                <div style="font-size:12px;color:#5E7466;margin-top:3px;line-height:1.45;">${escapeHtml(tx.description || '-')}</div>
              </td>
              <td style="padding:16px 14px;text-align:right;font-size:13px;font-variant-numeric:tabular-nums;font-weight:600;color:#111C15;vertical-align:top;">
                ${escapeHtml(formatQty(tx.quantity))}
              </td>
              <td style="padding:16px 14px;text-align:center;font-size:13px;color:#3C5043;vertical-align:top;">
                ${escapeHtml(unitSymbol)}
              </td>
              <td style="padding:16px 14px;text-align:right;font-size:13px;font-variant-numeric:tabular-nums;color:#111C15;vertical-align:top;">
                ${escapeHtml(formatIDR(tx.unitPrice))}
              </td>
              <td style="padding:16px 14px;text-align:right;font-size:14px;font-variant-numeric:tabular-nums;font-weight:700;color:#0B5D2A;vertical-align:top;">
                ${escapeHtml(formatIDR(tx.total))}
              </td>
            </tr>
          </tbody>
        </table>

        <!-- Bank & Totals Row -->
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-top:24px;">
          <div style="flex:1;padding-top:4px;">
            <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#5E7466;">
              Informasi Pembayaran Transfer
            </div>
            <div style="font-size:13px;font-weight:600;color:#111C15;margin-top:5px;">
              ${escapeHtml(data.settings.bankAccount || '-')}
            </div>
            ${
              tx.notes
                ? `<div style="font-size:12px;color:#54675B;margin-top:10px;line-height:1.5;">
                     <strong>Catatan:</strong> ${escapeHtml(tx.notes)}
                   </div>`
                : ''
            }
          </div>

          <div style="width:290px;background:#F4F7F5;border:1px solid #E2E8E5;border-radius:14px;padding:16px 18px;">
            <div style="display:flex;justify-content:space-between;font-size:13px;color:#54675B;margin-bottom:8px;">
              <span>Total Tagihan</span>
              <span style="font-variant-numeric:tabular-nums;font-weight:600;color:#111C15;">${escapeHtml(formatIDR(tx.total))}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:13px;color:#54675B;margin-bottom:10px;">
              <span>Sudah Dibayar</span>
              <span style="font-variant-numeric:tabular-nums;font-weight:600;color:#111C15;">${escapeHtml(formatIDR(paid))}</span>
            </div>
            <div style="border-top:1px solid #DCE5DF;padding-top:10px;display:flex;justify-content:space-between;font-size:15px;font-weight:800;color:#0B5D2A;">
              <span>Sisa Tagihan</span>
              <span style="font-variant-numeric:tabular-nums;">${escapeHtml(formatIDR(balance))}</span>
            </div>
          </div>
        </div>

        <!-- Footer -->
        <div style="margin-top:34px;padding-top:14px;border-top:1px solid #E2E8E5;display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#6B7E72;">
          <span>Dicetak otomatis oleh FARMO HUB — ${escapeHtml(data.tenant.farmName)} (${escapeHtml(data.tenant.city || '')})</span>
          <span style="font-weight:600;color:#0B5D2A;">Terima kasih atas kepercayaan Anda.</span>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(host);

  try {
    // Wait briefly so embedded data URL image & layout settle
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    const canvas = await html2canvas(host, {
      scale: 3,
      useCORS: true,
      backgroundColor: '#FFFFFF',
      logging: false,
    });

    const safeInv = invNum.replace(/[^a-zA-Z0-9_-]/g, '-');
    const safeCustomer = (tx.counterparty || 'Pelanggan')
      .trim()
      .replace(/\s+/g, '-')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 32) || 'Pelanggan';
    const fileName = `Invoice-${safeInv}-${safeCustomer}.png`;

    const dataUrl = canvas.toDataURL('image/png', 1.0);
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return fileName;
  } finally {
    document.body.removeChild(host);
  }
}

function formatInvoicePeriodLabel(dateFrom: string, dateTo: string): string {
  if (!dateFrom && !dateTo) return '-';
  if (!dateTo || dateFrom === dateTo) return formatDateID(dateFrom);
  return `${formatDateID(dateFrom)} – ${formatDateID(dateTo)}`;
}

export async function generateConsolidatedInvoicePDF(
  invoice: ConsolidatedInvoice,
  data: WorkspaceData,
  invoiceTplOverride?: InvoiceTemplateSettings,
  docTplOverride?: DocumentTemplateSettings,
  paymentQrisOverride?: QrisPaymentConfig
) {
  const invTpl = mergeInvoiceTemplate(invoiceTplOverride || data.invoiceTemplate, data.settings);
  const docTpl = mergeDocumentTemplate(
    docTplOverride || data.documentTemplate,
    data.tenant,
    data.settings
  );

  const paperFormat =
    invTpl.pdfPaperSize === 'A5'
      ? 'a5'
      : invTpl.pdfPaperSize === 'Letter'
        ? 'letter'
        : 'a4';

  const doc = new jsPDF({
    orientation: invTpl.pdfOrientation,
    unit: 'mm',
    format: paperFormat,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = invTpl.pdfPaperSize === 'A5' ? 10 : 14;
  const contentW = pageW - margin * 2;

  const invNum = invoice.invoiceNumber;
  const periodLabel = formatInvoicePeriodLabel(invoice.dateFrom, invoice.dateTo);
  const sellerLabel = invoice.sellerNames.length > 0 ? invoice.sellerNames.join(', ') : '-';
  const customerItem = data.masterItems.find(
    (m) =>
      m.kind === 'customer' &&
      (m.id === invoice.pelangganId ||
        m.name.trim().toLowerCase() === invoice.customerName.trim().toLowerCase())
  );
  const customerPhone =
    invoice.customerPhone ||
    String(customerItem?.meta?.phone || customerItem?.meta?.whatsapp || '').trim();
  const officialStatus =
    invoice.settlementStatus ||
    (invoice.remainingAmount <= 0 && invoice.totalAmount > 0 ? 'LUNAS' : 'PIUTANG');

  const headerBgRgb = hexToRgbTuple(invTpl.headerBgColor, [7, 17, 11]);
  const accentRgb = hexToRgbTuple(invTpl.accentColor, [11, 93, 42]);
  const secondaryRgb = hexToRgbTuple(invTpl.secondaryAccentColor, [217, 138, 54]);
  const docCompanyRgb = hexToRgbTuple(docTpl.companyNameColor, [11, 61, 44]);
  const docDividerRgb = hexToRgbTuple(docTpl.dividerColor, accentRgb);

  const stampRgb: [number, number, number] =
    officialStatus === 'LUNAS'
      ? accentRgb
      : officialStatus === 'UTANG'
        ? [217, 45, 32]
        : secondaryRgb;
  const stampBgRgb: [number, number, number] =
    officialStatus === 'LUNAS'
      ? [231, 244, 236]
      : officialStatus === 'UTANG'
        ? [254, 243, 242]
        : [254, 246, 235];

  const customLogoUrl = normalizePublicImageUrl(docTpl.logoUrl);
  const logoData = invTpl.showLogo
    ? (await loadImageAsDataUrl(customLogoUrl)) ||
      (await loadImageAsDataUrl('/logo.png')) ||
      (await loadImageAsDataUrl('/assets/aistudio/FARMO_HUB_Mushroom_Agri-Tech_Logo._5b698c36.png'))
    : null;

  let cursorY = 38;
  const isLightHeader =
    invTpl.useDocumentTemplateKop ||
    invTpl.headerStyle === 'light-classic' ||
    invTpl.headerStyle === 'minimal';

  if (invTpl.useDocumentTemplateKop) {
    const logoSizeMm = Math.min(20, Math.max(12, Math.round(docTpl.logoSizePx * 0.28)));
    const hasKopLogo = Boolean(logoData && docTpl.showLogo);
    if (hasKopLogo && logoData) {
      doc.addImage(logoData, 'PNG', margin, 8, logoSizeMm, logoSizeMm);
    }
    const textX = hasKopLogo ? margin + logoSizeMm + 4 : margin;
    doc.setTextColor(...docCompanyRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(invTpl.pdfPaperSize === 'A5' ? 12 : 14);
    doc.text(docTpl.companyName || data.tenant.farmName, textX, 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(80, 96, 86);
    if (docTpl.tagline) {
      doc.text(docTpl.tagline, textX, 19);
    }
    if (invTpl.showAddressInHeader) {
      const addrLine = [docTpl.address, docTpl.phone, docTpl.email].filter(Boolean).join(' · ');
      if (addrLine) {
        doc.text(addrLine.slice(0, 88), textX, 24);
      }
    }

    doc.setTextColor(...accentRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(invTpl.pdfPaperSize === 'A5' ? 11 : 13);
    doc.text(invTpl.invoiceTitle.toUpperCase(), pageW - margin, 14, { align: 'right' });
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(17, 28, 21);
    doc.text(invNum, pageW - margin, 20, { align: 'right' });

    if (docTpl.showDividerLine) {
      doc.setDrawColor(...docDividerRgb);
      doc.setLineWidth(docTpl.dividerStyle === 'double' ? 0.8 : 0.5);
      doc.line(margin, 31, pageW - margin, 31);
    }
    cursorY = 38;
  } else {
    const bandH = invTpl.pdfPaperSize === 'A5' ? 32 : 36;
    const lightBorderRgb: [number, number, number] = [226, 232, 229];
    const darkInkRgb: [number, number, number] = [17, 28, 21];
    const whiteRgb: [number, number, number] = [255, 255, 255];
    const mutedLightRgb: [number, number, number] = [98, 117, 105];
    const mutedDarkRgb: [number, number, number] = [210, 224, 215];

    if (!isLightHeader) {
      doc.setFillColor(...headerBgRgb);
      doc.rect(0, 0, pageW, bandH, 'F');
    } else {
      const borderRgb: [number, number, number] =
        invTpl.headerStyle === 'minimal' ? accentRgb : lightBorderRgb;
      doc.setDrawColor(...borderRgb);
      doc.setLineWidth(invTpl.headerStyle === 'minimal' ? 0.8 : 0.4);
      doc.line(margin, bandH, pageW - margin, bandH);
    }

    const logoBox = invTpl.pdfPaperSize === 'A5' ? 20 : 24;
    if (logoData) {
      if (!isLightHeader) {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(margin, 6, logoBox, logoBox, 3, 3, 'F');
      }
      doc.addImage(logoData, 'PNG', margin + 1, 7, logoBox - 2, logoBox - 2);
    }
    const textX = logoData ? margin + logoBox + 4 : margin;

    const brandTitleRgb: [number, number, number] = isLightHeader ? darkInkRgb : whiteRgb;
    doc.setTextColor(...brandTitleRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(invTpl.pdfPaperSize === 'A5' ? 14 : 17);
    doc.text('FARMO HUB', textX, 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const subtitleRgb: [number, number, number] = isLightHeader ? accentRgb : secondaryRgb;
    doc.setTextColor(...subtitleRgb);
    doc.text(`${data.tenant.farmName}  |  Manage Smarter. Grow Better.`, textX, 21);

    if (invTpl.showAddressInHeader) {
      const addrRgb: [number, number, number] = isLightHeader ? mutedLightRgb : mutedDarkRgb;
      doc.setTextColor(...addrRgb);
      doc.setFontSize(8);
      doc.text(data.settings.farmAddress || data.tenant.city || '', textX, 26.5);
    }

    const invTitleRgb: [number, number, number] = isLightHeader ? accentRgb : whiteRgb;
    doc.setTextColor(...invTitleRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(invTpl.pdfPaperSize === 'A5' ? 12 : 14);
    doc.text(invTpl.invoiceTitle.toUpperCase(), pageW - margin, 15.5, { align: 'right' });
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    const invNumRgb: [number, number, number] = isLightHeader ? darkInkRgb : secondaryRgb;
    doc.setTextColor(...invNumRgb);
    doc.text(invNum, pageW - margin, 22, { align: 'right' });

    cursorY = bandH + 8;
  }

  // Watermark LUNAS
  if (invTpl.showWatermark && officialStatus === 'LUNAS') {
    doc.saveGraphicsState();
    doc.setTextColor(228, 240, 233);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(invTpl.pdfPaperSize === 'A5' ? 42 : 62);
    doc.text('LUNAS', pageW / 2, pageH / 2, { align: 'center', angle: 32 });
    doc.restoreGraphicsState();
  }

  // Metadata block (Left: Bill To)
  doc.setTextColor(17, 28, 21);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`${invTpl.billToLabel.toUpperCase()}:`, margin, cursorY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.text(invoice.customerName || 'Pelanggan Umum', margin, cursorY + 5.5);
  doc.setFontSize(8.5);
  doc.setTextColor(80, 96, 86);
  let leftY = cursorY + 10.5;
  if (customerPhone) {
    doc.text(`Kontak: ${customerPhone}`, margin, leftY);
    leftY += 4.8;
  }
  doc.text(`Periode: ${periodLabel}`, margin, leftY);
  leftY += 4.8;
  if (invTpl.showSellerName) {
    doc.text(`Penjual: ${sellerLabel}`, margin, leftY);
    leftY += 4.8;
  }

  // Metadata block (Right: Status Stamp & Dates)
  let rightY = cursorY - 3;
  if (invTpl.showPaymentStatusBadge) {
    const stampW = 36;
    doc.setFillColor(...stampBgRgb);
    doc.setDrawColor(...stampRgb);
    doc.setLineWidth(0.5);
    doc.roundedRect(pageW - margin - stampW, rightY, stampW, 8.5, 2, 2, 'FD');
    doc.setTextColor(...stampRgb);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(officialStatus, pageW - margin - stampW / 2, rightY + 5.7, { align: 'center' });
    rightY += 13;
  } else {
    rightY += 3;
  }

  const dueInfo = evaluateInvoiceDueStatus(invoice.dueDate, officialStatus);
  doc.setTextColor(17, 28, 21);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(`Terbit: ${formatDateID(invoice.issueDate || invoice.dateTo)}`, pageW - margin, rightY, {
    align: 'right',
  });
  rightY += 4.8;

  if (invTpl.showDueDate && invoice.dueDate) {
    if (invTpl.showDueDateWarningBadge && dueInfo.state === 'overdue') {
      doc.setTextColor(217, 45, 32);
      doc.setFont('helvetica', 'bold');
      doc.text(
        `Jatuh Tempo: ${formatDateID(invoice.dueDate)} (${dueInfo.label})`,
        pageW - margin,
        rightY,
        { align: 'right' }
      );
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(17, 28, 21);
    } else if (invTpl.showDueDateWarningBadge && dueInfo.state === 'due_soon') {
      doc.setTextColor(183, 110, 28);
      doc.setFont('helvetica', 'bold');
      doc.text(
        `Jatuh Tempo: ${formatDateID(invoice.dueDate)} (${dueInfo.shortLabel})`,
        pageW - margin,
        rightY,
        { align: 'right' }
      );
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(17, 28, 21);
    } else {
      doc.text(`Jatuh Tempo: ${formatDateID(invoice.dueDate)}`, pageW - margin, rightY, {
        align: 'right',
      });
    }
    rightY += 4.8;
  }

  doc.text(
    `Metode: ${invoice.paymentMethod} · ${invoice.items.length} item`,
    pageW - margin,
    rightY,
    { align: 'right' }
  );
  rightY += 4.8;
  doc.text(`Status Bayar: ${invoice.paymentStatus}`, pageW - margin, rightY, { align: 'right' });

  const tableStartY = Math.max(leftY, rightY) + 5;

  // Multi-row Line Items Table (Clean product names, zero "Gabungan" strings)
  autoTable(doc, {
    startY: tableStartY,
    margin: { left: margin, right: margin },
    head: [['No', 'Tanggal', 'Produk / Deskripsi', 'Qty', 'Satuan', 'Harga Satuan', 'Subtotal']],
    body: invoice.items.map((line, idx) => {
      const cleanDesc = sanitizeInvoiceItemDescription(line.description);
      const productCell = cleanDesc
        ? `${line.productName || 'Jamur Tiram'}\n${cleanDesc}`
        : line.productName || 'Jamur Tiram';
      return [
        String(idx + 1),
        formatDateID(line.date),
        productCell,
        formatQty(line.quantity),
        resolveUnitSymbol(
          data.units || [],
          line.satuanId,
          line.unit || resolveUnitSymbol(data.units || [], 'STN-001', 'Kg')
        ),
        formatIDR(line.unitPrice),
        formatIDR(line.subtotal),
      ];
    }),
    headStyles: {
      fillColor: accentRgb,
      textColor: 255,
      fontStyle: 'bold',
    },
    styles: {
      fontSize: invTpl.pdfPaperSize === 'A5' ? 7.8 : 8.8,
      cellPadding: invTpl.pdfPaperSize === 'A5' ? 2.5 : 3.4,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: invTpl.pdfPaperSize === 'A5' ? 8 : 10 },
      1: { cellWidth: invTpl.pdfPaperSize === 'A5' ? 21 : 25 },
      3: { halign: 'right', cellWidth: invTpl.pdfPaperSize === 'A5' ? 14 : 17 },
      4: { halign: 'center', cellWidth: invTpl.pdfPaperSize === 'A5' ? 14 : 18 },
      5: { halign: 'right', cellWidth: invTpl.pdfPaperSize === 'A5' ? 24 : 29 },
      6: { halign: 'right', cellWidth: invTpl.pdfPaperSize === 'A5' ? 26 : 31 },
    },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 120;
  const paid = invoice.paidAmount;
  const balance = Math.max(0, invoice.totalAmount - paid);
  const qrisCfg = paymentQrisOverride || data.paymentQris;
  let pdfQrisPng: string | null = null;
  if (
    officialStatus !== 'LUNAS' &&
    balance > 0 &&
    qrisCfg?.isActive &&
    qrisCfg.rawQrisString
  ) {
    try {
      const dynamicStr = convertStaticToDynamicQRIS(qrisCfg.rawQrisString, balance);
      pdfQrisPng = renderQrisToPngDataUrl(dynamicStr, 260);
    } catch {
      pdfQrisPng = null;
    }
  }

  const needQrisSpace = pdfQrisPng ? 36 : 0;
  const needSignatureSpace = invTpl.showSignature ? 32 : 0;
  const neededBottom = 40 + needQrisSpace + needSignatureSpace;

  let summaryY = finalY + 7;
  if (finalY + neededBottom > pageH - 12) {
    doc.addPage();
    summaryY = 18;
  }

  const boxW = Math.min(76, contentW * 0.44);
  const boxX = pageW - margin - boxW;
  doc.setFillColor(246, 248, 247);
  doc.roundedRect(boxX, summaryY, boxW, 28, 3, 3, 'F');
  doc.setFontSize(9);
  doc.setTextColor(60, 72, 65);
  doc.text('Total Tagihan', boxX + 4, summaryY + 7.5);
  doc.text('Sudah Dibayar', boxX + 4, summaryY + 14.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...accentRgb);
  doc.text('Sisa Tagihan', boxX + 4, summaryY + 22);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(17, 28, 21);
  doc.text(formatIDR(invoice.totalAmount), boxX + boxW - 4, summaryY + 7.5, { align: 'right' });
  doc.text(formatIDR(paid), boxX + boxW - 4, summaryY + 14.5, { align: 'right' });
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...accentRgb);
  doc.text(formatIDR(balance), boxX + boxW - 4, summaryY + 22, { align: 'right' });

  // Payment Info, Notes & Terms
  let noteY = summaryY + 7;
  const maxLeftWidth = Math.max(50, boxX - margin - 6);
  const paymentText = invTpl.paymentInfoText.trim() || data.settings.bankAccount || '-';
  if (invTpl.showPaymentInfo) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(17, 28, 21);
    doc.setFontSize(8.5);
    doc.text('Informasi Pembayaran:', margin, noteY);
    noteY += 5;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(80, 96, 86);
    const payLines = doc.splitTextToSize(paymentText, maxLeftWidth);
    doc.text(payLines, margin, noteY);
    noteY += payLines.length * 4.2 + 2;
  }
  if (invoice.notes) {
    doc.setFontSize(8.2);
    const noteLines = doc.splitTextToSize(`Catatan: ${invoice.notes}`, maxLeftWidth);
    doc.text(noteLines, margin, noteY);
    noteY += noteLines.length * 4 + 2;
  }
  if (invTpl.termsAndConditions.trim()) {
    doc.setFontSize(7.8);
    doc.setTextColor(100, 115, 106);
    const tcLines = doc.splitTextToSize(
      `Syarat & Ketentuan: ${invTpl.termsAndConditions.trim()}`,
      maxLeftWidth
    );
    doc.text(tcLines, margin, noteY);
    noteY += tcLines.length * 3.8;
  }

  let afterSectionY = Math.max(summaryY + 32, noteY + 4);

  // Dynamic QRIS Card (when UNPAID & QRIS active) or Crisp LUNAS Confirmation
  if (pdfQrisPng && qrisCfg) {
    if (afterSectionY + 34 > pageH - 16) {
      doc.addPage();
      afterSectionY = 18;
    }
    const cardH = 30;
    doc.setFillColor(246, 250, 247);
    doc.setDrawColor(210, 224, 215);
    doc.roundedRect(margin, afterSectionY, contentW, cardH, 3, 3, 'FD');

    doc.setFillColor(255, 255, 255);
    doc.roundedRect(margin + 3, afterSectionY + 2.5, 25, 25, 2, 2, 'F');
    doc.addImage(pdfQrisPng, 'PNG', margin + 3.5, afterSectionY + 3, 24, 24);

    const qTextX = margin + 32;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...accentRgb);
    doc.text('PEMBAYARAN QRIS DINAMIS', qTextX, afterSectionY + 8);
    doc.setFontSize(10);
    doc.setTextColor(17, 28, 21);
    doc.text(
      `Scan QRIS · Nominal Terkunci: ${formatIDR(balance)}`,
      qTextX,
      afterSectionY + 14.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(84, 103, 91);
    doc.text(
      `Merchant: ${qrisCfg.merchantName || data.tenant.farmName} · ${qrisCfg.bankLabel || DEFAULT_QRIS_BANK_LABEL}`,
      qTextX,
      afterSectionY + 20.5
    );
    doc.text(
      'Pindai menggunakan Mobile Banking atau E-Wallet (nominal terisi otomatis).',
      qTextX,
      afterSectionY + 25.5
    );
    afterSectionY += cardH + 5;
  } else if (officialStatus === 'LUNAS') {
    doc.setFillColor(236, 253, 245);
    doc.setDrawColor(...accentRgb);
    doc.roundedRect(margin, afterSectionY, contentW, 12, 2.5, 2.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...accentRgb);
    doc.text(
      'LUNAS — PEMBAYARAN TELAH DITERIMA & TERVERIFIKASI',
      margin + contentW / 2,
      afterSectionY + 7.5,
      { align: 'center' }
    );
    afterSectionY += 16;
  }

  // Optional Signatures
  if (invTpl.showSignature) {
    const sigY = afterSectionY + 4;
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(60, 72, 65);
    doc.text(invTpl.signatureLabelLeft || 'Penerima', margin + 22, sigY, { align: 'center' });
    doc.text(invTpl.signatureLabelRight || 'Hormat Kami,', pageW - margin - 22, sigY, {
      align: 'center',
    });
    doc.setDrawColor(180, 192, 185);
    doc.line(margin + 4, sigY + 17, margin + 40, sigY + 17);
    doc.line(pageW - margin - 40, sigY + 17, pageW - margin - 4, sigY + 17);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(17, 28, 21);
    doc.text(invoice.customerName, margin + 22, sigY + 21.5, { align: 'center' });
    doc.text(docTpl.companyName || data.tenant.farmName, pageW - margin - 22, sigY + 21.5, {
      align: 'center',
    });
  }

  // Footer
  const footerLineY = pageH - 12;
  doc.setDrawColor(226, 232, 229);
  doc.line(margin, footerLineY, pageW - margin, footerLineY);
  doc.setFontSize(7.8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(110, 125, 115);
  doc.text(
    `Dicetak otomatis oleh FARMO HUB — ${data.tenant.farmName}`,
    margin,
    footerLineY + 5
  );
  doc.setTextColor(...accentRgb);
  doc.text(invTpl.footerNote || 'Terima kasih atas kepercayaan Anda.', pageW - margin, footerLineY + 5, {
    align: 'right',
  });

  const safeInv = invNum.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Invoice_${safeInv}.pdf`);
}

export async function generateConsolidatedInvoicePNG(
  invoice: ConsolidatedInvoice,
  data: WorkspaceData,
  invoiceTplOverride?: InvoiceTemplateSettings,
  docTplOverride?: DocumentTemplateSettings,
  paymentQrisOverride?: QrisPaymentConfig
): Promise<string> {
  const invTpl = mergeInvoiceTemplate(invoiceTplOverride || data.invoiceTemplate, data.settings);
  const docTpl = mergeDocumentTemplate(
    docTplOverride || data.documentTemplate,
    data.tenant,
    data.settings
  );

  const invNum = invoice.invoiceNumber;
  const periodLabel = formatInvoicePeriodLabel(invoice.dateFrom, invoice.dateTo);
  const sellerLabel = invoice.sellerNames.length > 0 ? invoice.sellerNames.join(', ') : '-';
  const paid = invoice.paidAmount;
  const balance = Math.max(0, invoice.totalAmount - paid);

  const customLogoUrl = normalizePublicImageUrl(docTpl.logoUrl);
  const logoData = invTpl.showLogo
    ? (await loadImageAsDataUrl(customLogoUrl)) ||
      (await loadImageAsDataUrl('/logo.png')) ||
      (await loadImageAsDataUrl('/assets/aistudio/FARMO_HUB_Mushroom_Agri-Tech_Logo._5b698c36.png'))
    : null;

  const customerItem = data.masterItems.find(
    (m) =>
      m.kind === 'customer' &&
      (m.id === invoice.pelangganId ||
        m.name.trim().toLowerCase() === invoice.customerName.trim().toLowerCase())
  );
  const customerPhone =
    invoice.customerPhone ||
    String(customerItem?.meta?.phone || customerItem?.meta?.whatsapp || '').trim();
  const officialStatus =
    invoice.settlementStatus ||
    (invoice.remainingAmount <= 0 && invoice.totalAmount > 0 ? 'LUNAS' : 'PIUTANG');

  const statusColor =
    officialStatus === 'LUNAS'
      ? invTpl.accentColor
      : officialStatus === 'UTANG'
        ? '#D92D20'
        : invTpl.secondaryAccentColor;
  const statusBg =
    officialStatus === 'LUNAS'
      ? '#E7F4EC'
      : officialStatus === 'UTANG'
        ? '#FEF3F2'
        : '#FEF6EB';
  const dueInfo = evaluateInvoiceDueStatus(invoice.dueDate, officialStatus);
  const dueBadgeHtml =
    invTpl.showDueDate && invTpl.showDueDateWarningBadge
      ? dueInfo.state === 'overdue'
        ? `<div style="display:inline-block;margin-top:4px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;background:#FEF3F2;color:#D92D20;border:1px solid #FECDCA;">${escapeHtml(dueInfo.label)}</div>`
        : dueInfo.state === 'due_soon'
          ? `<div style="display:inline-block;margin-top:4px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;background:#FEF6EB;color:#B76E1C;border:1px solid #F6D5A9;">${escapeHtml(dueInfo.label)}</div>`
          : ''
      : '';

  // Clean product rows (ZERO "Gabungan X Trx" badges or "Gabungan X transaksi (...)" sub-lines)
  const rowsHtml = invoice.items
    .map((line, idx) => {
      const unitSymbol = resolveUnitSymbol(
        data.units || [],
        line.satuanId,
        line.unit || resolveUnitSymbol(data.units || [], 'STN-001', 'Kg')
      );
      const cleanDesc = sanitizeInvoiceItemDescription(line.description);
      return `
        <tr style="border-top:1px solid #E2E8E5;background:${idx % 2 === 0 ? '#FFFFFF' : '#FAFDFB'};">
          <td style="padding:12px 10px;text-align:center;font-size:12.5px;font-weight:600;color:#54675B;vertical-align:top;">${idx + 1}</td>
          <td style="padding:12px 10px;font-size:12.5px;color:#3C5043;white-space:nowrap;vertical-align:top;">${escapeHtml(formatDateID(line.date))}</td>
          <td style="padding:12px 10px;vertical-align:top;">
            <div style="font-size:13.5px;font-weight:700;color:#111C15;">${escapeHtml(line.productName || 'Jamur Tiram')}</div>
            ${
              cleanDesc
                ? `<div style="font-size:11.5px;color:#5E7466;margin-top:2px;line-height:1.4;">${escapeHtml(cleanDesc)}</div>`
                : ''
            }
          </td>
          <td style="padding:12px 10px;text-align:right;font-size:13px;font-variant-numeric:tabular-nums;font-weight:600;color:#111C15;vertical-align:top;">
            ${escapeHtml(formatQty(line.quantity))}
          </td>
          <td style="padding:12px 10px;text-align:center;font-size:12.5px;color:#3C5043;vertical-align:top;">
            ${escapeHtml(unitSymbol)}
          </td>
          <td style="padding:12px 10px;text-align:right;font-size:13px;font-variant-numeric:tabular-nums;color:#111C15;vertical-align:top;">
            ${escapeHtml(formatIDR(line.unitPrice))}
          </td>
          <td style="padding:12px 10px;text-align:right;font-size:13.5px;font-variant-numeric:tabular-nums;font-weight:700;color:${invTpl.accentColor};vertical-align:top;">
            ${escapeHtml(formatIDR(line.subtotal))}
          </td>
        </tr>
      `;
    })
    .join('');

  const canvasWidth = invTpl.pngWidth || 1200;
  const baseRenderWidth = Math.round(canvasWidth / 1.35);
  const isLightHeader = invTpl.headerStyle === 'light-classic' || invTpl.headerStyle === 'minimal';
  const isMinimalHeader = invTpl.headerStyle === 'minimal';
  const paymentText = invTpl.paymentInfoText.trim() || data.settings.bankAccount || '-';

  const headerHtml = invTpl.useDocumentTemplateKop
    ? `
      <div style="background:#FFFFFF;padding:26px 36px;border-bottom:${docTpl.showDividerLine ? `${docTpl.dividerStyle === 'double' ? '3px' : '2px'} ${docTpl.dividerStyle} ${docTpl.dividerColor}` : '1px solid #E2E8E5'};display:flex;align-items:center;justify-content:space-between;gap:20px;">
        <div style="display:flex;align-items:center;gap:16px;${docTpl.logoPosition === 'right' ? 'flex-direction:row-reverse;' : ''}">
          ${
            logoData && docTpl.showLogo
              ? `<img src="${logoData}" alt="${escapeHtml(docTpl.companyName)}" style="width:${docTpl.logoSizePx}px;height:${docTpl.logoSizePx}px;object-fit:contain;border-radius:10px;flex-shrink:0;" />`
              : ''
          }
          <div>
            <div style="font-size:21px;font-weight:800;color:${docTpl.companyNameColor};line-height:1.15;">
              ${escapeHtml(docTpl.companyName || data.tenant.farmName)}
            </div>
            ${
              docTpl.tagline
                ? `<div style="font-size:12px;font-weight:600;color:#54675B;margin-top:3px;">${escapeHtml(docTpl.tagline)}</div>`
                : ''
            }
            ${
              invTpl.showAddressInHeader
                ? `<div style="font-size:11px;color:#627569;margin-top:3px;">${escapeHtml([docTpl.address, docTpl.phone, docTpl.email].filter(Boolean).join(' · '))}</div>`
                : ''
            }
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="font-size:17px;font-weight:800;letter-spacing:0.05em;color:${invTpl.accentColor};">${escapeHtml(invTpl.invoiceTitle.toUpperCase())}</div>
          <div style="font-size:13px;font-family:'JetBrains Mono',monospace;font-weight:700;color:#111C15;margin-top:4px;">${escapeHtml(invNum)}</div>
        </div>
      </div>
    `
    : `
      <div style="background:${isLightHeader ? '#FFFFFF' : invTpl.headerBgColor};color:${isLightHeader ? '#111C15' : '#FFFFFF'};padding:28px 36px;border-bottom:${isMinimalHeader ? `2px solid ${invTpl.accentColor}` : isLightHeader ? '1px solid #E2E8E5' : 'none'};display:flex;align-items:center;justify-content:space-between;gap:20px;">
        <div style="display:flex;align-items:center;gap:16px;">
          ${
            logoData
              ? `<div style="width:64px;height:64px;background:${isLightHeader ? '#F6F8F7' : '#FFFFFF'};border:${isLightHeader ? '1px solid #E2E8E5' : 'none'};border-radius:14px;padding:5px;display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                   <img src="${logoData}" alt="FARMO HUB" style="width:100%;height:100%;object-fit:contain;display:block;" />
                 </div>`
              : ''
          }
          <div>
            <div style="font-size:23px;font-weight:800;letter-spacing:-0.02em;line-height:1.1;color:${isLightHeader ? '#111C15' : '#FFFFFF'};">
              FARMO <span style="color:${invTpl.secondaryAccentColor};">HUB</span>
            </div>
            <div style="font-size:12px;font-weight:600;color:${isLightHeader ? invTpl.accentColor : invTpl.secondaryAccentColor};margin-top:4px;">
              ${escapeHtml(data.tenant.farmName)} &nbsp;|&nbsp; Manage Smarter. Grow Better.
            </div>
            ${
              invTpl.showAddressInHeader
                ? `<div style="font-size:11px;color:${isLightHeader ? '#627569' : '#B8CEC0'};margin-top:4px;">${escapeHtml(data.settings.farmAddress || data.tenant.city || '')}</div>`
                : ''
            }
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div style="font-size:19px;font-weight:800;letter-spacing:0.04em;color:${isLightHeader ? invTpl.accentColor : '#FFFFFF'};">${escapeHtml(invTpl.invoiceTitle.toUpperCase())}</div>
          <div style="font-size:13px;font-family:'JetBrains Mono',monospace;font-weight:600;color:${isLightHeader ? '#111C15' : invTpl.secondaryAccentColor};margin-top:4px;">
            ${escapeHtml(invNum)}
          </div>
        </div>
      </div>
    `;

  const watermarkHtml =
    invTpl.showWatermark && officialStatus === 'LUNAS'
      ? `<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none;z-index:2;">
           <div style="font-size:84px;font-weight:900;letter-spacing:0.22em;color:${invTpl.accentColor};border:6px solid ${invTpl.accentColor};padding:8px 34px;border-radius:18px;transform:rotate(-24deg);opacity:0.12;">LUNAS</div>
         </div>`
      : '';

  const signatureHtml = invTpl.showSignature
    ? `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:48px;margin-top:34px;padding-top:18px;border-top:1px dashed #DCE5E0;text-align:center;">
        <div>
          <div style="font-size:12px;font-weight:600;color:#54675B;">${escapeHtml(invTpl.signatureLabelLeft || 'Penerima')}</div>
          <div style="height:56px;"></div>
          <div style="border-top:1px solid #CBD5CE;padding-top:6px;font-size:12.5px;font-weight:700;color:#111C15;">( ${escapeHtml(invoice.customerName)} )</div>
        </div>
        <div>
          <div style="font-size:12px;font-weight:600;color:#54675B;">${escapeHtml(invTpl.signatureLabelRight || 'Hormat Kami,')}</div>
          <div style="height:56px;"></div>
          <div style="border-top:1px solid #CBD5CE;padding-top:6px;font-size:12.5px;font-weight:700;color:#111C15;">( ${escapeHtml(docTpl.companyName || data.tenant.farmName)} )</div>
        </div>
      </div>
    `
    : '';

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.position = 'fixed';
  host.style.left = '-12000px';
  host.style.top = '0';
  host.style.width = `${baseRenderWidth}px`;
  host.style.backgroundColor = '#FFFFFF';
  host.style.color = '#111C15';
  host.style.fontFamily = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";
  host.style.boxSizing = 'border-box';
  host.style.zIndex = '-1';

  host.innerHTML = `
    <div style="position:relative;width:${baseRenderWidth}px;background:#FFFFFF;color:#111C15;padding:0;margin:0;box-sizing:border-box;overflow:hidden;">
      ${watermarkHtml}
      ${headerHtml}

      <div style="position:relative;z-index:3;padding:30px 36px 28px 36px;">
        <div style="display:flex;justify-content:space-between;gap:24px;margin-bottom:24px;">
          <div style="flex:1;">
            <div style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#5E7466;margin-bottom:6px;">
              ${escapeHtml(invTpl.billToLabel.toUpperCase())}
            </div>
            <div style="font-size:17px;font-weight:700;color:#111C15;">
              ${escapeHtml(invoice.customerName || 'Pelanggan Umum')}
            </div>
            ${
              customerPhone
                ? `<div style="font-size:12px;color:#54675B;margin-top:3px;">Kontak: ${escapeHtml(customerPhone)}</div>`
                : ''
            }
            <div style="font-size:12px;color:#54675B;margin-top:3px;">
              Periode Invoice: <strong>${escapeHtml(periodLabel)}</strong>
            </div>
            ${
              invTpl.showSellerName
                ? `<div style="font-size:12px;color:${invTpl.accentColor};font-weight:600;margin-top:3px;">Penjual: ${escapeHtml(sellerLabel)}</div>`
                : ''
            }
          </div>

          <div style="text-align:right;">
            ${
              invTpl.showPaymentStatusBadge
                ? `<div style="display:inline-block;padding:5px 16px;border-radius:999px;font-size:12px;font-weight:800;letter-spacing:0.06em;background:${statusBg};color:${statusColor};border:2px solid ${statusColor};margin-bottom:8px;">${escapeHtml(officialStatus)}</div>`
                : ''
            }
            <div style="font-size:13px;font-weight:600;color:#111C15;">
              Terbit: ${escapeHtml(formatDateID(invoice.issueDate || invoice.dateTo))}
            </div>
            ${
              invTpl.showDueDate && invoice.dueDate
                ? `<div style="font-size:12.5px;font-weight:700;color:${dueInfo.state === 'overdue' ? '#D92D20' : dueInfo.state === 'due_soon' ? '#B76E1C' : '#111C15'};margin-top:3px;">
                     Jatuh Tempo: ${escapeHtml(formatDateID(invoice.dueDate))}
                   </div>`
                : ''
            }
            ${dueBadgeHtml}
            <div style="font-size:12px;color:#54675B;margin-top:4px;">
              Metode: ${escapeHtml(invoice.paymentMethod || '-')} &middot; ${invoice.items.length} item
            </div>
            <div style="font-size:11.5px;color:#54675B;margin-top:2px;">
              Status Bayar: <strong>${escapeHtml(invoice.paymentStatus)}</strong>
            </div>
          </div>
        </div>

        <table style="width:100%;border-collapse:collapse;border:1px solid #E2E8E5;border-radius:12px;overflow:hidden;">
          <thead>
            <tr style="background:${invTpl.accentColor};color:#FFFFFF;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;">
              <th style="padding:11px 10px;text-align:center;width:36px;">No</th>
              <th style="padding:11px 10px;text-align:left;width:96px;">Tanggal</th>
              <th style="padding:11px 10px;text-align:left;">Produk / Deskripsi</th>
              <th style="padding:11px 10px;text-align:right;width:64px;">Qty</th>
              <th style="padding:11px 10px;text-align:center;width:64px;">Satuan</th>
              <th style="padding:11px 10px;text-align:right;width:112px;">Harga</th>
              <th style="padding:11px 10px;text-align:right;width:124px;">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:24px;margin-top:24px;">
          <div style="flex:1;padding-top:4px;">
            ${
              invTpl.showPaymentInfo
                ? `<div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#5E7466;">Informasi Pembayaran</div>
                   <div style="font-size:13px;font-weight:600;color:#111C15;margin-top:5px;white-space:pre-line;">${escapeHtml(paymentText)}</div>`
                : ''
            }
            ${
              invoice.notes
                ? `<div style="font-size:12px;color:#54675B;margin-top:10px;line-height:1.5;"><strong>Catatan:</strong> ${escapeHtml(invoice.notes)}</div>`
                : ''
            }
            ${
              invTpl.termsAndConditions.trim()
                ? `<div style="font-size:11px;color:#627569;margin-top:8px;line-height:1.45;white-space:pre-line;"><strong>Syarat &amp; Ketentuan:</strong> ${escapeHtml(invTpl.termsAndConditions.trim())}</div>`
                : ''
            }
          </div>

          <div style="width:298px;background:#F4F7F5;border:1px solid #E2E8E5;border-radius:14px;padding:16px 18px;">
            <div style="display:flex;justify-content:space-between;font-size:13px;color:#54675B;margin-bottom:8px;">
              <span>Total Tagihan</span>
              <span style="font-variant-numeric:tabular-nums;font-weight:600;color:#111C15;">${escapeHtml(formatIDR(invoice.totalAmount))}</span>
            </div>
            <div style="display:flex;justify-content:space-between;font-size:13px;color:#54675B;margin-bottom:10px;">
              <span>Sudah Dibayar</span>
              <span style="font-variant-numeric:tabular-nums;font-weight:600;color:#111C15;">${escapeHtml(formatIDR(paid))}</span>
            </div>
            <div style="border-top:1px solid #DCE5DF;padding-top:10px;display:flex;justify-content:space-between;font-size:15px;font-weight:800;color:${invTpl.accentColor};">
              <span>Sisa Tagihan</span>
              <span style="font-variant-numeric:tabular-nums;">${escapeHtml(formatIDR(balance))}</span>
            </div>
          </div>
        </div>

        ${(() => {
          const qrisCfg = paymentQrisOverride || data.paymentQris;
          if (officialStatus === 'LUNAS') {
            return `
              <div style="margin-top:20px;padding:14px 18px;border-radius:14px;border:2px solid ${invTpl.accentColor};background:#ECFDF5;display:flex;align-items:center;justify-content:space-between;gap:16px;">
                <div>
                  <div style="font-size:12px;font-weight:800;letter-spacing:0.06em;color:${invTpl.accentColor};">LUNAS — PEMBAYARAN TERVERIFIKASI</div>
                  <div style="font-size:11.5px;color:#3C5043;margin-top:2px;">Seluruh tagihan pada invoice ini telah dibayarkan penuh.</div>
                </div>
                <div style="padding:6px 14px;border-radius:10px;border:2px solid ${invTpl.accentColor};font-size:14px;font-weight:900;letter-spacing:0.12em;color:${invTpl.accentColor};">LUNAS</div>
              </div>
            `;
          }
          if (balance > 0 && qrisCfg?.isActive && qrisCfg.rawQrisString) {
            try {
              const dynamicPayload = convertStaticToDynamicQRIS(qrisCfg.rawQrisString, balance);
              const qrPng = renderQrisToPngDataUrl(dynamicPayload, 260);
              if (qrPng) {
                return `
                  <div style="margin-top:20px;padding:16px 20px;border-radius:14px;border:1px solid #D7E2DC;background:#FAFDFB;display:flex;align-items:center;gap:20px;">
                    <div style="background:#FFFFFF;padding:8px;border-radius:12px;border:1px solid #E2E8E5;flex-shrink:0;">
                      <img src="${qrPng}" alt="QRIS Dinamis" style="width:128px;height:128px;display:block;" />
                    </div>
                    <div style="flex:1;min-width:0;">
                      <div style="font-size:10.5px;font-weight:800;letter-spacing:0.07em;text-transform:uppercase;color:${invTpl.accentColor};">PEMBAYARAN QRIS DINAMIS</div>
                      <div style="font-size:15px;font-weight:800;color:#111C15;margin-top:4px;font-variant-numeric:tabular-nums;">
                        Scan QRIS &middot; Nominal Terkunci: ${escapeHtml(formatIDR(balance))}
                      </div>
                      <div style="font-size:12px;color:#3C5043;margin-top:4px;">
                        Merchant: <strong>${escapeHtml(qrisCfg.merchantName || data.tenant.farmName)}</strong> &middot; ${escapeHtml(qrisCfg.bankLabel || DEFAULT_QRIS_BANK_LABEL)}
                      </div>
                      <div style="font-size:11px;color:#5E7466;margin-top:6px;line-height:1.45;">
                        Pindai QR ini melalui Mobile Banking atau E-Wallet. Nominal tagihan terkunci otomatis tanpa perlu ketik manual.
                      </div>
                    </div>
                  </div>
                `;
              }
            } catch {
              return '';
            }
          }
          return '';
        })()}

        ${signatureHtml}

        <div style="margin-top:28px;padding-top:14px;border-top:1px solid #E2E8E5;display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#6B7E72;">
          <span>Dicetak otomatis oleh FARMO HUB — ${escapeHtml(data.tenant.farmName)}</span>
          <span style="font-weight:600;color:${invTpl.accentColor};">${escapeHtml(invTpl.footerNote || 'Terima kasih atas kepercayaan Anda.')}</span>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(host);

  try {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const canvas = await html2canvas(host, {
      scale: invTpl.pngScale || 3,
      useCORS: true,
      backgroundColor: '#FFFFFF',
      logging: false,
    });

    const safeInv = invNum.replace(/[^a-zA-Z0-9_-]/g, '-');
    const safeCustomer =
      (invoice.customerName || 'Pelanggan')
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 32) || 'Pelanggan';
    const fileName = `Invoice-${safeInv}-${safeCustomer}.png`;

    const dataUrl = canvas.toDataURL('image/png', 1.0);
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return fileName;
  } finally {
    document.body.removeChild(host);
  }
}
