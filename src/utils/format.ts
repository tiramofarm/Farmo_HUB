import {
  applyRounding,
  formatCurrency,
  formatPercent,
  formatQty,
  getActiveNumberFormat,
  getDecimalPlaceholder,
  getInputStep,
  parseLocalizedDecimal,
  preserveNumericPrecision,
} from './numberFormatHelper';

export {
  applyRounding,
  formatCurrency,
  formatPercent,
  formatQty,
  getActiveNumberFormat,
  getDecimalPlaceholder,
  getInputStep,
  parseLocalizedDecimal,
  preserveNumericPrecision,
};

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function formatIDR(amount: number): string {
  return formatCurrency(amount);
}

export function formatCompactIDR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  const cfg = getActiveNumberFormat();
  const compactDec = Math.max(1, Math.min(2, cfg.currencyDecimals || 1));
  if (abs >= 1_000_000_000) {
    const val = applyRounding(abs / 1_000_000_000, compactDec, cfg.roundingMode);
    return `${sign}Rp ${val.toLocaleString('id-ID', { minimumFractionDigits: compactDec, maximumFractionDigits: compactDec })} M`;
  }
  if (abs >= 1_000_000) {
    const val = applyRounding(abs / 1_000_000, compactDec, cfg.roundingMode);
    return `${sign}Rp ${val.toLocaleString('id-ID', { minimumFractionDigits: compactDec, maximumFractionDigits: compactDec })} Jt`;
  }
  if (abs >= 1_000) {
    const rbDec = cfg.currencyDecimals > 0 ? Math.min(2, cfg.currencyDecimals) : 0;
    const val = applyRounding(abs / 1_000, rbDec, cfg.roundingMode);
    return `${sign}Rp ${val.toLocaleString('id-ID', { minimumFractionDigits: rbDec, maximumFractionDigits: rbDec })} Rb`;
  }
  return formatCurrency(safe);
}

export function formatNumber(val: number, decimals?: number): string {
  if (!Number.isFinite(val)) return '0';
  const cfg = getActiveNumberFormat();
  const targetDecimals = decimals !== undefined ? decimals : cfg.quantityDecimals;
  const rounded = applyRounding(val, targetDecimals, cfg.roundingMode);
  return rounded.toLocaleString('id-ID', {
    minimumFractionDigits: targetDecimals,
    maximumFractionDigits: targetDecimals,
  });
}

export function formatInteger(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const cfg = getActiveNumberFormat();
  return applyRounding(val, 0, cfg.roundingMode).toLocaleString('id-ID');
}

export function getTodayWIB(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(new Date());
}

export function formatDateID(isoDate: string): string {
  if (!isoDate) return '-';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const monthIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${parts[2]} ${months[monthIdx]} ${parts[0]}`;
}

export function generateInvoiceNumber(seq: number, dateStr: string, prefix = 'TF'): string {
  const padded = String(seq).padStart(3, '0');
  const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  const monthRoman = ROMAN_MONTHS[d.getMonth()] || 'I';
  const year = d.getFullYear();
  return `${padded}/INV/${prefix}/${monthRoman}/${year}`;
}

export function generateTxNumber(txCode: string, seq: number, dateStr: string): string {
  const yyyymm = (dateStr || getTodayWIB()).slice(0, 7).replace('-', '');
  return `${txCode}-${yyyymm}-${String(seq).padStart(3, '0')}`;
}

export function slugifyFarmName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 48);
  return base || `farm-${Date.now().toString(36)}`;
}

export function normalizeWaNumber(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('8')) return `62${digits}`;
  return digits;
}

export function buildRegistrationWaLink(
  adminWa: string,
  reg: {
    farmName: string;
    ownerName: string;
    email: string;
    city: string;
    baglogCapacity: number;
    createdAt: string;
  }
): string {
  const phone = normalizeWaNumber(adminWa || '6281234567890');
  const message = [
    'Halo Admin FamoHUB (FARMO HUB),',
    'Saya baru saja mendaftar sebagai Petani Mitra:',
    '',
    `• Nama Farm: ${reg.farmName}`,
    `• Nama Pemilik: ${reg.ownerName}`,
    `• Email Google: ${reg.email}`,
    `• Kota / Lokasi: ${reg.city}`,
    `• Kapasitas Baglog: ${formatInteger(reg.baglogCapacity)} baglog`,
    `• Tanggal Daftar: ${formatDateID(reg.createdAt.slice(0, 10))}`,
    '',
    'Mohon konfirmasi aktivasi workspace saya. Terima kasih!',
  ].join('\n');
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}

export function buildActivationWaLink(
  partnerWa: string,
  info: {
    ownerName: string;
    farmName: string;
    tenantId: string;
  }
): string {
  const phone = normalizeWaNumber(partnerWa);
  const message = [
    `Halo Bapak/Ibu ${info.ownerName},`,
    '',
    `Selamat! Pendaftaran workspace FamoHUB untuk *${info.farmName}* telah DISETUJUI dan AKTIF.`,
    `• ID Workspace: ${info.tenantId}`,
    `• Peran Akun: Management (Owner/Admin)`,
    '',
    'Silakan login kembali ke aplikasi FamoHUB menggunakan akun Google Anda untuk mulai mengelola kumbung.',
    'Manage Smarter. Grow Better.',
  ].join('\n');
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
