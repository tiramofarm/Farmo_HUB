import * as XLSX from 'xlsx';
import type {
  AttendanceLog,
  BaglogBatch,
  ClimateLog,
  ContaminationLog,
  CycleSummary,
  JournalEntry,
  ProductionLog,
  ProfitSharingSnapshot,
  Receipt,
  Transaction,
  WorkspaceData,
} from '../types';
import {
  buildGeneralJournal,
  computeDescriptiveStats,
  computeExecutiveKPIs,
  computeProfitSharing,
  evaluateClimateLog,
} from './accounting';
import { formatDateID, formatIDR, formatNumber, getTodayWIB } from './format';

export interface CycleSnapshotBundle {
  meta: {
    version: string;
    exportedAt: string;
    tenantId: string;
    farmName: string;
    cycleId: string;
    cycleName: string;
  };
  summary: CycleSummary;
  counts: {
    transactions: number;
    opex: number;
    capex: number;
    productionLogs: number;
    climateLogs: number;
    attendanceLogs: number;
    baglogBatches: number;
    contaminationLogs: number;
    receipts: number;
    profitSharingSnapshots: number;
    totalRawDocs: number;
    estimatedSavedKb: number;
  };
  transactions: Transaction[];
  journalEntries: JournalEntry[];
  opexTransactions: Transaction[];
  capexTransactions: Transaction[];
  productionLogs: ProductionLog[];
  climateLogs: ClimateLog[];
  attendanceLogs: AttendanceLog[];
  baglogBatches: BaglogBatch[];
  contaminationLogs: ContaminationLog[];
  receipts: Receipt[];
  profitSharingSnapshots: ProfitSharingSnapshot[];
  profitSharing: ReturnType<typeof computeProfitSharing>;
}

export function sanitizeCycleDocId(cycleId: string): string {
  const cleaned = String(cycleId || 'SIKLUS')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || 'cycle-archive';
}

