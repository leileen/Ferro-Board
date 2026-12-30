import {
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';

export interface SlidingRect {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  animate: boolean;
}

const HIDDEN_RECT: SlidingRect = {
  x: 0,
  y: 0,
  w: 0,
  h: 0,
  visible: false,
  animate: false,
};

/**
 * Tracks the active child marked `[data-sliding-active="true"]` inside `containerRef`
 * and returns a GPU-composited translate3d rect for the Sliding Glass Lens / M3 Pill.
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeKey: string | number | null | undefined,
): SlidingRect {
  const [rect, setRect] = useState<SlidingRect>(HIDDEN_RECT);
  const initializedRef = useRef(false);

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) {
      setRect(HIDDEN_RECT);
      return;
    }

    const measure = () => {
      const activeEl = container.querySelector<HTMLElement>(
        '[data-sliding-active="true"]',
      );
      if (!activeEl) {
        setRect((prev) => (prev.visible ? HIDDEN_RECT : prev));
        return;
      }

      const containerRect = container.getBoundingClientRect();
      const activeRect = activeEl.getBoundingClientRect();
      const x = activeRect.left - containerRect.left + container.scrollLeft;
      const y = activeRect.top - containerRect.top + container.scrollTop;
      const w = activeRect.width;
      const h = activeRect.height;

      const animate = initializedRef.current;
      initializedRef.current = true;

      setRect((prev) => {
        if (
          prev.visible &&
          Math.abs(prev.x - x) < 0.5 &&
          Math.abs(prev.y - y) < 0.5 &&
          Math.abs(prev.w - w) < 0.5 &&
          Math.abs(prev.h - h) < 0.5 &&
          prev.animate === animate
        ) {
          return prev;
        }
        return { x, y, w, h, visible: true, animate };
      });
    };

    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    const activeEl = container.querySelector<HTMLElement>(
      '[data-sliding-active="true"]',
    );
    if (activeEl) ro.observe(activeEl);

    return () => {
      ro.disconnect();
    };
  }, [containerRef, activeKey]);

  return rect;
}

export interface SlidingIndicatorProps {
  rect: SlidingRect;
  variant: 'nav' | 'tab';
  radius?: string;
}

export function SlidingIndicator({
  rect,
  variant,
  radius,
}: SlidingIndicatorProps) {
  if (!rect.visible) return null;

  const isNav = variant === 'nav';

  return (
    <div
      aria-hidden="true"
      className="fb-sliding-lens"
      style={{
        transform: `translate3d(${rect.x}px, ${rect.y}px, 0)`,
        width: `${rect.w}px`,
        height: `${rect.h}px`,
        background: isNav ? 'var(--fb-lens-bg)' : 'var(--fb-tab-lens-bg)',
        border: `1px solid ${isNav ? 'var(--fb-lens-border)' : 'var(--fb-tab-lens-border)'}`,
        boxShadow: isNav ? 'var(--fb-lens-shadow)' : 'var(--fb-tab-lens-shadow)',
        borderRadius:
          radius ?? (isNav ? 'var(--fb-radius-nav)' : 'var(--fb-radius-control)'),
        transition: rect.animate ? undefined : 'none',
      }}
    />
  );
}
