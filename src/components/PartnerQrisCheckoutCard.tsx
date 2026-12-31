import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { QRCodeCanvas } from 'qrcode.react';
import { CheckCircle2, Clock, MessageCircle, QrCode, ShieldCheck } from 'lucide-react';
import type { LandingContentConfig, QrisPaymentConfig } from '../types';
import {
  buildBillingQrisWaLink,
  convertStaticToDynamicQRIS,
  DEFAULT_QRIS_BANK_LABEL,
  parsePriceLabelToAmount,
} from '../utils/qrisHelper';
import { ADMIN_WA_NUMBER } from '../lib/firebase';
import { formatIDR } from '../utils/format';
import { SPRING_TACTILE } from '../utils/motion';

interface PartnerQrisCheckoutCardProps {
  farmName: string;
  tenantId?: string;
  landingContent: LandingContentConfig;
  billingQris: QrisPaymentConfig;
  mode?: 'pending' | 'expired' | 'upgrade';
}

interface SelectablePlan {
  id: string;
  name: string;
  monthlyPrice: number;
  priceLabel: string;
  description: string;
}

export function PartnerQrisCheckoutCard({
  farmName,
  tenantId,
  landingContent,
  billingQris,
  mode = 'pending',
}: PartnerQrisCheckoutCardProps) {
  const plans = useMemo<SelectablePlan[]>(() => {
    const cmsPlans = landingContent?.paketSaas?.plans || [];
    const mapped = cmsPlans
      .map((p, idx) => ({
        id: `plan-${idx}`,
        name: p.name,
        monthlyPrice: parsePriceLabelToAmount(p.priceLabel),
        priceLabel: p.priceLabel,
        description: p.description,
      }))
      .filter((p) => p.monthlyPrice > 0);

    if (mapped.length > 0) return mapped;

    return [
      {
        id: 'starter',
        name: 'Starter',
        monthlyPrice: 99000,
        priceLabel: 'Rp 99.000/bln',
        description: 'Kontrol akuntansi lengkap, multi-kumbung & batch QR.',
      },
      {
        id: 'pro',
        name: 'Pro',
        monthlyPrice: 199000,
        priceLabel: 'Rp 199.000/bln',
        description: 'Akses penuh seluruh modul ERP, BI simulasi & investor.',
      },
    ];
  }, [landingContent]);

  const [selectedPlanId, setSelectedPlanId] = useState<string>(() => plans[0]?.id || 'starter');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');

  const activePlan = useMemo(
    () => plans.find((p) => p.id === selectedPlanId) || plans[0],
    [plans, selectedPlanId]
  );

  const totalAmount = useMemo(() => {
    if (!activePlan) return 0;
    // Tahunan = 10 bulan (hemat 2 bulan)
    return billingCycle === 'yearly' ? activePlan.monthlyPrice * 10 : activePlan.monthlyPrice;
  }, [activePlan, billingCycle]);

  const durationLabel =
    billingCycle === 'yearly' ? 'Tahunan (12 Bulan · Hemat 2 Bulan)' : 'Bulanan (1 Bulan)';

  const dynamicQrisPayload = useMemo(() => {
    if (!billingQris.isActive || !billingQris.rawQrisString || totalAmount <= 0) return '';
    try {
      return convertStaticToDynamicQRIS(billingQris.rawQrisString, totalAmount);
    } catch {
      return '';
    }
  }, [billingQris.isActive, billingQris.rawQrisString, totalAmount]);

  const waHref = buildBillingQrisWaLink({
    whatsappNumber: billingQris.whatsappNumber || ADMIN_WA_NUMBER,
    farmName: farmName || 'Workspace Mitra',
    tenantId,
    planName: activePlan?.name || 'Starter',
    durationLabel,
    amount: totalAmount,
  });

  if (!billingQris.isActive || !billingQris.rawQrisString) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-[#CBE0D3] dark:border-[#1E3B2B] bg-[#FAFDFB] dark:bg-[#0B1711] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#0B5D2A] dark:text-[#86EFAC]">
            <QrCode className="w-3.5 h-3.5" />
            {mode === 'expired'
              ? 'Perpanjangan Masa Aktif via QRIS Dinamis'
              : mode === 'upgrade'
                ? 'Aktivasi / Upgrade Paket via QRIS Dinamis'
                : 'Pembayaran Aktivasi Paket via QRIS Dinamis'}
          </div>
          <p className="text-xs text-[#5E7466] dark:text-[#96B09F] mt-1">
            Pilih paket &amp; durasi langganan. Nominal pada QRIS otomatis terkunci sesuai paket
            terpilih.
          </p>
        </div>

        {/* Duration Toggle */}
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#1E3328]">
          <button
            type="button"
            onClick={() => setBillingCycle('monthly')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
              billingCycle === 'monthly'
                ? 'bg-[#0B5D2A] text-white'
                : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
            }`}
          >
            Bulanan
          </button>
          <button
            type="button"
            onClick={() => setBillingCycle('yearly')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
              billingCycle === 'yearly'
                ? 'bg-[#0B5D2A] text-white'
                : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
            }`}
          >
            Tahunan (-17%)
          </button>
        </div>
      </div>

      {/* Plan Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {plans.map((plan) => {
          const selected = plan.id === activePlan?.id;
          const displayTotal =
            billingCycle === 'yearly' ? plan.monthlyPrice * 10 : plan.monthlyPrice;
          return (
            <button
              key={plan.id}
              type="button"
              onClick={() => setSelectedPlanId(plan.id)}
              className={`text-left rounded-xl border p-3 transition-colors ${
                selected
                  ? 'border-[#0B5D2A] bg-white dark:bg-[#0F1F17] ring-1 ring-[#0B5D2A]/30'
                  : 'border-[#DCE5E0] dark:border-[#1E3328] bg-white/60 dark:bg-[#0F1F17]/50 hover:border-[#9EC6AD]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#111C15] dark:text-white">
                  {plan.name}
                </span>
                {selected && (
                  <CheckCircle2 className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
                )}
              </div>
              <div className="text-sm font-extrabold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC] mt-1">
                {formatIDR(displayTotal)}
                <span className="text-[11px] font-sans font-normal text-[#627569] dark:text-[#96B09F]">
                  {billingCycle === 'yearly' ? ' /tahun' : ' /bulan'}
                </span>
              </div>
              <p className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-1 line-clamp-2">
                {plan.description}
              </p>
            </button>
          );
        })}
      </div>

      {/* Dynamic QRIS Display */}
      {dynamicQrisPayload && (
        <div className="rounded-xl border border-[#DCE5E0] dark:border-[#1E3328] bg-white dark:bg-[#0F1F17] p-4 flex flex-col sm:flex-row items-center gap-4">
          <div className="bg-white p-2.5 rounded-xl border border-[#E2E8E5] shadow-xs shrink-0">
            <QRCodeCanvas
              value={dynamicQrisPayload}
              size={156}
              level="M"
              includeMargin={false}
              bgColor="#FFFFFF"
              fgColor="#111C15"
            />
          </div>

          <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
            <div className="space-y-0.5">
              <div className="text-[11px] font-semibold text-[#5E7466] dark:text-[#96B09F]">
                Scan QRIS · Nominal Terkunci
              </div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC]">
                {formatIDR(totalAmount)}
              </div>
              <div className="text-xs text-[#3C5043] dark:text-[#C5D8CC]">
                Merchant: <strong>{billingQris.merchantName || 'FARMO HUB'}</strong> ·{' '}
                {billingQris.bankLabel || DEFAULT_QRIS_BANK_LABEL}
              </div>
            </div>

            <div className="text-[11px] text-[#627569] dark:text-[#96B09F] flex items-start gap-1.5 text-left">
              <Clock className="w-3.5 h-3.5 text-[#D98A36] shrink-0 mt-0.5" />
              <span>
                Status workspace tetap <strong>Menunggu Verifikasi</strong> sampai Founder
                memastikan mutasi masuk di Livin&apos; Merchant dan menekan tombol{' '}
                <strong>Aktifkan Workspace</strong>.
              </span>
            </div>

            <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <motion.a
                whileTap={{ scale: 0.96 }}
                transition={SPRING_TACTILE}
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B5D2A] hover:bg-[#0B3D2C] text-white text-xs font-semibold transition-colors whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                Saya Sudah Bayar · Konfirmasi via WA
              </motion.a>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1.5 text-[11px] text-[#627569] dark:text-[#96B09F]">
        <ShieldCheck className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#86EFAC] shrink-0" />
        <span>
          Rekening tagihan FARMO HUB terpisah sepenuhnya dari rekening QRIS penjualan kumbung.
        </span>
      </div>
    </div>
  );
}
