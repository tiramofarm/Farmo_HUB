import type {
  AttendanceLog,
  BaglogBatch,
  ClimateLog,
  MasterItem,
  MasterKind,
  ProductionLog,
  Role,
  SellerItem,
  Transaction,
  TxCode,
  UnitCategory,
  UnitItem,
  WorkspaceData,
} from '../types';
import {
  buildMasterItemDocId,
  buildSellerDocId,
  buildUnitDocId,
  MASTER_CODE_PREFIX,
  normalizeMasterCode,
  SELLER_CODE_PREFIX,
  UNIT_CODE_PREFIX,
} from './masterCode';
import {
  buildMasterDataIndex,
  classifyPaymentStatus,
  findSellerItem,
  findUnitItem,
} from './masterResolver';
import { generateInvoiceNumber, generateTxNumber, getTodayWIB } from './format';
import {
  buildMasterRefBlock,
  buildSellerRefBlock,
  buildUnitRefBlock,
  cellToString,
  normalizeExcelDate,
  parseExcelBoolean,
  parseExcelNumber,
  type ExcelModuleSchema,
  type ValidatedImportRow,
} from './excelEngine';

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

const VALID_UNIT_CATEGORIES: UnitCategory[] = ['Berat', 'Kemasan', 'Jumlah', 'Waktu', 'Lainnya'];

