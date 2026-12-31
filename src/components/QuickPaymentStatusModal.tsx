import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  ReceiptText,
  Wallet,
} from 'lucide-react';
import type { MasterItem, Transaction } from '../types';
import type { AccountingPaymentStatus } from '../services/accountingStatusService';
import { Modal } from './Modal';
import { RippleButton } from './RippleButton';
import { DriveAttachmentField } from './DriveAttachmentField';
import { formatDateID, formatIDR } from '../utils/format';
import { getPaymentStatusMeta } from '../utils/paymentStatusHelper';
import {
  parseLocalizedDecimal,
  preserveNumericPrecision,
} from '../utils/numberFormatHelper';
import { useDataSync } from '../context/DataSyncContext';
import { notify } from './ToastHost';

export interface QuickPaymentStatusSubmitPayload {
  transaction: Transaction;
  targetStatus: AccountingPaymentStatus;
  paidAmount: number;
  paymentMethod: string;
  paymentMethodId?: string;
  paidAt: string;
  notes: string;
  attachmentUrl?: string;
  reason?: string;
}

interface QuickPaymentStatusModalProps {
  transaction: Transaction | null;
  open: boolean;
  paymentMethods: MasterItem[];
  driveFolderUrl?: string;
  onClose: () => void;
  onSubmit: (payload: QuickPaymentStatusSubmitPayload) => Promise<void>;
}

const STATUS_CHOICES: Array<{
  value: AccountingPaymentStatus;
  label: string;
  hint: string;
  activeClass: string;
  icon: typeof CheckCircle2;
}> = [
  {
    value: 'LUNAS',
    label: 'Lunas',
    hint: 'Terbayar penuh 100%',
    activeClass:
      'border-emerald-500 bg-emerald-50/90 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-600',
    icon: CheckCircle2,
  },
  {
    value: 'SEBAGIAN',
    label: 'Sebagian (DP)',
    hint: 'Cicilan / uang muka',
    activeClass:
      'border-amber-500 bg-amber-50/90 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-600',
    icon: Clock,
  },
  {
    value: 'BELUM_LUNAS',
    label: 'Belum Lunas',
    hint: 'Masih piutang / utang',
    activeClass:
      'border-rose-500 bg-rose-50/90 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-600',
    icon: AlertCircle,
  },
];

