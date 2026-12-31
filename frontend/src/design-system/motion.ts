import { useEffect, useState } from 'react';

import { useSplitViewStore } from '@/stores/useSplitViewStore';

export const MOTION_BUDGET_MS = 420;

export const MOTION_SPRINGS = {
  'm3-expressive': {
    stiffness: 400,
    damping: 28,
    mass: 0.9,
  },
  'liquid-glass': {
    stiffness: 320,
    damping: 32,
    mass: 1.0,
  },
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Returns `true` while the Split View divider is being dragged or within 120ms
 * of a window resize event so charts suppress transitions and avoid blur/jank
 * at 125%/150% Windows DPI scaling.
 */
export function useResizeSuppression(): boolean {
  const splitResizing = useSplitViewStore((s) => s.isResizing);
  const [windowResizing, setWindowResizing] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let timer: number | null = null;
    const onResize = () => {
      setWindowResizing(true);
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        setWindowResizing(false);
      }, 120);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  return splitResizing || windowResizing;
}
