import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  Calendar,
  Check,
  CreditCard,
  FileText,
  Layers,
  Package,
  Pencil,
  Receipt,
  Trash2,
  User,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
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
  formatQty,
  generateInvoiceNumber,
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
import { getPaymentStatusMeta } from '../utils/paymentStatusHelper';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { SPRING_TACTILE } from '../utils/motion';
import { useDataSync } from '../context/DataSyncContext';
import { SearchableDropdown, type SearchableOption } from './SearchableDropdown';
import { SearchableSelect } from './SearchableSelect';
import { RippleButton } from './RippleButton';
import { notify } from './ToastHost';
import { AttachmentBadgeLink, DriveAttachmentField } from './DriveAttachmentField';

interface TransactionDetailModalProps {
  transaction: Transaction | null;
  open: boolean;
  data: WorkspaceData;
  role: Role;
  onClose: () => void;
  onSave: (tx: Transaction, isNew: boolean) => Promise<void>;
  onOpenStatusModal?: (tx: Transaction) => void;
  onDelete?: (id: string) => Promise<void>;
}

const EASE_OUT_MAC = [0.22, 1, 0.36, 1] as const;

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

export function TransactionDetailModal({
  transaction,
  open,
  data,
  role,
  onClose,
  onSave,
  onOpenStatusModal,
  onDelete,
}: TransactionDetailModalProps) {
  useBodyScrollLock(open);
  const { currencyPlaceholder, quantityPlaceholder } = useDataSync();

  const [mode, setMode] = useState<'view' | 'edit'>('view');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Edit form fields
  const [date, setDate] = useState('');
  const [txCode, setTxCode] = useState<TxCode>('PJL');
  const [categoryId, setCategoryId] = useState('');
  const [category, setCategory] = useState('');
  const [salesTypeId, setSalesTypeId] = useState('');
  const [salesChannel, setSalesChannel] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [sellerId, setSellerId] = useState('');
  const [sellerName, setSellerName] = useState('');
  const [investorId, setInvestorId] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [productId, setProductId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [productName, setProductName] = useState('');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [satuanId, setSatuanId] = useState('');
  const [unit, setUnit] = useState('Kg');
  const [unitPrice, setUnitPrice] = useState('0');
  const [paymentStatusId, setPaymentStatusId] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Lunas');
  const [paidAmount, setPaidAmount] = useState('0');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Transfer');
  const [cycleId, setCycleId] = useState('');
  const [notes, setNotes] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');

  // Master Data collections
  const masterIndex = useMemo(
    () => buildMasterDataIndex(data.masterItems),
    [data.masterItems]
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

  // Active Sellers sourced EXCLUSIVELY from Master Data → Penjual (tenants/{tenantId}/sellers)
  const sellerOptions = useMemo<SearchableOption[]>(() => {
    const opts: SearchableOption[] = activeSellers.map((s) => ({
      value: s.id,
      label: s.name,
      subtitle: `${s.roleLabel || 'Penjual'}${s.phone ? ` · ${s.phone}` : ''}`,
      badge: s.code,
      keywords: `penjual sales ${s.name} ${s.code} ${s.roleLabel || ''}`,
    }));

    // Preserve historical seller if inactive or legacy
    if (sellerId && !opts.some((o) => o.value === sellerId)) {
      const inactiveSeller = findSellerItem(allSellers, sellerId);
      if (inactiveSeller) {
        opts.unshift({
          value: inactiveSeller.id,
          label: inactiveSeller.name,
          subtitle: 'Nonaktif (Data Historis)',
          badge: inactiveSeller.code,
        });
      } else if (sellerName) {
        opts.unshift({
          value: sellerId,
          label: sellerName,
          subtitle: 'Data Historis',
        });
      }
    }
    return opts;
  }, [activeSellers, allSellers, sellerId, sellerName]);

  // Hydrate edit state whenever modal opens or transaction changes
  useEffect(() => {
    if (!open || !transaction) return;
    setMode('view');
    setConfirmDelete(false);
    setDate(transaction.date);
    setTxCode(transaction.txCode);
    setCategoryId(transaction.categoryId || '');
    setCategory(transaction.category);
    setSalesTypeId(transaction.salesTypeId || '');
    setSalesChannel(transaction.salesChannel || '');
    setOwnerId(transaction.ownerId || '');
    setOwnerName(transaction.ownerName);
    setSellerId(transaction.penjualId || transaction.sellerId || '');
    setSellerName(transaction.sellerName || '');
    setInvestorId(transaction.investorId || '');
    setWorkerId(transaction.workerId || '');
    setCustomerId(transaction.customerId || '');
    setVendorId(transaction.vendorId || '');
    setCounterparty(transaction.counterparty || '');
    setProductId(transaction.productId || '');
    setAssetId(transaction.assetId || '');
    setProductName(transaction.productName || '');
    setDescription(transaction.description || '');
    setQuantity(String(transaction.quantity));
    const matchedUnit = findUnitItem(allUnits, transaction.satuanId, transaction.unit);
    setSatuanId(matchedUnit?.id || transaction.satuanId || '');
    setUnit(matchedUnit?.symbol || transaction.unit || kgUnitSymbol);
    setUnitPrice(String(transaction.unitPrice));
    setPaymentStatusId(transaction.paymentStatusId || '');
    setPaymentStatus(transaction.paymentStatus);
    setPaidAmount(String(transaction.paidAmount));
    setPaymentMethodId(transaction.paymentMethodId || '');
    setPaymentMethod(transaction.paymentMethod);
    setCycleId(transaction.cycleId);
    setNotes(transaction.notes || '');
    setAttachmentUrl(transaction.attachmentUrl || '');
  }, [open, transaction, allUnits, kgUnitSymbol]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !deleting) {
        if (mode === 'edit') {
          setMode('view');
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, mode, saving, deleting, onClose]);

  const codeCategories = useMemo(() => {
    const matched = categories.filter((c) => c.meta.txCode === txCode);
    return matched.length > 0 ? matched : categories;
  }, [categories, txCode]);

  const isWageCategory = useMemo(() => {
    const lower = category.toLowerCase();
    return lower.includes('upah') || lower.includes('gaji') || txCode === 'KSB';
  }, [category, txCode]);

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

  const parsedQuantity = parseLocalizedDecimal(quantity, 0);
  const parsedUnitPrice = parseLocalizedDecimal(unitPrice, 0);
  const computedTotal = Math.max(0, preserveNumericPrecision(parsedQuantity * parsedUnitPrice, 4));
  const currentStatusGroup = useMemo(
    () => classifyPaymentStatus(paymentStatus, paymentStatusId, masterIndex),
    [paymentStatus, paymentStatusId, masterIndex]
  );

  // Handlers inside Edit Mode
  const handleCodeChange = (nextCode: TxCode) => {
    setTxCode(nextCode);
    const firstCat = categories.find((c) => c.meta.txCode === nextCode) || categories[0];
    if (firstCat) {
      setCategoryId(firstCat.id);
      setCategory(firstCat.name);
    }
    if (nextCode === 'PJL') {
      const firstSt = salesTypes[0];
      if (!salesChannel && firstSt) {
        setSalesTypeId(firstSt.id);
        setSalesChannel(firstSt.name);
      }
    } else {
      setSalesTypeId('');
      setSalesChannel('');
      setSellerId('');
      setSellerName('');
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
    }
  };

  const handleSellerChange = (nextSellerId: string) => {
    setSellerId(nextSellerId);
    const matched = findSellerItem(allSellers, nextSellerId);
    setSellerName(matched?.name || '');
  };

  const handleOwnerChange = (val: string) => {
    setOwnerName(val);
    const matched = owners.find((o) => o.name === val);
    setOwnerId(matched?.id || '');
  };

  const handleCounterpartySelect = (val: string) => {
    setCounterparty(val);
    const lower = val.trim().toLowerCase();
    if (txCode === 'PJL' || txCode === 'PTG') {
      const matchedCustomer = customers.find((c) => c.name.toLowerCase() === lower);
      setCustomerId(matchedCustomer?.id || '');
      setVendorId('');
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
        }
        if (matchedProduct.meta.defaultPrice) {
          setUnitPrice(String(matchedProduct.meta.defaultPrice));
        }
      }
    }
  };

  const handleUnitChange = (nextSatuanId: string) => {
    setSatuanId(nextSatuanId);
    const matched = findUnitItem(allUnits, nextSatuanId);
    if (matched) setUnit(matched.symbol);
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

  const handleSubmitEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!transaction) return;
    if (!description.trim()) {
      notify.error('Deskripsi transaksi wajib diisi.');
      return;
    }
    if (parsedQuantity <= 0) {
      notify.error('Kuantitas harus lebih besar dari 0.');
      return;
    }
    setSaving(true);
    try {
      const now = new Date().toISOString();
      const statusGroup = classifyPaymentStatus(paymentStatus, paymentStatusId, masterIndex);
      const effectivePaid =
        statusGroup === 'settled'
          ? computedTotal
          : statusGroup === 'unpaid'
            ? 0
            : Math.min(
                computedTotal,
                Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(paidAmount, 0), 4))
              );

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
      const matchedMethod =
        paymentMethods.find((m) => m.id === paymentMethodId) ||
        paymentMethods.find((m) => m.name.toLowerCase() === paymentMethod.toLowerCase());
      const matchedStatus =
        paymentStatuses.find((s) => s.id === paymentStatusId) ||
        paymentStatuses.find((s) => s.name.toLowerCase() === paymentStatus.toLowerCase());
      const matchedUnit = findUnitItem(allUnits, satuanId, unit);

      const pjlCount = data.transactions.filter((t) => t.txCode === 'PJL').length + 1;

      const updated: Transaction = {
        ...transaction,
        date,
        txCode,
        category: matchedCategory?.name || category || 'Umum',
        categoryId: matchedCategory?.id || transaction.categoryId || '',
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
        remainingAmount: Math.max(0, computedTotal - effectivePaid),
        paymentStatus: matchedStatus?.name || paymentStatus,
        paymentStatusId: matchedStatus?.id || '',
        status:
          computedTotal === 0
            ? 'GRATIS'
            : statusGroup === 'settled' || effectivePaid >= computedTotal
              ? 'LUNAS'
              : effectivePaid > 0
                ? 'SEBAGIAN'
                : 'BELUM_LUNAS',
        paymentMethod: matchedMethod?.name || paymentMethod,
        paymentMethodId: matchedMethod?.id || '',
        cycleId,
        notes: notes.trim().slice(0, 400),
        attachmentUrl: attachmentUrl.trim() || undefined,
        invoiceNumber:
          transaction.invoiceNumber ||
          (txCode === 'PJL' && computedTotal > 0
            ? generateInvoiceNumber(pjlCount, date, data.settings.invoicePrefix)
            : ''),
        updatedAt: now,
      };

      await onSave(updated, false);
      setMode('view');
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!transaction || !onDelete) return;
    setDeleting(true);
    try {
      await onDelete(transaction.id);
      setConfirmDelete(false);
      onClose();
    } finally {
      setDeleting(false);
    }
  };

  const viewStatusMeta = transaction
    ? getPaymentStatusMeta({
        rawStatus: transaction.status || transaction.paymentStatus,
        paidAmount: transaction.paidAmount,
        totalAmount: transaction.total,
        invoiceStatus: transaction.invoiceStatus,
      })
    : null;
  const viewCycleName = transaction ? cycleLabelMap.get(transaction.cycleId.toLowerCase()) : '';
  const viewBalance = transaction ? Math.max(0, transaction.total - transaction.paidAmount) : 0;

  const statusPillClass =
    viewStatusMeta?.badgeClass ||
    'bg-emerald-50 text-[#1A4D3E] border-emerald-200/70 dark:bg-emerald-950/50 dark:text-[#86EFAC] dark:border-emerald-800/50';

  const canDelete = role === 'management' && Boolean(onDelete);

  return (
    <AnimatePresence>
      {open && transaction && (
        <motion.div
          key="tx-detail-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: EASE_OUT_MAC }}
          onClick={() => {
            if (!saving && !deleting) onClose();
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4 bg-[#07110B]/45 backdrop-blur-md overscroll-contain"
        >
          <motion.div
            key="tx-detail-panel"
            layout
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.97 }}
            transition={{ duration: 0.25, ease: EASE_OUT_MAC }}
            onClick={(e) => e.stopPropagation()}
            className={`w-full ${
              mode === 'edit' ? 'sm:max-w-3xl' : 'sm:max-w-2xl'
            } bg-white/98 dark:bg-[#0F1F17]/98 border border-slate-200/80 dark:border-[#1E3328] rounded-t-2xl sm:rounded-2xl shadow-[0_24px_64px_rgba(7,17,11,0.22)] max-h-[92vh] sm:max-h-[88vh] flex flex-col overflow-hidden`}
          >
            {/* Mobile Sheet Drag Handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
              <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-[#2A4235]" />
            </div>

            {/* macOS Modal Header */}
            <div className="px-6 py-4 border-b border-slate-200/70 dark:border-[#1E3328] flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-[#0B5D2A]/25 text-[#1A4D3E] dark:text-[#86EFAC] flex items-center justify-center shrink-0">
                  {mode === 'edit' ? (
                    <Pencil className="w-4.5 h-4.5" />
                  ) : (
                    <Receipt className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight truncate">
                      {mode === 'edit' ? 'Edit Data Transaksi' : 'Detail Transaksi'}
                    </h3>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#162B20] font-mono text-[11px] font-bold text-[#1A4D3E] dark:text-[#86EFAC]">
                      {transaction.txCode}
                    </span>
                    {mode === 'view' && (
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${statusPillClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${viewStatusMeta?.dotClass || 'bg-current'}`} />
                        {viewStatusMeta?.label || transaction.paymentStatus}
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-slate-500 dark:text-[#96B09F] mt-0.5 truncate">
                    {transaction.txNumber}
                    {transaction.invoiceNumber ? ` · ${transaction.invoiceNumber}` : ''}
                  </p>
                </div>
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                transition={SPRING_TACTILE}
                disabled={saving || deleting}
                onClick={onClose}
                aria-label="Tutup modal"
                className="p-2 rounded-xl text-slate-500 dark:text-[#96B09F] hover:bg-slate-100 dark:hover:bg-[#162B20] hover:text-slate-900 dark:hover:text-white transition-colors shrink-0"
              >
                <X className="w-4.5 h-4.5" />
              </motion.button>
            </div>

            {/* Body with Smooth View <-> Edit Morph */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-6">
              <AnimatePresence mode="wait" initial={false}>
                {mode === 'view' ? (
                  <motion.div
                    key="view-body"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease: EASE_OUT_MAC }}
                    className="space-y-5"
                  >
                    {/* Financial Highlight Strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="rounded-xl bg-emerald-50/90 dark:bg-[#0B5D2A]/20 border border-emerald-200/70 dark:border-[#1E3328] p-3.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#1A4D3E]/80 dark:text-[#86EFAC]">
                          Total Transaksi
                        </div>
                        <div className="text-xl font-bold font-mono tabular-nums text-[#1A4D3E] dark:text-[#86EFAC] mt-1">
                          {formatIDR(transaction.total)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50/90 dark:bg-[#0B1711] border border-slate-200/70 dark:border-[#1E3328] p-3.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#96B09F]">
                          Sudah Dibayar
                        </div>
                        <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                          {formatIDR(transaction.paidAmount)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50/90 dark:bg-[#0B1711] border border-slate-200/70 dark:border-[#1E3328] p-3.5">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#96B09F]">
                          Sisa Tagihan
                        </div>
                        <div
                          className={`text-lg font-bold font-mono tabular-nums mt-1 ${
                            viewBalance > 0
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-slate-600 dark:text-[#96B09F]'
                          }`}
                        >
                          {formatIDR(viewBalance)}
                        </div>
                      </div>
                    </div>

                    {/* 2-Column Complete Details Grid (includes Penjual) */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 bg-slate-50/60 dark:bg-[#0B1711]/70 border border-slate-200/70 dark:border-[#1E3328] rounded-2xl p-5">
                      <DetailField
                        icon={<Calendar className="w-3.5 h-3.5" />}
                        label="Tanggal"
                        value={formatDateID(transaction.date)}
                      />
                      <DetailField
                        icon={<Layers className="w-3.5 h-3.5" />}
                        label="Jenis & Kategori"
                        value={`${transaction.txCode} · ${transaction.category}`}
                      />
                      <DetailField
                        icon={<UserCheck className="w-3.5 h-3.5 text-[#1A4D3E] dark:text-[#86EFAC]" />}
                        label="Penjual"
                        value={transaction.sellerName || '—'}
                        highlight={Boolean(transaction.sellerName)}
                      />
                      <DetailField
                        icon={<Users className="w-3.5 h-3.5" />}
                        label={
                          transaction.txCode === 'PJL' || transaction.txCode === 'PTG'
                            ? 'Pelanggan'
                            : 'Pihak / Vendor'
                        }
                        value={transaction.counterparty || 'Umum'}
                      />
                      <DetailField
                        icon={<User className="w-3.5 h-3.5" />}
                        label="Pemilik / PIC"
                        value={transaction.ownerName || 'Management'}
                      />
                      <DetailField
                        icon={<Layers className="w-3.5 h-3.5" />}
                        label="Siklus Produksi"
                        value={
                          viewCycleName && viewCycleName !== transaction.cycleId
                            ? `${transaction.cycleId} · ${viewCycleName}`
                            : transaction.cycleId
                        }
                      />
                      {transaction.txCode === 'PJL' && (
                        <DetailField
                          icon={<Receipt className="w-3.5 h-3.5" />}
                          label="Jenis Penjualan"
                          value={transaction.salesChannel || '—'}
                        />
                      )}
                      <DetailField
                        icon={<Package className="w-3.5 h-3.5" />}
                        label={transaction.txCode === 'CPX' ? 'Aset CAPEX' : 'Produk / Item'}
                        value={transaction.productName || '—'}
                      />
                      <DetailField
                        icon={<Package className="w-3.5 h-3.5" />}
                        label="Kuantitas & Satuan"
                        value={`${formatQty(transaction.quantity)} ${transaction.unit}`}
                        mono
                      />
                      <DetailField
                        icon={<CreditCard className="w-3.5 h-3.5" />}
                        label="Harga Satuan"
                        value={formatIDR(transaction.unitPrice)}
                        mono
                      />
                      <DetailField
                        icon={<CreditCard className="w-3.5 h-3.5" />}
                        label="Metode Pembayaran"
                        value={transaction.paymentMethod}
                      />
                      <DetailField
                        icon={<FileText className="w-3.5 h-3.5" />}
                        label="Status Pembayaran"
                        value={viewStatusMeta?.label || transaction.paymentStatus}
                      />
                    </div>

                    {/* Description & Notes */}
                    <div className="space-y-3">
                      <div className="rounded-xl border border-slate-200/70 dark:border-[#1E3328] p-4 bg-white dark:bg-[#0B1711]">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#96B09F] mb-1">
                          Deskripsi Transaksi
                        </div>
                        <p className="text-sm text-slate-800 dark:text-white leading-relaxed">
                          {transaction.description}
                        </p>
                      </div>

                      {transaction.notes && (
                        <div className="rounded-xl border border-slate-200/70 dark:border-[#1E3328] p-4 bg-slate-50/70 dark:bg-[#0B1711]">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#96B09F] mb-1">
                            Catatan Tambahan / Bukti Transfer
                          </div>
                          <p className="text-xs text-slate-700 dark:text-[#B8CEC0] leading-relaxed">
                            {transaction.notes}
                          </p>
                        </div>
                      )}

                      {transaction.attachmentUrl && (
                        <div className="rounded-xl border border-[#CBE0D3] dark:border-[#1E3328] p-4 bg-[#EDF3EF]/60 dark:bg-[#13261C]/60 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#0B5D2A] dark:text-[#6EE7B7]">
                              Lampiran Bukti (Google Drive)
                            </div>
                            <p className="text-[11px] text-[#54675B] dark:text-[#96B09F] truncate max-w-md mt-0.5">
                              {transaction.attachmentUrl}
                            </p>
                          </div>
                          <AttachmentBadgeLink url={transaction.attachmentUrl} label="Buka Bukti di Drive" />
                        </div>
                      )}
                    </div>
                  </motion.div>
                ) : (
                  <motion.form
                    id="tx-edit-modal-form"
                    key="edit-body"
                    onSubmit={handleSubmitEdit}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.2, ease: EASE_OUT_MAC }}
                    className="space-y-5"
                  >
                    {/* Edit Seksi 1 — Identitas & Pihak */}
                    <div className="space-y-3">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-md bg-emerald-50 dark:bg-[#0B5D2A]/30 text-[#1A4D3E] dark:text-[#86EFAC] text-[11px] font-bold flex items-center justify-center">
                          1
                        </span>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-[#96B09F]">
                          Identitas & Pihak
                        </h4>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                            Tanggal
                          </label>
                          <input
                            type="date"
                            required
                            value={date}
                            onChange={(e) => setDate(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white focus:border-[#1A4D3E]"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                            Jenis Transaksi (Kode)
                          </label>
                          <SearchableDropdown
                            value={txCode}
                            onChange={(v) => handleCodeChange(v as TxCode)}
                            searchPlaceholder="Cari kode..."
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
                    </div>

                    {/* Edit Seksi 2 — Detail Penjualan & Item */}
                    <div className="space-y-3 pt-4 border-t border-slate-200/70 dark:border-[#1E3328]">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-md bg-emerald-50 dark:bg-[#0B5D2A]/30 text-[#1A4D3E] dark:text-[#86EFAC] text-[11px] font-bold flex items-center justify-center">
                          2
                        </span>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-[#96B09F]">
                          Detail Penjualan & Item
                        </h4>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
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
                          value={counterparty}
                          onChange={handleCounterpartySelect}
                          options={counterpartyOptions}
                          allowCustom
                        />

                        <SearchableSelect
                          label={txCode === 'CPX' ? 'Nama Aset CAPEX' : 'Produk / Item'}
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
                            className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white focus:border-[#1A4D3E]"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Edit Seksi 3 — Kuantitas & Pembayaran */}
                    <div className="space-y-3 pt-4 border-t border-slate-200/70 dark:border-[#1E3328]">
                      <div className="flex items-center gap-2">
                        <span className="w-5 h-5 rounded-md bg-emerald-50 dark:bg-[#0B5D2A]/30 text-[#1A4D3E] dark:text-[#86EFAC] text-[11px] font-bold flex items-center justify-center">
                          3
                        </span>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-[#96B09F]">
                          Kuantitas & Pembayaran
                        </h4>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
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
                            className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-slate-50/70 dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white focus:border-[#1A4D3E]"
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
                            className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-slate-50/70 dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white focus:border-[#1A4D3E]"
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

                        {currentStatusGroup === 'partial' ? (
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
                              placeholder={currencyPlaceholder}
                              value={paidAmount}
                              onChange={(e) => setPaidAmount(e.target.value)}
                              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-amber-50/60 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-amber-500"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                              Total Otomatis
                            </label>
                            <div className="px-3.5 py-2.5 text-sm font-bold font-mono tabular-nums text-[#1A4D3E] dark:text-[#86EFAC] bg-emerald-50/80 dark:bg-[#0B5D2A]/20 border border-emerald-200/70 dark:border-[#1E3328] rounded-xl truncate">
                              {formatIDR(computedTotal)}
                            </div>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-[#B8CEC0] mb-1.5">
                          Catatan Tambahan / Bukti Transfer (Opsional)
                        </label>
                        <input
                          type="text"
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder="Catatan tambahan / bukti transfer (opsional)..."
                          className="w-full px-3.5 py-2.5 text-sm bg-slate-50/70 dark:bg-[#0B1711] border border-slate-200/80 dark:border-[#1E3328] rounded-xl text-slate-900 dark:text-white focus:outline-none focus:bg-white focus:border-[#1A4D3E]"
                        />
                      </div>

                      <DriveAttachmentField
                        label="Lampiran Bukti (URL Google Drive, Opsional)"
                        value={attachmentUrl}
                        onChange={setAttachmentUrl}
                        driveFolderUrl={data.settings.driveFolderUrl}
                      />
                    </div>
                  </motion.form>
                )}
              </AnimatePresence>
            </div>

            {/* macOS Standard Modal Footer */}
            <div className="px-6 py-4 border-t border-slate-200/70 dark:border-[#1E3328] bg-slate-50/70 dark:bg-[#0B1711]/90 shrink-0">
              {mode === 'view' ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {/* Left: Soft Red Delete with Inline Safety Confirmation */}
                  <div>
                    {canDelete && (
                      <AnimatePresence mode="wait" initial={false}>
                        {!confirmDelete ? (
                          <motion.button
                            key="btn-delete-init"
                            type="button"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            whileTap={{ scale: 0.96 }}
                            transition={SPRING_TACTILE}
                            onClick={() => setConfirmDelete(true)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-950/70 text-red-600 dark:text-red-400 text-xs font-semibold transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </motion.button>
                        ) : (
                          <motion.div
                            key="btn-delete-confirm"
                            initial={{ opacity: 0, x: -6 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -6 }}
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                            <span className="text-xs font-semibold text-red-700 dark:text-red-300">
                              Hapus permanen?
                            </span>
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => setConfirmDelete(false)}
                              className="px-2 py-1 rounded-lg text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-white/10"
                            >
                              Batal
                            </button>
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={handleConfirmDelete}
                              className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-60"
                            >
                              {deleting ? 'Menghapus...' : 'Ya, Hapus'}
                            </button>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    )}
                  </div>

                  {/* Right: Tutup (outline) + Edit Data (#1A4D3E) */}
                  <div className="flex items-center gap-2.5 ml-auto">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_TACTILE}
                      onClick={onClose}
                      className="px-4 py-2 rounded-xl border border-slate-300/80 dark:border-[#2A4235] bg-white dark:bg-[#0F1F17] hover:bg-slate-50 dark:hover:bg-[#162B20] text-slate-700 dark:text-[#E8F3EC] text-xs font-semibold transition-colors"
                    >
                      Tutup
                    </motion.button>
                    {onOpenStatusModal && transaction.txCode !== 'REK' && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRING_TACTILE}
                        onClick={() => {
                          onClose();
                          onOpenStatusModal(transaction);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300/80 dark:border-emerald-700/70 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-200 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Ubah Status
                      </motion.button>
                    )}
                    <RippleButton
                      type="button"
                      onClick={() => {
                        setConfirmDelete(false);
                        setMode('edit');
                      }}
                      className="!bg-[#1A4D3E] hover:!bg-[#143D31] text-white px-4 py-2 text-xs rounded-xl"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Edit Data
                    </RippleButton>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 dark:bg-[#0B5D2A]/20 text-[#1A4D3E] dark:text-[#86EFAC]">
                    <span className="text-[11px] font-medium">Total Baru:</span>
                    <span className="text-sm font-bold font-mono tabular-nums">
                      {formatIDR(computedTotal)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 ml-auto">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_TACTILE}
                      disabled={saving}
                      onClick={() => setMode('view')}
                      className="px-4 py-2 rounded-xl border border-slate-300/80 dark:border-[#2A4235] bg-white dark:bg-[#0F1F17] hover:bg-slate-50 dark:hover:bg-[#162B20] text-slate-700 dark:text-[#E8F3EC] text-xs font-semibold transition-colors"
                    >
                      Batal
                    </motion.button>
                    <RippleButton
                      type="submit"
                      form="tx-edit-modal-form"
                      disabled={saving}
                      className="!bg-[#1A4D3E] hover:!bg-[#143D31] text-white px-5 py-2 text-xs rounded-xl"
                    >
                      <Check className="w-3.5 h-3.5" />
                      {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                    </RippleButton>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function DetailField({
  icon,
  label,
  value,
  mono = false,
  highlight = false,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-[#96B09F]">
        {icon}
        <span>{label}</span>
      </div>
      <div
        className={`mt-1 text-sm truncate ${
          mono ? 'font-mono tabular-nums font-semibold' : 'font-semibold'
        } ${
          highlight
            ? 'text-[#1A4D3E] dark:text-[#86EFAC]'
            : 'text-slate-900 dark:text-white'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
