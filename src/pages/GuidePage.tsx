import { useState } from 'react';
import { BookOpen, CheckCircle2, Megaphone } from 'lucide-react';
import type {
  LandingContentConfig,
  PartnerAnnouncement,
  QrisPaymentConfig,
  Role,
} from '../types';
import { formatDateID } from '../utils/format';
import { PartnerQrisCheckoutCard } from '../components/PartnerQrisCheckoutCard';

interface GuidePageProps {
  currentRole: Role;
  announcements?: PartnerAnnouncement[];
  farmName?: string;
  tenantId?: string;
  landingContent?: LandingContentConfig;
  billingQris?: QrisPaymentConfig;
}

const TX_CODE_REF = [
  { code: 'PJL', name: 'Penjualan', desc: 'Penjualan jamur tiram (Bandar, Ecer, Resto, Titip Jual, Gratis/Sampel). Otomatis menghasilkan nomor Invoice.' },
  { code: 'OPX', name: 'Biaya OPEX', desc: 'Biaya operasional rutin. Kategori "Pembelian Baglog" dipisah otomatis dari OPEX Umum untuk alokasi pemodal.' },
  { code: 'CPX', name: 'Belanja CAPEX', desc: 'Pengadaan aset jangka panjang (kumbung, rak, pompa misting). Otomatis dihitung penyusutan bulanan & nilai buku.' },
  { code: 'MDL', name: 'Setoran Modal', desc: 'Dana modal masuk dari pemodal yang tercatat pada tabel kepemilikan Profit Sharing.' },
  { code: 'PMD', name: 'Pengembalian Modal', desc: 'Distribusi bagi hasil atau pengembalian pokok modal kepada pemodal.' },
  { code: 'UTG', name: 'Utang Usaha', desc: 'Pencatatan kewajiban atau pinjaman kepada supplier / pihak ketiga.' },
  { code: 'PTG', name: 'Piutang Pelanggan', desc: 'Pencatatan atau pelunasan piutang usaha di luar faktur penjualan.' },
  { code: 'KSB', name: 'Kasbon Pekerja', desc: 'Uang muka / kasbon pekerja atau pengelola kumbung.' },
  { code: 'REK', name: 'Rekonsiliasi', desc: 'Penyesuaian kas atau jurnal koreksi saat tutup buku.' },
];

