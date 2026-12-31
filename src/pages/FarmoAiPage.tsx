import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Droplets,
  Layers,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { Role, WorkspaceData } from '../types';
import {
  computeExecutiveKPIs,
  evaluateClimateLog,
} from '../utils/accounting';
import { formatCompactIDR, formatIDR, formatInteger, formatNumber } from '../utils/format';

interface FarmoAiPageProps {
  data: WorkspaceData;
  role: Role;
  onNavigateRoute: (route: string) => void;
}

type PromptKey = 'health' | 'margin' | 'climate' | 'baglog';

export function FarmoAiPage({ data, role, onNavigateRoute }: FarmoAiPageProps) {
  const [selectedPrompt, setSelectedPrompt] = useState<PromptKey>('health');
  const isOpsOnly = role === 'pengelola';

  const analysis = useMemo(() => {
    const kpis = computeExecutiveKPIs(
      data.transactions,
      data.productionLogs,
      data.masterItems,
      data.settings,
      'ALL',
      data.attendanceLogs,
      data.transactions
    );

    const climateEvals = data.climateLogs.map((c) => evaluateClimateLog(c, data.settings));
    const climateWarnings = climateEvals.filter((e) => e.isWarning).length;
    const climateScore =
      climateEvals.length > 0
        ? Math.round(((climateEvals.length - climateWarnings) / climateEvals.length) * 100)
        : 100;

    const activeBatches = (data.baglogBatches || []).filter((b) => b.status !== 'afkir');
    const totalBaglog = activeBatches.reduce((s, b) => s + b.baglogCount, 0);
    const totalContam = activeBatches.reduce((s, b) => s + b.contaminatedCount, 0);
    const survivalRate =
      totalBaglog > 0 ? ((totalBaglog - totalContam) / totalBaglog) * 100 : 100;

    const avgSellingPrice = kpis.soldKg > 0 ? kpis.revenueTiramo / kpis.soldKg : 0;
    const hppPerKg = kpis.totalHarvestKg > 0 ? kpis.totalOpex / kpis.totalHarvestKg : 0;
    const marginPerKg = avgSellingPrice - hppPerKg;

    const healthScore = Math.round(
      climateScore * 0.35 + Math.min(100, survivalRate) * 0.35 + (kpis.netProfit >= 0 ? 30 : 12)
    );

    const recommendations: Array<{
      id: string;
      priority: 'tinggi' | 'sedang' | 'baik';
      title: string;
      action: string;
      route: string;
    }> = [];

    if (climateWarnings > 0) {
      recommendations.push({
        id: 'rec-climate',
        priority: 'tinggi',
        title: `Optimalkan misting — ${climateWarnings} hari di luar ambang ideal`,
        action: `Target suhu ${data.settings.tempMin}–${data.settings.tempMax}°C dan RH ${data.settings.rhMin}–${data.settings.rhMax}%. Tambah durasi pengkabutan pukul 12.00–14.00 WIB.`,
        route: '/operasional/iklim',
      });
    }

    if (survivalRate < 95) {
      recommendations.push({
        id: 'rec-survival',
        priority: 'tinggi',
        title: `Survival rate baglog ${survivalRate.toFixed(1)}% (di bawah target 95%)`,
        action: `Audit sanitasi rak & karantina segera baglog terdampak Trichoderma agar spora tidak menyebar ke flush aktif.`,
        route: '/operasional/batch',
      });
    }

    if (!isOpsOnly && kpis.totalReceivables > 0) {
      recommendations.push({
        id: 'rec-ar',
        priority: 'sedang',
        title: `Percepat penagihan piutang sebesar ${formatCompactIDR(kpis.totalReceivables)}`,
        action: `Pelunasan piutang bandar/resto akan langsung memperkuat likuiditas saldo kas berjalan.`,
        route: '/akuntansi/piutang',
      });
    }

    if (recommendations.length === 0) {
      recommendations.push({
        id: 'rec-ok',
        priority: 'baik',
        title: 'Seluruh parameter operasional & keuangan berada pada rentang sehat',
        action: 'Pertahankan jadwal misting, disiplin grading A/B/BS, dan lakukan backup rutin di akhir siklus.',
        route: '/dashboard',
      });
    }

    return {
      kpis,
      climateWarnings,
      climateScore,
      totalBaglog,
      totalContam,
      survivalRate,
      avgSellingPrice,
      hppPerKg,
      marginPerKg,
      healthScore,
      recommendations,
    };
  }, [data, isOpsOnly]);

  const promptCards: Array<{ key: PromptKey; label: string }> = [
    { key: 'health', label: 'Ringkasan Kesehatan Farm' },
    { key: 'climate', label: 'Diagnosa Iklim & Misting' },
    { key: 'baglog', label: 'Evaluasi Baglog & Kontaminasi' },
    ...(!isOpsOnly ? [{ key: 'margin' as PromptKey, label: 'Efisiensi HPP & Margin/KG' }] : []),
  ];

  return (
    <div className="space-y-5">
      {/* Quick Diagnostic Controls + Farm Health Score */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {promptCards.map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => setSelectedPrompt(card.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                selectedPrompt === card.key
                  ? 'bg-[#0B3D2C] text-white border-[#0B3D2C]'
                  : 'bg-white text-[#365246] border-[#E6ECE8] hover:bg-[#EDF3EF]'
              }`}
            >
              {card.label}
            </button>
          ))}
        </div>
        <div className="bg-white border border-[#E2E8E5] rounded-2xl px-4 py-2 flex items-center gap-3">
          <span className="text-xs text-[#627569]">Skor Kesehatan Farm</span>
          <span className="text-lg font-bold font-mono tabular-nums text-[#0B3D2C]">
            {analysis.healthScore}/100
          </span>
        </div>
      </div>

      {/* Diagnostic Output Card */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#0B3D2C]">
          <Sparkles className="w-4 h-4" />
          <span>Analisis Real-Time Workspace {data.tenant.farmName}</span>
        </div>

        {selectedPrompt === 'health' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-[#E6ECE8]">
              <div className="text-xs text-[#627569] inline-flex items-center gap-1.5">
                <Droplets className="w-3.5 h-3.5 text-[#0B3D2C]" />
                Kepatuhan Iklim
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0B3D2C] mt-1">
                {analysis.climateScore}%
              </div>
              <div className="text-[11px] text-[#627569] mt-1">
                {analysis.climateWarnings} hari keluar ambang ideal
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-[#E6ECE8]">
              <div className="text-xs text-[#627569] inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#0B3D2C]" />
                Survival Rate Baglog
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0B3D2C] mt-1">
                {analysis.survivalRate.toFixed(1)}%
              </div>
              <div className="text-[11px] text-[#627569] mt-1">
                {formatInteger(analysis.totalBaglog)} baglog aktif • {formatInteger(analysis.totalContam)} kontaminasi
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-[#E6ECE8]">
              <div className="text-xs text-[#627569] inline-flex items-center gap-1.5">
                <TrendingUp className="w-3.5 h-3.5 text-[#0B3D2C]" />
                Produktivitas Aktual
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-[#0B3D2C] mt-1">
                {formatNumber(analysis.kpis.gramPerBaglog, 1)} gr/bgl
              </div>
              <div className="text-[11px] text-[#627569] mt-1">
                Total panen {formatNumber(analysis.kpis.totalHarvestKg, 1)} KG
              </div>
            </div>
          </div>
        )}

        {selectedPrompt === 'climate' && (
          <div className="text-sm text-[#365246] leading-relaxed space-y-2">
            <p>
              Dari total <strong>{data.climateLogs.length} hari</strong> pencatatan suhu & kelembapan,
              kumbung mencapai tingkat kepatuhan iklim sebesar{' '}
              <strong className="font-mono text-[#0B3D2C]">{analysis.climateScore}%</strong> (
              {analysis.climateWarnings} peringatan anomali).
            </p>
            <p className="text-xs text-[#627569]">
              Ambang ideal aktif: Suhu {data.settings.tempMin}–{data.settings.tempMax}°C dan RH{' '}
              {data.settings.rhMin}–{data.settings.rhMax}%. Gunakan tombol Impor CSV/Excel di menu
              Monitor Suhu & RH untuk menyinkronkan data logger ESP32 harian Anda.
            </p>
          </div>
        )}

        {selectedPrompt === 'baglog' && (
          <div className="text-sm text-[#365246] leading-relaxed space-y-2">
            <p>
              Saat ini terdapat{' '}
              <strong className="font-mono">{formatInteger(analysis.totalBaglog)} baglog</strong>{' '}
              aktif dengan tingkat kelulusan hidup (<em>survival rate</em>){' '}
              <strong className="font-mono text-[#0B3D2C]">
                {analysis.survivalRate.toFixed(1)}%
              </strong>
              .
            </p>
            <p className="text-xs text-[#627569]">
              Total kontaminasi tercatat sebesar {formatInteger(analysis.totalContam)} pcs. Pastikan
              batch yang memasuki Flush 5–6 segera dijadwalkan pengadaan penggantinya minimal 14 hari
              sebelum tanggal estimasi afkir.
            </p>
          </div>
        )}

        {selectedPrompt === 'margin' && !isOpsOnly && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-[#E6ECE8]">
              <div className="text-xs text-[#627569]">Harga Jual Rata-Rata</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#0B3D2C] mt-1">
                {formatIDR(Math.round(analysis.avgSellingPrice))}/KG
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-[#E6ECE8]">
              <div className="text-xs text-[#627569]">Estimasi OPEX / KG Panen</div>
              <div className="text-xl font-bold font-mono tabular-nums text-[#B77928] mt-1">
                {formatIDR(Math.round(analysis.hppPerKg))}/KG
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-[#F6F8F7] border border-[#E6ECE8]">
              <div className="text-xs text-[#627569]">Estimasi Margin Kotor / KG</div>
              <div
                className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                  analysis.marginPerKg >= 0 ? 'text-[#0B3D2C]' : 'text-[#D92D20]'
                }`}
              >
                {formatIDR(Math.round(analysis.marginPerKg))}/KG
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Actionable Recommendations */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3">
        <h2 className="text-sm font-bold text-[#111C15]">Rekomendasi Prioritas Hari Ini</h2>
        <div className="space-y-2.5">
          {analysis.recommendations.map((rec) => (
            <button
              key={rec.id}
              type="button"
              onClick={() => onNavigateRoute(rec.route)}
              className="w-full text-left p-4 rounded-2xl border border-[#E6ECE8] hover:border-[#0B3D2C]/40 hover:bg-[#FAFBF9] transition-colors flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-3">
                {rec.priority === 'baik' ? (
                  <CheckCircle2 className="w-5 h-5 text-[#0B3D2C] shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      rec.priority === 'tinggi' ? 'text-[#D92D20]' : 'text-[#B77928]'
                    }`}
                  />
                )}
                <div>
                  <div className="text-xs font-bold text-[#111C15]">{rec.title}</div>
                  <div className="text-xs text-[#54675B] mt-0.5 leading-relaxed">{rec.action}</div>
                </div>
              </div>
              <ArrowUpRight className="w-4 h-4 text-[#627569] shrink-0 mt-0.5" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
