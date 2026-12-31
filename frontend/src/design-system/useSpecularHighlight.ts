import { useCallback, useEffect, useRef } from 'react';

import { prefersReducedMotion } from './motion';

function canUseSpecular(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return false;
  }
  if (prefersReducedMotion()) return false;
  const ds = document.documentElement.getAttribute('data-design-system');
  if (ds !== 'liquid-glass') return false;
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia('(pointer: fine)').matches;
  }
  return true;
}

/**
 * Local mouse-tracking specular rim highlight for Liquid Glass.
 * Updates `--mx` and `--my` ONLY on the hovered element inside `requestAnimationFrame`
 * (never on `:root`), clears cleanly on pointer leave, and self-disables on touch
 * devices or `prefers-reduced-motion: reduce`.
 */
export function useSpecularHighlight<T extends HTMLElement>() {
  const rafRef = useRef<number | null>(null);
  const pendingRef = useRef<{ el: T; x: number; y: number } | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const onPointerMove = useCallback((event: React.PointerEvent<T>) => {
    if (!canUseSpecular()) return;
    const el = event.currentTarget;
    const rect = el.getBoundingClientRect();
    pendingRef.current = {
      el,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const p = pendingRef.current;
      if (!p) return;
      p.el.style.setProperty('--mx', `${p.x.toFixed(1)}px`);
      p.el.style.setProperty('--my', `${p.y.toFixed(1)}px`);
      p.el.setAttribute('data-specular-active', 'true');
    });
  }, []);

  const onPointerLeave = useCallback((event: React.PointerEvent<T>) => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    pendingRef.current = null;
    const el = event.currentTarget;
    el.removeAttribute('data-specular-active');
    el.style.removeProperty('--mx');
    el.style.removeProperty('--my');
  }, []);

  return { onPointerMove, onPointerLeave };
}
