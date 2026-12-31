import type {
  MasterItem,
  ProfitSharingSnapshot,
  ProfitSharingWaterfallConfig,
  TenantSettings,
  Transaction,
} from '../types';
import { computeCapexDepreciation, computeOpexSplit } from './accounting';
import { formatDateID, formatIDR, formatInteger, formatPercent } from './format';

export const DEFAULT_WATERFALL_CONFIG: ProfitSharingWaterfallConfig = {
  deductOpex: true,
  deductBaglogReserve: false,
  baglogReserveMode: 'percent',
  baglogReservePercent: 15,
  baglogReservePerBaglog: 2500,
  deductCapexDepreciation: false,
  deductZakat: true,
  zakatRate: 2.5,
  zakatTiming: 'before_split',
  includePrincipalReturn: false,
  principalReturnAmount: 0,
  investorShareRate: 50,
  managerShareRate: 50,
};

export function extractInvestorWaterfallConfig(
  investor: MasterItem | undefined,
  settings: TenantSettings
): ProfitSharingWaterfallConfig {
  const m = investor?.meta || {};
  const invShare = Number(m.psInvestorShareRate ?? settings.investorShareRate ?? 50);
  const clampedInvShare = Math.max(0, Math.min(100, Number.isFinite(invShare) ? invShare : 50));
  const mgrShare = Math.max(0, Math.min(100, 100 - clampedInvShare));
  return {
    deductOpex: m.psDeductOpex !== undefined ? Boolean(m.psDeductOpex) : true,
    deductBaglogReserve: Boolean(m.psDeductBaglogReserve ?? false),
    baglogReserveMode: m.psBaglogReserveMode === 'per_baglog' ? 'per_baglog' : 'percent',
    baglogReservePercent: Math.max(0, Math.min(100, Number(m.psBaglogReservePercent ?? 15) || 0)),
    baglogReservePerBaglog: Math.max(0, Number(m.psBaglogReservePerBaglog ?? 2500) || 0),
    deductCapexDepreciation:
      m.psDeductCapexDepreciation !== undefined
        ? Boolean(m.psDeductCapexDepreciation)
        : Boolean(settings.includeDepreciationInProfit ?? false),
    deductZakat: m.psDeductZakat !== undefined ? Boolean(m.psDeductZakat) : (settings.zakatRate ?? 2.5) > 0,
    zakatRate: Math.max(0, Math.min(100, Number(m.psZakatRate ?? settings.zakatRate ?? 2.5) || 0)),
    zakatTiming: m.psZakatTiming === 'after_split' ? 'after_split' : 'before_split',
    includePrincipalReturn: Boolean(m.psIncludePrincipalReturn ?? false),
    principalReturnAmount: Math.max(0, Number(m.psPrincipalReturnAmount ?? 0) || 0),
    investorShareRate: clampedInvShare,
    managerShareRate: mgrShare,
  };
}

export function serializeWaterfallConfigToMeta(
  config: ProfitSharingWaterfallConfig
): Record<string, string | number | boolean> {
  return {
    psDeductOpex: Boolean(config.deductOpex),
    psDeductBaglogReserve: Boolean(config.deductBaglogReserve),
    psBaglogReserveMode: config.baglogReserveMode === 'per_baglog' ? 'per_baglog' : 'percent',
    psBaglogReservePercent: Number(config.baglogReservePercent) || 0,
    psBaglogReservePerBaglog: Number(config.baglogReservePerBaglog) || 0,
    psDeductCapexDepreciation: Boolean(config.deductCapexDepreciation),
    psDeductZakat: Boolean(config.deductZakat),
    psZakatRate: Number(config.zakatRate) || 0,
    psZakatTiming: config.zakatTiming === 'after_split' ? 'after_split' : 'before_split',
    psIncludePrincipalReturn: Boolean(config.includePrincipalReturn),
    psPrincipalReturnAmount: Number(config.principalReturnAmount) || 0,
    psInvestorShareRate: Number(config.investorShareRate) || 50,
  };
}

