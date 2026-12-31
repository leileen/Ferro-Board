import type { HTMLAttributes, ReactNode } from 'react';

import { useSpecularHighlight } from '../useSpecularHighlight';

export type CardVariant = 'default' | 'elevated' | 'outlined' | 'interactive';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  children: ReactNode;
}

export function Card({
  variant = 'default',
  className = '',
  style,
  children,
  onPointerMove,
  onPointerLeave,
  ...props
}: CardProps) {
  const specular = useSpecularHighlight<HTMLDivElement>();
  const variantClass =
    variant === 'elevated'
      ? 'fb-card-elevated'
      : variant === 'interactive'
        ? 'fb-card fb-card-interactive cursor-pointer'
        : 'fb-card';

  return (
    <div
      className={`${variantClass} p-4 ${className}`}
      onPointerMove={(e) => {
        if (variant === 'interactive') specular.onPointerMove(e);
        onPointerMove?.(e);
      }}
      onPointerLeave={(e) => {
        if (variant === 'interactive') specular.onPointerLeave(e);
        onPointerLeave?.(e);
      }}
      style={{
        ...(variant === 'outlined'
          ? {
              boxShadow: 'none',
              borderColor: 'var(--fb-outline-variant)',
            }
          : null),
        ...style,
      }}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  className = '',
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`mb-3 flex flex-col gap-1 ${className}`} {...props}>
      {children}
    </div>
  );
}

export function CardTitle({
  className = '',
  style,
  children,
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h3
      className={`text-sm font-semibold leading-snug ${className}`}
      style={{
        color: 'var(--fb-on-surface)',
        letterSpacing: 'var(--fb-tracking-title)',
        ...style,
      }}
      {...props}
    >
      {children}
    </h3>
  );
}

export function CardDescription({
  className = '',
  style,
  children,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={`text-xs leading-relaxed ${className}`}
      style={{ color: 'var(--fb-on-surface-variant)', ...style }}
      {...props}
    >
      {children}
    </p>
  );
}

export function CardContent({
  className = '',
  children,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={className} {...props}>
      {children}
    </div>
  );
}
