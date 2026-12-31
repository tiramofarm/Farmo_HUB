import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Calendar,
  Check,
  Crown,
  Infinity as InfinityIcon,
  Layers,
  Power,
  Save,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  ALL_MODULE_FLAGS,
  DEFAULT_PARTNER_MODULES,
  MODULE_FLAG_LABELS,
  type ModuleFlagKey,
  type Registration,
  type Tenant,
  type TenantPlan,
  type TenantStatus,
} from '../types';
import type { TenantGovernancePatch } from '../services/dataService';
import { TENANT_PLAN_META } from '../utils/tenantGovernance';
import { SPRING_TACTILE } from '../utils/motion';
import { Modal } from './Modal';
import { RippleButton } from './RippleButton';

interface FounderPartnerManageModalProps {
  open: boolean;
  onClose: () => void;
  registration: Registration | null;
  tenant: Tenant | null;
  initialTab?: 'modules' | 'plan';
  onSave: (
    tenantId: string,
    patch: TenantGovernancePatch,
    ownerUid?: string,
    farmName?: string
  ) => Promise<void>;
}

export function FounderPartnerManageModal({
  open,
  onClose,
  registration,
  tenant,
  initialTab = 'modules',
  onSave,
}: FounderPartnerManageModalProps) {
  const [activeTab, setActiveTab] = useState<'modules' | 'plan'>(initialTab);
  const [enabledModules, setEnabledModules] = useState<ModuleFlagKey[]>(DEFAULT_PARTNER_MODULES);
  const [plan, setPlan] = useState<TenantPlan>('FREE_MITRA');
  const [status, setStatus] = useState<TenantStatus>('active');
  const [validUntil, setValidUntil] = useState('');
  const [maxMembers, setMaxMembers] = useState<number>(3);
  const [isUnlimitedQuota, setIsUnlimitedQuota] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);
  const [savingQuotaOnly, setSavingQuotaOnly] = useState(false);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setEnabledModules(
      tenant?.enabledModules && tenant.enabledModules.length > 0
        ? tenant.enabledModules
        : [...ALL_MODULE_FLAGS]
    );
    setPlan(tenant?.plan || 'FREE_MITRA');
    setStatus(tenant?.status || 'active');
    setValidUntil(tenant?.validUntil || '');
    if (tenant?.maxMembers === null) {
      setIsUnlimitedQuota(true);
      setMaxMembers(10);
    } else {
      setIsUnlimitedQuota(false);
      setMaxMembers(tenant?.maxMembers ?? (tenant?.plan === 'PRO' ? 10 : 3));
    }
  }, [open, tenant, initialTab]);

  const tenantId = tenant?.id || registration?.tenantId || '';
  const farmName = tenant?.farmName || registration?.farmName || 'Mitra FARMO HUB';
  const ownerName = tenant?.ownerName || registration?.ownerName || '';
  const ownerUid = tenant?.ownerUid || registration?.uid;
  const currentMembers = tenant?.currentMemberCount ?? 1;

  const toggleModule = (key: ModuleFlagKey) => {
    setEnabledModules((prev) => {
      if (prev.includes(key)) {
        // Keep at least 1 module enabled (prefer dashboard)
        if (prev.length <= 1) return prev;
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const applyPreset = (preset: 'pemula' | 'lengkap') => {
    if (preset === 'pemula') {
      setEnabledModules([...DEFAULT_PARTNER_MODULES]);
    } else {
      setEnabledModules([...ALL_MODULE_FLAGS]);
    }
  };

  const handleSelectPlan = (nextPlan: TenantPlan) => {
    setPlan(nextPlan);
    if (!isUnlimitedQuota) {
      setMaxMembers(TENANT_PLAN_META[nextPlan].defaultMaxMembers);
    }
  };

  const resolveMaxMembersPayload = (): number | null => {
    if (isUnlimitedQuota) return null;
    return Math.max(1, Math.min(10000, Math.round(Number(maxMembers) || 1)));
  };

  const handleSaveQuotaOnly = async () => {
    if (!tenantId) return;
    setSavingQuotaOnly(true);
    try {
      await onSave(
        tenantId,
        { maxMembers: resolveMaxMembersPayload() },
        ownerUid,
        farmName
      );
    } finally {
      setSavingQuotaOnly(false);
    }
  };

  const handleSubmit = async () => {
    if (!tenantId) return;
    setSaving(true);
    try {
      await onSave(
        tenantId,
        {
          enabledModules,
          plan,
          status,
          validUntil: validUntil.trim(),
          maxMembers: resolveMaxMembersPayload(),
        },
        ownerUid,
        farmName
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={`Kelola Mitra · ${farmName}`}
      subtitle={`${ownerName}${tenantId ? ` · tenants/${tenantId}` : ''}`}
      maxWidth="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#627569] dark:text-[#96B09F] tabular-nums">
            {enabledModules.length}/{ALL_MODULE_FLAGS.length} modul aktif · Paket{' '}
            <span className="font-semibold text-[#111C15] dark:text-white">
              {TENANT_PLAN_META[plan].label}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] dark:text-[#96B09F] hover:bg-[#F2F6F4] dark:hover:bg-[#162B20] transition-colors"
            >
              Batal
            </button>
            <RippleButton
              type="button"
              disabled={saving || !tenantId}
              onClick={handleSubmit}
              className="px-4 py-2 text-xs whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan Mitra'}
            </RippleButton>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Clean Tab Bar */}
        <div className="flex items-center gap-1.5 p-1 bg-[#F3F6F4] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] rounded-xl w-fit">
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={() => setActiveTab('modules')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'modules'
                ? 'bg-white dark:bg-[#13261C] text-[#0B3D2C] dark:text-white shadow-xs'
                : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Akses Modul ({enabledModules.length})
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={() => setActiveTab('plan')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'plan'
                ? 'bg-white dark:bg-[#13261C] text-[#0B3D2C] dark:text-white shadow-xs'
                : 'text-[#54675B] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white'
            }`}
          >
            <Crown className="w-3.5 h-3.5" />
            Paket, Kuota & Masa Aktif
          </motion.button>
        </div>

        {/* TAB 1: FEATURE FLAGS */}
        {activeTab === 'modules' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E6ECE8] dark:border-[#1E3328]">
              <div>
                <div className="text-xs font-semibold text-[#111C15] dark:text-white">
                  Preset Akses Cepat
                </div>
                <p className="text-[11px] text-[#627569] dark:text-[#96B09F]">
                  Modul yang dinonaktifkan otomatis tersembunyi dari sidebar & rute mitra.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => applyPreset('pemula')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EDF3EF] dark:bg-[#13261C] hover:bg-[#DFECE4] dark:hover:bg-[#1B3527] border border-[#CBE0D3] dark:border-[#244533] text-xs font-semibold text-[#0B5D2A] dark:text-[#6EE7B7] transition-colors whitespace-nowrap"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Paket Pemula (4 Modul)
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => applyPreset('lengkap')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FEF6EC] dark:bg-[#23190B] hover:bg-[#FDEBD3] dark:hover:bg-[#33240F] border border-[#F0C88F] dark:border-[#5E3E14] text-xs font-semibold text-[#A86217] dark:text-[#F5B971] transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Paket Lengkap (10 Modul)
                </motion.button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ALL_MODULE_FLAGS.map((key) => {
                const isOn = enabledModules.includes(key);
                const meta = MODULE_FLAG_LABELS[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleModule(key)}
                    className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border text-left transition-colors ${
                      isOn
                        ? 'bg-[#F4FAF6] dark:bg-[#0D2116] border-[#BFE2CC] dark:border-[#1E4730]'
                        : 'bg-white dark:bg-[#0B1711] border-[#E2E8E5] dark:border-[#1E3328] opacity-75 hover:opacity-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#111C15] dark:text-white">
                        {meta.label}
                      </div>
                      <div className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5 leading-snug">
                        {meta.description}
                      </div>
                    </div>
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${
                        isOn ? 'bg-[#0B5D2A]' : 'bg-[#CBD5CF] dark:bg-[#2A3F33]'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform mt-0.5 ${
                          isOn ? 'translate-x-4.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: SUBSCRIPTION PLAN, EXPIRY & MEMBER QUOTA */}
        {activeTab === 'plan' && (
          <div className="space-y-5">
            {/* Plan Tiers */}
            <div>
              <label className="block text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] mb-2">
                Tingkatan Paket Mitra
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {(['FREE_MITRA', 'STARTER', 'PRO'] as TenantPlan[]).map((tier) => {
                  const info = TENANT_PLAN_META[tier];
                  const selected = plan === tier;
                  return (
                    <motion.button
                      key={tier}
                      type="button"
                      whileTap={{ scale: 0.97 }}
                      transition={SPRING_TACTILE}
                      onClick={() => handleSelectPlan(tier)}
                      className={`p-3.5 rounded-xl border text-left transition-colors ${
                        selected
                          ? 'bg-[#F4FAF6] dark:bg-[#0D2116] border-[#0B5D2A] dark:border-[#34D399]'
                          : 'bg-white dark:bg-[#0B1711] border-[#E2E8E5] dark:border-[#1E3328] hover:border-[#B8C4BC]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#111C15] dark:text-white">
                          {info.label}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-[#0B5D2A] dark:text-[#6EE7B7] tabular-nums">
                          {info.defaultMaxMembers} akun
                        </span>
                      </div>
                      <p className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-1 leading-snug">
                        {info.audience}
                      </p>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Expiry & Member Quota */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                    Berlaku Sampai (validUntil)
                  </label>
                  {validUntil && (
                    <button
                      type="button"
                      onClick={() => setValidUntil('')}
                      className="text-[11px] font-semibold text-[#0B5D2A] dark:text-[#6EE7B7] hover:underline"
                    >
                      Set Tanpa Batas
                    </button>
                  )}
                </div>
                <input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-white dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white tabular-nums focus:outline-none focus:border-[#0B5D2A]"
                />
                <p className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-1">
                  Kosongkan untuk akses tanpa batas waktu (unlimited). Jika ≤ 7 hari tersisa, tombol pengingat WA muncul otomatis.
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#DCE5E0] dark:border-[#1E3328] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-[#3C5043] dark:text-[#C5D8CC] inline-flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-[#0B5D2A] dark:text-[#6EE7B7]" />
                    Batas Maksimal Anggota (maxMembers)
                  </label>
                  <span className="text-[11px] font-mono font-bold tabular-nums px-2 py-0.5 rounded-md bg-white dark:bg-[#13261C] border border-[#DCE5E0] dark:border-[#243D30] text-[#0B5D2A] dark:text-[#6EE7B7]">
                    Terpakai {currentMembers} / {isUnlimitedQuota ? 'Unlimited' : maxMembers}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min={1}
                    max={10000}
                    disabled={isUnlimitedQuota}
                    value={isUnlimitedQuota ? '' : maxMembers}
                    placeholder={isUnlimitedQuota ? 'Unlimited' : 'Contoh: 5'}
                    onChange={(e) => setMaxMembers(Math.max(1, Number(e.target.value) || 1))}
                    className="flex-1 min-w-0 px-3.5 py-2 text-sm rounded-xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white tabular-nums focus:outline-none focus:border-[#0B5D2A] disabled:opacity-55"
                  />
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    transition={SPRING_TACTILE}
                    disabled={savingQuotaOnly || saving || !tenantId}
                    onClick={handleSaveQuotaOnly}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0B5D2A] hover:bg-[#094D23] text-white text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingQuotaOnly ? 'Menyimpan...' : 'Simpan Kuota'}
                  </motion.button>
                </div>

                {/* Preset cepat: 1, 3, 5, 10, 25 + Checkbox Unlimited */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[1, 3, 5, 10, 25].map((preset) => {
                      const activePreset = !isUnlimitedQuota && maxMembers === preset;
                      return (
                        <motion.button
                          key={preset}
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          transition={SPRING_TACTILE}
                          onClick={() => {
                            setIsUnlimitedQuota(false);
                            setMaxMembers(preset);
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold tabular-nums border transition-colors ${
                            activePreset
                              ? 'bg-[#0B5D2A] text-white border-[#0B5D2A]'
                              : 'bg-white dark:bg-[#0F1F17] text-[#3C5043] dark:text-[#C5D8CC] border-[#DCE5E0] dark:border-[#243D30] hover:border-[#0B5D2A]'
                          }`}
                        >
                          {preset}
                        </motion.button>
                      );
                    })}
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B5D2A] dark:text-[#6EE7B7] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={isUnlimitedQuota}
                      onChange={(e) => setIsUnlimitedQuota(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#0B5D2A] rounded"
                    />
                    <InfinityIcon className="w-3.5 h-3.5" />
                    Unlimited
                  </label>
                </div>

                <p className="text-[11px] text-[#627569] dark:text-[#96B09F]">
                  Perubahan kuota langsung aktif real-time di akun mitra &amp; tercatat ke Audit Trail.
                </p>
              </div>
            </div>

            {/* Account Status & Quick Suspend */}
            <div className="p-4 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[#111C15] dark:text-white">
                  Status Akses Workspace
                </div>
                <p className="text-[11px] text-[#627569] dark:text-[#96B09F] mt-0.5">
                  {status === 'active'
                    ? 'Workspace aktif dan dapat digunakan oleh seluruh anggota tim mitra.'
                    : status === 'suspended'
                      ? 'Workspace ditangguhkan sementara. Mitra akan melihat layar pemberitahuan.'
                      : 'Masa aktif dinyatakan habis. Mitra diminta menghubungi Super Admin.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TenantStatus)}
                  className="px-3 py-2 text-xs font-semibold rounded-xl bg-white dark:bg-[#0F1F17] border border-[#DCE5E0] dark:border-[#243D30] text-[#111C15] dark:text-white focus:outline-none focus:border-[#0B5D2A]"
                >
                  <option value="active">Aktif</option>
                  <option value="suspended">Suspended</option>
                  <option value="expired">Expired</option>
                </select>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  transition={SPRING_TACTILE}
                  onClick={() => setStatus((prev) => (prev === 'active' ? 'suspended' : 'active'))}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                    status === 'active'
                      ? 'bg-red-50 dark:bg-rose-950/30 border-red-200 dark:border-rose-900 text-red-700 dark:text-rose-300 hover:bg-red-100'
                      : 'bg-[#EDF3EF] dark:bg-[#13261C] border-[#CBE0D3] dark:border-[#244533] text-[#0B5D2A] dark:text-[#6EE7B7] hover:bg-[#DFECE4]'
                  }`}
                >
                  <Power className="w-3.5 h-3.5" />
                  {status === 'active' ? 'Suspend' : 'Aktifkan Kembali'}
                </motion.button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
