import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  BookOpen,
  Check,
  CreditCard,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  Plus,
  RotateCcw,
  Save,
  Sprout,
  Trash2,
} from 'lucide-react';
import type {
  LandingContentConfig,
  LandingContentSection,
  LandingPageConfig,
  LandingSaasPlanItem,
} from '../types';
import {
  DEFAULT_LANDING_CONTENT,
  resetLandingContent,
  saveLandingContent,
} from '../services/dataService';
import { formatDateID } from '../utils/format';
import { SPRING_TACTILE } from '../utils/motion';
import { RippleButton } from './RippleButton';
import { LandingPageManager } from './LandingPageManager';
import { notify } from './ToastHost';

interface LandingPageCmsEditorProps {
  content: LandingContentConfig;
  heroConfig: LandingPageConfig;
  isSuperAdmin: boolean;
  userUid: string;
  authorName?: string;
  onContentUpdated?: (next: LandingContentConfig) => void;
  onHeroConfigUpdated?: (next: LandingPageConfig) => void;
}

type CmsTabKey = 'ekosistem' | 'operasional' | 'akuntansi' | 'paketSaas';
type EditorMode = 'tabs_cms' | 'hero_media';

const CMS_TABS: Array<{
  key: CmsTabKey;
  defaultLabel: string;
  icon: typeof Layers;
}> = [
  { key: 'ekosistem', defaultLabel: 'Ekosistem', icon: Layers },
  { key: 'operasional', defaultLabel: 'Operasional', icon: Sprout },
  { key: 'akuntansi', defaultLabel: 'Akuntansi', icon: BookOpen },
  { key: 'paketSaas', defaultLabel: 'Paket SaaS', icon: CreditCard },
];

