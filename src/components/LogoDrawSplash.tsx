import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { EASE_IOS } from '../utils/motion';
import { BrandLogo } from './BrandLogo';

interface LogoDrawSplashProps {
  visible: boolean;
  statusText?: string;
}

export function LogoDrawSplash({
  visible,
  statusText = 'Menyiapkan workspace kumbung Anda...',
}: LogoDrawSplashProps) {
  const [revealFill, setRevealFill] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const t = window.setTimeout(() => setRevealFill(true), 1100);
    return () => window.clearTimeout(t);
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="farmohub-logo-draw-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.02 }}
          transition={{ duration: 0.45, ease: EASE_IOS }}
          className="fixed inset-0 z-[100] bg-[#07110B] text-white flex flex-col items-center justify-center p-6 overflow-hidden select-none"
        >
          {/* Ambient soft radial glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -left-24 w-[420px] h-[420px] rounded-full bg-[#0B5D2A]/35 blur-[100px] liquid-blob-a"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 -right-24 w-[380px] h-[380px] rounded-full bg-[#D98A36]/20 blur-[100px] liquid-blob-b"
          />

          <div className="relative z-10 flex flex-col items-center max-w-sm w-full">
            {/* Layered Stage: Stroke-Draw SVG (0s - 1.2s) -> Cross-Fade Official /logo.png (1.1s - 1.6s) */}
            <div className="relative w-44 h-44 flex items-center justify-center">
              {/* Stage 1: Inline SVG Logo Draw */}
              <motion.svg
                viewBox="0 0 220 200"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                animate={{ opacity: revealFill ? 0.08 : 1, scale: revealFill ? 0.96 : 1 }}
                transition={{ duration: 0.5, ease: EASE_IOS }}
                className="w-44 h-44"
                aria-hidden="true"
              >
                {/* Outer Amber -> Green Circular Arc */}
                <motion.path
                  d="M 48 112 A 62 62 0 0 1 116 32"
                  stroke="#D98A36"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  initial={{ pathLength: 0, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 1.15, ease: EASE_IOS }}
                />
                <motion.path
                  d="M 116 32 A 62 62 0 0 1 168 110"
                  stroke="#15803D"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  initial={{ pathLength: 0, opacity: 0.4 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 1.15, delay: 0.1, ease: EASE_IOS }}
                />

                {/* Hero Oyster Mushroom Cap & Stem */}
                <motion.path
                  d="M 60 88 C 60 56, 102 44, 134 52 C 154 57, 158 78, 140 87 C 122 95, 76 98, 60 88 Z"
                  stroke="#D98A36"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 1.2, ease: EASE_IOS }}
                />
                <motion.path
                  d="M 96 92 C 98 112, 98 128, 92 146 M 120 90 C 118 112, 120 128, 126 144"
                  stroke="#D98A36"
                  strokeWidth="3"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 1.0, delay: 0.2, ease: EASE_IOS }}
                />

                {/* Left & Right Secondary Mushroom Caps */}
                <motion.path
                  d="M 56 122 C 56 104, 82 100, 95 112 C 102 119, 92 128, 76 129 C 64 130, 56 127, 56 122 Z"
                  stroke="#D98A36"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 1.05, delay: 0.18, ease: EASE_IOS }}
                />
                <motion.path
                  d="M 122 108 C 124 92, 156 90, 166 104 C 172 114, 158 122, 142 121 C 130 120, 121 115, 122 108 Z"
                  stroke="#D98A36"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 1.05, delay: 0.22, ease: EASE_IOS }}
                />

                {/* Sweeping Botanical Leaves */}
                <motion.path
                  d="M 28 74 C 46 86, 56 114, 62 146 C 40 132, 26 106, 28 74 Z"
                  stroke="#15803D"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 1.15, delay: 0.15, ease: EASE_IOS }}
                />
                <motion.path
                  d="M 22 134 C 58 134, 86 164, 134 156 C 158 152, 180 136, 198 138 C 166 160, 132 174, 86 170 C 56 167, 36 152, 22 134 Z"
                  stroke="#15803D"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 1.2, delay: 0.12, ease: EASE_IOS }}
                />

                {/* Agri-Tech Circuit Traces + Circular Nodes (Top Right) */}
                <motion.path
                  d="M 158 64 L 172 50 L 172 40"
                  stroke="#15803D"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.9, delay: 0.3, ease: EASE_IOS }}
                />
                <motion.path
                  d="M 164 78 L 182 60 L 194 60"
                  stroke="#15803D"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.9, delay: 0.38, ease: EASE_IOS }}
                />
                <motion.path
                  d="M 168 90 L 186 76 L 198 76"
                  stroke="#D98A36"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.9, delay: 0.45, ease: EASE_IOS }}
                />
                <motion.circle
                  cx="172"
                  cy="36"
                  r="4"
                  stroke="#15803D"
                  strokeWidth="2.4"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.3, delay: 0.95 }}
                />
                <motion.circle
                  cx="198"
                  cy="60"
                  r="4"
                  stroke="#15803D"
                  strokeWidth="2.4"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.3, delay: 1.02 }}
                />
                <motion.circle
                  cx="202"
                  cy="76"
                  r="4"
                  stroke="#D98A36"
                  strokeWidth="2.4"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ duration: 0.3, delay: 1.08 }}
                />
              </motion.svg>

              {/* Stage 2: Smooth Cross-Fade to Official FARMO HUB Logo */}
              <motion.div
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{
                  opacity: revealFill ? 1 : 0,
                  scale: revealFill ? 1 : 0.92,
                }}
                transition={{ duration: 0.55, ease: EASE_IOS }}
                className="absolute inset-0 flex items-center justify-center"
              >
                <div className="bg-white rounded-3xl p-4 shadow-[0_20px_60px_rgba(11,93,42,0.45)] border border-white/80">
                  <BrandLogo size="xl" framed={false} />
                </div>
              </motion.div>
            </div>

            {/* Wordmark & Tagline */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.45, ease: EASE_IOS }}
              className="text-center mt-6"
            >
              <div className="text-2xl font-extrabold tracking-tight text-white">
                FARMO <span className="text-[#D98A36]">HUB</span>
              </div>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: revealFill ? 1 : 0.65 }}
                transition={{ duration: 0.45 }}
                className="text-xs font-medium text-[#D98A36] tracking-wide mt-1"
              >
                Manage Smarter. Grow Better.
              </motion.div>
            </motion.div>

            {/* Subtle progress bar indicator */}
            <div className="mt-7 w-44 h-1 rounded-full bg-white/10 overflow-hidden">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '0%' }}
                transition={{ duration: 1.7, ease: EASE_IOS }}
                className="h-full w-full rounded-full bg-gradient-to-r from-[#15803D] via-[#22C55E] to-[#D98A36]"
              />
            </div>

            <div className="mt-3 text-[11px] text-white/55">{statusText}</div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
