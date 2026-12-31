import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import Fuse from 'fuse.js';
import { CheckCircle2, Plus, UserCheck } from 'lucide-react';
import type {
  PaymentMethod,
  PaymentStatus,
  Role,
  Transaction,
  TxCode,
  WorkspaceData,
} from '../types';
import {
  formatDateID,
  formatIDR,
  formatNumber,
  formatQty,
  generateInvoiceNumber,
  generateTxNumber,
  getTodayWIB,
  parseLocalizedDecimal,
} from '../utils/format';
import { preserveNumericPrecision } from '../utils/numberFormatHelper';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
  findSellerItem,
  findUnitItem,
  resolveUnitSymbol,
} from '../utils/masterResolver';
import {
  findSettledPaymentStatusMaster,
  getPaymentStatusMeta,
  normalizePaymentStatus,
} from '../utils/paymentStatusHelper';
import { isWithinDateRange } from '../utils/dateFilterHelper';
import { isTransactionPosted } from '../utils/accounting';
import { SearchableSelect } from '../components/SearchableSelect';
import { SearchableDropdown, type SearchableOption } from '../components/SearchableDropdown';
import { TransactionDetailModal } from '../components/TransactionDetailModal';
import {
  QuickPaymentStatusModal,
  type QuickPaymentStatusSubmitPayload,
} from '../components/QuickPaymentStatusModal';
import { RippleButton } from '../components/RippleButton';
import { RowActionMenu } from '../components/RowActionMenu';
import { notify } from '../components/ToastHost';
import { STAGGER_CONTAINER, STAGGER_ITEM } from '../utils/motion';
import {
  compareDates,
  compareNatural,
  compareNumbers,
} from '../components/TableSortControl';
import {
  DEFAULT_TX_FILTER,
  TransactionFilterPanel,
  TX_SORT_PRESET_OPTIONS,
  type TransactionFilterState,
  type TxSortPreset,
} from '../components/TransactionFilterPanel';
import { useDataSync } from '../context/DataSyncContext';
import { ExcelToolbarMenu } from '../components/ExcelToolbarMenu';
import { exportDatasetToExcel } from '../utils/excelEngine';
import { createTransactionsImportSchema } from '../utils/excelModuleSchemas';
import { AttachmentBadgeLink, DriveAttachmentField } from '../components/DriveAttachmentField';
import { FilterEmptyState } from '../components/FilterDataPopover';

const TX_SORT_PRESET_STORAGE_KEY = 'famohub_tx_sort_preset';

function readInitialSortPreset(): TxSortPreset {
  if (typeof window === 'undefined') return 'default';
  try {
    const saved = window.localStorage.getItem(TX_SORT_PRESET_STORAGE_KEY);
    if (saved && TX_SORT_PRESET_OPTIONS.some((o) => o.value === saved)) {
      return saved as TxSortPreset;
    }
  } catch {
    // Ignore storage read errors
  }
  return 'default';
}

