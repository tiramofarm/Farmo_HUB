import { QrCode, ShieldCheck } from 'lucide-react';
import type { QrisPaymentConfig, Role, WorkspaceData } from '../types';
import { QrisConfigEditorCard } from '../components/QrisConfigEditorCard';
import { sanitizeQrisConfig } from '../utils/qrisHelper';

interface PaymentQrisSettingsPageProps {
  data: WorkspaceData;
  role: Role;
  onSavePaymentQris: (next: QrisPaymentConfig) => Promise<void>;
}

export function PaymentQrisSettingsPage({
  data,
  role,
  onSavePaymentQris,
}: PaymentQrisSettingsPageProps) {
  const isReadOnly = role !== 'management';
  const currentQris = sanitizeQrisConfig(
    data.paymentQris,
    data.tenant.farmName,
    data.settings.adminWa
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-[#54675B] dark:text-[#96B09F]">
            <span>Pengaturan &amp; Tata Kelola</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-[#0B5D2A] dark:text-[#86EFAC]">
              Pembayaran QRIS
            </span>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#111C15] dark:text-white flex items-center gap-2.5">
            <QrCode className="w-6 h-6 text-[#0B5D2A] dark:text-[#86EFAC]" />
            Pembayaran QRIS Dinamis (Penjualan &amp; Invoice)
          </h1>
          <p className="text-sm text-[#5E7466] dark:text-[#96B09F] max-w-2xl">
            Atur QRIS Statis kumbung Anda agar setiap Invoice pelanggan (bandar, resto, eceran)
            otomatis menampilkan QRIS Dinamis dengan nominal sisa tagihan terkunci secara instan di
            browser.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] text-xs text-[#3C5043] dark:text-[#C5D8CC]">
          <ShieldCheck className="w-4 h-4 text-[#0B5D2A] dark:text-[#86EFAC]" />
          <span>Arus kas penjualan terpisah penuh dari tagihan SaaS Mitra</span>
        </div>
      </header>

      <QrisConfigEditorCard
        scope="workspace"
        title={`QRIS Outlet Kumbung — ${data.tenant.farmName}`}
        subtitle="Digunakan khusus pada Pratinjau Invoice Resmi, unduhan PNG, dan cetakan PDF penjualan jamur."
        storagePathHint={`tenants/${data.tenant.id}/settings/payment_qris`}
        initialConfig={currentQris}
        defaultMerchantName={data.tenant.farmName}
        defaultWhatsappNumber={data.settings.adminWa}
        readOnly={isReadOnly}
        onSave={onSavePaymentQris}
      />
    </div>
  );
}