function makeBatchUid(prefix: string, idx: number): string {
  return `${prefix}-${Date.now().toString(36)}-${idx.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// ============================================================================
// 1. TRANSAKSI KEUANGAN (DAN PENJUALAN PJL)
// ============================================================================
export function createTransactionsImportSchema(
  data: WorkspaceData,
  role: Role,
  userUid: string,
  salesOnly = false
): ExcelModuleSchema<Transaction> {
  const masterIndex = buildMasterDataIndex(data.masterItems);
  const txTypes = masterIndex.activeByKind.txType;
  const categories = masterIndex.activeByKind.category;
  const cycles = masterIndex.activeByKind.cycle;
  const customers = masterIndex.activeByKind.customer;
  const vendors = masterIndex.activeByKind.vendor;
  const products = masterIndex.activeByKind.product;
  const assets = masterIndex.activeByKind.asset;
  const owners = masterIndex.activeByKind.owner;
  const investors = masterIndex.activeByKind.investor;
  const workers = masterIndex.activeByKind.worker;
  const paymentStatuses = masterIndex.activeByKind.paymentStatus;
  const paymentMethods = masterIndex.activeByKind.paymentMethod;
  const salesTypes = masterIndex.activeByKind.salesType;
  const units = data.units || [];
  const sellers = data.sellers || [];

  const firstCycleCode = cycles[0]?.code || 'SIKLUS-1';
  const firstUnitCode = units.find((u) => u.isActive)?.code || 'STN-001';
  const firstSellerCode = sellers.find((s) => s.isActive)?.code || '';
  const firstCustomerCode = customers[0]?.code || 'PLG-001';
  const firstVendorCode = vendors[0]?.code || 'VND-001';
  const firstStatusName = paymentStatuses[0]?.name || 'Lunas';
  const firstMethodName = paymentMethods[0]?.name || 'Transfer';
  const firstSalesTypeName = salesTypes[0]?.name || 'Bandar';
  const firstOwnerName = owners[0]?.name || 'Management';
  const today = getTodayWIB();

  const existingTxNumbers = new Set(
    data.transactions.map((t) => normalizeMasterCode(t.txNumber)).filter(Boolean)
  );

  return {
    moduleFileName: salesOnly ? 'Penjualan' : 'Transaksi',
    moduleLabel: salesOnly ? 'Penjualan (PJL)' : 'Daftar Transaksi',
    collectionName: 'transactions',
    columns: [
      {
        key: 'date',
        header: 'Tanggal*',
        required: true,
        formatHint: 'YYYY-MM-DD',
        guide: 'Tanggal transaksi (contoh: 2026-03-15).',
      },
      {
        key: 'txCode',
        header: 'Kode_Jenis*',
        required: true,
        formatHint: salesOnly ? 'PJL' : 'PJL/OPX/CPX/MDL/PMD/UTG/PTG/KSB/REK',
        guide: salesOnly
          ? 'Wajib isi PJL untuk modul Penjualan.'
          : 'Kode Jenis Transaksi dari Master Data (PJL, OPX, CPX, MDL, PMD, UTG, PTG, KSB, REK).',
      },
      {
        key: 'category',
        header: 'Kategori',
        formatHint: 'Nama/Kode Kategori',
        guide: 'Kategori transaksi dari Master Data (otomatis dipetakan jika kosong).',
      },
      {
        key: 'cycleId',
        header: 'Kode_Siklus*',
        required: true,
        formatHint: firstCycleCode,
        guide: 'Kode Siklus Produksi valid dari Master Data.',
      },
      {
        key: 'counterparty',
        header: 'Pelanggan_Vendor*',
        required: true,
        formatHint: 'Kode atau Nama',
        guide: 'Kode atau nama Pelanggan/Vendor/Pemodal/Pekerja (contoh: PLG-001 atau Bandar Caringin).',
      },
      {
        key: 'sellerCode',
        header: 'Kode_Penjual',
        formatHint: firstSellerCode || 'PNJ-001',
        guide: 'Kode Penjual dari Master Data Penjual (khusus transaksi PJL, opsional).',
      },
      {
        key: 'salesChannel',
        header: 'Jenis_Penjualan',
        formatHint: firstSalesTypeName,
        guide: 'Channel penjualan (Bandar, Ecer, Resto / Kafe, dll.) khusus PJL.',
      },
      {
        key: 'productName',
        header: 'Produk_Item',
        formatHint: 'Nama/Kode Produk',
        guide: 'Nama atau kode produk/aset dari Master Data.',
      },
      {
        key: 'description',
        header: 'Deskripsi*',
        required: true,
        formatHint: 'Teks ringkas',
        guide: 'Keterangan transaksi yang jelas.',
      },
      {
        key: 'quantity',
        header: 'Qty*',
        required: true,
        formatHint: 'Angka > 0',
        guide: 'Jumlah kuantitas (gunakan titik untuk desimal, contoh: 25.5).',
      },
      {
        key: 'satuanCode',
        header: 'Kode_Satuan*',
        required: true,
        formatHint: firstUnitCode,
        guide: 'Kode atau simbol Satuan dari Master Data Satuan (contoh: STN-001 atau Kg).',
      },
      {
        key: 'unitPrice',
        header: 'Harga_Satuan*',
        required: true,
        formatHint: 'Angka tanpa Rp',
        guide: 'Harga per satuan dalam angka murni (contoh: 15000).',
      },
      {
        key: 'paymentStatus',
        header: 'Status_Bayar',
        formatHint: firstStatusName,
        guide: 'Status pembayaran dari Master Data (Lunas / Sebagian / Belum Lunas). Default: Lunas.',
      },
      {
        key: 'paidAmount',
        header: 'Nominal_Dibayar',
        formatHint: 'Angka tanpa Rp',
        guide: 'Isi jika status Sebagian. Jika Lunas otomatis sama dengan Total.',
      },
      {
        key: 'paymentMethod',
        header: 'Metode_Bayar',
        formatHint: firstMethodName,
        guide: 'Metode pembayaran dari Master Data (Transfer / Cash / Tempo).',
      },
      {
        key: 'ownerName',
        header: 'Pemilik_PIC',
        formatHint: firstOwnerName,
        guide: 'Nama/kode Pemilik atau PIC transaksi.',
      },
      {
        key: 'txNumber',
        header: 'No_Transaksi',
        formatHint: 'Opsional (Auto)',
        guide: 'Nomor transaksi unik. Kosongkan agar dibuat otomatis oleh sistem.',
      },
      {
        key: 'notes',
        header: 'Catatan',
        formatHint: 'Opsional',
        guide: 'Catatan tambahan / referensi bukti transfer.',
      },
    ],
    exampleRows: salesOnly
      ? [
          {
            date: today,
            txCode: 'PJL',
            category: 'Omzet Tiramo',
            cycleId: firstCycleCode,
            counterparty: firstCustomerCode,
            sellerCode: firstSellerCode,
            salesChannel: firstSalesTypeName,
            productName: products[0]?.name || 'Jamur Tiram Segar',
            description: 'Penjualan panen pagi pasar induk',
            quantity: 35,
            satuanCode: firstUnitCode,
            unitPrice: 15000,
            paymentStatus: firstStatusName,
            paidAmount: 525000,
            paymentMethod: firstMethodName,
            ownerName: firstOwnerName,
            txNumber: '',
            notes: 'Contoh baris 1 (hapus sebelum import)',
          },
        ]
      : [
          {
            date: today,
            txCode: 'PJL',
            category: 'Omzet Tiramo',
            cycleId: firstCycleCode,
            counterparty: firstCustomerCode,
            sellerCode: firstSellerCode,
            salesChannel: firstSalesTypeName,
            productName: products[0]?.name || 'Jamur Tiram Segar',
            description: 'Penjualan panen pagi ke bandar utama',
            quantity: 40,
            satuanCode: firstUnitCode,
            unitPrice: 15000,
            paymentStatus: firstStatusName,
            paidAmount: 600000,
            paymentMethod: firstMethodName,
            ownerName: firstOwnerName,
            txNumber: '',
            notes: 'Contoh penjualan',
          },
          {
            date: today,
            txCode: 'OPX',
            category: categories.find((c) => c.meta.txCode === 'OPX')?.name || 'Operasional Harian',
            cycleId: firstCycleCode,
            counterparty: firstVendorCode,
            sellerCode: '',
            salesChannel: '',
            productName: 'Plastik Kemasan & Listrik',
            description: 'Pembelian plastik kemasan dan token listrik kumbung',
            quantity: 1,
            satuanCode: units.find((u) => u.code === 'STN-006')?.code || firstUnitCode,
            unitPrice: 175000,
            paymentStatus: firstStatusName,
            paidAmount: 175000,
            paymentMethod: firstMethodName,
            ownerName: firstOwnerName,
            txNumber: '',
            notes: 'Contoh OPEX',
          },
        ],
    referenceBlocks: [
      buildMasterRefBlock('Jenis Transaksi', txTypes),
      buildMasterRefBlock('Siklus Produksi', cycles),
      buildUnitRefBlock(units),
      buildSellerRefBlock(sellers),
      buildMasterRefBlock('Pelanggan', customers),
      buildMasterRefBlock('Vendor', vendors),
      buildMasterRefBlock('Status Pembayaran', paymentStatuses),
      buildMasterRefBlock('Metode Pembayaran', paymentMethods),
      buildMasterRefBlock('Kategori Transaksi', categories),
    ],
    validateRows: (rawRows) => {
      const seenTxNumsInFile = new Set<string>();
      const codeCounter = new Map<string, number>();
      let pjlSeq = data.transactions.filter((t) => t.txCode === 'PJL').length;
      const now = new Date().toISOString();

      return rawRows.map(({ excelRowNumber, data: raw }, idx): ValidatedImportRow<Transaction> => {
        const errors: string[] = [];

        const isoDate = normalizeExcelDate(raw.date);
        if (!isoDate) errors.push('Tanggal wajib berformat YYYY-MM-DD');

        const rawCode = normalizeMasterCode(cellToString(raw.txCode));
        if (!rawCode) {
          errors.push('Kode_Jenis wajib diisi');
        } else if (!VALID_TX_CODES.has(rawCode)) {
          errors.push(`Kode_Jenis "${rawCode}" tidak valid`);
        } else if (salesOnly && rawCode !== 'PJL') {
          errors.push(`Modul Penjualan hanya menerima kode PJL (ditemukan: ${rawCode})`);
        } else if (role === 'pengelola' && rawCode !== 'PJL' && rawCode !== 'OPX') {
          errors.push(`Peran Pengelola hanya diizinkan import PJL/OPX (ditemukan: ${rawCode})`);
        }

        const txCode = (VALID_TX_CODES.has(rawCode) ? rawCode : 'PJL') as TxCode;

        // Validate Siklus Produksi against Master Data
        const rawCycle = cellToString(raw.cycleId);
        const matchedCycle = cycles.find(
          (c) =>
            c.code.toLowerCase() === rawCycle.toLowerCase() ||
            c.id.toLowerCase() === rawCycle.toLowerCase() ||
            c.name.toLowerCase() === rawCycle.toLowerCase()
        );
        if (!rawCycle) {
          errors.push('Kode_Siklus wajib diisi');
        } else if (cycles.length > 0 && !matchedCycle) {
          errors.push(`Siklus "${rawCycle}" tidak ditemukan di Master Data`);
        }

        // Validate Satuan against Master Data Units
        const rawUnit = cellToString(raw.satuanCode);
        const matchedUnit = rawUnit ? findUnitItem(units, rawUnit, rawUnit) : undefined;
        if (!rawUnit) {
          errors.push('Kode_Satuan wajib diisi');
        } else if (units.length > 0 && !matchedUnit) {
          errors.push(`Satuan "${rawUnit}" tidak ditemukan di Master Data Satuan`);
        }

        // Validate Penjual if provided
        const rawSeller = cellToString(raw.sellerCode);
        let matchedSeller: SellerItem | undefined;
        if (rawSeller) {
          matchedSeller = findSellerItem(sellers, rawSeller, rawSeller);
          if (!matchedSeller) {
            errors.push(`Penjual "${rawSeller}" tidak ditemukan di Master Data Penjual`);
          }
        }

        // Counterparty matching
        const rawParty = cellToString(raw.counterparty);
        if (!rawParty) errors.push('Pelanggan_Vendor wajib diisi');

        const matchedCustomer =
          txCode === 'PJL' || txCode === 'PTG'
            ? customers.find(
                (c) =>
                  c.code.toLowerCase() === rawParty.toLowerCase() ||
                  c.id.toLowerCase() === rawParty.toLowerCase() ||
                  c.name.toLowerCase() === rawParty.toLowerCase()
              )
            : undefined;
        const matchedVendor =
          txCode !== 'PJL' && txCode !== 'PTG' && txCode !== 'MDL' && txCode !== 'PMD'
            ? vendors.find(
                (v) =>
                  v.code.toLowerCase() === rawParty.toLowerCase() ||
                  v.id.toLowerCase() === rawParty.toLowerCase() ||
                  v.name.toLowerCase() === rawParty.toLowerCase()
              )
            : undefined;
        const matchedInvestor =
          txCode === 'MDL' || txCode === 'PMD'
            ? investors.find(
                (i) =>
                  i.code.toLowerCase() === rawParty.toLowerCase() ||
                  i.id.toLowerCase() === rawParty.toLowerCase() ||
                  i.name.toLowerCase() === rawParty.toLowerCase()
              )
            : undefined;
        const matchedWorker = workers.find(
          (w) =>
            w.code.toLowerCase() === rawParty.toLowerCase() ||
            w.id.toLowerCase() === rawParty.toLowerCase() ||
            w.name.toLowerCase() === rawParty.toLowerCase()
        );

        const description = cellToString(raw.description);
        if (!description) errors.push('Deskripsi wajib diisi');

        const qty = parseExcelNumber(raw.quantity);
        if (qty === null || qty <= 0) errors.push('Qty wajib angka > 0');

        const unitPrice = parseExcelNumber(raw.unitPrice);
        if (unitPrice === null || unitPrice < 0) errors.push('Harga_Satuan wajib angka >= 0');

        // Optional txNumber duplicate validation
        const rawTxNum = normalizeMasterCode(cellToString(raw.txNumber));
        if (rawTxNum) {
          if (existingTxNumbers.has(rawTxNum)) {
            errors.push(`No_Transaksi "${rawTxNum}" sudah ada di database`);
          } else if (seenTxNumsInFile.has(rawTxNum)) {
            errors.push(`No_Transaksi "${rawTxNum}" duplikat di dalam file Excel`);
          } else {
            seenTxNumsInFile.add(rawTxNum);
          }
        }

        // Category, status, method, product, owner resolution
        const rawCategory = cellToString(raw.category);
        const matchedCategory = rawCategory
          ? categories.find(
              (c) =>
                c.name.toLowerCase() === rawCategory.toLowerCase() ||
                c.code.toLowerCase() === rawCategory.toLowerCase() ||
                c.id === rawCategory
            )
          : categories.find((c) => c.meta.txCode === txCode) || categories[0];

        const rawStatus = cellToString(raw.paymentStatus) || firstStatusName;
        const matchedStatus = paymentStatuses.find(
          (s) =>
            s.name.toLowerCase() === rawStatus.toLowerCase() ||
            s.code.toLowerCase() === rawStatus.toLowerCase() ||
            s.id === rawStatus
        );
        if (cellToString(raw.paymentStatus) && paymentStatuses.length > 0 && !matchedStatus) {
          errors.push(`Status_Bayar "${rawStatus}" tidak valid`);
        }

        const rawMethod = cellToString(raw.paymentMethod) || firstMethodName;
        const matchedMethod = paymentMethods.find(
          (m) =>
            m.name.toLowerCase() === rawMethod.toLowerCase() ||
            m.code.toLowerCase() === rawMethod.toLowerCase() ||
            m.id === rawMethod
        );
        if (cellToString(raw.paymentMethod) && paymentMethods.length > 0 && !matchedMethod) {
          errors.push(`Metode_Bayar "${rawMethod}" tidak valid`);
        }

        const rawProduct = cellToString(raw.productName);
        const matchedProduct =
          txCode !== 'CPX' && rawProduct
            ? products.find(
                (p) =>
                  p.name.toLowerCase() === rawProduct.toLowerCase() ||
                  p.code.toLowerCase() === rawProduct.toLowerCase()
              )
            : undefined;
        const matchedAsset =
          txCode === 'CPX' && rawProduct
            ? assets.find(
                (a) =>
                  a.name.toLowerCase() === rawProduct.toLowerCase() ||
                  a.code.toLowerCase() === rawProduct.toLowerCase()
              )
            : undefined;

        const rawSalesCh = cellToString(raw.salesChannel);
        const matchedSalesType =
          txCode === 'PJL'
            ? salesTypes.find(
                (s) =>
                  s.name.toLowerCase() === rawSalesCh.toLowerCase() ||
                  s.code.toLowerCase() === rawSalesCh.toLowerCase()
              ) || salesTypes[0]
            : undefined;

        const rawOwner = cellToString(raw.ownerName);
        const matchedOwner = rawOwner
          ? owners.find(
              (o) =>
                o.name.toLowerCase() === rawOwner.toLowerCase() ||
                o.code.toLowerCase() === rawOwner.toLowerCase()
            )
          : owners[0];

        const isValid = errors.length === 0;
        let parsed: Transaction | undefined;

        if (isValid && isoDate && qty !== null && unitPrice !== null) {
          const total = Math.max(0, Math.round(qty * unitPrice));
          const resolvedStatusName = matchedStatus?.name || rawStatus || 'Lunas';
          const statusGroup = classifyPaymentStatus(
            resolvedStatusName,
            matchedStatus?.id,
            masterIndex
          );
          const rawPaid = parseExcelNumber(raw.paidAmount);
          const paidAmount =
            statusGroup === 'settled'
              ? total
              : statusGroup === 'unpaid'
                ? 0
                : Math.min(total, Math.max(0, rawPaid ?? 0));

          const prevCount =
            codeCounter.get(txCode) ?? data.transactions.filter((t) => t.txCode === txCode).length;
          const nextSeq = prevCount + 1;
          codeCounter.set(txCode, nextSeq);

          const finalTxNumber = rawTxNum || generateTxNumber(txCode, nextSeq, isoDate);
          if (txCode === 'PJL') pjlSeq += 1;

          const resolvedCounterparty =
            matchedCustomer?.name ||
            matchedVendor?.name ||
            matchedInvestor?.name ||
            matchedWorker?.name ||
            rawParty;

          parsed = {
            id: makeBatchUid('trx-imp', idx),
            txNumber: finalTxNumber,
            date: isoDate,
            txCode,
            category: matchedCategory?.name || rawCategory || 'Umum',
            categoryId: matchedCategory?.id || '',
            salesChannel: txCode === 'PJL' ? matchedSalesType?.name || rawSalesCh || 'Bandar' : '',
            salesTypeId: txCode === 'PJL' ? matchedSalesType?.id || '' : '',
            ownerName:
              txCode === 'MDL' || txCode === 'PMD'
                ? matchedInvestor?.name || matchedOwner?.name || rawOwner || 'Management'
                : matchedOwner?.name || rawOwner || 'Management',
            ownerId: matchedOwner?.id || '',
            penjualId: txCode === 'PJL' ? matchedSeller?.id || '' : '',
            sellerId: txCode === 'PJL' ? matchedSeller?.id || '' : '',
            sellerName: txCode === 'PJL' ? matchedSeller?.name || '' : '',
            investorId: txCode === 'MDL' || txCode === 'PMD' ? matchedInvestor?.id || '' : '',
            workerId: matchedWorker?.id || '',
            customerId: matchedCustomer?.id || '',
            vendorId: matchedVendor?.id || '',
            counterparty: resolvedCounterparty,
            description: description.slice(0, 240),
            productName:
              matchedAsset?.name ||
              matchedProduct?.name ||
              rawProduct ||
              matchedCategory?.name ||
              'Umum',
            productId: matchedProduct?.id || '',
            assetId: matchedAsset?.id || '',
            quantity: qty,
            satuanId: matchedUnit?.id || '',
            unit: matchedUnit?.symbol || rawUnit,
            unitPrice,
            total,
            paidAmount,
            paymentStatus: resolvedStatusName,
            paymentStatusId: matchedStatus?.id || '',
            paymentMethod: matchedMethod?.name || rawMethod || 'Transfer',
            paymentMethodId: matchedMethod?.id || '',
            cycleId: matchedCycle?.code || rawCycle,
            notes: cellToString(raw.notes).slice(0, 400),
            invoiceNumber:
              txCode === 'PJL' && total > 0
                ? generateInvoiceNumber(pjlSeq, isoDate, data.settings.invoicePrefix)
                : '',
            isActive: true,
            postingStatus: total > 0 ? 'posted' : 'draft',
            createdBy: userUid,
            createdAt: now,
            updatedAt: now,
          };
        }

        return {
          excelRowNumber,
          raw,
          parsed,
          errors,
          isValid,
          previewPrimary: `${isoDate || '-'} · ${rawCode || '-'} · ${rawParty || '-'}`,
          previewSecondary: description || '(Tanpa deskripsi)',
        };
      });
    },
  };
}

// ============================================================================
// 2. MASTER DATA — GENERIC (15 SUB-MENU)
// ============================================================================
export function createMasterKindImportSchema(
  kind: MasterKind,
  label: string,
  data: WorkspaceData
): ExcelModuleSchema<MasterItem> {
  const prefix = MASTER_CODE_PREFIX[kind] || 'MST';
  const existingCodes = new Set(
    data.masterItems
      .filter((m) => m.kind === kind)
      .map((m) => normalizeMasterCode(m.codeNormalized || m.code))
  );
  const activeUnits = (data.units || []).filter((u) => u.isActive);

  // Domain-specific optional metadata column hints
  const extraHintMap: Partial<Record<MasterKind, { meta1: string; meta2: string }>> = {
    category: { meta1: 'Kode Transaksi (PJL/OPX/CPX)', meta2: 'Grup (baglog/umum/utama)' },
    salesType: { meta1: 'Harga Standar (angka)', meta2: 'Grup Pendapatan' },
    customer: { meta1: 'Channel (Bandar/Ecer/Resto)', meta2: 'Kota / Alamat' },
    vendor: { meta1: 'Spesialisasi', meta2: 'Nomor WhatsApp' },
    worker: { meta1: 'Skema Upah (Harian/Per KG)', meta2: 'Tarif (angka)' },
    product: { meta1: 'Kode Satuan (contoh: STN-001)', meta2: 'Harga Standar (angka)' },
    asset: { meta1: 'Umur Ekonomis (bulan)', meta2: 'Kategori Aset' },
    investor: { meta1: 'Jumlah Baglog (angka)', meta2: 'Modal Disepakati (angka)' },
    cycle: { meta1: 'Target Baglog (angka)', meta2: 'Tanggal Mulai (YYYY-MM-DD)' },
    coa: { meta1: 'Tipe Akun (Aset/Kewajiban/Ekuitas/Pendapatan/Beban)', meta2: 'Saldo Normal (Debit/Kredit)' },
    owner: { meta1: 'Jabatan / Peran', meta2: 'Nomor Kontak' },
    paymentMethod: { meta1: 'Tipe Kanal (Tunai/Bank/Tempo)', meta2: 'Keterangan' },
    paymentStatus: { meta1: 'Grup Status (settled/partial/unpaid)', meta2: 'Keterangan' },
  };
  const extraHint = extraHintMap[kind];

  return {
    moduleFileName: `Master_${label}`,
    moduleLabel: `Master Data — ${label}`,
    collectionName: 'masterItems',
    columns: [
      {
        key: 'code',
        header: 'Kode*',
        required: true,
        formatHint: `${prefix}-001 (UPPERCASE)`,
        guide: `Kode unik ${label}. Otomatis dinormalisasi ke HURUF BESAR dan dicek anti-duplikat.`,
      },
      {
        key: 'name',
        header: 'Nama*',
        required: true,
        formatHint: 'Teks',
        guide: `Nama tampilan ${label} yang akan tersinkron ke seluruh modul.`,
      },
      {
        key: 'param1',
        header: 'Parameter_1',
        formatHint: extraHint?.meta1 || 'Opsional',
        guide: extraHint?.meta1 || 'Informasi tambahan 1 (opsional).',
      },
      {
        key: 'param2',
        header: 'Parameter_2',
        formatHint: extraHint?.meta2 || 'Opsional',
        guide: extraHint?.meta2 || 'Informasi tambahan 2 (opsional).',
      },
      {
        key: 'active',
        header: 'Aktif',
        formatHint: 'Ya / Tidak',
        guide: 'Isi "Ya" (aktif) atau "Tidak" (nonaktif). Default: Ya.',
      },
    ],
    exampleRows: [
      {
        code: `${prefix}-901`,
        name: `Contoh ${label} 1`,
        param1:
          kind === 'product'
            ? activeUnits[0]?.code || 'STN-001'
            : kind === 'worker'
              ? 'Harian'
              : kind === 'customer'
                ? 'Bandar'
                : '',
        param2:
          kind === 'product' || kind === 'worker' ? 15000 : kind === 'customer' ? 'Bandung' : '',
        active: 'Ya',
      },
    ],
    referenceBlocks:
      kind === 'product'
        ? [buildUnitRefBlock(data.units || [])]
        : [buildMasterRefBlock(`Daftar ${label} Saat Ini`, data.masterItems.filter((m) => m.kind === kind))],
    validateRows: (rawRows) => {
      const seenInFile = new Set<string>();
      const now = new Date().toISOString();

      return rawRows.map(({ excelRowNumber, data: raw }): ValidatedImportRow<MasterItem> => {
        const errors: string[] = [];
        const normCode = normalizeMasterCode(cellToString(raw.code));
        const name = cellToString(raw.name);

        if (!normCode) {
          errors.push('Kode wajib diisi');
        } else if (existingCodes.has(normCode)) {
          errors.push(`Kode ${normCode} sudah digunakan di database`);
        } else if (seenInFile.has(normCode)) {
          errors.push(`Kode ${normCode} duplikat di dalam file Excel`);
        } else {
          seenInFile.add(normCode);
        }

        if (!name) errors.push('Nama wajib diisi');

        const p1 = cellToString(raw.param1);
        const p2 = cellToString(raw.param2);
        const meta: Record<string, string | number | boolean> = {};

        if (kind === 'product') {
          if (p1) {
            const matchedU = findUnitItem(data.units || [], p1, p1);
            if (!matchedU && (data.units || []).length > 0) {
              errors.push(`Satuan "${p1}" tidak ditemukan di Master Data Satuan`);
            } else if (matchedU) {
              meta.satuanId = matchedU.id;
              meta.unit = matchedU.symbol;
            }
          }
          const price = parseExcelNumber(raw.param2);
          if (price !== null) meta.defaultPrice = price;
        } else if (kind === 'salesType') {
          const price = parseExcelNumber(raw.param1);
          if (price !== null) meta.defaultPrice = price;
          if (p2) meta.revenueGroup = p2;
        } else if (kind === 'customer') {
          if (p1) meta.channel = p1;
          if (p2) meta.city = p2;
        } else if (kind === 'vendor') {
          if (p1) meta.specialty = p1;
          if (p2) meta.phone = p2;
        } else if (kind === 'worker') {
          meta.wageScheme = p1.toLowerCase().includes('kg') ? 'Per KG' : 'Harian';
          meta.rate = parseExcelNumber(raw.param2) ?? 80000;
        } else if (kind === 'asset') {
          meta.usefulLifeMonths = parseExcelNumber(raw.param1) ?? 36;
          if (p2) meta.assetCategory = p2;
        } else if (kind === 'investor') {
          meta.baglogCount = parseExcelNumber(raw.param1) ?? 0;
          meta.agreedCapital = parseExcelNumber(raw.param2) ?? 0;
        } else if (kind === 'cycle') {
          meta.targetBaglog = parseExcelNumber(raw.param1) ?? 5000;
          const startDate = normalizeExcelDate(raw.param2);
          if (startDate) meta.startDate = startDate;
        } else if (kind === 'category') {
          if (p1) meta.txCode = normalizeMasterCode(p1);
          if (p2) meta.opexGroup = p2;
        } else if (kind === 'coa') {
          if (p1) meta.accountType = p1;
          if (p2) meta.normalBalance = p2;
        } else if (kind === 'owner') {
          if (p1) meta.roleTitle = p1;
          if (p2) meta.phone = p2;
        } else if (kind === 'paymentMethod') {
          if (p1) meta.channelType = p1;
        } else if (kind === 'paymentStatus') {
          if (p1) meta.stateGroup = p1;
        } else {
          if (p1) meta.info1 = p1;
          if (p2) meta.info2 = p2;
        }

        const isValid = errors.length === 0;
        const parsed: MasterItem | undefined = isValid
          ? {
              id: buildMasterItemDocId(kind, normCode),
              kind,
              code: normCode,
              codeNormalized: normCode,
              name,
              active: parseExcelBoolean(raw.active, true),
              meta,
              createdAt: now,
              updatedAt: now,
            }
          : undefined;

        return {
          excelRowNumber,
          raw,
          parsed,
          errors,
          isValid,
          previewPrimary: `${normCode || '(Tanpa Kode)'} — ${name || '(Tanpa Nama)'}`,
          previewSecondary: [p1, p2].filter(Boolean).join(' · ') || 'Standar',
        };
      });
    },
  };
}

// ============================================================================
// 3. MASTER DATA — SATUAN (UNITS)
// ============================================================================
export function createUnitsImportSchema(data: WorkspaceData): ExcelModuleSchema<UnitItem> {
  const existingCodes = new Set(
    (data.units || []).map((u) => normalizeMasterCode(u.codeNormalized || u.code))
  );

  return {
    moduleFileName: 'Master_Satuan',
    moduleLabel: 'Master Data — Satuan',
    collectionName: 'units',
    columns: [
      {
        key: 'code',
        header: 'Kode*',
        required: true,
        formatHint: `${UNIT_CODE_PREFIX}-011`,
        guide: 'Kode satuan unik (contoh: STN-011). Otomatis uppercase & dicek duplikat.',
      },
      {
        key: 'name',
        header: 'Nama_Satuan*',
        required: true,
        formatHint: 'Teks',
        guide: 'Nama lengkap satuan (contoh: Karung, Lusin, Kuintal).',
      },
      {
        key: 'symbol',
        header: 'Simbol*',
        required: true,
        formatHint: 'Singkatan',
        guide: 'Singkatan tampilan di tabel & invoice (contoh: Krg, Lsn, Kw).',
      },
      {
        key: 'category',
        header: 'Kategori',
        formatHint: 'Berat / Kemasan / Jumlah / Waktu / Lainnya',
        guide: 'Kelompok satuan. Default: Lainnya.',
      },
      {
        key: 'isActive',
        header: 'Aktif',
        formatHint: 'Ya / Tidak',
        guide: 'Isi "Ya" atau "Tidak". Default: Ya.',
      },
    ],
    exampleRows: [
      { code: 'STN-091', name: 'Karung', symbol: 'Krg', category: 'Kemasan', isActive: 'Ya' },
      { code: 'STN-092', name: 'Kuintal', symbol: 'Kw', category: 'Berat', isActive: 'Ya' },
    ],
    referenceBlocks: [buildUnitRefBlock(data.units || [])],
    validateRows: (rawRows) => {
      const seenInFile = new Set<string>();
      const now = new Date().toISOString();

      return rawRows.map(({ excelRowNumber, data: raw }): ValidatedImportRow<UnitItem> => {
        const errors: string[] = [];
        const normCode = normalizeMasterCode(cellToString(raw.code));
        const name = cellToString(raw.name);
        const symbol = cellToString(raw.symbol);
        const rawCat = cellToString(raw.category);
        const matchedCat =
          VALID_UNIT_CATEGORIES.find((c) => c.toLowerCase() === rawCat.toLowerCase()) || 'Lainnya';

        if (!normCode) {
          errors.push('Kode wajib diisi');
        } else if (existingCodes.has(normCode)) {
          errors.push(`Kode ${normCode} sudah digunakan di Master Satuan`);
        } else if (seenInFile.has(normCode)) {
          errors.push(`Kode ${normCode} duplikat di dalam file Excel`);
        } else {
          seenInFile.add(normCode);
        }

        if (!name) errors.push('Nama_Satuan wajib diisi');
        if (!symbol) errors.push('Simbol wajib diisi');

        const isValid = errors.length === 0;
        const parsed: UnitItem | undefined = isValid
          ? {
              id: buildUnitDocId(normCode),
              code: normCode,
              codeNormalized: normCode,
              name,
              symbol,
              category: matchedCat,
              isActive: parseExcelBoolean(raw.isActive, true),
              createdAt: now,
              updatedAt: now,
            }
          : undefined;

        return {
          excelRowNumber,
          raw,
          parsed,
          errors,
          isValid,
          previewPrimary: `${normCode || '-'} — ${name || '-'} (${symbol || '-'})`,
          previewSecondary: matchedCat,
        };
      });
    },
  };
}

// ============================================================================
// 4. MASTER DATA — PENJUAL (SELLERS)
// ============================================================================
export function createSellersImportSchema(data: WorkspaceData): ExcelModuleSchema<SellerItem> {
  const existingCodes = new Set(
    (data.sellers || []).map((s) => normalizeMasterCode(s.codeNormalized || s.code))
  );

  return {
    moduleFileName: 'Master_Penjual',
    moduleLabel: 'Master Data — Penjual',
    collectionName: 'sellers',
    columns: [
      {
        key: 'code',
        header: 'Kode*',
        required: true,
        formatHint: `${SELLER_CODE_PREFIX}-010`,
        guide: 'Kode penjual unik (contoh: PNJ-010). Otomatis uppercase & anti-duplikat.',
      },
      {
        key: 'name',
        header: 'Nama_Penjual*',
        required: true,
        formatHint: 'Nama lengkap',
        guide: 'Nama sales / petugas penjualan (terpisah dari Data Pekerja).',
      },
      {
        key: 'roleLabel',
        header: 'Peran',
        formatHint: 'Sales Lapangan / Admin Penjualan / Reseller / Owner',
        guide: 'Peran penjual. Default: Sales Lapangan.',
      },
      {
        key: 'phone',
        header: 'Nomor_WhatsApp',
        formatHint: '08xxxxxxxxxx',
        guide: 'Nomor telepon / WhatsApp aktif (opsional).',
      },
      {
        key: 'isActive',
        header: 'Aktif',
        formatHint: 'Ya / Tidak',
        guide: 'Isi "Ya" atau "Tidak". Default: Ya.',
      },
    ],
    exampleRows: [
      {
        code: 'PNJ-091',
        name: 'Andi Saputra',
        roleLabel: 'Sales Lapangan',
        phone: '081234567890',
        isActive: 'Ya',
      },
    ],
    referenceBlocks: [buildSellerRefBlock(data.sellers || [])],
    validateRows: (rawRows) => {
      const seenInFile = new Set<string>();
      const now = new Date().toISOString();

      return rawRows.map(({ excelRowNumber, data: raw }): ValidatedImportRow<SellerItem> => {
        const errors: string[] = [];
        const normCode = normalizeMasterCode(cellToString(raw.code));
        const name = cellToString(raw.name);
        const roleLabel = cellToString(raw.roleLabel) || 'Sales Lapangan';
        const phone = cellToString(raw.phone);

        if (!normCode) {
          errors.push('Kode wajib diisi');
        } else if (existingCodes.has(normCode)) {
          errors.push(`Kode ${normCode} sudah digunakan di Master Penjual`);
        } else if (seenInFile.has(normCode)) {
          errors.push(`Kode ${normCode} duplikat di dalam file Excel`);
        } else {
          seenInFile.add(normCode);
        }

        if (!name) errors.push('Nama_Penjual wajib diisi');

        const isValid = errors.length === 0;
        const parsed: SellerItem | undefined = isValid
          ? {
              id: buildSellerDocId(normCode),
              code: normCode,
              codeNormalized: normCode,
              name,
              roleLabel,
              phone,
              isActive: parseExcelBoolean(raw.isActive, true),
              createdAt: now,
              updatedAt: now,
            }
          : undefined;

        return {
          excelRowNumber,
          raw,
          parsed,
          errors,
          isValid,
          previewPrimary: `${normCode || '-'} — ${name || '-'}`,
          previewSecondary: `${roleLabel}${phone ? ` · ${phone}` : ''}`,
        };
      });
    },
  };
}

// ============================================================================
// 5. PRODUKSI & SMART FARM (PANEN HARIAN)
// ============================================================================
export function createProductionImportSchema(
  data: WorkspaceData,
  userUid: string
): ExcelModuleSchema<ProductionLog> {
  const cycles = data.masterItems.filter((m) => m.kind === 'cycle' && m.active);
  const firstCycle = cycles[0]?.code || 'SIKLUS-1';
  const today = getTodayWIB();

  return {
    moduleFileName: 'Produksi_Panen',
    moduleLabel: 'Monitor Produksi & Panen',
    collectionName: 'productionLogs',
    columns: [
      { key: 'date', header: 'Tanggal*', required: true, formatHint: 'YYYY-MM-DD', guide: 'Tanggal panen.' },
      { key: 'cycleId', header: 'Kode_Siklus*', required: true, formatHint: firstCycle, guide: 'Kode siklus aktif dari Master Data.' },
      { key: 'harvestKg', header: 'Total_Panen_Kg*', required: true, formatHint: 'Angka > 0', guide: 'Total hasil panen dalam kilogram (misal: 45.5).' },
      { key: 'gradeAKg', header: 'Grade_A_Kg', formatHint: 'Angka', guide: 'Hasil panen Grade A (opsional).' },
      { key: 'gradeBKg', header: 'Grade_B_Kg', formatHint: 'Angka', guide: 'Hasil panen Grade B (opsional).' },
      { key: 'gradeBsKg', header: 'Grade_BS_Kg', formatHint: 'Angka', guide: 'Hasil panen BS / sortiran (opsional).' },
      { key: 'shrinkageKg', header: 'Susut_Kg', formatHint: 'Angka', guide: 'Susut bobot setelah panen (opsional).' },
      { key: 'notes', header: 'Catatan', formatHint: 'Teks', guide: 'Catatan kualitas panen / kondisi kumbung.' },
    ],
    exampleRows: [
      {
        date: today,
        cycleId: firstCycle,
        harvestKg: 48.5,
        gradeAKg: 36,
        gradeBKg: 10.5,
        gradeBsKg: 2,
        shrinkageKg: 0.5,
        notes: 'Panen pagi kondisi tudung optimal',
      },
    ],
    referenceBlocks: [buildMasterRefBlock('Siklus Produksi', cycles)],
    validateRows: (rawRows) => {
      const now = new Date().toISOString();
      return rawRows.map(({ excelRowNumber, data: raw }, idx): ValidatedImportRow<ProductionLog> => {
        const errors: string[] = [];
        const isoDate = normalizeExcelDate(raw.date);
        if (!isoDate) errors.push('Tanggal wajib berformat YYYY-MM-DD');

        const rawCycle = cellToString(raw.cycleId);
        const matchedCycle = cycles.find(
          (c) =>
            c.code.toLowerCase() === rawCycle.toLowerCase() ||
            c.id.toLowerCase() === rawCycle.toLowerCase() ||
            c.name.toLowerCase() === rawCycle.toLowerCase()
        );
        if (!rawCycle) errors.push('Kode_Siklus wajib diisi');
        else if (cycles.length > 0 && !matchedCycle)
          errors.push(`Siklus "${rawCycle}" tidak ditemukan di Master Data`);

        const harvestKg = parseExcelNumber(raw.harvestKg);
        if (harvestKg === null || harvestKg <= 0) errors.push('Total_Panen_Kg wajib angka > 0');

        const gradeAKg = parseExcelNumber(raw.gradeAKg) ?? 0;
        const gradeBKg = parseExcelNumber(raw.gradeBKg) ?? 0;
        const gradeBsKg = parseExcelNumber(raw.gradeBsKg) ?? 0;
        const shrinkageKg = parseExcelNumber(raw.shrinkageKg) ?? 0;

        const isValid = errors.length === 0;
        const parsed: ProductionLog | undefined =
          isValid && isoDate && harvestKg !== null
            ? {
                id: makeBatchUid('prd-imp', idx),
                date: isoDate,
                cycleId: matchedCycle?.code || rawCycle,
                harvestKg,
                gradeAKg,
                gradeBKg,
                gradeBsKg,
                shrinkageKg,
                notes: cellToString(raw.notes).slice(0, 300),
                createdBy: userUid,
                createdAt: now,
                updatedAt: now,
              }
            : undefined;

        return {
          excelRowNumber,
          raw,
          parsed,
          errors,
          isValid,
          previewPrimary: `${isoDate || '-'} · ${matchedCycle?.code || rawCycle || '-'}`,
          previewSecondary: `Panen: ${harvestKg ?? '-'} Kg`,
        };
      });
    },
  };
}

// ============================================================================
// 6. SIKLUS BAGLOG
// ============================================================================
const VALID_BAGLOG_STATUSES: BaglogBatch['status'][] = ['inkubasi', 'produktif', 'afkir'];

export function createBaglogBatchImportSchema(
  data: WorkspaceData,
  userUid = 'import'
): ExcelModuleSchema<BaglogBatch> {
  const cycles = data.masterItems.filter((m) => m.kind === 'cycle' && m.active);
  const vendors = data.masterItems.filter((m) => m.kind === 'vendor' && m.active);
  const firstCycle = cycles[0]?.code || 'SIKLUS-1';
  const firstVendor = vendors[0]?.name || 'Supplier Baglog';
  const existingBatchCodes = new Set(
    (data.baglogBatches || []).map((b) => normalizeMasterCode(b.code))
  );
  const today = getTodayWIB();
  const estAfkirDefault = new Date(Date.now() + 120 * 86400000).toISOString().slice(0, 10);

  return {
    moduleFileName: 'Siklus_Baglog',
    moduleLabel: 'Siklus Baglog & Rak Kumbung',
    collectionName: 'baglogBatches',
    columns: [
      { key: 'code', header: 'Kode_Batch*', required: true, formatHint: 'BGL-2026-01', guide: 'Kode batch baglog unik (dicek anti-duplikat).' },
      { key: 'cycleId', header: 'Kode_Siklus*', required: true, formatHint: firstCycle, guide: 'Kode Siklus Produksi dari Master Data.' },
      { key: 'rackCode', header: 'Kumbung_Rak*', required: true, formatHint: 'Rak A1-A2', guide: 'Lokasi kumbung / rak penyimpanan baglog.' },
      { key: 'supplier', header: 'Supplier_Vendor', formatHint: firstVendor, guide: 'Kode atau nama vendor/supplier baglog dari Master Data.' },
      { key: 'baglogCount', header: 'Jumlah_Baglog*', required: true, formatHint: 'Angka > 0', guide: 'Total jumlah baglog dalam batch.' },
      { key: 'flushNumber', header: 'Flush_Ke', formatHint: '1 - 6', guide: 'Gelombang panen saat ini (1 sampai 6). Default: 1.' },
      { key: 'status', header: 'Status', formatHint: 'inkubasi / produktif / afkir', guide: 'Status batch baglog. Default: inkubasi.' },
      { key: 'startDate', header: 'Tanggal_Masuk', formatHint: 'YYYY-MM-DD', guide: 'Tanggal baglog masuk kumbung (default hari ini).' },
      { key: 'estimatedAfkirDate', header: 'Estimasi_Afkir', formatHint: 'YYYY-MM-DD', guide: 'Estimasi tanggal afkir (default +120 hari).' },
      { key: 'notes', header: 'Catatan', formatHint: 'Opsional', guide: 'Catatan kondisi miselium / rak.' },
    ],
    exampleRows: [
      {
        code: 'BGL-2026-91',
        cycleId: firstCycle,
        rackCode: 'Rak A1-A2',
        supplier: firstVendor,
        baglogCount: 1500,
        flushNumber: 1,
        status: 'inkubasi',
        startDate: today,
        estimatedAfkirDate: estAfkirDefault,
        notes: 'Miselium merata 80%',
      },
    ],
    referenceBlocks: [
      buildMasterRefBlock('Siklus Produksi', cycles),
      buildMasterRefBlock('Supplier / Vendor', vendors),
    ],
    validateRows: (rawRows) => {
      const seenInFile = new Set<string>();
      const now = new Date().toISOString();

      return rawRows.map(({ excelRowNumber, data: raw }, idx): ValidatedImportRow<BaglogBatch> => {
        const errors: string[] = [];
        const code = normalizeMasterCode(cellToString(raw.code));
        if (!code) {
          errors.push('Kode_Batch wajib diisi');
        } else if (existingBatchCodes.has(code)) {
          errors.push(`Kode_Batch ${code} sudah terdaftar`);
        } else if (seenInFile.has(code)) {
          errors.push(`Kode_Batch ${code} duplikat di dalam file Excel`);
        } else {
          seenInFile.add(code);
        }

        const rawCycle = cellToString(raw.cycleId);
        const matchedCycle = cycles.find(
          (c) =>
            c.code.toLowerCase() === rawCycle.toLowerCase() ||
            c.id.toLowerCase() === rawCycle.toLowerCase()
        );
        if (!rawCycle) errors.push('Kode_Siklus wajib diisi');
        else if (cycles.length > 0 && !matchedCycle)
          errors.push(`Siklus "${rawCycle}" tidak ditemukan di Master Data`);

        const rackCode = cellToString(raw.rackCode);
        if (!rackCode) errors.push('Kumbung_Rak wajib diisi');

        const rawSupplier = cellToString(raw.supplier);
        const matchedVendor = rawSupplier
          ? vendors.find(
              (v) =>
                v.code.toLowerCase() === rawSupplier.toLowerCase() ||
                v.id.toLowerCase() === rawSupplier.toLowerCase() ||
                v.name.toLowerCase() === rawSupplier.toLowerCase()
            )
          : undefined;

        const baglogCount = parseExcelNumber(raw.baglogCount);
        if (baglogCount === null || baglogCount <= 0) errors.push('Jumlah_Baglog wajib angka > 0');

        const flushRaw = parseExcelNumber(raw.flushNumber) ?? 1;
        const flushNumber = Math.min(6, Math.max(1, Math.round(flushRaw)));

        const rawStatus = cellToString(raw.status).toLowerCase();
        const status: BaglogBatch['status'] =
          VALID_BAGLOG_STATUSES.find((s) => s === rawStatus) ||
          (rawStatus.includes('panen') ? 'produktif' : rawStatus.includes('selesai') ? 'afkir' : 'inkubasi');

        const startDate = normalizeExcelDate(raw.startDate) || today;
        const estimatedAfkirDate = normalizeExcelDate(raw.estimatedAfkirDate) || estAfkirDefault;

        const isValid = errors.length === 0;
        const parsed: BaglogBatch | undefined =
          isValid && baglogCount !== null
            ? {
                id: makeBatchUid('blg-imp', idx),
                code,
                cycleId: matchedCycle?.code || rawCycle,
                supplier: matchedVendor?.name || rawSupplier || 'Internal',
                supplierId: matchedVendor?.id || '',
                rackCode,
                baglogCount: Math.round(baglogCount),
                startDate,
                estimatedAfkirDate,
                flushNumber,
                contaminatedCount: 0,
                status,
                notes: cellToString(raw.notes).slice(0, 300),
                createdBy: userUid,
                createdAt: now,
                updatedAt: now,
              }
            : undefined;

        return {
          excelRowNumber,
          raw,
          parsed,
          errors,
          isValid,
          previewPrimary: `${code || '-'} · ${rackCode || '-'}`,
          previewSecondary: `${baglogCount ?? 0} baglog · ${status}`,
        };
      });
    },
  };
}

// ============================================================================
// 7. MONITOR SUHU & RH
// ============================================================================
export function createClimateImportSchema(
  data: WorkspaceData,
  userUid: string
): ExcelModuleSchema<ClimateLog> {
  const cycles = data.masterItems.filter((m) => m.kind === 'cycle' && m.active);
  const firstCycle = cycles[0]?.code || 'SIKLUS-1';
  const today = getTodayWIB();

  return {
    moduleFileName: 'Monitor_Suhu_RH',
    moduleLabel: 'Monitor Suhu & Kelembapan (RH)',
    collectionName: 'climateLogs',
    columns: [
      { key: 'date', header: 'Tanggal*', required: true, formatHint: 'YYYY-MM-DD', guide: 'Tanggal pencatatan iklim.' },
      { key: 'cycleId', header: 'Kode_Siklus*', required: true, formatHint: firstCycle, guide: 'Kode Siklus Produksi dari Master Data.' },
      { key: 'temp07', header: 'Suhu_07*', required: true, formatHint: '°C (misal: 25.5)', guide: 'Suhu pukul 07:00 WIB.' },
      { key: 'rh07', header: 'RH_07*', required: true, formatHint: '% (misal: 86)', guide: 'Kelembapan pukul 07:00 WIB.' },
      { key: 'temp12', header: 'Suhu_12*', required: true, formatHint: '°C (misal: 28.0)', guide: 'Suhu pukul 12:00 WIB.' },
      { key: 'rh12', header: 'RH_12*', required: true, formatHint: '% (misal: 82)', guide: 'Kelembapan pukul 12:00 WIB.' },
      { key: 'temp15', header: 'Suhu_15*', required: true, formatHint: '°C (misal: 27.0)', guide: 'Suhu pukul 15:00 WIB.' },
      { key: 'rh15', header: 'RH_15*', required: true, formatHint: '% (misal: 84)', guide: 'Kelembapan pukul 15:00 WIB.' },
      { key: 'notes', header: 'Catatan', formatHint: 'Opsional', guide: 'Catatan cuaca / penyemprotan kabut.' },
    ],
    exampleRows: [
      {
        date: today,
        cycleId: firstCycle,
        temp07: 24.8,
        rh07: 88,
        temp12: 27.5,
        rh12: 83,
        temp15: 26.2,
        rh15: 86,
        notes: 'Pengkabutan normal 3x sehari',
      },
    ],
    referenceBlocks: [buildMasterRefBlock('Siklus Produksi', cycles)],
    validateRows: (rawRows) => {
      const now = new Date().toISOString();
      return rawRows.map(({ excelRowNumber, data: raw }, idx): ValidatedImportRow<ClimateLog> => {
        const errors: string[] = [];
        const isoDate = normalizeExcelDate(raw.date);
        if (!isoDate) errors.push('Tanggal wajib berformat YYYY-MM-DD');

        const rawCycle = cellToString(raw.cycleId);
        const matchedCycle = cycles.find(
          (c) =>
            c.code.toLowerCase() === rawCycle.toLowerCase() ||
            c.id.toLowerCase() === rawCycle.toLowerCase()
        );
        if (!rawCycle) errors.push('Kode_Siklus wajib diisi');
        else if (cycles.length > 0 && !matchedCycle)
          errors.push(`Siklus "${rawCycle}" tidak ditemukan di Master Data`);

        const t07 = parseExcelNumber(raw.temp07);
        const r07 = parseExcelNumber(raw.rh07);
        const t12 = parseExcelNumber(raw.temp12);
        const r12 = parseExcelNumber(raw.rh12);
        const t15 = parseExcelNumber(raw.temp15);
        const r15 = parseExcelNumber(raw.rh15);

        if (t07 === null || t12 === null || t15 === null) errors.push('Suhu 07/12/15 wajib angka valid');
        if (r07 === null || r12 === null || r15 === null) errors.push('RH 07/12/15 wajib angka valid');

        const isValid = errors.length === 0;
        const parsed: ClimateLog | undefined =
          isValid &&
          isoDate &&
          t07 !== null &&
          r07 !== null &&
          t12 !== null &&
          r12 !== null &&
          t15 !== null &&
          r15 !== null
            ? {
                id: makeBatchUid('clm-imp', idx),
                date: isoDate,
                cycleId: matchedCycle?.code || rawCycle,
                temp07: t07,
                rh07: r07,
                temp12: t12,
                rh12: r12,
                temp15: t15,
                rh15: r15,
                notes: cellToString(raw.notes).slice(0, 300),
                createdBy: userUid,
                createdAt: now,
                updatedAt: now,
              }
            : undefined;

        return {
          excelRowNumber,
          raw,
          parsed,
          errors,
          isValid,
          previewPrimary: `${isoDate || '-'} · ${matchedCycle?.code || rawCycle || '-'}`,
          previewSecondary: `Suhu ${t07 ?? '-'}/${t12 ?? '-'}/${t15 ?? '-'}°C · RH ${r07 ?? '-'}/${r12 ?? '-'}/${r15 ?? '-'}%`,
        };
      });
    },
  };
}

// ============================================================================
// 8. ABSENSI & PENGGAJIAN PEKERJA
// ============================================================================
export function createAttendanceImportSchema(
  data: WorkspaceData,
  userUid: string
): ExcelModuleSchema<AttendanceLog> {
  const cycles = data.masterItems.filter((m) => m.kind === 'cycle' && m.active);
  const workers = data.masterItems.filter((m) => m.kind === 'worker' && m.active);
  const firstCycle = cycles[0]?.code || 'SIKLUS-1';
  const firstWorker = workers[0];
  const today = getTodayWIB();

  return {
    moduleFileName: 'Absensi_Penggajian',
    moduleLabel: 'Absensi & Penggajian Pekerja',
    collectionName: 'attendanceLogs',
    columns: [
      { key: 'date', header: 'Tanggal*', required: true, formatHint: 'YYYY-MM-DD', guide: 'Tanggal kerja / absensi.' },
      { key: 'cycleId', header: 'Kode_Siklus*', required: true, formatHint: firstCycle, guide: 'Kode Siklus Produksi dari Master Data.' },
      { key: 'workerCode', header: 'Kode_Pekerja*', required: true, formatHint: firstWorker?.code || 'PKJ-001', guide: 'Kode atau nama Pekerja dari Master Data Pekerja.' },
      { key: 'workDays', header: 'Hari_Kerja', formatHint: 'Angka (misal: 1 atau 0.5)', guide: 'Jumlah hari kerja untuk skema Harian (default: 1).' },
      { key: 'harvestKg', header: 'Panen_Kg', formatHint: 'Angka (misal: 35)', guide: 'Jumlah panen Kg untuk skema Per KG.' },
      { key: 'notes', header: 'Catatan', formatHint: 'Opsional', guide: 'Catatan kehadiran / lembur.' },
    ],
    exampleRows: [
      {
        date: today,
        cycleId: firstCycle,
        workerCode: firstWorker?.code || 'PKJ-001',
        workDays: 1,
        harvestKg: 0,
        notes: 'Hadir penuh shift pagi',
      },
    ],
    referenceBlocks: [
      buildMasterRefBlock('Data Pekerja', workers),
      buildMasterRefBlock('Siklus Produksi', cycles),
    ],
    validateRows: (rawRows) => {
      const now = new Date().toISOString();
      return rawRows.map(({ excelRowNumber, data: raw }, idx): ValidatedImportRow<AttendanceLog> => {
        const errors: string[] = [];
        const isoDate = normalizeExcelDate(raw.date);
        if (!isoDate) errors.push('Tanggal wajib berformat YYYY-MM-DD');

        const rawCycle = cellToString(raw.cycleId);
        const matchedCycle = cycles.find(
          (c) =>
            c.code.toLowerCase() === rawCycle.toLowerCase() ||
            c.id.toLowerCase() === rawCycle.toLowerCase()
        );
        if (!rawCycle) errors.push('Kode_Siklus wajib diisi');
        else if (cycles.length > 0 && !matchedCycle)
          errors.push(`Siklus "${rawCycle}" tidak ditemukan di Master Data`);

        const rawWorker = cellToString(raw.workerCode);
        const matchedWorker = workers.find(
          (w) =>
            w.code.toLowerCase() === rawWorker.toLowerCase() ||
            w.id.toLowerCase() === rawWorker.toLowerCase() ||
            w.name.toLowerCase() === rawWorker.toLowerCase()
        );
        if (!rawWorker) errors.push('Kode_Pekerja wajib diisi');
        else if (!matchedWorker)
          errors.push(`Pekerja "${rawWorker}" tidak ditemukan di Master Data Pekerja`);

        const workDays = parseExcelNumber(raw.workDays) ?? 1;
        const harvestKg = parseExcelNumber(raw.harvestKg) ?? 0;

        const isValid = errors.length === 0;
        let parsed: AttendanceLog | undefined;

        if (isValid && isoDate && matchedWorker) {
          const scheme =
            String(matchedWorker.meta.wageScheme || '').toLowerCase().includes('kg')
              ? 'Per KG'
              : 'Harian';
          const rate = Number(matchedWorker.meta.rate || 0);
          const totalWage = Math.round(scheme === 'Per KG' ? harvestKg * rate : workDays * rate);

          parsed = {
            id: makeBatchUid('att-imp', idx),
            date: isoDate,
            cycleId: matchedCycle?.code || rawCycle,
            workerId: matchedWorker.id,
            workerName: matchedWorker.name,
            wageScheme: scheme,
            rateSnapshot: rate,
            workDays: scheme === 'Harian' ? workDays : 0,
            harvestKg: scheme === 'Per KG' ? harvestKg : 0,
            totalWage,
            paid: false,
            notes: cellToString(raw.notes).slice(0, 300),
            createdBy: userUid,
            createdAt: now,
            updatedAt: now,
          };
        }

        return {
          excelRowNumber,
          raw,
          parsed,
          errors,
          isValid,
          previewPrimary: `${isoDate || '-'} · ${matchedWorker?.name || rawWorker || '-'}`,
          previewSecondary: matchedWorker
            ? `${String(matchedWorker.meta.wageScheme || 'Harian')} · ${parsed ? `Rp ${parsed.totalWage.toLocaleString('id-ID')}` : '-'}`
            : 'Pekerja tidak valid',
        };
      });
    },
  };
}
