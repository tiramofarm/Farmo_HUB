import type { Receipt } from '../types';
import { formatDateID, formatIDR } from './format';
import { applyRounding, getActiveNumberFormat } from './numberFormatHelper';

const SATUAN = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function terbilangInteger(n: number): string {
  const num = Math.floor(Math.abs(n));
  if (num === 0) return '';
  if (num < 12) return SATUAN[num];
  if (num < 20) return `${SATUAN[num - 10]} Belas`;
  if (num < 100) {
    const tens = Math.floor(num / 10);
    const rem = num % 10;
    return `${SATUAN[tens]} Puluh${rem > 0 ? ` ${terbilangInteger(rem)}` : ''}`;
  }
  if (num < 200) {
    const rem = num - 100;
    return `Seratus${rem > 0 ? ` ${terbilangInteger(rem)}` : ''}`;
  }
  if (num < 1000) {
    const hundreds = Math.floor(num / 100);
    const rem = num % 100;
    return `${SATUAN[hundreds]} Ratus${rem > 0 ? ` ${terbilangInteger(rem)}` : ''}`;
  }
  if (num < 2000) {
    const rem = num - 1000;
    return `Seribu${rem > 0 ? ` ${terbilangInteger(rem)}` : ''}`;
  }
  if (num < 1_000_000) {
    const thousands = Math.floor(num / 1000);
    const rem = num % 1000;
    return `${terbilangInteger(thousands)} Ribu${rem > 0 ? ` ${terbilangInteger(rem)}` : ''}`;
  }
  if (num < 1_000_000_000) {
    const millions = Math.floor(num / 1_000_000);
    const rem = num % 1_000_000;
    return `${terbilangInteger(millions)} Juta${rem > 0 ? ` ${terbilangInteger(rem)}` : ''}`;
  }
  if (num < 1_000_000_000_000) {
    const billions = Math.floor(num / 1_000_000_000);
    const rem = num % 1_000_000_000;
    return `${terbilangInteger(billions)} Miliar${rem > 0 ? ` ${terbilangInteger(rem)}` : ''}`;
  }
  const trillions = Math.floor(num / 1_000_000_000_000);
  const rem = num % 1_000_000_000_000;
  return `${terbilangInteger(trillions)} Triliun${rem > 0 ? ` ${terbilangInteger(rem)}` : ''}`;
}

const DIGIT_WORDS = [
  'Nol',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
];

/**
 * Konversi nominal angka menjadi kalimat terbilang Rupiah Bahasa Indonesia baku.
 * Contoh: 2100000 -> "Dua Juta Seratus Ribu Rupiah"
 * Jika presisi desimal mata uang > 0 dan terdapat pecahan: 21500.75 -> "Dua Puluh Satu Ribu Lima Ratus Koma Tujuh Lima Rupiah"
 */
export function toTerbilangRupiah(amount: number): string {
  if (!Number.isFinite(amount)) return 'Nol Rupiah';
  const cfg = getActiveNumberFormat();
  const rounded = applyRounding(amount, cfg.currencyDecimals, cfg.roundingMode);
  if (rounded === 0) return 'Nol Rupiah';
  const prefix = rounded < 0 ? 'Minus ' : '';
  const abs = Math.abs(rounded);
  const intPart = Math.floor(abs + 1e-9);
  const words = intPart === 0 ? 'Nol' : terbilangInteger(intPart).replace(/\s+/g, ' ').trim();

  if (cfg.currencyDecimals > 0) {
    const fixedStr = abs.toFixed(cfg.currencyDecimals);
    const fracStr = fixedStr.split('.')[1] || '';
    const trimmedFrac = fracStr.replace(/0+$/, '');
    if (trimmedFrac.length > 0) {
      const fracWords = trimmedFrac
        .split('')
        .map((ch) => DIGIT_WORDS[Number(ch)] || '')
        .filter(Boolean)
        .join(' ');
      return `${prefix}${words} Koma ${fracWords} Rupiah`;
    }
  }

  return `${prefix}${words || 'Nol'} Rupiah`;
}

