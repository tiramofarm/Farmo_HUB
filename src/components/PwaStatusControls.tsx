import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { SPRING_TACTILE } from '../utils/motion';
import { Modal } from './Modal';
import { notify } from './ToastHost';

export function PwaStatusControls() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
    } else if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      notify.success('Koneksi internet kembali pulih — data lokal sedang disinkronkan ke cloud.');
    }
  }, [isOnline]);

  return (
    <>
      {/* Connection Status Indicator: subtle green dot when online, amber pill when offline */}
      {isOnline ? (
        <span
          title="Terhubung online · Cache offline aktif"
          aria-label="Status koneksi online"
          className="hidden sm:inline-flex items-center justify-center w-2 h-2 rounded-full bg-emerald-500/90 ring-4 ring-emerald-500/15 shrink-0"
        />
      ) : (
        <span
          role="status"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-300/80 dark:border-amber-700/60 text-[11px] font-semibold text-amber-800 dark:text-amber-300 whitespace-nowrap shrink-0"
        >
          <WifiOff className="w-3 h-3 shrink-0 animate-pulse" />
          <span className="hidden md:inline">
            Mode Offline — Data akan disinkronkan saat online
          </span>
          <span className="md:hidden">Offline</span>
        </span>
      )}

      {/* Install Aplikasi button (only shown when installable or iOS Safari and not yet installed) */}
      {!isInstalled && isInstallable && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          transition={SPRING_TACTILE}
          onClick={async () => {
            const ok = await install();
            if (ok) notify.success('FamoHUB berhasil dipasang ke perangkat Anda.');
          }}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-[#0B5D2A]/25 dark:hover:bg-[#0B5D2A]/40 border border-emerald-200/80 dark:border-[#1E3A2A] text-[11px] font-semibold text-[#0B5D2A] dark:text-[#86EFAC] transition-colors whitespace-nowrap shrink-0"
          title="Install Aplikasi FamoHUB untuk akses cepat & mode offline kumbung"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden xl:inline">Install Aplikasi</span>
        </motion.button>
      )}

      {!isInstalled && !isInstallable && isIOS && (
        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          transition={SPRING_TACTILE}
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0B1711] border border-[#E2E8E5] dark:border-[#1E3328] text-[11px] font-semibold text-[#365246] dark:text-[#B8CEC0] whitespace-nowrap shrink-0"
          title="Cara pasang FamoHUB di iPhone / iPad"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#0B5D2A]" />
          <span className="hidden sm:inline">Install iOS</span>
        </motion.button>
      )}

      <Modal
        open={showIOSGuide}
        onClose={() => setShowIOSGuide(false)}
        title="Install FamoHUB di iPhone / iPad"
        subtitle="Akses seperti aplikasi native & siap pakai di kumbung"
        maxWidth="md"
      >
        <div className="space-y-3 text-xs text-[#3C5043] dark:text-[#C5D8CC] leading-relaxed">
          <p>
            1. Tekan tombol <strong>Bagikan (Share)</strong> di bilah bawah Safari.
          </p>
          <p>
            2. Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
          </p>
          <p>
            3. Tekan <strong>Tambah (Add)</strong> — ikon <strong>FamoHUB</strong> siap digunakan secara instan.
          </p>
          <div className="pt-2 flex justify-end">
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="px-4 py-2 rounded-xl bg-[#0B5D2A] text-white font-semibold text-xs"
            >
              Mengerti
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
}