export function QuickPaymentStatusModal({
  transaction,
  open,
  paymentMethods,
  driveFolderUrl,
  onClose,
  onSubmit,
}: QuickPaymentStatusModalProps) {
  const { currencyPlaceholder } = useDataSync();
  const [targetStatus, setTargetStatus] = useState<AccountingPaymentStatus>('LUNAS');
  const [paidAmountStr, setPaidAmountStr] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('Transfer');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [paidAt, setPaidAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);

  const activeMethods = useMemo(
    () => paymentMethods.filter((m) => m.kind === 'paymentMethod' && m.active),
    [paymentMethods]
  );

  useEffect(() => {
    if (!open || !transaction) return;
    const currentMeta = getPaymentStatusMeta({
      status: transaction.status,
      paymentStatus: transaction.paymentStatus,
      invoiceStatus: transaction.invoiceStatus,
      totalAmount: transaction.total,
      paidAmount: transaction.paidAmount,
      remainingAmount: transaction.remainingAmount,
    });
    const initialStatus: AccountingPaymentStatus =
      currentMeta.code === 'LUNAS'
        ? 'LUNAS'
        : currentMeta.code === 'SEBAGIAN'
          ? 'SEBAGIAN'
          : 'LUNAS';
    setTargetStatus(initialStatus);
    const initialPaid =
      initialStatus === 'LUNAS'
        ? transaction.total
        : Math.max(0, Math.min(transaction.total, Number(transaction.paidAmount || 0)));
    setPaidAmountStr(String(initialPaid));
    setPaymentMethod(transaction.paymentMethod || 'Transfer');
    setPaymentMethodId(transaction.paymentMethodId || '');
    setPaidAt(
      transaction.paidAt && /^\d{4}-\d{2}-\d{2}/.test(transaction.paidAt)
        ? transaction.paidAt.slice(0, 10)
        : new Date().toISOString().slice(0, 10)
    );
    setNotes(transaction.notes || '');
    setAttachmentUrl(transaction.attachmentUrl || '');
    setIsUpdatingStatus(false);
  }, [open, transaction]);

  if (!transaction) return null;

  const totalAmount = Math.max(0, Number(transaction.total || 0));
  const parsedPaid =
    targetStatus === 'LUNAS'
      ? totalAmount
      : targetStatus === 'BELUM_LUNAS'
        ? 0
        : Math.min(
            totalAmount,
            Math.max(0, preserveNumericPrecision(parseLocalizedDecimal(paidAmountStr, 0), 3))
          );
  const remainingPreview = Math.max(0, totalAmount - parsedPaid);
  const currentMeta = getPaymentStatusMeta({
    status: transaction.status,
    paymentStatus: transaction.paymentStatus,
    invoiceStatus: transaction.invoiceStatus,
    totalAmount: transaction.total,
    paidAmount: transaction.paidAmount,
    remainingAmount: transaction.remainingAmount,
  });

  const handleSelectStatus = (next: AccountingPaymentStatus) => {
    setTargetStatus(next);
    if (next === 'LUNAS') {
      setPaidAmountStr(String(totalAmount));
    } else if (next === 'BELUM_LUNAS') {
      setPaidAmountStr('0');
    } else {
      const currentPaid = Number(transaction.paidAmount || 0);
      const suggested =
        currentPaid > 0 && currentPaid < totalAmount
          ? currentPaid
          : Math.round(totalAmount * 0.5);
      setPaidAmountStr(String(suggested));
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isUpdatingStatus) return;

    if (targetStatus === 'SEBAGIAN') {
      if (parsedPaid <= 0) {
        notify.error('Untuk status Sebagian (DP), nominal dibayar harus lebih besar dari Rp 0.');
        return;
      }
      if (totalAmount > 0 && parsedPaid >= totalAmount) {
        notify.info('Nominal sama dengan total tagihan — status otomatis disesuaikan ke LUNAS.');
      }
    }

    setIsUpdatingStatus(true);
    try {
      await onSubmit({
        transaction,
        targetStatus:
          targetStatus === 'SEBAGIAN' && totalAmount > 0 && parsedPaid >= totalAmount
            ? 'LUNAS'
            : targetStatus,
        paidAmount: parsedPaid,
        paymentMethod,
        paymentMethodId: paymentMethodId || undefined,
        paidAt,
        notes,
        attachmentUrl,
      });
      onClose();
    } catch {
      // Error toast already handled by caller
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isUpdatingStatus) onClose();
      }}
      title="Ubah Status Pembayaran"
      subtitle={`${transaction.txCode} · ${transaction.txNumber} · ${transaction.counterparty || transaction.description}`}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Summary Card */}
        <div className="rounded-xl bg-[#F6F8F7] dark:bg-[#13261C] border border-[#E2E8E5] dark:border-[#1E3328] p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[#54675B] dark:text-[#96B09F]">
              Tanggal {formatDateID(transaction.date)} · {transaction.category}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${currentMeta.badgeClass}`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${currentMeta.dotClass}`} />
              Saat ini: {currentMeta.label}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1">
            <div>
              <div className="text-[11px] text-[#54675B] dark:text-[#96B09F]">Total Nilai</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#111C15] dark:text-white">
                {formatIDR(totalAmount)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#54675B] dark:text-[#96B09F]">Akan Dibayar</div>
              <div className="text-sm font-bold font-mono tabular-nums text-[#0B5D2A] dark:text-[#86EFAC]">
                {formatIDR(parsedPaid)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#54675B] dark:text-[#96B09F]">Sisa Tagihan</div>
              <div
                className={`text-sm font-bold font-mono tabular-nums ${
                  remainingPreview > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {formatIDR(remainingPreview)}
              </div>
            </div>
          </div>
          {transaction.invoiceNumber && (
            <div className="flex items-center gap-2 pt-1.5 border-t border-[#E2E8E5] dark:border-[#1E3328] text-[11px] text-[#0B5D2A] dark:text-[#86EFAC]">
              <ReceiptText className="w-3.5 h-3.5 shrink-0" />
              <span>
                Terhubung dengan Invoice <strong className="font-mono">{transaction.invoiceNumber}</strong> — status Invoice &amp; Daftar Penjualan akan ikut disinkronkan secara atomik.
              </span>
            </div>
          )}
        </div>

        {/* Status Selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[#111C15] dark:text-[#E8F3EC]">
            Pilih Status Pembayaran Baru
          </label>
          <div className="grid grid-cols-3 gap-2">
            {STATUS_CHOICES.map((opt) => {
              const Icon = opt.icon;
              const selected = targetStatus === opt.value;
              return (
                <motion.button
                  key={opt.value}
                  type="button"
                  disabled={isUpdatingStatus}
                  whileTap={{ scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 28 }}
                  onClick={() => handleSelectStatus(opt.value)}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    selected
                      ? opt.activeClass
                      : 'border-[#E2E8E5] dark:border-[#1E3328] bg-white dark:bg-[#0F1F17] text-[#3E5245] dark:text-[#B3C8BA] hover:bg-[#F6F8F7] dark:hover:bg-[#162B20]'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{opt.label}</span>
                  </div>
                  <div className="text-[10px] opacity-80 mt-0.5 leading-tight">{opt.hint}</div>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* Nominal & Date */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-[#111C15] dark:text-[#E8F3EC] mb-1">
              Total Sudah Dibayar (Rp)
            </label>
            <input
              type="number"
              step="any"
              min="0"
              disabled={isUpdatingStatus || targetStatus !== 'SEBAGIAN'}
              value={paidAmountStr}
              onChange={(e) => setPaidAmountStr(e.target.value)}
              placeholder={currencyPlaceholder}
              className="w-full px-3 py-2 rounded-xl border border-[#DCE5DF] dark:border-[#243B2E] bg-white dark:bg-[#0C1A13] text-sm font-mono tabular-nums text-[#111C15] dark:text-white disabled:opacity-65 focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#111C15] dark:text-[#E8F3EC] mb-1">
              Tanggal Pembayaran
            </label>
            <input
              type="date"
              disabled={isUpdatingStatus}
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-[#DCE5DF] dark:border-[#243B2E] bg-white dark:bg-[#0C1A13] text-sm text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
            />
          </div>
        </div>

        {/* Payment Method */}
        <div>
          <label className="block text-xs font-semibold text-[#111C15] dark:text-[#E8F3EC] mb-1">
            Metode Pembayaran
          </label>
          <select
            disabled={isUpdatingStatus}
            value={paymentMethod}
            onChange={(e) => {
              const name = e.target.value;
              setPaymentMethod(name);
              const found = activeMethods.find((m) => m.name === name);
              setPaymentMethodId(found?.id || '');
            }}
            className="w-full px-3 py-2 rounded-xl border border-[#DCE5DF] dark:border-[#243B2E] bg-white dark:bg-[#0C1A13] text-sm text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
          >
            {activeMethods.length > 0 ? (
              activeMethods.map((m) => (
                <option key={m.id} value={m.name}>
                  {m.name}
                </option>
              ))
            ) : (
              <>
                <option value="Transfer">Transfer</option>
                <option value="Cash">Cash</option>
                <option value="QRIS">QRIS</option>
                <option value="Tempo">Tempo</option>
              </>
            )}
          </select>
        </div>

        {/* Notes */}
        <div>
          <label className="block text-xs font-semibold text-[#111C15] dark:text-[#E8F3EC] mb-1">
            Catatan Pembayaran (Opsional)
          </label>
          <input
            type="text"
            maxLength={400}
            disabled={isUpdatingStatus}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Contoh: Transfer BCA diterima, pelunasan tahap akhir"
            className="w-full px-3 py-2 rounded-xl border border-[#DCE5DF] dark:border-[#243B2E] bg-white dark:bg-[#0C1A13] text-sm text-[#111C15] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0B5D2A]/30"
          />
        </div>

        {/* Optional Google Drive Attachment */}
        <DriveAttachmentField
          value={attachmentUrl}
          onChange={setAttachmentUrl}
          driveFolderUrl={driveFolderUrl}
          label="Tautan Bukti Pembayaran Google Drive (Opsional)"
        />

        {/* Footer Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6ECE8] dark:border-[#1E3328]">
          <button
            type="button"
            disabled={isUpdatingStatus}
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-[#54675B] dark:text-[#96B09F] hover:bg-[#F2F6F4] dark:hover:bg-[#162B20] disabled:opacity-50"
          >
            Batal
          </button>
          <RippleButton
            type="submit"
            disabled={isUpdatingStatus}
            className="px-4 py-2 text-xs"
          >
            {isUpdatingStatus ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Menyimpan &amp; Sinkron...
              </>
            ) : (
              <>
                <Wallet className="w-3.5 h-3.5" />
                Simpan Status Pembayaran
              </>
            )}
          </RippleButton>
        </div>
      </form>
    </Modal>
  );
}
