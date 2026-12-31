import { useEffect, useRef, useState } from 'react';

import { prefersReducedMotion } from '../motion';

export interface RollingNumberProps {
  value: number;
  durationMs?: number;
  decimals?: number;
  suffix?: string;
  prefix?: string;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Smoothly interpolates numeric values using `requestAnimationFrame` with
 * `tabular-nums`, cancelling any previous RAF if `value` changes mid-flight.
 */
export function RollingNumber({
  value,
  durationMs = 300,
  decimals = 0,
  suffix = '',
  prefix = '',
  className = '',
  style,
}: RollingNumberProps) {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const startVal = currentRef.current;
    const targetVal = value;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (
      startVal === targetVal ||
      durationMs <= 0 ||
      prefersReducedMotion() ||
      typeof window === 'undefined'
    ) {
      currentRef.current = targetVal;
      setDisplay(targetVal);
      return;
    }

    const startTime = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / durationMs);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      const next = startVal + (targetVal - startVal) * eased;
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        currentRef.current = targetVal;
        setDisplay(targetVal);
        rafRef.current = null;
      }
    };

    rafRef.current = window.requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [value, durationMs]);

  const formatted =
    decimals > 0 ? display.toFixed(decimals) : Math.round(display).toString();

  return (
    <span className={`tabular-nums ${className}`} style={style}>
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}
