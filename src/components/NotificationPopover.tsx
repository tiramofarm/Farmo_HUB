import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Bell, CheckCircle2, Thermometer, Wallet } from 'lucide-react';
import type { ActivePage, Role, WorkspaceData } from '../types';
import { computeWorkerWageSummaries, evaluateClimateLog } from '../utils/accounting';
import { formatDateID, formatIDR } from '../utils/format';
import { EASE_IOS, SPRING_TACTILE, STAGGER_CONTAINER, STAGGER_ITEM } from '../utils/motion';

interface AlertItem {
  id: string;
  title: string;
  detail: string;
  severity: 'amber' | 'red';
  targetPage: ActivePage;
  kind: 'climate' | 'finance';
}

interface NotificationPopoverProps {
  data: WorkspaceData;
  role: Role;
  onNavigate: (page: ActivePage) => void;
}

export function NotificationPopover({ data, role, onNavigate }: NotificationPopoverProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const alerts = useMemo<AlertItem[]>(() => {
    const list: AlertItem[] = [];

    // 1. Climate alerts outside threshold
    const recentClimate = [...data.climateLogs]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6);
    for (const c of recentClimate) {
      const ev = evaluateClimateLog(c, data.settings);
      if (ev.isWarning) {
        list.push({
          id: `clm-${c.id}`,
          title: `Iklim Kumbung: ${ev.status}`,
          detail: `${formatDateID(c.date)} · ${ev.avgTemp.toFixed(1)}°C / ${ev.avgRh.toFixed(0)}% RH`,
          severity: 'amber',
          targetPage: 'iklim',
          kind: 'climate',
        });
      }
    }

    // 2. Unpaid receivables / payables (hidden from pengelola except PJL/OPX)
    if (role !== 'pengelola') {
      const unpaid = data.transactions.filter((t) => {
        const paid = t.paymentStatus === 'Lunas' ? t.total : t.paidAmount;
        return t.total - paid > 0;
      });
      unpaid.slice(0, 3).forEach((t) => {
        const rem = t.total - (t.paymentStatus === 'Lunas' ? t.total : t.paidAmount);
        list.push({
          id: `unpaid-${t.id}`,
          title: `${t.txCode === 'PJL' ? 'Piutang Tempo' : 'Tagihan Belum Lunas'}: ${t.counterparty}`,
          detail: `Sisa ${formatIDR(rem)} · ${formatDateID(t.date)}`,
          severity: t.txCode === 'UTG' ? 'red' : 'amber',
          targetPage: t.txCode === 'PJL' ? 'penjualan' : 'akuntansi',
          kind: 'finance',
        });
      });
    }

    // 3. Unpaid worker wages (management & pengelola)
    if (role !== 'investor') {
      const wages = computeWorkerWageSummaries(
        data.attendanceLogs,
        data.transactions,
        data.masterItems
      );
      wages
        .filter((w) => w.remaining > 0)
        .slice(0, 2)
        .forEach((w) => {
          list.push({
            id: `wage-${w.workerId}`,
            title: `Sisa Upah ${w.workerName}`,
            detail: `Belum dibayar ${formatIDR(w.remaining)} (${w.status})`,
            severity: 'amber',
            targetPage: 'absen',
            kind: 'finance',
          });
        });
    }

    return list;
  }, [data, role]);

  return (
    <div ref={ref} className="relative">
      <motion.button
        type="button"
        whileTap={{ scale: 0.96 }}
        transition={SPRING_TACTILE}
        onClick={() => setOpen((o) => !o)}
        aria-label="Peringatan kumbung & pengingat"
        className="relative p-2 rounded-xl text-[#3C5043] hover:bg-[#F2F6F4] hover:text-[#111C15] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0B5D2A]/30"
      >
        <Bell className="w-4 h-4" />
        {alerts.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#D98A36] text-white text-[10px] font-mono font-bold flex items-center justify-center">
            {alerts.length}
          </span>
        )}
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, scale: 0.92, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: -4 }}
            transition={{ duration: 0.25, ease: EASE_IOS }}
            className="origin-top-right absolute right-0 mt-2 w-80 sm:w-96 bg-white/95 backdrop-blur-xl border border-[#E2E8E5] rounded-2xl shadow-[0_18px_44px_rgba(7,17,11,0.14)] overflow-hidden z-50"
          >
            <div className="px-4 py-3 border-b border-[#E2E8E5] flex items-center justify-between">
              <div className="text-xs font-bold text-[#111C15]">Peringatan & Pengingat Kumbung</div>
              <span className="text-[11px] font-mono text-[#627569]">{alerts.length} item</span>
            </div>

            <div className="max-h-80 overflow-y-auto overscroll-contain p-2">
              {alerts.length === 0 ? (
                <div className="py-8 px-4 text-center">
                  <CheckCircle2 className="w-6 h-6 text-[#0B5D2A] mx-auto mb-2" />
                  <div className="text-xs font-semibold text-[#111C15]">Semua Kondisi Ideal</div>
                  <p className="text-[11px] text-[#627569] mt-0.5">
                    Tidak ada peringatan suhu/RH atau tagihan tertunda.
                  </p>
                </div>
              ) : (
                <motion.div
                  variants={STAGGER_CONTAINER}
                  initial="hidden"
                  animate="visible"
                  className="space-y-1"
                >
                  {alerts.map((a) => (
                    <motion.button
                      key={a.id}
                      variants={STAGGER_ITEM}
                      type="button"
                      onClick={() => {
                        onNavigate(a.targetPage);
                        setOpen(false);
                      }}
                      className="w-full flex items-start gap-3 p-3 rounded-xl hover:bg-[#F6F8F7] text-left transition-colors"
                    >
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                          a.severity === 'red'
                            ? 'bg-red-50 text-red-600'
                            : 'bg-[#D98A36]/15 text-[#A86217]'
                        }`}
                      >
                        {a.kind === 'climate' ? (
                          <Thermometer className="w-4 h-4" />
                        ) : a.severity === 'red' ? (
                          <AlertTriangle className="w-4 h-4" />
                        ) : (
                          <Wallet className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#111C15] truncate">{a.title}</div>
                        <div className="text-[11px] text-[#627569] font-mono tabular-nums mt-0.5 truncate">
                          {a.detail}
                        </div>
                      </div>
                    </motion.button>
                  ))}
                </motion.div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
