import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import jsQR from 'jsqr';
import { QRCodeCanvas } from 'qrcode.react';
import type { QrisPaymentConfig } from '../types';
import { formatDateID, formatIDR, normalizeWaNumber } from './format';

export const DEFAULT_QRIS_BANK_LABEL = "Bank Mandiri (Livin' Merchant)";

/**
 * Menghitung checksum CRC-16/CCITT-FALSE (polynomial 0x1021, init 0xFFFF)
 * sesuai standar EMVCo / ASPI QRIS Indonesia.
 */
export function calculateCRC16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export interface EmvTlvTag {
  id: string;
  length: number;
  value: string;
}

/**
 * Parse top-level EMVCo Tag-Length-Value (TLV) segments safely.
 */
export function parseEmvTlv(payload: string): EmvTlvTag[] {
  const clean = payload.trim();
  const tags: EmvTlvTag[] = [];
  let cursor = 0;

  while (cursor + 4 <= clean.length) {
    const id = clean.slice(cursor, cursor + 2);
    const lenStr = clean.slice(cursor + 2, cursor + 4);
    if (!/^\d{2}$/.test(lenStr)) break;
    const length = parseInt(lenStr, 10);
    const valueStart = cursor + 4;
    const valueEnd = valueStart + length;
    if (valueEnd > clean.length) break;
    tags.push({
      id,
      length,
      value: clean.slice(valueStart, valueEnd),
    });
    cursor = valueEnd;
    if (id === '63') break;
  }

  return tags;
}

export interface QrisValidationResult {
  valid: boolean;
  reason?: string;
  merchantName: string;
  merchantCity: string;
  isDynamic: boolean;
}

/**
 * Memvalidasi raw string EMVCo QRIS Indonesia (wajib diawali `000201` dan memuat `5802ID`)
 * serta mengekstrak nama merchant (Tag 59) dan kota merchant (Tag 60).
 */
export function validateQrisPayload(rawPayload: string): QrisValidationResult {
  const clean = (rawPayload || '').trim();
  if (!clean || clean.length < 30) {
    return {
      valid: false,
      reason: 'String QRIS terlalu pendek atau kosong.',
      merchantName: '',
      merchantCity: '',
      isDynamic: false,
    };
  }
  if (/^data:/i.test(clean)) {
    return {
      valid: false,
      reason: 'Format gambar base64 tidak diizinkan. Gunakan string teks EMVCo QRIS.',
      merchantName: '',
      merchantCity: '',
      isDynamic: false,
    };
  }
  if (!clean.startsWith('000201')) {
    return {
      valid: false,
      reason: 'Format QRIS tidak sah (harus diawali header EMVCo "000201").',
      merchantName: '',
      merchantCity: '',
      isDynamic: false,
    };
  }
  if (!clean.includes('5802ID')) {
    return {
      valid: false,
      reason: 'Kode negara QRIS Indonesia ("5802ID") tidak ditemukan.',
      merchantName: '',
      merchantCity: '',
      isDynamic: false,
    };
  }

  const tags = parseEmvTlv(clean);
  const tag01 = tags.find((t) => t.id === '01');
  const tag59 = tags.find((t) => t.id === '59');
  const tag60 = tags.find((t) => t.id === '60');

  return {
    valid: true,
    merchantName: (tag59?.value || '').trim(),
    merchantCity: (tag60?.value || '').trim(),
    isDynamic: tag01?.value === '12',
  };
}

/**
 * Mengonversi payload QRIS Statis menjadi QRIS Dinamis dengan nominal terkunci.
 */
export function convertStaticToDynamicQRIS(staticPayload: string, amount: number): string {
  const cleanPayload = staticPayload.trim();
  if (!cleanPayload || cleanPayload.length < 20) {
    throw new Error('Payload QRIS tidak valid.');
  }

  const roundedAmount = Math.round(Number(amount) || 0);
  if (roundedAmount <= 0) {
    throw new Error('Nominal QRIS dinamis harus lebih besar dari Rp 0.');
  }

  // Buang tag CRC lama (6304XXXX) di bagian akhir
  const crcIndex = cleanPayload.lastIndexOf('6304');
  const withoutCrc = crcIndex !== -1 ? cleanPayload.slice(0, crcIndex) : cleanPayload;

  // Prefer TLV-aware rebuild so Tag 54 removal never accidentally touches merchant account IDs
  const parsedTags = parseEmvTlv(withoutCrc);
  const hasCountryTag = parsedTags.some((t) => t.id === '58' && t.value === 'ID');
  const amountStr = String(roundedAmount);
  const tag54 = `54${String(amountStr.length).padStart(2, '0')}${amountStr}`;

  if (parsedTags.length >= 4 && hasCountryTag) {
    const rebuilt: string[] = [];
    for (const tag of parsedTags) {
      if (tag.id === '63' || tag.id === '54') continue;
      if (tag.id === '01') {
        rebuilt.push('010212');
        continue;
      }
      if (tag.id === '58') {
        rebuilt.push(tag54);
      }
      rebuilt.push(`${tag.id}${String(tag.value.length).padStart(2, '0')}${tag.value}`);
    }
    const payloadWithoutCRC = `${rebuilt.join('')}6304`;
    const crc = calculateCRC16(payloadWithoutCRC);
    return `${payloadWithoutCRC}${crc}`;
  }

  // Fallback string-based conversion per EMVCo spec
  let base = withoutCrc.replace('010211', '010212');
  const countryIdx = base.indexOf('5802ID');
  if (countryIdx === -1) {
    throw new Error('Format QRIS Indonesia (5802ID) tidak ditemukan.');
  }

  const beforeCountry = base.slice(0, countryIdx).replace(/54\d{2}\d+/, '');
  const afterCountry = base.slice(countryIdx);

  const payloadWithoutCRC = `${beforeCountry}${tag54}${afterCountry}6304`;
  const crc = calculateCRC16(payloadWithoutCRC);

  return `${payloadWithoutCRC}${crc}`;
}

