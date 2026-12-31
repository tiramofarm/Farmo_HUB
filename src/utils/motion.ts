export const EASE_IOS: [number, number, number, number] = [0.32, 0.72, 0, 1];

export const SPRING_TACTILE = {
  type: 'spring' as const,
  stiffness: 450,
  damping: 28,
};

export const SPRING_GENTLE = {
  type: 'spring' as const,
  stiffness: 380,
  damping: 30,
};

export const DURATION_UI = 0.25;

export const TRANSITION_UI = {
  duration: DURATION_UI,
  ease: EASE_IOS,
};

export const STAGGER_CONTAINER = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
    },
  },
};

export const STAGGER_ITEM = {
  hidden: { opacity: 0, y: 6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.22,
      ease: EASE_IOS,
    },
  },
};
