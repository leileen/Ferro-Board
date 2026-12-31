import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from 'react';

import { useSpecularHighlight } from '../useSpecularHighlight';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'tonal'
  | 'ghost'
  | 'destructive';

export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const VARIANT_STYLES: Record<ButtonVariant, CSSProperties> = {
  primary: {
    background: 'var(--fb-primary)',
    color: 'var(--fb-on-primary)',
    border: '1px solid transparent',
  },
  secondary: {
    background: 'var(--fb-btn-secondary-bg, var(--fb-card-bg))',
    color: 'var(--fb-btn-secondary-fg, var(--fb-on-surface))',
    border: '1px solid var(--fb-btn-secondary-border, var(--fb-outline-variant))',
  },
  tonal: {
    background: 'var(--fb-primary-container)',
    color: 'var(--fb-on-primary-container)',
    border: '1px solid transparent',
  },
  ghost: {
    background: 'transparent',
    color: 'var(--fb-on-surface-variant)',
    border: '1px solid transparent',
  },
  destructive: {
    background: 'var(--fb-error)',
    color: 'var(--fb-on-error)',
    border: '1px solid transparent',
  },
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-9 px-4 text-sm gap-2',
  lg: 'h-11 px-5 text-sm gap-2',
  icon: 'h-8 w-8 p-0',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className = '',
  style,
  disabled,
  children,
  onPointerMove,
  onPointerLeave,
  ...props
}: ButtonProps) {
  const specular = useSpecularHighlight<HTMLButtonElement>();
  const isExpressive =
    variant === 'primary' || variant === 'tonal' || variant === 'secondary';

  return (
    <button
      type={type}
      disabled={disabled}
      onPointerMove={(e) => {
        if (variant === 'primary' && !disabled) specular.onPointerMove(e);
        onPointerMove?.(e);
      }}
      onPointerLeave={(e) => {
        if (variant === 'primary') specular.onPointerLeave(e);
        onPointerLeave?.(e);
      }}
      className={`fb-btn ${isExpressive ? 'fb-btn-expressive' : ''} relative overflow-hidden inline-flex shrink-0 cursor-pointer select-none items-center justify-center font-medium whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50 ${SIZE_CLASSES[size]} ${className}`}
      style={{
        ...VARIANT_STYLES[variant],
        ...style,
      }}
      {...props}
    >
      {children}
    </button>
  );
}
