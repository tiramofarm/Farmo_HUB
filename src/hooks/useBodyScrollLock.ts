import { useEffect } from 'react';

let activeLockCount = 0;
let savedBodyOverflow = '';
let savedBodyPaddingRight = '';
let hadOverflowHiddenClass = false;

/**
 * Reference-counted body scroll lock with scrollbar-width compensation
 * so opening Modals, Drawers, Bottom Sheets, or Mobile Sidebars prevents
 * background scrolling without horizontal layout shift.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    if (activeLockCount === 0) {
      const body = document.body;
      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

      savedBodyOverflow = body.style.overflow;
      savedBodyPaddingRight = body.style.paddingRight;
      hadOverflowHiddenClass = body.classList.contains('overflow-hidden');

      body.classList.add('overflow-hidden');
      body.style.overflow = 'hidden';

      if (scrollbarWidth > 0) {
        const computedPadding = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
        body.style.paddingRight = `${computedPadding + scrollbarWidth}px`;
      }
    }

    activeLockCount += 1;

    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1);
      if (activeLockCount === 0) {
        const body = document.body;
        if (!hadOverflowHiddenClass) {
          body.classList.remove('overflow-hidden');
        }
        body.style.overflow = savedBodyOverflow;
        body.style.paddingRight = savedBodyPaddingRight;
      }
    };
  }, [locked]);
}
