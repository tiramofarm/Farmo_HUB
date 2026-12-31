import { ADMIN_WA_NUMBER } from '../lib/firebase';
import type { Tenant, TenantPlan } from '../types';

export type EffectiveTenantLifecycle = 'active' | 'expiring_soon' | 'expired' | 'suspended';

export interface TenantExpiryEvaluation {
  lifecycle: EffectiveTenantLifecycle;
  daysRemaining: number | null;
  label: string;
  shouldShowWaReminder: boolean;
}

export const TENANT_PLAN_META: Record<
  TenantPlan,
  { label: string; shortLabel: string; defaultMaxMembers: number; audience: string }
> = {
  FREE_MITRA: {
    label: 'Free Mitra',
    shortLabel: 'FREE',
    defaultMaxMembers: 3,
    audience: 'Mitra pemula & kumbung mandiri',
  },
  STARTER: {
    label: 'Starter',
    shortLabel: 'STARTER',
    defaultMaxMembers: 3,
    audience: 'Tim operasional harian hingga 3 akun',
  },
  PRO: {
    label: 'Pro Enterprise',
    shortLabel: 'PRO',
    defaultMaxMembers: 10,
    audience: 'Multi-kumbung, investor & akuntansi penuh',
  },
};

export function evaluateTenantExpiry(tenant?: Tenant | null): TenantExpiryEvaluation {
  if (!tenant) {
    return {
      lifecycle: 'active',
      daysRemaining: null,
      label: 'Aktif',
      shouldShowWaReminder: false,
    };
  }

  if (tenant.status === 'suspended') {
    return {
      lifecycle: 'suspended',
      daysRemaining: null,
      label: 'Suspended',
      shouldShowWaReminder: false,
    };
  }

  if (tenant.status === 'expired') {
    return {
      lifecycle: 'expired',
      daysRemaining: -1,
      label: 'Expired',
      shouldShowWaReminder: true,
    };
  }

  const validUntil = (tenant.validUntil || '').trim();
  if (!validUntil || !/^\d{4}-\d{2}-\d{2}$/.test(validUntil)) {
    return {
      lifecycle: 'active',
      daysRemaining: null,
      label: 'Aktif',
      shouldShowWaReminder: false,
    };
  }

  const endMs = new Date(`${validUntil}T23:59:59`).getTime();
  const diffDays = Math.ceil((endMs - Date.now()) / 86_400_000);

  if (diffDays < 0) {
    return {
      lifecycle: 'expired',
      daysRemaining: diffDays,
      label: 'Expired',
      shouldShowWaReminder: true,
    };
  }

  if (diffDays <= 7) {
    return {
      lifecycle: 'expiring_soon',
      daysRemaining: diffDays,
      label: diffDays === 0 ? 'Habis Hari Ini' : `Segera Habis (${diffDays}h)`,
      shouldShowWaReminder: true,
    };
  }

  return {
    lifecycle: 'active',
    daysRemaining: diffDays,
    label: 'Aktif',
    shouldShowWaReminder: false,
  };
}

export function isTenantInactiveOver30Days(tenant?: Tenant | null, fallbackDate?: string): boolean {
  const refIso = tenant?.lastActiveAt || fallbackDate || tenant?.createdAt;
  if (!refIso) return false;
  const ts = new Date(refIso).getTime();
  if (Number.isNaN(ts)) return false;
  const diffDays = (Date.now() - ts) / 86_400_000;
  return diffDays > 30;
}

export function formatRelativeActivity(iso?: string): string {
  if (!iso) return 'Belum tercatat';
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return 'Belum tercatat';
  const diffMin = Math.floor((Date.now() - ts) / 60_000);
  if (diffMin < 2) return 'Baru saja';
  if (diffMin < 60) return `${diffMin} menit lalu`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays <= 30) return `${diffDays} hari lalu`;
  return `${diffDays} hari lalu (>30h)`;
}

function normalizeWaPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return ADMIN_WA_NUMBER;
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

export function buildSubscriptionReminderWaLink(params: {
  phone: string;
  ownerName: string;
  farmName: string;
  plan: TenantPlan;
  validUntil?: string;
  daysRemaining: number | null;
}): string {
  const normalized = normalizeWaPhone(params.phone);
  const planLabel = TENANT_PLAN_META[params.plan]?.label || params.plan;
  const statusPhrase =
    params.daysRemaining !== null && params.daysRemaining < 0
      ? `telah berakhir pada ${params.validUntil || 'tanggal jatuh tempo'}`
      : params.daysRemaining === 0
        ? `akan berakhir hari ini (${params.validUntil})`
        : `akan berakhir dalam ${params.daysRemaining} hari (${params.validUntil})`;

  const msg = [
    `Halo Bapak/Ibu ${params.ownerName},`,
    `Pengingat dari Tim FARMO HUB untuk workspace *${params.farmName}* (Paket *${planLabel}*).`,
    `Masa aktif layanan Anda ${statusPhrase}.`,
    `Silakan balas pesan ini untuk konfirmasi perpanjangan atau penyesuaian paket agar pencatatan kumbung tetap berjalan lancar. Terima kasih!`,
  ].join('\n\n');

  return `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}`;
}

export function buildUpgradeQuotaWaLink(params: {
  farmName: string;
  tenantId: string;
  currentMembers: number;
  maxMembers: number;
}): string {
  const normalized = normalizeWaPhone(ADMIN_WA_NUMBER);
  const msg = [
    `Halo Founder FARMO HUB,`,
    `Saya ingin mengajukan penambahan kuota anggota tim untuk workspace *${params.farmName}* (${params.tenantId}).`,
    `Saat ini kuota aktif sudah penuh (${params.currentMembers}/${params.maxMembers} anggota). Mohon informasi paket upgrade. Terima kasih.`,
  ].join('\n\n');
  return `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}`;
}

export function buildReactivationRequestWaLink(params: {
  farmName: string;
  tenantId: string;
  reason: 'suspended' | 'expired';
}): string {
  const normalized = normalizeWaPhone(ADMIN_WA_NUMBER);
  const statusLabel = params.reason === 'suspended' ? 'ditangguhkan (Suspended)' : 'habis masa aktif (Expired)';
  const msg = [
    `Halo Founder FARMO HUB,`,
    `Workspace *${params.farmName}* (${params.tenantId}) saat ini berstatus ${statusLabel}.`,
    `Mohon bantuan untuk verifikasi dan pengaktifan kembali akun kami. Terima kasih.`,
  ].join('\n\n');
  return `https://wa.me/${normalized}?text=${encodeURIComponent(msg)}`;
}
