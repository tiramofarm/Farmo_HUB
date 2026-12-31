import type { MasterItem } from '../types';

export type NormalizedPaymentStatus = 'LUNAS' | 'SEBAGIAN' | 'BELUM_LUNAS' | 'GRATIS';

export interface NormalizePaymentStatusInput {
  status?: string | null;
  rawStatus?: string | null;
  paymentStatus?: string | null;
  invoiceStatus?: string | null;
  totalAmount?: number;
  paidAmount?: number;
  remainingAmount?: number;
}

const SETTLED_RAW_TOKENS = new Set(['LUNAS', 'PAID', 'SETTLED', 'COMPLETED', 'DIBAYAR']);
const PARTIAL_RAW_TOKENS = new Set(['SEBAGIAN', 'PARTIAL', 'DP', 'CICIL']);

export function isGratisStatusLabel(label?: string | null): boolean {
  const s = String(label || '').trim().toLowerCase();
  if (!s) return false;
  return (
    s.includes('gratis') ||
    s.includes('sampel') ||
    s.includes('sample') ||
    s === 'free' ||
    s.startsWith('free ')
  );
}

/**
 * Single Source of Truth for normalizing payment statuses across the entire FARMO HUB app.
 * Strictly prevents paid transactions (totalAmount > 0) from ever being labeled "GRATIS".
 */
export function normalizePaymentStatus(
  input: NormalizePaymentStatusInput
): NormalizedPaymentStatus {
  const hasExplicitTotal = input.totalAmount !== undefined && input.totalAmount !== null;
  const total = Number(input.totalAmount ?? 0);
  const paid = Number(input.paidAmount ?? 0);
  const remaining =
    input.remainingAmount !== undefined && input.remainingAmount !== null
      ? Number(input.remainingAmount)
      : hasExplicitTotal
        ? Math.max(0, total - paid)
        : Number.NaN;

  const invRaw = String(input.invoiceStatus || '').trim().toUpperCase();
  const primaryRaw = String(
    input.status ?? input.rawStatus ?? input.paymentStatus ?? ''
  )
    .trim()
    .toUpperCase();
  const raw = invRaw === 'LUNAS' ? 'LUNAS' : primaryRaw;

  // Only allow "GRATIS" when total tagihan is explicitly 0 and not a paid transaction
  if (hasExplicitTotal && total === 0) {
    return 'GRATIS';
  }

  if (
    (hasExplicitTotal && (remaining <= 0 || paid >= total)) ||
    SETTLED_RAW_TOKENS.has(raw) ||
    (raw.includes('LUNAS') && !raw.includes('BELUM'))
  ) {
    return 'LUNAS';
  }

  if (
    paid > 0 ||
    PARTIAL_RAW_TOKENS.has(raw) ||
    raw.includes('SEBAGIAN') ||
    raw.includes('DP') ||
    raw.includes('CICIL')
  ) {
    return 'SEBAGIAN';
  }

  if (!hasExplicitTotal && isGratisStatusLabel(raw)) {
    return 'GRATIS';
  }

  return 'BELUM_LUNAS';
}

export const PAYMENT_STATUS_META: Record<
  NormalizedPaymentStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  LUNAS: {
    label: 'Lunas',
    badgeClass:
      'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
    dotClass: 'bg-emerald-500',
  },
  SEBAGIAN: {
    label: 'Sebagian (DP)',
    badgeClass:
      'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
    dotClass: 'bg-amber-500',
  },
  BELUM_LUNAS: {
    label: 'Piutang',
    badgeClass:
      'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60',
    dotClass: 'bg-rose-500',
  },
  GRATIS: {
    label: 'Gratis',
    badgeClass:
      'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    dotClass: 'bg-slate-400',
  },
};

export function getPaymentStatusMeta(input: NormalizePaymentStatusInput) {
  const code = normalizePaymentStatus(input);
  return {
    code,
    ...PAYMENT_STATUS_META[code],
  };
}

/**
 * Safely locates the "Lunas" (Settled) paymentStatus MasterItem without ever
 * accidentally selecting a "Gratis / Sampel" status item.
 */
export function findSettledPaymentStatusMaster(
  paymentStatuses: MasterItem[]
): MasterItem | undefined {
  const candidates = paymentStatuses.filter(
    (s) => s.kind === 'paymentStatus' && !isGratisStatusLabel(s.name) && !isGratisStatusLabel(s.code)
  );

  // 1. Exact/explicit "Lunas" (excluding "Belum Lunas")
  const explicitLunas = candidates.find((s) => {
    const n = s.name.trim().toLowerCase();
    return n.includes('lunas') && !n.includes('belum');
  });
  if (explicitLunas) return explicitLunas;

  // 2. Explicit stateGroup = settled/paid/lunas
  const byMeta = candidates.find((s) => {
    const grp = String(s.meta?.stateGroup || '').trim().toLowerCase();
    return grp === 'settled' || grp === 'lunas' || grp === 'paid';
  });
  if (byMeta) return byMeta;

  // 3. Explicit English/Indonesian settled tokens
  return candidates.find((s) => SETTLED_RAW_TOKENS.has(s.name.trim().toUpperCase()));
}