export function GuidePage({
  currentRole,
  announcements = [],
  farmName = 'Workspace Mitra',
  tenantId,
  landingContent,
  billingQris,
}: GuidePageProps) {
  const [selectedRole, setSelectedRole] = useState<Role>(currentRole);

  return (
    <div className="space-y-5">
      {/* Perpanjangan / Upgrade Paket Mitra via QRIS Dinamis (Alur 2: FARMO HUB Controller) */}
      {currentRole === 'management' &&
        landingContent &&
        billingQris?.isActive &&
        billingQris.rawQrisString && (
          <PartnerQrisCheckoutCard
            farmName={farmName}
            tenantId={tenantId}
            landingContent={landingContent}
            billingQris={billingQris}
            mode="upgrade"
          />
        )}

      {/* Papan Pengumuman Mitra dari Super Admin */}
      {announcements.length > 0 && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#111C15] inline-flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-[#0B5D2A]" />
              Pengumuman Resmi Ekosistem FARMO HUB
            </h2>
            <span className="text-xs font-mono text-[#627569]">
              {announcements.length} info aktif
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {announcements.map((ann) => (
              <div
                key={ann.id}
                className={`rounded-2xl border p-4 space-y-1.5 ${
                  ann.priority === 'penting'
                    ? 'border-[#F3DFC1] bg-[#FDF8F0]'
                    : 'border-[#E2E8E5] bg-[#F6F8F7]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span
                    className={`font-bold uppercase tracking-wide ${
                      ann.priority === 'penting' ? 'text-[#A86217]' : 'text-[#0B5D2A]'
                    }`}
                  >
                    {ann.priority === 'penting' ? 'Pengumuman Penting' : 'Info Mitra'}
                  </span>
                  <span className="font-mono text-[#627569]">
                    {formatDateID(ann.createdAt.slice(0, 10))}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-[#111C15]">{ann.title}</h3>
                <p className="text-xs text-[#47584D] leading-relaxed">{ann.body}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Role Workflow Steps */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[#0B5D2A]" />
            <h2 className="text-base font-bold text-[#111C15]">
              {selectedRole === 'management'
                ? 'Alur Kerja Management (Owner & Admin Farm)'
                : selectedRole === 'pengelola'
                  ? 'Alur Kerja Pengelola Lapangan (Kumbung)'
                  : 'Alur Kerja Investor (Pemodal)'}
            </h2>
          </div>
          <select
            value={selectedRole}
            onChange={(e) => setSelectedRole(e.target.value as Role)}
            className="px-3.5 py-2 text-xs font-semibold bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl text-[#111C15] focus:outline-none focus:border-[#0B3D2C]"
          >
            <option value="management">Peran: Management (Owner/Admin)</option>
            <option value="pengelola">Peran: Pengelola (Operasional)</option>
            <option value="investor">Peran: Investor (Pemodal)</option>
          </select>
        </div>

        <ol className="space-y-3 text-sm text-[#3C5043]">
          {selectedRole === 'management' &&
            [
              'Siapkan Master Data awal: Siklus Produksi (jumlah baglog), Pemodal, Pekerja (skema Harian/Per KG & tarif), Pelanggan, Vendor, dan Parameter Ideal Suhu/RH.',
              'Tetapkan dan kunci Saldo Kas Awal pada menu Jurnal, OPEX & CAPEX -> Rekonsiliasi & Audit sebelum mulai mencatat transaksi.',
              'Catat seluruh setoran modal (MDL), belanja kumbung/rak (CPX), dan pembayaran upah atau distribusi bagi hasil (PMD) dari satu menu Input Transaksi.',
              'Pantau laba bersih, Zakat 2,5%, dan proyeksi tahunan pada menu Profit Sharing & Simulasi.',
              'Lakukan backup rutin ke Excel (.xlsx) atau JSON setiap akhir siklus untuk arsip permanen dan menjaga kuota gratis Firebase Spark.',
            ].map((step, i) => (
              <li key={i} className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-[#0B5D2A] mt-0.5 shrink-0" />
                <span>{step}</span>
              </li>
            ))}

          {selectedRole === 'pengelola' &&
            [
              'Setiap pagi (07.00), siang (12.00), dan sore (15.00), catat suhu (°C) dan kelembapan (RH %) di menu Monitor C & RH. Segera lakukan pengkabutan jika muncul peringatan Terlalu Panas/Kering.',
              'Setelah panen selesai, masukkan total KG panen aktual harian di menu Monitor Produksi untuk memantau produktivitas gram/baglog.',
              'Catat kehadiran harian atau borongan KG pekerja di menu Absen & Upah (tarif dihitung otomatis sesuai Master Data).',
              'Input penjualan harian (kode PJL) dan belanja operasional harian (kode OPX) di Input Transaksi, lalu cetak Invoice PDF langsung dari menu Penjualan & Invoice.',
            ].map((step, i) => (
              <li key={i} className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-[#0B5D2A] mt-0.5 shrink-0" />
                <span>{step}</span>
              </li>
            ))}

          {selectedRole === 'investor' &&
            [
              'Pantau ringkasan eksekutif (Kas, Omzet, OPEX, Laba Bersih, Produktivitas Baglog) pada Dashboard & Statistik dengan filter siklus dan rentang tanggal.',
              'Klik langsung kartu KPI mana pun untuk membuka rincian drill-down tanpa mengubah data operasional.',
              'Buka menu Profit Sharing & Simulasi untuk melihat porsi kepemilikan modal, selisih setoran, estimasi bagi hasil pribadi, serta simulasi proyeksi 1 tahun.',
              'Data pemodal lain dan absensi pekerja disembunyikan otomatis untuk menjaga privasi masing-masing pihak.',
            ].map((step, i) => (
              <li key={i} className="flex items-start gap-3">
                <CheckCircle2 className="w-4 h-4 text-[#0B5D2A] mt-0.5 shrink-0" />
                <span>{step}</span>
              </li>
            ))}
        </ol>
      </div>

      {/* 9 Transaction Codes Reference */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8E5]">
          <h2 className="text-base font-bold text-[#111C15]">Referensi 9 Kode Jenis Transaksi</h2>
        </div>
        <div className="divide-y divide-[#E2E8E5]">
          {TX_CODE_REF.map((item) => (
            <div key={item.code} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-5">
              <div className="w-36 shrink-0">
                <span className="font-mono text-xs font-bold text-[#0B5D2A]">{item.code}</span>
                <span className="text-[#B8C4BC] mx-1.5">·</span>
                <span className="text-xs font-semibold text-[#111C15]">{item.name}</span>
              </div>
              <p className="text-xs text-[#54675B]">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