export interface WaterfallBaseMetrics {
  totalRevenue: number; // PJL non-retur
  rawOpex: number; // OPX total
  rawCapexDepreciation: number; // CAPEX depreciation allocation for the period
  totalCycleBaglogs: number;
  investorBaglogs: number;
  investorOwnershipPct: number; // 0..100
  investorActualCapital: number;
  investorAgreedCapital: number;
  investorReturnedCapital: number;
}

export interface WaterfallBreakdownResult {
  totalRevenue: number;
  opexAmount: number;
  baglogReserveAmount: number;
  capexDepreciationAmount: number;
  zakatBeforeAmount: number;
  totalDeductionsBeforeSplit: number;
  netDistributable: number;
  investorPoolTotal: number;
  managerPoolTotal: number;
  investorOwnershipPct: number;
  investorGrossShare: number;
  zakatAfterAmount: number;
  principalReturnAmount: number;
  netPayableToInvestor: number;
  managerShareAmount: number;
}

/**
 * Mengumpulkan basis finansial periode/siklus untuk kalkulasi Waterfall Profit Sharing.
 * 100% client-side (0 tambahan Firestore reads).
 */
export function computeWaterfallBaseMetrics(params: {
  transactions: Transaction[];
  allTransactions: Transaction[];
  masterItems: MasterItem[];
  settings: TenantSettings;
  cycleId: string;
  investorId: string;
}): WaterfallBaseMetrics {
  const { transactions, allTransactions, masterItems, settings, cycleId, investorId } = params;

  // Basis Awal (Wajib): Total Omzet Penjualan Jamur (PJL, non-retur)
  const totalRevenue = transactions
    .filter((t) => {
      if (t.txCode !== 'PJL') return false;
      const desc = `${t.description || ''} ${t.category || ''} ${t.notes || ''}`.toLowerCase();
      if (desc.includes('retur')) return false;
      return t.total > 0;
    })
    .reduce((sum, t) => sum + Math.max(0, Number(t.total) || 0), 0);

  const opexSplit = computeOpexSplit(transactions, masterItems);
  const rawOpex = opexSplit.totalOpex;

  // CAPEX Depreciation: hitung penyusutan aset CAPEX aktif
  const capexReport = computeCapexDepreciation(
    allTransactions,
    masterItems,
    undefined,
    settings.depreciationMethod || 'Garis Lurus'
  );
  // 1 siklus jamur tiram umumnya ~3 bulan; jika ALL gunakan akumulasi berjalan, jika 1 siklus gunakan alokasi 3 bulan (atau minimal 1 bulan)
  const rawCapexDepreciation = Math.round(
    cycleId === 'ALL'
      ? capexReport.totalAccumulated
      : capexReport.totalMonthlyDepreciation * 3
  );

  const investors = masterItems.filter((m) => m.kind === 'investor' && m.active);
  const totalBaglogsInvestors = investors.reduce(
    (s, inv) => s + (Number(inv.meta.baglogCount) || 0),
    0
  );
  const totalCapitalInvestors = investors.reduce(
    (s, inv) => s + (Number(inv.meta.agreedCapital) || 0),
    0
  );

  const selectedInv = investors.find((i) => i.id === investorId) || investors[0];
  const investorBaglogs = Number(selectedInv?.meta.baglogCount || 0);
  const investorAgreedCapital = Number(selectedInv?.meta.agreedCapital || 0);

  const cycleMaster = masterItems.find(
    (m) => m.kind === 'cycle' && (m.code === cycleId || m.id === cycleId)
  );
  const totalCycleBaglogs =
    Number(cycleMaster?.meta.baglogCount || 0) || totalBaglogsInvestors || 10000;

  let investorOwnershipPct = 100;
  if (selectedInv) {
    if (totalBaglogsInvestors > 0 && investorBaglogs > 0) {
      investorOwnershipPct = (investorBaglogs / totalBaglogsInvestors) * 100;
    } else if (totalCapitalInvestors > 0 && investorAgreedCapital > 0) {
      investorOwnershipPct = (investorAgreedCapital / totalCapitalInvestors) * 100;
    } else if (investors.length > 0) {
      investorOwnershipPct = 100 / investors.length;
    }
  }

  const invMatch = (t: Transaction) =>
    Boolean(
      selectedInv &&
        (t.investorId === selectedInv.id ||
          t.investorId === selectedInv.code ||
          t.counterparty.toLowerCase() === selectedInv.name.toLowerCase())
    );

  const investorActualCapital = allTransactions
    .filter((t) => t.txCode === 'MDL' && invMatch(t))
    .reduce((s, t) => s + (Number(t.total) || 0), 0);

  const investorReturnedCapital = allTransactions
    .filter((t) => t.txCode === 'PMD' && invMatch(t))
    .reduce((s, t) => s + (Number(t.total) || 0), 0);

  return {
    totalRevenue: Math.round(totalRevenue),
    rawOpex: Math.round(rawOpex),
    rawCapexDepreciation: Math.round(rawCapexDepreciation),
    totalCycleBaglogs,
    investorBaglogs,
    investorOwnershipPct,
    investorActualCapital: Math.round(investorActualCapital),
    investorAgreedCapital: Math.round(investorAgreedCapital),
    investorReturnedCapital: Math.round(investorReturnedCapital),
  };
}

