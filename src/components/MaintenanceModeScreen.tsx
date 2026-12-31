import { motion } from 'framer-motion';
import { Clock, LogOut, MessageCircle, RefreshCw, ShieldAlert, Wrench } from 'lucide-react';
import type { LandingContentConfig, QrisPaymentConfig, SystemGlobalConfig } from '../types';
import { ADMIN_WA_NUMBER } from '../lib/firebase';
import { SPRING_TACTILE } from '../utils/motion';
import { BrandLogo } from './BrandLogo';
import { PartnerQrisCheckoutCard } from './PartnerQrisCheckoutCard';
import { buildReactivationRequestWaLink } from '../utils/tenantGovernance';

interface MaintenanceModeScreenProps {
  config: SystemGlobalConfig;
  onRefresh: () => void;
  onLogout: () => Promise<void>;
}

export function MaintenanceModeScreen({
  config,
  onRefresh,
  onLogout,
}: MaintenanceModeScreenProps) {
  const waHref = `https://wa.me/${ADMIN_WA_NUMBER.replace(/\D/g, '')}?text=${encodeURIComponent(
    'Halo Tim FARMO HUB, saya ingin menanyakan estimasi selesainya pemeliharaan sistem.'
  )}`;

  return (
    <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#07110B] text-[#111C15] dark:text-[#E8F3EC] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-3xl p-7 sm:p-9 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo size="md" framed />
            <div>
              <div className="text-base font-bold tracking-tight text-[#0B3D2C] dark:text-white">
                FARMO <span className="text-[#D98A36]">HUB</span>
              </div>
              <div className="text-xs text-[#627569] dark:text-[#96B09F]">
                Pemeliharaan Sistem Terjadwal
              </div>
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-[#D98A36]/12 border border-[#D98A36]/30 flex items-center justify-center text-[#B76E1C] dark:text-[#F5B971] shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
        </div>

        <div className="space-y-2.5">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#0B3D2C] dark:text-white">
            FARMO HUB Sedang Pemeliharaan
          </h1>
          <p className="text-sm text-[#47584D] dark:text-[#B5C9BD] leading-relaxed">
            {config.maintenanceMessage ||
              'Sistem sedang dalam pemeliharaan berkala untuk meningkatkan keandalan database dan fitur budidaya Anda.'}
          </p>
        </div>

        {config.estimatedEnd && (
          <div className="flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
            <Clock className="w-4 h-4 text-[#D98A36] shrink-0" />
            <div className="text-xs">
              <span className="text-[#627569] dark:text-[#96B09F]">Estimasi Selesai: </span>
              <span className="font-semibold text-[#111C15] dark:text-white tabular-nums">
                {config.estimatedEnd}
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#E6ECE8] dark:border-[#1E3328]">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={onRefresh}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B5D2A] hover:bg-[#0B3D2C] text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Cek Status Lagi
          </motion.button>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1B3527] border border-[#CBE0D3] dark:border-[#244533] text-[#0B5D2A] dark:text-[#6EE7B7] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Hubungi Tim Support
          </a>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={() => {
              void onLogout();
            }}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#627569] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F3F6F4] dark:hover:bg-[#162B20] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </motion.button>
        </div>
      </div>
    </div>
  );
}

interface TenantBlockedScreenProps {
  farmName: string;
  tenantId: string;
  reason: 'suspended' | 'expired';
  validUntil?: string;
  landingContent?: LandingContentConfig;
  billingQris?: QrisPaymentConfig;
  onRefresh: () => void;
  onLogout: () => Promise<void>;
}

export function TenantBlockedScreen({
  farmName,
  tenantId,
  reason,
  validUntil,
  landingContent,
  billingQris,
  onRefresh,
  onLogout,
}: TenantBlockedScreenProps) {
  const waHref = buildReactivationRequestWaLink({ farmName, tenantId, reason });
  const showRenewalQris = Boolean(
    reason === 'expired' && billingQris?.isActive && billingQris.rawQrisString && landingContent
  );

  return (
    <div className="min-h-screen bg-[#F6F8F7] dark:bg-[#07110B] text-[#111C15] dark:text-[#E8F3EC] flex items-center justify-center p-4 sm:p-6">
      <div
        className={`w-full ${
          showRenewalQris ? 'max-w-2xl' : 'max-w-lg'
        } bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-3xl p-7 sm:p-9 space-y-6`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <BrandLogo size="md" framed />
            <div>
              <div className="text-base font-bold tracking-tight text-[#0B3D2C] dark:text-white">
                FARMO <span className="text-[#D98A36]">HUB</span>
              </div>
              <div className="text-xs text-[#627569] dark:text-[#96B09F]">{farmName}</div>
            </div>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-red-500/10 border border-red-500/25 flex items-center justify-center text-red-600 dark:text-rose-400 shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
        </div>

        <div className="space-y-2.5">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#111C15] dark:text-white">
            {reason === 'suspended'
              ? 'Workspace Sementara Ditangguhkan'
              : 'Masa Aktif Paket Mitra Berakhir'}
          </h1>
          <p className="text-sm text-[#47584D] dark:text-[#B5C9BD] leading-relaxed">
            {reason === 'suspended'
              ? 'Akses operasional untuk workspace ini sedang ditangguhkan oleh Super Admin. Seluruh data budidaya dan akuntansi Anda tetap aman tersimpan.'
              : `Masa aktif paket layanan untuk ${farmName}${
                  validUntil ? ` berakhir pada ${validUntil}` : ' telah berakhir'
                }. Lakukan pembayaran perpanjangan via QRIS Dinamis di bawah atau hubungi Super Admin FARMO HUB agar akses segera dibuka kembali.`}
          </p>
        </div>

        {showRenewalQris && landingContent && billingQris && (
          <PartnerQrisCheckoutCard
            farmName={farmName}
            tenantId={tenantId}
            landingContent={landingContent}
            billingQris={billingQris}
            mode="expired"
          />
        )}

        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#E6ECE8] dark:border-[#1E3328]">
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0B5D2A] hover:bg-[#0B3D2C] text-white text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Hubungi Super Admin via WA
          </a>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={onRefresh}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1B3527] border border-[#CBE0D3] dark:border-[#244533] text-[#0B5D2A] dark:text-[#6EE7B7] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Muat Ulang Status
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={() => {
              void onLogout();
            }}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-[#627569] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-[#F3F6F4] dark:hover:bg-[#162B20] transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </motion.button>
        </div>
      </div>
    </div>
  );
}
