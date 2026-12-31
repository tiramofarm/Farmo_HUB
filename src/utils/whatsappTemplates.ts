import type { TenantSettings, WaTemplatesConfig } from '../types';
import { formatIDR, formatNumber, formatPercent, formatQty } from './format';

export const DEFAULT_WA_TEMPLATES: Required<WaTemplatesConfig> = {
  invoiceReminder: `Halo Bapak/Ibu *{{nama_pelanggan}}*,
Berikut informasi tagihan resmi dari *{{nama_farm}}*:

• No. Invoice: *{{no_invoice}}*
• Periode / Tanggal: {{periode}}
• Jatuh Tempo: *{{jatuh_tempo}}*
• Rincian Singkat: {{rincian}}
• Total Tagihan: *{{total_tagihan}}*
• Sudah Dibayar: {{sudah_dibayar}}
• Sisa Belum Dibayar: *{{sisa_tagihan}}*
• Status: *{{status}}*

Pembayaran dapat ditransfer ke:
{{rekening}}

Terima kasih atas kepercayaan Anda bermitra bersama *{{nama_farm}}*.`,

  workerPayroll: `Halo *{{nama_pekerja}}*,
Berikut rincian Slip Upah dari *{{nama_farm}}*:

• Periode: {{periode}}
• Skema / Tarif: {{tarif}}
• Total Hari Kerja: {{hari_kerja}} hari
• Total KG Panen: {{kg_panen}} Kg
• Total Upah: *{{total_upah}}*
• Sudah Dibayar: {{sudah_dibayar}}
• Sisa Belum Dibayar: *{{sisa_tagihan}}*
• Status Pembayaran: *{{status}}*

Terima kasih atas kerja keras dan dedikasinya di kumbung.`,

  investorSummary: `Laporan Ringkas *{{nama_farm}}*
Periode: *{{periode}}*

• Total Panen: *{{total_panen}} Kg*
• Rata-rata Suhu & RH: {{rata_suhu}}°C · {{rata_rh}}%
• Total Omzet Penjualan: *{{total_omzet}}*
• Estimasi Laba Bersih: *{{laba_bersih}}*
• Status Kumbung: {{status_kumbung}}

Catatan: {{catatan}}
_Laporan dihasilkan langsung dari FARMO HUB._`,
};