export function collectCycleSnapshot(
  data: WorkspaceData,
  cycleId: string,
  archivedBy: string,
  purgedRawLogs = false
): CycleSnapshotBundle {
  const cycleMaster = data.masterItems.find(
    (m) => m.kind === 'cycle' && (m.code === cycleId || m.id === cycleId)
  );
  const cycleName = cycleMaster?.name || cycleId;

  const transactions = data.transactions.filter((t) => t.cycleId === cycleId);
  const opexTransactions = transactions.filter((t) => t.txCode === 'OPX');
  const capexTransactions = transactions.filter((t) => t.txCode === 'CPX');
  const productionLogs = data.productionLogs.filter((p) => p.cycleId === cycleId);
  const climateLogs = data.climateLogs.filter((c) => c.cycleId === cycleId);
  const attendanceLogs = data.attendanceLogs.filter((a) => a.cycleId === cycleId);
  const baglogBatches = (data.baglogBatches || []).filter((b) => b.cycleId === cycleId);
  const batchIds = new Set(baglogBatches.map((b) => b.id));
  const contaminationLogs = (data.contaminationLogs || []).filter((c) => batchIds.has(c.batchId));
  const cycleTxIds = new Set(transactions.map((t) => t.id));
  const cycleInvoiceIds = new Set(
    (data.invoices || [])
      .filter((inv) => inv.transactionIds.some((tid) => cycleTxIds.has(tid)))
      .map((inv) => inv.id)
  );
  const receipts = (data.receipts || []).filter((r) => cycleInvoiceIds.has(r.invoiceId));
  const profitSharingSnapshots = (data.profitSharingSnapshots || []).filter(
    (s) => s.cycleId === cycleId
  );

  const journalEntries = buildGeneralJournal(transactions, data.masterItems).entries;
  const kpis = computeExecutiveKPIs(
    transactions,
    productionLogs,
    data.masterItems,
    data.settings,
    cycleId,
    attendanceLogs,
    transactions
  );
  const profitSharing = computeProfitSharing(transactions, data.masterItems, data.settings);

  const climateEvals = climateLogs.map((c) => evaluateClimateLog(c, data.settings));
  const avgTemp = Number(computeDescriptiveStats(climateEvals.map((e) => e.avgTemp)).avg.toFixed(2)) || 0;
  const avgRh = Number(computeDescriptiveStats(climateEvals.map((e) => e.avgRh)).avg.toFixed(1)) || 0;

  const allDates = [
    ...transactions.map((t) => t.date),
    ...productionLogs.map((p) => p.date),
    ...climateLogs.map((c) => c.date),
    ...attendanceLogs.map((a) => a.date),
  ]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();

  const today = getTodayWIB();
  const dateFrom = allDates[0] || today;
  const dateTo = allDates[allDates.length - 1] || today;
  const totalWage = attendanceLogs.reduce((s, a) => s + (a.totalWage || 0), 0);

  const nowIso = new Date().toISOString();
  const summary: CycleSummary = {
    id: sanitizeCycleDocId(cycleId),
    cycleId,
    cycleName,
    archivedAt: nowIso,
    archivedBy: archivedBy || 'system',
    purgedRawLogs,
    dateFrom,
    dateTo,
    totalHarvestKg: Number(kpis.totalHarvestKg.toFixed(2)),
    totalRevenue: Math.round(kpis.totalRevenue),
    totalOpex: Math.round(kpis.totalOpex),
    totalCapex: Math.round(kpis.totalCapex),
    netProfit: Math.round(kpis.netProfit),
    avgTemp,
    avgRh,
    txCount: transactions.length,
    productionLogCount: productionLogs.length,
    climateLogCount: climateLogs.length,
    attendanceLogCount: attendanceLogs.length,
    batchCount: baglogBatches.length,
    totalWage: Math.round(totalWage),
    notes: `Arsip otomatis ${cycleName} (${transactions.length} transaksi, ${productionLogs.length} log panen, ${climateLogs.length} log iklim, ${attendanceLogs.length} absensi).`,
  };

  const totalRawDocs =
    transactions.length +
    productionLogs.length +
    climateLogs.length +
    attendanceLogs.length +
    contaminationLogs.length +
    receipts.length +
    profitSharingSnapshots.length;
  // Rough Firestore doc footprint estimate (~1.4 KB avg per indexed doc)
  const estimatedSavedKb = Math.max(0, Math.round(totalRawDocs * 1.4));

  return {
    meta: {
      version: '3.0.0',
      exportedAt: nowIso,
      tenantId: data.tenant.id,
      farmName: data.tenant.farmName,
      cycleId,
      cycleName,
    },
    summary,
    counts: {
      transactions: transactions.length,
      opex: opexTransactions.length,
      capex: capexTransactions.length,
      productionLogs: productionLogs.length,
      climateLogs: climateLogs.length,
      attendanceLogs: attendanceLogs.length,
      baglogBatches: baglogBatches.length,
      contaminationLogs: contaminationLogs.length,
      receipts: receipts.length,
      profitSharingSnapshots: profitSharingSnapshots.length,
      totalRawDocs,
      estimatedSavedKb,
    },
    transactions,
    journalEntries,
    opexTransactions,
    capexTransactions,
    productionLogs,
    climateLogs,
    attendanceLogs,
    baglogBatches,
    contaminationLogs,
    receipts,
    profitSharingSnapshots,
    profitSharing,
  };
}

export function downloadCycleSnapshotJson(bundle: CycleSnapshotBundle): string {
  const safeCode = sanitizeCycleDocId(bundle.meta.cycleId);
  const fileName = `FamoHUB_Arsip_${safeCode}_${getTodayWIB()}.json`;
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
  return fileName;
}