/**
 * Rumus Waterfall Otomatis (useMemo client-side):
 * 1. Basis = Total Omzet (PJL non-retur)
 * 2. Kurangi bertahap: OPEX -> Cadangan Baglog -> Penyusutan CAPEX -> Zakat Sebelum (jika aktif)
 * 3. Laba Bersih Siap Bagi = max(0, Basis - Total Pengurang Aktif)
 * 4. Porsi Investor = Laba Bersih Siap Bagi * (% Pool Investor) * (% Kepemilikan Investor)
 * 5. Kurangi Zakat Sesudah (jika mode sesudah aktif) + Tambah Pengembalian Pokok Modal (PMD) (jika aktif)
 * 6. Total Bersih Diterima Investor (Rp)
 */
export function calculateWaterfallProfitSharing(
  base: WaterfallBaseMetrics,
  config: ProfitSharingWaterfallConfig,
  ownershipPctOverride?: number
): WaterfallBreakdownResult {
  const totalRevenue = Math.max(0, Math.round(base.totalRevenue));
  const opexAmount = config.deductOpex ? Math.max(0, Math.round(base.rawOpex)) : 0;

  let baglogReserveAmount = 0;
  if (config.deductBaglogReserve) {
    if (config.baglogReserveMode === 'per_baglog') {
      const baglogCount = Math.max(
        0,
        Number(config.baglogReserveCountOverride ?? base.totalCycleBaglogs) || 0
      );
      baglogReserveAmount = Math.round(baglogCount * Math.max(0, config.baglogReservePerBaglog));
    } else {
      const pct = Math.max(0, Math.min(100, Number(config.baglogReservePercent) || 0));
      const baseForReserve = Math.max(0, totalRevenue - opexAmount);
      baglogReserveAmount = Math.round(baseForReserve * (pct / 100));
    }
  }

  const capexDepreciationAmount = config.deductCapexDepreciation
    ? Math.max(0, Math.round(base.rawCapexDepreciation))
    : 0;

  const afterOperational = totalRevenue - opexAmount - baglogReserveAmount - capexDepreciationAmount;
  const zakatRate = Math.max(0, Math.min(100, Number(config.zakatRate) || 0));

  const zakatBeforeAmount =
    config.deductZakat && config.zakatTiming === 'before_split' && afterOperational > 0
      ? Math.round(afterOperational * (zakatRate / 100))
      : 0;

  const totalDeductionsBeforeSplit =
    opexAmount + baglogReserveAmount + capexDepreciationAmount + zakatBeforeAmount;

  const netDistributable = Math.max(0, totalRevenue - totalDeductionsBeforeSplit);

  const invPoolRate = Math.max(0, Math.min(100, Number(config.investorShareRate) || 0));
  const mgrPoolRate = Math.max(0, Math.min(100, 100 - invPoolRate));

  const investorPoolTotal = Math.round(netDistributable * (invPoolRate / 100));
  const managerPoolTotal = Math.round(netDistributable * (mgrPoolRate / 100));

  const ownershipPct = Math.max(
    0,
    Math.min(100, ownershipPctOverride !== undefined ? ownershipPctOverride : base.investorOwnershipPct)
  );
  const investorGrossShare = Math.round(investorPoolTotal * (ownershipPct / 100));

  const zakatAfterAmount =
    config.deductZakat && config.zakatTiming === 'after_split' && investorGrossShare > 0
      ? Math.round(investorGrossShare * (zakatRate / 100))
      : 0;

  const principalReturnAmount = config.includePrincipalReturn
    ? Math.max(0, Math.round(Number(config.principalReturnAmount) || 0))
    : 0;

  const netPayableToInvestor = Math.max(
    0,
    investorGrossShare - zakatAfterAmount + principalReturnAmount
  );

  return {
    totalRevenue,
    opexAmount,
    baglogReserveAmount,
    capexDepreciationAmount,
    zakatBeforeAmount,
    totalDeductionsBeforeSplit,
    netDistributable,
    investorPoolTotal,
    managerPoolTotal,
    investorOwnershipPct: ownershipPct,
    investorGrossShare,
    zakatAfterAmount,
    principalReturnAmount,
    netPayableToInvestor,
    managerShareAmount: managerPoolTotal,
  };
}