function tryDecodeCanvasWithJsQr(canvas: HTMLCanvasElement): string | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const result = jsQR(imgData.data, imgData.width, imgData.height, {
    inversionAttempts: 'attemptBoth',
  });
  return result?.data?.trim() || null;
}

function loadFileToImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('File gambar tidak dapat dibaca oleh browser.'));
    };
    img.src = objectUrl;
  });
}

export interface DecodedQrisImageResult {
  rawQrisString: string;
  merchantName: string;
  merchantCity: string;
}

/**
 * Membaca dan mengekstrak raw string EMVCo dari gambar QRIS Statis (PNG/JPG/WebP)
 * 100% di sisi browser menggunakan HTML5 Canvas + jsQR (tanpa upload gambar ke server/Storage).
 */
export async function decodeQrisFromImageFile(file: File): Promise<DecodedQrisImageResult> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Pilih file gambar QRIS yang valid (PNG, JPG, atau WebP).');
  }

  const img = await loadFileToImage(file);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (!naturalW || !naturalH) {
    throw new Error('Dimensi gambar QRIS tidak valid.');
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Browser tidak mendukung Canvas 2D untuk memindai QRIS.');
  }

  // Pass 1: Multiple scales (helps decode high-res Livin' Merchant posters & screenshots)
  const targetWidths = Array.from(
    new Set(
      [
        Math.min(naturalW, 1400),
        Math.min(naturalW, 900),
        Math.min(naturalW, 600),
        naturalW,
      ].filter((w) => w >= 120)
    )
  );

  let decodedText: string | null = null;

  for (const targetW of targetWidths) {
    const scale = targetW / naturalW;
    canvas.width = Math.max(120, Math.round(naturalW * scale));
    canvas.height = Math.max(120, Math.round(naturalH * scale));
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    decodedText = tryDecodeCanvasWithJsQr(canvas);
    if (decodedText) break;
  }

  // Pass 2: Center crop (Livin' Merchant posters often place the QR box in the middle)
  if (!decodedText) {
    const cropBox = Math.round(Math.min(naturalW, naturalH) * 0.85);
    const sx = Math.max(0, Math.round((naturalW - cropBox) / 2));
    const sy = Math.max(0, Math.round((naturalH - cropBox) / 2));
    canvas.width = Math.min(900, cropBox);
    canvas.height = Math.min(900, cropBox);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, sx, sy, cropBox, cropBox, 0, 0, canvas.width, canvas.height);
    decodedText = tryDecodeCanvasWithJsQr(canvas);
  }

  // Pass 3: High-contrast grayscale threshold on scaled full image
  if (!decodedText) {
    const scale = Math.min(1, 1000 / Math.max(naturalW, naturalH));
    canvas.width = Math.max(120, Math.round(naturalW * scale));
    canvas.height = Math.max(120, Math.round(naturalH * scale));
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const bw = gray > 155 ? 255 : 0;
      d[i] = bw;
      d[i + 1] = bw;
      d[i + 2] = bw;
    }
    ctx.putImageData(imgData, 0, 0);
    decodedText = tryDecodeCanvasWithJsQr(canvas);
  }

  if (!decodedText) {
    throw new Error(
      'QR Code tidak terdeteksi dari gambar. Pastikan gambar QRIS tajam/tidak terpotong, atau gunakan opsi tempel teks string manual.'
    );
  }

  const check = validateQrisPayload(decodedText);
  if (!check.valid) {
    throw new Error(check.reason || 'QR Code bukan format QRIS Indonesia yang sah.');
  }

  return {
    rawQrisString: decodedText,
    merchantName: check.merchantName,
    merchantCity: check.merchantCity,
  };
}

/**
 * Merender payload QRIS Dinamis menjadi PNG Data URL secara client-side menggunakan `qrcode.react`
 * untuk kebutuhan ekspor PDF (jsPDF) dan PNG (html2canvas). Tidak pernah disimpan ke Firestore.
 */