export function normalizeWaPhone(raw?: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function buildWaMeUrl(phone: string | undefined, message: string): string {
  const normalized = normalizeWaPhone(phone);
  const encoded = encodeURIComponent(message);
  return normalized ? `https://wa.me/${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function renderWaTemplate(template: string, variables: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(variables)) {
    out = out.split(`{{${key}}}`).join(value);
  }
  return out.trim();
}

export function getActiveWaTemplates(settings?: TenantSettings): Required<WaTemplatesConfig> {
  return {
    invoiceReminder:
      settings?.waTemplates?.invoiceReminder?.trim() || DEFAULT_WA_TEMPLATES.invoiceReminder,
    workerPayroll:
      settings?.waTemplates?.workerPayroll?.trim() || DEFAULT_WA_TEMPLATES.workerPayroll,
    investorSummary:
      settings?.waTemplates?.investorSummary?.trim() || DEFAULT_WA_TEMPLATES.investorSummary,
  };
}

export function buildInvoiceReminderMessage(params: {
  settings?: TenantSettings;
  farmName: string;
  customerName: string;
  invoiceNumber: string;
  period: string;
  dueDateLabel?: string;
  itemsSummary: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  statusLabel: string;
}): string {
  const tpl = getActiveWaTemplates(params.settings).invoiceReminder;
  const dueText = params.dueDateLabel || '-';
  let rendered = renderWaTemplate(tpl, {
    nama_farm: params.farmName || 'FARMO HUB',
    nama_pelanggan: params.customerName || 'Pelanggan',
    no_invoice: params.invoiceNumber || '-',
    periode: params.period || '-',
    jatuh_tempo: dueText,
    rincian: params.itemsSummary || '-',
    total_tagihan: formatIDR(params.totalAmount),
    sudah_dibayar: formatIDR(params.paidAmount),
    sisa_tagihan: formatIDR(params.remainingAmount),
    status: params.statusLabel || 'PIUTANG',
    rekening: params.settings?.bankAccount || 'Hubungi admin untuk info rekening',
  });
  // If user customized template without {{jatuh_tempo}}, still append due date cleanly when provided
  if (params.dueDateLabel && !tpl.includes('{{jatuh_tempo}}')) {
    rendered = `${rendered}\n• Jatuh Tempo: *${params.dueDateLabel}*`;
  }
  return rendered;
}

export function buildWorkerPayrollMessage(params: {
  settings?: TenantSettings;
  farmName: string;
  workerName: string;
  period: string;
  rateLabel: string;
  workDays: number;
  harvestKg: number;
  totalWage: number;
  paidAmount: number;
  remainingAmount: number;
  statusLabel: 'LUNAS' | 'SEBAGIAN' | 'BELUM';
}): string {
  const tpl = getActiveWaTemplates(params.settings).workerPayroll;
  return renderWaTemplate(tpl, {
    nama_farm: params.farmName || 'FARMO HUB',
    nama_pekerja: params.workerName || 'Pekerja',
    periode: params.period || '-',
    tarif: params.rateLabel || '-',
    hari_kerja: formatNumber(params.workDays, 0),
    kg_panen: formatQty(params.harvestKg),
    total_upah: formatIDR(params.totalWage),
    sudah_dibayar: formatIDR(params.paidAmount),
    sisa_tagihan: formatIDR(params.remainingAmount),
    status: params.statusLabel,
  });
}

export function buildInvestorSummaryMessage(params: {
  settings?: TenantSettings;
  farmName: string;
  period: string;
  totalHarvestKg: number;
  avgTemp: number;
  avgRh: number;
  totalRevenue: number;
  netProfit: number;
  kumbungStatus: string;
  notes?: string;
}): string {
  const tpl = getActiveWaTemplates(params.settings).investorSummary;
  return renderWaTemplate(tpl, {
    nama_farm: params.farmName || 'FARMO HUB',
    periode: params.period || 'Periode Berjalan',
    total_panen: formatQty(params.totalHarvestKg),
    rata_suhu: formatNumber(params.avgTemp, 1),
    rata_rh: formatNumber(params.avgRh, 0),
    total_omzet: formatIDR(params.totalRevenue),
    laba_bersih: formatIDR(params.netProfit),
    status_kumbung: params.kumbungStatus || 'Stabil',
    catatan: params.notes || 'Operasional budidaya & penjualan berjalan lancar.',
  });
}

export function buildPricingQuoteMessage(params: {
  farmName: string;
  channelName: string;
  qtyKg: number;
  normalPrice: number;
  discountPct: number;
  netPricePerKg: number;
  totalOrder: number;
  bankAccount?: string;
}): string {
  const lines = [
    `Halo Bapak/Ibu, berikut penawaran harga jamur tiram segar dari *${params.farmName || 'FARMO HUB'}*:`,
    '',
    `• Kategori / Kanal: *${params.channelName}*`,
    `• Kuantitas Pesanan: *${formatQty(params.qtyKg)} Kg*`,
    `• Harga Normal: ${formatIDR(params.normalPrice)} / Kg`,
  ];
  if (params.discountPct > 0) {
    lines.push(`• Diskon Partai Besar: *${formatPercent(params.discountPct)}*`);
  }
  lines.push(
    `• Harga Bersih: *${formatIDR(params.netPricePerKg)} / Kg*`,
    `• Estimasi Total: *${formatIDR(params.totalOrder)}*`
  );
  if (params.bankAccount) {
    lines.push('', `Info Rekening: ${params.bankAccount}`);
  }
  lines.push('', 'Silakan balas pesan ini untuk konfirmasi jadwal pengiriman. Terima kasih!');
  return lines.join('\n');
}