export function buildWhatIfSimulationWaMessage(params: {
  farmName: string;
  investorName: string;
  periodLabel: string;
  schemeA: { label: string; result: WaterfallBreakdownResult; config: ProfitSharingWaterfallConfig };
  schemeB: { label: string; result: WaterfallBreakdownResult; config: ProfitSharingWaterfallConfig };
}): string {
  const { farmName, investorName, periodLabel, schemeA, schemeB } = params;
  const diff = schemeA.result.netPayableToInvestor - schemeB.result.netPayableToInvestor;
  const diffPct =
    schemeB.result.netPayableToInvestor > 0
      ? (diff / schemeB.result.netPayableToInvestor) * 100
      : 0;

  const describeToggles = (cfg: ProfitSharingWaterfallConfig) => {
    const active: string[] = [];
    if (cfg.deductOpex) active.push('OPEX');
    if (cfg.deductBaglogReserve) {
      active.push(
        cfg.baglogReserveMode === 'per_baglog'
          ? `Cadangan Baglog (${formatIDR(cfg.baglogReservePerBaglog)}/bgl)`
          : `Cadangan Baglog (${cfg.baglogReservePercent}%)`
      );
    }
    if (cfg.deductCapexDepreciation) active.push('Penyusutan CAPEX');
    if (cfg.deductZakat) {
      active.push(`Zakat ${cfg.zakatRate}% (${cfg.zakatTiming === 'before_split' ? 'Sebelum' : 'Sesudah'} Bagi)`);
    }
    if (cfg.includePrincipalReturn && cfg.principalReturnAmount > 0) {
      active.push(`Pokok PMD ${formatIDR(cfg.principalReturnAmount)}`);
    }
    return active.length > 0 ? active.join(', ') : 'Tanpa potongan';
  };

  return [
    `*SIMULASI PERBANDINGAN BAGI HASIL (WHAT-IF) — ${farmName.toUpperCase()}*`,
    `Investor: *${investorName}*`,
    `Periode/Siklus: ${periodLabel}`,
    `Basis Omzet (PJL): *${formatIDR(schemeA.result.totalRevenue)}*`,
    ``,
    `📌 *${schemeA.label}*`,
    `Komponen Aktif: ${describeToggles(schemeA.config)}`,
    `Laba Siap Bagi: ${formatIDR(schemeA.result.netDistributable)}`,
    `Bersih Diterima Investor: *${formatIDR(schemeA.result.netPayableToInvestor)}*`,
    ``,
    `📌 *${schemeB.label}*`,
    `Komponen Aktif: ${describeToggles(schemeB.config)}`,
    `Laba Siap Bagi: ${formatIDR(schemeB.result.netDistributable)}`,
    `Bersih Diterima Investor: *${formatIDR(schemeB.result.netPayableToInvestor)}*`,
    ``,
    `📊 *Selisih (Skema A vs Skema B):*`,
    `${diff >= 0 ? '+' : ''}${formatIDR(diff)} (${diffPct >= 0 ? '+' : ''}${formatPercent(diffPct)})`,
    ``,
    `_Disimulasikan transparan melalui FARMO HUB._`,
  ].join('\n');
}