export function LandingPageCmsEditor({
  content,
  heroConfig,
  isSuperAdmin,
  userUid,
  authorName = 'Super Admin FARMO HUB',
  onContentUpdated,
  onHeroConfigUpdated,
}: LandingPageCmsEditorProps) {
  const [mode, setMode] = useState<EditorMode>('tabs_cms');
  const [activeTab, setActiveTab] = useState<CmsTabKey>('ekosistem');
  const [draft, setDraft] = useState<LandingContentConfig>(content);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setDraft(content);
  }, [content]);

  if (!isSuperAdmin) return null;

  const updateStandardSection = (
    key: 'ekosistem' | 'operasional' | 'akuntansi',
    updater: (prev: LandingContentSection) => LandingContentSection
  ) => {
    setDraft((prev) => ({
      ...prev,
      [key]: updater(prev[key]),
    }));
  };

  const updateHighlight = (
    key: 'ekosistem' | 'operasional' | 'akuntansi',
    idx: number,
    field: 'title' | 'description',
    value: string
  ) => {
    updateStandardSection(key, (sec) => ({
      ...sec,
      highlights: sec.highlights.map((h, i) => (i === idx ? { ...h, [field]: value } : h)),
    }));
  };

  const addHighlight = (key: 'ekosistem' | 'operasional' | 'akuntansi') => {
    updateStandardSection(key, (sec) => {
      if (sec.highlights.length >= 12) {
        notify.warning('Maksimal 12 poin fitur per tab agar landing page tetap ringan.');
        return sec;
      }
      return {
        ...sec,
        highlights: [...sec.highlights, { title: '', description: '' }],
      };
    });
  };

  const removeHighlight = (key: 'ekosistem' | 'operasional' | 'akuntansi', idx: number) => {
    updateStandardSection(key, (sec) => {
      if (sec.highlights.length <= 1) {
        notify.warning('Minimal 1 poin fitur harus tetap tersedia.');
        return sec;
      }
      return {
        ...sec,
        highlights: sec.highlights.filter((_, i) => i !== idx),
      };
    });
  };

  // Paket SaaS handlers
  const updatePlan = (idx: number, updater: (plan: LandingSaasPlanItem) => LandingSaasPlanItem) => {
    setDraft((prev) => ({
      ...prev,
      paketSaas: {
        ...prev.paketSaas,
        plans: prev.paketSaas.plans.map((p, i) => (i === idx ? updater(p) : p)),
      },
    }));
  };

  const addPlan = () => {
    setDraft((prev) => {
      if (prev.paketSaas.plans.length >= 6) {
        notify.warning('Maksimal 6 kartu paket SaaS.');
        return prev;
      }
      return {
        ...prev,
        paketSaas: {
          ...prev.paketSaas,
          plans: [
            ...prev.paketSaas.plans,
            {
              name: 'Paket Baru',
              priceLabel: 'Hubungi Kami',
              description: 'Deskripsi singkat target peternak / farm untuk paket ini.',
              features: ['Fitur unggulan 1', 'Fitur unggulan 2'],
            },
          ],
        },
      };
    });
  };

  const removePlan = (idx: number) => {
    setDraft((prev) => {
      if (prev.paketSaas.plans.length <= 1) {
        notify.warning('Minimal 1 paket SaaS harus tetap tersedia.');
        return prev;
      }
      return {
        ...prev,
        paketSaas: {
          ...prev.paketSaas,
          plans: prev.paketSaas.plans.filter((_, i) => i !== idx),
        },
      };
    });
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await saveLandingContent(
        {
          ekosistem: draft.ekosistem,
          operasional: draft.operasional,
          akuntansi: draft.akuntansi,
          paketSaas: draft.paketSaas,
        },
        authorName || userUid
      );
      onContentUpdated?.(saved);
      notify.success('Konten 4 tab Landing Page berhasil disimpan & langsung tayang ke publik!');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal menyimpan konten Landing Page.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      const restored = await resetLandingContent(authorName || userUid);
      setDraft(restored);
      onContentUpdated?.(restored);
      notify.info('Konten 4 tab Landing Page dikembalikan ke pengaturan bawaan.');
    } catch (err) {
      notify.error(err instanceof Error ? err.message : 'Gagal mereset konten Landing Page.');
    } finally {
      setResetting(false);
    }
  };

  const previewUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?previewLanding=1`
      : '/?previewLanding=1';

  const currentStandardSection =
    activeTab !== 'paketSaas' ? draft[activeTab] : null;

  return (
    <div className="space-y-5">
      {/* Top CMS Bar */}
      <div className="bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-[#111C15] dark:text-white">
            Editor Landing Page (CMS Publik)
          </h2>
          <p className="text-xs text-[#54675B] dark:text-[#96B09F] mt-0.5 leading-relaxed">
            Ubah teks 4 tab navigasi publik (<span className="font-semibold">Ekosistem</span>,{' '}
            <span className="font-semibold">Operasional</span>,{' '}
            <span className="font-semibold">Akuntansi</span>,{' '}
            <span className="font-semibold">Paket SaaS</span>) tersimpan dalam 1 dokumen ringan{' '}
            <code className="font-mono text-[#0B5D2A] dark:text-[#6EE7B7]">
              systemConfig/landingContent
            </code>
            .
          </p>
          {content.updatedAt && (
            <div className="text-[11px] text-[#627569] dark:text-[#849B8D] mt-1">
              Terakhir diperbarui: {formatDateID(content.updatedAt)} · oleh {content.updatedBy}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Sub-mode switcher: 4 Tab Konten vs Hero Banner */}
          <div className="inline-flex items-center p-1 rounded-xl bg-[#F3F6F4] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328]">
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={() => setMode('tabs_cms')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'tabs_cms'
                  ? 'bg-[#0B3D2C] text-white'
                  : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
              }`}
            >
              Konten 4 Tab Navigasi
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={() => setMode('hero_media')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mode === 'hero_media'
                  ? 'bg-[#0B3D2C] text-white'
                  : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Hero & Foto
            </motion.button>
          </div>

          {/* Open live public Landing Page in a new tab */}
          <motion.a
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            href={previewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DCE5E0] dark:border-[#243D30] bg-white dark:bg-[#13261C] hover:bg-[#F3F6F4] dark:hover:bg-[#1B3527] text-xs font-semibold text-[#0B3D2C] dark:text-[#6EE7B7] transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Lihat Landing Page
          </motion.a>
        </div>
      </div>

      {mode === 'hero_media' ? (
        <LandingPageManager
          config={heroConfig}
          isSuperAdmin={isSuperAdmin}
          userUid={userUid}
          onUpdated={onHeroConfigUpdated}
        />
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
          {/* 4 Navigation Section Tabs */}
          <div className="flex flex-wrap items-center gap-2">
            {CMS_TABS.map((t) => {
              const Icon = t.icon;
              const isActive = activeTab === t.key;
              const liveLabel =
                t.key === 'paketSaas'
                  ? draft.paketSaas.tabLabel || t.defaultLabel
                  : draft[t.key].tabLabel || t.defaultLabel;
              return (
                <motion.button
                  key={t.key}
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => setActiveTab(t.key)}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#0B5D2A] text-white border-[#0B5D2A] shadow-sm'
                      : 'bg-white dark:bg-[#0F1F17] text-[#47584D] dark:text-[#B5C9BD] border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#0B5D2A]/45'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{liveLabel}</span>
                </motion.button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left / Main Editor Card */}
            <div className="xl:col-span-8 bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 sm:p-6 space-y-5">
              {activeTab !== 'paketSaas' && currentStandardSection ? (
                <>
                  {/* Basic section metadata */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-1.5">
                        Label Tab Navigasi
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={currentStandardSection.tabLabel}
                        onChange={(e) =>
                          updateStandardSection(activeTab, (sec) => ({
                            ...sec,
                            tabLabel: e.target.value,
                          }))
                        }
                        placeholder={DEFAULT_LANDING_CONTENT[activeTab].tabLabel}
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-1.5">
                        Badge / Label Kecil (Opsional)
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={currentStandardSection.badge || ''}
                        onChange={(e) =>
                          updateStandardSection(activeTab, (sec) => ({
                            ...sec,
                            badge: e.target.value,
                          }))
                        }
                        placeholder="Contoh: Arsitektur Multi-Tenant"
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-1.5">
                      Judul Utama Section
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={currentStandardSection.title}
                      onChange={(e) =>
                        updateStandardSection(activeTab, (sec) => ({
                          ...sec,
                          title: e.target.value,
                        }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm font-semibold rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-1.5">
                      Pesan / Deskripsi Utama
                    </label>
                    <textarea
                      rows={2}
                      maxLength={320}
                      value={currentStandardSection.subtitle}
                      onChange={(e) =>
                        updateStandardSection(activeTab, (sec) => ({
                          ...sec,
                          subtitle: e.target.value,
                        }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                    />
                  </div>

                  {/* Highlights list */}
                  <div className="pt-4 border-t border-[#E2E8E5] dark:border-[#1E3328] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-[#111C15] dark:text-white">
                          Daftar Poin / Kartu Fitur ({currentStandardSection.highlights.length})
                        </h3>
                        <p className="text-[11px] text-[#627569] dark:text-[#849B8D]">
                          Tampil berurutan saat pengunjung membuka tab {currentStandardSection.tabLabel}.
                        </p>
                      </div>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRING_TACTILE}
                        onClick={() => addHighlight(activeTab)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1B3527] text-[#0B5D2A] dark:text-[#6EE7B7] text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah Poin
                      </motion.button>
                    </div>

                    <div className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                      {currentStandardSection.highlights.map((item, idx) => (
                        <div key={idx} className="py-4 first:pt-1 last:pb-0 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-mono font-bold text-[#0B5D2A] dark:text-[#F3B562] tabular-nums">
                              0{idx + 1}.
                            </span>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              transition={SPRING_TACTILE}
                              onClick={() => removeHighlight(activeTab, idx)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[#7A8D81] hover:text-red-600 hover:bg-red-50 dark:hover:bg-rose-950/30 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus
                            </motion.button>
                          </div>
                          <input
                            type="text"
                            maxLength={120}
                            value={item.title}
                            onChange={(e) =>
                              updateHighlight(activeTab, idx, 'title', e.target.value)
                            }
                            placeholder="Judul poin fitur..."
                            className="w-full px-3.5 py-2 text-sm font-semibold rounded-xl bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                          />
                          <textarea
                            rows={2}
                            maxLength={400}
                            value={item.description}
                            onChange={(e) =>
                              updateHighlight(activeTab, idx, 'description', e.target.value)
                            }
                            placeholder="Penjelasan manfaat nyata bagi petani jamur..."
                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#3C5043] dark:text-[#C5D8CC] focus:outline-none focus:border-[#0B5D2A]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              ) : (
                /* PAKET SAAS EDITOR */
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-1.5">
                        Label Tab Navigasi
                      </label>
                      <input
                        type="text"
                        maxLength={40}
                        value={draft.paketSaas.tabLabel}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            paketSaas: { ...prev.paketSaas, tabLabel: e.target.value },
                          }))
                        }
                        placeholder="Paket SaaS"
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-1.5">
                        Badge / Label Kecil (Opsional)
                      </label>
                      <input
                        type="text"
                        maxLength={80}
                        value={draft.paketSaas.badge || ''}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            paketSaas: { ...prev.paketSaas, badge: e.target.value },
                          }))
                        }
                        placeholder="Contoh: Model Kemitraan Transparan"
                        className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-1.5">
                      Judul Utama Section Paket SaaS
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={draft.paketSaas.title}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          paketSaas: { ...prev.paketSaas, title: e.target.value },
                        }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm font-semibold rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-1.5">
                      Deskripsi / Pesan Paket SaaS
                    </label>
                    <textarea
                      rows={2}
                      maxLength={320}
                      value={draft.paketSaas.subtitle}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          paketSaas: { ...prev.paketSaas, subtitle: e.target.value },
                        }))
                      }
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                    />
                  </div>

                  {/* Plans List */}
                  <div className="pt-4 border-t border-[#E2E8E5] dark:border-[#1E3328] space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-[#111C15] dark:text-white">
                          Daftar Paket SaaS ({draft.paketSaas.plans.length})
                        </h3>
                        <p className="text-[11px] text-[#627569] dark:text-[#849B8D]">
                          Atur nama paket, label harga, deskripsi, dan daftar fitur masing-masing paket.
                        </p>
                      </div>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        transition={SPRING_TACTILE}
                        onClick={addPlan}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1B3527] text-[#0B5D2A] dark:text-[#6EE7B7] text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Tambah Paket
                      </motion.button>
                    </div>

                    <div className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328]">
                      {draft.paketSaas.plans.map((plan, pIdx) => (
                        <div key={pIdx} className="py-5 first:pt-1 last:pb-0 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-mono font-bold text-[#0B5D2A] dark:text-[#F3B562]">
                              Paket 0{pIdx + 1}
                            </span>
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              transition={SPRING_TACTILE}
                              onClick={() => removePlan(pIdx)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[#7A8D81] hover:text-red-600 hover:bg-red-50 dark:hover:bg-rose-950/30 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus Paket
                            </motion.button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                              type="text"
                              maxLength={80}
                              value={plan.name}
                              onChange={(e) =>
                                updatePlan(pIdx, (p) => ({ ...p, name: e.target.value }))
                              }
                              placeholder="Nama paket (mis. Starter)"
                              className="px-3.5 py-2 text-sm font-semibold rounded-xl bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                            />
                            <input
                              type="text"
                              maxLength={80}
                              value={plan.priceLabel}
                              onChange={(e) =>
                                updatePlan(pIdx, (p) => ({ ...p, priceLabel: e.target.value }))
                              }
                              placeholder="Label harga (mis. Rp 99.000/bln)"
                              className="px-3.5 py-2 text-sm font-mono tabular-nums rounded-xl bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#0B5D2A] dark:text-[#6EE7B7] focus:outline-none focus:border-[#0B5D2A]"
                            />
                          </div>

                          <input
                            type="text"
                            maxLength={260}
                            value={plan.description}
                            onChange={(e) =>
                              updatePlan(pIdx, (p) => ({ ...p, description: e.target.value }))
                            }
                            placeholder="Deskripsi singkat paket..."
                            className="w-full px-3.5 py-2 text-xs rounded-xl bg-[#F8FAF9] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#3C5043] dark:text-[#C5D8CC] focus:outline-none focus:border-[#0B5D2A]"
                          />

                          {/* Features list for this plan */}
                          <div className="space-y-2 pl-3 border-l border-[#DCE5E0] dark:border-[#243D30]">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-semibold text-[#54675B] dark:text-[#96B09F]">
                                Daftar Fitur ({plan.features.length})
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  updatePlan(pIdx, (p) => ({
                                    ...p,
                                    features:
                                      p.features.length < 15 ? [...p.features, ''] : p.features,
                                  }))
                                }
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0B5D2A] dark:text-[#6EE7B7] hover:underline"
                              >
                                <Plus className="w-3 h-3" />
                                Tambah Fitur
                              </button>
                            </div>
                            {plan.features.map((feat, fIdx) => (
                              <div key={fIdx} className="flex items-center gap-2">
                                <input
                                  type="text"
                                  maxLength={160}
                                  value={feat}
                                  onChange={(e) =>
                                    updatePlan(pIdx, (p) => ({
                                      ...p,
                                      features: p.features.map((x, j) =>
                                        j === fIdx ? e.target.value : x
                                      ),
                                    }))
                                  }
                                  placeholder={`Fitur ${fIdx + 1}...`}
                                  className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    updatePlan(pIdx, (p) => ({
                                      ...p,
                                      features: p.features.filter((_, j) => j !== fIdx),
                                    }))
                                  }
                                  className="p-1.5 rounded-lg text-[#7A8D81] hover:text-red-600 hover:bg-red-50 dark:hover:bg-rose-950/30"
                                  title="Hapus fitur"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* Bottom Save / Reset Action Bar */}
              <div className="pt-4 border-t border-[#E2E8E5] dark:border-[#1E3328] flex flex-wrap items-center justify-between gap-3">
                <RippleButton
                  type="button"
                  variant="secondary"
                  disabled={saving || resetting}
                  onClick={handleReset}
                  className="px-4 py-2.5 text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {resetting ? 'Mereset...' : 'Reset ke Default'}
                </RippleButton>

                <RippleButton
                  type="submit"
                  disabled={saving || resetting}
                  className="px-5 py-2.5 text-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
                </RippleButton>
              </div>
            </div>

            {/* Right: Live Instant Preview of Selected Tab */}
            <aside className="xl:col-span-4 bg-white dark:bg-[#0F1F17] border border-[#E2E8E5] dark:border-[#1E3328] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E2E8E5] dark:border-[#1E3328]">
                <span className="text-xs font-bold text-[#111C15] dark:text-white">
                  Pratinjau Langsung Tab
                </span>
                <span className="text-[11px] font-medium text-[#627569] dark:text-[#96B09F]">
                  {activeTab === 'paketSaas'
                    ? draft.paketSaas.tabLabel
                    : draft[activeTab].tabLabel}
                </span>
              </div>

              {activeTab !== 'paketSaas' && currentStandardSection ? (
                <div className="space-y-3.5">
                  {currentStandardSection.badge && (
                    <div className="text-[11px] font-semibold text-[#0B5D2A] dark:text-[#F3B562]">
                      {currentStandardSection.badge}
                    </div>
                  )}
                  <div>
                    <h4 className="text-base font-bold text-[#111C15] dark:text-white leading-snug">
                      {currentStandardSection.title || '(Judul belum diisi)'}
                    </h4>
                    <p className="text-xs text-[#54675B] dark:text-[#96B09F] mt-1 leading-relaxed">
                      {currentStandardSection.subtitle}
                    </p>
                  </div>
                  <div className="divide-y divide-[#E2E8E5] dark:divide-[#1E3328] pt-1">
                    {currentStandardSection.highlights.map((h, i) => (
                      <div key={i} className="py-2.5 first:pt-0 last:pb-0">
                        <div className="text-xs font-bold text-[#111C15] dark:text-white">
                          <span className="font-mono text-[#0B5D2A] dark:text-[#F3B562] mr-1.5">
                            0{i + 1}.
                          </span>
                          {h.title || '(Tanpa judul)'}
                        </div>
                        <p className="text-[11px] text-[#5E7466] dark:text-[#96B09F] mt-0.5 leading-relaxed">
                          {h.description}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {draft.paketSaas.badge && (
                    <div className="text-[11px] font-semibold text-[#0B5D2A] dark:text-[#F3B562]">
                      {draft.paketSaas.badge}
                    </div>
                  )}
                  <div>
                    <h4 className="text-base font-bold text-[#111C15] dark:text-white leading-snug">
                      {draft.paketSaas.title}
                    </h4>
                    <p className="text-xs text-[#54675B] dark:text-[#96B09F] mt-1 leading-relaxed">
                      {draft.paketSaas.subtitle}
                    </p>
                  </div>
                  <div className="space-y-3 pt-1">
                    {draft.paketSaas.plans.map((p, i) => (
                      <div
                        key={i}
                        className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] space-y-2"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-xs font-bold text-[#111C15] dark:text-white">
                            {p.name}
                          </span>
                          <span className="text-xs font-mono font-bold tabular-nums text-[#0B5D2A] dark:text-[#6EE7B7]">
                            {p.priceLabel}
                          </span>
                        </div>
                        {p.description && (
                          <p className="text-[11px] text-[#5E7466] dark:text-[#96B09F] leading-relaxed">
                            {p.description}
                          </p>
                        )}
                        <ul className="space-y-1 pt-1">
                          {p.features.filter(Boolean).map((f, fi) => (
                            <li
                              key={fi}
                              className="flex items-start gap-1.5 text-[11px] text-[#3C5043] dark:text-[#C5D8CC]"
                            >
                              <Check className="w-3 h-3 text-[#0B5D2A] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </form>
      )}
    </div>
  );
}
