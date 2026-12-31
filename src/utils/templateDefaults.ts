import type {
  DocumentTemplateSettings,
  InvoiceTemplateSettings,
  Tenant,
  TenantSettings,
} from '../types';

export const DEFAULT_DOCUMENT_LOGO = '/logo.png';

/**
 * Strips legacy auto-merge description strings such as
 * "Gabungan 2 transaksi (PJL-..., PJL-...)" so both newly issued and
 * previously stored invoices display clean product descriptions.
 */
export function sanitizeInvoiceItemDescription(desc?: string): string {
  const trimmed = (desc || '').trim();
  if (!trimmed) return '';
  if (/^gabungan\s+\d+\s+transaksi/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

/**
 * Normalizes a public image URL (including Google Drive share links)
 * while strictly blocking base64 `data:` payloads to stay 100% Spark-friendly.
 */
export function normalizePublicImageUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return DEFAULT_DOCUMENT_LOGO;
  if (/^data:/i.test(trimmed)) {
    return DEFAULT_DOCUMENT_LOGO;
  }

  // Relative local public asset (e.g. /logo.png)
  if (trimmed.startsWith('/')) {
    return trimmed;
  }

  // Convert common Google Drive sharing URLs into direct image URLs
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveFileMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveFileMatch[1]}`;
  }
  const driveIdParam = trimmed.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]+)/i);
  if (driveIdParam?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveIdParam[1]}`;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  return DEFAULT_DOCUMENT_LOGO;
}

export function isBase64DataUrl(url?: string): boolean {
  return /^data:/i.test((url || '').trim());
}

export function createDefaultInvoiceTemplate(
  settings?: Partial<TenantSettings>
): InvoiceTemplateSettings {
  return {
    pdfPaperSize: 'A4',
    pdfOrientation: 'portrait',
    pngWidth: 1200,
    pngScale: 3,
    headerBgColor: '#07110B',
    accentColor: '#0B5D2A',
    secondaryAccentColor: '#D98A36',
    headerStyle: 'dark-banner',
    useDocumentTemplateKop: false,
    showLogo: true,
    showAddressInHeader: true,
    showDueDate: true,
    showDueDateWarningBadge: true,
    showSellerName: true,
    showPaymentStatusBadge: true,
    showPaymentInfo: true,
    showWatermark: true,
    showSignature: false,
    signatureLabelLeft: 'Penerima',
    signatureLabelRight: 'Hormat Kami,',
    invoiceTitle: 'INVOICE PENJUALAN',
    billToLabel: 'Tagihan Kepada',
    paymentInfoText: settings?.bankAccount || '',
    footerNote: 'Terima kasih atas kepercayaan Anda.',
    termsAndConditions: '',
  };
}

export function createDefaultDocumentTemplate(
  tenant?: Partial<Tenant>,
  settings?: Partial<TenantSettings>
): DocumentTemplateSettings {
  return {
    logoUrl: DEFAULT_DOCUMENT_LOGO,
    logoPosition: 'left',
    logoSizePx: 56,
    showLogo: true,
    companyName: (tenant?.farmName || 'TIRAMO FARM').toUpperCase(),
    tagline: 'Integrated Mushroom Management System',
    address: settings?.farmAddress || tenant?.city || '',
    phone: settings?.adminWa || '',
    email: '',
    websiteOrSocial: '',
    headerAlignment: 'left',
    companyNameColor: '#0B3D2C',
    showDividerLine: true,
    dividerStyle: 'solid',
    dividerColor: '#0B5D2A',
    fontFamily: 'Plus Jakarta Sans',
    showPrintDate: true,
    showPrintedBy: true,
    footerText: 'Dicetak otomatis oleh FARMO HUB — Manage Smarter. Grow Better.',
  };
}