interface TransactionsPageProps {
  data: WorkspaceData;
  role: Role;
  userUid: string;
  onSave: (tx: Transaction, isNew: boolean) => Promise<void>;
  onUpdateStatus?: (payload: QuickPaymentStatusSubmitPayload) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const FALLBACK_TX_CODES: Array<{ code: TxCode; label: string }> = [
  { code: 'PJL', label: 'PJL — Penjualan' },
  { code: 'OPX', label: 'OPX — Pengeluaran OPEX' },
  { code: 'CPX', label: 'CPX — Pengeluaran CAPEX' },
  { code: 'MDL', label: 'MDL — Setoran Modal' },
  { code: 'PMD', label: 'PMD — Pengembalian Modal / Bagi Hasil' },
  { code: 'UTG', label: 'UTG — Utang' },
  { code: 'PTG', label: 'PTG — Piutang' },
  { code: 'KSB', label: 'KSB — Kasbon' },
  { code: 'REK', label: 'REK — Penyesuaian Rekonsiliasi' },
];

const VALID_TX_CODES = new Set<string>([
  'PJL',
  'OPX',
  'CPX',
  'MDL',
  'PMD',
  'UTG',
  'PTG',
  'KSB',
  'REK',
]);

export function TransactionsPage({
  data,
  role,
  userUid,
  onSave,
  onUpdateStatus,
  onDelete,
}: TransactionsPageProps) {
  const { openPrintPreview, userName, currencyPlaceholder, quantityPlaceholder } = useDataSync();
  const [statusModalTx, setStatusModalTx] = useState<Transaction | null>(null);
  const txImportSchema = useMemo(
    () => createTransactionsImportSchema(data, role, userUid, false),
    [data, role, userUid]
  );

  const txTypesMaster = useMemo(
    () =>
      data.masterItems.filter(
        (m) => m.kind === 'txType' && m.active && VALID_TX_CODES.has(m.code.toUpperCase())
      ),
    [data.masterItems]
  );

  const allowedCodes = useMemo(() => {
    const base =
      txTypesMaster.length > 0
        ? txTypesMaster.map((m) => ({
            code: m.code.toUpperCase() as TxCode,
            label: `${m.code.toUpperCase()} — ${m.name}`,
          }))
        : FALLBACK_TX_CODES;
    return role === 'pengelola'
      ? base.filter((c) => c.code === 'PJL' || c.code === 'OPX')
      : base;
  }, [txTypesMaster, role]);

  const cycles = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'cycle' && m.active),
    [data.masterItems]
  );
  const categories = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'category' && m.active),
    [data.masterItems]
  );
  const salesTypes = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'salesType' && m.active),
    [data.masterItems]
  );
  const paymentMethods = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'paymentMethod' && m.active),
    [data.masterItems]
  );
  const paymentStatuses = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'paymentStatus' && m.active),
    [data.masterItems]
  );
  const owners = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'owner' && m.active),
    [data.masterItems]
  );
  const products = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'product' && m.active),
    [data.masterItems]
  );
  const assets = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'asset' && m.active),
    [data.masterItems]
  );
  const customers = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'customer' && m.active),
    [data.masterItems]
  );
  const vendors = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'vendor' && m.active),
    [data.masterItems]
  );
  const investors = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'investor' && m.active),
    [data.masterItems]
  );
  const workers = useMemo(
    () => data.masterItems.filter((m) => m.kind === 'worker' && m.active),
    [data.masterItems]
  );
  const allUnits = useMemo(() => data.units || [], [data.units]);
  const activeUnits = useMemo(() => allUnits.filter((u) => u.isActive), [allUnits]);
  const allSellers = useMemo(() => data.sellers || [], [data.sellers]);
  const activeSellers = useMemo(() => allSellers.filter((s) => s.isActive), [allSellers]);
  const kgUnitSymbol = useMemo(
    () => resolveUnitSymbol(allUnits, 'STN-001', 'Kg'),
    [allUnits]
  );
  const defaultKgUnit = useMemo(
    () => findUnitItem(activeUnits, 'STN-001', 'Kg') || activeUnits[0],
    [activeUnits]
  );
  const defaultPaketUnit = useMemo(
    () => findUnitItem(activeUnits, 'STN-006', 'Paket') || activeUnits[0],
    [activeUnits]
  );

  const cycleLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    data.masterItems
      .filter((m) => m.kind === 'cycle')
      .forEach((c) => {
        map.set(c.code.toLowerCase(), c.name);
        map.set(c.id.toLowerCase(), c.name);
      });
    return map;
  }, [data.masterItems]);

  const masterIndex = useMemo(
    () => buildMasterDataIndex(data.masterItems),
    [data.masterItems]
  );

  const defaultOwner = owners[0];
  const defaultSalesType = salesTypes[0];
  const defaultSettledStatus =
    findSettledPaymentStatusMaster(paymentStatuses) || paymentStatuses[0];
  const defaultMethod = paymentMethods[0];

  // Form state (Catat Transaksi Baru)
  const [date, setDate] = useState(getTodayWIB());
  const [txCode, setTxCode] = useState<TxCode>('PJL');
  const [categoryId, setCategoryId] = useState<string>(
    () => categories.find((c) => c.meta.txCode === 'PJL')?.id || categories[0]?.id || ''
  );
  const [category, setCategory] = useState<string>(
    () =>
      categories.find((c) => c.meta.txCode === 'PJL')?.name ||
      categories[0]?.name ||
      'Omzet Tiramo'
  );
  const [salesTypeId, setSalesTypeId] = useState<string>(() => defaultSalesType?.id || '');
  const [salesChannel, setSalesChannel] = useState<string>(
    () => defaultSalesType?.name || 'Bandar'
  );
  const [ownerId, setOwnerId] = useState<string>(() => defaultOwner?.id || '');
  const [ownerName, setOwnerName] = useState<string>(() => defaultOwner?.name || 'Management');
  const [sellerId, setSellerId] = useState<string>('');
  const [sellerName, setSellerName] = useState<string>('');
  const [investorId, setInvestorId] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [description, setDescription] = useState('');
  const [productId, setProductId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [productName, setProductName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [satuanId, setSatuanId] = useState<string>(() => defaultKgUnit?.id || 'STN-001');
  const [unit, setUnit] = useState<string>(() => defaultKgUnit?.symbol || kgUnitSymbol);
  const [unitPrice, setUnitPrice] = useState<string>(
    () => String(defaultSalesType?.meta.defaultPrice ?? 15000)
  );
  const [paymentStatusId, setPaymentStatusId] = useState<string>(
    () => defaultSettledStatus?.id || ''
  );
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    () => defaultSettledStatus?.name || 'Lunas'
  );
  const [paidAmount, setPaidAmount] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState<string>(
    () => defaultMethod?.id || ''
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    () => defaultMethod?.name || 'Transfer'
  );
  const [cycleId, setCycleId] = useState(() => cycles[0]?.code || 'SIKLUS-1');
  const [notes, setNotes] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [saving, setSaving] = useState(false);

  // Advanced Filter Panel & Detail/Edit modal state
  const [filters, setFilters] = useState<TransactionFilterState>(() => ({
    ...DEFAULT_TX_FILTER,
    sortPreset: readInitialSortPreset(),
  }));
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedTxId, setSelectedTxId] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = filters.search.trim();
    if (!trimmed) {
      setDebouncedSearch('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmed);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [filters.search]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TX_SORT_PRESET_STORAGE_KEY, filters.sortPreset);
    } catch {
      // Ignore storage write errors
    }
  }, [filters.sortPreset]);

  const handleResetFilters = () => {
    setFilters({ ...DEFAULT_TX_FILTER });
    setDebouncedSearch('');
    notify.info('Filter daftar transaksi dikembalikan ke pengaturan awal.');
  };

  const handleToggleTransactionActive = async (tx: Transaction) => {
    const nextActive = tx.isActive === false;
    await onSave(
      {
        ...tx,
        isActive: nextActive,
        postingStatus: nextActive ? 'posted' : 'draft',
        updatedAt: new Date().toISOString(),
      },
      false
    );
    notify.success(
      nextActive
        ? `Transaksi ${tx.txNumber} diaktifkan kembali dan diposting ke Jurnal.`
        : `Transaksi ${tx.txNumber} dinonaktifkan (berstatus Draft / Belum Diposting).`
    );
  };

  const selectedTransaction = useMemo(
    () => (selectedTxId ? data.transactions.find((t) => t.id === selectedTxId) || null : null),
    [data.transactions, selectedTxId]
  );

  // Keep selected display labels synced if Master Data is renamed in another tab
  useEffect(() => {
    if (categoryId) {
      const m = categories.find((c) => c.id === categoryId);
      if (m && m.name !== category) setCategory(m.name);
    }
  }, [categories, categoryId, category]);

  useEffect(() => {
    if (salesTypeId) {
      const m = salesTypes.find((s) => s.id === salesTypeId);
      if (m && m.name !== salesChannel) setSalesChannel(m.name);
    }
  }, [salesTypes, salesTypeId, salesChannel]);

  useEffect(() => {
    if (ownerId) {
      const m = owners.find((o) => o.id === ownerId);
      if (m && m.name !== ownerName) setOwnerName(m.name);
    }
  }, [owners, ownerId, ownerName]);

  useEffect(() => {
    if (sellerId) {
      const m = findSellerItem(allSellers, sellerId);
      if (m && m.name !== sellerName) setSellerName(m.name);
    }
  }, [allSellers, sellerId, sellerName]);

  useEffect(() => {
    if (paymentStatusId) {
      const m = paymentStatuses.find((s) => s.id === paymentStatusId);
      if (m && m.name !== paymentStatus) setPaymentStatus(m.name);
    }
  }, [paymentStatuses, paymentStatusId, paymentStatus]);

  useEffect(() => {
    if (paymentMethodId) {
      const m = paymentMethods.find((pm) => pm.id === paymentMethodId);
      if (m && m.name !== paymentMethod) setPaymentMethod(m.name);
    }
  }, [paymentMethods, paymentMethodId, paymentMethod]);

  useEffect(() => {
    if (satuanId) {
      const u = findUnitItem(allUnits, satuanId);
      if (u && u.symbol !== unit) setUnit(u.symbol);
    }
  }, [allUnits, satuanId, unit]);

  // Active Sellers sourced EXCLUSIVELY from Master Data → Penjual (tenants/{tenantId}/sellers)
  const sellerOptions = useMemo<SearchableOption[]>(() => {
    return activeSellers.map((s) => ({
      value: s.id,
      label: s.name,
      subtitle: `${s.roleLabel || 'Penjual'}${s.phone ? ` · ${s.phone}` : ''}`,
      badge: s.code,
      keywords: `penjual sales ${s.name} ${s.code} ${s.roleLabel || ''}`,
    }));
  }, [activeSellers]);

  const unitOptions = useMemo<SearchableOption[]>(() => {
    const opts: SearchableOption[] = activeUnits.map((u) => ({
      value: u.id,
      label: `${u.symbol} — ${u.name}`,
      subtitle: u.category || 'Satuan',
      badge: u.code,
    }));
    if (satuanId && !opts.some((o) => o.value === satuanId)) {
      const selected = findUnitItem(allUnits, satuanId);
      if (selected) {
        opts.unshift({
          value: selected.id,
          label: `${selected.symbol} — ${selected.name}`,
          subtitle: 'Nonaktif (Data Historis)',
          badge: selected.code,
        });
      }
    }
    return opts;
  }, [activeUnits, allUnits, satuanId]);

  const parsedQuantity = parseLocalizedDecimal(quantity, 0);
  const parsedUnitPrice = parseLocalizedDecimal(unitPrice, 0);
  const computedTotal = Math.max(0, preserveNumericPrecision(parsedQuantity * parsedUnitPrice, 4));

  const codeCategories = useMemo(() => {
    const matched = categories.filter((c) => c.meta.txCode === txCode);
    return matched.length > 0 ? matched : categories;
  }, [categories, txCode]);

  const paymentStatusOptions = useMemo<SearchableOption[]>(() => {
    if (paymentStatuses.length > 0) {
      return paymentStatuses.map((s) => ({
        value: s.name,
        label: s.name,
        badge: String(s.meta.stateGroup || s.code),
      }));
    }
    return [
      { value: 'Lunas', label: 'Lunas' },
      { value: 'Sebagian', label: 'Sebagian' },
      { value: 'Belum Lunas', label: 'Belum Lunas' },
    ];
  }, [paymentStatuses]);

  const paymentMethodOptions = useMemo<SearchableOption[]>(() => {
    if (paymentMethods.length > 0) {
      return paymentMethods.map((m) => ({
        value: m.name,
        label: m.name,
        badge: String(m.meta.channelType || m.code),
      }));
    }
    return [
      { value: 'Transfer', label: 'Transfer' },
      { value: 'Cash', label: 'Cash' },
      { value: 'Tempo', label: 'Tempo' },
    ];
  }, [paymentMethods]);

  const currentStatusGroup = useMemo(
    () => classifyPaymentStatus(paymentStatus, paymentStatusId, masterIndex),
    [paymentStatus, paymentStatusId, masterIndex]
  );

  const isWageCategory = useMemo(() => {
    const lower = category.toLowerCase();
    return lower.includes('upah') || lower.includes('gaji') || txCode === 'KSB';
  }, [category, txCode]);

  const counterpartyOptions = useMemo(() => {
    if (txCode === 'PJL' || txCode === 'PTG') {
      return customers.map((c) => ({
        value: c.name,
        label: c.name,
        sublabel: `${c.code} · ${c.meta.channel || 'Pelanggan'}${c.meta.city ? ` · ${c.meta.city}` : ''}`,
      }));
    }
    if (txCode === 'MDL' || txCode === 'PMD') {
      return investors.map((i) => ({
        value: i.name,
        label: i.name,
        sublabel: `${i.code} · ${i.meta.baglogCount || 0} baglog`,
      }));
    }
    if (isWageCategory) {
      return workers.map((w) => ({
        value: w.name,
        label: w.name,
        sublabel: `${w.code} · ${w.meta.wageScheme} · ${formatIDR(Number(w.meta.rate || 0))}`,
      }));
    }
    return vendors.map((v) => ({
      value: v.name,
      label: v.name,
      sublabel: `${v.code} · ${String(v.meta.specialty || 'Vendor')}`,
    }));
  }, [txCode, isWageCategory, customers, investors, workers, vendors]);

  const productOptions = useMemo(() => {
    const list = txCode === 'CPX' ? assets : products;
    return list.map((p) => {
      const resolvedProdUnit = resolveUnitSymbol(
        allUnits,
        String(p.meta.satuanId || ''),
        String(p.meta.unit || kgUnitSymbol)
      );
      return {
        value: p.name,
        label: p.name,
        sublabel:
          txCode === 'CPX'
            ? `${p.code} · Umur ekonomis ${p.meta.usefulLifeMonths || 36} bln`
            : `${p.code} · ${resolvedProdUnit} · ${formatIDR(Number(p.meta.defaultPrice || 0))}`,
      };
    });
  }, [txCode, assets, products, allUnits, kgUnitSymbol]);

  const handleUnitChange = (nextSatuanId: string) => {
    setSatuanId(nextSatuanId);
    const matched = findUnitItem(allUnits, nextSatuanId);
    if (matched) setUnit(matched.symbol);
  };

  const handleCodeChange = (nextCode: TxCode) => {
    setTxCode(nextCode);
    const firstCat = categories.find((c) => c.meta.txCode === nextCode) || categories[0];
    if (firstCat) {
      setCategoryId(firstCat.id);
      setCategory(firstCat.name);
    }
    setCustomerId('');
    setVendorId('');
    setInvestorId('');
    setWorkerId('');
    setAssetId('');
    setProductId('');

    if (nextCode === 'PJL') {
      const firstSt = salesTypes[0];
      setSalesTypeId(firstSt?.id || '');
      setSalesChannel(firstSt?.name || 'Bandar');
      if (defaultKgUnit) {
        setSatuanId(defaultKgUnit.id);
        setUnit(defaultKgUnit.symbol);
      } else {
        setUnit(kgUnitSymbol);
      }
      setUnitPrice(String(firstSt?.meta.defaultPrice ?? 14000));
    } else {
      setSalesTypeId('');
      setSalesChannel('');
      setSellerId('');
      setSellerName('');
      if (defaultPaketUnit) {
        setSatuanId(defaultPaketUnit.id);
        setUnit(defaultPaketUnit.symbol);
      }
    }
  };

  const handleCategoryChange = (catName: string) => {
    setCategory(catName);
    const matched =
      codeCategories.find((c) => c.name === catName) ||
      categories.find((c) => c.name === catName);
    setCategoryId(matched?.id || '');
  };

  const handleSalesChannelChange = (ch: string) => {
    setSalesChannel(ch);
    const st = salesTypes.find((s) => s.name === ch);
    setSalesTypeId(st?.id || '');
    if (st) {
      setUnitPrice(String(st.meta.defaultPrice ?? 0));
      const revGroup = String(st.meta.revenueGroup || '').toLowerCase();
      const targetCat = categories.find((c) => {
        if (c.meta.txCode !== 'PJL') return false;
        const nameLow = c.name.toLowerCase();
        const revTypeLow = String(c.meta.revenueType || '').toLowerCase();
        if (revGroup.includes('titip'))
          return nameLow.includes('titip') || revTypeLow.includes('titip');
        if (revGroup.includes('gratis') || revGroup.includes('sampel')) {
          return (
            nameLow.includes('gratis') ||
            nameLow.includes('sampel') ||
            revTypeLow.includes('gratis')
          );
        }
        return nameLow.includes('omzet') || revTypeLow.includes('utama');
      });
      if (targetCat) {
        setCategoryId(targetCat.id);
        setCategory(targetCat.name);
      }
    }
  };

  const handleSellerChange = (nextSellerId: string) => {
    setSellerId(nextSellerId);
    const matched = findSellerItem(allSellers, nextSellerId);
    setSellerName(matched?.name || '');
  };

  const findMatchingSalesType = (paramText: string) => {
    const p = paramText.trim().toLowerCase();
    if (!p) return undefined;
    const exact = salesTypes.find((s) => s.name.toLowerCase() === p);
    if (exact) return exact;
    return salesTypes.find((s) => {
      const sn = s.name.toLowerCase();
      if (p.includes(sn) || sn.includes(p)) return true;
      if (p.includes('bandar') && sn.includes('bandar')) return true;
      if ((p.includes('ecer') || p.includes('retail')) && sn.includes('ecer')) return true;
      if ((p.includes('resto') || p.includes('kafe') || p.includes('cafe')) && (sn.includes('resto') || sn.includes('kafe'))) return true;
      if (p.includes('reseller') && (sn.includes('reseller') || sn.includes('bandar'))) return true;
      if (p.includes('pasar') && (sn.includes('pasar') || sn.includes('bandar'))) return true;
      return false;
    });
  };

  const selectedCustomerObj = useMemo(() => {
    if (txCode !== 'PJL' && txCode !== 'PTG') return undefined;
    const lower = counterparty.trim().toLowerCase();
    return customers.find((c) => (customerId && c.id === customerId) || (lower && c.name.toLowerCase() === lower));
  }, [txCode, customers, customerId, counterparty]);

  const selectedVendorObj = useMemo(() => {
    if (txCode === 'PJL' || txCode === 'PTG' || txCode === 'MDL' || txCode === 'PMD' || isWageCategory) {
      return undefined;
    }
    const lower = counterparty.trim().toLowerCase();
    return vendors.find((v) => (vendorId && v.id === vendorId) || (lower && v.name.toLowerCase() === lower));
  }, [txCode, isWageCategory, vendors, vendorId, counterparty]);

  const suggestedCustomerSalesType = useMemo(() => {
    if (txCode !== 'PJL' || !selectedCustomerObj) return undefined;
    const paramText = String(selectedCustomerObj.meta.parameter || selectedCustomerObj.meta.channel || '');
    return findMatchingSalesType(paramText);
  }, [txCode, selectedCustomerObj, salesTypes]);

  const handleCounterpartySelect = (val: string) => {
    setCounterparty(val);
    const lower = val.trim().toLowerCase();
    if (txCode === 'PJL' || txCode === 'PTG') {
      const matchedCustomer = customers.find((c) => c.name.toLowerCase() === lower);
      setCustomerId(matchedCustomer?.id || '');
      setVendorId('');
      if (txCode === 'PJL' && matchedCustomer) {
        const paramText = String(matchedCustomer.meta.parameter || matchedCustomer.meta.channel || '');
        const matchedSt = findMatchingSalesType(paramText);
        if (matchedSt) {
          handleSalesChannelChange(matchedSt.name);
        }
      }
    } else if (txCode === 'MDL' || txCode === 'PMD') {
      const matchedInv = investors.find((i) => i.name.toLowerCase() === lower);
      setInvestorId(matchedInv?.id || '');
    } else if (isWageCategory) {
      const matchedWorker = workers.find((w) => w.name.toLowerCase() === lower);
      setWorkerId(matchedWorker?.id || '');
    } else {
      const matchedVendor = vendors.find((v) => v.name.toLowerCase() === lower);
      setVendorId(matchedVendor?.id || '');
      setCustomerId('');
    }
  };

  const handleProductSelect = (val: string) => {
    setProductName(val);
    const lower = val.trim().toLowerCase();
    if (txCode === 'CPX') {
      const matchedAsset = assets.find((a) => a.name.toLowerCase() === lower);
      setAssetId(matchedAsset?.id || '');
      setProductId('');
    } else {
      const matchedProduct = products.find((p) => p.name.toLowerCase() === lower);
      setProductId(matchedProduct?.id || '');
      setAssetId('');
      if (matchedProduct) {
        const matchedProdUnit = findUnitItem(
          allUnits,
          String(matchedProduct.meta.satuanId || ''),
          String(matchedProduct.meta.unit || '')
        );
        if (matchedProdUnit) {
          setSatuanId(matchedProdUnit.id);
          setUnit(matchedProdUnit.symbol);
        } else if (matchedProduct.meta.unit) {
          setUnit(String(matchedProduct.meta.unit));
        }
        if (matchedProduct.meta.defaultPrice) {
          setUnitPrice(String(matchedProduct.meta.defaultPrice));
        }
      }
    }
  };

  const handleOwnerChange = (val: string) => {
    setOwnerName(val);
    const matched = owners.find((o) => o.name === val);
    setOwnerId(matched?.id || '');
  };

  const handlePaymentStatusChange = (val: string) => {
    setPaymentStatus(val);
    const matched = paymentStatuses.find((s) => s.name === val);
    setPaymentStatusId(matched?.id || '');
  };

  const handlePaymentMethodChange = (val: string) => {
    setPaymentMethod(val);
    const matched = paymentMethods.find((m) => m.name === val);
    setPaymentMethodId(matched?.id || '');
  };

  const resetForm = () => {
    setDescription('');
    setNotes('');
    setAttachmentUrl('');
    setQuantity('1');
    setPaidAmount('');
    setCustomerId('');
    setVendorId('');
    setInvestorId('');
    setWorkerId('');
    setProductId('');
    setAssetId('');
    setCounterparty('');
    setProductName('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      notify.error('Deskripsi transaksi wajib diisi terlebih dahulu.');
      return;
    }
    if (parsedQuantity <= 0) {
      notify.error('Kuantitas transaksi harus lebih besar dari 0.');
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const sameCodeCount = data.transactions.filter((t) => t.txCode === txCode).length + 1;
      const pjlCount = data.transactions.filter((t) => t.txCode === 'PJL').length + 1;

      const statusGroup = classifyPaymentStatus(paymentStatus, paymentStatusId, masterIndex);
      const effectivePaid =
        statusGroup === 'settled'
          ? computedTotal
          : statusGroup === 'unpaid'
            ? 0
            : Math.min(computedTotal, Math.max(0, parseLocalizedDecimal(paidAmount, 0)));

      const matchedCategory =
        categories.find((c) => c.id === categoryId) ||
        categories.find((c) => c.name.toLowerCase() === category.toLowerCase());
      const matchedSalesType =
        txCode === 'PJL'
          ? salesTypes.find((s) => s.id === salesTypeId) ||
            salesTypes.find((s) => s.name.toLowerCase() === salesChannel.toLowerCase())
          : undefined;
      const matchedOwner =
        owners.find((o) => o.id === ownerId) ||
        owners.find((o) => o.name.toLowerCase() === ownerName.toLowerCase());
      const matchedSeller =
        txCode === 'PJL' && sellerId
          ? findSellerItem(allSellers, sellerId)
          : undefined;
      const matchedInvestor = investors.find(
        (i) => i.id === investorId || i.name.toLowerCase() === counterparty.trim().toLowerCase()
      );
      const matchedWorker = workers.find(
        (w) => w.id === workerId || w.name.toLowerCase() === counterparty.trim().toLowerCase()
      );
      const matchedCustomer =
        txCode === 'PJL' || txCode === 'PTG'
          ? customers.find(
              (c) =>
                c.id === customerId || c.name.toLowerCase() === counterparty.trim().toLowerCase()
            )
          : undefined;
      const matchedVendor =
        txCode !== 'PJL' &&
        txCode !== 'PTG' &&
        txCode !== 'MDL' &&
        txCode !== 'PMD' &&
        !isWageCategory
          ? vendors.find(
              (v) =>
                v.id === vendorId || v.name.toLowerCase() === counterparty.trim().toLowerCase()
            )
          : undefined;
      const matchedAsset =
        txCode === 'CPX'
          ? assets.find(
              (a) => a.id === assetId || a.name.toLowerCase() === productName.trim().toLowerCase()
            )
          : undefined;
      const matchedProduct =
        txCode !== 'CPX'
          ? products.find(
              (p) => p.id === productId || p.name.toLowerCase() === productName.trim().toLowerCase()
            )
          : undefined;
      const matchedPaymentMethod =
        paymentMethods.find((m) => m.id === paymentMethodId) ||
        paymentMethods.find((m) => m.name.toLowerCase() === paymentMethod.toLowerCase());
      const matchedPaymentStatus =
        paymentStatuses.find((s) => s.id === paymentStatusId) ||
        paymentStatuses.find((s) => s.name.toLowerCase() === paymentStatus.toLowerCase());
      const matchedUnit = findUnitItem(allUnits, satuanId, unit);

      const tx: Transaction = {
        id: `trx-${Date.now().toString(36)}`,
        txNumber: generateTxNumber(txCode, sameCodeCount, date),
        date,
        txCode,
        category: matchedCategory?.name || category || 'Umum',
        categoryId: matchedCategory?.id || '',
        salesChannel: txCode === 'PJL' ? matchedSalesType?.name || salesChannel : '',
        salesTypeId: txCode === 'PJL' ? matchedSalesType?.id || '' : '',
        ownerName:
          txCode === 'MDL' || txCode === 'PMD'
            ? matchedInvestor?.name || matchedOwner?.name || ownerName || 'Management'
            : matchedOwner?.name || ownerName || 'Management',
        ownerId: matchedOwner?.id || '',
        penjualId: txCode === 'PJL' ? matchedSeller?.id || sellerId || '' : '',
        sellerId: txCode === 'PJL' ? matchedSeller?.id || sellerId || '' : '',
        sellerName: txCode === 'PJL' ? matchedSeller?.name || sellerName || '' : '',
        investorId: txCode === 'MDL' || txCode === 'PMD' ? matchedInvestor?.id || investorId : '',
        workerId: isWageCategory ? matchedWorker?.id || workerId : '',
        customerId: matchedCustomer?.id || '',
        vendorId: matchedVendor?.id || '',
        counterparty: counterparty.trim() || 'Umum',
        description: description.trim().slice(0, 240),
        productName: matchedAsset?.name || matchedProduct?.name || productName || category,
        productId: matchedProduct?.id || '',
        assetId: matchedAsset?.id || '',
        quantity: preserveNumericPrecision(parsedQuantity, 4),
        satuanId: matchedUnit?.id || satuanId || '',
        unit: matchedUnit?.symbol || unit || kgUnitSymbol,
        unitPrice: preserveNumericPrecision(parsedUnitPrice, 4),
        total: computedTotal,
        paidAmount: effectivePaid,
        paymentStatus: matchedPaymentStatus?.name || paymentStatus,
        paymentStatusId: matchedPaymentStatus?.id || '',
        paymentMethod: matchedPaymentMethod?.name || paymentMethod,
        paymentMethodId: matchedPaymentMethod?.id || '',
        cycleId,
        notes: notes.trim().slice(0, 400),
        attachmentUrl: attachmentUrl.trim() || undefined,
        invoiceNumber:
          txCode === 'PJL' && computedTotal > 0
            ? generateInvoiceNumber(pjlCount, date, data.settings.invoicePrefix)
            : '',
        createdBy: userUid,
        createdAt: now,
        updatedAt: now,
      };

      await onSave(tx, true);
      resetForm();
    } finally {
      setSaving(false);
    }
  };

  const roleScopedTransactions = useMemo(() => {
    if (role === 'pengelola') {
      return data.transactions.filter((t) => t.txCode === 'PJL' || t.txCode === 'OPX');
    }
    return data.transactions;
  }, [data.transactions, role]);

  const searchableTxEntries = useMemo(() => {
    return roleScopedTransactions.map((t) => ({
      id: t.id,
      txNumber: t.txNumber,
      txCode: t.txCode,
      description: t.description,
      counterparty: t.counterparty,
      category: t.category,
      ownerName: t.ownerName,
      sellerName: t.sellerName || '',
      productName: t.productName || '',
      cycleId: t.cycleId,
      cycleName: cycleLabelMap.get(t.cycleId.toLowerCase()) || t.cycleId,
      paymentStatus: t.paymentStatus,
      paymentMethod: t.paymentMethod,
      invoiceNumber: t.invoiceNumber || '',
      notes: t.notes || '',
    }));
  }, [roleScopedTransactions, cycleLabelMap]);

  const txFuse = useMemo(
    () =>
      new Fuse(searchableTxEntries, {
        keys: [
          { name: 'txNumber', weight: 2 },
          { name: 'txCode', weight: 1.5 },
          { name: 'description', weight: 2 },
          { name: 'counterparty', weight: 2 },
          { name: 'sellerName', weight: 1.4 },
          { name: 'category', weight: 1.4 },
          { name: 'cycleId', weight: 1.4 },
          { name: 'cycleName', weight: 1.4 },
          { name: 'productName', weight: 1.2 },
          { name: 'ownerName', weight: 1 },
          { name: 'invoiceNumber', weight: 1.2 },
          { name: 'notes', weight: 0.8 },
        ],
        threshold: 0.34,
        ignoreLocation: true,
        minMatchCharLength: 2,
      }),
    [searchableTxEntries]
  );

  const visibleTransactions = useMemo(() => {
    // 1. Typo-tolerant Fuse.js + direct substring search
    let matchedSearchIds: Set<string> | null = null;
    if (debouncedSearch) {
      const qLower = debouncedSearch.toLowerCase();
      matchedSearchIds = new Set<string>();
      for (const entry of searchableTxEntries) {
        if (
          entry.txNumber.toLowerCase().includes(qLower) ||
          entry.txCode.toLowerCase().includes(qLower) ||
          entry.description.toLowerCase().includes(qLower) ||
          entry.counterparty.toLowerCase().includes(qLower) ||
          entry.category.toLowerCase().includes(qLower) ||
          entry.ownerName.toLowerCase().includes(qLower) ||
          entry.sellerName.toLowerCase().includes(qLower) ||
          entry.productName.toLowerCase().includes(qLower) ||
          entry.cycleId.toLowerCase().includes(qLower) ||
          entry.cycleName.toLowerCase().includes(qLower) ||
          entry.invoiceNumber.toLowerCase().includes(qLower) ||
          entry.notes.toLowerCase().includes(qLower)
        ) {
          matchedSearchIds.add(entry.id);
        }
      }
      if (debouncedSearch.length >= 2) {
        for (const res of txFuse.search(debouncedSearch)) {
          matchedSearchIds.add(res.item.id);
        }
      }
    }

    // Resolve selected Master Data references for accurate ID/name matching
    const selectedPaymentStatusMaster =
      filters.paymentStatus !== 'ALL'
        ? data.masterItems.find(
            (m) =>
              m.kind === 'paymentStatus' &&
              (m.id === filters.paymentStatus ||
                m.code.toLowerCase() === filters.paymentStatus.toLowerCase() ||
                m.name.toLowerCase() === filters.paymentStatus.toLowerCase())
          )
        : undefined;

    const selectedCycleMaster =
      filters.cycle !== 'ALL'
        ? data.masterItems.find(
            (m) =>
              m.kind === 'cycle' &&
              (m.code.toLowerCase() === filters.cycle.toLowerCase() ||
                m.id.toLowerCase() === filters.cycle.toLowerCase())
          )
        : undefined;

    // 2. Multi-Criteria AND Filter
    const filtered = roleScopedTransactions.filter((t) => {
      if (matchedSearchIds && !matchedSearchIds.has(t.id)) return false;

      if (filters.txType !== 'ALL' && t.txCode !== filters.txType) return false;

      if (filters.paymentStatus !== 'ALL') {
        if (filters.paymentStatus.startsWith('NORM:')) {
          const expected = filters.paymentStatus.slice(5);
          const actual = normalizePaymentStatus({
            status: t.status,
            paymentStatus: t.paymentStatus,
            invoiceStatus: t.invoiceStatus,
            totalAmount: t.total,
            paidAmount: t.paidAmount,
          });
          if (actual !== expected) return false;
        } else {
          const matchById = Boolean(
            t.paymentStatusId &&
              (t.paymentStatusId === filters.paymentStatus ||
                (selectedPaymentStatusMaster && t.paymentStatusId === selectedPaymentStatusMaster.id))
          );
          const matchByName = selectedPaymentStatusMaster
            ? t.paymentStatus.toLowerCase() === selectedPaymentStatusMaster.name.toLowerCase()
            : t.paymentStatus.toLowerCase() === filters.paymentStatus.toLowerCase();
          if (!matchById && !matchByName) return false;
        }
      }

      if (filters.cycle !== 'ALL') {
        const txCycleLower = (t.cycleId || '').toLowerCase();
        const targetLower = filters.cycle.toLowerCase();
        const matchesCycle =
          txCycleLower === targetLower ||
          (selectedCycleMaster &&
            (txCycleLower === selectedCycleMaster.code.toLowerCase() ||
              txCycleLower === selectedCycleMaster.id.toLowerCase() ||
              txCycleLower === selectedCycleMaster.name.toLowerCase()));
        if (!matchesCycle) return false;
      }

      if (filters.postingStatus !== 'ALL') {
        const posted = isTransactionPosted(t);
        if (filters.postingStatus === 'posted' && !posted) return false;
        if (filters.postingStatus === 'draft' && posted) return false;
      }

      if (!isWithinDateRange(t.date, filters.dateFrom, filters.dateTo)) return false;

      return true;
    });

    // 3. Client-side Sorting
    return filtered.sort((a, b) => {
      switch (filters.sortPreset) {
        case 'date_asc':
          return compareDates(a.date, b.date) || compareDates(a.createdAt, b.createdAt);
        case 'amount_desc':
          return compareNumbers(b.total, a.total) || compareDates(b.date, a.date);
        case 'amount_asc':
          return compareNumbers(a.total, b.total) || compareDates(b.date, a.date);
        case 'code_asc':
          return compareNatural(a.txNumber, b.txNumber);
        case 'code_desc':
          return compareNatural(b.txNumber, a.txNumber);
        case 'party_asc':
          return compareNatural(a.counterparty, b.counterparty) || compareDates(b.date, a.date);
        case 'party_desc':
          return compareNatural(b.counterparty, a.counterparty) || compareDates(b.date, a.date);
        case 'default':
        default:
          return compareDates(b.date, a.date) || compareDates(b.createdAt, a.createdAt);
      }
    });
  }, [
    roleScopedTransactions,
    searchableTxEntries,
    txFuse,
    debouncedSearch,
    filters,
    data.masterItems,
  ]);

  const activePeriodLabel = useMemo(() => {
    const parts: string[] = [];
    if (filters.dateFrom || filters.dateTo) {
      parts.push(`${filters.dateFrom || 'Awal'} s/d ${filters.dateTo || 'Sekarang'}`);
    }
    if (filters.txType !== 'ALL') parts.push(`Jenis: ${filters.txType}`);
    if (filters.cycle !== 'ALL') parts.push(`Siklus: ${filters.cycle}`);
    if (filters.paymentStatus !== 'ALL') parts.push(`Bayar: ${filters.paymentStatus}`);
    if (filters.postingStatus !== 'ALL') {
      parts.push(filters.postingStatus === 'posted' ? 'Status: Diposting' : 'Status: Draft');
    }
    return parts.length > 0 ? parts.join(' • ') : 'Semua Periode & Kriteria';
  }, [filters]);

  const mapTxForExport = (list: Transaction[]) =>
    list.map((t) => {
      const cycleName = cycleLabelMap.get(t.cycleId.toLowerCase());
      return {
        Tanggal: t.date,
        'No Transaksi': t.txNumber,
        'Kode Jenis': t.txCode,
        Kategori: t.category,
        Siklus: cycleName && cycleName !== t.cycleId ? `${t.cycleId} - ${cycleName}` : t.cycleId,
        'Pemilik / PIC': t.ownerName,
        Penjual: t.sellerName || '-',
        'Pihak / Pelanggan': t.counterparty,
        'Produk / Item': t.productName || '-',
        Deskripsi: t.description,
        Kuantitas: Number(t.quantity) || 0,
        Satuan: t.unit,
        'Harga Satuan (Rp)': Number(t.unitPrice) || 0,
        'Total (Rp)': Number(t.total) || 0,
        'Dibayar (Rp)': Number(t.paidAmount) || 0,
        'Sisa Tagihan (Rp)': Math.max(0, (Number(t.total) || 0) - (Number(t.paidAmount) || 0)),
        'Status Bayar': t.paymentStatus,
        Metode: t.paymentMethod,
        'Status Jurnal': isTransactionPosted(t) ? 'Diposting' : 'Draft',
        'No Invoice': t.invoiceNumber || '-',
        Catatan: t.notes || '',
      };
    });

  const handleExportFilteredTx = () =>
    exportDatasetToExcel('Daftar_Transaksi', 'Transaksi', mapTxForExport(visibleTransactions));

  const handleExportAllTx = () =>
    exportDatasetToExcel('Daftar_Transaksi_Semua', 'Transaksi', mapTxForExport(roleScopedTransactions));

  const handlePrintTransactionsTable = () => {
    const totalSum = visibleTransactions.reduce((s, t) => s + (Number(t.total) || 0), 0);
    const totalPaid = visibleTransactions.reduce((s, t) => s + (Number(t.paidAmount) || 0), 0);
    const totalUnpaid = visibleTransactions.reduce(
      (s, t) => s + Math.max(0, (Number(t.total) || 0) - (Number(t.paidAmount) || 0)),
      0
    );
    openPrintPreview({
      title: 'Laporan Daftar Transaksi Keuangan',
      subtitle: `${visibleTransactions.length} transaksi sesuai filter aktif`,
      periodLabel: activePeriodLabel,
      paperSize: 'A4',
      orientation: 'landscape',
      mode: 'table',
      summaryCards: [
        { label: 'Jumlah Transaksi', value: `${formatNumber(visibleTransactions.length, 0)} entri` },
        { label: 'Total Nominal', value: formatIDR(totalSum), emphasis: 'positive' },
        { label: 'Total Dibayar', value: formatIDR(totalPaid) },
        {
          label: 'Sisa Belum Lunas',
          value: formatIDR(totalUnpaid),
          emphasis: totalUnpaid > 0 ? 'accent' : 'normal',
        },
      ],
      columns: [
        { key: 'date', label: 'Tanggal', width: '9%' },
        { key: 'txNumber', label: 'No. Transaksi', width: '13%' },
        { key: 'codeCat', label: 'Kode & Kategori', width: '15%' },
        { key: 'party', label: 'Pihak / Penjual', width: '18%' },
        { key: 'desc', label: 'Deskripsi', width: '18%' },
        { key: 'qty', label: 'Qty', align: 'right', numeric: true, width: '8%' },
        { key: 'total', label: 'Total (Rp)', align: 'right', numeric: true, width: '11%' },
        { key: 'status', label: 'Status', width: '8%' },
      ],
      rows: visibleTransactions.map((t) => ({
        date: formatDateID(t.date),
        txNumber: t.txNumber,
        codeCat: `${t.txCode} · ${t.category}`,
        party: t.sellerName ? `${t.counterparty} (Sales: ${t.sellerName})` : t.counterparty,
        desc: t.description,
        qty: `${formatNumber(t.quantity, 1)} ${t.unit}`,
        total: formatIDR(t.total),
        status: `${t.paymentStatus} (${t.paymentMethod})`,
      })),
      totals: [
        { label: 'Total Nilai Transaksi', value: formatIDR(totalSum), emphasis: 'positive' },
        { label: 'Total Dibayar', value: formatIDR(totalPaid) },
        {
          label: 'Total Sisa Tagihan',
          value: formatIDR(totalUnpaid),
          emphasis: totalUnpaid > 0 ? 'accent' : 'normal',
        },
      ],
      signatures: {
        leftTitle: 'Dibuat Oleh',
        leftName: userName,
        rightTitle: 'Disetujui Oleh',
      },
    });
  };

  const handlePrintTransactionDetail = (t: Transaction) => {
    const remaining = Math.max(0, (Number(t.total) || 0) - (Number(t.paidAmount) || 0));
    const cycleName = cycleLabelMap.get(t.cycleId.toLowerCase());
    openPrintPreview({
      title: 'Bukti Transaksi Keuangan',
      subtitle: `${t.txCode} • ${t.txNumber}`,
      periodLabel: formatDateID(t.date),
      paperSize: 'A5',
      orientation: 'portrait',
      mode: 'detail',
      detailFields: [
        { label: 'Nomor Transaksi', value: t.txNumber, mono: true },
        { label: 'Tanggal Transaksi', value: formatDateID(t.date), mono: true },
        { label: 'Jenis & Kategori', value: `${t.txCode} — ${t.category}` },
        { label: 'Siklus Produksi', value: cycleName ? `${t.cycleId} (${cycleName})` : t.cycleId },
        { label: 'Pihak / Pelanggan', value: t.counterparty },
        { label: 'Pemilik / PIC', value: t.ownerName },
        ...(t.sellerName ? [{ label: 'Penjual / Sales', value: t.sellerName }] : []),
        ...(t.invoiceNumber ? [{ label: 'Nomor Invoice', value: t.invoiceNumber, mono: true }] : []),
        { label: 'Status Pembayaran', value: t.paymentStatus },
        { label: 'Metode Pembayaran', value: t.paymentMethod },
      ],
      columns: [
        { key: 'item', label: 'Item / Deskripsi' },
        { key: 'qty', label: 'Qty', align: 'right', numeric: true },
        { key: 'price', label: 'Harga Satuan', align: 'right', numeric: true },
        { key: 'subtotal', label: 'Subtotal', align: 'right', numeric: true },
      ],
      rows: [
        {
          item: `${t.productName || t.category} — ${t.description}`,
          qty: `${formatNumber(t.quantity, 1)} ${t.unit}`,
          price: formatIDR(t.unitPrice),
          subtotal: formatIDR(t.total),
        },
      ],
      totals: [
        { label: 'Total Transaksi', value: formatIDR(t.total), emphasis: 'positive' },
        { label: 'Jumlah Dibayar', value: formatIDR(t.paidAmount) },
        {
          label: 'Sisa Tagihan',
          value: formatIDR(remaining),
          emphasis: remaining > 0 ? 'accent' : 'normal',
        },
      ],
      notes: t.notes || undefined,
      signatures: {
        leftTitle: 'Dibuat Oleh',
        leftName: userName,
        rightTitle: 'Penerima / Disetujui Oleh',
        rightName: t.counterparty || undefined,
      },
    });
  };

  return (
    <div className="space-y-6">
      {/* 1. Structured 3-Section macOS Card: Catat Transaksi Baru */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#0F1F17] border border-slate-200/70 dark:border-[#1E3328] rounded-2xl p-6 space-y-6 shadow-[0_2px_16px_rgba(15,23,42,0.03)]"
      >
        {/* Card Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-200/70 dark:border-[#1E3328]">
          <div>
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Catat Transaksi Baru
            </h2>
            <p className="text-xs text-slate-500 dark:text-[#96B09F] mt-0.5">
              {role === 'pengelola'
                ? 'Akses Pengelola: Penjualan (PJL) dan Biaya Operasional Harian (OPX) — tersinkron Master Data'
                : 'Tersinkronisasi penuh ke Master Data (Single Source of Truth), Jurnal Umum & Dashboard'}
            </p>
          </div>
          <span className="self-start sm:self-auto inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-[#0B5D2A]/20 text-[11px] font-semibold text-[#1A4D3E] dark:text-[#86EFAC]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1A4D3E] dark:bg-[#86EFAC]" />
            Auto-Sync Master Data
          </span>
        </div>

        {/* Seksi 1 — Identitas & Pihak */}
        <section className="space-y-3.5">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-md bg-emerald-50 dark:bg-[#0B5D2A]/25 text-[#1A4D3E] dark:text-[#86EFAC] text-[11px] font-bold flex items-center justify-center">
              1
            </span>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-[#B8CEC0]">
              Identitas & Pihak
            </h3>
          </div>

          <div
            className={`grid grid-cols-1 sm:grid-cols-2 ${
              txCode === 'PJL' ? 'lg:grid-cols-3 xl:grid-cols-6' : 'lg:grid-cols-5'
            } gap-4`}
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Tanggal
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F6F8F7] dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white focus:border-[#1A4D3E] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Jenis Transaksi (Kode)
              </label>
              <SearchableDropdown
                value={txCode}
                onChange={(v) => handleCodeChange(v as TxCode)}
                searchPlaceholder="Cari kode transaksi..."
                options={allowedCodes.map((c) => ({
                  value: c.code,
                  label: c.label,
                  badge: c.code,
                }))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Kategori
              </label>
              <SearchableDropdown
                value={category}
                onChange={handleCategoryChange}
                searchPlaceholder="Cari kategori..."
                options={codeCategories.map((c) => ({
                  value: c.name,
                  label: c.name,
                  badge: String(c.meta.txCode || c.code),
                }))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Siklus Produksi
              </label>
              <SearchableDropdown
                value={cycleId}
                onChange={setCycleId}
                searchPlaceholder="Cari siklus..."
                options={cycles.map((c) => ({
                  value: c.code,
                  label: c.name,
                  badge: c.code,
                }))}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Pemilik / PIC
              </label>
              <SearchableDropdown
                value={ownerName}
                onChange={handleOwnerChange}
                searchPlaceholder="Cari pemilik..."
                options={
                  owners.length > 0
                    ? owners.map((o) => ({
                        value: o.name,
                        label: o.name,
                        badge: String(o.meta.roleTitle || o.code),
                      }))
                    : [{ value: 'Management', label: 'Management' }]
                }
              />
            </div>

            {txCode === 'PJL' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                  Penjual
                </label>
                <SearchableDropdown
                  value={sellerId}
                  onChange={handleSellerChange}
                  placeholder="Pilih Penjual..."
                  searchPlaceholder="Cari penjual (PNJ-...)..."
                  emptyLabel="Belum ada penjual aktif di Master Data → Penjual"
                  options={sellerOptions}
                />
              </div>
            )}
          </div>
        </section>

        {/* Seksi 2 — Detail Penjualan & Item */}
        <section className="space-y-3.5 pt-5 border-t border-slate-200/70 dark:border-[#1E3328]">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-md bg-emerald-50 dark:bg-[#0B5D2A]/25 text-[#1A4D3E] dark:text-[#86EFAC] text-[11px] font-bold flex items-center justify-center">
              2
            </span>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-[#B8CEC0]">
              Detail Penjualan & Item
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {txCode === 'PJL' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                  Jenis Penjualan
                </label>
                <SearchableDropdown
                  value={salesChannel}
                  onChange={handleSalesChannelChange}
                  searchPlaceholder="Cari jenis penjualan..."
                  options={salesTypes.map((st) => ({
                    value: st.name,
                    label: st.name,
                    subtitle: `${formatIDR(Number(st.meta.defaultPrice || 0))}/${kgUnitSymbol}`,
                  }))}
                />
              </div>
            )}

            <SearchableSelect
              label={
                txCode === 'PJL' || txCode === 'PTG'
                  ? 'Pelanggan'
                  : txCode === 'MDL' || txCode === 'PMD'
                    ? 'Pemodal'
                    : isWageCategory
                      ? 'Pekerja'
                      : 'Vendor / Pihak Terkait'
              }
              placeholder={
                txCode === 'PJL' || txCode === 'PTG'
                  ? 'Pilih pelanggan...'
                  : 'Pilih pihak terkait...'
              }
              value={counterparty}
              onChange={handleCounterpartySelect}
              options={counterpartyOptions}
              allowCustom
            />

            <SearchableSelect
              label={txCode === 'CPX' ? 'Nama Aset CAPEX' : 'Produk / Item'}
              placeholder={txCode === 'CPX' ? 'Pilih aset CAPEX...' : 'Pilih produk / item...'}
              value={productName}
              onChange={handleProductSelect}
              options={productOptions}
              allowCustom
            />

            <div className={txCode === 'PJL' ? '' : 'sm:col-span-2'}>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Deskripsi Transaksi
              </label>
              <input
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Penjualan panen pagi ke Bandar Caringin"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F6F8F7] dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1A4D3E] transition-colors"
              />
            </div>
          </div>

          {/* Info Parameter & Detail Vendor / Pelanggan (Otomatis dari DataSyncContext) */}
          {selectedVendorObj && (selectedVendorObj.meta.parameter || selectedVendorObj.meta.specialty || selectedVendorObj.meta.detail || selectedVendorObj.meta.description) && (
            <div className="rounded-xl bg-[#F4F8F5] dark:bg-[#0C1D15] border border-[#D4E4DA] dark:border-[#1F3A2B] px-3.5 py-2.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#0B5D2A] text-white font-semibold text-[11px]">
                {String(selectedVendorObj.meta.parameter || selectedVendorObj.meta.specialty || 'Vendor')}
              </span>
              <span className="font-mono text-[11px] text-[#54675B] dark:text-[#96B09F]">
                {selectedVendorObj.code}
              </span>
              {(selectedVendorObj.meta.detail || selectedVendorObj.meta.description) && (
                <span className="text-[#3C5043] dark:text-[#C5DACD] truncate max-w-2xl">
                  · {String(selectedVendorObj.meta.detail || selectedVendorObj.meta.description)}
                </span>
              )}
            </div>
          )}

          {selectedCustomerObj && (selectedCustomerObj.meta.parameter || selectedCustomerObj.meta.channel || selectedCustomerObj.meta.detail || selectedCustomerObj.meta.description) && (
            <div className="rounded-xl bg-[#F4F8F5] dark:bg-[#0C1D15] border border-[#D4E4DA] dark:border-[#1F3A2B] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#0B5D2A] text-white font-semibold text-[11px]">
                  {String(selectedCustomerObj.meta.parameter || selectedCustomerObj.meta.channel || 'Pelanggan')}
                </span>
                <span className="font-mono text-[11px] text-[#54675B] dark:text-[#96B09F]">
                  {selectedCustomerObj.code}
                </span>
                {(selectedCustomerObj.meta.detail || selectedCustomerObj.meta.description) && (
                  <span className="text-[#3C5043] dark:text-[#C5DACD] truncate max-w-xl">
                    · {String(selectedCustomerObj.meta.detail || selectedCustomerObj.meta.description)}
                  </span>
                )}
              </div>
              {suggestedCustomerSalesType && Number(suggestedCustomerSalesType.meta.defaultPrice || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => handleSalesChannelChange(suggestedCustomerSalesType.name)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FEF6EC] dark:bg-[#23190B] hover:bg-[#FDEBD3] border border-[#F0C88F] dark:border-[#5E3E14] text-[#9A5810] dark:text-[#F5B971] text-[11px] font-semibold transition-colors shrink-0"
                >
                  Saran Harga ({suggestedCustomerSalesType.name}):{' '}
                  <span className="font-mono tabular-nums font-bold">
                    {formatIDR(Number(suggestedCustomerSalesType.meta.defaultPrice || 0))}/{kgUnitSymbol}
                  </span>
                </button>
              )}
            </div>
          )}
        </section>

        {/* Seksi 3 — Kuantitas & Pembayaran */}
        <section className="space-y-3.5 pt-5 border-t border-slate-200/70 dark:border-[#1E3328]">
          <div className="flex items-center gap-2">
            <span className="w-5 h-5 rounded-md bg-emerald-50 dark:bg-[#0B5D2A]/25 text-[#1A4D3E] dark:text-[#86EFAC] text-[11px] font-bold flex items-center justify-center">
              3
            </span>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-[#B8CEC0]">
              Kuantitas & Pembayaran
            </h3>
          </div>

          <div
            className={`grid grid-cols-2 sm:grid-cols-3 ${
              currentStatusGroup === 'partial' ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
            } gap-4`}
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Kuantitas
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                required
                placeholder={quantityPlaceholder}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white focus:border-[#1A4D3E] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Satuan
              </label>
              <SearchableDropdown
                value={satuanId}
                onChange={handleUnitChange}
                placeholder="Pilih satuan..."
                searchPlaceholder="Cari satuan..."
                options={unitOptions}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Harga Satuan
              </label>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                required
                placeholder={currencyPlaceholder}
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#F6F8F7] dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white focus:border-[#1A4D3E] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Status Bayar
              </label>
              <SearchableDropdown
                value={paymentStatus}
                onChange={handlePaymentStatusChange}
                searchPlaceholder="Cari status bayar..."
                options={paymentStatusOptions}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                Metode
              </label>
              <SearchableDropdown
                value={paymentMethod}
                onChange={handlePaymentMethodChange}
                searchPlaceholder="Cari metode..."
                options={paymentMethodOptions}
              />
            </div>

            {currentStatusGroup === 'partial' && (
              <div>
                <label className="block text-xs font-semibold text-amber-700 dark:text-amber-300 mb-1.5">
                  Nominal Dibayar
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  max={computedTotal}
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  placeholder={computedTotal > 0 ? String(computedTotal) : currencyPlaceholder}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-amber-50/70 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                />
              </div>
            )}
          </div>
        </section>

        {/* Lampiran Bukti Google Drive (Opsional) */}
        <DriveAttachmentField
          label="Lampiran Bukti Transfer / Nota (URL Google Drive, Opsional)"
          value={attachmentUrl}
          onChange={setAttachmentUrl}
          driveFolderUrl={data.settings.driveFolderUrl}
        />

        {/* Footer Bar Form */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pt-5 border-t border-slate-200/70 dark:border-[#1E3328]">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Catatan tambahan / bukti transfer (opsional)..."
            className="flex-1 px-4 py-2.5 text-sm bg-[#F6F8F7] dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#1A4D3E] transition-colors"
          />

          <div className="flex flex-wrap items-center justify-end gap-3 shrink-0">
            <div className="bg-emerald-50 dark:bg-[#0B5D2A]/20 text-[#1A4D3E] dark:text-[#86EFAC] rounded-xl px-4 py-2.5 flex items-center gap-3 border border-emerald-200/60 dark:border-[#1E3328]">
              <span className="text-xs font-medium opacity-85">Total Transaksi</span>
              <span className="text-base font-bold font-mono tabular-nums">
                {formatIDR(computedTotal)}
              </span>
            </div>

            <RippleButton
              type="submit"
              disabled={saving}
              className="!bg-[#1A4D3E] hover:!bg-[#143D31] text-white !rounded-full px-6 py-3 text-sm shadow-[0_6px_18px_rgba(26,77,62,0.22)] whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              {saving ? 'Menyimpan...' : 'Simpan Transaksi'}
            </RippleButton>
          </div>
        </div>
      </form>

      {/* 2. Advanced Filter Panel — Daftar Transaksi */}
      <div className="space-y-4">
        <TransactionFilterPanel
          filters={filters}
          onChange={setFilters}
          onReset={handleResetFilters}
          filteredCount={visibleTransactions.length}
          totalCount={roleScopedTransactions.length}
          role={role}
        />

        {/* 3. Transaction History Table */}
        <div className="bg-white dark:bg-[#0F1F17] border border-slate-200/70 dark:border-[#1E3328] rounded-2xl overflow-hidden shadow-[0_2px_16px_rgba(15,23,42,0.03)]">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200/70 dark:border-[#1E3328] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Daftar Transaksi Keuangan
              </h3>
              <p className="text-xs text-slate-500 dark:text-[#96B09F]">
                Menampilkan {formatNumber(visibleTransactions.length, 0)} dari{' '}
                {formatNumber(roleScopedTransactions.length, 0)} transaksi
              </p>
            </div>
            <ExcelToolbarMenu
              importSchema={txImportSchema}
              allowImport={role === 'management' || role === 'pengelola'}
              onExportFiltered={handleExportFilteredTx}
              onExportAll={handleExportAllTx}
              filteredCount={visibleTransactions.length}
              totalCount={roleScopedTransactions.length}
              onPrint={handlePrintTransactionsTable}
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50/90 dark:bg-[#0B1711] border-b border-slate-200/70 dark:border-[#1E3328] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#96B09F]">
                <tr>
                  <th className="px-4 py-3">Tanggal & ID</th>
                  <th className="px-4 py-3">Kode · Kategori</th>
                  <th className="px-4 py-3">Penjual & Pihak</th>
                  <th className="px-4 py-3 text-right">Qty</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <motion.tbody
                key={`${filters.txType}-${filters.paymentStatus}-${filters.cycle}-${filters.postingStatus}-${filters.dateFrom}-${filters.dateTo}-${filters.sortPreset}-${debouncedSearch}`}
                variants={STAGGER_CONTAINER}
                initial="hidden"
                animate="visible"
                className="divide-y divide-slate-200/60 dark:divide-[#1E3328]"
              >
                {visibleTransactions.map((t) => {
                  const statusMeta = getPaymentStatusMeta({
                    status: t.invoiceStatus === 'LUNAS' ? 'LUNAS' : t.paymentStatus,
                    totalAmount: t.total,
                    paidAmount: t.paidAmount,
                    remainingAmount: Math.max(0, t.total - t.paidAmount),
                  });
                  const cycleName = cycleLabelMap.get(t.cycleId.toLowerCase());
                  const isPosted = isTransactionPosted(t);
                  const rowIsActive = t.isActive !== false;

                  return (
                    <motion.tr
                      key={t.id}
                      variants={STAGGER_ITEM}
                      onClick={() => setSelectedTxId(t.id)}
                      className={`group cursor-pointer hover:bg-slate-50/90 dark:hover:bg-[#13261C] transition-colors ${
                        rowIsActive ? '' : 'opacity-65'
                      }`}
                    >
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-white tabular-nums">
                          {formatDateID(t.date)}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-[#96B09F]">
                          {t.txNumber}
                        </div>
                        {t.invoiceId && t.invoiceNumber && (
                          <div className="text-[10px] font-mono font-semibold text-[#0B5D2A] dark:text-[#86EFAC] mt-0.5">
                            INV Gabungan: {t.invoiceNumber}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#1A4D3E] dark:text-[#86EFAC]">
                            {t.txCode}
                          </span>
                          <span className="text-slate-300 dark:text-[#2A4235]">·</span>
                          <span className="text-xs font-medium text-slate-700 dark:text-[#D1E3D8]">
                            {t.category}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#96B09F] mt-0.5">
                          {cycleName && cycleName !== t.cycleId
                            ? `${t.cycleId} · ${cycleName}`
                            : t.cycleId}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 max-w-sm">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {t.sellerName ? (
                            <>
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1A4D3E] dark:text-[#86EFAC] shrink-0">
                                <UserCheck className="w-3 h-3" />
                                {t.sellerName}
                              </span>
                              <span className="text-slate-300 dark:text-[#2A4235]">·</span>
                              <span className="font-medium text-slate-900 dark:text-white truncate">
                                {t.counterparty}
                              </span>
                            </>
                          ) : (
                            <span className="font-medium text-slate-900 dark:text-white truncate">
                              {t.counterparty}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                          <span className="text-xs text-slate-500 dark:text-[#96B09F] truncate">
                            {t.description}
                          </span>
                          {t.attachmentUrl && (
                            <span onClick={(e) => e.stopPropagation()} className="shrink-0">
                              <AttachmentBadgeLink url={t.attachmentUrl} label="Bukti" />
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-[#D1E3D8] whitespace-nowrap">
                        {formatQty(t.quantity)} {t.unit}
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                        {formatIDR(t.total)}
                      </td>

                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${statusMeta.badgeClass}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                          {statusMeta.label}
                        </span>
                        <div className="text-[11px] text-slate-500 dark:text-[#96B09F] mt-1 flex items-center gap-1.5">
                          <span>{t.paymentMethod}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              isPosted
                                ? 'text-[#0B5D2A] dark:text-[#86EFAC] font-medium'
                                : 'text-amber-700 dark:text-amber-300 font-medium'
                            }
                          >
                            {isPosted ? 'Diposting' : 'Draft'}
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <RowActionMenu
                          itemLabel={`${t.txNumber} — ${t.description}`}
                          isActive={rowIsActive}
                          canEdit={true}
                          canToggleActive={role === 'management'}
                          canDelete={role === 'management'}
                          deleteWarning={`Anda yakin ingin menghapus transaksi "${t.txNumber}"? Jurnal dan rekap keuangan terkait akan ikut disesuaikan secara otomatis.`}
                          onPrintDetail={() => handlePrintTransactionDetail(t)}
                          printDetailLabel="Cetak Bukti"
                          extraActions={
                            onUpdateStatus && t.txCode !== 'REK'
                              ? [
                                  {
                                    label: 'Ubah Status Pembayaran',
                                    icon: <CheckCircle2 className="w-4 h-4" />,
                                    tone: 'green',
                                    onClick: () => setStatusModalTx(t),
                                  },
                                ]
                              : undefined
                          }
                          onEdit={() => setSelectedTxId(t.id)}
                          onToggleActive={
                            role === 'management'
                              ? () => handleToggleTransactionActive(t)
                              : undefined
                          }
                          onDelete={role === 'management' ? () => onDelete(t.id) : undefined}
                        />
                      </td>
                    </motion.tr>
                  );
                })}

                {visibleTransactions.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-6">
                      <FilterEmptyState
                        title="Tidak ada transaksi ditemukan"
                        description={
                          roleScopedTransactions.length === 0
                            ? 'Belum ada data transaksi tercatat. Gunakan form di atas untuk menambahkan transaksi baru.'
                            : 'Tidak ada transaksi yang sesuai dengan filter atau pencarian saat ini.'
                        }
                        onReset={roleScopedTransactions.length > 0 ? handleResetFilters : undefined}
                      />
                    </td>
                  </tr>
                )}
              </motion.tbody>
            </table>
          </div>
        </div>
      </div>

      {/* 3. macOS Popup Detail & Inline Edit Modal */}
      <TransactionDetailModal
        transaction={selectedTransaction}
        open={Boolean(selectedTransaction)}
        data={data}
        role={role}
        onClose={() => setSelectedTxId(null)}
        onSave={onSave}
        onOpenStatusModal={onUpdateStatus ? (tx) => setStatusModalTx(tx) : undefined}
        onDelete={role === 'management' ? onDelete : undefined}
      />

      {/* 4. Atomic Quick Payment Status Modal */}
      {onUpdateStatus && (
        <QuickPaymentStatusModal
          transaction={statusModalTx}
          open={Boolean(statusModalTx)}
          paymentMethods={data.masterItems}
          driveFolderUrl={data.settings.driveFolderUrl}
          onClose={() => setStatusModalTx(null)}
          onSubmit={onUpdateStatus}
        />
      )}
    </div>
  );
}
