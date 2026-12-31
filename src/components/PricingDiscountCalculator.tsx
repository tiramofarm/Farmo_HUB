import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  MessageCircle,
  Percent,
  RefreshCw,
  Scale,
  Sparkles,
  Tag,
  TrendingUp,
} from 'lucide-react';
import type { WorkspaceData } from '../types';
import { computeExecutiveKPIs } from '../utils/accounting';
import {
  formatIDR,
  formatNumber,
  formatQty,
  getActiveNumberFormat,
  getDecimalPlaceholder,
  parseLocalizedDecimal,
} from '../utils/format';
import { SPRING_TACTILE } from '../utils/motion';
import { buildPricingQuoteMessage } from '../utils/whatsappTemplates';
import { WhatsAppPreviewModal, type WhatsAppPreviewPayload } from './WhatsAppPreviewModal';

interface PricingDiscountCalculatorProps {
  data: WorkspaceData;
}

interface BulkTierPreset {
  id: string;
  label: string;
  minKg: number;
  discountPct: number;
}

const BULK_TIERS: BulkTierPreset[] = [
  { id: 't0', label: 'Normal (0%)', minKg: 1, discountPct: 0 },
  { id: 't20', label: '≥ 20 Kg (5%)', minKg: 20, discountPct: 5 },
  { id: 't50', label: '≥ 50 Kg (10%)', minKg: 50, discountPct: 10 },
  { id: 't100', label: '≥ 100 Kg (15%)', minKg: 100, discountPct: 15 },
];