export function renderQrisToPngDataUrl(payload: string, sizePx = 280): string | null {
  if (typeof document === 'undefined' || !payload.trim()) return null;
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-9999px';
  host.style.top = '0';
  host.style.pointerEvents = 'none';
  document.body.appendChild(host);

  const root = createRoot(host);
  try {
    flushSync(() => {
      root.render(
        createElement(QRCodeCanvas, {
          value: payload,
          size: sizePx,
          level: 'M',
          includeMargin: true,
          bgColor: '#FFFFFF',
          fgColor: '#111C15',
        })
      );
    });
    const canvas = host.querySelector('canvas');
    return canvas ? canvas.toDataURL('image/png') : null;
  } catch {
    return null;
  } finally {
    root.unmount();
    host.remove();
  }
}

export function sanitizeQrisConfig(
  raw?: Partial<QrisPaymentConfig> | Record<string, unknown> | null,
  fallbackMerchant = '',
  fallbackWa = ''
): QrisPaymentConfig {
  const rawStr = typeof raw?.rawQrisString === 'string' ? raw.rawQrisString.trim() : '';
  const safeRaw = /^data:/i.test(rawStr) ? '' : rawStr.slice(0, 1500);
  const parsed = safeRaw ? validateQrisPayload(safeRaw) : null;
  const merchantName =
    typeof raw?.merchantName === 'string' && raw.merchantName.trim()
      ? raw.merchantName.trim().slice(0, 120)
      : parsed?.merchantName || fallbackMerchant || '';
  const merchantCity =
    typeof raw?.merchantCity === 'string' && raw.merchantCity.trim()
      ? raw.merchantCity.trim().slice(0, 80)
      : parsed?.merchantCity || '';
  const waRaw = typeof raw?.whatsappNumber === 'string' ? raw.whatsappNumber : fallbackWa;
  const whatsappNumber = waRaw ? normalizeWaNumber(waRaw).slice(0, 25) : '';
  const bankLabel =
    typeof raw?.bankLabel === 'string' && raw.bankLabel.trim()
      ? raw.bankLabel.trim().slice(0, 80)
      : DEFAULT_QRIS_BANK_LABEL;

  return {
    rawQrisString: safeRaw,
    merchantName,
    merchantCity,
    whatsappNumber,
    bankLabel,
    isActive: Boolean(raw?.isActive && safeRaw),
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw?.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

/**
 * Mengekstrak nominal angka Rupiah dari label harga paket (misal "Rp 99.000/bln" -> 99000).
 */
export function parsePriceLabelToAmount(priceLabel: string): number {
  const clean = (priceLabel || '').trim().toLowerCase();
  if (!clean || clean.includes('gratis') || clean.includes('free')) return 0;
  const match = clean.match(/(\d[\d.,]*)/);
  if (!match) return 0;
  const digits = match[1].replace(/[.,]/g, '');
  const parsed = parseInt(digits, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Tautan WhatsApp konfirmasi pembayaran QRIS untuk Invoice Penjualan (Alur 1: Workspace Kumbung).
 */
export function buildInvoiceQrisWaLink(params: {
  whatsappNumber: string;
  invoiceNumber: string;
  customerName: string;
  remainingAmount: number;
  date: string;
  farmName?: string;
}): string {
  const digits = normalizeWaNumber(params.whatsappNumber || '');
  const lines = [
    `Halo Admin${params.farmName ? ` ${params.farmName}` : ''}, saya sudah melakukan pembayaran Invoice via *QRIS*:`,
    '',
    `• No. Invoice: *${params.invoiceNumber}*`,
    `• Nama Pelanggan: *${params.customerName}*`,
    `• Nominal Tagihan: *${formatIDR(params.remainingAmount)}*`,
    `• Tanggal Invoice: ${formatDateID(params.date)}`,
    '• Metode Pembayaran: *QRIS Dinamis*',
    '',
    'Mohon bantu verifikasi mutasi masuk di Livin\' Merchant dan ubah status menjadi *LUNAS*. Terima kasih.',
  ];
  const encoded = encodeURIComponent(lines.join('\n'));
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

/**
 * Tautan WhatsApp konfirmasi pembayaran QRIS untuk Langganan / Perpanjangan Mitra (Alur 2: FARMO HUB Controller).
 */
export function buildBillingQrisWaLink(params: {
  whatsappNumber: string;
  farmName: string;
  planName: string;
  durationLabel: string;
  amount: number;
  tenantId?: string;
}): string {
  const digits = normalizeWaNumber(params.whatsappNumber || '');
  const lines = [
    'Halo Admin/Founder *FARMO HUB*, saya sudah melakukan pembayaran paket Mitra via *QRIS*:',
    '',
    `• Nama Farm / Workspace: *${params.farmName}*${params.tenantId ? ` (${params.tenantId})` : ''}`,
    `• Paket & Durasi: *${params.planName} — ${params.durationLabel}*`,
    `• Nominal Pembayaran: *${formatIDR(params.amount)}*`,
    '• Metode Pembayaran: *QRIS*',
    '',
    'Mohon bantu cek mutasi masuk di outlet FARMO HUB (Livin\' Merchant) dan aktifkan / perpanjang workspace saya. Terima kasih.',
  ];
  const encoded = encodeURIComponent(lines.join('\n'));
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}
