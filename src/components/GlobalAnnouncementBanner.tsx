import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, Info, Sparkles, X } from 'lucide-react';
import type { SystemAnnouncement } from '../types';
import { formatDateID } from '../utils/format';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

const DISMISS_STORAGE_PREFIX = 'farmohub_dismissed_sys_ann_';

interface GlobalAnnouncementBannerProps {
  announcement: SystemAnnouncement | null;
}

export function GlobalAnnouncementBanner({ announcement }: GlobalAnnouncementBannerProps) {
  const [dismissedId, setDismissedId] = useState<string | null>(null);

  useEffect(() => {
    if (!announcement) {
      setDismissedId(null);
      return;
    }
    try {
      const stored = localStorage.getItem(`${DISMISS_STORAGE_PREFIX}${announcement.id}`);
      setDismissedId(stored === '1' ? announcement.id : null);
    } catch {
      setDismissedId(null);
    }
  }, [announcement?.id]);

  const handleDismiss = () => {
    if (!announcement) return;
    setDismissedId(announcement.id);
    try {
      localStorage.setItem(`${DISMISS_STORAGE_PREFIX}${announcement.id}`, '1');
    } catch {
      // ignore storage failure
    }
  };

  const visible = Boolean(announcement && announcement.isActive && dismissedId !== announcement.id);

  const toneStyles =
    announcement?.type === 'warning'
      ? {
          wrap: 'bg-[#FEF6EC] dark:bg-[#23190B] border-[#F0C88F] dark:border-[#5E3E14]',
          iconWrap: 'bg-[#D98A36]/15 text-[#B76E1C] dark:text-[#F5B971]',
          tag: 'text-[#A86217] dark:text-[#F5B971]',
          label: 'Peringatan Platform',
          Icon: AlertTriangle,
        }
      : announcement?.type === 'tips'
        ? {
            wrap: 'bg-[#EFF8F2] dark:bg-[#0C2116] border-[#BFE2CC] dark:border-[#1E4730]',
            iconWrap: 'bg-[#0B5D2A]/12 text-[#0B5D2A] dark:text-[#6EE7B7]',
            tag: 'text-[#0B5D2A] dark:text-[#6EE7B7]',
            label: 'Tips Budidaya',
            Icon: Sparkles,
          }
        : {
            wrap: 'bg-[#F0F6FC] dark:bg-[#0C1B29] border-[#C5DCF2] dark:border-[#1E3B56]',
            iconWrap: 'bg-sky-600/12 text-sky-700 dark:text-sky-300',
            tag: 'text-sky-700 dark:text-sky-300',
            label: 'Pengumuman FARMO HUB',
            Icon: Info,
          };

  const Icon = toneStyles.Icon;

  return (
    <AnimatePresence initial={false}>
      {visible && announcement && (
        <motion.div
          key={announcement.id}
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.22, ease: EASE_IOS }}
          role="status"
          className={`rounded-2xl border px-4 py-3 flex items-start gap-3 ${toneStyles.wrap}`}
        >
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${toneStyles.iconWrap}`}
          >
            <Icon className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
              <span className={`font-bold uppercase tracking-wider ${toneStyles.tag}`}>
                {toneStyles.label}
              </span>
              <span className="text-[#9AAFA3] dark:text-[#4F6B5C]">·</span>
              <span className="text-[#627569] dark:text-[#96B09F] tabular-nums">
                {formatDateID(announcement.createdAt.slice(0, 10))}
              </span>
            </div>
            <div className="text-sm font-bold text-[#111C15] dark:text-white mt-0.5">
              {announcement.title}
            </div>
            <p className="text-xs text-[#3C5043] dark:text-[#C5D8CC] leading-relaxed mt-0.5">
              {announcement.message}
            </p>
          </div>
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={handleDismiss}
            aria-label="Tutup pengumuman"
            title="Tutup pengumuman"
            className="p-1.5 rounded-lg text-[#627569] dark:text-[#96B09F] hover:text-[#111C15] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </motion.button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