export function buildProfitSharingConfirmWaMessage(params: {
  farmName: string;
  snapshot: ProfitSharingSnapshot;
}): string {
  const { farmName, snapshot } = params;
  const statusText =
    snapshot.status === 'SUDAH_DIBAYAR'
      ? 'SUDAH DIBAYAR ✅'
      : snapshot.status === 'SIAP_DIBAGI'
        ? 'SIAP DIBAGI (Menunggu Transfer)'
        : 'DRAFT';

  const lines = [
    `*LAPORAN BAGI HASIL (PROFIT SHARING) — ${farmName.toUpperCase()}*`,
    `Investor: *${snapshot.investorName}* (${snapshot.investorCode})`,
    `Periode / Siklus: *${snapshot.periodLabel}*`,
    `Kepemilikan: ${formatPercent(snapshot.ownershipPct)} (${formatInteger(snapshot.baglogCount)} baglog)`,
    `Status Pembayaran: *${statusText}*`,
    ``,
    `• Total Omzet (PJL): ${formatIDR(snapshot.totalRevenue)}`,
    ...(snapshot.opexAmount > 0 ? [`• Potongan OPEX: -${formatIDR(snapshot.opexAmount)}`] : []),
    ...(snapshot.baglogReserveAmount > 0
      ? [`• Cadangan Baglog: -${formatIDR(snapshot.baglogReserveAmount)}`]
      : []),
    ...(snapshot.capexDepreciationAmount > 0
      ? [`• Penyusutan CAPEX: -${formatIDR(snapshot.capexDepreciationAmount)}`]
      : []),
    ...(snapshot.zakatBeforeAmount > 0
      ? [`• Zakat Sebelum Bagi: -${formatIDR(snapshot.zakatBeforeAmount)}`]
      : []),
    `• Laba Bersih Siap Bagi: *${formatIDR(snapshot.netDistributable)}*`,
    `• Porsi Investor (${formatPercent(snapshot.config.investorShareRate)} × ${formatPercent(snapshot.ownershipPct)}): ${formatIDR(snapshot.investorGrossShare)}`,
    ...(snapshot.zakatAfterAmount > 0
      ? [`• Zakat Sesudah Bagi: -${formatIDR(snapshot.zakatAfterAmount)}`]
      : []),
    ...(snapshot.principalReturnAmount > 0
      ? [`• Pengembalian Pokok (PMD): +${formatIDR(snapshot.principalReturnAmount)}`]
      : []),
    ``,
    `💰 *TOTAL BERSIH DITERIMA: ${formatIDR(snapshot.netPayableToInvestor)}*`,
    ...(snapshot.paidAt ? [`Tanggal Transfer: ${formatDateID(snapshot.paidAt.slice(0, 10))}`] : []),
    ...(snapshot.pmdTxNumber ? [`No. Jurnal Kas PMD: ${snapshot.pmdTxNumber}`] : []),
    ``,
    `Mohon balas pesan ini untuk konfirmasi penerimaan laporan / dana bagi hasil. Terima kasih 🙏`,
  ];
  return lines.join('\n');
}
