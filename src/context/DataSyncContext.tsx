import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type {
  DocumentTemplateSettings,
  InvoiceTemplateSettings,
  MasterItem,
  MasterKind,
  NumberFormatSettings,
  ProfitSharingSnapshot,
  QrisPaymentConfig,
  Receipt,
  Role,
  SellerItem,
  TenantSettings,
  UnitItem,
} from '../types';
import type { PrintDocumentConfig } from '../types/print';
import type { BulkImportCollectionName } from '../services/dataService';
import {
  buildMasterDataIndex,
  findMasterItem,
  findSellerItem,
  findUnitItem,
  resolveCycleDisplay,
  resolveMasterName,
  resolveSellerName,
  resolveUnitSymbol,
  type MasterDataIndex,
} from '../utils/masterResolver';
import { mergeDocumentTemplate, mergeInvoiceTemplate } from '../utils/templateDefaults';
import { sanitizeQrisConfig } from '../utils/qrisHelper';
import {
  formatCurrency as formatCurrencyRaw,
  formatPercent as formatPercentRaw,
  formatQty as formatQtyRaw,
  getDecimalPlaceholder,
  getInputStep,
  sanitizeNumberFormatSettings,
  setActiveNumberFormat,
} from '../utils/numberFormatHelper';

const MASTER_CACHE_PREFIX = 'famohub_master_cache_v2_';

export interface CachedMasterBundle {
  tenantId: string;
  lastMasterSyncAt: string;
  masterItems: MasterItem[];
  units?: UnitItem[];
  sellers?: SellerItem[];
  invoiceTemplate?: InvoiceTemplateSettings;
  documentTemplate?: DocumentTemplateSettings;
  paymentQris?: QrisPaymentConfig;
  numberFormat?: NumberFormatSettings;
  savedAt: string;
}

