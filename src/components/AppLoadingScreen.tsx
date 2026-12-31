import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

export interface AppLoadingScreenProps {
  /** Controls visibility of the fullscreen overlay (animated via AnimatePresence). Defaults to true. */
  visible?: boolean;
  /** Display mode: 'fullscreen' (macOS minimalist floating card) or 'inline' (compact dots for buttons/tables). */
  variant?: 'fullscreen' | 'inline';
  /** Dot size preset when variant="inline": 'sm' (8px), 'md' (10px), or 'lg' (12px). Defaults to 'sm'. */
  inlineSize?: 'sm' | 'md' | 'lg';
  /** Optional subtle micro-label below the dots (default empty for pure minimalist aesthetic). */
  label?: string;
  /** Optional additional className applied to the root element. */
  className?: string;
}

const BOUNCE_EASE: [number, number, number, number] = [0.45, 0, 0.55, 1];
const BOUNCE_DURATION = 0.9;
const STAGGER_DELAY = 0.15;

/**
 * FARMO HUB Forest Green Gradient Palette (Left -> Center -> Right)
 */
const DOTS_SPEC = [
  {
    id: 'dot-forest-deep',
    colorClass: 'bg-[#0B3D2C] dark:ring-1 dark:ring-emerald-300/20',
  },
  {
    id: 'dot-emerald-vibrant',
    colorClass: 'bg-[#16A34A]',
  },
  {
    id: 'dot-forest-medium',
    colorClass: 'bg-[#15803D]',
  },
] as const;

const INLINE_SIZE_MAP = {
  sm: {
    dotClass: 'w-2 h-2',
    gapClass: 'gap-1.5',
    bounceY: -5,
    padTopClass: 'pt-1.5',
  },
  md: {
    dotClass: 'w-2.5 h-2.5',
    gapClass: 'gap-2',
    bounceY: -7,
    padTopClass: 'pt-2',
  },
  lg: {
    dotClass: 'w-3 h-3',
    gapClass: 'gap-2.5',
    bounceY: -8,
    padTopClass: 'pt-2',
  },
} as const;

export interface SmoothLoadingOptions {
  /** Minimum display duration in ms once shown to prevent rapid cache-hit flicker. Defaults to 300ms. */
  minDisplayMs?: number;
  /** Safety timeout in ms so slow/broken connections never trap the user on the overlay. Defaults to 10000ms. */
  maxTimeoutMs?: number;
}

/**
 * Smoothly manages fullscreen loading overlay visibility with:
 * - Minimum display time (~300ms) to avoid 1-frame flicker when local cache resolves immediately
 * - Hard fallback timeout so users are never trapped if network/Firebase stalls
 */
export function useSmoothLoadingOverlay(
  isRawLoading: boolean,
  options?: SmoothLoadingOptions
): boolean {
  const minDisplayMs = options?.minDisplayMs ?? 300;
  const maxTimeoutMs = options?.maxTimeoutMs ?? 10000;

  const [visible, setVisible] = useState<boolean>(isRawLoading);
  const shownAtRef = useRef<number>(isRawLoading ? Date.now() : 0);
  const timedOutCycleRef = useRef<boolean>(false);

  useEffect(() => {
    if (isRawLoading) {
      if (timedOutCycleRef.current) {
        return;
      }
      if (!visible) {
        shownAtRef.current = Date.now();
        setVisible(true);
      }
      const safetyTimer = window.setTimeout(() => {
        timedOutCycleRef.current = true;
        setVisible(false);
      }, maxTimeoutMs);
      return () => window.clearTimeout(safetyTimer);
    }

    // Raw loading completed: reset timeout latch for future loading cycles
    timedOutCycleRef.current = false;

    if (!visible) return;

    const elapsed = Date.now() - shownAtRef.current;
    const remaining = Math.max(0, minDisplayMs - elapsed);
    if (remaining === 0) {
      setVisible(false);
      return;
    }

    const hideTimer = window.setTimeout(() => {
      setVisible(false);
    }, remaining);
    return () => window.clearTimeout(hideTimer);
  }, [isRawLoading, visible, minDisplayMs, maxTimeoutMs]);

  return visible;
}