export function downloadCycleSnapshotExcel(bundle: CycleSnapshotBundle): string {
  const wb = XLSX.utils.book_new();
  const s = bundle.summary;

  const appendSheet = (name: string, rows: Record<string, unknown>[]) => {
    const safeRows = rows.length > 0 ? rows : [{ Info: 'Tidak ada data pada siklus ini' }];
    const ws = XLSX.utils.json_to_sheet(safeRows);
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  };

  // 1. Ringkasan Siklus
  appendSheet('Ringkasan_Siklus', [
    { Metrik: 'Nama Farm', Nilai: bundle.meta.farmName },
    { Metrik: 'Kode Siklus', Nilai: s.cycleId },
    { Metrik: 'Nama Siklus', Nilai: s.cycleName },
    { Metrik: 'Rentang Tanggal', Nilai: `${formatDateID(s.dateFrom)} s/d ${formatDateID(s.dateTo)}` },
    { Metrik: 'Total Panen (Kg)', Nilai: s.totalHarvestKg },
    { Metrik: 'Total Omzet (Rp)', Nilai: s.totalRevenue },
    { Metrik: 'Total OPEX (Rp)', Nilai: s.totalOpex },
    { Metrik: 'Total CAPEX (Rp)', Nilai: s.totalCapex },
    { Metrik: 'Laba Bersih (Rp)', Nilai: s.netProfit },
    { Metrik: 'Total Upah Pekerja (Rp)', Nilai: s.totalWage },
    { Metrik: 'Rata-rata Suhu (°C)', Nilai: s.avgTemp },
    { Metrik: 'Rata-rata Kelembapan (% RH)', Nilai: s.avgRh },
    { Metrik: 'Jumlah Transaksi', Nilai: s.txCount },
    { Metrik: 'Jumlah Log Panen', Nilai: s.productionLogCount },
    { Metrik: 'Jumlah Log Iklim', Nilai: s.climateLogCount },
    { Metrik: 'Jumlah Log Absensi', Nilai: s.attendanceLogCount },
    { Metrik: 'Jumlah Batch Baglog', Nilai: s.batchCount },
    { Metrik: 'Diekspor Pada', Nilai: bundle.meta.exportedAt },
  ]);

  // 2. Transaksi
  appendSheet(
    'Transaksi',
    bundle.transactions.map((t) => ({
      Tanggal: t.date,
      No_Transaksi: t.txNumber,
      Kode: t.txCode,
      Kategori: t.category,
      Kanal: t.salesChannel,
      Pelanggan_Vendor: t.counterparty,
      Penjual: t.sellerName || '',
      Produk: t.productName,
      Qty: t.quantity,
      Satuan: t.unit,
      Harga_Satuan: t.unitPrice,
      Total_Rp: t.total,
      Dibayar_Rp: t.paidAmount,
      Status_Bayar: t.paymentStatus,
      Metode: t.paymentMethod,
      No_Invoice: t.invoiceNumber,
      Deskripsi: t.description,
      Lampiran_URL: t.attachmentUrl || '',
      Catatan: t.notes,
    }))
  );

  // 3. Jurnal Umum
  appendSheet(
    'Jurnal_Umum',
    bundle.journalEntries.map((j) => ({
      Tanggal: j.date,
      No_Transaksi: j.txNumber,
      Kode_Tx: j.txCode,
      Kode_Akun: j.accountCode,
      Nama_Akun: j.accountName,
      Keterangan: j.description,
      Debit_Rp: j.debit,
      Kredit_Rp: j.credit,
    }))
  );

  // 4. OPEX & CAPEX
  appendSheet(
    'OPEX_CAPEX',
    [...bundle.opexTransactions, ...bundle.capexTransactions].map((t) => ({
      Jenis: t.txCode,
      Tanggal: t.date,
      No_Transaksi: t.txNumber,
      Kategori: t.category,
      Pihak: t.counterparty,
      Deskripsi: t.description,
      Total_Rp: t.total,
      Dibayar_Rp: t.paidAmount,
      Status: t.paymentStatus,
    }))
  );

  // 5. Panen Harian
  appendSheet(
    'Panen_Harian',
    bundle.productionLogs.map((p) => ({
      Tanggal: p.date,
      Siklus: p.cycleId,
      Total_Panen_Kg: p.harvestKg,
      Grade_A_Kg: p.gradeAKg ?? 0,
      Grade_B_Kg: p.gradeBKg ?? 0,
      Grade_BS_Kg: p.gradeBsKg ?? 0,
      Susut_Kg: p.shrinkageKg ?? 0,
      Catatan: p.notes,
    }))
  );

  // 6. Batch Baglog
  appendSheet(
    'Batch_Baglog',
    bundle.baglogBatches.map((b) => ({
      Kode_Batch: b.code,
      Rak: b.rackCode,
      Supplier: b.supplier,
      Jumlah_Baglog: b.baglogCount,
      Tanggal_Mulai: b.startDate,
      Estimasi_Afkir: b.estimatedAfkirDate,
      Flush: b.flushNumber,
      Terkontaminasi: b.contaminatedCount,
      Status: b.status,
      Catatan: b.notes,
    }))
  );

  // 7. Iklim Kumbung
  appendSheet(
    'Iklim_Kumbung',
    bundle.climateLogs.map((c) => ({
      Tanggal: c.date,
      Suhu_07: c.temp07,
      RH_07: c.rh07,
      Suhu_12: c.temp12,
      RH_12: c.rh12,
      Suhu_15: c.temp15,
      RH_15: c.rh15,
      Catatan: c.notes,
    }))
  );

  // 8. Absensi & Upah
  appendSheet(
    'Absensi_Upah',
    bundle.attendanceLogs.map((a) => ({
      Tanggal: a.date,
      Pekerja: a.workerName,
      Skema: a.wageScheme,
      Tarif_Rp: a.rateSnapshot,
      Hari_Kerja: a.workDays,
      Panen_Kg: a.harvestKg,
      Total_Upah_Rp: a.totalWage,
      Sudah_Bayar: a.paid ? 'Ya' : 'Belum',
      Catatan: a.notes,
    }))
  );

  // 9. Kontaminasi
  appendSheet(
    'Kontaminasi',
    bundle.contaminationLogs.map((c) => ({
      Tanggal: c.date,
      Batch: c.batchCode,
      Rak: c.rackCode,
      Penyebab: c.cause,
      Jumlah_Afkir: c.count,
      Tindakan: c.actionTaken,
      Foto_URL: c.attachmentUrl || '',
    }))
  );

  // 10. Ringkasan Bagi Hasil Investor
  appendSheet(
    'Bagi_Hasil',
    bundle.profitSharing.rows.map((inv) => ({
      Investor: inv.name,
      Modal_Disetor_Rp: inv.actualCapital,
      Porsi_Persen: Number(inv.ownershipPct.toFixed(2)),
      Estimasi_Bagi_Hasil_Rp: Math.round(inv.estimatedProfitShare),
      Laba_Bersih_Siklus: formatIDR(s.netProfit),
      Total_Panen: `${formatNumber(s.totalHarvestKg, 1)} Kg`,
    }))
  );

  // 11. Kwitansi Pembayaran
  appendSheet(
    'Kwitansi',
    bundle.receipts.map((r) => ({
      No_Kwitansi: r.receiptNumber,
      No_Invoice: r.invoiceNumber,
      Tanggal_Bayar: r.paymentDate,
      Pelanggan: r.customerName || r.pelangganId,
      Penjual: r.sellerName || r.penjualId,
      Jenis: r.paymentType,
      Metode: r.paymentMethodName || r.paymentMethodId,
      Nominal_Rp: r.amountPaid,
      Terbilang: r.amountInWords,
      Keterangan: r.description,
    }))
  );

  // 12. Snapshot Bagi Hasil Terkunci
  appendSheet(
    'Snapshot_Profit_Sharing',
    bundle.profitSharingSnapshots.map((snap) => ({
      Periode: snap.periodLabel,
      Siklus: snap.cycleId,
      Investor: snap.investorName,
      Status: snap.status,
      Total_Omzet_Rp: snap.totalRevenue,
      Potongan_OPEX_Rp: snap.opexAmount,
      Cadangan_Baglog_Rp: snap.baglogReserveAmount,
      Penyusutan_CAPEX_Rp: snap.capexDepreciationAmount,
      Zakat_Total_Rp: snap.zakatBeforeAmount + snap.zakatAfterAmount,
      Laba_Siap_Bagi_Rp: snap.netDistributable,
      Pengembalian_Pokok_Rp: snap.principalReturnAmount,
      Total_Bersih_Diterima_Rp: snap.netPayableToInvestor,
      No_PMD: snap.pmdTxNumber || '',
    }))
  );

  const safeCode = sanitizeCycleDocId(bundle.meta.cycleId);
  const fileName = `FamoHUB_Arsip_${safeCode}_${getTodayWIB()}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