const ROMAN_MONTHS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function getRomanMonth(monthOneBased: number): string {
  const idx = Math.max(1, Math.min(12, Math.floor(monthOneBased))) - 1;
  return ROMAN_MONTHS[idx] || 'I';
}

export function extractFarmInitials(farmName: string): string {
  const cleaned = String(farmName || '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim();
  if (!cleaned) return 'TF';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] || 'F'}${parts[1][0] || 'H'}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase() || 'TF';
}

/**
 * Auto-generate nomor Kwitansi dengan logika gap-filling per periode YYYY-MM.
 * Format: 001/KWT/TF/XII/2026
 * Jika nomor 002 dihapus, penerbitan kwitansi berikutnya di bulan yang sama otomatis memakai 002.
 */
export function generateNextReceiptNumber(
  existingReceipts: Receipt[],
  paymentDateIso: string,
  farmName = 'Tiramo Farm'
): { receiptNumber: string; sequenceNumber: number; periodKey: string } {
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(paymentDateIso)
    ? paymentDateIso
    : new Date().toISOString().slice(0, 10);
  const periodKey = validDate.slice(0, 7);
  const [yearStr, monthStr] = periodKey.split('-');
  const romanMonth = getRomanMonth(Number(monthStr) || 1);
  const initials = extractFarmInitials(farmName);

  const usedSeq = new Set<number>();
  for (const r of existingReceipts || []) {
    const rPeriod = r.periodKey || (r.paymentDate ? r.paymentDate.slice(0, 7) : '');
    if (rPeriod !== periodKey) continue;
    if (typeof r.sequenceNumber === 'number' && r.sequenceNumber >= 1) {
      usedSeq.add(Math.floor(r.sequenceNumber));
    } else if (typeof r.receiptNumber === 'string') {
      const m = r.receiptNumber.match(/^(\d{1,6})\//);
      if (m) {
        const parsed = Number(m[1]);
        if (parsed >= 1) usedSeq.add(parsed);
      }
    }
  }

  let seq = 1;
  while (usedSeq.has(seq)) {
    seq += 1;
  }

  const padded = String(seq).padStart(3, '0');
  return {
    receiptNumber: `${padded}/KWT/${initials}/${romanMonth}/${yearStr}`,
    sequenceNumber: seq,
    periodKey,
  };
}

export function buildReceiptWaMessage(params: {
  farmName: string;
  receipt: Receipt;
  customerName: string;
  paymentMethodName: string;
  remainingAfterReceipt: number;
}): string {
  const { farmName, receipt, customerName, paymentMethodName, remainingAfterReceipt } = params;
  const typeLabel =
    receipt.paymentType === 'PELUNASAN'
      ? 'Pelunasan'
      : receipt.paymentType === 'DP'
        ? 'Uang Muka (DP)'
        : 'Pembayaran Sebagian';

  const lines = [
    `*KWITANSI PEMBAYARAN RESMI — ${farmName.toUpperCase()}*`,
    `No. Kwitansi: *${receipt.receiptNumber}*`,
    `Ref. Invoice: *${receipt.invoiceNumber || '-'}*`,
    `Tanggal Bayar: ${formatDateID(receipt.paymentDate)}`,
    ``,
    `Telah terima dari: *${customerName}*`,
    `Jenis Pembayaran: ${typeLabel} (${paymentMethodName || 'Cash'})`,
    `Nominal Diterima: *${formatIDR(receipt.amountPaid)}*`,
    `Terbilang: _"${receipt.amountInWords || toTerbilangRupiah(receipt.amountPaid)}"_`,
    `Keterangan: ${receipt.description || '-'}`,
  ];

  if (remainingAfterReceipt > 0) {
    lines.push(``);
    lines.push(`Sisa Tagihan Invoice: *${formatIDR(remainingAfterReceipt)}*`);
  } else {
    lines.push(``);
    lines.push(`Status Invoice: *LUNAS* ✅`);
  }

  lines.push(``);
  lines.push(`Terima kasih atas kepercayaan & kerja samanya. 🙏`);
  return lines.join('\n');
}