export function AppLoadingScreen({
  visible = true,
  variant = 'fullscreen',
  inlineSize = 'sm',
  label,
  className = '',
}: AppLoadingScreenProps) {
  const prefersReducedMotion = useReducedMotion();

  if (variant === 'inline') {
    if (!visible) return null;
    const preset = INLINE_SIZE_MAP[inlineSize];
    return (
      <span
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`inline-flex items-center justify-center gap-2 select-none ${className}`}
      >
        <span className={`inline-flex items-end ${preset.gapClass} ${preset.padTopClass}`}>
          {DOTS_SPEC.map((dot, index) => (
            <motion.span
              key={dot.id}
              aria-hidden="true"
              className={`block rounded-full will-change-transform ${preset.dotClass} ${dot.colorClass}`}
              animate={
                prefersReducedMotion
                  ? { opacity: [0.45, 1, 0.45] }
                  : {
                      y: [0, preset.bounceY, 0],
                      scale: [1, 1.05, 0.96, 1],
                    }
              }
              transition={{
                duration: BOUNCE_DURATION,
                repeat: Infinity,
                ease: BOUNCE_EASE,
                delay: index * STAGGER_DELAY,
              }}
            />
          ))}
        </span>
        {label ? (
          <span className="text-xs font-medium text-slate-400 dark:text-[#7E9A8A]">{label}</span>
        ) : (
          <span className="sr-only">Memuat...</span>
        )}
      </span>
    );
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="farmo-app-loading-overlay"
          role="status"
          aria-live="polite"
          aria-busy="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25, ease: BOUNCE_EASE }}
          className={`fixed inset-0 z-[9999] flex items-center justify-center p-6 bg-[#F7F9F8] dark:bg-[#07110B] select-none ${className}`}
        >
          <span className="sr-only">{label || 'Menyiapkan FARMO HUB...'}</span>

          {/* Floating macOS Minimalist Card: 280x168px (5:3 grid-8px geometry), rounded 24px */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.25, ease: BOUNCE_EASE }}
            className="w-[280px] max-w-[calc(100vw-3rem)] h-[168px] rounded-[24px] bg-white dark:bg-[#0F1F17] border border-[#E6ECE9]/80 dark:border-white/10 shadow-[0_20px_50px_rgba(11,61,44,0.08)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.45)] flex flex-col items-center justify-center"
          >
            {/* 3 Bouncing Dots (d=20px, gap=16px [0.8*d], bounceY=-16px) + Synchronized Ground Shadows */}
            <div className="flex items-end justify-center gap-4 pt-4">
              {DOTS_SPEC.map((dot, index) => {
                const staggerTransition = {
                  duration: BOUNCE_DURATION,
                  repeat: Infinity,
                  ease: BOUNCE_EASE,
                  delay: index * STAGGER_DELAY,
                };

                return (
                  <div key={dot.id} className="flex flex-col items-center">
                    <motion.span
                      aria-hidden="true"
                      className={`block w-5 h-5 rounded-full will-change-transform ${dot.colorClass}`}
                      animate={
                        prefersReducedMotion
                          ? { opacity: [0.5, 1, 0.5] }
                          : {
                              y: [0, -16, 0],
                              scale: [1, 1.05, 0.96, 1],
                            }
                      }
                      transition={staggerTransition}
                    />
                    <motion.span
                      aria-hidden="true"
                      className="mt-3 block w-5 h-[5px] rounded-full bg-[#0B3D2C]/15 dark:bg-black/45 blur-[2px] will-change-transform"
                      animate={
                        prefersReducedMotion
                          ? { opacity: [0.25, 0.45, 0.25] }
                          : {
                              scaleX: [1, 0.65, 1],
                              opacity: [0.45, 0.18, 0.45],
                            }
                      }
                      transition={staggerTransition}
                    />
                  </div>
                );
              })}
            </div>

            {label && (
              <p className="mt-4 px-5 text-center text-xs font-medium text-slate-400 dark:text-[#7E9A8A] truncate max-w-full">
                {label}
              </p>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
