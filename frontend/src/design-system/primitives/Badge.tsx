import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';

export type BadgeVariant =
  | 'default'
  | 'accent'
  | 'success'
  | 'warning'
  | 'danger'
  | 'outline';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  dot?: boolean;
  children: ReactNode;
}

const VARIANT_STYLES: Record<BadgeVariant, CSSProperties> = {
  default: {
    background: 'var(--fb-secondary-container)',
    color: 'var(--fb-on-secondary-container)',
    border: '1px solid transparent',
  },
  accent: {
    background: 'var(--fb-primary-container)',
    color: 'var(--fb-on-primary-container)',
    border: '1px solid transparent',
  },
  success: {
    background: 'var(--fb-success-container)',
    color: 'var(--fb-on-success-container)',
    border: '1px solid transparent',
  },
  warning: {
    background: 'var(--fb-warning-container)',
    color: 'var(--fb-on-warning-container)',
    border: '1px solid transparent',
  },
  danger: {
    background: 'var(--fb-error-container)',
    color: 'var(--fb-on-error-container)',
    border: '1px solid transparent',
  },
  outline: {
    background: 'transparent',
    color: 'var(--fb-on-surface-variant)',
    border: '1px solid var(--fb-outline-variant)',
  },
};

const DOT_COLORS: Record<BadgeVariant, string> = {
  default: 'var(--fb-on-surface-variant)',
  accent: 'var(--fb-primary)',
  success: 'var(--fb-success)',
  warning: 'var(--fb-warning)',
  danger: 'var(--fb-error)',
  outline: 'var(--fb-outline)',
};

export function Badge({
  variant = 'default',
  dot = false,
  className = '',
  style,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap ${className}`}
      style={{
        borderRadius: 'var(--fb-radius-badge)',
        ...VARIANT_STYLES[variant],
        ...style,
      }}
      {...props}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full"
          style={{ background: DOT_COLORS[variant] }}
        />
      ) : null}
      {children}
    </span>
  );
}
