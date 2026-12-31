import { useId, useState, type ReactNode } from 'react';

export interface TooltipProps {
  content: ReactNode;
  side?: 'top' | 'bottom';
  children: ReactNode;
}

export function Tooltip({ content, side = 'bottom', children }: TooltipProps) {
  const [visible, setVisible] = useState(false);
  const tooltipId = useId();

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => setVisible(true)}
      onMouseLeave={() => setVisible(false)}
      onPointerDownCapture={() => setVisible(false)}
      onFocus={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.matches?.(':focus-visible')) {
          setVisible(true);
        }
      }}
      onBlur={() => setVisible(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setVisible(false);
      }}
      aria-describedby={visible ? tooltipId : undefined}
    >
      {children}
      {visible ? (
        <span
          id={tooltipId}
          role="tooltip"
          className={`fb-tooltip-surface pointer-events-none absolute left-1/2 -translate-x-1/2 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
            side === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
          style={{ zIndex: 'var(--fb-z-tooltip)' }}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