function safeHexColor(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

export function mergeInvoiceTemplate(
  raw?: Partial<InvoiceTemplateSettings> | null,
  settings?: Partial<TenantSettings>
): InvoiceTemplateSettings {
  const base = createDefaultInvoiceTemplate(settings);
  if (!raw || typeof raw !== 'object') return base;

  const pdfPaperSize =
    raw.pdfPaperSize === 'A5' || raw.pdfPaperSize === 'Letter' ? raw.pdfPaperSize : 'A4';
  const pdfOrientation = raw.pdfOrientation === 'landscape' ? 'landscape' : 'portrait';
  const pngWidth = raw.pngWidth === 1080 || raw.pngWidth === 1600 ? raw.pngWidth : 1200;
  const pngScale = raw.pngScale === 2 ? 2 : 3;
  const headerStyle =
    raw.headerStyle === 'light-classic' || raw.headerStyle === 'minimal'
      ? raw.headerStyle
      : 'dark-banner';

  return {
    pdfPaperSize,
    pdfOrientation,
    pngWidth,
    pngScale,
    headerBgColor: safeHexColor(raw.headerBgColor, base.headerBgColor),
    accentColor: safeHexColor(raw.accentColor, base.accentColor),
    secondaryAccentColor: safeHexColor(raw.secondaryAccentColor, base.secondaryAccentColor),
    headerStyle,
    useDocumentTemplateKop: Boolean(raw.useDocumentTemplateKop),
    showLogo: raw.showLogo !== undefined ? Boolean(raw.showLogo) : base.showLogo,
    showAddressInHeader:
      raw.showAddressInHeader !== undefined
        ? Boolean(raw.showAddressInHeader)
        : base.showAddressInHeader,
    showDueDate: raw.showDueDate !== undefined ? Boolean(raw.showDueDate) : base.showDueDate,
    showDueDateWarningBadge:
      raw.showDueDateWarningBadge !== undefined
        ? Boolean(raw.showDueDateWarningBadge)
        : base.showDueDateWarningBadge,
    showSellerName:
      raw.showSellerName !== undefined ? Boolean(raw.showSellerName) : base.showSellerName,
    showPaymentStatusBadge:
      raw.showPaymentStatusBadge !== undefined
        ? Boolean(raw.showPaymentStatusBadge)
        : base.showPaymentStatusBadge,
    showPaymentInfo:
      raw.showPaymentInfo !== undefined ? Boolean(raw.showPaymentInfo) : base.showPaymentInfo,
    showWatermark:
      raw.showWatermark !== undefined ? Boolean(raw.showWatermark) : base.showWatermark,
    showSignature:
      raw.showSignature !== undefined ? Boolean(raw.showSignature) : base.showSignature,
    signatureLabelLeft:
      typeof raw.signatureLabelLeft === 'string' && raw.signatureLabelLeft.trim()
        ? raw.signatureLabelLeft.trim().slice(0, 60)
        : base.signatureLabelLeft,
    signatureLabelRight:
      typeof raw.signatureLabelRight === 'string' && raw.signatureLabelRight.trim()
        ? raw.signatureLabelRight.trim().slice(0, 60)
        : base.signatureLabelRight,
    invoiceTitle:
      typeof raw.invoiceTitle === 'string' && raw.invoiceTitle.trim()
        ? raw.invoiceTitle.trim().slice(0, 80)
        : base.invoiceTitle,
    billToLabel:
      typeof raw.billToLabel === 'string' && raw.billToLabel.trim()
        ? raw.billToLabel.trim().slice(0, 60)
        : base.billToLabel,
    paymentInfoText:
      typeof raw.paymentInfoText === 'string'
        ? raw.paymentInfoText.trim().slice(0, 300)
        : base.paymentInfoText,
    footerNote:
      typeof raw.footerNote === 'string'
        ? raw.footerNote.trim().slice(0, 200)
        : base.footerNote,
    termsAndConditions:
      typeof raw.termsAndConditions === 'string'
        ? raw.termsAndConditions.trim().slice(0, 500)
        : base.termsAndConditions,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

export function mergeDocumentTemplate(
  raw?: Partial<DocumentTemplateSettings> | null,
  tenant?: Partial<Tenant>,
  settings?: Partial<TenantSettings>
): DocumentTemplateSettings {
  const base = createDefaultDocumentTemplate(tenant, settings);
  if (!raw || typeof raw !== 'object') return base;

  const logoPosition =
    raw.logoPosition === 'center' || raw.logoPosition === 'right' ? raw.logoPosition : 'left';
  const headerAlignment = raw.headerAlignment === 'center' ? 'center' : 'left';
  const dividerStyle =
    raw.dividerStyle === 'double' || raw.dividerStyle === 'dashed' ? raw.dividerStyle : 'solid';
  const rawSize = Number(raw.logoSizePx);
  const logoSizePx = Number.isFinite(rawSize)
    ? Math.max(36, Math.min(96, Math.round(rawSize)))
    : base.logoSizePx;
  const rawLogo = typeof raw.logoUrl === 'string' ? raw.logoUrl.trim() : '';
  const safeLogoUrl = rawLogo && !isBase64DataUrl(rawLogo) ? rawLogo.slice(0, 500) : base.logoUrl;

  return {
    logoUrl: safeLogoUrl,
    logoPosition,
    logoSizePx,
    showLogo: raw.showLogo !== undefined ? Boolean(raw.showLogo) : base.showLogo,
    companyName:
      typeof raw.companyName === 'string' && raw.companyName.trim()
        ? raw.companyName.trim().slice(0, 120)
        : base.companyName,
    tagline:
      typeof raw.tagline === 'string' ? raw.tagline.trim().slice(0, 160) : base.tagline,
    address:
      typeof raw.address === 'string' ? raw.address.trim().slice(0, 240) : base.address,
    phone: typeof raw.phone === 'string' ? raw.phone.trim().slice(0, 60) : base.phone,
    email: typeof raw.email === 'string' ? raw.email.trim().slice(0, 120) : base.email,
    websiteOrSocial:
      typeof raw.websiteOrSocial === 'string'
        ? raw.websiteOrSocial.trim().slice(0, 160)
        : base.websiteOrSocial,
    headerAlignment,
    companyNameColor: safeHexColor(raw.companyNameColor, base.companyNameColor),
    showDividerLine:
      raw.showDividerLine !== undefined ? Boolean(raw.showDividerLine) : base.showDividerLine,
    dividerStyle,
    dividerColor: safeHexColor(raw.dividerColor, base.dividerColor),
    fontFamily: 'Plus Jakarta Sans',
    showPrintDate:
      raw.showPrintDate !== undefined ? Boolean(raw.showPrintDate) : base.showPrintDate,
    showPrintedBy:
      raw.showPrintedBy !== undefined ? Boolean(raw.showPrintedBy) : base.showPrintedBy,
    footerText:
      typeof raw.footerText === 'string' ? raw.footerText.trim().slice(0, 240) : base.footerText,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}

/** Converts #RRGGBB hex string into [R, G, B] tuple for jsPDF */
export function hexToRgbTuple(hex: string, fallback: [number, number, number]): [number, number, number] {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}