export function PricingDiscountCalculator({ data }: PricingDiscountCalculatorProps) {
  // Compute live HPP/Kg from active workspace data
  const liveMetrics = useMemo(() => {
    const kpis = computeExecutiveKPIs(
      data.transactions,
      data.productionLogs,
      data.masterItems,
      data.settings,
      'ALL',
      data.attendanceLogs,
      data.transactions
    );
    const totalCost = kpis.totalOpex + (kpis.depreciationApplied || 0);
    const hasHarvest = kpis.totalHarvestKg > 0;
    const computedHpp = hasHarvest ? Math.round(totalCost / kpis.totalHarvestKg) : 8500;
    const safeHpp = computedHpp > 0 ? computedHpp : 8500;

    // Resolve standard channel prices from Master Data salesType
    const salesTypes = data.masterItems.filter((m) => m.kind === 'salesType' && m.active);
    const findChannelPrice = (keywords: string[], fallback: number): { name: string; price: number } => {
      const found = salesTypes.find((m) => {
        const hay = `${m.name} ${m.code}`.toLowerCase();
        return keywords.some((k) => hay.includes(k));
      });
      const price = Number(found?.meta?.defaultPrice || 0);
      return {
        name: found?.name || keywords[0].charAt(0).toUpperCase() + keywords[0].slice(1),
        price: price > 0 ? price : fallback,
      };
    };

    const ecer = findChannelPrice(['ecer', 'retail', 'konsumen'], 18000);
    const reseller = findChannelPrice(['reseller', 'agen', 'warung', 'toko'], 15500);
    const bandar = findChannelPrice(['bandar', 'grosir', 'tengkulak', 'pasar'], 13500);

    // Product grade prices (if any)
    const products = data.masterItems
      .filter((m) => m.kind === 'product' && m.active && Number(m.meta?.defaultPrice || 0) > 0)
      .map((m) => ({
        id: m.id,
        name: m.name,
        price: Number(m.meta.defaultPrice),
      }));

    return {
      hppPerKg: safeHpp,
      isLiveHpp: hasHarvest && computedHpp > 0,
      totalHarvestKg: kpis.totalHarvestKg,
      totalCost,
      channels: [
        { key: 'ecer', label: ecer.name || 'Ecer', defaultPrice: ecer.price, accent: '#0B5D2A' },
        { key: 'reseller', label: reseller.name || 'Reseller', defaultPrice: reseller.price, accent: '#15803D' },
        { key: 'bandar', label: bandar.name || 'Bandar', defaultPrice: bandar.price, accent: '#D98A36' },
      ],
      products,
    };
  }, [data]);

  const [selectedChannel, setSelectedChannel] = useState<string>(liveMetrics.channels[0].label);
  const [normalPrice, setNormalPrice] = useState<number>(liveMetrics.channels[0].defaultPrice);
  const [qtyKg, setQtyKg] = useState<number>(50);
  const [discountPct, setDiscountPct] = useState<number>(10);
  const [extraCostPerTx, setExtraCostPerTx] = useState<number>(15000);
  const [customHpp, setCustomHpp] = useState<number | null>(null);
  const [waPayload, setWaPayload] = useState<WhatsAppPreviewPayload | null>(null);

  const activeHppPerKg = customHpp !== null ? Math.max(0, customHpp) : liveMetrics.hppPerKg;

  const calc = useMemo(() => {
    const safeQty = Math.max(0.5, qtyKg || 0);
    const safePrice = Math.max(0, normalPrice || 0);
    const safeDisc = Math.min(80, Math.max(0, discountPct || 0));
    const safeExtra = Math.max(0, extraCostPerTx || 0);

    const netPricePerKg = Math.round(safePrice * (1 - safeDisc / 100));
    const extraPerKg = safeExtra / safeQty;
    const bepMinPricePerKg = Math.ceil(activeHppPerKg + extraPerKg);
    const grossOrderTotal = Math.round(safePrice * safeQty);
    const discountRupiah = Math.round(grossOrderTotal - netPricePerKg * safeQty);
    const netRevenueTotal = Math.round(netPricePerKg * safeQty);
    const totalProductionCost = Math.round(activeHppPerKg * safeQty);
    const totalCostAll = totalProductionCost + safeExtra;
    const netProfit = netRevenueTotal - totalCostAll;
    const profitPerKg = netProfit / safeQty;
    const marginPct = netRevenueTotal > 0 ? (netProfit / netRevenueTotal) * 100 : 0;

    const isBelowHpp = netPricePerKg < activeHppPerKg;
    const isBelowBep = netPricePerKg < bepMinPricePerKg;

    const channelComparison = liveMetrics.channels.map((ch) => {
      const chNetPerKg = Math.round(ch.defaultPrice * (1 - safeDisc / 100));
      const chRev = Math.round(chNetPerKg * safeQty);
      const chProfit = chRev - totalCostAll;
      const chMargin = chRev > 0 ? (chProfit / chRev) * 100 : 0;
      return {
        ...ch,
        netPerKg: chNetPerKg,
        revenue: chRev,
        profit: chProfit,
        marginPct: chMargin,
        isLoss: chProfit < 0,
      };
    });

    return {
      safeQty,
      netPricePerKg,
      bepMinPricePerKg,
      grossOrderTotal,
      discountRupiah,
      netRevenueTotal,
      totalCostAll,
      netProfit,
      profitPerKg,
      marginPct,
      isBelowHpp,
      isBelowBep,
      channelComparison,
    };
  }, [qtyKg, normalPrice, discountPct, extraCostPerTx, activeHppPerKg, liveMetrics.channels]);

  const applyTierPreset = (tier: BulkTierPreset) => {
    setDiscountPct(tier.discountPct);
    if (qtyKg < tier.minKg) {
      setQtyKg(tier.minKg);
    }
  };

  const applySafeMarginPrice = () => {
    const targetNet = Math.ceil((calc.bepMinPricePerKg * 1.15) / 500) * 500;
    const denom = Math.max(0.2, 1 - discountPct / 100);
    const requiredNormal = Math.ceil(targetNet / denom / 500) * 500;
    setNormalPrice(requiredNormal);
  };

  const handleOpenQuoteWa = () => {
    const msg = buildPricingQuoteMessage({
      farmName: data.tenant.farmName || 'FARMO HUB',
      channelName: selectedChannel,
      qtyKg: calc.safeQty,
      normalPrice,
      discountPct,
      netPricePerKg: calc.netPricePerKg,
      totalOrder: calc.netRevenueTotal,
      bankAccount: data.settings.bankAccount,
    });
    setWaPayload({
      title: 'Penawaran Harga & Diskon Partai Besar (WA)',
      subtitle: `${selectedChannel} · ${formatNumber(calc.safeQty, 1)} Kg · ${formatIDR(calc.netPricePerKg)}/Kg`,
      recipientName: `Calon Pembeli (${selectedChannel})`,
      phone: '',
      message: msg,
    });
  };

  return (
    <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl overflow-hidden shadow-xs">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#E2E8E5] dark:border-[#1E3328] bg-gradient-to-r from-[#07110B] via-[#0B3D2C] to-[#0B5D2A] text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5 text-[#F3B562]" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold tracking-tight">
                Kalkulator Simulasi Harga Jual &amp; Bulk Discount
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#D98A36]/25 text-[#F3B562] border border-[#D98A36]/40">
                100% Client-Side
              </span>
            </div>
            <p className="text-xs text-white/75 mt-0.5">
              Simulasikan diskon partai besar, titik impas (BEP), dan bandingkan margin Ecer vs Reseller vs Bandar secara instan.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="px-3 py-1.5 rounded-xl bg-black/25 border border-white/15 text-right">
            <div className="text-[10px] uppercase tracking-wider text-white/70">
              {liveMetrics.isLiveHpp && customHpp === null ? 'HPP Aktual / Kg' : 'HPP Simulasi / Kg'}
            </div>
            <div className="text-sm font-bold font-mono tabular-nums text-[#86EFAC]">
              {formatIDR(activeHppPerKg)}
            </div>
          </div>
          {customHpp !== null && (
            <button
              type="button"
              onClick={() => setCustomHpp(null)}
              title="Kembalikan ke HPP aktual"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* BEP Warning Banner */}
        {calc.isBelowBep && (
          <div className="rounded-2xl border-2 border-rose-500 bg-rose-50 dark:bg-rose-950/50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-rose-800 dark:text-rose-200">
                  {calc.isBelowHpp
                    ? 'PERINGATAN BEP: Harga Jual Bersih DI BAWAH HPP Produksi!'
                    : 'PERINGATAN BEP: Margin Negatif Setelah Biaya Susut / Ongkir!'}
                </div>
                <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5 leading-relaxed">
                  Harga bersih <strong className="font-mono tabular-nums">{formatIDR(calc.netPricePerKg)}/Kg</strong> lebih rendah dari BEP minimum{' '}
                  <strong className="font-mono tabular-nums">{formatIDR(calc.bepMinPricePerKg)}/Kg</strong>. Estimasi rugi{' '}
                  <strong className="font-mono tabular-nums">{formatIDR(Math.abs(calc.netProfit))}</strong> pada pesanan ini.
                </p>
              </div>
            </div>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={applySafeMarginPrice}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-xs transition-colors shrink-0"
            >
              Sesuaikan ke Margin +15%
            </motion.button>
          </div>
        )}

        {/* Main 2-Column Simulator Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Controls */}
          <div className="lg:col-span-7 space-y-4">
            {/* Quick Channel & Product Preset */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-[#3C5043] dark:text-[#B8CEC0] flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-[#0B5D2A]" />
                  Preset Harga Kanal &amp; Grade Produk (Master Data)
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                {liveMetrics.channels.map((ch) => {
                  const active = selectedChannel === ch.label && normalPrice === ch.defaultPrice;
                  return (
                    <motion.button
                      key={ch.key}
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      transition={SPRING_TACTILE}
                      onClick={() => {
                        setSelectedChannel(ch.label);
                        setNormalPrice(ch.defaultPrice);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                          : 'bg-[#F6F8F7] dark:bg-[#0B1711] text-[#111C15] dark:text-white border-[#DCE5E0] dark:border-[#1E3328] hover:border-[#0B5D2A]'
                      }`}
                    >
                      {ch.label} · <span className="font-mono tabular-nums">{formatIDR(ch.defaultPrice)}</span>
                    </motion.button>
                  );
                })}
                {liveMetrics.products.slice(0, 3).map((prod) => (
                  <motion.button
                    key={prod.id}
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    onClick={() => {
                      setSelectedChannel(prod.name);
                      setNormalPrice(prod.price);
                    }}
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold border bg-amber-50/70 dark:bg-amber-950/30 text-[#A86217] dark:text-[#F3B562] border-amber-200/80 dark:border-amber-800/50 hover:border-[#D98A36] transition-colors"
                  >
                    {prod.name} · <span className="font-mono tabular-nums">{formatIDR(prod.price)}</span>
                  </motion.button>
                ))}
              </div>
            </div>

            {/* Price & Qty Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0]">
                    Harga Jual Normal / Kg
                  </label>
                  <span className="text-xs font-bold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC]">
                    {formatIDR(normalPrice)}
                  </span>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  placeholder={getDecimalPlaceholder(getActiveNumberFormat().currencyDecimals)}
                  value={normalPrice}
                  onChange={(e) => setNormalPrice(Math.max(0, parseLocalizedDecimal(e.target.value, 0)))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums font-bold bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
                <input
                  type="range"
                  min={5000}
                  max={35000}
                  step={500}
                  value={Math.min(35000, Math.max(5000, normalPrice))}
                  onChange={(e) => setNormalPrice(Number(e.target.value))}
                  className="w-full accent-[#0B5D2A]"
                />
              </div>

              <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] flex items-center gap-1">
                    <Scale className="w-3.5 h-3.5 text-[#0B5D2A]" />
                    Target Kuantitas Pesanan (Kg)
                  </label>
                  <span className="text-xs font-bold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC]">
                    {formatQty(qtyKg)} Kg
                  </span>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="any"
                  placeholder={getDecimalPlaceholder(getActiveNumberFormat().quantityDecimals)}
                  value={qtyKg}
                  onChange={(e) => setQtyKg(Math.max(0, parseLocalizedDecimal(e.target.value, 0)))}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums font-bold bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {[5, 20, 50, 100, 250].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setQtyKg(q)}
                      className={`px-2 py-0.5 rounded-lg text-[11px] font-mono font-semibold border transition-colors ${
                        qtyKg === q
                          ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                          : 'bg-white dark:bg-[#0F1F17] text-[#47584D] dark:text-[#B8CEC0] border-[#DCE5E0] dark:border-[#1E3328]'
                      }`}
                    >
                      {q} Kg
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Bulk Discount & Cost Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] flex items-center gap-1">
                    <Percent className="w-3.5 h-3.5 text-[#D98A36]" />
                    Diskon Partai Besar (%)
                  </label>
                  <span className="text-xs font-bold font-mono tabular-nums text-[#A86217] dark:text-[#F3B562]">
                    {formatNumber(discountPct, 1)}% (-{formatIDR(calc.discountRupiah)})
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={0.5}
                  value={Math.min(40, discountPct)}
                  onChange={(e) => setDiscountPct(Number(e.target.value))}
                  className="w-full accent-[#D98A36]"
                />
                <div className="flex flex-wrap gap-1.5">
                  {BULK_TIERS.map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => applyTierPreset(tier)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                        discountPct === tier.discountPct
                          ? 'bg-[#D98A36] text-white border-[#D98A36]'
                          : 'bg-white dark:bg-[#0F1F17] text-[#47584D] dark:text-[#B8CEC0] border-[#DCE5E0] dark:border-[#1E3328]'
                      }`}
                    >
                      {tier.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5 space-y-2.5">
                <div>
                  <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] mb-1">
                    Estimasi Biaya Susut / Kemasan / Ongkir (Rp)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    placeholder={getDecimalPlaceholder(getActiveNumberFormat().currencyDecimals)}
                    value={extraCostPerTx}
                    onChange={(e) => setExtraCostPerTx(Math.max(0, parseLocalizedDecimal(e.target.value, 0)))}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F] mb-1">
                    Override HPP / Kg (Opsional untuk Simulasi What-If)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    placeholder={getDecimalPlaceholder(getActiveNumberFormat().currencyDecimals)}
                    value={customHpp ?? liveMetrics.hppPerKg}
                    onChange={(e) => setCustomHpp(Math.max(0, parseLocalizedDecimal(e.target.value, 0)))}
                    className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328] rounded-xl text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right: Real-Time KPI Summary Card */}
          <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] p-4 space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#54675B] dark:text-[#96B09F] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#D98A36]" />
                  Hasil Simulasi Real-Time
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    calc.isBelowBep
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'bg-emerald-100 text-[#0B5D2A] dark:bg-emerald-950/60 dark:text-[#86EFAC]'
                  }`}
                >
                  {calc.isBelowBep ? (
                    <>
                      <AlertTriangle className="w-3 h-3" /> Di Bawah BEP
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3 h-3" /> Margin Sehat
                    </>
                  )}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] p-3">
                  <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">Harga Bersih / Kg</div>
                  <div
                    className={`text-lg font-extrabold font-mono tabular-nums mt-0.5 ${
                      calc.isBelowBep ? 'text-rose-600' : 'text-[#0B5D2A] dark:text-[#86EFAC]'
                    }`}
                  >
                    {formatIDR(calc.netPricePerKg)}
                  </div>
                </div>
                <div className="rounded-xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] p-3">
                  <div className="text-[11px] text-[#627569] dark:text-[#96B09F]">BEP Minimum / Kg</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-[#A86217] dark:text-[#F3B562] mt-0.5">
                    {formatIDR(calc.bepMinPricePerKg)}
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5 space-y-2 text-xs">
                <div className="flex justify-between text-[#54675B] dark:text-[#96B09F]">
                  <span>Total Omzet Pesanan ({formatNumber(calc.safeQty, 1)} Kg)</span>
                  <span className="font-mono tabular-nums font-bold text-[#111C15] dark:text-white">
                    {formatIDR(calc.netRevenueTotal)}
                  </span>
                </div>
                <div className="flex justify-between text-[#54675B] dark:text-[#96B09F]">
                  <span>Total HPP + Susut/Ongkir</span>
                  <span className="font-mono tabular-nums font-semibold text-[#111C15] dark:text-white">
                    {formatIDR(calc.totalCostAll)}
                  </span>
                </div>
                <div className="pt-2 border-t border-[#E2E8E5] dark:border-[#1E3328] flex items-center justify-between">
                  <div>
                    <div className="font-bold text-[#111C15] dark:text-white">Estimasi Laba Bersih</div>
                    <div className="text-[11px] text-[#627569] dark:text-[#96B09F] font-mono tabular-nums">
                      {formatIDR(Math.round(calc.profitPerKg))} / Kg
                    </div>
                  </div>
                  <div className="text-right">
                    <div
                      className={`text-lg font-extrabold font-mono tabular-nums ${
                        calc.netProfit >= 0 ? 'text-[#0B5D2A] dark:text-[#86EFAC]' : 'text-rose-600'
                      }`}
                    >
                      {calc.netProfit >= 0 ? '+' : ''}
                      {formatIDR(calc.netProfit)}
                    </div>
                    <div
                      className={`text-[11px] font-bold font-mono tabular-nums ${
                        calc.marginPct >= 15
                          ? 'text-[#0B5D2A] dark:text-[#86EFAC]'
                          : calc.marginPct >= 0
                            ? 'text-[#D98A36]'
                            : 'text-rose-600'
                      }`}
                    >
                      Margin {calc.marginPct.toFixed(1)}%
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={handleOpenQuoteWa}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#0B5D2A] hover:bg-[#094A21] text-white text-xs sm:text-sm font-bold shadow-sm transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              Terapkan ke Penawaran / Salin ke WA
            </motion.button>
          </div>
        </div>

        {/* 3-Channel Comparison Table (Ecer vs Reseller vs Bandar) */}
        <div className="rounded-2xl border border-[#E2E8E5] dark:border-[#1E3328] overflow-hidden">
          <div className="px-4 py-3 bg-[#F6F8F7] dark:bg-[#0B1711] border-b border-[#E2E8E5] dark:border-[#1E3328] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#0B5D2A]" />
              <span className="text-xs font-bold text-[#111C15] dark:text-white">
                Perbandingan Margin 3 Kanal (Ecer vs Reseller vs Bandar) — Basis {formatNumber(calc.safeQty, 1)} Kg · Diskon {formatNumber(discountPct, 1)}%
              </span>
            </div>
            <span className="text-[11px] text-[#627569] dark:text-[#96B09F]">
              Klik baris kanal untuk memuat harganya ke kalkulator
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-white dark:bg-[#0F1F17] text-[#54675B] dark:text-[#96B09F] border-b border-[#E2E8E5] dark:border-[#1E3328]">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Kanal Penjualan</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Harga Normal</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Harga Bersih / Kg</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Total Omzet</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Estimasi Laba Bersih</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Margin</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Status BEP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                {calc.channelComparison.map((ch) => (
                  <tr
                    key={ch.key}
                    onClick={() => {
                      setSelectedChannel(ch.label);
                      setNormalPrice(ch.defaultPrice);
                    }}
                    className={`cursor-pointer transition-colors hover:bg-[#F6F8F7] dark:hover:bg-[#13261C] ${
                      selectedChannel === ch.label ? 'bg-emerald-50/40 dark:bg-[#0B5D2A]/15' : ''
                    }`}
                  >
                    <td className="px-4 py-2.5 font-bold text-[#111C15] dark:text-white">
                      <span
                        className="inline-block w-2 h-2 rounded-full mr-2"
                        style={{ backgroundColor: ch.accent }}
                      />
                      {ch.label}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#54675B] dark:text-[#B8CEC0]">
                      {formatIDR(ch.defaultPrice)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold text-[#111C15] dark:text-white">
                      {formatIDR(ch.netPerKg)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[#111C15] dark:text-white">
                      {formatIDR(ch.revenue)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold ${
                        ch.isLoss ? 'text-rose-600' : 'text-[#0B5D2A] dark:text-[#86EFAC]'
                      }`}
                    >
                      {ch.profit >= 0 ? '+' : ''}
                      {formatIDR(ch.profit)}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums font-bold ${
                        ch.isLoss
                          ? 'text-rose-600'
                          : ch.marginPct >= 15
                            ? 'text-[#0B5D2A] dark:text-[#86EFAC]'
                            : 'text-[#D98A36]'
                      }`}
                    >
                      {ch.marginPct.toFixed(1)}%
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          ch.isLoss
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-emerald-100 text-[#0B5D2A] dark:bg-emerald-950/60 dark:text-[#86EFAC]'
                        }`}
                      >
                        {ch.isLoss ? 'RUGI / BEP!' : 'AMAN'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <WhatsAppPreviewModal payload={waPayload} onClose={() => setWaPayload(null)} />
    </div>
  );
}