export function readMasterCache(tenantId: string): CachedMasterBundle | null {
  try {
    const raw = localStorage.getItem(`${MASTER_CACHE_PREFIX}${tenantId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedMasterBundle;
    if (parsed && parsed.tenantId === tenantId && Array.isArray(parsed.masterItems)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeMasterCache(
  tenantId: string,
  lastMasterSyncAt: string,
  masterItems: MasterItem[],
  units?: UnitItem[],
  sellers?: SellerItem[],
  invoiceTemplate?: InvoiceTemplateSettings,
  documentTemplate?: DocumentTemplateSettings,
  paymentQris?: QrisPaymentConfig,
  numberFormat?: NumberFormatSettings
): void {
  try {
    const existing = readMasterCache(tenantId);
    const bundle: CachedMasterBundle = {
      tenantId,
      lastMasterSyncAt,
      masterItems,
      units: units ?? existing?.units,
      sellers: sellers ?? existing?.sellers,
      invoiceTemplate: invoiceTemplate ?? existing?.invoiceTemplate,
      documentTemplate: documentTemplate ?? existing?.documentTemplate,
      paymentQris: paymentQris ?? existing?.paymentQris,
      numberFormat: numberFormat ?? existing?.numberFormat,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(`${MASTER_CACHE_PREFIX}${tenantId}`, JSON.stringify(bundle));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function clearMasterCache(tenantId: string): void {
  try {
    localStorage.removeItem(`${MASTER_CACHE_PREFIX}${tenantId}`);
  } catch {
    // Ignore storage errors
  }
}

export interface DataSyncContextValue {
  tenantId: string;
  tenantName: string;
  tenantCity: string;
  userName: string;
  userRole: Role;
  userUid: string;
  masterItems: MasterItem[];
  units: UnitItem[];
  activeUnits: UnitItem[];
  sellers: SellerItem[];
  activeSellers: SellerItem[];
  receipts: Receipt[];
  profitSharingSnapshots: ProfitSharingSnapshot[];
  settings: TenantSettings;
  invoiceTemplate: InvoiceTemplateSettings;
  documentTemplate: DocumentTemplateSettings;
  paymentQris: QrisPaymentConfig;
  numberFormat: NumberFormatSettings;
  currencyStep: string;
  quantityStep: string;
  percentStep: string;
  currencyPlaceholder: string;
  quantityPlaceholder: string;
  percentPlaceholder: string;
  formatCurrency: (val: number) => string;
  formatQty: (val: number) => string;
  formatPercent: (val: number) => string;
  lastMasterSyncAt: string;
  syncVersion: number;
  index: MasterDataIndex;
  getActiveByKind: (kind: MasterKind) => MasterItem[];
  getAllByKind: (kind: MasterKind) => MasterItem[];
  findItem: (kind: MasterKind, idOrCode?: string, fallbackName?: string) => MasterItem | undefined;
  resolveName: (kind: MasterKind, idOrCode?: string, fallback?: string) => string;
  resolveCycle: (cycleIdOrCode: string) => { code: string; name: string; label: string; item?: MasterItem };
  findUnit: (idOrCode?: string, fallbackText?: string) => UnitItem | undefined;
  resolveUnit: (idOrCode?: string, fallbackText?: string) => string;
  findSeller: (idOrCode?: string, fallbackName?: string) => SellerItem | undefined;
  resolveSeller: (idOrCode?: string, fallbackName?: string) => string;
  openPrintPreview: (doc: PrintDocumentConfig) => void;
  bulkImport: (
    collectionName: BulkImportCollectionName,
    items: Array<Record<string, unknown> & { id: string }>,
    onProgress?: (processed: number, total: number) => void
  ) => Promise<number>;
}

const DataSyncContext = createContext<DataSyncContextValue | null>(null);

interface DataSyncProviderProps {
  tenantId: string;
  tenantName?: string;
  tenantCity?: string;
  userName?: string;
  userRole?: Role;
  userUid?: string;
  masterItems: MasterItem[];
  units: UnitItem[];
  sellers: SellerItem[];
  receipts?: Receipt[];
  profitSharingSnapshots?: ProfitSharingSnapshot[];
  settings: TenantSettings;
  invoiceTemplate?: InvoiceTemplateSettings;
  documentTemplate?: DocumentTemplateSettings;
  paymentQris?: QrisPaymentConfig;
  numberFormat?: NumberFormatSettings;
  lastMasterSyncAt: string;
  syncVersion: number;
  onOpenPrintPreview?: (doc: PrintDocumentConfig) => void;
  onBulkImport?: (
    collectionName: BulkImportCollectionName,
    items: Array<Record<string, unknown> & { id: string }>,
    onProgress?: (processed: number, total: number) => void
  ) => Promise<number>;
  children: ReactNode;
}

export function DataSyncProvider({
  tenantId,
  tenantName = 'FARMO HUB Farm',
  tenantCity = '',
  userName = 'Pengguna FARMO HUB',
  userRole = 'management',
  userUid = '',
  masterItems,
  units,
  sellers,
  receipts = [],
  profitSharingSnapshots = [],
  settings,
  invoiceTemplate,
  documentTemplate,
  paymentQris,
  numberFormat,
  lastMasterSyncAt,
  syncVersion,
  onOpenPrintPreview,
  onBulkImport,
  children,
}: DataSyncProviderProps) {
  const value = useMemo<DataSyncContextValue>(() => {
    const index = buildMasterDataIndex(masterItems);
    const activeUnits = units.filter((u) => u.isActive);
    const activeSellers = sellers.filter((s) => s.isActive);
    const resolvedInvoiceTemplate = mergeInvoiceTemplate(invoiceTemplate, settings);
    const resolvedDocumentTemplate = mergeDocumentTemplate(
      documentTemplate,
      { farmName: tenantName, city: tenantCity },
      settings
    );
    const resolvedPaymentQris = sanitizeQrisConfig(
      paymentQris,
      tenantName,
      settings.adminWa || ''
    );
    const resolvedNumberFormat = sanitizeNumberFormatSettings(numberFormat);
    // Sync synchronously so formatIDR / formatQty / formatPercent / PDF / PNG / Excel immediately use latest precision
    setActiveNumberFormat(resolvedNumberFormat, tenantId);

    return {
      tenantId,
      tenantName,
      tenantCity,
      userName,
      userRole,
      userUid,
      masterItems,
      units,
      activeUnits,
      sellers,
      activeSellers,
      receipts,
      profitSharingSnapshots,
      settings,
      invoiceTemplate: resolvedInvoiceTemplate,
      documentTemplate: resolvedDocumentTemplate,
      paymentQris: resolvedPaymentQris,
      numberFormat: resolvedNumberFormat,
      currencyStep: getInputStep(resolvedNumberFormat.currencyDecimals),
      quantityStep: getInputStep(resolvedNumberFormat.quantityDecimals),
      percentStep: getInputStep(resolvedNumberFormat.percentDecimals),
      currencyPlaceholder: getDecimalPlaceholder(resolvedNumberFormat.currencyDecimals),
      quantityPlaceholder: getDecimalPlaceholder(resolvedNumberFormat.quantityDecimals),
      percentPlaceholder: getDecimalPlaceholder(resolvedNumberFormat.percentDecimals),
      formatCurrency: (val) => formatCurrencyRaw(val, resolvedNumberFormat),
      formatQty: (val) => formatQtyRaw(val, resolvedNumberFormat),
      formatPercent: (val) => formatPercentRaw(val, resolvedNumberFormat),
      lastMasterSyncAt,
      syncVersion,
      index,
      getActiveByKind: (kind) => index.activeByKind[kind] || [],
      getAllByKind: (kind) => index.allByKind[kind] || [],
      findItem: (kind, idOrCode, fallbackName) => findMasterItem(index, kind, idOrCode, fallbackName),
      resolveName: (kind, idOrCode, fallback = '') => resolveMasterName(index, kind, idOrCode, fallback),
      resolveCycle: (cycleIdOrCode) => resolveCycleDisplay(index, cycleIdOrCode),
      findUnit: (idOrCode, fallbackText) => findUnitItem(units, idOrCode, fallbackText),
      resolveUnit: (idOrCode, fallbackText = '') => resolveUnitSymbol(units, idOrCode, fallbackText),
      findSeller: (idOrCode, fallbackName) => findSellerItem(sellers, idOrCode, fallbackName),
      resolveSeller: (idOrCode, fallbackName = '') => resolveSellerName(sellers, idOrCode, fallbackName),
      openPrintPreview: (doc) => onOpenPrintPreview?.(doc),
      bulkImport: async (collectionName, items, onProgress) => {
        if (!onBulkImport) return 0;
        return onBulkImport(collectionName, items, onProgress);
      },
    };
  }, [
    tenantId,
    tenantName,
    tenantCity,
    userName,
    userRole,
    userUid,
    masterItems,
    units,
    sellers,
    receipts,
    profitSharingSnapshots,
    settings,
    invoiceTemplate,
    documentTemplate,
    paymentQris,
    numberFormat,
    lastMasterSyncAt,
    syncVersion,
    onOpenPrintPreview,
    onBulkImport,
  ]);

  return <DataSyncContext.Provider value={value}>{children}</DataSyncContext.Provider>;
}

export function useDataSync(): DataSyncContextValue {
  const ctx = useContext(DataSyncContext);
  if (!ctx) {
    throw new Error('useDataSync must be used inside DataSyncProvider');
  }
  return ctx;
}
